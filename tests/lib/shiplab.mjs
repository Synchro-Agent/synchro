// Đưa lên web, chia sẻ phiên và xem dữ liệu trong một tiến trình: route thật, SQLite thật, workspace chạy lệnh thật
// trên dự án mẫu. Nhiều tài khoản và khách. Máy Mac: đúng ba công cụ của app (desktop/src/ship/pack.ts) chạy trên một
// thư mục thật, ký bằng khóa thật và gửi gói về route upload; chỉ có thẻ duyệt là do bài thử trả lời.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { openServer } from "./codelab.mjs";

export function counter() {
  let pass = 0, fail = 0;
  return {
    ok: (c, n, x = "") => {
      c ? pass++ : fail++;
      console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 900));
    },
    end: () => { console.log(`\n${pass} đạt, ${fail} lỗi`); process.exit(fail ? 1 : 0); },
  };
}
const FILE = "app/api/apps/[id]/f/[...path]/route";
const ROUTES = { "/api/codeship": "app/api/codeship/route", "/api/codeship/upload": "app/api/codeship/upload/route",
  "/api/codeshare": "app/api/codeshare/route", "/api/codedata": "app/api/codedata/route",
  "/api/share/report": "app/api/share/report/route", "/api/code/sessions": "app/api/code/sessions/route",
  "/api/auth/account/export": "app/api/auth/account/export/route" };

export async function openShip() {
  const mac = { root: "", sign: null, id: "", say: () => true, asked: [], tools: null, calls: [], sent: [] };
  const L = await openServer({ real: true, more: [FILE, "server/appfiles", "server/sharestore", "server/codeshare",
    "server/codesnap", "server/purge",
    "server/desktop/devices", "server/desktop/folders", ...Object.values(ROUTES)],
  relay: async (url, b) => {
    if (url !== "/desktop" || !mac.id) return null;
    if (b.op === "status") return { devices: [{ id: mac.id, since: 1, remote: true }] };
    if (b.op === "manifest") return { m: { device: { id: mac.id, name: "MacBook của Lan" }, state: "online",
      folders: [{ id: "f1", name: "du-an", path: mac.root, mode: "rw" }], tools: [], draft: "/tmp/x", tree: "" } };
    if (b.op === "call") return { t: "result", r: await macCall(b.env) };
    return {};
  } });
  const AS = L.m.authstore;
  const as = (email, o = {}) => {
    const id = email === "lab@synchro.test" ? L.user.id
      : AS.createUser({ email, name: email.split("@")[0], verified: o.verified !== false }).id;
    if (o.role) AS.db().prepare("UPDATE users SET role = ? WHERE id = ?").run(o.role, id);
    const user = AS.getUser(id);
    const cookie = AS.createSession(user, new Request("http://localhost/"), o.how ?? "password").split(";")[0];
    return { id, user, cookie, post: (p, body, h) => post(cookie, p, body, h) };
  };
  const post = async (cookie, p, body, headers, method) => {
    const r = await answer(cookie, p, body, method, headers);
    return { s: r.status, j: await r.json() };
  };
  function answer(cookie, p, body, method = "POST", headers = {}) {
    const u = new URL(p, "http://localhost"), f = L.m[ROUTES[u.pathname]]?.[method];
    const bare = method === "DELETE" || method === "GET";
    return f(new Request(u, { method, body: bare ? undefined : JSON.stringify(body), headers: {
      host: "localhost", origin: "http://localhost", "content-type": "application/json", ...(cookie ? { cookie } : {}),
      ...headers } }), { params: Promise.resolve({}) });
  }
  /** Mở một địa chỉ tệp của trang đã đưa lên, không kèm cookie như khung cô lập. */
  const raw = (url, headers = {}) => {
    const u = new URL(url, "http://localhost"), at = u.pathname.split("/");
    return L.m[FILE].GET(new Request(u, { headers: { host: "localhost", ...headers } }),
      { params: Promise.resolve({ id: at[3], path: at.slice(5).map(decodeURIComponent) }) });
  };
  const file = async (url, headers) => {
    const r = await raw(url, headers);
    return { s: r.status, h: r.headers, t: await r.text() };
  };
  /** Dự án của một phiên trong workspace. */
  const project = (uid, sid, files) => {
    const root = path.join(L.tmp, "ws", uid, `s${sid}`);
    for (const [p, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), body);
    }
    return root;
  };
  async function macCall(env) {
    mac.calls.push(env);
    const tool = mac.tools.find((t) => t.def.name === env.tool);
    if (!tool) return { ok: false, code: "not_found", message: "không có công cụ này" };
    const ctx = { env, signal: new AbortController().signal, progress() {}, draftDir: "/tmp/x",
      grants: () => [{ root: mac.root, mode: "rw" }],
      resolve: async (p) => {
        const real = fs.realpathSync(p);
        if (real !== mac.root && !real.startsWith(`${mac.root}/`)) throw new Error("ngoài thư mục đã cấp");
        return real;
      } };
    try {
      const specs = await tool.classify(env.input, ctx);
      if (specs.some((s) => s.irreversible)) {
        mac.asked.push(specs[0]);
        if (!mac.say(specs[0])) return { ok: false, code: "denied", message: "Bạn đã từ chối trên máy Mac." };
      }
      return { ok: true, ...await tool.run(env.input, ctx) };
    } catch (e) { return { ok: true, isError: true, content: e.message }; }
  }
  /** Phiên sid của người này mở thư mục root trên máy Mac. */
  async function pair(who, sid, root) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    mac.root = fs.realpathSync(root);
    mac.id = L.m["server/desktop/devices"].pairDevice(who.user, { name: "MacBook của Lan", os: "darwin",
      pubkey: publicKey.export({ type: "spki", format: "der" }).toString("base64") }).id;
    // Máy đang mở app: lần kết nối gần nhất là mốc của khóa ký lời gọi.
    AS.db().prepare("UPDATE desktop_devices SET last_seen = ?, remote = 1 WHERE id = ?").run(Date.now(), mac.id);
    L.m["server/codestore"].putSession(who.id, sid, { title: "Phiên trên máy", data: { nodes: [], sel: {} } });
    L.m["server/desktop/folders"].connectFolder(who.id, `code-${sid}`, mac.id,
      { id: "f1", name: "du-an", path: mac.root, mode: "rw" });
    mac.sign = (m) => crypto.sign(null, Buffer.from(m), privateKey).toString("base64url");
    // Mã của app dựng bằng chính esbuild của app.
    const need = createRequire(path.resolve("desktop/package.json"));
    const out = path.join(L.tmp, "pack.cjs");
    await need("esbuild").build({ entryPoints: ["desktop/src/ship/pack.ts"], bundle: true, platform: "node",
      format: "cjs", outfile: out, external: ["electron"], logLevel: "warning" });
    const { default: P } = await import(pathToFileURL(out).href);
    const changes = { files: [], patches: {} };
    mac.changes = changes;
    mac.tools = P.shipTools({ en: () => false, device: () => ({ id: mac.id, sign: mac.sign }),
      code: { list: async () => changes.files, patch: async (_c, p) => changes.patches[p] },
      http: async (p, body) => {
        mac.sent.push(Buffer.from(body.data, "base64").toString("utf8"));
        const r = await post("", p, mac.bend ? mac.bend(body) : body);
        return { status: r.s, json: r.j };
      } });
  }
  return { L, mac, pair, as, post, answer, raw, routes: Object.keys(ROUTES), file, project, db: AS.db() };
}
/** Chờ một việc dài (máy Mac) tới khi có kết quả, như trang vẫn hỏi lại. */
export async function wait(who, url, sid, first) {
  let r = first;
  for (let i = 0; i < 300 && r.s === 200 && r.j.job; i++) {
    await new Promise((f) => setTimeout(f, 30));
    r = await who.post(url, { op: "job", sid, job: r.j.job });
  }
  return r;
}
