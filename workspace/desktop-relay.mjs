// Cầu nối tới Synchro Desktop trên máy Mac của người dùng. Dùng chung cho dịch vụ workspace trên VPS
// (workspace/agent.mjs) và workspace giả lập khi chạy dev:mock (tools/mock-workspace.mjs), cùng mẫu với ext-relay.mjs.
// - App mở WebSocket /ws-agent/desk bằng vé ký HMAC mà Next cấp sau khi máy ký Ed25519 (k = "desk", d = id máy).
// - Next gửi lệnh qua HTTP POST /desktop { u, d, op, … } (giao thức ở shared/desktop/protocol.ts): call (NDJSON: các
//   dòng {"t":"ev","ev":…} rồi {"t":"result","r":CallResult}), manifest, cancel, status, stopall, kick.
// Relay không quyết định gì về quyền: chỉ kiểm lời gọi đúng tài khoản và đúng máy của kết nối, đếm giới hạn, rồi
// chuyển.
// Máy Mac tự kiểm HMAC, hạn, tài khoản, chính sách và hỏi người dùng.

const DESK_PROTO = 1;
const RECONNECT_MS = 30_000;
const RECENT_MS = 3 * 60_000;
const MANIFEST_MS = 1_500;
const CONCURRENT = 8;
const PER_MIN = 120;

const fail = (code, message) => ({ ok: false, code, message });
const str = (v, n) => String(v ?? "").slice(0, n);

export function createDeskRelay({ log = () => {} } = {}) {
  const users = new Map(); // u -> Map<d, conn>
  const gone = new Map(); // `${u}|${d}` -> lúc mất kết nối
  const waiting = new Map(); // `${u}|${d}` -> Set<hàm báo đã nối lại>
  let seq = 0;
  const conn = (u, d) => users.get(u)?.get(d) ?? null;
  const send = (c, o) => {
    try {
      if (c.ws.readyState === 1) c.ws.send(JSON.stringify(o));
    } catch (e) {
      log("desktop: gửi lỗi", e?.message ?? e);
    }
  };

  function attach(ws, u, d) {
    if (!users.has(u)) users.set(u, new Map());
    const map = users.get(u);
    const old = map.get(d);
    if (old) {
      send(old, { t: "bye", reason: "replaced" });
      old.ws.close(4000, "replaced");
    }
    const c = {
      ws,
      u,
      d,
      at: Date.now(),
      seen: Date.now(),
      hello: null,
      state: "online",
      rev: "",
      remote: false,
      pending: new Map(),
      manifests: new Map(),
      running: 0,
      recent: [],
    };
    map.set(d, c);
    const key = `${u}|${d}`;
    for (const f of waiting.get(key) ?? []) f();
    waiting.delete(key);
    ws.on("message", (m) => {
      c.seen = Date.now();
      let j;
      try {
        j = JSON.parse(m.toString());
      } catch {
        // Khung không phải JSON: bỏ qua, không đóng kết nối vì một khung hỏng.
        return;
      }
      if (j.t === "hello") {
        if (j.proto !== DESK_PROTO) {
          send(c, { t: "bye", reason: "signed_out" });
          return ws.close(4002, "proto");
        }
        c.hello = { app: str(j.app, 40), os: str(j.os, 20), arch: str(j.arch, 20) };
        c.state = ["online", "paused", "locked"].includes(j.state) ? j.state : "paused";
        c.rev = str(j.rev, 64);
        c.remote = j.remote === true;
      } else if (j.t === "state") {
        c.state = ["online", "paused", "locked"].includes(j.state) ? j.state : "paused";
        c.rev = str(j.rev, 64);
        if (c.state !== "online")
          for (const p of c.pending.values())
            p.ev({ t: "progress", id: p.id, text: `Máy Mac ${c.state === "locked" ? "vừa khóa" : "vừa tạm dừng"}` });
      } else if (j.t === "res" && c.pending.has(j.id)) {
        const p = c.pending.get(j.id);
        c.pending.delete(j.id);
        p.done(j.r && typeof j.r === "object" ? j.r : fail("internal", "Kết quả hỏng."));
      } else if (j.t === "mres" && c.manifests.has(j.id)) {
        const p = c.manifests.get(j.id);
        c.manifests.delete(j.id);
        p(j.m ?? null);
      } else if (j.t === "ev" && j.ev && c.pending.has(j.ev.id)) c.pending.get(j.ev.id).ev(j.ev);
    });
    ws.on("close", () => {
      if (map.get(d) === c) {
        map.delete(d);
        gone.set(key, Date.now());
      }
      if (!map.size && users.get(u) === map) users.delete(u);
      for (const p of c.pending.values())
        p.done(
          fail(
            "offline",
            "Máy Mac vừa mất kết nối giữa chừng; việc này có thể đã xong hoặc chưa. Kiểm tra lại rồi làm tiếp.",
          ),
        );
      c.pending.clear();
      for (const p of c.manifests.values()) p(null);
      c.manifests.clear();
    });
    ws.on("error", (e) => log("desktop: WebSocket", e?.message ?? e));
    log(`Synchro Desktop của ${u} đã kết nối (${d})`);
  }

  // Máy vừa mất kết nối (ngủ dậy, đổi Wi-Fi): lời gọi mới chờ nối lại tối đa 30 giây thay vì báo ngay "mất kết nối".
  const reconnect = (u, d, ms) =>
    new Promise((ok) => {
      if (conn(u, d)) return ok(true);
      const key = `${u}|${d}`;
      if (Date.now() - (gone.get(key) ?? 0) > RECENT_MS) return ok(false);
      const set = waiting.get(key) ?? new Set();
      waiting.set(key, set);
      const done = (v) => {
        clearTimeout(t);
        set.delete(f);
        ok(v);
      };
      const f = () => done(true);
      const t = setTimeout(() => done(false), ms);
      set.add(f);
    });

  async function call(u, d, env, timeout, onEvent, signal) {
    if (!env || typeof env !== "object" || env.uid !== u || env.device !== d || typeof env.id !== "string") {
      return fail("wrong_account", "Lời gọi không thuộc đúng tài khoản và máy này.");
    }
    let c = conn(u, d);
    if (!c && (await reconnect(u, d, Math.min(RECONNECT_MS, timeout)))) c = conn(u, d);
    if (!c) return fail("offline", "Synchro Desktop trên máy Mac chưa kết nối (máy tắt, ngủ, hoặc app chưa mở).");
    const now = Date.now();
    c.recent = c.recent.filter((x) => now - x < 60_000);
    if (c.running >= CONCURRENT || c.recent.length >= PER_MIN)
      return fail("busy", "Máy Mac đang nhận quá nhiều lời gọi. Đợi vài giây rồi thử lại.");
    c.recent.push(now);
    c.running++;
    return new Promise((ok) => {
      let t;
      const done = (r) => {
        clearTimeout(t);
        signal?.removeEventListener("abort", stop);
        c.pending.delete(env.id);
        c.running--;
        ok(r);
      };
      const stop = () => {
        send(c, { t: "cancel", id: env.id });
        done(fail("timeout", "Đã dừng."));
      };
      t = setTimeout(() => {
        send(c, { t: "cancel", id: env.id });
        done(fail("timeout", "Máy Mac chưa trả lời kịp (có thể thẻ duyệt còn chờ). Hỏi lại người dùng."));
      }, timeout);
      signal?.addEventListener("abort", stop, { once: true });
      c.pending.set(env.id, { id: env.id, done, ev: (e) => onEvent?.(e) });
      send(c, { t: "call", env });
    });
  }

  function manifest(u, d, conv, origin) {
    const c = conn(u, d);
    if (!c) return Promise.resolve(null);
    const id = `m${++seq}`;
    return new Promise((ok) => {
      const t = setTimeout(() => {
        c.manifests.delete(id);
        ok(null);
      }, MANIFEST_MS);
      c.manifests.set(id, (m) => {
        clearTimeout(t);
        ok(m);
      });
      send(c, { t: "manifest", id, conv: conv ?? null, origin: origin ?? "desktop" });
    });
  }

  const status = (u) => ({
    devices: [...(users.get(u)?.values() ?? [])].map((c) => ({
      id: c.d,
      state: c.state,
      app: c.hello?.app ?? "",
      since: c.at,
      seen: c.seen,
      rev: c.rev,
      remote: c.remote,
    })),
  });
  const kick = (u, d) => {
    const c = conn(u, d);
    if (!c) return;
    send(c, { t: "bye", reason: "revoked" });
    c.ws.close(4001, "revoked");
  };
  const stopall = (u, d) => {
    for (const c of users.get(u)?.values() ?? []) if (!d || c.d === d) send(c, { t: "stopall" });
  };

  // Next gọi (đã kiểm khóa Bearer). res: câu trả lời HTTP; op "call" trả NDJSON để sự kiện chờ duyệt tới ngay.
  async function http(b, res) {
    const u = String(b.u ?? "");
    const d = String(b.d ?? "");
    const json = (code, o) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(o));
    };
    if (!/^[\w-]{1,80}$/.test(u)) return json(400, { error: "Thiếu tài khoản" });
    switch (b.op) {
      case "call": {
        const ac = new AbortController();
        res.once("close", () => {
          if (!res.writableEnded) ac.abort();
        });
        res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
        const timeout = Math.max(1_000, Math.min(Number(b.timeout) || 120_000, 30 * 60_000));
        const r = await call(
          u,
          d,
          b.env,
          timeout,
          (ev) => {
            if (!res.writableEnded) res.write(JSON.stringify({ t: "ev", ev }) + "\n");
          },
          ac.signal,
        );
        if (!res.writableEnded) res.end(JSON.stringify({ t: "result", r }) + "\n");
        return;
      }
      case "manifest":
        return json(200, { m: await manifest(u, d, b.conv, b.origin) });
      case "cancel": {
        const c = conn(u, d);
        if (c) send(c, { t: "cancel", id: String(b.id ?? "") });
        return json(200, { ok: true });
      }
      case "status":
        return json(200, status(u));
      case "stopall":
        stopall(u, d || undefined);
        return json(200, { ok: true });
      case "kick":
        kick(u, d);
        return json(200, { ok: true });
      default:
        return json(400, { error: "Thao tác không hợp lệ." });
    }
  }
  return { attach, call, manifest, status, kick, stopall, http };
}
