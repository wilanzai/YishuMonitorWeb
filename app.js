// 网页前端：会话只保存在当前标签页的 sessionStorage
const WORKER_BASE_URL = "https://yishu-tongjuan-api.shengjiaxedo.workers.dev";
const SK = "yishu_market_session",
  EK = "yishu_market_session_expires",
  INTERVAL = 60000;
const $ = (id) => document.getElementById(id);
let timer = null,
  busy = false;
function session() {
  let s = sessionStorage.getItem(SK),
    e = Number(sessionStorage.getItem(EK) || 0);
  if (!s || (e && Date.now() >= e)) {
    clearSession();
    return "";
  }
  return s;
}
function clearSession() {
  sessionStorage.removeItem(SK);
  sessionStorage.removeItem(EK);
}
function badge(t) {
  $("badge").textContent = t;
}
function showLogin(msg = "") {
  $("dashboard").hidden = true;
  $("login").hidden = false;
  $("loginMessage").textContent = msg;
  badge("未连接");
  if (timer) clearInterval(timer);
  timer = null;
}
function showDashboard() {
  $("login").hidden = true;
  $("dashboard").hidden = false;
  badge("已连接");
}
async function api(path, opts = {}) {
  let s = session();
  let r = await fetch(WORKER_BASE_URL + path, {
    ...opts,
    cache: "no-store",
    headers: {
      ...(opts.headers || {}),
      ...(s ? { "X-Yishu-Session": s } : {}),
    },
  });
  let b;
  try {
    b = await r.json();
  } catch {
    throw Error("服务端返回了无法解析的数据（HTTP " + r.status + "）");
  }
  if (!r.ok || b?.ok === false) {
    let e = Error(b?.error || "请求失败（HTTP " + r.status + "）");
    e.code = b?.code || "";
    e.status = r.status;
    throw e;
  }
  return b;
}
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  $("loginButton").disabled = true;
  $("loginMessage").textContent = "正在登录…";
  try {
    let b = await api("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appPassword: $("appPassword").value,
        dialingCode: $("dialingCode").value.trim() || "+86",
        account: $("account").value.trim(),
        password: $("password").value,
        captcha: $("captcha")?.value?.trim() || "",
      }),
    });
    if (!b.session) throw Error("登录响应缺少 session");
    sessionStorage.setItem(SK, b.session);
    if (b.expiresAt) sessionStorage.setItem(EK, String(b.expiresAt));
    $("password").value = "";
    $("appPassword").value = "";
    showDashboard();
    // 先释放登录流程占用的 busy，否则 refresh() 开头的 busy 检查会直接跳过首次刷新
    busy = false;
    await refresh();
    startTimer();
  } catch (err) {
    $("loginMessage").textContent = err.message;
  } finally {
    busy = false;
    $("loginButton").disabled = false;
  }
});
function first(...v) {
  return v.find((x) => x !== undefined && x !== null);
}
async function refresh() {
  if (busy) return;
  busy = true;
  $("refreshButton").disabled = true;
  $("statusText").textContent = "正在获取市场数据…";
  try {
    let raw = await api("/market");
    let m = raw?.data && typeof raw.data === "object" ? raw.data : raw;
    $("totalValue").textContent = first(m?.total, raw?.total, "--");
    $("lowestPriceValue").textContent = first(
      m?.lowestPrice,
      raw?.lowestPrice,
      "--",
    );
    $("lowestCountValue").textContent = first(
      m?.lowestPriceCount,
      raw?.lowestPriceCount,
      "--",
    );
    let detail = [];
    if (m?.collectedPages != null)
      detail.push("已扫描 " + m.collectedPages + " 页");
    if (m?.collectedCount != null)
      detail.push("采集 " + m.collectedCount + " 条");
    $("dataNote").textContent = detail.length
      ? "挂售总量来自接口 total；最低价统计依据 Worker 返回的数据（" +
        detail.join("，") +
        "）。"
      : "挂售总量来自接口 total；最低价和最低价挂售数量由 Worker 返回。";
    $("statusText").textContent = "市场数据获取成功";
    $("lastUpdated").textContent =
      "最近更新：" + new Date().toLocaleString("zh-CN", { hour12: false });
    badge("已连接");
  } catch (err) {
    $("statusText").textContent = err.message;
    $("lastUpdated").textContent = "本次刷新失败，请检查网络或重新登录。";
    if (
      err.status === 401 ||
      ["SESSION_EXPIRED", "TOKEN_EXPIRED", "TOKEN_MISSING"].includes(err.code)
    ) {
      clearSession();
      showLogin(err.message + "，请重新登录。");
    } else badge("刷新失败");
  } finally {
    busy = false;
    $("refreshButton").disabled = false;
  }
}
function startTimer() {
  if (timer) clearInterval(timer);
  timer = $("autoRefresh").checked ? setInterval(refresh, INTERVAL) : null;
}
$("refreshButton").addEventListener("click", refresh);
$("autoRefresh").addEventListener("change", startTimer);
$("logoutButton").addEventListener("click", () => {
  clearSession();
  showLogin("已退出网页会话。");
});
if (session()) {
  showDashboard();
  refresh().then(startTimer);
} else showLogin();
