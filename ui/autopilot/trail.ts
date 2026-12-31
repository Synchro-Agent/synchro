"use client";
// Màn hẹp: khung đọc phủ lên danh sách như một trang riêng, nên nút Lùi của trình duyệt và thao tác vuốt lùi phải về
// thứ vừa xem trước đó rồi về danh sách, không rời Autopilot. Mỗi lần mở là một mục lịch sử cùng địa chỉ #v=autopilot;
// thứ đang mở nằm trong history.state nên tải lại trang hay quay về từ đoạn chat vẫn mở đúng nó.
// Màn rộng thì danh sách luôn ở cạnh, không thêm mục nào.
import { useEffect } from "react";
import { useEvent } from "../useevent";
import type { Sel } from "./types";

/** n: bao nhiêu mục tính từ danh sách, để nút "Quay lại" về thẳng danh sách trong một lần. */
type Step = { sel: NonNullable<Sel>; n: number };
const ours = () => typeof location !== "undefined" && location.hash.startsWith("#v=autopilot");
const here = () => (ours() ? (history.state as { au?: Step } | null)?.au : undefined);
export const trailSel = (): Sel => here()?.sel ?? null;

const same = (a: NonNullable<Sel>, b: NonNullable<Sel>) => a.k === b.k
  && ("id" in a ? a.id : "") === ("id" in b ? b.id : "");

/** narrow: khung đọc đang phủ lên danh sách khi mở. onMove: người dùng vừa Lùi hay Tới. */
export function useTrail(narrow: boolean, onMove: (s: Sel) => void) {
  const moved = useEvent(() => {
    // Địa chỉ khác (Cài đặt đè lên, trang khác): không phải chuyện của danh sách này.
    if (!ours()) return;
    const s = trailSel();
    if (s || narrow) onMove(s);
  });
  useEffect(() => {
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, [moved]);
  return {
    /** swap: thay thứ đang mở (vừa quyết xong, vừa tạo việc): Lùi không quay lại một mục đã xong. */
    opened: (sel: NonNullable<Sel>, swap = false) => {
      if (!ours()) return;
      const at = here(), stay = !!at && (swap || !narrow || same(at.sel, sel));
      if (!stay && !narrow) return;
      const au: Step = { sel, n: stay ? at.n : (at?.n ?? 0) + 1 };
      history[stay ? "replaceState" : "pushState"]({ ...history.state, au }, "", location.href);
    },
    closed: () => { const n = here()?.n; if (n) history.go(-n); },
  };
}
