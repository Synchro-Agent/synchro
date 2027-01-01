// Route Speech thật chạy với ElevenLabs giả lập thật (tools/mock-eleven.mjs), ngay trong tiến trình của bài thử: không
// máy chủ, không cổng mạng. Mọi lời gọi ra ngoài được ghi lại để soi địa chỉ, khóa và thân yêu cầu.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EL, elevenHandler } from "../../tools/mock-eleven.mjs";
import { loadTs } from "./ts.mjs";

export { EL };
export const sent = [];
/** Đặt hàm để tự trả lời vài lời gọi; trả null thì tới bản giả lập. */
export const net = { hook: null, down: false };

async function toMock(url, init) {
  const u = new URL(url), req0 = new Request("http://x", { method: init.method ?? "GET", headers: init.headers,
    body: init.body, ...(init.body ? { duplex: "half" } : {}) });
  const raw = Buffer.from(await req0.arrayBuffer()), headers = Object.fromEntries(req0.headers);
  const web = u.host === "elevenlabs.io" || u.pathname === "/openapi.json";
  const p = (web ? "/elevenlabs-web" : "/elevenlabs") + u.pathname;
  let b = {};
  if (/json/.test(headers["content-type"] ?? "")) b = JSON.parse(raw.toString() || "{}");
  const got = { code: 200, headers: {}, parts: [] };
  const res = { writeHead: (c, h = {}) => { got.code = c; got.headers = h; },
    end: (x) => { if (x) got.parts.push(Buffer.from(x)); } };
  const hit = await elevenHandler({ method: init.method ?? "GET", headers, url: p + u.search }, res, p, b, raw,
    (k) => k === "khoa-gia", () => false);
  if (!hit) {
    // Realtime nằm ở bản giả lập của các hãng khác: ở đây chỉ cần cấp khóa tạm và chê model bị chặn.
    if (p.endsWith("/client_secrets") && b.session && !EL.refuse.some((r) => r.model === b.session.model)) {
      EL.last.agent = b.session;
      return Response.json({ value: "ek_1", expires_at: 1 });
    }
    return Response.json({ detail: { message: b.session ? "Unknown model" : "session: field required" } },
      { status: 422 });
  }
  const none = [204, 302, 304].includes(got.code);
  if (got.code === 302 && init.redirect === "error") throw new TypeError("fetch failed");
  return new Response(none ? null : Buffer.concat(got.parts), { status: got.code, headers: got.headers });
}

export async function start(name, mods = []) {
  Object.assign(process.env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), `synchro-${name}-`)),
    DATA_KEY: `${name}-key`, SYNCHRO_RELAX_LIMITS: "1", MCP_ALLOW_PRIVATE: "1", ADMIN_EMAILS: "admin@eleven.test",
    ELEVENLABS_API_KEY: "khoa-gia" });
  delete process.env.APP_URL;
  globalThis.fetch = async (url, init = {}) => {
    const x = { url: String(url), method: init.method ?? "GET", body: init.body, redirect: init.redirect,
      key: new Headers(init.headers).get("xi-api-key") };
    sent.push(x);
    if (net.down) throw new TypeError("fetch failed");
    const own = await net.hook?.(x);
    if (own) {
      if (own.status >= 300 && own.status < 400 && init.redirect === "error") throw new TypeError("fetch failed");
      return own;
    }
    return toMock(x.url, init);
  };
  const m = await loadTs(["speechapi", "authstore", "speechfollow", "speechvoices", "speechmore", "speechcall",
    "api/speech/[...op]/route", "api/admin/speech/route", ...mods], { lazy: true });
  const { authstore: AS, "api/speech/[...op]/route": R, "api/admin/speech/route": AR } = m;
  const O = "http://localhost:3200";
  const user = (n) => AS.createUser({ email: `${n}@eleven.test`, name: n, verified: true });
  const cookies = new Map();
  const cookie = (u) => {
    if (!cookies.has(u.id)) cookies.set(u.id, AS.createSession(u, new Request(O,
      { headers: { host: "localhost:3200" } }),
      "password").split(";")[0]);
    return cookies.get(u.id);
  };
  const call = async (u, method, op, body, extra = {}) => {
    const form = body instanceof FormData, admin = op.startsWith("admin/");
    const req = new Request(`${O}/api/${admin ? op : `speech/${op}`}`, { method, headers: { origin: O,
      host: "localhost:3200", ...(u ? { cookie: cookie(u) } : {}),
      ...(form || !body ? {} : { "content-type": "application/json" }), ...extra },
    body: body && (form ? body : JSON.stringify(body)) });
    const r = admin ? await AR[method](req)
      : await R[method](req, { params: Promise.resolve({ op: op.split("?")[0].split("/") }) });
    const json = /json/.test(r.headers.get("content-type") ?? "");
    return { s: r.status, h: r.headers, j: json ? await r.json() : null,
      b: json || !r.body ? null : Buffer.from(await r.arrayBuffer()) };
  };
  /** Ra lệnh cho bản giả lập, như POST /_debug/el. */
  const el = (b) => new Promise((done) => { void elevenHandler({ method: "POST", headers: {}, url: "/_debug/el" },
    { writeHead: () => {}, end: done }, "/_debug/el", b, Buffer.alloc(0), () => true, () => false); });
  return { ...m, AS, S: m.speechapi, F: m.speechfollow, V: m.speechvoices, M: m.speechmore, user, call, el };
}
/** Biểu mẫu từ một đối tượng. */
export const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
export function checker(name) {
  let n = 0, bad = 0;
  return { ok: (c, what, x = "") => { n++; if (!c) { bad++;
    console.log(`  ✗ ${what} — ${JSON.stringify(x)?.slice(0, 600)}`); } },
    done: () => { console.log(`${name}: ${n - bad} đạt, ${bad} lỗi`); process.exit(bad ? 1 : 0); } };
}
/** Bốn nguồn đọc lại ngay, bất kể vừa đọc xong. */
export const readAll = (F) => F.check(["fast", "slow"], 0);
/** Thời gian của máy chủ đi tới: mọi quy tắc theo giờ đọc Date.now. */
const real = Date.now;
let shift = 0;
Date.now = () => real() + shift;
export const later = (hours) => { shift += hours * 3_600_000; };
