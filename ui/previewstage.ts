// Khung chứa trang đang xem của các nơi chỉnh trực tiếp (khung Xem trước của Levitate, artifact). Trang chạy trong
// iframe sandbox không cùng nguồn gốc, nói chuyện với đây qua một cổng riêng mà mã của trang không cầm được. Nạp lại
// thì dựng khung mới phía sau rồi mới thay, giữ chỗ cuộn, trang slide và phần tử đang chọn, nên mắt không thấy nháy.
import { getLang } from "./i18n";
import { parseMsg, type FromPage } from "../shared/visualedit/protocol";

const SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";
type One = { el: HTMLIFrameElement; ch: string; port: MessagePort | null; live: boolean };
export type StageOn = {
  msg: (m: FromPage) => void;
  /** Trang đã dựng xong. rev: dấu của tệp mà trang được dựng từ đó; rỗng khi trang không có bộ chỉ phần tử.
   *  wide: nội dung rộng hơn khung thì là bề rộng của nó, không thì 0. */
  ready: (rev: string, wide: number) => void;
  slides?: (n: number, cur: number) => void;
  /** Tin khác của trang gửi qua cầu nối của artifact (gọi model, lưu dữ liệu). */
  other?: (d: Record<string, unknown>, w: Window, ch: string) => void;
};

export class Stage {
  private cur: One | null = null;
  private next: One | null = null;
  private at = { x: 0, y: 0 };
  private slide = 0;
  private wait = 0;
  private scheme = "";
  constructor(private box: HTMLElement, private on: StageOn, private title: string) {
    addEventListener("message", this.hear);
  }
  private hear = (ev: MessageEvent) => {
    const f = [this.next, this.cur].find((x) => x && ev.source === x.el.contentWindow);
    const d = ev.data as Record<string, unknown> | null;
    if (!f || !d || typeof d !== "object") return;
    if (d.sx === f.ch && d.t === "hi" && !f.port) {
      const c = new MessageChannel();
      f.port = c.port1;
      c.port1.onmessage = (e) => this.from(f, e.data);
      f.el.contentWindow!.postMessage({ sx: f.ch }, "*", [c.port2]);
    } else if (d.__synchro === f.ch && d.t === "ready" && f.el.src) {
      // Trình xem PDF và tệp Office (ui/officeview.ts) không tự gọi mạng: đưa nội dung tệp vào cho nó.
      const w = f.el.contentWindow!;
      fetch(f.el.src.split("?")[0]).then((r) => r.arrayBuffer())
        .then((buf) => w.postMessage({ __synchro: f.ch, t: "file", buf }, "*", [buf]),
          (e: unknown) => console.warn("[studio] đọc tệp", e));
    } else if (d.__synchro === f.ch && d.t === "slides" && f === this.cur) {
      this.slide = Number(d.cur) || 0;
      this.on.slides?.(Math.min(500, Number(d.n) || 0), this.slide);
    } else if (d.__synchro === f.ch) this.on.other?.(d, f.el.contentWindow!, f.ch);
  };
  private from(f: One, data: unknown) {
    const m = parseMsg(data);
    if (!m) return;
    if (m.t === "ready") { if (f === this.next) this.swap(m.rev, m.w > f.el.clientWidth + 1 ? m.w : 0); return; }
    // Khung đang chờ thay có thể đã báo lỗi của trang; mọi tin khác chỉ nhận từ khung đang hiện.
    if (f !== this.cur && m.t !== "err") return;
    if (m.t === "at") this.at = { x: m.x, y: m.y };
    this.on.msg(m);
  }
  /** Trang ở một địa chỉ, hay một trang dựng sẵn thành chữ (nhận mã kênh của khung). keep: vẫn là trang đó, giữ chỗ
   *  cuộn và trang slide. */
  open(page: string | ((ch: string) => string), keep: boolean) {
    this.drop(this.next);
    if (!keep) { this.at = { x: 0, y: 0 }; this.slide = 0; }
    const ch = crypto.randomUUID(), el = document.createElement("iframe");
    el.className = "pv-frame";
    el.title = this.title;
    el.setAttribute("sandbox", SANDBOX);
    el.dataset.wait = "";
    // Trang trong khung nhận prefers-color-scheme theo color-scheme của chính thẻ iframe.
    el.style.colorScheme = this.scheme;
    if (typeof page === "string") el.src = `${page}?sx=${ch}&l=${getLang()}`; else el.srcdoc = page(ch);
    const f: One = this.next = { el, ch, port: null, live: false };
    clearTimeout(this.wait);
    // Trang không có bộ chỉ phần tử (quá lớn, hay là thông báo lỗi) không báo gì: tải xong một lúc thì cứ hiện.
    el.addEventListener("load", () => { this.wait = window.setTimeout(() => { if (this.next === f) this.swap(""); },
      f.port ? 4000 : 700); });
    this.box.append(el);
  }
  private swap(rev: string, wide = 0) {
    const f = this.next;
    if (!f) return;
    clearTimeout(this.wait);
    this.next = null;
    const old = this.cur;
    this.cur = f;
    if (this.slide) this.send({ t: "slide", to: this.slide });
    if (this.at.x || this.at.y) this.send({ t: "scroll", ...this.at });
    this.on.ready(rev, wide);
    // Một nhịp vẽ để chỗ cuộn mới có hiệu lực trước khi lộ ra.
    requestAnimationFrame(() => requestAnimationFrame(() => { delete f.el.dataset.wait; this.drop(old); }));
  }
  private drop(f: One | null) {
    if (!f) return;
    f.port?.close();
    f.el.remove();
    if (f === this.next) this.next = null;
  }
  send(m: Record<string, unknown>) { this.cur?.port?.postMessage(m); }
  dark(on: boolean) {
    this.scheme = on ? "dark" : "light";
    for (const f of [this.cur, this.next]) if (f) f.el.style.colorScheme = this.scheme;
  }
  scrollTo(x: number, y: number) { this.at = { x, y }; this.send({ t: "scroll", x, y }); }
  destroy() {
    removeEventListener("message", this.hear);
    clearTimeout(this.wait);
    this.drop(this.next); this.drop(this.cur);
    this.cur = this.next = null;
  }
}
