// Máy Mac giả lập nói đúng giao thức Synchro Desktop (shared/desktop/protocol.ts), cho kiểm thử API với dev-mock:
// đăng nhập qua "trình duyệt" (start → approve → finish), ghép nối khóa Ed25519, xin vé bằng chữ ký, nối WebSocket tới
// dịch vụ chuyển tiếp, khai manifest, kiểm HMAC / hạn / id lặp của từng lời gọi rồi trả kết quả cố định. Không chạm vào
// máy thật.
// Dùng: import { mockDesktop } from "./mock-desktop.mjs"; const mac = await mockDesktop({ base, browser }); await
// mac.connect();
import crypto from "node:crypto";
import WebSocket from "ws";

export const canonical = (v) => {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x === undefined ? null : x)).join(",")}]`;
  const keys = Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
};
export const macOf = (key, env) => {
  const rest = { ...env };
  delete rest.mac;
  return crypto.createHmac("sha256", key).update(canonical(rest)).digest("base64url");
};

export const TOOLS = [
  {
    name: "fs_list",
    description: "Liệt kê thư mục (giả lập)",
    input_schema: { type: "object", properties: { path: { type: "string" } } },
    readOnly: true,
    family: "fs",
    label: "Xem thư mục {path}",
  },
  {
    name: "shell_run",
    description: "Chạy lệnh (giả lập)",
    input_schema: {
      type: "object",
      properties: { command: { type: "string" }, why: { type: "string" } },
      required: ["command"],
    },
    readOnly: false,
    family: "shell",
    label: "Chạy lệnh {command}",
  },
];

/**
 * browser(method, path, body): client đã đăng nhập Synchro trên "trình duyệt" (cookie, Origin) để bấm đồng ý ở
 * /desktop/signin. o.state, o.remote, o.big: trạng thái máy, "Cho phép từ thiết bị khác", trả kết quả lớn để thử giới
 * hạn khung.
 */
export async function mockDesktop({ base, browser, name = "Mac giả lập", state = "online", remote = false }) {
  let cookie = "";
  const req = async (method, p, body, headers = {}) => {
    const r = await fetch(base + p, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    let j = null;
    try {
      j = await r.json();
    } catch {
      /* thân không phải JSON: trả null cho kiểm thử tự báo */
    }
    return { s: r.status, j };
  };
  const mac = {
    state,
    remote,
    name,
    deviceId: null,
    uid: null,
    callKey: null,
    ws: null,
    calls: [],
    seen: new Set(),
    rejected: [],
    keys: crypto.generateKeyPairSync("ed25519"),
    req,
    cookie: () => cookie,
    /** Đăng nhập kiểu PKCE qua "trình duyệt hệ thống". */
    async signin() {
      const verifier = crypto.randomBytes(32).toString("base64url");
      const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
      const s = await req("POST", "/api/desktop/signin/start", { challenge, device: name });
      if (s.s !== 200) throw new Error(`signin/start ${s.s} ${JSON.stringify(s.j)}`);
      const a = await browser("POST", "/api/desktop/signin/approve", { h: s.j.h });
      if (a.s !== 200) throw new Error(`signin/approve ${a.s} ${JSON.stringify(a.j)}`);
      const u = new URL(a.j.redirect);
      const f = await req("POST", "/api/desktop/signin/finish", {
        h: u.searchParams.get("h"),
        code: u.searchParams.get("code"),
        verifier,
      });
      if (f.s !== 200) throw new Error(`signin/finish ${f.s} ${JSON.stringify(f.j)}`);
      return f.j;
    },
    async pair() {
      const pubkey = mac.keys.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
      const r = await req(
        "POST",
        "/api/desktop/pair",
        { pubkey, name, os: "darwin", arch: "arm64", app: "0.0.0-mock" },
        { "X-Synchro-Desktop": "1" },
      );
      if (r.s === 200) {
        mac.deviceId = r.j.deviceId;
        mac.uid = r.j.uid;
      }
      return r;
    },
    sign(ts, nonce) {
      return crypto
        .sign(null, Buffer.from(`${mac.deviceId}|${ts}|${nonce}|connect`), mac.keys.privateKey)
        .toString("base64url");
    },
    /**
     * Nhận một phiên đăng nhập trong cửa sổ app (cookie cho trước, ví dụ đăng nhập bằng email và mật khẩu) làm phiên
     * của máy, như tiến trình chính của app thật làm sau khi cookie đổi. sig: chữ ký thay thế (kiểm thử chữ ký sai).
     */
    async adopt(sessionCookie, o = {}) {
      const ts = Date.now();
      const nonce = crypto.randomBytes(12).toString("base64url");
      const sig = o.sig ?? crypto
        .sign(null, Buffer.from(`${mac.deviceId}|${ts}|${nonce}|adopt`), mac.keys.privateKey)
        .toString("base64url");
      const r = await fetch(base + "/api/desktop/adopt", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          ...(o.headers ?? { "X-Synchro-Desktop": "1" }),
        },
        body: JSON.stringify({ deviceId: mac.deviceId, ts, nonce, sig }),
      });
      return { s: r.status, j: await r.json().catch(() => null) };
    },
    async ticket() {
      const ts = Date.now();
      const nonce = crypto.randomBytes(12).toString("base64url");
      return req("POST", "/api/desktop/connect", { deviceId: mac.deviceId, ts, nonce, sig: mac.sign(ts, nonce) });
    },
    manifest(conv) {
      return {
        proto: 1,
        rev: `r-${mac.state}-${mac.remote}`,
        state: mac.state,
        remote: mac.remote,
        device: { name, os: "darwin", arch: "arm64", app: "0.0.0-mock" },
        tools: mac.state === "online" ? TOOLS : [],
        folders: [{ id: "g1", name: "Dự án", path: "/Users/mock/Dự án", mode: "rw", scope: "chat" }],
        plugins: [],
        tree: "/Users/mock/Dự án\n  báo cáo.xlsx (12 KB)",
        draft: `/Users/mock/drafts/${conv ?? "_"}`,
        cu: { screen: false, ax: false },
      };
    },
    async connect() {
      const t = await mac.ticket();
      if (t.s !== 200) throw new Error(`connect ${t.s} ${JSON.stringify(t.j)}`);
      mac.callKey = t.j.callKey;
      const ws = new WebSocket(t.j.url);
      mac.ws = ws;
      const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
      mac.send = send;
      ws.on("message", (raw) => {
        const m = JSON.parse(String(raw));
        if (m.t === "manifest") return send({ t: "mres", id: m.id, m: mac.manifest(m.conv) });
        if (m.t === "bye") mac.bye = m.reason;
        if (m.t !== "call") return;
        const env = m.env;
        mac.calls.push(env);
        // Máy thật: tạm dừng → paused; HMAC sai / id lặp → bad_mac; hết hạn → expired; sai tài khoản → wrong_account.
        const r =
          mac.state !== "online"
            ? {
                ok: false,
                code: mac.state === "locked" ? "locked" : "paused",
                message: "Synchro Desktop đang tạm dừng.",
              }
            : env.mac !== macOf(mac.callKey, env) || mac.seen.has(env.id)
              ? { ok: false, code: "bad_mac", message: "Synchro Desktop từ chối lời gọi không hợp lệ." }
              : env.exp < Date.now() - 60_000
                ? { ok: false, code: "expired", message: "hết hạn" }
                : env.uid !== mac.uid || env.device !== mac.deviceId
                  ? { ok: false, code: "wrong_account", message: "sai tài khoản" }
                  : (env.origin === "remote" || env.origin === "task") && !mac.remote
                    ? { ok: false, code: "blocked", message: "chưa cho phép từ thiết bị khác" }
                    : null;
        mac.seen.add(env.id);
        if (r) {
          mac.rejected.push(r.code);
          return send({ t: "res", id: env.id, r });
        }
        if (env.tool === "shell_run")
          send({ t: "ev", ev: { t: "wait", id: env.id, title: "Chạy lệnh trong Terminal của bạn?" } });
        const content =
          env.tool === "fs_list"
            ? "/Users/mock/Dự án\nbáo cáo.xlsx (12 KB)\nghi-chú.md (1 KB)"
            : env.input?.command === "#big"
              ? "x".repeat(9 * 1048576)
              : `$ ${env.input?.command}\nMOCK-OK\n[mã thoát 0]`;
        setTimeout(
          () => {
            if (env.tool === "shell_run") send({ t: "ev", ev: { t: "waited", id: env.id, ok: true } });
            // "#taint": máy thật báo kết quả là nội dung bên ngoài (tệp tải về, lệnh mạng).
            const taint = env.input?.command === "#taint";
            // "#perm-…": macOS đã từ chối quyền (Ghi màn hình, Tự động hóa với Notes); "#perm-bad": máy khai sai dạng.
            const PERM = {
              "#perm-screen": { kind: "screen" },
              "#perm-notes": { kind: "automation", app: "Notes" },
              "#perm-bad": { kind: "root", app: "<b>x</b>".repeat(30) },
            };
            const perm = PERM[env.input?.command];
            if (perm) {
              const text = "macOS chưa cho Synchro quyền này. Người dùng bấm Mở Cài đặt rồi nhờ Synchro thử lại.";
              return send({ t: "res", id: env.id, r: { ok: true, content: text, isError: true, perm } });
            }
            send({ t: "res", id: env.id, r: { ok: true, content, ...(taint ? { taint: true } : {}) } });
          },
          env.tool === "shell_run" ? 300 : 10,
        );
      });
      await new Promise((ok, no) => {
        ws.once("open", ok);
        ws.once("error", no);
      });
      send({
        t: "hello",
        proto: 1,
        app: "0.0.0-mock",
        os: "darwin",
        arch: "arm64",
        state: mac.state,
        rev: "r",
        remote: mac.remote,
      });
      mac.closed = new Promise((ok) => ws.once("close", ok));
      return mac;
    },
    setState(s) {
      mac.state = s;
      mac.send?.({ t: "state", state: s, rev: `r-${s}` });
    },
    setRemote(on) {
      mac.remote = on;
      mac.ws?.close();
    },
    close() {
      mac.ws?.close();
    },
  };
  return mac;
}
