import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { demoConfig, isoWindow } from "../lib/config.mjs";
import { ActivityStore } from "../lib/store.mjs";
import { makeServer } from "../server.mjs";
import { demoActivityId } from "../public/packing-rules.js";

const checker = process.argv[2];
if (!checker) throw new Error("node tools/record-demo.mjs <official checker.py>");
const screensOnly = process.argv.includes("--screens-only");
const origin = process.env.O4_DEMO_URL || "http://127.0.0.1:8011";
const shots = resolve("submission/screenshots");
const work = resolve(".local/verification");
process.env.PLAYWRIGHT_BROWSERS_PATH ||= resolve(".local/browsers");
const { chromium } = createRequire(import.meta.url)(resolve(".local/tools/node_modules/playwright"));
await mkdir(shots, { recursive: true });
await mkdir(work, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.O4_BROWSER_PATH ||
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true,
  args: ["--disable-gpu"]
});
const context = screensOnly ? null : await browser.newContext({
  viewport: { width: 1280, height: 880 }, reducedMotion: "reduce", acceptDownloads: true,
  recordVideo: { dir: work, size: { width: 1280, height: 880 } }
});
const page = await context?.newPage();
await context?.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
page?.setDefaultTimeout(30_000);
const video = page?.video();
const firstFrame = performance.now();
const chapters = {};
const errors = [];
page?.on("pageerror", error => errors.push(error.message));

const pause = (milliseconds = 1300) => new Promise(resolveWait => setTimeout(resolveWait, milliseconds));
const time = () => (performance.now() - firstFrame) / 1000;
const wait = selector => page.locator(selector).waitFor({ state: "visible" });

async function chapter(name, text, action) {
  const start = time();
  await action();
  await pause(1800);
  chapters[name] = { start, end: time(), text };
}

async function shot(name, target = page, fullPage = false) {
  await target.screenshot({ path: resolve(shots, name + ".png"), fullPage, animations: "disabled" });
}

async function prompt(text, ready = ".draft-overview") {
  await page.locator("#prompt").fill(text);
  await pause(450);
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === "/api/ops/preview"),
    page.locator("#preview-button").click()
  ]);
  await wait(ready);
  await page.locator("#draft").scrollIntoViewIfNeeded();
  return response.json();
}

async function publish() {
  await page.locator('[data-action="publish"]').click();
  await page.getByText(/已发布 · v/).waitFor();
  return new URL(page.url()).searchParams.get("activity");
}

const check = target => target.locator('[data-action="check"]:visible').first().click();
const pick = (target, id) => target.locator('[data-gear="' + id + '"]').click();
async function shellRoute(target = page) {
  await pick(target, "camera");
  await pick(target, "shell");
  await check(target);
  await target.locator("#arrival-title").waitFor();
}

async function request(path, body) {
  const response = await fetch(origin + path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  } : undefined);
  assert.equal(response.status, 200, path);
  return response.json();
}

let activity;
let originalReceipt;
let shareUrl = origin + "/?activity=" + demoActivityId + "&bag=umbrella,camera,notebook~jacket";
if (!screensOnly) try {
  await chapter("intro", "四格行李空间。周末去江边，带相机，同时解决避雨与挡风。", async () => {
    await page.goto(origin + "/?activity=" + demoActivityId);
    await wait(".bag-panel");
    await page.locator("#mission-picture").evaluate(img => img.decode());
    await shot("CX-E01");
  });

  await chapter("create", "百炼将运营需求转换为行李关卡和活动参数。预览查看可行装法，确认后发布。", async () => {
    await page.locator(".pack-studio-link").click();
    await wait("#ops-content");
    await page.locator("#new-activity").click();
    const draft = await prompt("为美国站做一场最后一格行李解谜，命名为「江边周末」，行李包 4 格，目标是拍照、避雨和挡风，每人整场 1 次，英语，奖品为 15 美元券 2 张，中奖率 100%。");
    assert.match(draft.source, /qwen-flash/);
    await page.locator("#draft").getByText(/找到 3 种基本装法/).waitFor();
    await page.locator(".draft-panel details > summary").click();
    await shot("OPS-03", page, true);
    activity = await publish();
    assert(activity.startsWith("us_packing_"));
    assert.equal((await request("/api/activity?activity_id=" + activity)).config.tiers[0].probability, 1);
    await page.locator("#play-link").click();
    await wait(".bag-panel");
  });

  await chapter("play", "外套、伞和相机共五格。把外套穿上，连笔记本也能带走。过关后可以拍照并保存明信片。", async () => {
    for (const item of ["jacket", "umbrella", "camera"]) {
      await pick(page, item);
      await pause(400);
    }
    await check(page);
    await page.getByText(/还差 1 格，拉链合不上/).waitFor();
    await shot("over-capacity");
    await pause(1500);
    await page.locator('[data-remove="jacket"]').dragTo(page.locator('[data-drop="wear"]'));
    await page.locator('.wear-zone').getByText(/防风外套/).waitFor();
    await pick(page, "notebook");
    await check(page);
    await wait("#arrival-title");
    await page.getByText(/包里省出 2 格/).waitFor();
    await page.locator('[data-action="photo"]').click();
    await page.locator(".arrival-art img").evaluate(img => img.decode());
    await page.locator(".arrival-card").screenshot({ path: resolve(shots, "CR-02.png"), animations: "disabled" });
    const saved = page.waitForEvent("download");
    await page.locator('[data-action="save"]').click();
    assert.match((await saved).suggestedFilename(), /^最后一格-.*\.png$/);
    await page.locator('[data-action="share"]').click();
    await page.getByText("同题链接已复制。").waitFor();
    shareUrl = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(new URL(shareUrl).searchParams.get("bag"), "umbrella,camera,notebook~jacket");
  });

  await chapter("alternate", "同题还有另一种装法。风雨衣同时解决雨和风，与相机各占两格。", async () => {
    await page.locator('[data-action="again"]').click();
    await shellRoute();
    await page.getByText(/风雨衣同时挡风、挡雨/).waitFor();
    await shot("alternate-solution");
  });

  await chapter("draw", "抽奖概率与库存事前公示。成功参与扣一次，奖品和记录由服务返回。", async () => {
    await page.locator('.pack-rewards [data-action="rules"]').click();
    await wait("#info-dialog[open]");
    await shot("CX-E02");
    await page.locator('[data-close]').click();
    await page.route("**/api/draw", async route => { await pause(1750); await route.continue(); }, { times: 1 });
    await page.locator('[data-action="draw"]').click();
    await page.getByText("正在查询结果…", { exact: true }).waitFor();
    assert(await page.locator('[data-action="draw"]').isDisabled());
    await shot("CX-E10");
    await page.locator(".prize-outcome").getByText(/抽中 15 USD 优惠券/).waitFor();
    await page.getByText(/抽奖机会已用完/).waitFor();
    await shot("CX-E06");
    await page.locator('.pack-rewards [data-action="history"]').click();
    await page.getByText(/模拟结账时选择使用/).waitFor();
    await shot("CX-E04");
    await page.locator('[data-close]').click();
    const player = await page.evaluate(() => localStorage.getItem("packing-player"));
    const profile = await request("/api/player?activity_id=" + activity + "&user_id=" + player);
    assert.equal(profile.remaining_chances, 0);
    originalReceipt = profile.history[0].receipt_id;
  });

  await chapter("modify", "活动进行中，把基础次数由 1 改成 2。刷新后，历史奖品与已用次数保留。", async () => {
    await page.locator(".pack-studio-link").click();
    await wait("#ops-content");
    await prompt("现在把每人基础参与机会从 1 次改成 2 次，其余保持。");
    await page.locator(".draft-panel").screenshot({ path: resolve(shots, "OPS-04.png"), animations: "disabled" });
    await pause(1500);
    await publish();
    await page.locator("#play-link").click();
    await wait(".bag-panel");
    await shellRoute();
    await page.locator('.pack-rewards [data-action="history"]').click();
    await page.getByText(/已用 1 次 · 剩余抽奖机会 1/).waitFor();
    await page.getByText(originalReceipt.slice(0, 8), { exact: false }).waitFor();
    await shot("OPS-05");
    await page.locator('[data-close]').click();
  });

  await chapter("retry", "模拟服务已处理但响应断开。再次查询使用原请求编号，恢复结果，不重复扣次数。", async () => {
    await page.route("**/api/draw", async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("failed");
    }, { times: 1 });
    await page.locator('[data-action="draw"]').click();
    await page.getByText(/这次抽奖的结果还没收到/).waitFor();
    await shot("CX-E09");
    await pause(1600);
    await page.locator('[data-action="draw"]').click();
    await page.locator(".prize-outcome").getByText(/这次没有抽中奖品/).waitFor();
    await shot("CX-E05");
    const stats = await request("/api/stats?activity_id=" + activity);
    assert.equal(stats.total_draws, 2);
    assert.equal(stats.tiers[0].issued, 1);
    await shot("CX-E12");
    await request("/api/draw", { activity_id: activity, user_id: "demo_second_player", pack: { packed: ["camera", "shell"] } });
    await page.reload();
    await wait(".bag-panel");
    await page.locator('.pack-nav [data-action="rules"]').click();
    await page.locator("#info-dialog").getByText("已发完", { exact: true }).waitFor();
    await shot("CX-E08");
    await page.locator('[data-close]').click();
  });

  await chapter("stock-change", "撤掉风雨衣，程序找出唯一剩下的装法。再撤掉伞，程序发现无人能避雨并拦截发布。", async () => {
    await page.locator(".pack-studio-link").click();
    await wait("#ops-content");
    await prompt("撤掉连帽风雨衣，其他配置保持。");
    await page.locator("#draft").getByText(/找到 1 种基本装法/).waitFor();
    await page.locator("#draft .ops-packing").screenshot({ path: resolve(shots, "packing-proof.png"), animations: "disabled" });
    await pause(1700);
    await publish();
    await prompt("撤掉折叠伞。", ".draft-panel .notice.error");
    await page.getByText(/关卡无解.*能避雨/).waitFor();
    assert.equal(await page.locator('[data-action="publish"]').count(), 0);
    await shot("packing-blocked");
  });

  await chapter("controls", "超过 100% 的概率会被拦截。回滚产生新版本，既有参与与发放保留。", async () => {
    await prompt("把各档中奖概率改成 65%、50%。", ".draft-panel .notice.error");
    await page.getByText(/合计超过 100%/).waitFor();
    assert.equal(await page.locator('[data-action="publish"]').count(), 0);
    await shot("OPS-02", page, true);
    await page.locator("#version-list summary").click();
    await page.locator('[data-rollback="1"]').click();
    await page.locator("[data-confirm-rollback]").click();
    await page.getByText(/已恢复配置 · v/).waitFor();
    assert.equal((await request("/api/activity?activity_id=" + activity)).version, 4);
    assert.equal((await request("/api/stats?activity_id=" + activity)).total_draws, 3);
    await page.locator("#version-list summary").click();
    await shot("OPS-06", page, true);
  });

  await chapter("reuse", "复制至巴西站后，币种、时区和活动语言随站点更新。每个站点使用独立库存。", async () => {
    await prompt("把当前活动复制到巴西站，币种换为巴西雷亚尔，使用圣保罗时间和葡萄牙语。");
    await page.locator("#draft").getByText("America/Sao_Paulo", { exact: true }).first().waitFor();
    await page.locator(".draft-panel").screenshot({ path: resolve(shots, "OPS-07.png"), animations: "disabled" });
    await pause(1300);
    const copied = await publish();
    assert.notEqual(copied, activity);
    const site = await request("/api/activity?activity_id=" + copied);
    assert.equal(site.config.tiers[0].reward.currency, "BRL");
    assert.deepEqual(site.config.locales, ["pt"]);
    assert.equal(site.stats.total_draws, 0);
    await shot("OPS-08");
  });

  await chapter("checker", "使用官方 checker、64 线程和官方参数复跑，核对零超发、次数上限与统计一致。", async () => {
    await page.setContent('<body style="background:#1d2f23;color:#fff0df;font-family:Microsoft YaHei;padding:24px"><h1>官方 O4 压测复跑</h1><p>最后一格 · 本机独立测试服务</p><pre style="white-space:pre-wrap" id="terminal"></pre></body>');
    const cli = spawn("python", ["tools/check.py", checker, "--port", "8012", "--report", ".local/verification/recorded-run.json"], {
      windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" }
    });
    let output = "";
    const ended = new Promise((resolveRun, reject) => {
      cli.once("error", reject);
      cli.once("close", resolveRun);
    });
    const updates = async stream => {
      stream.setEncoding("utf8");
      for await (const part of stream) {
        output += part;
        await page.locator("#terminal").evaluate((element, text) => {
          element.textContent = text;
        }, output.trim().split("\n").slice(-26).join("\n"));
      }
    };
    const [exitCode] = await Promise.all([ended, updates(cli.stdout), updates(cli.stderr)]);
    assert.equal(exitCode, 0);
    assert(output.includes("结论：通过门槛"));
    await shot("official-checker");
    await pause(3400);
  });
  assert.deepEqual(errors, []);
} finally {
  await context.close();
  if (video) await video.saveAs(resolve(work, "browser-demo.webm"));
  await writeFile(resolve(work, "chapters.json"), JSON.stringify(chapters, null, 2), "utf-8");
}

try {
  const mobile = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, deviceScaleFactor: 1 });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(shareUrl);
  await mobilePage.locator('[data-action="friend"]').waitFor();
  await mobilePage.locator('[data-action="friend"]').click();
  await mobilePage.locator("#info-dialog").getByText(/笔记本/).waitFor();
  await mobilePage.locator("[data-close]").click();
  await shellRoute(mobilePage);
  await mobilePage.getByText(/风雨衣同时挡风、挡雨/).waitFor();
  for (const language of [null, "en"]) {
    if (language) await mobilePage.locator('[data-action="language"]').click();
    assert(await mobilePage.evaluate(() => document.documentElement.scrollWidth <= 375), "mobile width overflow");
  }
  await mobilePage.locator('[data-action="language"]').click();
  await shot("CX-E11", mobilePage, true);
  await mobilePage.locator('[data-action="practice"]').click();
  await mobilePage.getByText("清晨上山脊", { exact: true }).waitFor();
  for (const item of ["bottle", "notebook"]) await pick(mobilePage, item);
  await mobilePage.locator('.gear-card:has([data-gear="jacket"]) [data-wear="jacket"]').click();
  await check(mobilePage);
  await mobilePage.getByText("到了山脊。").waitFor();
  assert.equal(await mobilePage.locator('[data-action="draw"]').count(), 0);
  await mobile.close();

  const boundary = new ActivityStore(":memory:");
  for (const [id, day] of [["future_demo", "2090-01-01"], ["expired_demo", "2020-01-01"]]) {
    const config = demoConfig();
    config.activity_id = id;
    config.time_window = isoWindow(day, day, config.time_window.timezone);
    boundary.add(config, "测试时间窗口");
  }
  const server = makeServer(boundary);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const statePage = await browser.newPage({ viewport: { width: 1250, height: 820 } });
    for (const [id, message, filename] of [
      ["future_demo", "活动尚未开始", "CX-E07-upcoming"], ["expired_demo", "活动已经结束", "CX-E07-ended"]
    ]) {
      await statePage.goto("http://127.0.0.1:" + server.address().port + "/?activity=" + id);
      await statePage.locator("#pack-activity").getByText(message).waitFor();
      await shot(filename, statePage);
    }
    await statePage.close();
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
  }
} finally {
  await browser.close();
}
console.log("两种装法、下一关、百炼预览拦截、分享与下载、375px、断网恢复和官方复跑均验证通过。");
