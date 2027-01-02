// Màn hình sống của một máy giả lập: nhận gói hình qua cổng sim:live, giải nén bằng WebCodecs rồi vẽ lên canvas đúng
// bằng số điểm ảnh thật đang chiếm trên màn hình Mac. Đứt cổng thì tự nối lại. Kiểu tin: src/xcode/stream.ts.
import type { FromSim, Mode, ToSim } from "../../../src/xcode/stream";
import { codecOf, type FrameHead, frameHead, HEAD } from "../../../src/xcode/wire";
import { openPort } from "../../kit";

export type ScreenEvents = {
  /** Vừa vẽ một hình; first: hình đầu tiên kể từ khi chọn máy hay mất hình. */
  frame(first: boolean): void;
  mode(mode: Mode, why: string): void;
  other(m: Exclude<FromSim, { t: "mode" }>): void;
};
// Nối lại: chờ lâu dần, tối đa chừng này.
const AGAIN_MS = 4000;

export class Screen {
  readonly canvas = document.createElement("canvas");
  /** Đang giữ một hình của máy này. */
  has = false;
  private g = this.canvas.getContext("2d", { alpha: false })!;
  private port: MessagePort | null = null;
  private want: { chat: string; udid: string } | null = null;
  private life = 0;
  private fails = 0;
  private max = 0;
  // Cỡ khung cần, và cỡ lớn hơn đang chờ để chụp. Để riêng: khung co lại giữa lúc chờ không được đè lên cỡ chụp.
  private asked = 0;
  private need = 0;
  private dec: VideoDecoder | null = null;
  private codec = "";
  private heads = new Map<number, FrameHead>();
  private still = false;
  // Ảnh chụp gần nhất, cỡ gốc. Màn hình đứng yên thì không có ảnh mới, nên đổi cỡ khung là vẽ lại từ ảnh này.
  private photo: { b: Uint8Array; head: FrameHead } | null = null;
  private waits = new Set<(c: HTMLCanvasElement) => void>();

  constructor(private on: ScreenEvents) {}

  /** Xem máy này (null: thôi xem). Gọi lại với cùng máy thì không làm gì. */
  open(want: { chat: string; udid: string } | null) {
    if (want?.chat === this.want?.chat && want?.udid === this.want?.udid) return;
    this.want = want;
    this.fails = 0;
    this.drop();
    this.blank();
    if (want) void this.dial();
  }
  /** Bỏ hình đang giữ: máy đã tắt hoặc vừa đổi sang máy khác. */
  blank() {
    this.has = false;
    this.still = false;
    this.photo = null;
  }
  private drop() {
    this.life++;
    this.port?.close();
    this.port = null;
    this.closeDecoder();
  }
  private async dial() {
    const my = ++this.life;
    let port: MessagePort;
    try {
      port = await openPort("sim:live", this.want);
    } catch (e) {
      console.warn("[xcode] mở cổng máy giả lập:", e);
      if (my === this.life) this.again(my);
      return;
    }
    if (my !== this.life) return port.close();
    this.port = port;
    port.onmessage = (e: MessageEvent<Uint8Array | FromSim>) => { if (my === this.life) this.hear(e.data); };
    port.addEventListener("close", () => { if (my === this.life) this.again(my); });
    port.start();
    this.send({ t: "size", max: this.max });
  }
  private again(my: number) {
    this.port = null;
    this.closeDecoder();
    this.on.mode("starting", "");
    setTimeout(() => { if (my === this.life && this.want) void this.dial(); },
      Math.min(AGAIN_MS, 300 * 2 ** this.fails++));
  }

  send(m: ToSim) { this.port?.postMessage(m); }
  /** Cạnh dài của màn hình, điểm ảnh thật. 0: đang bị che, helper thôi gửi hình. */
  size(max: number) {
    this.asked = max;
    this.resize();
  }
  private resize() {
    const max = this.need || this.asked;
    if (max === this.max) return;
    this.max = max;
    this.exact();
    this.send({ t: "size", max });
    if (max && this.photo) void this.develop(this.photo);
  }
  /** Giữ nguyên hình đang thấy (đang vẽ lên ảnh); hình mới vẫn được báo nhận để máy không đứng lại. */
  hold(on: boolean) {
    this.still = on;
    if (on) return;
    if (this.photo) void this.develop(this.photo);
    else this.send({ t: "restart" });
  }
  /** Chờ một hình có cạnh dài ít nhất chừng này rồi giữ lại; quá giờ thì dùng hình đang có. */
  async sharp(max: number) {
    if (Math.max(this.canvas.width, this.canvas.height) < max - 2) {
      await new Promise<void>((ok) => {
        const end = () => {
          clearTimeout(timer);
          this.waits.delete(look);
          ok();
        };
        const look = (c: HTMLCanvasElement) => { if (Math.max(c.width, c.height) >= max - 2) end(); };
        const timer = setTimeout(end, 900);
        this.waits.add(look);
        this.need = max;
        this.resize();
      });
      this.hold(true);
      this.need = 0;
      this.resize();
    } else this.hold(true);
  }

  private hear(m: Uint8Array | FromSim) {
    if (m instanceof Uint8Array) return this.packet(m);
    if (m.t !== "mode") return this.on.other(m);
    this.fails = 0;
    this.on.mode(m.mode, m.why);
  }
  private packet(b: Uint8Array) {
    const head = frameHead(b);
    if (head.codec === "jpeg") {
      this.photo = { b, head };
      void this.develop(this.photo).finally(() => this.send({ t: "ack", seq: head.seq }));
      return;
    }
    this.photo = null;
    if (head.key) {
      const codec = codecOf(b);
      if (codec && (!this.dec || codec !== this.codec)) this.openDecoder(codec);
    }
    // Chưa có khung trọn vẹn nào: phần nối tiếp không giải được.
    if (!this.dec) return this.send({ t: "ack", seq: head.seq });
    this.heads.set(head.seq, head);
    this.dec.decode(new EncodedVideoChunk({ type: head.key ? "key" : "delta", timestamp: head.seq,
      data: b.subarray(HEAD) }));
  }
  private openDecoder(codec: string) {
    this.closeDecoder();
    this.codec = codec;
    const dec = new VideoDecoder({
      output: (f) => {
        const head = this.heads.get(f.timestamp);
        this.heads.delete(f.timestamp);
        if (head && dec === this.dec) {
          this.paint(f, head);
          this.send({ t: "ack", seq: head.seq });
        }
        f.close();
      },
      error: (e) => {
        if (dec !== this.dec) return;
        console.warn("[xcode] bộ giải nén dừng:", e.message);
        this.closeDecoder();
        this.send({ t: "restart" });
      },
    });
    dec.configure({ codec, optimizeForLatency: true });
    this.dec = dec;
  }
  private closeDecoder() {
    const d = this.dec;
    this.dec = null;
    this.heads.clear();
    if (d && d.state !== "closed") d.close();
  }

  /** Bộ nén chỉ nhận cỡ chẵn nên hình có thể hụt một điểm ảnh: hiện đúng cỡ thật, đừng kéo giãn cho khít. */
  exact() {
    const { width: w, height: h, style } = this.canvas;
    const same = Math.abs(h - this.max) <= 2;
    style.width = same ? `${w / devicePixelRatio}px` : "";
    style.height = same ? `${h / devicePixelRatio}px` : "";
  }
  private async develop(p: { b: Uint8Array; head: FrameHead }) {
    try {
      const i = await createImageBitmap(new Blob([p.b.slice(HEAD)], { type: "image/jpeg" }));
      if (this.photo === p) this.paint(i, p.head);
      i.close();
    } catch (e) {
      console.warn("[xcode] ảnh của máy hỏng:", e);
    }
  }
  private paint(src: CanvasImageSource, head: FrameHead) {
    if (!this.still) {
      // Đang thu nhỏ một ảnh chụp cỡ gốc: vẽ thẳng ra cỡ cần hiện, mịn hơn để trình duyệt tự co lúc ghép lớp.
      const k = this.max && head.codec === "jpeg" ? Math.min(1, this.max / Math.max(head.w, head.h)) : 1;
      const [w, h] = [Math.round(head.w * k), Math.round(head.h * k)];
      if (this.canvas.width !== w || this.canvas.height !== h) {
        [this.canvas.width, this.canvas.height] = [w, h];
        this.exact();
      }
      this.g.imageSmoothingQuality = "high";
      this.g.drawImage(src, 0, 0, w, h);
      const first = !this.has;
      this.has = true;
      this.on.frame(first);
      for (const f of [...this.waits]) f(this.canvas);
    }
  }
}
