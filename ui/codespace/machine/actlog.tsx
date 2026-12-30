"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nhật ký ngắn của dòng trạng thái: những việc agent vừa làm trên máy Mac (nhật ký của app) hay trong Chrome (máy chủ
// giữ).
import { useEffect, useState } from "react";
import { locale, tr, trc } from "../../i18n";
import { desk } from "../../desktop/bridge";
import type { ExtState } from "../../extlinks";
import { chromeWords } from "./words";

const STOPPED: Record<string, string> = {
  denied: "Bị từ chối", blocked: "Bị chặn", paused: "Đang tạm dừng", locked: "Máy đang khóa", timeout: "Hết giờ chờ",
};
export type LogRow = { at: number; text: string; bad?: boolean; note?: string };
const time = (at: number) => new Date(at).toLocaleTimeString(locale(),
  { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function LogRows({ rows, empty }: { rows: LogRow[] | null; empty: string }) {
  if (!rows) return <p className="cs-menu-note" role="status">{tr("Đang tải…")}</p>;
  if (!rows.length) return <p className="cs-menu-note">{empty}</p>;
  return (
    <ul className="cs-mlog">
      {rows.map((x, i) => (
        <li key={`${x.at}-${i}`} data-bad={x.bad || undefined}>
          <span className="cs-mlog-t" data-notr title={x.text}>{x.text}</span>
          {x.note && <span className="cs-mlog-n">{x.note}</span>}
          <time data-notr>{time(x.at)}</time></li>
      ))}
    </ul>
  );
}
/** Nhật ký hôm nay của app cho phiên này. */
export function MacLog({ chat }: { chat: string | null }) {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  useEffect(() => {
    let live = true;
    desk()?.activity().then((a) => {
      if (live) setRows(a.lines.filter((l) => l.chat === chat).sort((x, y) => y.ts - x.ts).slice(0, 40).map((l) => ({
        at: l.ts, text: l.summary || l.target || l.tool, bad: !l.ok,
        note: STOPPED[l.decision] ? trc(STOPPED[l.decision], "hoạt động") : l.ok ? undefined : tr("Lỗi"),
      })));
    }, (e: unknown) => { console.warn("[code-space] nhật ký máy:", e); if (live) setRows([]); });
    return () => { live = false; };
  }, [chat]);
  return <LogRows rows={rows} empty={tr("Chưa có hoạt động nào.")} />;
}
export const webRows = (st: ExtState): LogRow[] =>
  (st.log ?? []).map((x) => ({ at: x.at, text: chromeWords(x.kind, x.label) }));
