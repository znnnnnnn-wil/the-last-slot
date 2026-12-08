export const $ = (selector, root = document) => root.querySelector(selector);

export function h(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export async function api(url, { body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers["X-Ops-Token"] = token;
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST", headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store", signal: AbortSignal.timeout(30_000)
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.message || "操作失败，请稍后重试。");
    Object.assign(error, data, { status: response.status });
    throw error;
  }
  return data;
}

let toastTimer;
export function toast(text) {
  const element = $("#toast");
  element.textContent = text;
  element.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { element.hidden = true; }, 4300);
}

export function useDialog(dialog) {
  dialog.addEventListener("click", event => {
    if (event.target === dialog || event.target.closest("[data-close]")) dialog.close();
  });
}

export function download(name, data) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

export function labelReward(reward, lang = "zh") {
  if (!reward) return lang === "zh" ? "活动奖品" : "Campaign prize";
  const { type, value, currency } = reward;
  const labels = lang === "zh"
    ? { coupon: value + " " + currency + " 优惠券", product: value + " " + currency + " 指定商品优惠购", free_shipping: "免邮券", points: value + " 积分", gift: "活动礼品" }
    : { coupon: currency + " " + value + " coupon", product: "Selected item · " + currency + " " + value, free_shipping: "Free shipping", points: value + " points", gift: "Campaign gift" };
  return labels[type];
}

export function percent(value) {
  return new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 }).format(value);
}

export function idQuery(id) {
  return id ? "?activity_id=" + encodeURIComponent(id) : "";
}
