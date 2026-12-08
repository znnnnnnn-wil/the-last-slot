import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(".");
const submission = resolve("submission");
const work = resolve(".local/verification");
const json = async file => JSON.parse(await readFile(file, "utf-8"));
const writeJson = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + "\n", "utf-8");
const destination = file => resolve(submission, file);
const temporary = file => resolve(work, file);
const { chromium } = createRequire(import.meta.url)(resolve(".local/tools/node_modules/playwright"));
const [ffmpeg] = process.argv.slice(2);
if (!ffmpeg) throw new Error("用法：node tools/assemble.mjs <ffmpeg.exe>");

await mkdir(destination("src/materials"), { recursive: true });
await mkdir(destination("src/tools"), { recursive: true });
for (const path of ["lib", "public", "test", "README.md", "server.mjs", "start-local.cmd", "package.json", "package-lock.json",
  "materials/image-prompts.md", "tools/check.py", "tools/evaluate.mjs"]) {
  await cp(resolve(root, path), destination("src/" + path), { recursive: true });
}
for (const file of ["design_card.md", "ai_collab_log.md"]) await cp(resolve("materials", file), destination(file));
await cp(temporary("recorded-run.json"), destination("checker_report.json"));
await cp(temporary("audit-strict.json"), destination("audit_strict_report.json"));

const chapters = await json(temporary("chapters.json"));
const timeScale = 1.35;
function stamp(seconds, delimiter = ":", fraction = false) {
  const ms = Math.round(seconds * 1000);
  const minutes = String(Math.floor(ms / 60000)).padStart(2, "0");
  const secs = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  return fraction ? "00:" + minutes + ":" + secs + delimiter + String(ms % 1000).padStart(3, "0") : minutes + delimiter + secs;
}
const captions = Object.values(chapters).map((clip, i) => (i + 1) + "\n" +
  stamp(clip.start * timeScale, ",", true) + " --> " + stamp(clip.end * timeScale, ",", true) + "\n" + clip.text + "\n");
await writeFile(temporary("captions.srt"), captions.join("\n"), "utf-8");
const encoding = spawnSync(resolve(ffmpeg), [
  "-hide_banner", "-loglevel", "error", "-y", "-i", "browser-demo.webm",
  "-vf", "setpts=" + timeScale + "*PTS,pad=1280:944:0:0:color=0x1f3026," +
    "subtitles=captions.srt:force_style='FontName=Microsoft YaHei,FontSize=11,Outline=0,Shadow=0,MarginV=4,MarginL=9,MarginR=9'",
  "-c:v", "libx264", "-preset", "fast", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
  destination("demo.mp4")
], { cwd: work, stdio: "inherit" });
if (encoding.status !== 0) throw new Error("演示视频编码失败");

const video = (chapter, note) => {
  const clip = chapters[chapter];
  return { type: "video", ref: stamp(Math.floor(clip.start * timeScale)) + "-" + stamp(Math.ceil(clip.end * timeScale)), note };
};
const shot = (key, note) => ({ type: "screenshot", path: "screenshots/" + key + ".png", note });
const code = (name, lines, note) => ({ type: "code", path: "src/" + name, lines, note });
const storeSource = (await readFile("lib/store.mjs", "utf-8")).split(/\r?\n/);
const from = storeSource.findIndex(line => line.includes("  draw(id, user")) + 1;
const through = storeSource.findIndex((line, index) => index > from && line.includes("  close()")) - 1;
const drawLines = from + "-" + through;
await writeJson(destination("evidence.json"), { items: {
  "CX-E01": [shot("CX-E01", "首屏展示四格容量、三个出行目标、装备及明信片奖励。")],
  "CX-E02": [shot("CX-E02", "规则页展示奖品概率和剩余库存。")],
  "CX-E03": [video("draw", "抽奖返回后剩余次数从 1 变为 0。")],
  "CX-E04": [shot("CX-E04", "显示已中奖品、金额和虚构使用方式。")],
  "CX-E05": [shot("CX-E05", "未中奖时保留旅行明信片与分享入口。")],
  "CX-E06": [shot("CX-E06", "次数已用完时展示原因并禁用抽奖。")],
  "CX-E07": [shot("CX-E07-upcoming", "实际未来时间窗口显示活动尚未开始。"), shot("CX-E07-ended", "实际过去时间窗口显示活动已结束。")],
  "CX-E08": [shot("CX-E08", "发完本次演示库存后，奖池公示显示已发完。")],
  "CX-E09": [video("retry", "故意中断已提交请求的响应，重试查询同一次参与。")],
  "CX-E10": [video("draw", "结果返回前显示加载并禁用按钮。"), shot("CX-E10", "人为延迟接口后的真实加载状态。")],
  "CX-E11": [shot("CX-E11", "375px 手机上完成江边关并显示结果。")],
  "CX-E12": [shot("CX-E12", "未中奖时如实展示结果，旅行明信片已经解锁。")],
  "OPS-01": [video("create", "运营输入需求、看到校验后的预览并确认发布。")],
  "OPS-02": [shot("OPS-02", "概率之和超过 100% 被拒绝。"), video("stock-change", "撤掉装备后，无法避雨的配置被拦截。")],
  "OPS-03": [shot("OPS-03", "预览中的补全清单和补全依据。")],
  "OPS-04": [shot("OPS-04", "预览中只申请将基础机会由 1 改为 2。")],
  "OPS-05": [video("modify", "同一玩家的已用次数与历史奖品保持，剩余次数恢复为 1。")],
  "OPS-06": [video("controls", "回滚产生新版本，继续保留消费账本。")],
  "OPS-07": [shot("OPS-07", "复制至巴西站后，优惠券改为 BRL，启用圣保罗时区和葡萄牙语。")],
  "OPS-08": [shot("OPS-08", "生效配置展示站点、时区、语言、次数规则与奖池。")],
  "ENG-03": [code("lib/store.mjs", drawLines, "交易内检查可参与次数，使用条件更新扣库存，收据与统计一起提交。")],
  "CR-02": [video("play", "五格装不下，穿上外套后还能带上笔记本。"), video("alternate", "风雨衣的两种用途给相机留下空间。")]
} });

await writeJson(destination("submission.json"), {
  team: "一衣两场队", checker_version: "O4-checker-1.3", checker_report: "checker_report.json",
  service: {
    start_command: "node server.mjs --test",
    start_notes: "在 src 目录运行。Node.js 22.13 及以上。测试模式使用临时数据库。需验证百炼时在本机设 O4_AI_KEY 并运行 npm ci。",
    base_url: "http://127.0.0.1:8000", implements_reset: true, reset_token_env: ""
  },
  deliverables: { report: "report.pdf", video: "demo.mp4", ai_collab_log: "ai_collab_log.md" },
  ai_services: [
    { name: "百炼 qwen-flash", usage: "运营台在线配置、关卡出题和 14 条官方需求集真实生成" },
    { name: "Codex 内置 ImageGen", usage: "原创虚构装备、出行场景和通关照片" }
  ],
  declarations: { no_secrets: true, no_checker_specific_logic: true }
});

const expected = [
  ["MENA", "wheel", 3], ["JP", "checkin", 1], ["US", "scratch", 2], ["BR", "group_buy", 1],
  ["AU", "wheel", 5], ["GB", "assist", 1], ["SG", "quiz", 1], ["MX", "mystery_box", 1]
];
let baseline = 0;
let calculated = 0;
let validRaw = 0;
for (const [index, target] of expected.entries()) {
  const id = "G" + String(index + 1).padStart(2, "0");
  const { calls } = await json(destination("ai_log/" + id + ".json"));
  let model = {};
  try {
    model = JSON.parse(calls.at(-1).raw_output.trim().replace(/^\x60{3}(?:json)?\s*/, "").replace(/\s*\x60{3}$/, ""));
    validRaw += 1;
  } catch { /* malformed raw output receives no field matches */ }
  const { config } = await json(destination("eval_outputs/" + id + ".json"));
  baseline += [model.regions?.[0], model.gameplay, model.draws].filter((value, i) => value === target[i]).length;
  calculated += [config.region, config.gameplay, config.limits.per_user_draws].filter((value, i) => value === target[i]).length;
}

const standard = await json(destination("checker_report.json"));
const audited = await json(destination("audit_strict_report.json"));
const strictSummary = audited.scenarios.find(item => item.name === "prob");
const strictNotes = JSON.stringify(strictSummary.checks ?? []);
const auditDeviation = strictNotes.match(/最大偏差\s*([\d.]+)/)?.[1] ?? "低于 0.5";
const picture = async (file, type) => "data:image/" + type + ";base64," + (await readFile(file)).toString("base64");
const values = {
  HERO: await picture(resolve("public/assets/packing/river.png"), "png"),
  PLAY_SHOT: await picture(destination("screenshots/CR-02.png"), "png"),
  EDIT_SHOT: await picture(destination("screenshots/packing-proof.png"), "png"),
  STOCK_P95: standard.scenarios.find(item => item.name === "stock").perf.latency_ms.p95.toFixed(1),
  PROB_P95: standard.scenarios.find(item => item.name === "prob").perf.latency_ms.p95.toFixed(1),
  AUDIT_DEV: auditDeviation,
  BASELINE: baseline, CORRECT: calculated, VALID_RAW: validRaw, STORE_LINES: drawLines,
  SEED: standard.scenarios[0].seed ?? 2026
};
const html = (await readFile("materials/report.html", "utf-8")).replace(/__([A-Z0-9_]+)__/g, (_, key) => values[key]);
const browser = await chromium.launch({
  executablePath: process.env.O4_BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true, args: ["--disable-gpu"]
});
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "load" });
  await page.pdf({ path: destination("report.pdf"), printBackground: true, preferCSSPageSize: true });
} finally {
  await browser.close();
}
console.log("装配完成。明确字段自查 " + baseline + " / 24 → " + calculated + " / 24。");
