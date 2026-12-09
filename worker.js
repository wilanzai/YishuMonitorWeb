/*
Cloudflare Worker: yishu-tongjuan-api
绑定：KV YISHU_AUTH_KV
Secrets：YISHU_APP_PASSWORD、YISHU_SESSION_SECRET
此恢复版沿用此前动态请求头算法；市场每轮取前3页，每页10条。
*/
const PROJECT_ID = "51413706-fa41-4577-b530-075d57d551b5";
const API_URL = "https://yishuzichan.cn/v1/nft/market/secondary/list";
const LOGIN_URL = "https://yishuzichan.cn/v1/user/auth/login";
const MARKET_REFERER = "https://yishuzichan.cn/pages/market/secondary";
const LOGIN_REFERER = "https://yishuzichan.cn/pages/login/login";
const ORIGIN = "https://yishuzichan.cn",
  SESSION_TTL_SECONDS = 43200,
  TOKEN_KEY = "access_token";
const ALPHABET36 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  HEX16 = "0123456789ABCDEF";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Yishu-Session",
  "Access-Control-Max-Age": "86400",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(d, s = 200) {
  return new Response(JSON.stringify(d), { status: s, headers: CORS });
}
function randomChars(a, n) {
  let b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => a[x % a.length]).join("");
}
function hex(b) {
  return Array.from(new Uint8Array(b), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
async function sha(t) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
}
async function makeDynamicHeaders(token, ts) {
  let nonce = randomChars(ALPHABET36, 30) + randomChars(HEX16, 2),
    parts = typeof token === "string" ? token.split(".") : [],
    tokenPart = parts.length === 3 ? parts[2] : "",
    seed = String(ts) + nonce + tokenPart,
    target = parseInt(nonce.slice(-2), 16),
    age = -1;
  for (let i = 0; i < 100000; i++) {
    if (new Uint8Array(await sha(seed + i))[0] === target) {
      age = i;
      break;
    }
  }
  if (age < 0) throw Error("动态请求头计算失败");
  let sh = hex(await sha(nonce));
  sh = sh.slice(0, 2) + "0" + sh.slice(3);
  let h = {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json",
    timestamp: String(ts),
    md5: nonce,
    sha256: sh,
    Age: String(age),
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Origin: ORIGIN,
  };
  if (token) h.Authorization = "Bearer " + token;
  return h;
}
function b64u(bytes) {
  let s = "";
  for (let b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function unb64u(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  s += "=".repeat((4 - (s.length % 4)) % 4);
  return new TextDecoder().decode(
    Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
  );
}
async function mac(s, secret) {
  let k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(s)),
  );
}
async function sign(payload, secret) {
  let p = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  return p + "." + b64u(await mac(p, secret));
}
async function verify(s, secret) {
  try {
    if (!s || !secret) return false;
    let p = s.split(".");
    if (p.length !== 2) return false;
    let want = b64u(await mac(p[0], secret));
    if (want.length !== p[1].length) return false;
    let d = 0;
    for (let i = 0; i < want.length; i++)
      d |= want.charCodeAt(i) ^ p[1].charCodeAt(i);
    if (d) return false;
    let v = JSON.parse(unb64u(p[0]));
    return (
      v.purpose === "yishu-market" && v.exp > Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}
function safeEqual(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function login(req, env) {
  if (
    !env.YISHU_AUTH_KV ||
    !env.YISHU_APP_PASSWORD ||
    !env.YISHU_SESSION_SECRET
  )
    return json({ ok: false, error: "Worker KV 或 Secret 未配置" }, 500);
  let x;
  try {
    x = await req.json();
  } catch {
    return json({ ok: false, error: "请求内容不是有效 JSON" }, 400);
  }
  if (!safeEqual(x.appPassword || "", env.YISHU_APP_PASSWORD))
    return json({ ok: false, error: "网页访问密码错误" }, 401);
  let account = String(x.account || "").trim(),
    password = String(x.password || "");
  if (!account || !password)
    return json({ ok: false, error: "请输入亿数账号和密码" }, 400);
  let ts = Date.now(),
    body = {
      account,
      password,
      dialingCode: String(x.dialingCode || "+86"),
      captcha: String(x.captcha || ""),
      clientInfo: { device: "web", device_id: crypto.randomUUID() },
    },
    r;
  try {
    let h = await makeDynamicHeaders("", ts);
    h.Referer = LOGIN_REFERER;
    r = await fetch(LOGIN_URL, {
      method: "POST",
      headers: h,
      body: JSON.stringify(body),
    });
  } catch {
    return json({ ok: false, error: "无法连接亿数登录服务" }, 502);
  }
  let data;
  try {
    data = await r.json();
  } catch {
    return json({ ok: false, error: "登录接口返回无法解析的数据" }, 502);
  }
  let token = data?.data?.accessToken;
  if (!r.ok || data?.isSuccess !== true || !token)
    return json(
      {
        ok: false,
        error: data?.msg || "亿数登录失败，请检查账号、密码或请求签名",
      },
      401,
    );
  let ttl = Math.max(
    60,
    Math.min(Number(data?.data?.expiresIn) || 2592000, 2592000),
  );
  try {
    await env.YISHU_AUTH_KV.put(TOKEN_KEY, token, { expirationTtl: ttl });
  } catch {
    return json(
      { ok: false, error: "登录成功，但保存 Token 失败，请检查 KV 配置" },
      500,
    );
  }
  let now = Math.floor(Date.now() / 1000),
    session = await sign(
      {
        purpose: "yishu-market",
        iat: now,
        exp: now + SESSION_TTL_SECONDS,
        jti: crypto.randomUUID(),
      },
      env.YISHU_SESSION_SECRET,
    );
  return json({
    ok: true,
    message: "亿数登录成功",
    session,
    expiresAt: (now + SESSION_TTL_SECONDS) * 1000,
  });
}
function marketOf(b) {
  return b?.data && typeof b.data === "object" ? b.data : b || {};
}
function itemsOf(m) {
  return Array.isArray(m?.nfts)
    ? m.nfts
    : Array.isArray(m?.items)
      ? m.items
      : Array.isArray(m?.list)
        ? m.list
        : [];
}
function priceOf(x) {
  if (x?.price === null || x?.price === undefined || x.price === "")
    return null;
  let n = Number(x.price);
  return Number.isFinite(n) ? n : null;
}
async function page(token, p) {
  let ts = Date.now(),
    u = new URL(API_URL);
  u.search = new URLSearchParams({
    projectId: PROJECT_ID,
    pageSize: "10",
    sortField: "1",
    isAsc: "true",
    page: String(p),
    _t: String(ts),
  }).toString();
  let h = await makeDynamicHeaders(token, ts);
  h.Referer = MARKET_REFERER;
  let r = await fetch(u, { headers: h });
  let t = await r.text(),
    b;
  try {
    b = JSON.parse(t);
  } catch {
    b = { raw: t.slice(0, 400) };
  }
  return { r, b };
}
async function market(req, env) {
  if (!env.YISHU_AUTH_KV)
    return json({ ok: false, error: "KV 绑定未配置" }, 500);
  if (
    !(await verify(
      req.headers.get("X-Yishu-Session"),
      env.YISHU_SESSION_SECRET,
    ))
  )
    return json(
      {
        ok: false,
        error: "网页会话已失效，请重新登录",
        code: "SESSION_EXPIRED",
      },
      401,
    );
  let token;
  try {
    token = await env.YISHU_AUTH_KV.get(TOKEN_KEY);
  } catch {
    return json({ ok: false, error: "读取登录 Token 失败" }, 500);
  }
  if (!token)
    return json(
      {
        ok: false,
        error: "亿数 Token 不存在或已过期，请重新登录",
        code: "TOKEN_MISSING",
      },
      401,
    );
  let all = [],
    first = null,
    pages = 0,
    total = null;
  for (let p = 1; p <= 3; p++) {
    let z;
    try {
      z = await page(token, p);
    } catch {
      return json({ ok: false, error: "请求亿数市场接口失败" }, 502);
    }
    if (z.r.status === 401) {
      await env.YISHU_AUTH_KV.delete(TOKEN_KEY);
      return json(
        {
          ok: false,
          error: "亿数 Token 已失效，请重新登录",
          code: "TOKEN_EXPIRED",
        },
        401,
      );
    }
    if (!z.r.ok)
      return json(
        {
          ok: false,
          error: "亿数市场接口请求失败",
          upstreamStatus: z.r.status,
        },
        502,
      );
    if (!first) {
      first = z.b;
      total = marketOf(first).total ?? null;
    }
    let items = itemsOf(marketOf(z.b));
    all.push(...items);
    pages++;
    if (items.length < 10) break;
  }
  let prices = all.map(priceOf).filter((x) => x !== null),
    lowest = prices.length ? Math.min(...prices) : null,
    count =
      lowest === null
        ? 0
        : all.reduce((n, x) => n + (priceOf(x) === lowest ? 1 : 0), 0),
    m = marketOf(first || {});
  return json({
    ...first,
    data: {
      ...m,
      total: total ?? m.total ?? null,
      lowestPrice:
        lowest === null
          ? null
          : Number.isInteger(lowest)
            ? String(lowest)
            : String(Number(lowest.toFixed(8))),
      lowestPriceCount: count,
      collectedPages: pages,
      collectedCount: all.length,
    },
  });
}
export default {
  async fetch(req, env) {
    let u = new URL(req.url),
      p = u.pathname.replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: CORS });
    if (p === "/diag" && req.method === "GET")
      return json({
        ok: true,
        service: "yishu-tongjuan-api",
        kvConfigured: !!env.YISHU_AUTH_KV,
        appPasswordConfigured: !!env.YISHU_APP_PASSWORD,
        sessionSecretConfigured: !!env.YISHU_SESSION_SECRET,
      });
    if (p === "/login" && req.method === "POST") return login(req, env);
    if (p === "/market" && req.method === "GET") return market(req, env);
    return json({ ok: false, error: "Not found" }, 404);
  },
};
