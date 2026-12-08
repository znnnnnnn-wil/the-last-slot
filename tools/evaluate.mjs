import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { agentMode, makeDraft } from "../lib/agent.mjs";
import { activeStatus, addDays, isoWindow, localDay } from "../lib/config.mjs";
import { ActivityStore } from "../lib/store.mjs";
import { makeServer } from "../server.mjs";

const [inputPath, destination = "submission"] = process.argv.slice(2);
if (!inputPath) throw new Error("用法：node tools/evaluate.mjs O4题包/06_需求评测集/inputs.json [submission]");
if (agentMode().provider === "local-parser") {
  throw new Error("官方需求集需要真实模型回复，请先配置模型。");
}
const out = resolve(destination);
const rows = JSON.parse((await readFile(inputPath, "utf-8")).replace(/^\uFEFF/, ""));
const configs = new Map();

for (const directory of ["eval_outputs", "ai_log", "stats_snapshots"]) {
  await mkdir(join(out, directory), { recursive: true });
}

async function write(rel, value) {
  const content = JSON.stringify(value, null, 2) + "\n";
  await writeFile(join(out, rel), content, "utf-8");
  return createHash("sha256").update(content).digest("hex");
}

async function capture(task, base, result) {
  const store = new ActivityStore(":memory:");
  const zone = base.time_window.timezone;
  const day = localDay(Date.now(), zone);
  const window = activeStatus(base) === "open" ? base.time_window : isoWindow(addDays(day, -1), addDays(day, 1), zone);
  store.add({ ...base, time_window: window }, "评测快照基准");
  const server = makeServer(store);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  const request = async (path, body) => {
    const response = await fetch(url + path, body ? {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    } : undefined);
    const data = await response.json();
    if (!response.ok) throw new Error(path + " " + response.status + " " + data.message);
    return data;
  };
  const idQuery = "?activity_id=" + base.activity_id;
  const user = idQuery + "&user_id=sample_0";
  const snapshot = async name => {
    const stats = await request("/api/stats" + idQuery);
    await write("stats_snapshots/" + task + "_" + name + ".json", { task_id: task, taken_at: new Date().toISOString(), stats });
    return stats;
  };
  try {
    for (let index = 0; index < 110; index += 1) {
      await request("/api/draw", { activity_id: base.activity_id, user_id: "sample_" + index });
    }
    const before = await snapshot("before");
    const playerBefore = await request("/api/player" + user);
    // 同一发布路径、同一个活动、同一份账本。采集不会清空活动。
    store.save({ ...result, time_window: window }, 1, "一句话修改");
    const after = await snapshot("after");
    const playerAfter = await request("/api/player" + user);
    if (before.total_draws !== after.total_draws || before.unique_users !== after.unique_users ||
        !before.tiers.every((tier, i) => tier.issued === after.tiers[i].issued) ||
        JSON.stringify(playerBefore.history) !== JSON.stringify(playerAfter.history)) {
      throw new Error(task + " 修改导致统计或参与记录发生变化。");
    }
    console.log(task + " snapshot " + before.total_draws + " → " + after.total_draws +
      " draws; same user " + playerBefore.remaining_chances + " → " + playerAfter.remaining_chances + " chances");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

for (const task of rows) {
  const { task_id, input_text, base_task, in_progress } = task;
  if (!/^[GMX]\d{2}$/.test(task_id)) throw new Error("Invalid request identifier");
  const base = configs.get(base_task);
  let result = await makeDraft(input_text, { base });
  if (!result.calls.length) result = await makeDraft(input_text, { base });
  if (!result.calls.length) throw new Error(task_id + " 没有收到实际模型回复，请检查模型配置后重跑。");
  const { status, config, changes, issues, questions, calls, validation, notices } = result;
  configs.set(task_id, config);
  const output_file = "eval_outputs/" + task_id + ".json";
  const submission = { task_id, input_text, status, config, manual_edits: [], log_ref: "ai_log/" + task_id + ".json" };
  if (base_task) Object.assign(submission, { base_task, changes });
  if (!config) Object.assign(submission, { issues, questions });
  const output_sha256 = await write(output_file, submission);
  await write(submission.log_ref, { task_id, input_text, calls, validation, notices, output_file, output_sha256 });
  if (in_progress && config) await capture(task_id, base, config);
  console.log(task_id + " " + status + " · " + calls.map(call => call.model).join(", "));
}
