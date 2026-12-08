import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rmdir, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { makeDraft } from "../lib/agent.mjs";
import { demoConfig, isoWindow, minimalConfig } from "../lib/config.mjs";
import { ActivityStore } from "../lib/store.mjs";
import { makeServer } from "../server.mjs";
import { assessPacking, demoActivityId, solvePacking, starterLevel } from "../public/packing-rules.js";

const jacketRoute = { packed: ["umbrella", "camera", "notebook"], worn: "jacket" };
const shellRoute = { packed: ["shell", "camera"], worn: null };

async function harness(t) {
  const store = new ActivityStore(":memory:");
  const server = makeServer(store, { testMode: true });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const request = async (path, body) => {
    const response = await fetch(base + path, body === undefined ? undefined : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  };
  return { request, store };
}

test("retries return the original receipt and do not consume another chance", async t => {
  const { request } = await harness(t);
  const body = { user_id: "virtual_player", request_id: "a_unique_request", pack: shellRoute };
  const results = await Promise.all(Array.from({ length: 15 }, () => request("/api/draw", body)));
  assert(results.every(result => result.status === 200));
  assert.equal(new Set(results.map(result => result.data.receipt_id)).size, 1);
  assert.equal((await request("/api/stats")).data.total_draws, 1);
  assert.equal((await request("/api/draw", { ...body, request_id: "another_request" })).status, 429);
});

test("preview is inert, publishing preserves the ledger, and stale drafts are refused", async t => {
  const { request } = await harness(t);
  const id = demoActivityId;
  const player = { activity_id: id, user_id: "player", request_id: "first", pack: jacketRoute };
  assert.equal((await request("/api/draw", player)).status, 200);
  const makePreview = () => request("/api/ops/preview", {
    activity_id: id, text: "把每人基础参与机会从 1 次改成 2 次"
  });
  const [{ data: initial }, { data: stale }] = await Promise.all([makePreview(), makePreview()]);
  assert.equal(initial.status, "modified");
  assert.deepEqual(initial.changes.map(change => change.path), ["limits.per_user_draws"]);
  const playerPath = "/api/player?activity_id=" + id + "&user_id=" + player.user_id;
  const before = (await request(playerPath)).data;
  assert.equal(before.remaining_chances, 0);
  assert.equal((await request("/api/ops/publish", { draft_id: initial.draft_id })).status, 200);
  assert.equal((await request("/api/ops/publish", { draft_id: stale.draft_id })).status, 409);
  const after = (await request(playerPath)).data;
  assert.equal(after.remaining_chances, 1);
  assert.deepEqual(after.history, before.history);
  assert.equal(after.version, 2);
  assert.equal((await request("/api/ops/rollback", { activity_id: id, version: 1, expected_version: 2 })).status, 200);
  const restored = (await request(playerPath)).data;
  assert.equal(restored.remaining_chances, 0);
  assert.equal(restored.version, 3);
  assert.deepEqual(restored.history, before.history);
});

test("deleting one activity removes its ledger, invalidates its drafts, and allows an empty list", async t => {
  const { request, store } = await harness(t);
  const config = demoConfig();
  const id = config.activity_id = "delete_fixture";
  store.add(config, "待删的测试活动");
  config.limits.per_user_draws = 2;
  store.save(config, 1, "第二版");
  const first = await request("/api/draw", { activity_id: id, user_id: "tester", request_id: "one", pack: shellRoute });
  assert.equal(first.status, 200);
  const draft = await request("/api/ops/preview", { activity_id: id, text: "把每人基础参与机会改成 3 次" });
  assert.ok(draft.data.draft_id);

  const remove = (activity_id, expected_version) => request("/api/ops/delete", { activity_id, expected_version });
  assert.equal((await remove(id, 1)).status, 409);
  assert.equal(store.stats(id).total_draws, 1);
  const response = await remove(id, 2);
  assert.equal(response.status, 200);
  assert.deepEqual(response.data.activities.map(item => [item.config.activity_id, item.current]), [[demoActivityId, true]]);
  assert.equal((await request("/api/activity?activity_id=" + id)).status, 404);
  assert.equal((await request("/api/ops/publish", { draft_id: draft.data.draft_id })).data.error, "draft_expired");
  for (const table of ["versions", "draws", "inventory"]) {
    assert.equal(store.db.prepare("SELECT COUNT(*) AS total FROM " + table + " WHERE activity_id = ?").get(id).total, 0);
  }

  assert.deepEqual((await remove(demoActivityId, 1)).data.activities, []);
  assert.equal((await request("/api/activity")).status, 404);
  assert.deepEqual((await request("/api/ops/activities")).data.activities, []);
  const newActivity = await request("/api/ops/preview", { text: "为美国站新建最后一格行李解谜" });
  assert.equal((await request("/api/ops/publish", { draft_id: newActivity.data.draft_id })).status, 200);
  assert.equal((await request("/api/activity")).data.config.activity_id, newActivity.data.config.activity_id);
});

test("a deleted initial activity is not reseeded when the empty database reopens", async t => {
  const dir = await mkdtemp(join(tmpdir(), "last-slot-empty-"));
  const path = join(dir, "activities.sqlite");
  t.after(async () => {
    await unlink(path);
    await rmdir(dir);
  });
  const store = new ActivityStore(path);
  try {
    assert.equal(store.get().config.activity_id, demoActivityId);
    store.remove(demoActivityId, 1);
  } finally {
    store.close();
  }
  const reopened = new ActivityStore(path);
  try {
    assert.deepEqual(reopened.list(), []);
    assert.throws(() => reopened.get(), { code: "activity_not_found" });
  } finally {
    reopened.close();
  }
});

test("concurrent stock is bounded and a depleted prize never falls through", async t => {
  const { request } = await harness(t);
  const config = minimalConfig(demoConfig());
  config.activity_id = "inventory_check";
  config.tiers = [
    { prize_id: "first", stock_total: 3, probability: 1 },
    { prize_id: "second", stock_total: 90, probability: 0 }
  ];
  assert.equal((await request("/api/reset", config)).status, 200);
  const results = await Promise.all(Array.from({ length: 48 }, (_, index) =>
    request("/api/draw", { user_id: "player_" + index })
  ));
  assert(results.every(result => result.status === 200));
  assert.equal(results.filter(result => result.data.prize_id === "first").length, 3);
  assert.equal(results.filter(result => result.data.prize_id === "second").length, 0);
  const stats = (await request("/api/stats")).data;
  assert.equal(stats.tiers[0].issued, 3);
  assert.equal(stats.tiers[1].issued, 0);
  assert.equal(stats.total_draws, 48);
  assert.equal(stats.unique_users, 48);
});

test("persisted history survives restart and a rollback cannot shrink issued stock", async t => {
  const dir = await mkdtemp(join(tmpdir(), "style-ledger-"));
  const path = join(dir, "ledger.sqlite");
  t.after(async () => {
    await unlink(path);
    await rmdir(dir);
  });
  const config = demoConfig();
  config.activity_id = "isolated_activity";
  config.tiers = [{ ...config.tiers[0], stock_total: 1, probability: 1 }];
  let store = new ActivityStore(path);
  store.add(config, "首版");
  const expanded = structuredClone(config);
  expanded.tiers[0].stock_total = 2;
  store.save(expanded, 1, "追加库存");
  const receipt = store.draw(config.activity_id, "player_a", "one", jacketRoute);
  store.draw(config.activity_id, "player_b", "two", shellRoute);
  store.close();
  store = new ActivityStore(path);
  try {
    assert.deepEqual(store.draw(config.activity_id, "player_a", "one"), receipt);
    assert.equal(store.stats(config.activity_id).tiers[0].issued, 2);
    assert.throws(() => store.rollback(config.activity_id, 1, 2), { code: "issued_prize" });
    assert.equal(store.get(config.activity_id).version, 2);
  } finally {
    store.close();
  }
});

test("copies localize currency and use DST-aware timestamps", async () => {
  const generated = await makeDraft("新建巴西站三人拼团，奖品是 20 巴西雷亚尔券，共 17 张，每人 2 次", { model: false });
  assert.equal(generated.status, "generated");
  assert.equal(generated.config.tiers[0].stock_total, 17);
  assert.equal(generated.config.gameplay_rules.group_size, 3);
  const result = await makeDraft("把活动复制到美国站，从 3 月 7 日至 3 月 9 日，纽约时间，英语", {
    base: generated.config, year: 2026, model: false
  });
  assert.equal(result.status, "reused");
  assert.equal(result.config.tiers[0].reward.currency, "USD");
  assert.equal(result.config.time_window.start, "2026-03-07T00:00:00-05:00");
  assert.equal(result.config.time_window.end, "2026-03-10T00:00:00-04:00");
  assert.notEqual(result.config.activity_id, generated.config.activity_id);
  assert.equal((await makeDraft("把活动复制到加拿大和法国站", { base: generated.config, model: false })).status, "clarification_required");
});

test("future and expired windows reject participants", async t => {
  const { request, store } = await harness(t);
  const config = demoConfig();
  config.activity_id = "future_game";
  config.time_window = isoWindow("2090-01-01", "2090-01-02", "America/New_York");
  store.add(config, "尚未开始");
  assert.equal((await request("/api/draw", { user_id: "early" })).data.error, "not_started");
  config.time_window = isoWindow("2002-01-01", "2002-01-02", "America/New_York");
  store.save(config, 1, "已结束");
  assert.equal((await request("/api/draw", { user_id: "late" })).data.error, "ended");
  assert.equal((await request("/api/stats")).data.total_draws, 0);
});

test("the river accepts both routes, rejects overpacking and invalid item assignments", async t => {
  const level = starterLevel("river");
  const over = { packed: ["jacket", "umbrella", "camera"], worn: null };
  assert.deepEqual(assessPacking(level, over), { valid: true, ready: false, filled: 5, missing: [], carried: over.packed });
  assert(assessPacking(level, jacketRoute).ready && assessPacking(level, shellRoute).ready);
  assert(solvePacking(level).solutions.length > 1);
  assert(solvePacking(starterLevel("ridge")).solutions.length > 1);
  const { request } = await harness(t);
  for (const pack of [undefined, over, { packed: ["umbrella", "camera"], worn: "umbrella" },
    { packed: ["shell", "shell"], worn: "shell" }, { packed: ["shell", "prototype"] }]) {
    assert.equal((await request("/api/draw", { user_id: "trial", pack })).data.error, "packing_incomplete");
  }
  assert.equal((await request("/api/stats")).data.total_draws, 0);
  assert.equal((await request("/api/draw", { user_id: "trial", pack: jacketRoute })).status, 200);
  assert.equal((await request("/api/draw", { user_id: "other_trial", pack: shellRoute })).status, 200);
});

test("new packing activities use request goals and support daily rounds", async () => {
  const result = await makeDraft("为美国站做一场最后一格行李解谜，江边，行李包 4 格，目标是拍照、避雨和挡风，每人每天 1 次抽奖，英语。", { model: false });
  assert.equal(result.status, "generated");
  assert.deepEqual(result.config.packing, starterLevel());
  assert.equal(result.config.limits.reset_period, "daily");
  assert.equal(result.config.limits.per_user_draws, 1);
});
