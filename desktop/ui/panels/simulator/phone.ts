// Thân máy của khung "Thiết bị": Synchro tự vẽ bằng SVG từ số đo của loại máy (src/xcode/body.ts), không dùng ảnh nào.
// Mọi số ở đây tính theo điểm của máy, khi cầm dọc; khung nhân với một tỉ lệ duy nhất nên máy không bao giờ bị méo.
import type { Body, Corners, HardKey } from "../../../src/xcode/body";

/** Khi chưa biết loại máy (chưa có Xcode, đang đọc hồ sơ máy): dáng một chiếc iPhone thường gặp. */
export const PLAIN: Body = { w: 402, h: 874, scale: 3, corners: [62, 62, 62, 62], outer: [80, 80, 80, 80],
  bezel: { left: 18, right: 18, top: 18, bottom: 18 }, sensor: { kind: "island", w: 0, h: 0 }, home: false, keys: [
    { id: "action", page: 11, usage: 45, side: "left", along: 160, length: 34 },
    { id: "volume-up", page: 12, usage: 233, side: "left", along: 221, length: 64 },
    { id: "volume-down", page: 12, usage: 234, side: "left", along: 300, length: 64 },
    { id: "power", page: 12, usage: 48, side: "right", along: 262, length: 101 }] };

// Nút cứng nhô khỏi thân chừng này.
export const KEY_OUT = 3.4;
const SVG = "http://www.w3.org/2000/svg";
export type Rect = { x: number; y: number; w: number; h: number };
export const shell = (b: Body) => ({ w: b.w + b.bezel.left + b.bezel.right, h: b.h + b.bezel.top + b.bezel.bottom });
export const isPad = (b: Body) => Math.min(b.w, b.h) > 600;
const hasHome = (b: Body) => b.home || b.keys.some((k) => k.side === "bottom");

/** Chỗ của máy trong ô trống room (điểm ảnh CSS). k: một điểm của máy là mấy điểm ảnh CSS, tròn theo điểm ảnh thật. */
export type Fit = {
  k: number;
  /** Thân máy khi cầm dọc, đặt sao cho xoay quanh tâm thì vừa đúng chỗ. */
  box: Rect;
  /** Phần thân máy và phần màn hình như đang thấy (đã xoay). */
  seen: Rect;
  screen: Rect;
};
export function fit(b: Body, turn: number, room: { w: number; h: number }, dpr = 1): Fit {
  const s = shell(b);
  const side = turn % 180 !== 0;
  const [w, h] = side ? [s.h, s.w] : [s.w, s.h];
  // Hẹp thì bớt lề để máy to thêm; phía dưới chừa cho bóng đổ.
  const pad = Math.min(28, Math.max(10, Math.min(room.w, room.h) * 0.045));
  const grow = isPad(b) ? 0.9 : 1.15;
  let k = Math.min(grow, (room.w - pad * 2) / (w + KEY_OUT * 2), (room.h - pad * 2 - 6) / (h + KEY_OUT * 2));
  k = Math.max(0.05, Math.round(b.h * k * dpr) / dpr / b.h);
  const [cx, cy] = [room.w / 2, (room.h - 6) / 2];
  // Tâm màn hình lệch tâm thân máy khi viền hai bên không bằng nhau (máy gập); độ lệch xoay theo máy.
  const [ox, oy] = [(b.bezel.left - b.bezel.right) / 2 * k, (b.bezel.top - b.bezel.bottom) / 2 * k];
  const [dx, dy] = ({ 0: [ox, oy], 90: [-oy, ox], 180: [-ox, -oy], 270: [oy, -ox] } as Record<number, number[]>)[turn]
    ?? [ox, oy];
  // Góc màn hình nằm đúng trên một điểm ảnh thật: hình không bị nội suy, chữ trên máy sắc nét.
  const [sw, sh] = [(side ? b.h : b.w) * k, (side ? b.w : b.h) * k];
  const snap = (v: number) => Math.round(v * dpr) / dpr - v;
  const [mx, my] = [cx + snap(cx + dx - sw / 2), cy + snap(cy + dy - sh / 2)];
  const at = (cw: number, ch: number, x = mx, y = my): Rect => ({ x: x - cw / 2, y: y - ch / 2, w: cw, h: ch });
  return { k, box: at(s.w * k, s.h * k), seen: at(w * k, h * k),
    screen: at(sw, sh, mx + dx, my + dy) };
}

// Góc của máy cong dần vào chứ không phải một phần tư đường tròn. EASE: phần cong dần thêm vào mỗi đầu.
const EASE = 0.53;
/** Đường viền chữ nhật góc cong dần, r theo thứ tự trên trái, trên phải, dưới phải, dưới trái. */
export function smooth({ x, y, w, h }: Rect, r: Corners): string {
  const rad = Math.PI / 180;
  const n = (v: number) => v.toFixed(3);
  // Bốn góc đi theo chiều kim đồng hồ; (ux, uy) là hướng đang đi tới, (vx, vy) là hướng sau khi rẽ.
  const turns = [[x + w, y, 1, 0, 0, 1, r[1]], [x + w, y + h, 0, 1, -1, 0, r[2]], [x, y + h, -1, 0, 0, -1, r[3]],
    [x, y, 0, -1, 1, 0, r[0]]];
  const out: string[] = [];
  for (const [cx, cy, ux, uy, vx, vy, q] of turns) {
    const s = Math.max(0, Math.min(q, w / 2, h / 2));
    const e = s ? Math.min(EASE, Math.min(w, h) / 2 / s - 1) : 0;
    const p = (1 + e) * s;
    const arc = 90 * (1 - e) * rad;
    const len = Math.sin(arc / 2) * s * Math.SQRT2;
    const mid = s * Math.tan((90 * rad - arc) / 4);
    const c = mid * Math.cos(45 * e * rad);
    const d = c * Math.tan(45 * e * rad);
    const b = (p - len - c - d) / 3;
    const a = 2 * b;
    // Điểm cách góc f theo hướng đang đi và lệch g theo hướng sau.
    const pt = (f: number, g: number) => `${n(cx - ux * f + vx * g)} ${n(cy - uy * f + vy * g)}`;
    out.push(`${out.length ? "L" : "M"}${pt(p, 0)}`, `C${pt(p - a, 0)} ${pt(p - a - b, 0)} ${pt(p - a - b - c, d)}`,
      `A${n(s)} ${n(s)} 0 0 1 ${pt(d, p - a - b - c)}`,
      `C${pt(0, p - a - b)} ${pt(0, p - a)} ${pt(0, p)}`);
  }
  return `${out.join("")}Z`;
}
const less = (r: Corners, by: number) => r.map((v) => Math.max(0, v - by)) as Corners;

function el(tag: string, attrs: Record<string, string | number>, ...kids: Element[]) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}
/** Vành kim loại, kính đen và nút tròn. Hình đứng yên nên trình duyệt chỉ vẽ một lần cho mỗi loại máy. */
export function drawShell(b: Body): SVGElement {
  const { w, h } = shell(b);
  const old = hasHome(b);
  const rim = old || isPad(b) ? 4.6 : 5.6;
  const ring = (inset: number) => smooth({ x: inset, y: inset, w: w - inset * 2, h: h - inset * 2 },
    less(b.outer, inset));
  const line = (inset: number, width: number, stroke: string) =>
    el("path", { d: ring(inset), fill: "none", stroke, "stroke-width": width });
  const stop = (offset: number, color: string) => el("stop", { offset, "stop-color": color });
  const svg = el("svg", { class: "dv-body", viewBox: `0 0 ${w} ${h}`, "aria-hidden": "true" },
    el("defs", {}, el("linearGradient", { id: "dv-metal", x1: 0, y1: 0, x2: 1, y2: 1 },
      stop(0, "#c9cbd0"), stop(0.28, "#aeb1b7"), stop(0.55, "#8f9299"), stop(0.8, "#a6a9af"), stop(1, "#7f8289"))),
    el("path", { d: ring(0), fill: "url(#dv-metal)" }),
    line(0.45, 0.9, "rgba(40,42,48,.42)"), line(1.7, 1.1, "rgba(255,255,255,.46)"),
    line(rim - 0.9, 1.2, "rgba(20,21,24,.34)"),
    el("path", { d: ring(rim), fill: "#070708" }), line(rim + 0.5, 1, "rgba(255,255,255,.09)"));
  // Vạch ăng-ten trên vành.
  if (!old && !isPad(b)) {
    const y = b.outer[0] + 12;
    for (const [x, at] of [[0, y], [w - rim, y], [0, h - y], [w - rim, h - y]])
      svg.append(el("rect", { x, y: at, width: rim - 0.8, height: 2.2, fill: "rgba(35,37,42,.3)" }));
  }
  if (old) {
    const mid = h - b.bezel.bottom / 2;
    const r = isPad(b) ? 22 : 33.5;
    svg.append(el("circle", { cx: w / 2, cy: mid, r, fill: "#0c0c0e", stroke: "rgba(255,255,255,.2)",
      "stroke-width": 1.4 }));
    if (!isPad(b)) {
      svg.append(el("rect", { x: w / 2 - 30, y: b.bezel.top / 2 + 2, width: 60, height: 5.5, rx: 2.75,
        fill: "#1d1d20" }), el("circle", { cx: w / 2 - 50, cy: b.bezel.top / 2 + 4.8, r: 4.6, fill: "#15161c" }));
    }
  }
  return svg as SVGElement;
}
/** Tai thỏ: máy không vẽ nó vào hình nên khung vẽ đè lên mép trên của màn hình. */
export function drawNotch(b: Body): SVGElement | null {
  if (b.sensor.kind !== "notch") return null;
  // Vài loại máy không ghi cỡ tai thỏ: lấy cỡ thường gặp.
  const w = b.sensor.w || 210;
  const h = b.sensor.h || 32;
  const x = (b.w - w) / 2;
  const [a, r] = [6, Math.min(20, h * 0.62)];
  const d = `M${x - a} 0Q${x} 0 ${x} ${a}V${h - r}Q${x} ${h} ${x + r} ${h}H${x + w - r}Q${x + w} ${h} ${x + w} ${h - r}`
    + `V${a}Q${x + w} 0 ${x + w + a} 0V-2H${x - a}Z`;
  return el("svg", { class: "dv-notch", viewBox: `0 0 ${b.w} ${h}`, "aria-hidden": "true" },
    el("path", { d, fill: "#070708" }), el("rect", { x: b.w / 2 - 24, y: 6, width: 48, height: 4.6, rx: 2.3,
      fill: "#1b1b1e" }), el("circle", { cx: b.w / 2 + 46, cy: h * 0.42, r: 4.4, fill: "#14151c" })) as SVGElement;
}

/** Đảo động: hình sống đã có sẵn, ảnh chụp của Xcode thì không, nên khung vẽ thêm khi đang xem bằng ảnh chụp. */
export function drawIsland(b: Body): SVGElement | null {
  if (b.sensor.kind !== "island") return null;
  return el("svg", { class: "dv-island", viewBox: `0 0 ${b.w} 60`, "aria-hidden": "true" },
    el("rect", { x: b.w / 2 - 47.5, y: 13.5, width: 95, height: 36.5, rx: 18.25, fill: "#000" })) as SVGElement;
}

/** Chỗ của một nút cứng trên thân máy (điểm, cầm dọc). Nút tròn trả hình vuông bao quanh nó. */
export function keyRect(b: Body, q: HardKey): Rect {
  const { w, h } = shell(b);
  if (q.side === "bottom") {
    const r = isPad(b) ? 22 : 33.5;
    return { x: w / 2 - r, y: h - b.bezel.bottom / 2 - r, w: r * 2, h: r * 2 };
  }
  const all = q.side === "top" ? w : h;
  const from = q.along >= 0 ? q.along : all + q.along - q.length;
  if (q.side === "top") return { x: from, y: -KEY_OUT, w: q.length, h: KEY_OUT + 1 };
  return { x: q.side === "left" ? -KEY_OUT : w - 1, y: from, w: KEY_OUT + 1, h: q.length };
}
