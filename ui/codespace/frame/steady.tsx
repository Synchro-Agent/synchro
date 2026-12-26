"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Giữ chỗ đang đọc khi một phần của luồng gấp lại hay mở ra: đo ngay trước khi trang đổi, bù cuộn ngay sau đó, trong cùng
// một lần vẽ. Đang ở đáy thì vẫn ở đáy. Dùng class vì chỉ getSnapshotBeforeUpdate đo được đúng lúc ấy.
import { Component, type ReactNode, type RefObject, useEffect, useState } from "react";

const SPOTS = ".cs-user,.cs-worked,.cs-steps>*,.cs-md>div>*,.cs-md li,.cs-plan-i,.cs-fold,.cs-acts";
type Snap = { vp: HTMLElement; end: boolean; spots: [Element, number][] } | null;
export class Steady extends Component<{
  mark: string; box: RefObject<HTMLElement | null>; children: ReactNode;
}> {
  getSnapshotBeforeUpdate(prev: { mark: string }): Snap {
    if (prev.mark === this.props.mark) return null;
    const vp = this.props.box.current?.closest<HTMLElement>('[data-testid="autoscroll-viewport"]');
    if (!vp) return null;
    // Trình duyệt cũng tự neo chỗ cuộn: hai lần bù cộng lại thì chữ nhảy, nên tắt nó trong lần vẽ này.
    vp.style.overflowAnchor = "none";
    if (vp.scrollHeight - vp.scrollTop - vp.clientHeight < 80) return { vp, end: true, spots: [] };
    const top = vp.getBoundingClientRect().top, bottom = top + vp.clientHeight;
    const spots: [Element, number][] = [];
    for (const el of vp.querySelectorAll(SPOTS)) {
      const r = el.getBoundingClientRect();
      if (r.height && r.bottom > top + 1 && r.top < bottom) spots.push([el, r.top]);
      if (r.top >= bottom || spots.length > 60) break;
    }
    // Phần tử bắt đầu trong khung nhìn đứng trước phần tử bị mép trên cắt ngang.
    spots.sort((a, b) => Number(a[1] < top) - Number(b[1] < top));
    return { vp, end: false, spots };
  }
  componentDidUpdate(_p: unknown, _s: unknown, snap: Snap) {
    if (!snap) return;
    const { vp, end, spots } = snap;
    requestAnimationFrame(() => requestAnimationFrame(() => { vp.style.overflowAnchor = ""; }));
    if (end) { vp.scrollTop = vp.scrollHeight; return; }
    const hit = spots.find(([el]) => el.isConnected && el.getBoundingClientRect().height > 0);
    if (hit) vp.scrollTop += hit[0].getBoundingClientRect().top - hit[1];
  }
  render() { return this.props.children; }
}

/** Lượt vừa xong thì gấp, trừ khi người dùng đang bôi chọn chữ trong phần sắp gấp: đợi họ bỏ chọn. */
export function useFolded(done: boolean, box: RefObject<HTMLElement | null>): boolean {
  const [folded, setFolded] = useState(done);
  useEffect(() => {
    if (!done) { setFolded(false); return; }
    const held = () => {
      const g = getSelection();
      if (!g || g.isCollapsed || !g.rangeCount || !box.current) return false;
      const r = g.getRangeAt(0);
      return [...box.current.querySelectorAll("[data-cs-folds]")].some((e) => r.intersectsNode(e));
    };
    if (!held()) { setFolded(true); return; }
    const f = () => { if (!held()) { setFolded(true); document.removeEventListener("selectionchange", f); } };
    document.addEventListener("selectionchange", f);
    return () => document.removeEventListener("selectionchange", f);
  }, [done, box]);
  return folded;
}
