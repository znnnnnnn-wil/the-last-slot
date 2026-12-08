import { randomUUID } from "node:crypto";
import { demoActivityId, gear, goals, scenes, solvePacking, starterLevel } from "../public/packing-rules.js";

const rows = [
  ["AE", "阿联酋", "AED", "ar en", "Asia/Dubai"],
  ["AU", "澳大利亚 澳洲", "AUD", "en", "Australia/Sydney"],
  ["BR", "巴西", "BRL", "pt", "America/Sao_Paulo"],
  ["CA", "加拿大", "CAD", "en fr", "America/Toronto"],
  ["DE", "德国", "EUR", "de", "Europe/Berlin"],
  ["ES", "西班牙", "EUR", "es", "Europe/Madrid"],
  ["FR", "法国", "EUR", "fr", "Europe/Paris"],
  ["GB", "英国", "GBP", "en", "Europe/London"],
  ["ID", "印度尼西亚 印尼", "IDR", "id", "Asia/Jakarta"],
  ["IE", "爱尔兰", "EUR", "en", "Europe/Dublin"],
  ["IN", "印度", "INR", "hi en", "Asia/Kolkata"],
  ["IT", "意大利", "EUR", "it", "Europe/Rome"],
  ["JP", "日本", "JPY", "ja", "Asia/Tokyo"],
  ["KR", "韩国", "KRW", "ko", "Asia/Seoul"],
  ["MENA", "中东与北非 中东和北非 中东", "USD", "ar en fr", "Asia/Riyadh"],
  ["MX", "墨西哥", "MXN", "es", "America/Mexico_City"],
  ["NL", "荷兰", "EUR", "nl", "Europe/Amsterdam"],
  ["PL", "波兰", "PLN", "pl", "Europe/Warsaw"],
  ["SA", "沙特阿拉伯 沙特", "SAR", "ar en", "Asia/Riyadh"],
  ["SE", "瑞典", "SEK", "sv", "Europe/Stockholm"],
  ["SG", "新加坡", "SGD", "en", "Asia/Singapore"],
  ["TH", "泰国", "THB", "th", "Asia/Bangkok"],
  ["US", "美国", "USD", "en", "America/New_York"]
];

export const sites = Object.fromEntries(rows.map(([code, names, currency, locales, timezone]) => [
  code, { names: names.split(" "), currency, locales: locales.split(" "), timezone }
]));

export const games = {
  packing: "最后一格", style_duo: "一衣两场", wheel: "转盘", scratch: "刮刮卡", checkin: "签到",
  group_buy: "拼团", quiz: "导购测试", mystery_box: "盲盒", calendar: "倒数日历", assist: "好友助力"
};

export const challenges = {
  city: { day: "通勤", night: "约会", enDay: "Office", enNight: "Dinner date" },
  weekend: { day: "周末咖啡", night: "晚间聚会", enDay: "Coffee run", enNight: "Evening party" },
  travel: { day: "城市漫步", night: "旅行晚餐", enDay: "City stroll", enNight: "Dinner away" }
};

const currencyRewards = new Set(["coupon", "product"]);
const rewardTypes = new Set(["coupon", "product", "points", "free_shipping", "gift"]);
const ruleMinimums = {
  group_size: 2, leader_bonus_draws: 0, share_bonus_draws: 0,
  checkin_days_required: 1, invite_required: 1, quiz_questions: 1
};
const timeFormatters = new Map();

export class DomainError extends Error {
  constructor(status, code, message, path) {
    super(message);
    this.status = status;
    this.code = code;
    this.path = path;
  }
}

function requireValue(test, path, message) {
  if (!test) throw new DomainError(400, "invalid_config", message, path);
}

export function integer(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

export function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function timeFormatter(zone) {
  if (!timeFormatters.has(zone)) {
    timeFormatters.set(zone, new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", timeZoneName: "longOffset"
    }));
  }
  return timeFormatters.get(zone);
}

function timeParts(instant, zone) {
  return Object.fromEntries(timeFormatter(zone).formatToParts(instant).map(({ type, value }) => [type, value]));
}

export function localDay(instant, zone) {
  const parts = timeParts(instant, zone);
  return [parts.year, parts.month, parts.day].join("-");
}

function offsetAt(instant, zone) {
  return timeParts(instant, zone).timeZoneName.slice(3) || "+00:00";
}

function minutesOf(offset) {
  const [hours, minutes] = offset.slice(1).split(":").map(Number);
  return (offset.startsWith("-") ? -1 : 1) * (hours * 60 + minutes);
}

export function addDays(day, amount) {
  const date = new Date(day + "T00:00:00Z");
  requireValue(Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === day,
    "time_window", "日期不存在，请检查年月日。");
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function wallTime(day, zone, clock = "00:00:00") {
  addDays(day, 0);
  const wall = Date.parse(day + "T" + clock + "Z");
  let instant = wall;
  for (let i = 0; i < 3; i += 1) {
    instant = wall - minutesOf(offsetAt(instant, zone)) * 60_000;
  }
  return day + "T" + clock + offsetAt(instant, zone);
}

export function isoWindow(startDay, lastDay, zone) {
  return { start: wallTime(startDay, zone), end: wallTime(addDays(lastDay, 1), zone), timezone: zone };
}

function parseDate(value, path) {
  const valid = typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  requireValue(valid && Number.isFinite(Date.parse(value)), path, "时间需包含秒和时区偏移。");
  addDays(value.slice(0, 10), 0);
  return Date.parse(value);
}

function validateWindow(window, full) {
  requireValue(object(window), "time_window", "缺少活动时间。");
  const start = parseDate(window.start, "time_window.start");
  const end = parseDate(window.end, "time_window.end");
  requireValue(start < end, "time_window", "开始时间必须早于结束时间。");
  if (!full) return;
  requireValue(typeof window.timezone === "string", "time_window.timezone", "请选择有效时区。");
  try {
    timeFormatter(window.timezone);
  } catch {
    throw new DomainError(400, "invalid_config", "请选择有效的 IANA 时区。", "time_window.timezone");
  }
  for (const [key, instant] of [["start", start], ["end", end]]) {
    const actual = window[key].endsWith("Z") ? "+00:00" : window[key].slice(-6);
    requireValue(actual === offsetAt(instant, window.timezone), "time_window." + key,
      "填写的时间偏移与站点时区不一致。");
  }
}

export function rewardLabel(reward, language = "zh") {
  if (!reward) return language === "zh" ? "活动奖品" : "Campaign reward";
  const { type, value, currency } = reward;
  if (language === "zh") {
    return {
      coupon: value + " " + currency + " 优惠券", product: value + " " + currency + " 指定商品优惠购",
      points: value + " 积分", free_shipping: "免邮券", gift: "活动礼品"
    }[type];
  }
  return {
    coupon: currency + " " + value + " coupon", product: "Selected item · " + currency + " " + value,
    points: value + " points", free_shipping: "Free shipping", gift: "Campaign gift"
  }[type];
}

export function validatePacking(level) {
  requireValue(object(level) && typeof level.scene === "string" && Object.hasOwn(scenes, level.scene),
    "packing.scene", "请选择江边或山脊场景。");
  requireValue(integer(level.slots, 1, 8), "packing.slots", "行李包容量须为 1 至 8 格。");
  for (const [key, catalog, label] of [["goals", goals, "出行目标"], ["items", gear, "可选装备"]]) {
    const entries = level[key];
    requireValue(Array.isArray(entries) && entries.length <= Object.keys(catalog).length &&
      new Set(entries).size === entries.length && entries.every(id => typeof id === "string" && Object.hasOwn(catalog, id)),
    "packing." + key, label + "须来自目录，且不能重复。");
    requireValue(key === "items" || entries.length > 0, "packing.goals", "至少要有一个明确的出行目标。");
  }
  const offered = new Set(level.items.flatMap(id => gear[id].goals));
  const missing = level.goals.filter(goal => !offered.has(goal));
  requireValue(!missing.length, "packing.items", "关卡无解。候选装备无法满足「" +
    missing.map(goal => goals[goal].zh).join("、") + "」。请补回对应装备或调整目标。");
  const proof = solvePacking(level);
  requireValue(proof.solutions.length > 0, "packing.slots", "关卡无解。当前目标至少需要 " +
    proof.minimumSlots + " 格，行李包只有 " + level.slots + " 格。请增加容量或调整装备。");
  return { solution_count: proof.solutions.length, minimum_slots: proof.minimumSlots, examples: proof.solutions.slice(0, 3) };
}

export function validateConfig(config, { full = true } = {}) {
  requireValue(object(config), "config", "活动配置必须是对象。");
  requireValue(typeof config.activity_id === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(config.activity_id), "activity_id", "活动 ID 不合法。");
  const limits = config.limits;
  requireValue(object(limits) && integer(limits.per_user_draws, 1), "limits.per_user_draws", "参与次数须为正整数。");
  requireValue(limits.per_user_wins === null || integer(limits.per_user_wins, 0, full ? limits.per_user_draws : undefined),
    "limits.per_user_wins", full ? "中奖上限须介于 0 与基础参与次数之间，或设为不限。" : "中奖上限须为非负整数或不限。");
  requireValue(["none", "daily"].includes(limits.reset_period), "limits.reset_period", "请选择每天重置或整场累计。");
  validateWindow(config.time_window, full);
  requireValue(Array.isArray(config.tiers) && config.tiers.length > 0 && config.tiers.length <= 32,
    "tiers", "请配置 1 至 32 档奖品。");
  if (full) {
    requireValue(Object.hasOwn(sites, config.region), "region", "请选择所列站点。");
    requireValue(Object.hasOwn(games, config.gameplay), "gameplay", "请选择支持的玩法。");
    requireValue(Array.isArray(config.locales) && config.locales.length > 0 &&
      new Set(config.locales).size === config.locales.length &&
      config.locales.every(value => typeof value === "string" && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(value)) &&
      config.locales.includes(config.default_locale), "locales", "默认语言必须出现在活动语言列表。");
    requireValue(object(config.gameplay_rules), "gameplay_rules", "玩法规则必须是对象。");
    for (const [rule, value] of Object.entries(config.gameplay_rules)) {
      requireValue(Object.hasOwn(ruleMinimums, rule) && integer(value, ruleMinimums[rule]),
        "gameplay_rules." + rule, "玩法参数须是合法整数。");
    }
    requireValue(config.gameplay !== "style_duo" || Object.hasOwn(challenges, config.challenge),
      "challenge", "请选择可用的穿搭主题。");
    if (config.gameplay === "packing") validatePacking(config.packing);
    requireValue(Array.isArray(config.assumptions), "assumptions", "补全声明必须是数组。");
  }
  let sum = 0;
  const seen = new Set();
  for (const [index, tier] of config.tiers.entries()) {
    const path = "tiers[" + index + "]";
    requireValue(object(tier) && typeof tier.prize_id === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(tier.prize_id) && !seen.has(tier.prize_id),
      path + ".prize_id", "奖品档位 ID 须唯一。");
    seen.add(tier.prize_id);
    requireValue(integer(tier.stock_total), path + ".stock_total", "奖品库存须为非负整数。");
    requireValue(Number.isFinite(tier.probability) && tier.probability >= 0 && tier.probability <= 1,
      path + ".probability", "各档中奖概率须在 0% 到 100% 之间。");
    sum += tier.probability;
    if (!full) continue;
    const reward = tier.reward;
    requireValue(object(reward) && rewardTypes.has(reward.type) &&
      Number.isFinite(reward.value) && reward.value >= 0, path + ".reward", "请填写合法的奖品类型和面值。");
    requireValue(currencyRewards.has(reward.type) ? reward.currency === sites[config.region].currency : !Object.hasOwn(reward, "currency"),
      path + ".reward.currency", "奖品币种必须与发布站点一致。");
  }
  requireValue(sum <= 1 + 1e-12, "tiers[*].probability", "各档概率之和是 " + (sum * 100).toFixed(2) + "%，不能超过 100%。");
  return config;
}

export function minimalConfig(config) {
  return {
    activity_id: config.activity_id,
    per_user_draws: config.limits.per_user_draws,
    per_user_wins: config.limits.per_user_wins,
    time_window: { start: config.time_window.start, end: config.time_window.end },
    tiers: config.tiers.map(({ prize_id, probability, stock_total }) => ({ prize_id, probability, stock_total }))
  };
}

export function fromMinimal(config) {
  requireValue(object(config), "config", "活动配置必须是对象。");
  return validateConfig({
    activity_id: config.activity_id, time_window: config.time_window,
    limits: { per_user_draws: config.per_user_draws, per_user_wins: config.per_user_wins ?? null, reset_period: "none" },
    tiers: config.tiers
  }, { full: false });
}

export function activityId(region, game) {
  return region.toLowerCase() + "_" + game + "_" + randomUUID().slice(0, 12);
}

export function demoConfig(now = new Date()) {
  const site = sites.US;
  const today = localDay(now, site.timezone);
  return validateConfig({
    activity_id: demoActivityId, gameplay: "packing", packing: starterLevel(), campaign_name: "最后一格",
    region: "US", locales: ["en"], default_locale: "en",
    time_window: isoWindow(addDays(today, -1), addDays(today, 60), site.timezone),
    limits: { per_user_draws: 1, per_user_wins: 1, reset_period: "none" },
    tiers: [
      { prize_id: "T1", probability: 0.08, stock_total: 100, reward: { type: "coupon", value: 15, currency: "USD" } },
      { prize_id: "T2", probability: 0.23, stock_total: 400, reward: { type: "free_shipping", value: 1 } },
      { prize_id: "T3", probability: 0.37, stock_total: 1200, reward: { type: "points", value: 100 } }
    ],
    gameplay_rules: {}, assumptions: []
  });
}

export function compareFields(before, after, path = "") {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (Array.isArray(before) && Array.isArray(after) && path !== "assumptions" &&
      (path === "tiers" || before.length === after.length)) {
    const length = Math.max(before.length, after.length);
    return Array.from({ length }, (_, index) => compareFields(before[index], after[index], path + "[" + index + "]")).flat();
  }
  if (object(before) && object(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap(key => compareFields(before[key], after[key], path ? path + "." + key : key));
  }
  return [{ path, before: before ?? null, after: after ?? null }];
}

export function activeStatus(config, now = Date.now()) {
  if (now < Date.parse(config.time_window.start)) return "upcoming";
  if (now >= Date.parse(config.time_window.end)) return "ended";
  return "open";
}
