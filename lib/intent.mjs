import { sites } from "./config.mjs";
import { gear } from "../public/packing-rules.js";

const placeNames = Object.entries(sites).flatMap(([code, site]) => site.names.map(name => [name, code]));
const languages = [
  ["阿拉伯语", "ar"], ["葡萄牙语", "pt"], ["西班牙语", "es"], ["印度尼西亚语", "id"],
  ["意大利语", "it"], ["荷兰语", "nl"], ["波兰语", "pl"], ["瑞典语", "sv"], ["印地语", "hi"],
  ["英语", "en"], ["法语", "fr"], ["德语", "de"], ["日语", "ja"], ["韩语", "ko"], ["泰语", "th"], ["中文", "zh"]
];
const zones = [
  ["纽约", "America/New_York"], ["洛杉矶", "America/Los_Angeles"], ["圣保罗", "America/Sao_Paulo"],
  ["悉尼", "Australia/Sydney"], ["都柏林", "Europe/Dublin"], ["伦敦", "Europe/London"],
  ["东京", "Asia/Tokyo"], ["利雅得", "Asia/Riyadh"], ["多伦多", "America/Toronto"],
  ["柏林", "Europe/Berlin"], ["巴黎", "Europe/Paris"], ["新加坡", "Asia/Singapore"]
];
const gameTerms = [
  ["最后一格|行李解谜|行李挑战|装包挑战|收拾行李|整理行李", "packing"],
  ["一衣两场|一衣两搭|换装挑战|穿搭挑战|只换一件", "style_duo"],
  ["助力|邀请好友", "assist"], ["拼团|成团", "group_buy"], ["签到", "checkin"],
  ["导购测试|穿搭测试|答题|测一测", "quiz"], ["刮刮卡", "scratch"], ["盲盒", "mystery_box"],
  ["转盘", "wheel"], ["倒数日历|倒计时开格", "calendar"]
];
const currencies = {
  美元: "USD", 美金: "USD", 刀: "USD", 日元: "JPY", 澳元: "AUD", 澳币: "AUD", 欧元: "EUR", "£": "GBP",
  雷亚尔: "BRL", 巴西雷亚尔: "BRL", 比索: "MXN", 墨西哥比索: "MXN", 英镑: "GBP", 镑: "GBP",
  新加坡元: "SGD", 新元: "SGD", 新币: "SGD", 沙特里亚尔: "SAR", 里亚尔: "SAR",
  加元: "CAD", 港元: "HKD", 瑞典克朗: "SEK", 兹罗提: "PLN", 泰铢: "THB", 人民币: "CNY", RMB: "CNY"
};
const currencyToken = Object.keys(currencies).sort((a, b) => b.length - a.length).join("|") + "|[A-Z]{3}";
const quantity = "[0-9]+(?:\\.[0-9]+)?|[零〇一二两三四五六七八九十百千]+";
const numeral = "(" + quantity + ")";

export function numberOf(text) {
  if (/^[0-9]/.test(text)) return Number(text);
  const characters = "零一二三四五六七八九";
  const units = { 十: 10, 百: 100, 千: 1000 };
  let value = 0;
  let digit = 0;
  for (const character of text.replaceAll("两", "二").replaceAll("〇", "零")) {
    if (Object.hasOwn(units, character)) {
      value += (digit || 1) * units[character];
      digit = 0;
    } else {
      digit = characters.indexOf(character);
    }
  }
  return value + digit;
}

function capture(text, pattern) {
  const match = text.match(new RegExp(pattern));
  return match ? numberOf(match[1]) : undefined;
}

function regionsIn(text) {
  const regions = new Set();
  for (const [name, code] of placeNames) {
    if (new RegExp(name + "(?:站|地区|市场|和|与|及|、)|(?:给|为|在|到|至)" + name + "(?:做|上线|发布|开设)").test(text)) {
      regions.add(code);
    }
  }
  for (const match of text.matchAll(/\b([A-Z]{2,4})\b\s*(?:站|市场)/g)) {
    const code = { UK: "GB", KSA: "SA" }[match[1]] ?? match[1];
    if (Object.hasOwn(sites, code)) regions.add(code);
  }
  return [...regions];
}

function dateParts(text, year) {
  const timestamps = [];
  let previous = null;
  for (const match of text.matchAll(/(?:(20\d{2})\s*(?:年\s*|[-/]))?(\d{1,2})\s*(?:月\s*|[-/])(\d{1,2})(?:\s*[日号])?/g)) {
    const month = Number(match[2]);
    const day = Number(match[3]);
    const thisYear = Number(match[1] ?? previous?.year ?? year);
    const adjusted = !match[1] && previous && month < previous.month ? thisYear + 1 : thisYear;
    const iso = [adjusted, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
    timestamps.push(iso);
    previous = { month, year: adjusted };
  }
  return timestamps.slice(0, 2);
}

function probabilitiesIn(text) {
  return [...text.matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)].map(match => Number(match[1]) / 100);
}

export function moneyIn(text) {
  const amount = "(-?\\s*(?:" + quantity + "))";
  const value = amountText => numberOf(amountText.replace(/^-/, "").trim()) * (amountText.startsWith("-") ? -1 : 1);
  const after = text.match(new RegExp(amount + "\\s*(" + currencyToken + ")"));
  if (after) return { value: value(after[1]), currency: currencies[after[2]] ?? after[2] };
  const before = text.match(new RegExp("(" + currencyToken + ")\\s*" + amount));
  if (before) return { value: value(before[2]), currency: currencies[before[1]] ?? before[1] };
  return undefined;
}

export function parseTiers(text, adding = false) {
  const start = text.search(/奖品|奖项|奖池|头奖(?:是|为)|一等奖(?:是|为)/);
  const tail = start === -1 ? text : text.slice(start);
  const group = adding ? text :
    tail.split(/(?:[，,；;。]\s*)?(?:每人|单人|活动(?:从|日期|时间)|开放(?:从|时间)|(?:开始|截止)日期)/)[0];
  const tiers = [];
  for (const part of group.split(/[、，,；;。]/)) {
    const money = adding ? moneyIn(part) : undefined;
    const product = part.match(new RegExp("(?:到手价|活动价)\\s*" + numeral + "\\s*(" + currencyToken + ")?")) ??
      part.match(new RegExp(numeral + "\\s*(元|日元|美元)?购(?:指定商品)?"));
    const coupon = part.match(new RegExp(numeral + "\\s*(" + currencyToken + ")?\\s*(?:优惠[券卷]|券)"));
    const points = capture(part, numeral + "\\s*(?:点)?积分") ?? capture(part, "积分\\s*" + numeral);
    let reward;
    if (product) reward = { type: "product", value: numberOf(product[1]), currency: currencies[product[2]] ?? product[2] };
    else if (/免邮|包邮/.test(part)) reward = { type: "free_shipping", value: 1 };
    else if (coupon) {
      reward = { type: "coupon", value: money?.value ?? numberOf(coupon[1]), currency: currencies[coupon[2]] ?? coupon[2] ?? money?.currency };
    }
    else if (points !== undefined) reward = { type: "points", value: points };
    else if (/实物礼品|实物赠品/.test(part)) reward = { type: "gift", value: 1 };
    else if (adding && /现金|\bcash\b/i.test(part)) reward = { ...money, type: "cash" };
    else reward = money;
    const stock_total = adding
      ? capture(part, "(?:库存(?:总量)?|共|限量|名额)\\s*(?:为|是|设为)?\\s*" + numeral + "(?![\\d.])(?!\\s*%)") ??
        capture(part, numeral + "\\s*(?:张|份|件)(?=$|\\s|\\))")
      : capture(part, "(?:共|库存|限量|名额)?\\s*" + numeral + "\\s*(?:张|份|个|件)(?=$|\\s|\\))");
    const [probability] = probabilitiesIn(part);
    if (reward) {
      tiers.push({ reward, stock_total, probability });
    } else if (tiers.length && (adding || /^\s*(?:共|库存|限量|名额|概率|中奖率)/.test(part))) {
      const last = tiers.at(-1);
      last.stock_total ??= stock_total;
      last.probability ??= probability;
    }
  }
  return tiers;
}

function splitPrizeAdditions(text) {
  const additions = [];
  const otherEdits = [];
  let collectingPrize = false;
  let skipAddition = false;
  for (const clause of text.split(/[，,；;。]/)) {
    const part = clause.trim();
    if (!part) continue;
    const verb = part.match(/新增|增设|新加|另加|添加|再加|再添|追加|增加|加一档|新建/);
    const prefix = verb ? part.slice(0, verb.index).trimEnd() : "";
    const startsPrize = verb && /奖品|奖项|奖池|档位|一档|优惠[券卷]|券|积分|免邮|包邮|实物礼品|到手价|指定商品/.test(part) &&
      !/库存|名额|已发|面额|面值|头奖|[一二三]等奖|第.+档/.test(prefix);
    const continuesPrize = collectingPrize &&
      /^(?:共|库存|名额|限量|概率|中奖率|中奖概率|[\d零〇一二两三四五六七八九十百千]|免邮|包邮|实物)/.test(part) &&
      !/^[一二三]等奖|^(?:库存|名额)(?:总量)?(?:再)?(?:追加|增加|补充)/.test(part);
    collectingPrize = Boolean(startsPrize || continuesPrize);
    if (startsPrize) skipAddition = /(?:不(?:要|再|用|必)?|无需|取消|禁止)$/.test(prefix);
    if (collectingPrize && skipAddition) continue;
    (collectingPrize ? additions : otherEdits).push(part);
  }
  return {
    addedTiers: additions.length ? parseTiers(additions.join("，"), true) : undefined,
    edits: otherEdits.join("，")
  };
}

function parseRules(text) {
  return Object.fromEntries(Object.entries({
    group_size: capture(text, numeral + "\\s*(?:人|人成团)\\s*(?:拼团|成团|团)"),
    leader_bonus_draws: capture(text, "团长(?:额外|多|加)(?:获得)?\\s*" + numeral + "\\s*次"),
    share_bonus_draws: capture(text, "分享(?:结果)?(?:后)?(?:额外|多|加|再|可多)(?:获得|再)?(?:抽)?\\s*" + numeral + "\\s*次"),
    checkin_days_required: capture(text, "连续签到\\s*" + numeral + "\\s*天"),
    invite_required: capture(text, "邀请(?:满)?\\s*" + numeral + "\\s*(?:个|位)?好友"),
    quiz_questions: capture(text, "答(?:完|对)\\s*" + numeral + "\\s*道")
  }).filter(([, value]) => value !== undefined));
}

export function namedTierIndex(text) {
  if (/头奖|一等奖|最高档|最上面那档/.test(text)) return 0;
  if (/二等奖/.test(text)) return 1;
  if (/三等奖/.test(text)) return 2;
  const tier = capture(text, "第\\s*" + numeral + "\\s*档");
  return tier === undefined ? undefined : tier - 1;
}

function packingIn(text) {
  const named = {
    jacket: /防风外套|防风夹克/,
    umbrella: /折叠伞|雨伞/,
    camera: /便携相机|相机/,
    shell: /连帽风雨衣|连帽雨衣|风雨衣|风衣/,
    notebook: /口袋笔记本|笔记本/,
    bottle: /保温水壶|水壶|水杯/
  };
  const idsIn = clause => Object.keys(gear).filter(id => named[id].test(clause));
  const clauses = text.split(/[。；，,;]/);
  const removed = clauses.filter(part => /撤掉|撤下|去掉|移除|删除|不提供|不用/.test(part) &&
    !/(?:不要|别|不必|无需)(?:撤掉|撤下|去掉|移除|删除)/.test(part));
  const added = clauses.filter(part => /加回|加入|补回|补上|增加候选/.test(part));
  const only = clauses.find(part => /(?:候选装备|装备池|商品池|候选池)(?:只留|仅保留|改为|为|是)|(?:只提供|仅提供|只保留)/.test(part));
  const goalText = clauses.filter(part => /目标|任务|需要|要能|要求|必须|得能|只要|只需/.test(part) &&
    !/不(?:再)?需要|无需|不用|不必/.test(part)).join(" ");
  const goalTerms = {
    photo: /拍照|摄影|相机/, rain: /避雨|遮雨|挡雨|防雨/,
    wind: /挡风|防风/, water: /补水|带水|带饮水/, notes: /记路线|记录路线|做笔记/
  };
  const goals = Object.keys(goalTerms).filter(key => goalTerms[key].test(goalText));
  const scene = /山脊|登山|徒步|上山/.test(text) ? "ridge" : /江边|河边|江畔|河畔/.test(text) ? "river" : undefined;
  return {
    scene,
    slots: capture(text, "(?:行李包|背包|包里|容量)(?:容量)?[^，,。；;]{0,8}?" + numeral + "\\s*格"),
    goals: goals.length ? goals : undefined,
    items: only ? idsIn(only) : undefined,
    remove_items: removed.length ? [...new Set(removed.flatMap(idsIn))] : undefined,
    add_items: added.length ? [...new Set(added.flatMap(idsIn))] : undefined
  };
}

export function parseIntent(input, hasBase, year) {
  const text = input.normalize("NFKC");
  const reuse = /复用|复制|克隆|迁移/.test(text);
  const generate = /(?:新建|创建)(?!\s*(?:一档|(?:一个\s*)?(?:奖品|奖项|奖池|档位|优惠[券卷])))|做一个|做一场|开一个|开一场|发布一场|生成一场/.test(text);
  const action = reuse ? "reuse" : hasBase && !generate ? "modify" : "generate";
  const { addedTiers, edits } = action === "generate" ? { edits: text } : splitPrizeAdditions(text);
  const destination = reuse ? text.split(/(?:复制|复用|克隆|迁移).*?(?:到|给|至)/).at(-1) : text;
  const regions = regionsIn(destination);
  const locales = languages.filter(([term]) => text.includes(term)).map(([, locale]) => locale);
  const defaultLocale = languages.find(([term]) => text.includes("默认" + term))?.[1];
  const timezone = zones.find(([city]) => text.includes(city + "时间") || text.includes(city + "时区"))?.[1];
  const gameplay = gameTerms.find(([terms]) => new RegExp(terms).test(text))?.[1];
  const draws = capture(text, "(?:改为|改成|调整为|提高到|提高至|改到|设为|设成)\\s*" + numeral + "\\s*次") ??
    capture(text, "(?:每人|单人|参与上限|参与次数|基础参与机会)(?![^，,。；;]{0,18}(?:改为|改成|最多中|限中|中奖上限))[^，,。；;\\d一二两三四五六七八九十]{0,20}" + numeral + "\\s*(?:个|次)");
  const wins = /不限中奖|不限制中奖|中奖次数不限/.test(text) ? null :
    capture(text, "(?:最多中|最多赢|中奖上限(?:为)?|每人限中)\\s*" + numeral + "\\s*次");
  const reset_period = /每天|每日/.test(text) ? "daily" : /整场|全场|累计参与/.test(text) ? "none" : undefined;
  const probabilities = probabilitiesIn(edits);
  const tierIndex = namedTierIndex(edits);
  const dates = dateParts(text, year);
  const addition = capture(edits, "(?:追加|增加|补充|再加|加)\\s*" + numeral + "\\s*(?:份|张|件|个)");
  const total = capture(edits, "(?:库存|名额)(?:总量)?(?:调整为|下调至|降到|改为|改成|设为|设成|调到)\\s*" + numeral);
  const campaign = text.match(/(?:命名为|叫做|名为|标题(?:改为|叫|为))\s*[「“"《]?([^，,。；;」”"》]{2,36})/)?.[1]?.trim();
  return {
    action, regions, gameplay, locales, default_locale: defaultLocale, timezone, dates, draws, wins, reset_period,
    tiers: action === "generate" ? parseTiers(text) : [], addedTiers,
    rules: parseRules(text), campaign, probabilities, probability_index: tierIndex, packing: packingIn(text),
    stock_change: /库存|名额|头奖|等奖|第.{1,3}档/.test(edits) && (addition !== undefined || total !== undefined)
      ? { index: tierIndex ?? 0, addition, total } : undefined,
    maintain_time: /时间(?:和次数)?(?:保持|维持)不变|保留(?:原)?时间/.test(text)
  };
}
