import { $, api, download, h, idQuery, labelReward, percent, toast, useDialog } from "/shared.js";
import { assessPacking, demoActivityId, gear, goals, scenes, starterLevel } from "/packing-rules.js";

const copy = {
  brand: ["最后一格", "The Last Slot"], rules: ["活动规则", "Rules"], studio: ["运营台 ↗", "Studio ↗"],
  kicker: ["行李解谜", "Packing puzzle"], fictional: ["活动演示 · 商品和奖品均为虚构", "Demo · Fictional products and prizes"],
  load: ["正在打开行李包…", "Opening the bag…"], retry: ["重试", "Try again"], close: ["关闭", "Close"],
  riverHint: ["午后有雨，傍晚起风。", "Rain this afternoon, winds by dusk."],
  ridgeHint: ["山脊上风大，岔路多。", "A windy ridge with winding trails."],
  briefing: ["行李只有 {slots} 格。想办法{goals}，拉上拉链解锁明信片。", "You have {slots} slots. Meet these goals to unlock a postcard: {goals}."],
  puzzle: ["我的行李包", "My travel bag"], reset: ["清空", "Empty bag"],
  shelf: ["可选装备", "Pick your gear"], how: ["点一下放进包里，再点取出。也可以拖动。", "Tap to pack, tap again to remove. You can drag items, too."],
  used: ["已用空间", "Space used"], worn: ["穿在身上", "Wear it"], noWorn: ["可以穿一件，不占行李格。", "Wear one layer without using bag space."],
  waitingWear: ["拖到这里，或点物品下方的「穿上」。", "Drop a layer here or select Wear below it."],
  inBag: ["包里", "Packed"], onYou: ["身上", "Wearing"], slots: ["{n} 格", "{n} slots"],
  wear: ["穿上", "Wear"], takeOff: ["脱下", "Take off"], about: ["用途", "Details"], remove: ["取出", "Remove"],
  outside: ["还塞不下", "Doesn't fit"], overflow: ["还差 {n} 格，拉链合不上。", "You need {n} more slots before you can zip up."],
  missing: ["还差「{names}」。", "Still missing: {names}."],
  hint: ["衣服可以穿在身上。看看有没有一件装备能解决两个目标。", "You can wear a layer. Look for gear that helps with two goals."],
  check: ["拉上拉链 →", "Zip up →"], noCost: ["解谜可重试", "Retry freely"], stage: ["过关", "Packed and ready"],
  snapshot: ["拍下沿途照片", "Take a trip photo"], snapped: ["旅行的第一张照片", "Your first trip photo"],
  postcard: ["保存明信片", "Save postcard"], share: ["把这道题发给朋友", "Challenge a friend"],
  packList: ["你的出行装备", "What you brought"],
  next: ["试试下一关 →", "Try the next puzzle →"], playAgain: ["换个装法", "Try another loadout"],
  goBack: ["回活动关", "Back to the campaign"],
  practice: ["练习关 · 可反复玩", "Practice · Replay freely"],
  available: ["活动进行中", "Campaign open"], upcoming: ["活动尚未开始", "Campaign not started"],
  ended: ["活动已经结束", "Campaign ended"], remain: ["剩余抽奖机会 {n}", "{n} draws left"],
  unrelated: ["这场活动使用另一种玩法。", "This campaign uses a different game."],
  demo: ["打开行李示范关", "Open the packing demo"],
  loadError: ["暂时打不开活动，请重试。", "Couldn't open the campaign. Please try again."],
  missingActivity: ["找不到这场活动。", "This campaign is unavailable."],
  noActivity: ["暂无活动，可以前往运营台新建。", "No campaigns yet. Create one in Studio."],
  playerError: ["抽奖次数暂时读不到。", "Draw count unavailable."],
  empty: ["抽奖机会已用完。明信片仍可保存和分享。", "You're out of draws. You can still save and share the postcard."],
  prizes: ["活动抽奖", "Campaign draw"], moreRules: ["查看概率与名额", "See odds and availability"],
  draw: ["参与抽奖", "Enter draw"], drawing: ["正在查询结果…", "Checking your result…"], drawRetry: ["重试并查看原结果", "Retry to recover the result"],
  lost: ["这次抽奖的结果还没收到。重试会查询原收据。", "The result didn't arrive. Retry to check the original receipt."],
  lose: ["这次没有抽中奖品。你的旅行明信片已经解锁。", "No prize this time. Your trip postcard is ready."],
  win: ["抽中 {label}。请在抽奖记录中查看。", "You won {label}. Find it in your draw history."],
  claimInfo: ["演示权益可在模拟结账时选择使用。", "Demo rewards can be applied at mock checkout."],
  history: ["抽奖记录", "Draw history"], noHistory: ["还没有抽奖记录。", "No draws yet."], noPrize: ["未中奖", "No prize"],
  historyCount: ["已用 {used} 次 · 剩余抽奖机会 {n}", "Used {used} · {n} draws left"],
  receipt: ["收据", "Receipt"], oddsNote: ["命中已发完的档位，或已达个人中奖上限时，结果记为未中奖。", "A sold-out tier or a reached win limit counts as no prize."],
  prizeLimit: ["最多中奖 {n} 次", "Win up to {n} times"], noWinLimit: ["中奖次数不限", "No win limit"],
  daily: ["每日 {n} 次", "{n} per day"], total: ["整场 {n} 次", "{n} for the campaign"],
  soldOut: ["已发完", "Sold out"], allSoldOut: ["奖品已全部发完。", "All prizes have been claimed."],
  left: ["剩余 {n} 份", "{n} left"], odds: ["中奖概率", "Odds"], quota: ["剩余名额", "Availability"], prize: ["奖品", "Prize"],
  friendToast: ["朋友解开了这道题。你会怎么装？", "A friend solved this puzzle. How would you pack?"],
  seeFriend: ["看 TA 的装法", "See their loadout"], linkCopied: ["同题链接已复制。", "Challenge link copied."],
  link: ["复制同题链接", "Copy challenge link"], savedError: ["现在无法保存图片，请再试一次。", "Couldn't save the image. Try again."],
  bagSummary: ["行李用了 {used} / {max} 格", "{used} of {max} slots used"],
  combo: ["风雨衣同时挡风、挡雨，给相机留下了空间。", "Your rain shell handles wind and rain, leaving room for the camera."],
  wearSummary: ["把{item}穿在身上，包里省出 {n} 格。", "Wearing your {item} freed up {n} slots."]
};

const area = $("#pack-area");
const dialog = $("#info-dialog");
const query = new URLSearchParams(location.search);
const demoLocation = "/?activity=" + demoActivityId;
const activityWanted = query.get("activity") || undefined;
const practiceWanted = query.get("practice");
const emptyBag = () => ({ packed: [], worn: null });
const browserId = () => crypto.randomUUID?.() ?? (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
const state = {
  lang: localStorage.getItem("packing-language") === "en" ? "en" : "zh",
  user: localStorage.getItem("packing-player") || browserId(), activity: null, player: null,
  practice: null, pack: emptyBag(), checked: false, won: false, photographed: false,
  result: null, issue: "", busy: false, loading: true, failed: false
};
localStorage.setItem("packing-player", state.user);
useDialog(dialog);

const config = () => state.activity?.config;
const level = () => state.practice ? starterLevel(state.practice) : config()?.packing;
const scene = () => scenes[level()?.scene ?? "river"];
const local = values => values[state.lang === "zh" ? 0 : 1];
const itemName = id => gear[id][state.lang];
const goalName = id => goals[id][state.lang];
const separator = () => state.lang === "zh" ? "、" : ", ";
const format = (key, values = {}) => local(copy[key]).replace(/\{(\w+)\}/g, (_, name) => values[name]);

function art(id, extra = "") {
  const [column, row] = gear[id].tile;
  return '<span aria-hidden="true" class="gear-art ' + extra + '" style="background-position:' +
    column * 50 + '% ' + row * 100 + '%"></span>';
}

function showDialog(title, contents) {
  $("#dialog-title").textContent = title;
  $("#dialog-content").innerHTML = contents;
  if (!dialog.open) dialog.showModal();
}

function showProduct(id) {
  const item = gear[id];
  if (!item || !level()?.items.includes(id)) return;
  showDialog(itemName(id), art(id, "pack-dialog-art") + "<p>" + h(local(item.description)) + "</p>");
}

function locationFor(practice, pack) {
  const destination = new URL("/", location.origin);
  const id = config()?.activity_id;
  if (id) destination.searchParams.set("activity", id);
  if (practice) destination.searchParams.set("practice", practice);
  if (pack) destination.searchParams.set("bag", pack.packed.join(",") + "~" + (pack.worn ?? ""));
  return destination;
}

function friendPack() {
  const raw = new URLSearchParams(location.search).get("bag");
  if (!raw || !level() || raw.length > 100) return null;
  const parts = raw.split("~");
  if (parts.length !== 2) return null;
  const pack = { packed: parts[0] ? parts[0].split(",") : [], worn: parts[1] || null };
  return assessPacking(level(), pack).ready ? pack : null;
}

function namesIn(pack) {
  return pack.packed.map(itemName).concat(pack.worn ? itemName(pack.worn) + "（" + format("onYou") + "）" : []).join(separator());
}

function share() {
  const url = locationFor(state.practice, state.pack).href;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => toast(format("linkCopied")), () => shareDialog(url));
  } else {
    shareDialog(url);
  }
}

function shareDialog(url) {
  showDialog(format("link"), '<input class="share-input" aria-label="' + h(format("link")) + '" readonly value="' + h(url) + '">');
  $("#dialog-content input").select();
}

function gearTile(id) {
  const item = gear[id];
  const packed = state.pack.packed.includes(id);
  const worn = state.pack.worn === id;
  const active = packed || worn;
  const label = active ? format(worn ? "onYou" : "inBag") : format("slots", { n: item.slots });
  const action = item.wearable ? '<button type="button" data-wear="' + id + '">' + h(format(worn ? "takeOff" : "wear")) + "</button>" : "";
  return '<article class="gear-card' + (active ? " is-selected" : "") + '">' +
    '<button type="button" class="gear-select" draggable="true" data-gear="' + id + '" aria-pressed="' + active + '">' +
    '<span class="gear-top">' + art(id) + '<span class="gear-badge' + (active ? " active" : "") + '">' + h(label) + "</span></span>" +
    '<span class="gear-name">' + h(itemName(id)) + '</span><span class="gear-use">' +
    h(item.goals.map(goalName).join(separator())) + '</span></button><div class="gear-actions">' + action +
    '<button type="button" data-about="' + id + '">' + h(format("about")) + "</button></div></article>";
}

function bagView(result, mission) {
  let space = mission.slots;
  const tiles = [];
  const overflow = [];
  for (const id of state.pack.packed) {
    if (gear[id].slots > space) {
      overflow.push('<button class="mini-gear" type="button" data-remove="' + id + '">' + h(itemName(id)) + " ×</button>");
      continue;
    }
    space -= gear[id].slots;
    tiles.push('<button class="packed-gear" type="button" style="--gear-slots:' + gear[id].slots +
      '" data-remove="' + id + '" draggable="true" aria-label="' + h(format("remove") + " " + itemName(id)) + '">' +
      art(id) + "<span>" + h(itemName(id)) + "</span></button>");
  }
  for (let i = 0; i < space; i++) tiles.push('<span class="bag-cell" aria-hidden="true">+</span>');
  const over = result.filled > mission.slots;
  const worn = state.pack.worn;
  const goalList = mission.goals.map(id => {
    const met = !result.missing.includes(id);
    return '<li class="' + (met ? "done" : "") + '"><span aria-hidden="true">' + (met ? "✓" : "○") +
      "</span>" + h(goalName(id)) + "</li>";
  }).join("");
  return '<div class="pack-panel bag-panel">' +
    '<div class="pack-heading"><h2>' + h(format("puzzle")) + '</h2><button type="button" class="text-button" data-action="reset">' + h(format("reset")) + "</button></div>" +
    '<ul class="pack-goals">' + goalList + '</ul><div class="satchel" data-drop="bag">' +
    '<div class="satchel-caption"><span>' + h(format("used")) + '</span><strong class="' + (over ? "over" : "") +
    '" id="pack-filled">' + result.filled + " / " + mission.slots + "</strong></div>" +
    '<div class="satchel-slots" style="--capacity:' + mission.slots + '">' + tiles.join("") + "</div>" +
    (overflow.length ? '<div class="overhang"><span>' + h(format("outside")) + "</span>" + overflow.join("") + "</div>" : "") +
    '</div><div class="wear-zone" data-drop="wear"><div><strong>' + h(format("worn")) + '</strong><small>' +
    h(format(worn ? "noWorn" : "waitingWear")) + "</small></div>" +
    (worn ? '<button class="mini-gear" type="button" data-wear="' + worn + '" draggable="true">' + h(itemName(worn)) + " ×</button>" : "") + "</div>" +
    '<div id="pack-feedback" aria-live="polite"' + (state.checked ? ' class="pack-feedback"' : " hidden") + ' tabindex="-1">' +
    (state.checked ? packingFeedback(result, mission) : "") + "</div>" +
    '<div class="pack-actions"><small>' + h(format("noCost")) + '</small>' + checkButton() + "</div></div>";
}

function packingFeedback(result, mission) {
  const messages = [];
  if (result.filled > mission.slots) messages.push(format("overflow", { n: result.filled - mission.slots }));
  if (result.missing.length) messages.push(format("missing", { names: result.missing.map(goalName).join(separator()) }));
  if (result.filled > mission.slots && mission.items.some(id => gear[id].wearable)) messages.push(format("hint"));
  return messages.map(text => "<p>" + h(text) + "</p>").join("");
}

function checkButton() {
  return '<button class="button primary" type="button" data-action="check">' + h(format("check")) + "</button>";
}

function board(mission) {
  const result = assessPacking(mission, state.pack);
  return '<section class="pack-board">' + bagView(result, mission) + '<div class="pack-panel">' +
    '<div class="pack-heading shelf-heading"><h2>' + h(format("shelf")) + '</h2></div><p class="shelf-hint">' +
    h(format("how")) + '</p><div class="gear-shelf">' + mission.items.map(gearTile).join("") +
    '</div><div class="mobile-check">' + checkButton() + "</div></div></section>";
}

function remaining() {
  return state.player?.remaining_chances;
}

function pendingKey() {
  return "packing-draw:" + config().activity_id + ":" + state.user;
}

function pending() {
  try {
    return JSON.parse(localStorage.getItem(pendingKey()));
  } catch {
    return null;
  }
}

function available(tier) {
  const issued = state.activity?.stats.tiers.find(row => row.prize_id === tier.prize_id)?.issued ?? 0;
  return Math.max(0, tier.stock_total - issued);
}

function stateOfCampaign() {
  return { open: "available", upcoming: "upcoming", ended: "ended" }[state.activity?.status] ?? "load";
}

function rewards() {
  if (state.practice) return "";
  const count = remaining();
  let status = format(typeof count === "number" ? "remain" : "playerError", { n: count });
  let button = "";
  if (state.busy || pending()) {
    button = '<button class="button primary" type="button" data-action="draw" ' + (state.busy ? "disabled" : "") +
      ">" + h(format(state.busy ? "drawing" : "drawRetry")) + "</button>";
  } else if (stateOfCampaign() !== "available") {
    status = format(stateOfCampaign());
  } else if (count === 0) {
    status = format("empty");
  } else if (config().tiers.every(tier => available(tier) === 0)) {
    status = format("allSoldOut");
  } else if (count > 0) {
    button = '<button class="button primary" type="button" data-action="draw">' + h(format("draw")) + "</button>";
  } else {
    button = '<button class="button subtle" type="button" data-action="reload-player">' + h(format("retry")) + "</button>";
  }
  const result = state.result;
  const feedback = state.issue || (result ? format(result.prize_id ? "win" : "lose", { label: labelReward(result.reward, state.lang) }) : "");
  return '<aside class="pack-panel pack-rewards"><h2>' + h(format("prizes")) + '</h2><p class="muted">' + h(status) + "</p>" +
    button + (feedback ? '<p class="prize-outcome' + (state.issue ? " is-error" : "") + '" role="status" tabindex="-1">' +
      h(feedback) + "</p>" : "") + '<div class="inline-buttons"><button type="button" class="text-button" data-action="rules">' +
    h(format("moreRules")) + '</button><button type="button" class="text-button" data-action="history">' +
    h(format("history")) + "</button></div></aside>";
}

function arrival(mission) {
  const pack = state.pack;
  const result = assessPacking(mission, pack);
  const usedText = format("bagSummary", { used: result.filled, max: mission.slots });
  const notes = [];
  if (pack.worn) notes.push(format("wearSummary", { item: itemName(pack.worn), n: gear[pack.worn].slots }));
  if (result.carried.includes("shell") && result.carried.includes("camera") && mission.goals.includes("rain") && mission.goals.includes("wind")) {
    notes.push(format("combo"));
  }
  return '<section class="arrival"><div class="panel arrival-card"><div class="arrival-art pack-transition">' +
    '<img src="' + (state.photographed ? scene().postcard ?? scene().backdrop : scene().backdrop) + '" alt=""><div><h2 id="arrival-title" tabindex="-1">' +
    h(state.photographed ? format("snapped") : local(scene().arrival)) + "</h2><p>" + h(format("stage") + " · " + usedText) +
    '</p></div></div><div class="arrival-body"><h3>' + h(format("packList")) + '</h3><ul class="arrival-list">' +
    result.carried.map(id => '<li><button type="button" data-about="' + id + '">' + h(itemName(id)) +
      (id === pack.worn ? " · " + h(format("onYou")) : "") + "</button></li>").join("") + "</ul>" +
    (notes.length ? '<p class="arrival-note">' + h(notes.join(" ")) + "</p>" : "") +
    '<div class="inline-buttons">' + (result.carried.includes("camera") && !state.photographed
      ? '<button class="button primary" type="button" data-action="photo">' + h(format("snapshot")) + "</button>"
      : "") + '<button class="button subtle" type="button" data-action="save">' + h(format("postcard")) +
    '</button><button class="button subtle" type="button" data-action="share">' + h(format("share")) + "</button></div>" +
    '<div class="inline-buttons"><button class="text-button" type="button" data-action="again">' + h(format("playAgain")) +
    '</button><button class="text-button" type="button" data-action="' + (state.practice ? "campaign" : "practice") + '">' +
    h(format(state.practice ? "goBack" : "next")) + "</button></div></div></div>" + rewards() + "</section>";
}

function packRules() {
  const campaign = config();
  if (!campaign?.tiers) return;
  const schedule = campaign.time_window;
  const limit = campaign.limits;
  const rows = campaign.tiers.map(tier => {
    const count = available(tier);
    return "<tr><td>" + h(labelReward(tier.reward, state.lang)) + "</td><td>" +
      percent(tier.probability) + '</td><td>' + h(count ? format("left", { n: count }) : format("soldOut")) + "</td></tr>";
  }).join("");
  showDialog(format("rules"), '<p>' + h(format(limit.reset_period === "daily" ? "daily" : "total", { n: limit.per_user_draws })) +
    " · " + h(format(limit.per_user_wins === null ? "noWinLimit" : "prizeLimit", { n: limit.per_user_wins })) + "</p>" +
    '<p class="muted">' + h(schedule.start + " — " + schedule.end) + '</p><div class="table-wrap"><table><thead><tr><th>' +
    h(format("prize")) + "</th><th>" + h(format("odds")) + "</th><th>" + h(format("quota")) +
    "</th></tr></thead><tbody>" + rows + "</tbody></table></div><p class=\"muted\">" +
    h(format("noPrize") + " " + percent(Math.max(0, 1 - campaign.tiers.reduce((sum, tier) => sum + tier.probability, 0)))) +
    "</p><p class=\"muted\">" + h(format("oddsNote")) + "</p>");
}

function showHistory() {
  const items = state.player?.history ?? [];
  const count = state.player ? '<p class="muted">' + h(format("historyCount", {
    used: state.player.used_chances ?? 0, n: remaining()
  })) + "</p>" : "";
  showDialog(format("history"), count + (items.length ? '<ul class="history-list">' + items.map(item =>
    "<li><strong>" + h(item.prize_id ? labelReward(item.reward, state.lang) : format("noPrize")) + "</strong>" +
    '<small> · ' + h(new Date(item.drawn_at).toLocaleString(state.lang === "zh" ? "zh-CN" : "en")) + "</small>" +
    '<p class="muted">' + h(format("receipt") + " " + item.receipt_id.slice(0, 8)) + "</p>" +
    (item.prize_id ? '<p class="muted">' + h(format("claimInfo")) + "</p>" : "") + "</li>").join("") + "</ul>" :
    "<p>" + h(format("noHistory")) + "</p>"));
}

function render(focus) {
  document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
  document.title = format("brand") + " · " + format("kicker");
  for (const element of document.querySelectorAll("[data-copy]")) element.textContent = format(element.dataset.copy);
  $("[data-action=language]").textContent = state.lang === "zh" ? "EN" : "中文";
  $("#info-dialog [data-close]").setAttribute("aria-label", format("close"));
  $(".pack-studio-link").href = "/ops" + (config()?.activity_id ? "?activity=" + encodeURIComponent(config().activity_id) : "");
  const mission = level();
  const title = local(scene().title);
  $("#mission-title").textContent = title;
  const photo = $("#mission-picture");
  if (photo.getAttribute("src") !== scene().backdrop) photo.src = scene().backdrop;
  const weather = mission?.scene === "river" && mission.goals.includes("rain") && mission.goals.includes("wind")
    ? format("riverHint") : mission?.scene === "ridge" && mission.goals.includes("wind") ? format("ridgeHint") : "";
  $("#mission-lead").textContent = mission ?
    [weather, format("briefing", { slots: mission.slots, goals: mission.goals.map(goalName).join(separator()) })].filter(Boolean).join(" ") :
    format("load");
  const count = remaining();
  $("#pack-activity").innerHTML = state.practice ? '<strong>' + h(format("practice")) + "</strong>" :
    state.activity ? "<strong>" + h(format(stateOfCampaign())) + "</strong><span>" +
      h([config()?.region, typeof count === "number" ? format("remain", { n: count }) : ""].filter(Boolean).join(" · ")) + "</span>" : "";
  const friend = $("#friend-message");
  friend.hidden = !friendPack() || state.won;
  friend.innerHTML = friend.hidden ? "" : h(format("friendToast")) +
    '<button type="button" class="text-button" data-action="friend">' + h(format("seeFriend")) + "</button>";
  if (state.loading) {
    area.innerHTML = '<p class="load-state">' + h(format("load")) + "</p>";
  } else if (state.failed === "activity_not_found") {
    area.innerHTML = '<div class="pack-panel"><p>' + h(format(activityWanted ? "missingActivity" : "noActivity")) +
      '</p><a class="text-button" href="/ops">' + h(format("studio")) + "</a></div>";
  } else if (state.failed) {
    area.innerHTML = '<p class="load-state">' + h(format("loadError")) +
      ' <button type="button" class="text-button" data-action="reload">' + h(format("retry")) + "</button></p>";
  } else if (!mission) {
    area.innerHTML = '<div class="pack-panel"><p>' + h(format("unrelated")) + '</p><a class="text-button" href="' +
      demoLocation + '">' + h(format("demo")) + "</a></div>";
  } else {
    area.innerHTML = state.won ? arrival(mission) : board(mission);
  }
  if (focus) $(focus)?.focus();
}

async function refreshPlayer() {
  const id = config()?.activity_id;
  if (!id) return;
  try {
    state.player = await api("/api/player" + idQuery(id) + "&user_id=" + encodeURIComponent(state.user));
  } catch {
    state.player = null;
  }
}

async function refresh() {
  try {
    const data = await api("/api/activity" + idQuery(activityWanted));
    if (data.config.gameplay === "style_duo") {
      location.replace(demoLocation);
      return;
    }
    if (state.activity && JSON.stringify(data.config.packing) !== JSON.stringify(config().packing) && !state.practice) {
      state.pack = emptyBag();
      state.won = false;
      state.checked = false;
      state.photographed = false;
    }
    state.activity = data;
    state.failed = false;
    await refreshPlayer();
  } catch (error) {
    state.failed = error.error ?? "load_failed";
    if (state.failed === "activity_not_found") {
      state.activity = null;
      state.player = null;
    }
  } finally {
    state.loading = false;
    render();
  }
}

function move(id, target, focus) {
  if (state.won || !level()?.items.includes(id)) return;
  const packed = state.pack.packed;
  if (target === "wear" && !gear[id].wearable) return;
  if (target === "bag" && packed.includes(id)) return;
  state.pack.packed = packed.filter(item => item !== id);
  if (state.pack.worn === id) state.pack.worn = null;
  if (target === "bag") state.pack.packed.push(id);
  if (target === "wear") state.pack.worn = id;
  state.checked = false;
  render(focus);
}

function check() {
  if (state.won || !level()) return;
  state.won = assessPacking(level(), state.pack).ready;
  state.checked = !state.won;
  state.result = null;
  state.issue = "";
  render(state.won ? "#arrival-title" : "#pack-feedback");
}

function reset(practice = state.practice) {
  if (state.busy) return;
  state.practice = practice;
  state.pack = emptyBag();
  state.won = false;
  state.checked = false;
  state.photographed = false;
  state.result = null;
  state.issue = "";
  history.replaceState(null, "", locationFor(practice));
  render("#mission-title");
}

async function draw() {
  if (!state.won || state.practice || state.busy) return;
  const payload = pending() ?? {
    activity_id: config().activity_id, user_id: state.user, request_id: browserId(), pack: state.pack
  };
  localStorage.setItem(pendingKey(), JSON.stringify(payload));
  state.busy = true;
  state.result = null;
  state.issue = "";
  render();
  try {
    state.result = await api("/api/draw", { body: payload });
    localStorage.removeItem(pendingKey());
    const [activity] = await Promise.allSettled([
      api("/api/activity" + idQuery(config().activity_id)), refreshPlayer()
    ]);
    if (activity.status === "fulfilled" && activity.value.version === state.activity.version) state.activity = activity.value;
    state.player ??= { history: [], remaining_chances: state.result.remaining_chances };
  } catch (error) {
    if (error.status && error.status < 500) {
      localStorage.removeItem(pendingKey());
      if (error.status === 429 && state.player) state.player.remaining_chances = 0;
      if (error.error === "not_started") state.activity.status = "upcoming";
      if (error.error === "ended") state.activity.status = "ended";
      state.issue = error.message;
    } else {
      state.issue = format("lost");
    }
  } finally {
    state.busy = false;
    render(".prize-outcome");
  }
}

async function savePostcard() {
  try {
    const image = new Image();
    image.src = scene().postcard ?? scene().backdrop;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 720;
    const ctx = canvas.getContext("2d");
    const width = Math.min(image.naturalWidth, Math.round(image.naturalHeight * 1080 / 460));
    const height = Math.min(image.naturalHeight, Math.round(width * 460 / 1080));
    ctx.drawImage(image, (image.naturalWidth - width) / 2, (image.naturalHeight - height) / 2, width, height, 0, 0, 1080, 460);
    ctx.fillStyle = "#f5efdc";
    ctx.fillRect(0, 460, 1080, 260);
    ctx.fillStyle = "#2b402e";
    ctx.font = "bold 56px Microsoft YaHei, Georgia, serif";
    ctx.fillText(local(scene().title), 42, 545, 990);
    ctx.font = "26px Microsoft YaHei, sans-serif";
    ctx.fillText(namesIn(state.pack), 43, 606, 990);
    ctx.fillText(format("brand"), 43, 665);
    const file = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!file) throw new Error("Canvas output unavailable");
    download(format("brand") + "-" + local(scene().title) + ".png", file);
  } catch {
    toast(format("savedError"));
  }
}

document.addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { action, gear: id, wear, about, remove } = button.dataset;
  if (id) move(id, state.pack.worn === id || state.pack.packed.includes(id) ? "out" : "bag", '[data-gear="' + id + '"]');
  if (wear) move(wear, state.pack.worn === wear ? "out" : "wear", '[data-wear="' + wear + '"]');
  if (remove) move(remove, "out", '[data-gear="' + remove + '"]');
  if (about) showProduct(about);
  switch (action) {
    case "language":
      state.lang = state.lang === "zh" ? "en" : "zh";
      localStorage.setItem("packing-language", state.lang);
      render();
      break;
    case "check": check(); break;
    case "reset":
      state.pack = emptyBag(); state.checked = false; render('[data-action="reset"]'); break;
    case "again": reset(); break;
    case "rules": packRules(); break;
    case "history": showHistory(); break;
    case "friend": showDialog(format("seeFriend"), "<p>" + h(namesIn(friendPack() ?? emptyBag())) + "</p>"); break;
    case "photo": state.photographed = true; render("#arrival-title"); break;
    case "save": await savePostcard(); break;
    case "share": share(); break;
    case "draw": await draw(); break;
    case "practice": reset(config().packing.scene === "river" ? "ridge" : "river"); break;
    case "campaign": reset(null); break;
    case "reload": await refresh(); break;
    case "reload-player": await refreshPlayer(); render(); break;
  }
});

area.addEventListener("dragstart", event => {
  const id = event.target.dataset.gear ?? event.target.dataset.remove ?? event.target.dataset.wear;
  if (id && level()?.items.includes(id)) {
    event.dataTransfer.setData("text/plain", id);
    event.dataTransfer.effectAllowed = "move";
  }
});
area.addEventListener("dragover", event => {
  const target = event.target.closest("[data-drop]");
  if (!target) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  target.classList.add("drop-active");
});
area.addEventListener("dragleave", event => {
  const target = event.target.closest("[data-drop]");
  if (target && !target.contains(event.relatedTarget)) target.classList.remove("drop-active");
});
area.addEventListener("drop", event => {
  const target = event.target.closest("[data-drop]");
  if (!target) return;
  event.preventDefault();
  target.classList.remove("drop-active");
  move(event.dataTransfer.getData("text/plain"), target.dataset.drop);
});

if (Object.hasOwn(scenes, practiceWanted)) state.practice = practiceWanted;
if (query.has("look")) {
  location.replace(demoLocation);
} else {
  await refresh();
  window.addEventListener("focus", () => {
    if (!state.busy && !dialog.open) refresh();
  });
}
