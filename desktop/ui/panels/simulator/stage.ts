// Sân khấu của khung "Thiết bị": nền lụa, chiếc máy với màn hình sống, nút cứng bấm được, chấm chạm, vòng tiêu điểm và
// lời nói trên mặt kính khi chưa có hình. Chỉ lo vẽ và đặt chỗ; việc gì đang xảy ra do device.ts quyết định.
import type { Body, HardKey } from "../../../src/xcode/body";
import { type Frac, toSeen } from "../../../src/xcode/wire";
import { h, t } from "../../approval/local";
import {
  drawIsland, drawNotch, drawShell, type Fit, fit, isPad, keyRect, PLAIN, type Rect, shell, smooth,
} from "./phone";
import { silk } from "./silk";

const KEY_NAME: Record<string, string> = { action: "Nút tác vụ", "volume-up": "Tăng âm lượng",
  "volume-down": "Giảm âm lượng", power: "Nút nguồn", mute: "Nút im lặng", home: "Màn hình chính" };
// Mặt kính nhỏ hơn thế này thì chữ không nằm gọn: lời nói đứng riêng thay cho chiếc máy.
const FACE_MIN = { w: 196, h: 250 };
// Cú chạm của model chỉ dài vài chục mili giây: chấm ở lại lâu hơn cho mắt người kịp thấy.
const SEEN_MS = 520;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

export class Stage {
  readonly keys = h("textarea", { class: "dv-keys", autocomplete: "off", autocorrect: "off", autocapitalize: "off",
    spellcheck: "false", rows: "1" });
  readonly glass = h("div", { class: "dv-glass" });
  readonly pen = h("canvas", { class: "dv-pen", hidden: true });
  readonly el: HTMLElement;
  at: Fit;
  turn = 0;
  body: Body = PLAIN;
  /** Tấm nền; device.ts đặt nó sau cả phần nút bên dưới. */
  readonly back = h("canvas", { class: "dv-silk", "aria-hidden": "true" });
  private shade = h("div", { class: "dv-shade" });
  private phone = h("div", { class: "dv-phone" });
  private holder = h("div", { class: "dv-holder" });
  private face = h("div", { class: "dv-face" });
  private dots = h("div", { class: "dv-dots", "aria-hidden": "true" });
  private room = { w: 0, h: 0 };
  private angle = 0;
  private silkKey = "";
  private silkTimer = 0;
  private said = false;
  private tapped = 0;
  private lift = 0;
  private word = h("div", { class: "dv-word", hidden: true, "aria-live": "polite" });

  constructor(readonly canvas: HTMLCanvasElement, private onFit: () => void,
    private press: (k: HardKey, down: boolean) => void) {
    canvas.className = "dv-screen";
    canvas.setAttribute("role", "img");
    this.at = fit(PLAIN, 0, { w: 400, h: 600 });
    this.el = h("div", { class: "dv-stage" }, this.shade, this.phone, this.dots, this.pen, this.face,
      this.word, this.keys);
    this.build();
    new ResizeObserver(() => this.measure()).observe(this.el);
    addEventListener("resize", () => this.measure());
    new MutationObserver(() => this.paintSilk()).observe(document.documentElement,
      { attributes: true, attributeFilter: ["data-theme"] });
  }

  /** Đổi loại máy hay hướng cầm. */
  set(body: Body, turn: number) {
    const [other, turned] = [body !== this.body, turn !== this.turn];
    if (!other && !turned) return;
    const was = this.at.k;
    // Xoay theo đường ngắn: từ 270 về 0 là thêm 90 độ, không quay ngược cả vòng.
    const step = ((turn - this.turn + 540) % 360) - 180;
    this.angle += step;
    [this.body, this.turn] = [body, turn];
    if (other) this.build();
    this.place();
    if (!turned || other || calm.matches) return;
    const how = { duration: 420, easing: "cubic-bezier(.22,1,.36,1)" };
    this.phone.animate(this.spin(this.angle - step, step, was), { duration: how.duration, easing: "linear" });
    this.shade.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], how);
  }

  /** Các mốc của cú xoay: đang nghiêng thì chiếc máy chiếm chỗ rộng hơn, nên co lại vừa đủ để không bị cắt góc. */
  private spin(from: number, step: number, was: number): Keyframe[] {
    const s = shell(this.body);
    const { k } = this.at;
    return Array.from({ length: 25 }, (_, i) => {
      const e = 1 - (1 - i / 24) ** 4;
      const angle = from + step * e;
      const [c, n] = [Math.cos, Math.sin].map((f) => Math.abs(f((angle * Math.PI) / 180)));
      const most = Math.min(this.room.w / (s.w * c + s.h * n), this.room.h / (s.w * n + s.h * c));
      return { transform: `rotate(${angle}deg) scale(${Math.min(was + (k - was) * e, Math.max(most, 0)) / k})` };
    });
  }

  private build() {
    const b = this.body;
    const names = b.keys.map((k) => {
      const e = h("button", { class: `dv-key ${k.side}`, type: "button", title: t(KEY_NAME[k.id] ?? k.id),
        "aria-label": t(KEY_NAME[k.id] ?? k.id) }, h("i", {}));
      const down = (on: boolean) => {
        if (e.classList.contains("on") === on) return;
        e.classList.toggle("on", on);
        this.press(k, on);
      };
      e.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        e.setPointerCapture(ev.pointerId);
        down(true);
      });
      for (const n of ["pointerup", "pointercancel", "lostpointercapture"] as const)
        e.addEventListener(n, () => down(false));
      // Bấm bằng bàn phím: không có con trỏ nào nhấn xuống trước đó.
      e.addEventListener("click", (ev) => {
        if (ev.detail) return;
        down(true);
        setTimeout(() => down(false), 90);
      });
      return e;
    });
    const cut = drawNotch(b) ?? drawIsland(b);
    this.holder.replaceChildren(this.canvas, ...(cut ? [cut] : []));
    this.phone.replaceChildren(drawShell(b), ...names, this.holder, this.glass);
    this.phone.classList.toggle("pad", isPad(b));
  }
  private measure() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.room = { w: r.width, h: r.height };
    this.place();
    this.paintSilk();
  }
  private place() {
    if (!this.room.w) return;
    const b = this.body;
    const f = this.at = fit(b, this.turn, this.room, devicePixelRatio);
    const put = (e: HTMLElement | SVGElement, r: Rect) => Object.assign(e.style, { left: `${r.x}px`, top: `${r.y}px`,
      width: `${r.w}px`, height: `${r.h}px` });
    put(this.phone, f.box);
    this.phone.style.transform = `rotate(${this.angle}deg)`;
    this.phone.style.setProperty("--k", String(f.k));
    put(this.shade, f.seen);
    this.shade.style.borderRadius = `${Math.max(...b.outer) * f.k}px`;
    const inner = { x: 0, y: 0, w: b.w * f.k, h: b.h * f.k };
    put(this.holder, { ...inner, x: b.bezel.left * f.k, y: b.bezel.top * f.k });
    this.holder.style.clipPath = `path("${smooth(inner, b.corners.map((r) => r * f.k) as Body["corners"])}")`;
    // Viền trên và dưới dày (máy có nút tròn): chỉ màn hình nhận chạm. Viền mỏng thì cả viền, để vuốt từ mép vào.
    const more = Math.max(b.bezel.top, b.bezel.bottom) > 40 ? 0 : Math.min(...Object.values(b.bezel)) - 5;
    put(this.glass, { x: (b.bezel.left - more) * f.k, y: (b.bezel.top - more) * f.k, w: (b.w + more * 2) * f.k,
      h: (b.h + more * 2) * f.k });
    this.phone.querySelectorAll<HTMLElement>(".dv-key").forEach((e, i) => {
      const r = keyRect(b, b.keys[i]);
      put(e, { x: r.x * f.k, y: r.y * f.k, w: r.w * f.k, h: r.h * f.k });
    });
    const s = shell(b);
    const off = 5 / f.k;
    let ring = this.phone.querySelector<SVGElement>(".dv-ring");
    if (!ring) {
      ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      ring.setAttribute("class", "dv-ring");
      ring.append(document.createElementNS("http://www.w3.org/2000/svg", "path"));
      this.phone.append(ring);
    }
    ring.setAttribute("viewBox", `0 0 ${s.w} ${s.h}`);
    ring.firstElementChild!.setAttribute("d", smooth({ x: -off, y: -off, w: s.w + off * 2, h: s.h + off * 2 },
      b.outer.map((r) => r + off) as Body["outer"]));
    put(this.pen, f.screen);
    put(this.dots, f.screen);
    Object.assign(this.word.style, { left: `${f.screen.x + f.screen.w / 2}px`,
      top: `${f.screen.y + f.screen.h - 14}px`, maxWidth: `${Math.max(120, f.screen.w - 24)}px` });
    // Bảng chọn chữ của bộ gõ hiện cạnh ô nhập ẩn: để nó ở nửa dưới màn hình của máy.
    put(this.keys, { x: f.screen.x + f.screen.w / 2, y: f.screen.y + f.screen.h * 0.62, w: 1, h: 16 });
    const small = f.screen.w < FACE_MIN.w || f.screen.h < FACE_MIN.h;
    this.el.classList.toggle("bare", small && this.said);
    put(this.face, small ? { x: 0, y: 0, ...this.room } : f.screen);
    this.onFit();
  }

  /** Lời nói trên mặt kính; null khi màn hình đang có hình. over: phủ mờ lên hình cuối cùng. */
  say(kids: Node[] | null, over = false) {
    this.said = !!kids;
    this.face.hidden = !kids;
    this.face.replaceChildren(...(kids ?? []));
    this.el.classList.toggle("over", over);
    this.place();
  }
  /** Từ đang gõ dở, chưa vào máy. */
  draft(text: string) {
    this.word.hidden = !text;
    this.word.textContent = text;
  }
  /** Hiện hay giấu hình sống. */
  lit(on: boolean, shots: boolean) {
    this.el.classList.toggle("lit", on);
    this.el.classList.toggle("shots", shots);
  }
  /** Chấm dưới các ngón, tọa độ phần trăm trên màn hình đang thấy. */
  touch(ps: Frac[], kind: "me" | "ghost" | "model") {
    clearTimeout(this.lift);
    while (this.dots.childElementCount < ps.length) this.dots.append(h("i", {}));
    [...this.dots.children].forEach((e, i) => {
      const p = ps[i];
      e.className = p ? `on ${kind}` : "";
      if (p) Object.assign((e as HTMLElement).style, { left: `${p.x * 100}%`, top: `${p.y * 100}%` });
    });
  }
  model(phase: string, raw: number[]) {
    if (phase === "up") {
      clearTimeout(this.lift);
      this.lift = window.setTimeout(() => this.touch([], "model"), Math.max(80, this.tapped + SEEN_MS - Date.now()));
      return;
    }
    // Mỗi cú chạm là một chấm mới, để vòng loang chạy lại từ đầu kể cả khi chạm hai lần liền một chỗ.
    if (phase === "down") {
      this.tapped = Date.now();
      this.dots.replaceChildren();
    }
    const ps: Frac[] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) ps.push(toSeen({ x: raw[i], y: raw[i + 1] }, this.turn));
    this.touch(ps, "model");
  }

  private paintSilk() {
    clearTimeout(this.silkTimer);
    this.silkTimer = window.setTimeout(() => {
      const dark = document.documentElement.dataset.theme === "dark";
      // Kéo đổi cỡ khung: cả tấm giãn theo, chỉ vẽ lại khi lệch nhiều.
      const key = `${dark}${Math.round(this.room.w / 48)}x${Math.round(this.room.h / 48)}`;
      if (key === this.silkKey || !this.room.w) return;
      this.silkKey = key;
      const { clientWidth: w, clientHeight: hh } = this.back;
      void silk(this.back, w, hh, dark).then((ok) => this.back.classList.toggle("on", ok));
    }, 160);
  }
}
