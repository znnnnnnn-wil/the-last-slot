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

test("adding a local-currency prize validates the new tier and preserves previous awards", async t => {
  const { request, store } = await harness(t);
  const config = demoConfig();
  const id = config.activity_id = "uk_prize_add";
  config.region = "GB";
  config.time_window = isoWindow(config.time_window.start.slice(0, 10), config.time_window.end.slice(0, 10), "Europe/London");
  config.tiers = [{ prize_id: "T1", probability: 1, stock_total: 150, reward: { type: "points", value: 100 } }];
  store.add(config, "首版");

  const playerPath = "/api/player?activity_id=" + id + "&user_id=winner";
  const draw = await request("/api/draw", { activity_id: id, user_id: "winner", request_id: "first", pack: shellRoute });
  assert.equal(draw.data.prize_id, "T1");
  const before = (await request(playerPath)).data;
  const preview = async text => (await request("/api/ops/preview", { activity_id: id, text })).data;
  const addCoupon = "新增一档 15 英镑优惠券，库存 30 张，中奖概率 10%。";
  const wrongCurrency = await preview("把奖品再加一个15刀优惠卷");
  assert.equal(wrongCurrency.status, "clarification_required");
  assert.match(wrongCurrency.issues[0].message, /GBP.*15 USD.*GBP.*面额/);
  assert.equal(wrongCurrency.draft_id, undefined);
  const exhausted = await preview("给奖品增加 15 GBP");
  assert.equal(exhausted.status, "clarification_required");
  assert.match(exhausted.issues[0].message, /剩余概率不足/);
  const overBudget = await preview(addCoupon);
  assert.equal(overBudget.status, "blocked");
  assert.match(overBudget.issues[0].message, /超过 100%/);

  config.tiers[0].probability = 0.2;
  store.save(config, 1, "修改头奖概率");
  const newTier = { prize_id: "T2", probability: 0.1, stock_total: 30, reward: { type: "coupon", value: 15, currency: "GBP" } };
  const draft = await preview("给奖品增加 15 GBP");
  assert.equal(draft.status, "modified");
  assert.deepEqual(draft.config.tiers, [config.tiers[0], newTier]);
  assert.deepEqual(draft.changes.map(item => item.path), ["tiers[1]", "assumptions"]);
  assert.deepEqual(draft.config.assumptions.map(item => item.path), ["tiers[1].reward.type", "tiers[1].stock_total", "tiers[1].probability"]);
  const supplied = await preview("新增 15 英镑优惠券，库存 45 张，中奖概率 5%。");
  assert.equal(supplied.status, "modified");
  assert.equal(supplied.config.tiers[1].stock_total, 45);
  assert.equal(supplied.config.tiers[1].probability, 0.05);
  assert.deepEqual(supplied.config.assumptions, []);
  const tightPool = structuredClone(config);
  tightPool.tiers[0].probability = 0.96;
  const capped = await makeDraft("给奖品增加 £15", { base: tightPool, model: false });
  assert.equal(capped.status, "modified");
  assert.equal(capped.config.tiers[1].probability, 0.04);
  assert.equal((await preview("给奖品增加 15 GBP 现金")).status, "clarification_required");
  assert.equal((await preview("给奖品增加 -15 GBP")).status, "blocked");
  assert.deepEqual(store.get(id).config.tiers, config.tiers);
  const published = await request("/api/ops/publish", { draft_id: draft.draft_id });
  assert.equal(published.status, 200);
  assert.equal(published.data.version, 3);
  assert.deepEqual(published.data.config.tiers, [config.tiers[0], newTier]);
  assert.deepEqual(published.data.stats.tiers.map(tier => tier.issued), [1, 0]);
  assert.deepEqual((await request(playerPath)).data.history, before.history);
  const ambiguousAmount = await preview("给奖品增加 15 GBP");
  assert.equal(ambiguousAmount.status, "clarification_required");
  assert.match(ambiguousAmount.issues[0].message, /新增一档.*还是增加现有奖品的面额/);
  assert.equal((await preview("新增一档 20 GBP")).status, "modified");

  const more = await preview("新建一档 25 优惠券，库存 40 张，中奖概率 5%，一等奖中奖概率调到 15%。");
  assert.equal(more.status, "modified");
  assert.equal(more.config.tiers[0].probability, 0.15);
  assert.equal(more.config.tiers[1].probability, 0.1);
  assert.deepEqual(more.config.tiers[2].reward, { type: "coupon", value: 25, currency: "GBP" });
  assert.ok(more.config.assumptions.some(item => item.path === "tiers[2].reward.currency"));
});

test("semantic operations resolve their own targets and keep the existing validation at preview and publish", async t => {
  const { request, store } = await harness(t);
  const gearRequest = "把能同时挡住风和雨的那件从行李候选里拿走。";
  const goalsRequest = "只需要拍照，不需要避雨或挡风。";
  const stockQuote = "给免邮的那一档再放三十一份";
  const couponQuote = "再给奖池放一档结账抵掉十八刀的码，预备四十张，每五个抽奖的人里一位能中";
  const prizeRequest = stockQuote + "；" + couponQuote;
  const copyRequest = "给悉尼的同事也做一场一样的活动，按那边的时间。";
  const faceRequest = "抽到积分的那档，每份改给两百点，名额照旧。";
  const vagueRequest = "给积分那档再添五十份名额。";
  const mismatchRequest = "给奖品增加15人民币";
  const replies = new Map([
    [gearRequest, [{ kind: "remove_items", quote: gearRequest, items: ["shell"] }]],
    [goalsRequest, [
      { kind: "remove_goals", quote: "不需要避雨或挡风.", goals: ["rain", "wind"] },
      { kind: "add_goals", quote: "只需要拍照", goals: ["photo"] }
    ]],
    [prizeRequest, [
      { kind: "change_prize", quote: stockQuote, prize_id: "T1", stock_delta: 31 },
      { kind: "add_prize", quote: couponQuote, reward: { type: "coupon", value: 18, currency: "USD" },
        stock_total: 40, stock_quote: "预备四十张", probability: 0.2, probability_quote: "每五个抽奖的人里一位能中" }
    ]],
    [copyRequest, [{ kind: "copy", quote: copyRequest, region: "AU" }]],
    [faceRequest, [{ kind: "change_prize", quote: faceRequest, prize_id: "T3", reward: { type: "points", value: 200 }, stock_total: 1201 }]],
    [vagueRequest, [{ kind: "change_prize", quote: vagueRequest, prize_id: "T3", stock_delta: 50 }]],
    [mismatchRequest, [{ kind: "change_prize", quote: mismatchRequest, prize_id: "T3", value: 15, currency: "CNY" }]],
    ["把每人基础参与机会从 1 次改成 2 次。", [{ kind: "packing", quote: "把每人基础参与机会从 1 次改成 2 次", limits: { per_user_draws: 2 } }]]
  ]);
  const received = [];
  const provider = createServer(async (req, res) => {
    let payload = "";
    for await (const chunk of req) payload += chunk;
    const { messages } = JSON.parse(payload);
    const input = JSON.parse(messages.at(-1).content);
    received.push(input);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ model: "semantic-mock", choices: [{ message: { content: JSON.stringify({ edits: replies.get(input.request) ?? [] }) } }] }));
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  const env = { O4_AI_PROVIDER: "compatible", O4_AI_URL: "http://127.0.0.1:" + provider.address().port, O4_AI_KEY: "test-key" };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise(resolve => provider.close(resolve));
  });

  const preview = async (text, activity_id = demoActivityId) => (await request("/api/ops/preview", { activity_id, text })).data;
  const demo = store.get(demoActivityId).config;
  const local = await makeDraft(gearRequest, { base: demo, model: false });
  assert.equal(local.status, "clarification_required");
  const gearDraft = await preview(gearRequest);
  assert.equal(gearDraft.source, "semantic-mock");
  assert.deepEqual(received[0].existing.tiers, demo.tiers);
  assert.deepEqual(gearDraft.config.packing.items, demo.packing.items.filter(item => item !== "shell"));
  const goalsDraft = await preview(goalsRequest);
  assert.deepEqual(goalsDraft.changes.map(change => change.path), ["packing.goals"]);
  assert.deepEqual(goalsDraft.config.packing.goals, ["photo"]);
  const count = await preview("把每人基础参与机会从 1 次改成 2 次。");
  assert.deepEqual(count.changes.map(change => change.path), ["limits.per_user_draws"]);
  const copied = await preview(copyRequest);
  assert.equal(copied.status, "reused");
  assert.equal(copied.config.region, "AU");
  assert.equal(copied.config.time_window.timezone, "Australia/Sydney");
  assert.notEqual(copied.config.activity_id, demo.activity_id);

  const mixed = await preview(prizeRequest);
  assert.equal(mixed.status, "modified");
  assert.deepEqual(mixed.changes.map(change => change.path), ["tiers[1].stock_total", "tiers[3]"]);
  assert.equal(mixed.config.tiers[1].stock_total, demo.tiers[1].stock_total + 31);
  assert.deepEqual(mixed.config.tiers[3], {
    prize_id: "T4", probability: 0.2, stock_total: 40, reward: { type: "coupon", value: 18, currency: "USD" }
  });
  assert.deepEqual(store.get(demoActivityId).config.tiers, demo.tiers);
  assert.equal((await request("/api/ops/publish", { draft_id: mixed.draft_id })).status, 200);
  const face = await preview(faceRequest);
  assert.deepEqual(face.changes.map(change => change.path), ["tiers[2].reward.value"]);
  assert.equal(face.config.tiers[2].reward.value, 200);

  const ambiguous = structuredClone(demo);
  ambiguous.activity_id = "semantic_ambiguous";
  ambiguous.tiers.push({ prize_id: "T4", stock_total: 9, probability: 0.05, reward: { type: "points", value: 200 } });
  store.add(ambiguous, "两档积分");
  assert.equal((await preview(vagueRequest, ambiguous.activity_id)).status, "clarification_required");

  const issued = structuredClone(demo);
  issued.activity_id = "semantic_issued";
  issued.tiers.forEach((tier, index) => { tier.probability = index === 2 ? 1 : 0; });
  store.add(issued, "已发积分");
  assert.equal(store.draw(issued.activity_id, "winner", "given", shellRoute).prize_id, "T3");
  const blocked = await preview(faceRequest, issued.activity_id);
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.draft_id, undefined);
  assert.match(blocked.issues[0].message, /已发奖品/);

  const uk = { ...issued, activity_id: "semantic_uk", region: "GB", tiers: [issued.tiers[2]] };
  store.add(uk, "英国站");
  const mismatch = await preview(mismatchRequest, uk.activity_id);
  assert.equal(mismatch.status, "clarification_required");
  assert.match(mismatch.issues[0].message, /GBP.*15 CNY.*GBP.*面额/);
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

test("operations validate changed gear before creating a publishable draft", async t => {
  const { request } = await harness(t);
  const url = "/api/ops/preview";
  const prompt = text => request(url, { activity_id: demoActivityId, text });
  const { data: blocked } = await prompt("同时撤掉连帽风雨衣和折叠伞");
  assert.equal(blocked.status, "blocked");
  assert.match(blocked.issues[0].message, /无法满足「能避雨」/);
  assert.equal(blocked.draft_id, undefined);
  const { data: fewerSlots } = await prompt("行李包容量改成一格");
  assert.equal(fewerSlots.issues[0].path, "packing.slots");
  assert.match(fewerSlots.issues[0].message, /至少需要 2 格/);
  const { data: removal } = await prompt("撤掉连帽风雨衣");
  assert.equal(removal.status, "modified");
  assert.deepEqual(removal.packing_proof, {
    solution_count: 1, minimum_slots: 3, examples: [{ packed: ["umbrella", "camera"], worn: "jacket" }]
  });
  assert.equal((await request("/api/ops/publish", { draft_id: removal.draft_id })).data.version, 2);
  assert.equal((await request("/api/draw", { user_id: "stale_level", pack: shellRoute })).status, 422);
  const { data: addition } = await prompt("加回连帽风雨衣");
  assert.equal(addition.status, "modified");
  assert(addition.packing_proof.solution_count > 1);
});

test("new packing activities use request goals and support daily rounds", async () => {
  const result = await makeDraft("为美国站做一场最后一格行李解谜，江边，行李包 4 格，目标是拍照、避雨和挡风，每人每天 1 次抽奖，英语。", { model: false });
  assert.equal(result.status, "generated");
  assert.deepEqual(result.config.packing, starterLevel());
  assert.equal(result.config.limits.reset_period, "daily");
  assert.equal(result.config.limits.per_user_draws, 1);
});
