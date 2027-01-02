"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Mảnh dùng chung của hộp thoại Đưa lên web và Chia sẻ phiên: chờ, lời nhắc, dòng địa chỉ, nhóm lựa chọn một trong
// nhiều.
import type { ReactNode } from "react";
import * as I from "../../icons";
import { locale, tr, trc } from "../../i18n";

export const Wait = ({ children }: { children: ReactNode }) => (
  <div className="cs-ship-wait" role="status"><span className="cs-spin" aria-hidden />{children}</div>
);
export const Note = ({ bad, children }: { bad?: boolean; children: ReactNode }) => (
  <div className="cs-ship-note" data-bad={bad || undefined} role={bad ? "alert" : undefined}>
    {bad ? <I.Alert size={15} /> : <I.InfoCircle size={15} />}<div>{children}</div></div>
);
export const when = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" });

/** Địa chỉ đã có: ô để bôi đen, nút chép, nút mở. */
/** quiet: hộp thoại đang có một việc chính khác, nút Mở đứng lùi lại. */
export function LinkRow({ url, say, testid, quiet }: {
  url: string; say: (m: string) => void; testid: string; quiet?: boolean;
}) {
  return (
    <div className="cs-ship-url"><input readOnly value={url} data-testid={`${testid}-url`}
      aria-label={trc("Đường dẫn", "đưa lên web")} onFocus={(e) => e.target.select()} />
      <button type="button" className="cs-chip" data-testid={`${testid}-copy`} onClick={() => {
        navigator.clipboard.writeText(url).then(() => say(tr("Đã chép đường dẫn")),
          () => say(tr("Không chép được, hãy bôi đen đường dẫn rồi chép.")));
      }}><I.Copy size={14} />{trc("Chép", "đưa lên web")}</button>
      <a className="cs-chip" data-primary={quiet ? undefined : ""} href={url} target="_blank" rel="noreferrer">
        <I.External size={14} />{tr("Mở")}</a></div>
  );
}
export function Choice<T extends string | number>({ legend, name, value, items, onChange, busy, row }: {
  legend: string; name: string; value: T; items: { k: T; t: string; d?: string }[]; onChange: (v: T) => void;
  busy?: boolean;
  /** Vài lựa chọn ngắn: xếp ngang. */
  row?: boolean;
}) {
  return (
    <fieldset className="cs-ship-aud" disabled={busy} data-row={row || undefined}><legend>{legend}</legend>
      {items.map((a) => (
        <label key={a.k} data-on={value === a.k || undefined}><input type="radio" name={name}
          checked={value === a.k} onChange={() => onChange(a.k)} data-testid={`${name}-${a.k}`} />
          <span>{tr(a.t)}{a.d && <span className="cs-muted">{tr(a.d)}</span>}</span></label>
      ))}
    </fieldset>
  );
}
