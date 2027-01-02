// Mức quyền của phiên Levitate trên máy Mac này, đọc từ app (window.synchroDesktop.machine). Trang chỉ đọc, hạ xuống và
// xin cho thẻ hiện; bật Toàn quyền chỉ bằng nút trong cửa sổ của app. Trên web và app bản cũ: null.
"use client";
import { useEffect, useState } from "react";
import type { DeskMachine } from "../../shared/desktop/webapi";
import { desk, useDesk } from "./bridge";

export type { DeskMachine };
const warn = (what: string) => (e: unknown) => { console.warn(`[desk] ${what}:`, e); };

/** Mức quyền máy đang nói cho đoạn chat này; tự cập nhật khi người dùng đổi ở bất kỳ đâu. */
export function useMachine(chat: string | null): DeskMachine | null {
  const d = useDesk();
  const [s, setS] = useState<DeskMachine | null>(null);
  useEffect(() => {
    const m = d?.machine;
    if (!m) return;
    let live = true;
    const load = () => { m.state(chat).then((x) => { if (live) setS(x); }, warn("mức quyền")); };
    load();
    const off = m.onChange(load);
    return () => { live = false; off(); };
  }, [d, chat]);
  return s;
}

// Phiên mới chưa có mã mà người dùng đã chọn mức thấp hơn: máy chỉ nhớ được theo mã, nên giữ ở đây rồi báo máy ngay
// trước lượt đầu tiên của phiên đó.
let lowerNext = false;
const subs = new Set<() => void>();
export function setLowerNext(v: boolean): void {
  lowerNext = v;
  subs.forEach((f) => f());
}
export function useLowerNext(): boolean {
  const [v, setV] = useState(lowerNext);
  useEffect(() => {
    const f = () => setV(lowerNext);
    f();
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return v;
}
/** Gọi trước mỗi lượt. Không hạ được thì lỗi ném ra: chạy ở mức cao hơn mức người dùng đã chọn là sai. */
export async function settleLower(chat: string): Promise<void> {
  const m = desk()?.machine;
  if (!lowerNext || !m) return;
  await m.lower(chat);
  setLowerNext(false);
}
