// Kênh tới máy chủ (R2). Máy Mac tự mở WebSocket ra ngoài tới dịch vụ chuyển tiếp, bằng vé 60 giây xin được nhờ chữ ký
// Ed25519 của khóa riêng thiết bị. Mỗi lời gọi công cụ phải có HMAC đúng (callKey của kết nối hiện tại, nhận qua HTTPS
// lúc connect, không qua relay), còn hạn (lệch đồng hồ ≤ 60 giây) và id chưa từng thấy; sai một điều là từ chối.
import crypto from "node:crypto";
import { macOk } from "../../../shared/desktop/canon";
import { DESK_LIMITS, DESKTOP_PROTO } from "../../../shared/desktop/protocol";
import type {
  CallEnvelope,
  CallEvent,
  CallOrigin,
  CallResult,
  DeskErr,
  DeskManifest,
  DeskState,
  DeskToRelay,
  RelayToDesk,
} from "../../../shared/desktop/protocol";

export type HttpRes = { status: number; json: Record<string, unknown> | null };
export type Http = (
  path: string,
  body: unknown,
  o?: { cookie?: boolean; headers?: Record<string, string> },
) => Promise<HttpRes>;
export interface WsLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(ev: "open" | "close" | "error" | "message", f: (...a: unknown[]) => void): void;
}
export type ConnectInfo = { iat: number; callKey: string; user: { id: string; email: string; name?: string } };

export type ChannelDeps = {
  http: Http;
  ws(url: string): WsLike;
  device(): { id: string; sign(msg: string): string } | null;
  state(): { state: DeskState; rev: string; remote: boolean };
  hello(): { app: string; os: string; arch: string };
  call(env: CallEnvelope, cancel: AbortSignal, emit: (e: CallEvent) => void): Promise<CallResult>;
  manifest(conv: string | null, origin: CallOrigin): Promise<DeskManifest>;
  rejected(env: CallEnvelope, code: DeskErr, why: string): void;
  stopAll(): void;
  phase(p: "connecting" | "online" | "offline", info?: ConnectInfo): void;
  bye(reason: "replaced" | "revoked" | "signed_out"): void;
  now?(): number;
};

const SEEN_MS = 15 * 60_000;

export class Channel {
  private sock: WsLike | null = null;
  private info: ConnectInfo | null = null;
  private seen = new Map<string, number>();
  private running = new Map<string, AbortController>();
  private stopped = true;
  private retry = 0;
  private timer: NodeJS.Timeout | null = null;
  private ka: NodeJS.Timeout | null = null;
  constructor(private d: ChannelDeps) {}

  private now() {
    return this.d.now?.() ?? Date.now();
  }
  get user() {
    return this.info?.user ?? null;
  }
  /** Kiểm một lời gọi trước khi làm gì (R2). Trả mã lỗi, hoặc null nếu hợp lệ. */
  verify(env: CallEnvelope): { code: DeskErr; why: string } | null {
    if (!this.info) return { code: "offline", why: "chưa kết nối" };
    if (!env || env.v !== 1 || typeof env.id !== "string" || !env.id)
      return { code: "bad_input", why: "phong bì hỏng" };
    if (!macOk(this.info.callKey, env)) return { code: "bad_mac", why: "HMAC sai" };
    const now = this.now();
    if (!(env.iat <= now + DESK_LIMITS.skewMs && env.exp >= now - DESK_LIMITS.skewMs && env.exp > env.iat)) {
      return { code: "expired", why: "hết hạn hoặc lệch giờ" };
    }
    for (const [k, t] of this.seen) if (now - t > SEEN_MS) this.seen.delete(k);
    if (this.seen.has(env.id)) return { code: "bad_mac", why: "id lặp lại" };
    this.seen.set(env.id, now);
    return null;
  }
  private send(o: DeskToRelay) {
    if (this.sock?.readyState !== 1) return;
    try {
      this.sock.send(JSON.stringify(o));
    } catch (e) {
      console.error("[channel] gửi lỗi:", (e as Error).message);
    }
  }
  sendState() {
    const s = this.d.state();
    this.send({ t: "state", state: s.state, rev: s.rev });
  }
  /** Hủy mọi lời gọi đang chạy (tạm dừng, "Dừng mọi việc" từ web). */
  abortAll() {
    for (const c of this.running.values()) c.abort();
  }

  start() {
    this.stopped = false;
    if (!this.sock && !this.timer) void this.connect();
  }
  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.abortAll();
    this.sock?.close(1000, "stop");
    this.sock = null;
    this.info = null;
  }
  private later() {
    if (this.stopped) return;
    // Lùi dần 1, 2, 4… tối đa 30 giây, lệch ngẫu nhiên để nhiều máy không cùng ập vào lúc máy chủ vừa khởi động lại.
    const ms = Math.min(30_000, 1000 * 2 ** Math.min(this.retry++, 5)) * (0.75 + Math.random() * 0.5);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, ms);
  }
  private async connect() {
    const dev = this.d.device();
    if (!dev || this.stopped) return;
    this.d.phase("connecting");
    const ts = this.now();
    const nonce = crypto.randomBytes(12).toString("base64url");
    let r: HttpRes;
    try {
      r = await this.d.http("/api/desktop/connect", {
        deviceId: dev.id,
        ts,
        nonce,
        sig: dev.sign(`${dev.id}|${ts}|${nonce}|connect`),
      });
    } catch (e) {
      console.error("[channel] connect:", (e as Error).message);
      this.d.phase("offline");
      return this.later();
    }
    if (r.status === 401 || r.status === 410) {
      // Thiết bị đã bị gỡ ở web (hoặc tài khoản không còn): về "chưa ghép nối", xóa khóa riêng.
      this.d.bye("revoked");
      return;
    }
    const j = r.json ?? {};
    if (r.status !== 200 || typeof j.url !== "string" || typeof j.callKey !== "string") {
      console.error("[channel] connect bị từ chối:", r.status, j.error);
      this.d.phase("offline");
      return this.later();
    }
    this.info = { iat: Number(j.iat), callKey: String(j.callKey), user: j.user as ConnectInfo["user"] };
    let ws: WsLike;
    try {
      ws = this.d.ws(String(j.url));
    } catch (e) {
      console.error("[channel] mở WebSocket:", (e as Error).message);
      this.d.phase("offline");
      return this.later();
    }
    this.sock = ws;
    ws.on("open", () => {
      this.retry = 0;
      const s = this.d.state();
      this.send({ t: "hello", proto: DESKTOP_PROTO, ...this.d.hello(), state: s.state, rev: s.rev, remote: s.remote });
      this.d.phase("online", this.info!);
      this.ka = setInterval(() => this.send({ t: "ka" }), 25_000);
    });
    ws.on("message", (m: unknown) => void this.onMessage(String(m)));
    ws.on("error", (e: unknown) => console.error("[channel] WebSocket:", (e as Error)?.message ?? e));
    ws.on("close", () => {
      if (this.ka) clearInterval(this.ka);
      this.ka = null;
      if (this.sock !== ws) return;
      this.sock = null;
      this.abortAll();
      if (!this.stopped) {
        this.d.phase("offline");
        this.later();
      }
    });
  }
  private async onMessage(raw: string) {
    let m: RelayToDesk;
    try {
      m = JSON.parse(raw) as RelayToDesk;
    } catch {
      // Khung không phải JSON: không phải từ relay của Synchro, bỏ qua.
      return;
    }
    if (m.t === "call") return this.onCall(m.env);
    if (m.t === "cancel") return void this.running.get(String(m.id))?.abort();
    if (m.t === "stopall") {
      this.abortAll();
      this.d.stopAll();
      return;
    }
    if (m.t === "manifest") {
      try {
        this.send({ t: "mres", id: m.id, m: await this.d.manifest(m.conv ?? null, m.origin) });
      } catch (e) {
        console.error("[channel] manifest:", (e as Error).message);
      }
      return;
    }
    if (m.t === "bye") {
      // Bị thay (app thứ hai cùng thiết bị), bị gỡ hay đăng xuất: không tự nối lại, để hai bản app không giành nhau.
      this.stopped = true;
      this.d.bye(m.reason);
    }
  }
  private async onCall(env: CallEnvelope) {
    const bad = this.verify(env);
    if (bad) {
      this.d.rejected(env, bad.code, bad.why);
      this.send({
        t: "res",
        id: String(env?.id ?? ""),
        r: { ok: false, code: bad.code, message: "Synchro Desktop từ chối lời gọi không hợp lệ." },
      });
      return;
    }
    const ac = new AbortController();
    this.running.set(env.id, ac);
    try {
      const r = await this.d.call(env, ac.signal, (ev) => this.send({ t: "ev", ev }));
      this.send({ t: "res", id: env.id, r });
    } catch (e) {
      console.error("[channel] lời gọi lỗi:", e);
      this.send({ t: "res", id: env.id, r: { ok: false, code: "internal", message: "Lỗi trong Synchro Desktop." } });
    } finally {
      this.running.delete(env.id);
    }
  }
}
