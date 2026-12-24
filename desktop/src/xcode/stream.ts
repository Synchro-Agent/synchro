// Một khung đang xem một máy giả lập: hình đi ra, chạm và phím đi vào, qua cùng một cổng. Bình thường là đường sống
// (live.ts); Xcode không cho thì tự chuyển sang ảnh chụp liên tục và trình điều khiển, khung vẫn dùng được và có
// câu nói rõ vì sao chậm. Trang chỉ cần biết một dạng khung hình và một bộ lệnh.
import crypto from "node:crypto";
import type { SimDevice } from "./dest";
import { type Hand, Hands, Taken } from "./hands";
import { Live, LiveOff, type Viewer } from "./live";
import { type Button, type Shot, Sims, type Size, shown } from "./sim";
import { type Frac, jpegPacket, toSeen } from "./wire";

/** starting: đang nối. live: hình chạy liên tục. shots: ảnh chụp, chậm hơn. off: máy chưa bật. */
export type Mode = "starting" | "live" | "shots" | "off";
/** Khung → tiến trình chính. Tọa độ là phần của màn hình gốc (toRaw trong wire.ts). */
export type ToSim =
  | { t: "ack"; seq: number }
  | { t: "size"; max: number }
  | { t: "restart" }
  | { t: "touch"; phase: "down" | "move" | "up"; p: number[] }
  | { t: "scroll"; at: [number, number]; by: [number, number] }
  | { t: "key"; usage: number; down: boolean }
  | { t: "text"; text: string; erase?: number }
  // tap: bấm rồi nhả ngay; helper tự giữ đúng nhịp nên khung hay app có khựng cũng không thành nhấn giữ.
  | { t: "button"; page: number; usage: number; down?: boolean; tap?: true }
  | { t: "back" }
  | { t: "retry" };
/** Tiến trình chính → khung. Khung hình là Uint8Array riêng (wire.ts), không nằm ở đây. */
export type FromSim =
  | { t: "mode"; mode: Mode; why: string }
  | { t: "turn"; turn: number }
  | { t: "touch"; phase: "down" | "move" | "up"; p: number[] }
  | ({ t: "hand" } & Hand)
  | { t: "error"; text: string };

const SLOW = "Bản Xcode này chưa cho xem trực tiếp, nên màn hình hiện bằng ảnh chụp và chậm hơn.";
// Ảnh chụp: màn hình đứng yên thì hỏi thưa dần tới nửa giây một lần.
const REST_MAX = 500;
const TAP = 0.02;
// Vừa chạm vào ô chữ: máy đang bận cần tới hơn một giây mới nhận ô ấy.
const FIELD_MS = 1800;
const between = (v: unknown, a: number, b: number) => typeof v === "number" && v >= a && v <= b;
const fracs = (v: unknown, n: number[]): v is number[] =>
  Array.isArray(v) && n.includes(v.length) && v.every((q) => between(q, 0, 1));

export class Stream {
  private mode: Mode = "starting";
  private why = "";
  private viewer: Viewer | null = null;
  private offs: (() => void)[] = [];
  private max = 0;
  private closed = false;
  private loop = 0;
  private wake: (() => void) | null = null;
  private seen: (() => void) | null = null;
  private seq = 0;
  /** Cú chạm đang gom lại, khi không gửi được từng điểm. */
  private down: { p: Frac; at: number; last: Frac } | null = null;
  private turn = 0;
  /** Ngón, phím, nút mà chính khung này đang giữ: đóng khung thì nhả đúng những thứ đó. */
  private finger: number[] | null = null;
  private keys = new Set<number>();
  private pressed = new Map<string, { page: number; usage: number }>();
  /** Chữ đang vào máy: phím và chạm gõ sau nó phải đợi, nếu không sẽ chen lên trước. */
  private tail: Promise<unknown> | null = null;
  /** Đã biết ô đang nhận chữ; chạm hay bấm nút thì phải hỏi lại. */
  private landed = false;
  private size: Size | null = null;

  constructor(private live: Live, private sims: Sims, private hands: Hands, private d: SimDevice,
    private send: (m: FromSim | Uint8Array) => void) {
    const udid = d.udid;
    this.offs.push(live.on((e) => {
      if (e.udid !== udid) return;
      if (e.type === "state") this.follow();
      else if (e.type === "turn") this.send({ t: "turn", turn: e.turn });
      else this.send({ t: "touch", phase: e.phase, p: e.p });
    }), sims.onTip((u, t) => { if (u === udid) this.send({ t: "touch", ...t }); }),
    hands.on((h) => { if (h.udid === udid) this.send({ t: "hand", ...h }); }));
    this.send({ t: "hand", ...hands.view(udid) });
    this.viewer = live.watch(udid, 0, (b) => this.send(b));
    this.open();
  }
  private open() {
    this.follow();
    this.live.open(this.d.udid).then(() => this.follow(), (e: Error) => {
      if (!(e instanceof LiveOff)) console.warn("[sim] mở đường sống:", e.message);
      this.follow(true);
    });
  }
  /** late: đã chờ đủ lâu mà helper vẫn chưa xong thì đi đường ảnh chụp trong lúc nó cố tiếp. */
  private follow(late = false) {
    if (this.closed) return;
    const s = this.live.state(this.d.udid);
    if (s.state === "ready") {
      const turn = this.live.info(this.d.udid)?.turn ?? 0;
      this.set("live", "");
      this.send({ t: "turn", turn });
    } else if (s.state === "waiting") this.set("off", "");
    else if (s.state === "off" || late) this.set("shots", SLOW);
    else if (this.mode !== "shots") this.set("starting", "");
  }
  private set(mode: Mode, why: string) {
    if (mode === this.mode && why === this.why && this.seq) return;
    this.seq ||= 1;
    this.mode = mode;
    this.why = why;
    this.send({ t: "mode", mode, why });
    if (mode === "shots") void this.shots();
    else this.loop++;
  }

  hear(m: unknown) {
    const o = (m && typeof m === "object" ? m : {}) as Partial<ToSim>;
    switch (o.t) {
      case "ack":
        this.seen?.();
        if (typeof o.seq === "number") this.viewer?.ack(o.seq);
        return;
      case "size":
        if (!between(o.max, 0, 16384)) return;
        this.max = o.max!;
        this.viewer?.size(o.max!);
        this.wake?.();
        return;
      case "restart": return this.viewer?.restart();
      // Trả máy cho model sau khi người dùng đã cầm.
      case "back": return this.hands.back(this.d.udid);
      case "retry":
        this.live.retry(this.d.udid);
        return this.open();
      default: return this.line(o as ToSim);
    }
  }
  private line(m: ToSim) {
    const run = () => this.input(m).catch((e: Error) => {
      // Người dùng tự ngắt chữ của mình (bấm Dừng, chạm chỗ khác): không phải lỗi để báo.
      if (!(e instanceof Taken)) this.send({ t: "error", text: e.message });
    });
    if (!this.tail && m.t !== "text") return void run();
    const mine = this.tail = (this.tail ?? Promise.resolve()).then(() => (this.closed ? undefined : run()))
      .finally(() => { if (this.tail === mine) this.tail = null; });
  }
  /** Chờ tới khi có ô nhận chữ. false: chưa có ô nào. Không hỏi được máy thì cứ gõ. */
  private async field(): Promise<boolean> {
    if (this.landed || !this.live.info(this.d.udid)?.tree) return true;
    for (const end = Date.now() + FIELD_MS; ;) {
      const f = await this.sims.focus(this.d);
      if (!f || f.role) return this.landed = true;
      if (Date.now() > end || this.closed) return false;
      await new Promise((ok) => setTimeout(ok, 80));
    }
  }

  // ---- Chạm và phím của người dùng
  private async input(m: ToSim) {
    const id = this.d.udid;
    const info = this.mode === "live" ? this.live.info(id) : null;
    const began = (m.t === "touch" && m.phase === "down") || m.t === "scroll" || m.t === "text"
      || ((m.t === "key" || m.t === "button") && m.down);
    if (began) this.hands.touch(id);
    switch (m.t) {
      case "touch":
        if (!fracs(m.p, [2, 4]) || !["down", "move", "up"].includes(m.phase)) return;
        this.landed = false;
        this.finger = m.phase === "up" ? null : m.p;
        if (info?.touch) return this.live.post(id, { op: "touch", phase: m.phase, p: m.p });
        return this.gather(m.phase, { x: m.p[0], y: m.p[1] });
      case "scroll":
        if (!fracs(m.at, [2]) || !Array.isArray(m.by) || !m.by.every((v) => between(v, -1, 1))) return;
        if (info?.touch) this.live.post(id, { op: "scroll", x: m.at[0], y: m.at[1], dx: m.by[0], dy: m.by[1] });
        return;
      case "key":
        if (!between(m.usage, 1, 0xe7)) return;
        // Return, Tab có thể chuyển sang ô khác hay đóng ô.
        if (m.usage === 0x28 || m.usage === 0x2b) this.landed = false;
        if (m.down) this.keys.add(m.usage);
        else this.keys.delete(m.usage);
        if (info?.keys) return this.live.post(id, { op: "key", usage: m.usage, down: m.down === true });
        // Trình điều khiển gõ được chữ và Return; phím khác phải có đường sống.
        if (m.down && m.usage === 0x28) return this.sims.type(this.d, "\n", { secure: true });
        return;
      case "text": {
        const text = typeof m.text === "string" ? m.text.slice(0, 5000) : "";
        const erase = between(m.erase, 0, 200) ? m.erase : 0;
        if (!text && !erase) return;
        const ok = await this.field();
        if (!ok) this.send({ t: "error", text: "Chưa có ô chữ nào đang chọn trên máy." });
        // Trò chơi và app nghe phím thẳng thì không có ô nào cả: phím thường vẫn gửi, chữ phải dán thì không có chỗ.
        if (ok || /^[ -~\n]*$/.test(text)) await this.sims.type(this.d, text, { secure: true, erase });
        this.landed ||= !ok;
        return;
      }
      case "button": {
        if (!between(m.page, 1, 0xffff) || !between(m.usage, 1, 0xffff)) return;
        this.landed = false;
        if (m.tap && info) return void await this.live.ask(id, { op: "button", page: m.page, usage: m.usage, ms: 80 });
        if (m.down) this.pressed.set(`${m.page}:${m.usage}`, { page: m.page, usage: m.usage });
        else this.pressed.delete(`${m.page}:${m.usage}`);
        if (info) {
          await this.live.ask(id, { op: "button", page: m.page, usage: m.usage, down: m.down === true });
          return;
        }
        const b = m.page === 12 ? ({ 0x40: "home", 0x30: "lock" } as Record<number, Button>)[m.usage] : undefined;
        if ((m.down || m.tap) && b) await this.sims.button(this.d, b);
      }
    }
  }
  /** Không gửi được từng điểm: gom cả cú chạm rồi làm một lần, như chạm hoặc vuốt. */
  private async gather(phase: string, p: Frac) {
    if (phase === "down") this.down = { p, at: Date.now(), last: p };
    if (this.down) this.down.last = p;
    if (phase !== "up" || !this.down || !this.size) return;
    const { p: a, at } = this.down;
    this.down = null;
    const ms = Date.now() - at;
    const see = shown(this.size, this.turn);
    const [from, to] = [a, p].map((q) => toSeen(q, this.turn)).map((q) => ({ x: q.x * see.w, y: q.y * see.h }));
    if (Math.hypot(p.x - a.x, p.y - a.y) < TAP)
      await this.sims.tap(this.d, from, { hold: ms >= 500 ? Math.min(ms, 5000) / 1000 : 0 });
    else await this.sims.swipe(this.d, from, to, Math.max(80, ms));
    this.wake?.();
  }

  // ---- Đường dự phòng: ảnh chụp liên tục
  private async shots() {
    const mine = ++this.loop;
    let last = "";
    let rest = 0;
    while (mine === this.loop && !this.closed) {
      if (this.max > 0) {
        try {
          const s = await this.sims.shot(this.d.udid);
          if (mine !== this.loop || this.closed) return;
          this.size ??= await this.sims.points(this.d, s);
          const id = crypto.createHash("sha1").update(s.jpeg).digest("hex") + s.turn;
          rest = id === last ? Math.min(REST_MAX, rest * 1.5 + 40) : 40;
          if (id !== last) await this.show(s);
          last = id;
        } catch (e) {
          if (mine !== this.loop) return;
          if (/chưa bật/.test((e as Error).message)) return this.set("off", "");
          this.send({ t: "error", text: (e as Error).message });
          rest = 3000;
        }
      } else {
        last = "";
        rest = REST_MAX;
      }
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, rest);
        this.wake = () => { clearTimeout(t); ok(); };
      });
    }
  }
  /** Gửi một ảnh rồi chờ khung vẽ xong mới chụp tiếp. */
  private async show(s: Shot) {
    if (s.turn !== this.turn) this.send({ t: "turn", turn: s.turn });
    this.turn = s.turn;
    const { turn, native: { w, h }, jpeg } = s;
    this.send(jpegPacket({ turn, seq: ++this.seq, at: performance.now(), w, h }, jpeg));
    await new Promise<void>((ok) => {
      const t = setTimeout(ok, 1500);
      this.seen = () => { clearTimeout(t); this.seen = null; ok(); };
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.loop++;
    this.wake?.();
    this.seen?.();
    for (const f of this.offs) f();
    this.viewer?.close();
    // Khung đóng giữa một cú kéo: nhấc ngón lên. Thao tác của model (hay của khung khác) vẫn chạy tiếp.
    const post = (op: Record<string, unknown>) => this.live.post(this.d.udid, op);
    if (this.finger) post({ op: "touch", phase: "up", p: this.finger });
    for (const usage of this.keys) post({ op: "key", usage, down: false });
    for (const b of this.pressed.values()) post({ op: "button", ...b, down: false });
  }
}
