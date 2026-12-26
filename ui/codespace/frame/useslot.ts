"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung của app (terminal, tệp, thay đổi, Xcode…) nằm trong khung bên phải của trang: trang chỉ báo cho app một hình chữ
// nhật, app đặt khung thật của nó vào đó. Trang không đọc được gì trong khung ấy. Khung của app luôn nằm trên trang, nên
// menu, hộp thoại hay Prism Dock nào chạm vào chỗ đó thì khung tạm ẩn và trang hiện một nền trơn; thông báo ở đáy thì
// khung chỉ ngắn lại.
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { desk } from "../../desktop/bridge";
import type { PanelId } from "../../../shared/desktop/webapi";
import { FLOATING } from "../../clickaway";

type Box = { left: number; top: number; right: number; bottom: number };
const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const OVER = `[${FLOATING}],[role="dialog"],[role="menu"],.cs-veil,.agy-overlay,.gh-modal,.overlay`;
const DOCK = '[data-testid="ag-prism-dock-host"]';
/** Chỗ còn lại cho khung của app khi các lớp nổi của trang đang che: null là phải ẩn. Thông báo (note) chỉ cắt bớt phần
 *  đáy. */
export function freeBox(slot: Box, over: Box[], notes: Box[]): Box | null {
  if (over.some((b) => hits(slot, b))) return null;
  let bottom = slot.bottom;
  for (const n of notes) if (hits(slot, n)) bottom = Math.min(bottom, n.top - 8);
  return bottom - slot.top < 160 ? null : { ...slot, bottom };
}

// Chỗ đang giữ khung của app. Đổi thẻ là chỗ cũ rời đi và chỗ mới tới trong cùng một nhịp: chỗ cũ chỉ cất khung khi
// không ai nhận tiếp, nếu không màn hình nháy một nhịp trống.
let holder = 0;

/** Giữ khung panel của app đúng chỗ của ref. hold: đang kéo đổi bề rộng, tạm ẩn rồi đặt lại một lần khi thả. Trả về
 *  khung có đang hiện không. */
export function useSlot(ref: RefObject<HTMLElement | null>, panel: PanelId | null, hold: boolean): boolean {
  const [on, setOn] = useState(false);
  const last = useRef("");
  useLayoutEffect(() => {
    const api = desk()?.slot, el = ref.current;
    if (!api || !panel || !el || hold) return;
    const me = ++holder;
    let raf = 0, dead = false;
    const put = () => {
      raf = 0;
      if (dead) return;
      const r = el.getBoundingClientRect();
      const boxes = (q: string) => [...document.querySelectorAll(q)].map((x) => x.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.height > 0);
      const over = boxes(OVER);
      // Dock của Prism nằm trong shadow DOM: khi mở, vỏ của nó là khung nổi.
      const dock = document.querySelector(DOCK);
      if (dock?.getAttribute("data-dock-open") === "1" && dock.getAttribute("data-dock-layout") !== "pinned") {
        const d = dock.shadowRoot?.querySelector(".prism-dock") ?? dock.firstElementChild;
        over.push(d?.getBoundingClientRect() ?? new DOMRect(innerWidth - 420, 0, 420, innerHeight));
      }
      const f = freeBox({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }, over, boxes(".cs-toast"));
      const want = f && r.width ? { panel, x: Math.round(f.left), y: Math.round(f.top),
        width: Math.round(f.right - f.left), height: Math.round(f.bottom - f.top) } : null;
      const sig = JSON.stringify(want);
      if (sig === last.current) return;
      last.current = sig;
      setOn(!!want);
      api.set(want);
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(put); };
    // Bảng nổi mở ra có hiệu ứng: đo lại khi nó đã đứng yên.
    const settle = () => { ask(); setTimeout(ask, 260); };
    ask();
    const ro = new ResizeObserver(ask);
    ro.observe(el);
    const split = el.closest(".cs-cols");
    if (split) for (const x of [split, ...split.children]) ro.observe(x);
    // Menu và hộp thoại gắn thẳng vào body; Dock báo bằng cờ trên <html> (hostlayers.ts).
    const mo = new MutationObserver(settle);
    mo.observe(document.body, { childList: true });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-cs-dock-open", "data-fullscreen"] });
    addEventListener("resize", ask);
    return () => {
      dead = true;
      cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); removeEventListener("resize", ask);
      last.current = "";
      setOn(false);
      requestAnimationFrame(() => { if (holder === me) api.set(null); });
    };
  }, [ref, panel, hold]);
  return on;
}
