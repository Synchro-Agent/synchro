"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nút đổi nơi chạy của một khung (Terminal: máy Mac hay đám mây; Trình duyệt: của Synchro hay Chrome của bạn). Nó đứng
// cùng hàng với dải thẻ, khung không phải mất riêng một hàng cho nó. Trạng thái vẫn ở chính khung.
import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/** Chỗ trống ở đầu khung bên phải cho nút của khung đang xem. */
export const LeadSlot = createContext<HTMLElement | null>(null);

export type WherePick<K extends string> = { k: K; text: string; full: string; icon: ReactNode; testid: string;
  off?: boolean };
export function Where<K extends string>({ label, at, items, show, onPick }: {
  label: string; at: K; items: WherePick<K>[]; show: boolean; onPick: (k: K) => void;
}) {
  const slot = useContext(LeadSlot);
  if (!slot || !show) return null;
  return createPortal(
    <div className="cs-where" role="radiogroup" aria-label={label}>
      {items.map((x) => (
        <button key={x.k} type="button" role="radio" aria-checked={at === x.k} data-testid={x.testid} title={x.full}
          aria-label={x.full} disabled={x.off} onClick={() => onPick(x.k)}>{x.icon}<span>{x.text}</span></button>
      ))}
    </div>, slot);
}
