// Ý định của con trỏ trong menu có menu con: đi chéo từ một dòng sang menu con của nó thì các dòng lướt qua không được
// đổi menu con. Chỉ nhìn hướng đi, nên đi thẳng dọc danh sách vẫn đổi ngay, không có độ trễ.
import { useEffect, useRef, type MouseEvent as Enter } from "react";

type Pt = { x: number; y: number; t: number };
/** Hướng đi tính từ chỗ con trỏ đứng cách đây chừng này, để một nấc lệch của tay không đổi kết quả. */
const TRAIL_MS = 90;
/** Con trỏ nghỉ trên một dòng chừng này thì dòng đó mới là ý người dùng. */
const REST_MS = 220;
/** Tay đi vòng cung: lúc đầu có thể hướng quá mép menu con chừng này mà vẫn là đang tới đó. */
const PAD = 40;

/** Đường thẳng từ a qua b có chạm cạnh gần của menu con không (menu con ở bên phải hay bên trái đều được). */
export function towards(a: Pt, b: Pt, box: { left: number; right: number; top: number; bottom: number }) {
  const edge = a.x <= box.left ? box.left : a.x >= box.right ? box.right : null;
  if (edge === null || (b.x - a.x) * (edge - a.x) <= 0) return false;
  const y = a.y + (b.y - a.y) * (edge - a.x) / (b.x - a.x);
  return y >= box.top - PAD && y <= box.bottom + PAD;
}

/** on: menu đang mở. box: menu con đang mở. Trả về hàm gọi khi con trỏ vào một dòng: act chạy ngay, hoặc chờ khi con
 *  trỏ đang hướng tới menu con. */
export function useMenuAim(on: boolean, box: () => Element | null | undefined) {
  const s = useRef<{ trail: Pt[]; held: null | { el: Element; act: () => void }; timer: number }>(
    { trail: [], held: null, timer: 0 });
  const find = useRef(box);
  useEffect(() => { find.current = box; });
  const aiming = () => {
    const { trail } = s.current, to = find.current()?.getBoundingClientRect(), now = trail.at(-1);
    if (!to || !now || trail.length < 2) return false;
    return towards(trail[0], now, to);
  };
  const note = (x: number, y: number, t: number) => {
    const { trail } = s.current, last = trail.at(-1);
    if (last?.x === x && last.y === y) {
      // Con trỏ đứng yên mà dòng dưới nó đổi: hướng đi cũ không còn nói gì.
      if (t - last.t > TRAIL_MS) s.current.trail = [last];
      return;
    }
    trail.push({ x, y, t });
    while (trail.length > 2 && trail[1].t <= t - TRAIL_MS) trail.shift();
  };
  const drop = () => { clearTimeout(s.current.timer); s.current.held = null; };
  // Con trỏ đã rời dòng đó (sang menu con, ra khe giữa hai khung) thì thôi.
  const settle = () => { const h = s.current.held; drop(); if (h?.el.matches(":hover")) h.act(); };
  const wait = () => { clearTimeout(s.current.timer); s.current.timer = window.setTimeout(settle, REST_MS); };
  useEffect(() => {
    if (!on) return;
    const m = s.current;
    const move = (e: PointerEvent) => {
      // Ngón tay và bút không lướt qua dòng nào: chạm là chọn.
      if (e.pointerType !== "mouse") return;
      note(e.clientX, e.clientY, e.timeStamp);
      if (!m.held) return;
      if (aiming()) wait(); else settle();
    };
    // Nghe ở cả trang: khe giữa hai khung không thuộc menu nhưng vẫn nằm trên đường đi.
    window.addEventListener("pointermove", move);
    return () => { window.removeEventListener("pointermove", move); drop(); m.trail = []; };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const enter = (e: Enter, act: () => void) => {
    const el = e.currentTarget;
    drop();
    // Trình duyệt báo "vào dòng" trước khi báo chỗ mới của con trỏ: rê nhanh thì cú này là tất cả những gì đã biết.
    note(e.clientX, e.clientY, e.timeStamp);
    if (!aiming()) { act(); return; }
    s.current.held = { el, act };
    wait();
  };
  return { enter, drop };
}
