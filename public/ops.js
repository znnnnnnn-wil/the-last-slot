import { $, api, h, idQuery, labelReward, percent, toast, useDialog } from "/shared.js";
import { demoActivityId, gear, goals, scenes, solvePacking } from "/packing-rules.js";

const initial = new URLSearchParams(location.search).get("activity");
const state = {
  meta: null, activities: [], id: undefined, current: null, versions: [],
  draft: null, busy: false, error: "", token: sessionStorage.getItem("style-ops-access") ?? ""
};
const dialog = $("#ops-dialog");
const gearDialog = $("#gear-dialog");
const activityPicker = $("#activity-picker");
const activityTrigger = $("#activity-trigger");
useDialog(dialog);
useDialog(gearDialog);
const labels = {
  "limits.per_user_draws": "基础参与次数", "limits.per_user_wins": "最多中奖次数", "limits.reset_period": "次数重置",
  "time_window.start": "开始时刻", "time_window.end": "结束时刻", "time_window.timezone": "站点时区",
  region: "站点", locales: "活动语言", default_locale: "默认语言", activity_id: "活动 ID",
  campaign_name: "活动名称", challenge: "穿搭主题", gameplay: "玩法", "packing.scene": "场景",
  "packing.slots": "行李容量", "packing.goals": "出行目标", "packing.items": "候选装备"
};
const statuses = { open: "进行中", upcoming: "未开始", ended: "已结束" };
const draftActions = {
  generated: "新活动", modified: "进行中修改", reused: "跨站复制",
  clarification_required: "需要澄清", blocked: "配置已拦截"
};
const examples = {
  new: [
    ["新建江边解谜", "为美国站做一场最后一格行李解谜，主题为雨天江边，行李包 4 格，目标是拍照、避雨和挡风，每人每天 1 次抽奖，奖品为 15 美元券 100 张，英语。"],
    ["山脊练习题", "为新加坡站新建最后一格行李解谜，清晨徒步去山脊，背包 3 格，目标是带水、记路线和挡风，每人整场 1 次，奖品是 10 新加坡元券 150 张。"],
    ["多站点澄清", "给加拿大和法国站做一个最后一格行李解谜，配置一样。"]
  ],
  existing: [
    ["把次数改成 2", "把每人基础参与机会从 1 次改成 2 次，其他配置保持。"],
    ["撤掉风雨衣", "撤掉连帽风雨衣，其他配置保持。"],
    ["检查无解拦截", "同时撤掉连帽风雨衣和折叠伞，其他配置保持。"],
    ["追加头奖 30 份", "头奖库存追加 30 份，其他保持。"],
    ["新增奖品", "新增一档 200 积分，库存 30 份，中奖概率 10%。"],
    ["复制到澳洲站", "把当前活动复制到澳大利亚站，币种换为澳元，使用悉尼时间和英语。"],
    ["试试拦截", "把三档中奖概率改为 60%、30%、20%。"]
  ]
};

function ops(path, options = {}) {
  return api(path, { ...options, token: state.token });
}

function siteName(id) {
  return state.meta?.sites[id]?.names[0] ? state.meta.sites[id].names[0] + "站" : (id || "—");
}

function pair(name, data) {
  return "<dt>" + h(name) + "</dt><dd>" + h(data) + "</dd>";
}

function scalar(value, path = "", assumptions) {
  if (path.endsWith(".probability") && typeof value === "number") return percent(value);
  if (/^tiers\[\d+\]$/.test(path) && value?.reward) {
    const suggested = (...fields) => fields.some(field => assumptions?.has(path + "." + field)) ? "（建议）" : "";
    return labelReward(value.reward) + suggested("reward.type", "reward.currency") +
      " · 库存 " + value.stock_total + suggested("stock_total") +
      " · 中奖概率 " + percent(value.probability) + suggested("probability");
  }
  if (path.endsWith(".reward.type") && value === "coupon") return "优惠券";
  if (path === "region") return siteName(value);
  if (path === "limits.reset_period") return value === "daily" ? "每日重置" : "整场累计";
  if (path === "limits.per_user_wins" && value === null) return "不限";
  if (path === "challenge") {
    const item = state.meta?.challenges[value];
    return item ? item.day + " → " + item.night : value;
  }
  if (path === "packing.scene") return scenes[value]?.title[0] ?? value;
  if (path === "packing.slots" && value !== null) return value + " 格";
  const list = path.startsWith("packing.items") ? gear : path.startsWith("packing.goals") ? goals : null;
  if (list) {
    const name = key => list[key]?.zh ?? key;
    return Array.isArray(value) ? value.map(name).join("、") : name(value) ?? "—";
  }
  if (Array.isArray(value)) return value.join("、");
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return value ?? "—";
}

function fieldName(path) {
  const tier = path.match(/^tiers\[(\d+|\*)\](?:\.(.+))?$/);
  if (tier) {
    const name = tier[1] === "*" ? "全部档位" : "第 " + (Number(tier[1]) + 1) + " 档";
    if (!tier[2]) return name + "奖品";
    const property = { probability: "中奖概率", stock_total: "总库存", "reward.type": "奖品类型",
      "reward.currency": "奖品币种", "reward.value": "奖品面额" }[tier[2]] ?? tier[2];
    return name + " · " + property;
  }
  return labels[path.replace(/\[\d+\]$/, "")] ?? path;
}

function renderSummary() {
  const current = state.current;
  const issued = current?.stats.tiers.reduce((sum, item) => sum + item.issued, 0) ?? 0;
  const metrics = [
    ["站点", siteName(current?.config.region)], ["活动状态", statuses[current?.status] ?? "配置草稿"],
    ["已参与次数", current?.stats.total_draws ?? "—"], ["已发奖品", current ? issued : "—"]
  ];
  $("#stats-summary").innerHTML = metrics.map(([label, value]) =>
    '<div class="panel metric"><span>' + h(label) + "</span><strong>" + h(value) + "</strong></div>"
  ).join("");
}

function tierTable(config, stats) {
  const rows = config.tiers.map(tier => {
    const issued = stats?.tiers.find(item => item.prize_id === tier.prize_id)?.issued;
    return "<tr><td>" + h(labelReward(tier.reward)) + "</td><td>" + percent(tier.probability) +
      "</td><td>" + tier.stock_total + (issued === undefined ? "" : "（已发 " + issued + "）") + "</td></tr>";
  }).join("");
  return '<div class="table-wrap"><table><thead><tr><th>奖品</th><th>概率</th><th>库存</th></tr></thead><tbody>' +
    rows + "</tbody></table></div>";
}

function overview(config) {
  return pair("活动", config.campaign_name || state.meta.games[config.gameplay]) +
    pair("玩法", state.meta.games[config.gameplay] || "测试活动") +
    pair("站点", siteName(config.region)) + pair("币种", state.meta.sites[config.region]?.currency ?? "—") +
    pair("时区", config.time_window.timezone ?? "UTC") + pair("语言", config.locales?.join(" / ") ?? "—") +
    pair("活动时间", config.time_window.start + " 至 " + config.time_window.end) +
    pair("参与规则", config.limits.per_user_draws + " 次 / " + scalar(config.limits.reset_period, "limits.reset_period") +
      " · 最多中奖 " + (config.limits.per_user_wins ?? "不限"));
}

function packingPreview(level, proof) {
  if (!level) return "";
  const result = proof ?? (() => {
    const { solutions, minimumSlots } = solvePacking(level);
    return { solution_count: solutions.length, minimum_slots: minimumSlots, examples: solutions.slice(0, 3) };
  })();
  return '<section class="ops-packing"><h4>行李关卡</h4><dl>' +
    pair("场景", scalar(level.scene, "packing.scene")) + pair("容量", scalar(level.slots, "packing.slots")) +
    pair("出行目标", scalar(level.goals, "packing.goals")) + pair("候选装备", scalar(level.items, "packing.items")) +
    '</dl><p class="notice good">可通关 · 找到 ' + result.solution_count + " 种基本装法，最少用 " +
    result.minimum_slots + ' 格。</p><ul class="packing-examples">' + result.examples.map(({ packed, worn }) =>
    "<li>" + h((packed.length ? "装进包里 · " + packed.map(id => gear[id].zh).join("、") : "包内留空") +
      (worn ? "，穿在身上 · " + gear[worn].zh : "")) + "</li>").join("") + "</ul></section>";
}

function showGearLibrary() {
  const inLevel = new Set(state.current?.config.packing?.items);
  $("#gear-library").innerHTML = Object.entries(gear).map(([id, item]) => {
    const [column, row] = item.tile;
    const attributes = [item.slots + " 格", ...item.goals.map(goal => goals[goal].zh)];
    if (item.wearable) attributes.push("可穿在身上");
    return '<li><span class="gear-library-art" aria-hidden="true" style="background-position:' +
      column * 50 + "% " + row * 100 + '%"></span><div><div class="gear-library-name"><strong>' +
      h(item.zh) + "</strong>" + (inLevel.has(id) ? '<span class="badge">本关已用</span>' : "") +
      '</div><p class="muted">' + h(attributes.join(" · ")) + "</p></div></li>";
  }).join("");
  gearDialog.showModal();
}

function renderCurrent() {
  const current = state.current;
  const versionList = $("#version-list");
  const demo = state.activities.find(({ config }) => config.activity_id === demoActivityId);
  const playId = current?.config.gameplay === "packing" ? current.config.activity_id : demo?.config.activity_id;
  $("#play-link").href = playId ? "/?activity=" + encodeURIComponent(playId) : "/";
  $("#version-badge").textContent = current ? "v" + current.version : "新活动";
  if (!current) {
    $("#current-config").innerHTML = '<h2>活动配置</h2><p class="muted">输入需求后，在预览中确认活动参数。</p>';
    versionList.innerHTML = '<h2>版本历史</h2><p class="muted">确认发布后生成首个版本。</p>';
    return;
  }
  const { config, stats, version } = current;
  $("#current-config").innerHTML = "<h2>当前生效配置</h2><dl>" + overview(config) + "</dl>" +
    packingPreview(config.packing) + tierTable(config, stats);
  const versions = state.versions.map(item => {
    const tag = "v" + item.version;
    const details = '<span class="version-details"><strong>' + h(tag + " · " + item.reason) +
      '</strong><time datetime="' + h(item.saved_at) + '">' +
      h(new Date(item.saved_at).toLocaleString("zh-CN")) + "</time></span>";
    if (item.version === version) {
      return '<li class="version version-current">' + details + '<span class="badge">生效中</span></li>';
    }
    return '<li><button class="version version-restore" type="button" data-rollback="' + item.version +
      '" data-activity-id="' + h(config.activity_id) + '" data-expected-version="' + version +
      '" aria-label="' + h("恢复到 " + tag + " · " + item.reason) + '">' +
      details + '<span class="version-action" aria-hidden="true">恢复此版本</span></button></li>';
  }).join("");
  const hint = state.versions.length === 1 ? '<p class="version-hint muted">发布修改后，可点击旧版本恢复。</p>' : "";
  const previous = versionList.querySelector("details");
  const versionKey = config.activity_id + ":" + version;
  const open = previous?.dataset.versionKey === versionKey && previous.open;
  versionList.innerHTML = '<details data-version-key="' + h(versionKey) + '"' + (open ? " open" : "") +
    '><summary class="version-summary"><strong>版本历史</strong><span class="badge">当前版本 v' + h(version) +
    '</span></summary><ul class="version-history">' + versions + "</ul>" + hint + "</details>";
}

function renderDraft() {
  const draft = state.draft;
  const element = $("#draft");
  if (state.error) {
    element.innerHTML = '<div class="draft-panel"><p class="notice error" role="alert">' + h(state.error) + "</p></div>";
    return;
  }
  if (!draft) {
    element.innerHTML = "";
    return;
  }
  const notice = draft.notices.map(message => '<p class="notice">' + h(message) + "</p>").join("");
  if (!draft.config) {
    element.innerHTML = '<div class="draft-panel"><h3>' + h(draftActions[draft.status]) + "</h3>" + notice +
      draft.issues.map(item => '<p class="notice error" role="alert">' + h(item.message) + "</p>").join("") + "</div>";
    return;
  }
  const config = draft.config;
  const differences = draft.changes.filter(entry => entry.path !== "assumptions");
  const assumedFields = new Set(config.assumptions.map(item => item.path));
  let changes = "";
  if (differences.length) {
    changes = '<h4>发布前后的差异</h4><div class="table-wrap"><table><thead><tr><th>字段</th><th>发布前</th><th>发布后</th></tr></thead><tbody>' +
      differences.map(({ path, before, after }) => "<tr><td>" + h(fieldName(path)) + '</td><td class="before">' +
      h(scalar(before, path)) + '</td><td class="after">' + h(scalar(after, path, assumedFields)) + "</td></tr>").join("") +
      "</tbody></table></div>";
  }
  let assumptions = "";
  if (config.assumptions.length) {
    assumptions = '<details><summary>系统补全了 ' + config.assumptions.length + " 项</summary><ul>" +
      config.assumptions.map(item => "<li><strong>" + h(fieldName(item.path)) + "</strong> · " +
        h(scalar(item.path.endsWith(".probability") ? Number(item.value) : item.value, item.path)) +
        " · " + h(item.reason) + "</li>").join("") + "</ul></details>";
  }
  const assurance = draft.status === "modified"
    ? "确认后产生新版本，已有参与和发奖记录继续使用。"
    : "确认后以新活动发布，拥有独立库存和参与记录。";
  element.innerHTML = '<div class="draft-panel"><div class="card-top"><h3>' + h(draftActions[draft.status]) +
    '预览</h3></div><p class="notice good">配置校验通过 · ' +
    h(assurance) + "</p>" + notice + changes + '<dl class="draft-overview">' +
    overview(config) + "</dl>" + packingPreview(config.packing, draft.packing_proof) + tierTable(config) + assumptions +
    '<div class="inline-buttons"><button class="button subtle" type="button" data-action="discard">放弃草稿</button>' +
    '<button class="button primary" type="button" data-action="publish">确认发布</button></div></div>';
}

function activityName(config) {
  return config.campaign_name || state.meta.games[config.gameplay] || "测试活动";
}

function activityDetails({ config, version }) {
  return '<span class="activity-option"><strong>' + h(activityName(config)) + '</strong><span class="activity-option-meta">' +
    h(siteName(config.region)) + '<span class="activity-version">v' + h(version) + '</span></span></span>';
}

function renderActivityPicker() {
  const create = '<span class="activity-create"><span class="activity-create-icon" aria-hidden="true">＋</span>新建活动</span>';
  const trash = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
    ' stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16m-10-3h4m4 3-1 13H7L6 7m4 4v5m4-5v5"/></svg>';
  $("#activity-trigger-content").innerHTML = state.current ? activityDetails(state.current) : create;
  const rows = state.activities.map(item => {
    const id = item.config.activity_id;
    const current = id === state.id;
    const activity = current ? state.current : item;
    const label = activityName(activity.config) + " · " + siteName(activity.config.region) + " · v" + activity.version;
    return '<li class="activity-row"' + (current ? ' data-current="true"' : "") + '><button class="activity-choice" type="button"' +
      ' data-activity-choice="' + h(id) + '"' + (current ? ' aria-current="true"' : "") + '>' + activityDetails(activity) +
      (current ? '<span class="activity-check" aria-hidden="true">✓</span>' : "") + '</button>' +
      '<button class="activity-delete" type="button" data-delete-activity="' + h(id) + '" aria-haspopup="dialog" aria-label="' +
      h("删除活动「" + label + "」") + '">' + trash + '</button></li>';
  }).join("");
  $("#activity-options").innerHTML = '<li class="activity-row"><button class="activity-choice" type="button" data-activity-choice="">' +
    create + "</button></li>" + rows;
}

function defaultActivityId() {
  const fallback = state.activities.find(item => item.current) ??
    state.activities.find(({ config }) => config.activity_id === demoActivityId) ?? state.activities[0];
  return fallback?.config.activity_id;
}

function render() {
  $("#ops-load").hidden = true;
  $("#ops-content").hidden = false;
  renderActivityPicker();
  const items = examples[state.id ? "existing" : "new"];
  $("#prompt-examples").innerHTML = items.map(([label], index) =>
    '<button class="chip" type="button" data-example="' + index + '">' + h(label) + "</button>"
  ).join("");
  $("#composer-hint").textContent = state.id
    ? "写下要改的内容，先检查字段差异，再确认发布。"
    : "描述站点、玩法和活动规则，可以从下面的示例开始。";
  $("#prompt").placeholder = state.id ? "例如：撤掉连帽风雨衣。" : "例如：为美国站做一场最后一格行李解谜。";
  renderSummary();
  renderCurrent();
  renderDraft();
}

async function choose(id, discard = true) {
  let current = null;
  let versions = [];
  if (id) {
    const [active, history] = await Promise.all([
      api("/api/activity" + idQuery(id)), ops("/api/ops/versions" + idQuery(id))
    ]);
    if (!discard && state.id !== id) return;
    current = active;
    versions = history.versions;
  }
  if (discard) {
    state.draft = null;
    state.error = "";
    $("#prompt").value = "";
  }
  state.id = id;
  state.current = current;
  state.versions = versions;
  const locationUrl = new URL(location.href);
  if (id) locationUrl.searchParams.set("activity", id);
  else locationUrl.searchParams.delete("activity");
  history.replaceState(null, "", locationUrl);
  render();
}

async function load(wanted = initial) {
  try {
    const [meta, { activities }] = await Promise.all([api("/api/meta"), ops("/api/ops/activities")]);
    state.meta = meta;
    state.activities = activities;
    const id = activities.some(item => item.config.activity_id === wanted) ? wanted : defaultActivityId();
    await choose(id);
  } catch (error) {
    const element = $("#ops-load");
    element.hidden = false;
    if (error.status === 401) {
      element.innerHTML = '<form id="access-form"><label for="ops-token">输入运营访问令牌</label><div class="access-input">' +
        '<input id="ops-token" type="password" autocomplete="off" required><button class="button primary">打开工作台</button></div></form>';
      $("#access-form").addEventListener("submit", event => {
        event.preventDefault();
        state.token = $("#ops-token").value;
        sessionStorage.setItem("style-ops-access", state.token);
        load();
      });
    } else {
      element.textContent = error.message || "运营台暂时无法载入，请刷新重试。";
    }
  }
}

function setBusy(busy, text = "生成预览") {
  state.busy = busy;
  $("#preview-button").disabled = busy;
  $("#preview-button").textContent = text;
  activityPicker.inert = busy;
  $("#new-activity").disabled = busy;
  for (const button of document.querySelectorAll(".version-restore")) button.disabled = busy;
  const publish = $('[data-action="publish"]');
  if (publish) publish.disabled = busy;
}

async function sendPreview(event) {
  event.preventDefault();
  if (state.busy) return;
  state.draft = null;
  state.error = "";
  renderDraft();
  setBusy(true, "正在生成并校验…");
  try {
    state.draft = await ops("/api/ops/preview", { body: { text: $("#prompt").value, activity_id: state.id } });
  } catch (error) {
    state.error = error.message;
  } finally {
    setBusy(false);
    renderDraft();
  }
}

async function runWrite(path, body, message) {
  setBusy(true, "正在保存…");
  try {
    const result = await ops(path, { body });
    state.draft = null;
    await load(result.config.activity_id);
    toast(message + " · v" + result.version);
  } catch (error) {
    toast(error.message);
    if (error.error === "version_conflict" && state.id) await choose(state.id, false);
  } finally {
    setBusy(false);
  }
}

function confirmDelete(id) {
  const item = state.id === id ? state.current : state.activities.find(({ config }) => config.activity_id === id);
  if (!item) return;
  const { config, version } = item;
  $("#ops-dialog-title").textContent = "删除活动？";
  $("#ops-dialog-content").innerHTML = '<p id="ops-dialog-message"><strong>' + h(activityName(config)) + '</strong> · ' +
    h(siteName(config.region)) + ' · v' + h(version) + '。确认后会删除该活动及其版本、参与和发奖记录。</p>' +
    '<div class="inline-buttons"><button class="button subtle" type="button" data-close autofocus>取消</button>' +
    '<button class="button danger" type="button" data-confirm-delete="' + h(id) + '" data-expected-version="' +
    h(version) + '">确认删除</button></div>';
  dialog.showModal();
}

async function applyActivityList(activities) {
  state.activities = activities;
  const selected = activities.find(({ config }) => config.activity_id === state.id);
  if (state.id && !selected) await choose(defaultActivityId());
  else if (selected && selected.version !== state.current.version) await choose(state.id, false);
  else renderActivityPicker();
}

async function deleteActivity(id, version) {
  dialog.close();
  setBusy(true, "正在删除…");
  try {
    const { activities } = await ops("/api/ops/delete", { body: { activity_id: id, expected_version: version } });
    await applyActivityList(activities);
    toast("活动已删除");
  } catch (error) {
    toast(error.message);
    if (error.status === 404 || error.status === 409) {
      try {
        const { activities } = await ops("/api/ops/activities");
        await applyActivityList(activities);
      } catch (refreshError) {
        toast(refreshError.message);
      }
    }
  } finally {
    setBusy(false);
    activityTrigger.focus();
  }
}

activityPicker.addEventListener("click", async event => {
  if (state.busy) return;
  const selection = event.target.closest("[data-activity-choice]");
  if (!selection) return;
  const id = selection.dataset.activityChoice || undefined;
  activityPicker.open = false;
  if (id === state.id) {
    activityTrigger.focus();
    return;
  }
  setBusy(true, "正在读取…");
  try {
    await choose(id);
  } catch (error) {
    toast(error.message);
  } finally {
    setBusy(false);
    (id ? activityTrigger : $("#prompt")).focus();
  }
});

activityPicker.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !activityPicker.open) return;
  activityPicker.open = false;
  activityTrigger.focus();
});

$("#new-activity").addEventListener("click", async () => {
  await choose(undefined);
  $("#prompt").focus();
});
$("#prompt-form").addEventListener("submit", sendPreview);
$("#gear-library-button").addEventListener("click", showGearLibrary);

document.addEventListener("click", async event => {
  if (!activityPicker.contains(event.target) && !dialog.contains(event.target)) activityPicker.open = false;
  const button = event.target.closest("button");
  if (!button || state.busy) return;
  if (button.dataset.deleteActivity) {
    confirmDelete(button.dataset.deleteActivity);
    return;
  }
  if (button.dataset.confirmDelete) {
    await deleteActivity(button.dataset.confirmDelete, Number(button.dataset.expectedVersion));
    return;
  }
  if (button.dataset.example !== undefined) {
    $("#prompt").value = examples[state.id ? "existing" : "new"][Number(button.dataset.example)][1];
    $("#prompt").focus();
  }
  if (button.dataset.rollback) {
    const version = Number(button.dataset.rollback);
    $("#ops-dialog-title").textContent = "恢复到 v" + version + "？";
    $("#ops-dialog-content").innerHTML = '<p id="ops-dialog-message">确认后，v' + version +
      ' 的配置将作为新版本生效，已有参与、中奖和发放记录会保留。</p>' +
      '<div class="inline-buttons"><button class="button subtle" type="button" data-close autofocus>取消</button>' +
      '<button class="button primary" type="button" data-confirm-rollback="' + version +
      '" data-activity-id="' + h(button.dataset.activityId) + '" data-expected-version="' +
      Number(button.dataset.expectedVersion) + '">确认恢复</button></div>';
    if (!dialog.open) dialog.showModal();
  }
  if (button.dataset.confirmRollback) {
    dialog.close();
    await runWrite("/api/ops/rollback", {
      activity_id: button.dataset.activityId, version: Number(button.dataset.confirmRollback),
      expected_version: Number(button.dataset.expectedVersion)
    }, "已恢复配置");
  }
  switch (button.dataset.action) {
    case "discard":
      state.draft = null; renderDraft(); break;
    case "publish":
      if (state.draft?.draft_id) await runWrite("/api/ops/publish", { draft_id: state.draft.draft_id }, "已发布");
      break;
  }
});

window.addEventListener("focus", () => {
  if (state.id && !state.draft && !state.busy && !activityPicker.open) choose(state.id, false).catch(() => {});
});

await load();
