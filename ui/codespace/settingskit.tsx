"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
import { createContext, useContext, useRef, type ReactNode } from "react";
import * as I from "../icons";
import { usePref } from "../store";
import { fold } from "../listbox";
import { useRowStarts } from "./fit";

// Dòng cài đặt: nhóm có tiêu đề nhỏ trên một thẻ chia vạch, mỗi dòng chữ bên trái (tiêu đề + mô tả) và điều khiển
// bên phải, xuống dòng khi hẹp như dòng của settings-panel.js; dòng "stacked" luôn đặt điều khiển dưới chữ (dòng có
// thêm ô nhập). Nhóm gấp / mở được và cả hộp có ô tìm như trung tâm cài đặt của Prism: đang tìm thì mọi
// mục cùng hiện, chỉ còn dòng khớp, nhóm đang gấp cũng mở ra.
/** q: chữ đang tìm; tab, label: mục chứa thẻ. */
export const Finding = createContext({ q: "", tab: "", label: "" });
export function Card({ title, children }: { title: string; children: ReactNode }) {
  const { q, tab, label } = useContext(Finding);
  const [shut, setShut] = usePref<Record<string, boolean>>("codeSetFolds", {});
  const key = `${tab}/${title}`;
  const open = !!q || !shut[key];
  return (
    <section className="cs-setdlg-group" data-group={title}>
      <button type="button" className="cs-setdlg-group-t" aria-expanded={open} disabled={!!q}
        onClick={() => setShut({ ...shut, [key]: open })}>
        <span>{q ? `${label} · ${title}` : title}</span><I.Chevron size={14} /></button>
      {open && <div className="agy-card divide-y cs-setdlg-card">{children}</div>}
    </section>
  );
}
export function Line({ t, d, children, stacked }: {
  t: string; d?: ReactNode; children?: ReactNode; stacked?: boolean;
}) {
  const { q } = useContext(Finding);
  if (q && !fold(`${t} ${typeof d === "string" ? d : ""}`).includes(q)) return null;
  return (
    <div className="cs-setdlg-row" data-row={t} data-stacked={stacked ? "" : undefined}>
      <div className="cs-setdlg-row-t">
        <span data-k="t">{t}</span>
        {d && <span data-k="d">{d}</span>}
      </div>
      {children && <div className="cs-setdlg-ctl">{children}</div>}
    </div>
  );
}
export function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="cs-setdlg-switch"
    data-ui-kind="switch" data-switch-on={on ? "1" : "0"} onClick={() => set(!on)}>
    <span className="ag-cs-switch-thumb" aria-hidden /></button>;
}
export function Choice<K extends string>({ value, set, options, label }: {
  value: K; set: (k: K) => void; options: [K, string][]; label: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  useRowStarts(group);
  return (
    <div ref={group} className="cs-setdlg-seg" data-slot="toggle-group" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} data-value={k}
          data-pressed={value === k ? "" : undefined} onClick={() => value !== k && set(k)}>{l}</button>
      ))}
    </div>
  );
}
export const Badge = ({ ok, children }: { ok?: boolean; children: ReactNode }) => (
  <span className="cs-setdlg-badge" data-ok={ok ? "" : undefined}>{children}</span>
);
