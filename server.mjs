import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { agentMode, makeDraft } from "./lib/agent.mjs";
import { activeStatus, challenges, DomainError, fromMinimal, games, integer, minimalConfig, object, sites, validateConfig, validatePacking } from "./lib/config.mjs";
import { ActivityStore } from "./lib/store.mjs";
import { demoActivityId } from "./public/packing-rules.js";

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(root, "public");
const typeFor = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png",
  ".woff2": "font/woff2", ".ico": "image/x-icon"
};
const expiresIn = 30 * 60_000;
const routes = new Map();

function safeEqual(value, expected) {
  if (typeof value !== "string" || !expected) return false;
  const actual = Buffer.from(value);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

function invalid(message, code = "bad_request") {
  return new DomainError(400, code, message);
}

function validId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)) throw invalid("活动 ID 不正确。");
  return value;
}

function userId(value) {
  if (typeof value !== "string" || !value.trim() || [...value].length > 128 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw invalid("user_id 须为 1 至 128 个字符。", "invalid_user_id");
  }
  return value;
}

function requestId(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) throw invalid("请求编号不合法。");
  return value;
}

async function bodyOf(request) {
  const limit = 48 * 1024;
  if (Number(request.headers["content-length"]) > limit) throw new DomainError(413, "too_large", "请求内容过大。");
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new DomainError(413, "too_large", "请求内容过大。");
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  } catch {
    throw invalid("请求须为有效的 JSON 对象。", "invalid_json");
  }
  if (!object(data)) throw invalid("请求须为 JSON 对象。", "invalid_json");
  return data;
}

function sendJson(reply, value, status = 200) {
  const body = JSON.stringify(value);
  reply.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"
  });
  reply.end(body);
}

async function staticFile(route, method, reply) {
  if (["/wardrobe", "/wardrobe/", "/wardrobe.html"].includes(route)) {
    reply.writeHead(302, { Location: "/?activity=" + demoActivityId, "Cache-Control": "no-store" });
    reply.end();
    return true;
  }
  const relative = { "/": "/index.html", "/ops": "/ops.html", "/ops/": "/ops.html" }[route] ?? route;
  if (!/^\/[a-zA-Z0-9][a-zA-Z0-9/_\-.]*$/.test(relative)) return false;
  const path = resolve(publicDir, "." + relative);
  const type = typeFor[extname(path)];
  if (!path.startsWith(publicDir + sep) || !type) return false;
  let data;
  try {
    data = await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") return false;
    throw error;
  }
  reply.writeHead(200, {
    "Content-Type": type, "Content-Length": data.length,
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
    "Cache-Control": relative.startsWith("/assets/") ? "public, max-age=3600" : "no-cache",
    "X-Content-Type-Options": "nosniff"
  });
  reply.end(method === "HEAD" ? undefined : data);
  return true;
}

function chosen(query) {
  const id = query.get("activity_id");
  return id === null ? undefined : validId(id);
}

function activityWithStats(store, id) {
  const item = store.get(id);
  return { ...item, stats: store.stats(item.config.activity_id) };
}

routes.set("GET /api/health", () => ({ ok: true, model: agentMode() }));
routes.set("GET /api/meta", () => ({ challenges, games, sites, model: agentMode() }));
routes.set("GET /api/activity", ({ store, query }) => activityWithStats(store, chosen(query)));
routes.set("GET /api/stats", ({ store, query }) => store.stats(chosen(query)));
routes.set("GET /api/player", ({ store, query }) => store.profile(chosen(query), userId(query.get("user_id"))));
routes.set("POST /api/player/share", ({ store, body }) => store.claimShare(validId(body.activity_id), userId(body.user_id)));
routes.set("POST /api/draw", ({ store, body }) => store.draw(
  body.activity_id === undefined ? undefined : validId(body.activity_id),
  userId(body.user_id), requestId(body.request_id), body.pack
));
routes.set("POST /api/reset", ({ store, body, request, testMode, resetToken }) => {
  if (!testMode) throw new DomainError(404, "not_found", "此服务未开启独立测试模式。");
  if (resetToken && !safeEqual(request.headers["x-reset-token"], resetToken)) {
    throw new DomainError(401, "reset_unauthorized", "测试令牌不正确。");
  }
  return store.reset(fromMinimal(body));
});
const activitiesForOps = store => ({
  activities: store.list().filter(({ config }) => config.gameplay !== "style_duo")
});
routes.set("GET /api/ops/activities", ({ store }) => activitiesForOps(store));
routes.set("POST /api/ops/delete", ({ store, body, drafts }) => {
  const id = validId(body.activity_id);
  if (!integer(body.expected_version, 1)) throw invalid("请选择要删除的活动版本。");
  store.remove(id, body.expected_version);
  for (const [draftId, entry] of drafts) {
    if (entry.base?.config.activity_id === id) drafts.delete(draftId);
  }
  return activitiesForOps(store);
});
routes.set("GET /api/ops/versions", ({ store, query }) => ({ versions: store.versions(chosen(query)) }));
routes.set("GET /api/ops/export", ({ store, query }) => {
  const { config } = store.get(chosen(query));
  return query.get("mode") === "full" ? config : minimalConfig(config);
});
routes.set("POST /api/ops/preview", async ({ store, body, drafts }) => {
  if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 1200) throw invalid("请填写 1 至 1200 个字符的活动需求。");
  const base = body.activity_id ? store.get(validId(body.activity_id)) : null;
  const result = await makeDraft(body.text, {
    base: base?.config,
    checkRevision: base && (config => store.checkRevision(config, base.version))
  });
  const now = Date.now();
  for (const [id, entry] of drafts) if (now - entry.created >= expiresIn) drafts.delete(id);
  if (!result.config) return result;
  if (drafts.size >= 160) drafts.delete(drafts.keys().next().value);
  const draft_id = randomUUID();
  drafts.set(draft_id, { result, base, created: now });
  const packing_proof = result.config.gameplay === "packing" ? validatePacking(result.config.packing) : undefined;
  return { ...result, draft_id, status_of_activity: activeStatus(result.config), packing_proof };
});
routes.set("POST /api/ops/publish", ({ store, body, drafts }) => {
  const draft = drafts.get(body.draft_id);
  if (!draft || Date.now() - draft.created >= expiresIn) {
    throw new DomainError(409, "draft_expired", "预览已经过期或已发布，请重新生成。");
  }
  const { result, base } = draft;
  const names = { generated: "一句话创建", modified: "一句话修改", reused: "跨站复制" };
  const config = validateConfig(result.config);
  if (result.status === "modified") {
    store.save(config, base.version, names[result.status]);
  } else {
    if (result.status === "reused" && store.get(base.config.activity_id).version !== base.version) {
      throw new DomainError(409, "version_conflict", "原活动已经更新，请重新预览复制配置。");
    }
    store.add(config, names[result.status]);
  }
  drafts.delete(body.draft_id);
  return activityWithStats(store, config.activity_id);
});
routes.set("POST /api/ops/rollback", ({ store, body }) => {
  const id = validId(body.activity_id);
  if (!integer(body.version, 1) || !integer(body.expected_version, 1)) throw invalid("请选择有效的回滚版本。");
  store.rollback(id, body.version, body.expected_version);
  return activityWithStats(store, id);
});

export function makeServer(store, { testMode = false, resetToken = "", opsToken = "", loopback = true } = {}) {
  const drafts = new Map();
  const server = createServer({ requestTimeout: 30_000, keepAliveTimeout: 15_000 }, async (request, reply) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (loopback && !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host ?? "")) {
        throw new DomainError(403, "host_unavailable", "请通过本机地址打开此服务。");
      }
      const pathname = url.pathname;
      const method = request.method;
      const handler = routes.get(method + " " + pathname);
      if (handler) {
        if (method === "POST" && request.headers.origin) {
          let sameOrigin = false;
          try { sameOrigin = new URL(request.headers.origin).host === request.headers.host; } catch { /* invalid origin */ }
          if (!sameOrigin) throw new DomainError(403, "cross_origin", "请从活动页面发起此请求。");
        }
        if (pathname.startsWith("/api/ops/") && opsToken && !safeEqual(request.headers["x-ops-token"], opsToken)) {
          throw new DomainError(401, "ops_unauthorized", "运营访问令牌不正确。");
        }
        const body = method === "POST" ? await bodyOf(request) : null;
        const result = await handler({ store, body, query: url.searchParams, request, drafts, testMode, resetToken });
        return sendJson(reply, result);
      }
      if ((method === "GET" || method === "HEAD") && await staticFile(pathname, method, reply)) return;
      throw new DomainError(404, "not_found", "找不到该页面或接口。");
    } catch (error) {
      if (reply.destroyed) return;
      if (error instanceof DomainError) {
        const result = { error: error.code, message: error.message };
        if (error.path) result.path = error.path;
        if (error.status === 429) result.remaining_chances = 0;
        sendJson(reply, result, error.status);
      } else {
        console.error(error);
        sendJson(reply, { error: "server_error", message: "服务暂时不可用，请稍后重试。" }, 500);
      }
    }
  });
  server.on("close", () => store.close());
  return server;
}

async function start() {
  const { values } = parseArgs({
    options: {
      host: { type: "string", default: "127.0.0.1" }, port: { type: "string", default: "8000" },
      test: { type: "boolean" }, config: { type: "string" }, db: { type: "string" }, help: { type: "boolean" }
    }
  });
  if (values.help) {
    console.log("node server.mjs [--port 8000] [--db FILE] [--test [--config FILE]]");
    return;
  }
  const port = Number(values.port);
  if (!integer(port, 0, 65_535)) throw new Error("监听端口须在 0 至 65535 之间。");
  if (values.config && !values.test) throw new Error("--config 用于独立测试，请与 --test 一起使用。");
  const loopback = ["127.0.0.1", "::1", "localhost"].includes(values.host);
  const resetToken = process.env.O4_RESET_TOKEN;
  const opsToken = process.env.O4_OPS_TOKEN;
  if (!loopback && (!opsToken || (values.test && !resetToken))) {
    throw new Error("监听非本机地址时需要设置 O4_OPS_TOKEN；测试模式还需要 O4_RESET_TOKEN。");
  }
  const dbPath = values.test ? ":memory:" : resolve(values.db ?? resolve(root, ".local", "activity.sqlite"));
  if (dbPath !== ":memory:") await mkdir(dirname(dbPath), { recursive: true });
  const store = new ActivityStore(dbPath);
  if (values.config) {
    const input = validateConfig(JSON.parse(await readFile(values.config, "utf-8")));
    store.reset(input);
  }
  const server = makeServer(store, { testMode: values.test, resetToken, opsToken, loopback });
  server.listen({ port, host: values.host, backlog: 512 }, () => {
    const host = values.host.includes(":") ? "[" + values.host + "]" : values.host;
    console.log("最后一格 http://" + host + ":" + server.address().port);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
