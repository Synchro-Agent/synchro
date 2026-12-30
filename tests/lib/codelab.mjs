// Không gian lập trình thu nhỏ trong một tiến trình: route thật của máy chủ (/api/agent, phiên, cài đặt, duyệt) với
// chốt chặn và vòng agent thật, cùng hook thật của trang (ui/codespace/session.ts) chạy dưới React. Chỉ có workspace
// (nơi nhận lệnh, ghi lại chứ không chạy) và hãng model là giả. Dùng cho bài thử cần cả hai phía mà không
// cần Next hay Chrome.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire, register } from "node:module";
import os from "node:os";
import path from "node:path";
import { loadTs } from "./ts.mjs";

// Thành phần giao diện nhập .css, và next/* không ghi đuôi: Node cần được chỉ cách đọc cả hai.
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, next) {
  if (s.endsWith(".css")) return { url: "data:text/javascript,", shortCircuit: true };
  return next(/^next\\/\\w+$/.test(s) ? s + ".js" : s, c);
}`));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (f, what, ms = 20_000) => {
  for (const t = Date.now(); !f(); await sleep(20)) if (Date.now() - t > ms) throw new Error("chờ mãi: " + what);
};
const ROUTES = { "/api/agent": "app/api/agent/route", "/api/code/sessions": "app/api/code/sessions/route",
  "/api/code/prefs": "app/api/code/prefs/route", "/api/approve": "app/api/approve/route",
  "/api/ws": "app/api/ws/route", "/api/orchestra": "app/api/orchestra/route" };

/** Máy chủ. ran: các lệnh workspace đã nhận; call: một yêu cầu tới route thật, từ thiết bị bất kỳ của tài khoản.
 *  more: các mô-đun máy chủ khác mà bài thử cần, nạp cùng bản với route. relay(đường dẫn, thân): trả lời thay dịch vụ
 *  workspace (máy Mac, tiện ích Chrome, trình duyệt đám mây); không trả gì thì là workspace thường. real: workspace giả lập của
 *  dev:mock, lệnh chạy thật trong tmp/ws/<người dùng>/s<phiên>. */
export async function openServer({ more = [], relay, real } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-codelab-")), ran = [];
  process.once("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
  let inner = "";
  const ws = http.createServer(async (q, s) => {
    let body = "";
    for await (const c of q) body += c;
    const given = await relay?.(q.url, JSON.parse(body || "{}"));
    // Kết quả công cụ của máy Mac tới từng dòng như dịch vụ thật ({"t":"result","r":…}).
    if (given) {
      s.setHeader("content-type", given.t === "result" ? "application/x-ndjson" : "application/json");
      return s.end(`${JSON.stringify(given)}\n`);
    }
    if (inner) {
      const r = await fetch(inner + q.url, { method: q.method, headers: { "content-type": "application/json",
        authorization: q.headers.authorization ?? "" }, body: body || undefined });
      s.writeHead(r.status, { "content-type": "application/json" });
      return s.end(await r.text());
    }
    const cmd = JSON.parse(body || "{}").env?.SYN_CMD;
    if (cmd) ran.push(cmd);
    // "sleep n" chạy lâu thật, để bài thử kịp bấm khi lượt đang ở giữa.
    await sleep(1000 * Number(/^sleep ([\d.]+)$/.exec(cmd ?? "")?.[1] ?? 0));
    s.setHeader("content-type", "application/json");
    s.end(JSON.stringify({ code: 0, out: "", err: "", running: true, idleMin: 0 }));
  });
  await new Promise((r) => ws.listen(0, "127.0.0.1", r));
  const key = () => crypto.randomBytes(24).toString("hex");
  Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"),
    DATA_KEY: key(), DESKTOP_SECRET: key(), WS_AGENT_SECRET: key(), SYNCHRO_MIN_FREE_MB: "1", SYNCHRO_MODEL_CHECK: "0",
    WS_AGENT_URL: `http://127.0.0.1:${ws.address().port}`,
    // Thư báo cho quản trị viên ghi ra tệp: thiếu dòng này thì máy chủ gửi thật ra ngoài.
    MAIL_CAPTURE_DIR: path.join(tmp, "mail") });
  delete process.env.SYNCHRO_ENGINE_USER;
  fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
  if (real) {
    process.env.MOCK_BROWSER = "fake";
    const { startMockWs } = await import("../../tools/mock-workspace.mjs");
    const ws = await startMockWs(0, path.join(tmp, "ws"), process.env.WS_AGENT_SECRET);
    inner = `http://127.0.0.1:${ws.address().port}`;
  }
  const { startMock, MOCK_KEYS } = await import("../../tools/mock-providers.mjs");
  const mock = await startMock(0);
  const names = ["authstore", "server/codestore", "server/providers", ...more, ...Object.values(ROUTES)];
  const m = await loadTs(names, { lazy: true });
  await m["server/providers"].saveProvider({ id: "anthropic", key: MOCK_KEYS.anthropic,
    baseUrl: `http://127.0.0.1:${mock.address().port}/anthropic` });
  const AS = m.authstore, id = AS.createUser({ email: "lab@synchro.test", name: "Lab", verified: true }).id;
  AS.db().prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(id);
  const user = AS.getUser(id);
  const cookieOf = (how) => AS.createSession(user, new Request("http://localhost/"), how).split(";")[0];
  const cookies = { password: cookieOf("password"), desktop: cookieOf("desktop") };
  /** how: đăng nhập trên web hay trong app Mac. */
  const call = async (method, p, body, signal, how = "password") => {
    const u = new URL(p, "http://localhost"), h = m[ROUTES[u.pathname]]?.[method];
    if (!h) return new Response("{}", { status: 404 });
    return h(new Request(u, { method, signal, body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { host: "localhost", origin: "http://localhost", cookie: cookies[how],
        "content-type": "application/json", accept: "text/event-stream" } }), { params: Promise.resolve({}) });
  };
  return { m, user, call, ran, tmp, mock, prefs: (p) => m["server/codestore"].setPrefs(user.id, p) };
}

/** Trình duyệt: localStorage bền qua các lần mở trang. net.offline: mất mạng; net.full: bộ nhớ đầy; net.delay: trễ. */
export async function openBrowser(S) {
  const g = globalThis, store = new Map(), net = { offline: false, full: false, delay: () => 0 }, turns = [];
  const base = { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    setItem: (k, v) => {
      if (net.full && k.includes("codeS:")) throw new DOMException("đầy", "QuotaExceededError");
      store.set(k, String(v));
    } };
  g.localStorage = new Proxy(base, { get: (t, k) => (k === "length" ? store.size : t[k]),
    ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  g.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {}, length: 0, key: () => null };
  // Đủ DOM cho React dựng một thành phần không vẽ gì.
  const el = (t) => ({ nodeType: 1, nodeName: t, tagName: t, namespaceURI: "http://www.w3.org/1999/xhtml", style: {},
    dataset: {}, childNodes: [], addEventListener() {}, removeEventListener() {}, setAttribute() {}, appendChild() {},
    removeChild() {}, insertBefore() {}, getAttribute: () => null, querySelector: () => null,
    querySelectorAll: () => [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false } });
  const doc = { ...el("#document"), nodeType: 9, hidden: false, visibilityState: "visible", createElement: el,
    documentElement: el("HTML"), body: el("BODY"), head: el("HEAD"), cookie: "", defaultView: g };
  Object.assign(g, { document: doc, window: g, location: new URL("http://localhost/code"), HTMLIFrameElement: class {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  const real = g.fetch;
  g.fetch = async (url, o = {}) => {
    const p = String(url.url ?? url), method = o.method ?? "GET";
    if (!p.startsWith("/")) {
      if (p.startsWith("http://127.0.0.1:")) return real(url, o);
      throw new Error("bài thử không gọi ra ngoài: " + p);
    }
    if (net.offline) throw new TypeError("mất mạng");
    if (p === "/api/agent" && method === "POST") turns.push(JSON.parse(o.body).perm);
    const r = await S.call(method, p, o.body, o.signal);
    await sleep(net.delay(p));
    return r;
  };
  /** Mô-đun mới tinh: một tab khác, hay trang vừa tải lại (bộ nhớ của trang mất, localStorage còn). */
  const load = async () => {
    const m = await loadTs(["ui/codespace/session", "ui/codesync", "ui/userscope"]);
    m["ui/userscope"].setUserScope(S.user.id);
    return m;
  };
  // React lấy từ thư viện của dự án, sau khi đã có document.
  const need = createRequire(path.join(process.cwd(), "package.json"));
  const React = need("react"), { createRoot } = need("react-dom/client");
  /** Mở một trang ở phiên sid. says: các lời báo; card(): thẻ duyệt đang chờ. */
  const open = async (sid = null) => {
    const m = await load(), box = { ...el("DIV"), ownerDocument: doc }, page = { sid, says: [] };
    const root = createRoot(box);
    const App = () => {
      const [id, setId] = React.useState(sid);
      page.sid = id;
      page.s = m["ui/codespace/session"].useCodeSession({ sid: id, model: "anthropic/claude-fable-5-1",
        say: (t) => page.says.push(t), onCreate: setId, onMeta() {} });
      return null;
    };
    page.card = () => (page.s.path.at(-1)?.steps ?? []).find((x) => x.k === "ask" && x.state === "wait") ?? null;
    page.close = () => root.unmount();
    root.render(React.createElement(App));
    await until(() => page.s?.loaded, "trang mở");
    return page;
  };
  return { open, net, turns };
}
/** Tin nhắn khiến model giả gọi lần lượt các lệnh. */
export const steps = (...cmds) => "Làm theo các bước #seq="
  + JSON.stringify(cmds.map((c) => ({ tool: "bash", args: { command: c, description: c } })));
