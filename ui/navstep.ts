"use client";
// Lùi / Tới của Synchro Desktop (ui/desktop/deskrow.tsx) đi theo lịch sử của trang. Màn có lịch sử riêng (Bộ não: lịch
// sử ghi chú) cho hai nút đó mượn lịch sử của mình khi đang mở: Lùi lùi trong màn trước, hết thì mới lùi trang. Nhờ vậy
// hàng trên cùng chỉ có một cặp mũi tên. Tệp nhỏ, không phụ thuộc gì, để màn nào cũng đăng ký được.
import { useSyncExternalStore } from "react";

export type NavStep = { canBack: boolean; canFwd: boolean; back(): void; fwd(): void };

let cur: NavStep | null = null;
const subs = new Set<() => void>();

export function setNavStep(n: NavStep | null): void {
  cur = n;
  for (const f of subs) f();
}

const sub = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

export function useNavStep(): NavStep | null {
  return useSyncExternalStore(sub, () => cur, () => null);
}
