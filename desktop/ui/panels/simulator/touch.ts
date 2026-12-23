// Tay của người dùng trên máy giả lập: chuột là một ngón, giữ Option là hai ngón đối xứng (thêm Shift: hai ngón đi song
// song), chụm trên bàn di là chụm thật, cuộn là vuốt, bàn phím gõ thẳng vào ô đang chọn trên máy. Mỗi điểm được gửi
// ngay lúc tay đang di, không gom lại.
import type { ToSim } from "../../../src/xcode/stream";
import { type Frac, toRaw } from "../../../src/xcode/wire";
import type { Rect } from "./phone";

export type TouchDeps = {
  /** Vùng nhận chạm: mặt kính, rộng hơn màn hình một chút để vuốt được từ mép vào. */
  glass: HTMLElement;
  /** Ô nhập ẩn nhận bàn phím và bộ gõ. */
  keys: HTMLTextAreaElement;
  /** Màn hình đang thấy, theo tọa độ cửa sổ, và cỡ theo điểm của máy. */
  screen(): { box: Rect; turn: number; w: number; h: number };
  /** Có đang nhận chạm không (đang vẽ lên ảnh, chưa có hình thì không). */
  live(): boolean;
  send(m: ToSim): void;
  /** Vẽ chấm dưới ngón; ghost: mới rê, chưa chạm. */
  dots(p: Frac[], ghost: boolean): void;
  /** Chữ bộ gõ đang soạn, chưa gửi. */
  draft(text: string): void;
};

// Mã HID của phím điều khiển. Chữ và dấu đi qua ô nhập để bộ gõ tiếng Việt và mọi bố cục bàn phím đều đúng.
const KEYS: Record<string, number> = { Enter: 0x28, Backspace: 0x2a, Tab: 0x2b, Delete: 0x4c, ArrowRight: 0x4f,
  ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52, Home: 0x4a, End: 0x4d, PageUp: 0x4b, PageDown: 0x4e };
const COMBO: Record<string, number> = { a: 0x04, c: 0x06, x: 0x1b, z: 0x1d };
const MODS: [keyof KeyboardEvent & string, number][] = [["ctrlKey", 0xe0], ["shiftKey", 0xe1], ["altKey", 0xe2],
  ["metaKey", 0xe3]];
const PINCH_REST = 140;

export function hands(d: TouchDeps) {
  const cut = (n: number) => Math.min(1, Math.max(0, n));
  /** Điểm trên màn hình đang thấy, 0…1. */
  const at = (e: MouseEvent): Frac => {
    const { x, y, w, h } = d.screen().box;
    return { x: cut((e.clientX - x) / w), y: cut((e.clientY - y) / h) };
  };
  const post = (phase: "down" | "move" | "up", ps: Frac[]) => {
    const { turn } = d.screen();
    d.send({ t: "touch", phase, p: ps.flatMap((p) => { const r = toRaw(p, turn); return [r.x, r.y]; }) });
  };

  // ---- Chuột
  let down: { id: number; from: Frac; twin: Frac | null; last: Frac[] } | null = null;
  const pair = (p: Frac, e: MouseEvent): Frac[] => {
    if (!down?.twin) return [p];
    const q = e.shiftKey ? { x: down.twin.x + p.x - down.from.x, y: down.twin.y + p.y - down.from.y }
      : { x: 1 - p.x, y: 1 - p.y };
    return [p, { x: cut(q.x), y: cut(q.y) }];
  };
  const lift = () => {
    if (!down) return;
    post("up", down.last);
    down = null;
    d.dots([], false);
  };
  d.glass.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !d.live()) return;
    // Giữ tiêu điểm ở ô nhập ẩn: chạm vào ô chữ trên máy là gõ được ngay.
    e.preventDefault();
    d.keys.focus({ preventScroll: true });
    pinchEnd();
    d.glass.setPointerCapture(e.pointerId);
    const p = at(e);
    const twin = e.altKey ? { x: 1 - p.x, y: 1 - p.y } : null;
    down = { id: e.pointerId, from: p, twin, last: twin ? [p, twin] : [p] };
    post("down", down.last);
    d.dots(down.last, false);
  });
  d.glass.addEventListener("pointermove", (e) => {
    if (!d.live()) return;
    const p = at(e);
    if (!down) return d.dots(e.altKey && !pinch ? [p, { x: 1 - p.x, y: 1 - p.y }] : [], true);
    if (e.pointerId !== down.id) return;
    const now = pair(p, e);
    if (now.every((q, i) => q.x === down!.last[i].x && q.y === down!.last[i].y)) return;
    down.last = now;
    post("move", now);
    d.dots(now, false);
  });
  for (const k of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    d.glass.addEventListener(k, (e) => { if (e.pointerId === down?.id) lift(); });
  d.glass.addEventListener("pointerleave", () => { if (!down && !pinch) d.dots([], true); });
  d.glass.addEventListener("contextmenu", (e) => e.preventDefault());

  // ---- Bàn di: cuộn và chụm
  let pinch: { mid: Frac; gap: number; timer: number } | null = null;
  const spread = (): Frac[] => {
    const { w } = d.screen();
    const x = pinch!.gap / w / 2;
    return [{ x: cut(pinch!.mid.x - x), y: pinch!.mid.y }, { x: cut(pinch!.mid.x + x), y: pinch!.mid.y }];
  };
  const pinchEnd = () => {
    if (!pinch) return;
    clearTimeout(pinch.timer);
    post("up", spread());
    pinch = null;
    d.dots([], false);
  };
  d.glass.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (!d.live() || down) return;
    const { box, turn, w } = d.screen();
    const unit = e.deltaMode === 1 ? 16 : 1;
    // Chụm hai ngón trên bàn di tới đây thành cuộn kèm Ctrl.
    if (e.ctrlKey) {
      const gap = Math.min(w * 0.42, 150);
      if (!pinch) {
        const p = at(e);
        pinch = { mid: { x: Math.min(0.72, Math.max(0.28, p.x)), y: p.y }, gap, timer: 0 };
        post("down", spread());
      }
      clearTimeout(pinch.timer);
      const next = pinch.gap * Math.exp(-e.deltaY * unit * 0.012);
      // Hai ngón đã sát nhau hay chạm mép: nhấc lên rồi đặt lại, để chụm tiếp được mãi.
      if (next < 24 || next > w * 0.94) {
        post("up", spread());
        pinch.gap = gap;
        post("down", spread());
      } else {
        pinch.gap = next;
        post("move", spread());
      }
      d.dots(spread(), false);
      pinch.timer = window.setTimeout(pinchEnd, PINCH_REST);
      return;
    }
    const [x, y] = [-e.deltaX * unit / box.w, -e.deltaY * unit / box.h];
    const [dx, dy] = turn === 90 ? [y, -x] : turn === 180 ? [-x, -y] : turn === 270 ? [-y, x] : [x, y];
    const p = toRaw(at(e), turn);
    d.send({ t: "scroll", at: [p.x, p.y], by: [Math.max(-1, Math.min(1, dx)), Math.max(-1, Math.min(1, dy))] });
  }, { passive: false });

  // ---- Bàn phím
  const held = new Map<string, number[]>();
  let composing = false;
  const flush = () => {
    const text = d.keys.value;
    d.keys.value = "";
    d.draft("");
    for (let i = 0; i < text.length; i += 4000) d.send({ t: "text", text: text.slice(i, i + 4000) });
  };
  const free = (code: string) => {
    for (const usage of (held.get(code) ?? []).reverse()) d.send({ t: "key", usage, down: false });
    held.delete(code);
  };
  d.keys.addEventListener("keydown", (e) => {
    // 229: phím này đang do bộ gõ giữ.
    if (e.isComposing || e.keyCode === 229 || !d.live()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      return d.keys.blur();
    }
    const usage = e.metaKey || e.ctrlKey ? KEYS[e.key] ?? (e.metaKey ? COMBO[e.key.toLowerCase()] : undefined)
      : KEYS[e.key];
    if (!usage) return;
    e.preventDefault();
    // Giữ phím: máy tự lặp lấy.
    if (e.repeat || held.has(e.code)) return;
    const all = [...MODS.filter(([k]) => e[k]).map(([, m]) => m), usage];
    held.set(e.code, all);
    for (const u of all) d.send({ t: "key", usage: u, down: true });
    // Đang giữ Command thì macOS không báo lúc nhả phím kia.
    if (e.metaKey) free(e.code);
  });
  d.keys.addEventListener("keyup", (e) => free(e.code));
  d.keys.addEventListener("compositionstart", () => { composing = true; });
  d.keys.addEventListener("compositionend", () => {
    composing = false;
    flush();
  });
  d.keys.addEventListener("input", () => {
    if (composing) d.draft(d.keys.value);
    else flush();
  });
  d.keys.addEventListener("blur", () => {
    for (const code of [...held.keys()]) free(code);
    if (d.keys.value) flush();
  });
  return { lift: () => { lift(); pinchEnd(); } };
}
