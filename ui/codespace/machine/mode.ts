"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bốn mức quyền của một phiên và cách đổi giữa chúng. Trong Synchro Desktop, mức đang hiện là điều máy Mac nói, không
// phải điều trang nhớ: hạ thì làm ngay, lên Toàn quyền thì app hiện thẻ trong cửa sổ của nó và người dùng bấm ở đó.
import { useEffect, useRef } from "react";
import type { PermMode } from "../../../shared/types/code";
import { desk, useDesk } from "../../desktop/bridge";
import { setLowerNext, useLowerNext, useMachine } from "../../desktop/machine";
import { tr, trc } from "../../i18n";

export const PERMS: PermMode[] = ["ask", "edits", "auto", "full"];
export const permName = (m: PermMode): string => (m === "ask" ? tr("Hỏi trước") : m === "edits" ? tr("Tự sửa tệp")
  : m === "auto" ? tr("Tự động") : trc("Toàn quyền", "mức quyền"));
export const DOWNLOAD = "/download";

export type ModeUi = {
  /** Mức thật sự áp cho phiên này. */
  mode: PermMode;
  /** Trang chạy trong app có thẻ Toàn quyền: mức này do máy Mac giữ. */
  onMac: boolean;
  /** App bản cũ, chưa có thẻ Toàn quyền: máy chủ không nhận mức này từ nó, nên trang cũng không cho chọn. */
  old: boolean;
  pick: (m: PermMode) => void;
};

export function useMode({ sid, mode, setMode, say }: {
  sid: number | null; mode: PermMode; setMode: (m: PermMode) => void; say: (m: string) => void;
}): ModeUi {
  const chat = sid === null ? null : `code-${sid}`;
  const mac = useMachine(chat), low = useLowerNext(), app = useDesk();
  const old = !!app && !app.machine;
  const full = !!mac?.full && !(low && sid === null);
  const shown: PermMode = full ? "full" : mode === "full" && (mac || old) ? "auto" : mode;
  const said = (m: PermMode) => say(`${tr("Chế độ quyền")}: ${permName(m)}`);
  // Người dùng bỏ Toàn quyền ở chỗ khác (menu của app, cài đặt) khi lượt đang chạy: lượt này cũng phải siết lại ngay.
  const was = useRef({ chat, full });
  useEffect(() => {
    const w = was.current;
    was.current = { chat, full };
    if (chat && w.chat === chat && w.full && !full) setMode(shown);
  }, [chat, full]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (m: PermMode) => {
    const api = desk()?.machine;
    if (m === "full" && old) return;
    if (!mac || !api) { setMode(m); said(m); return; }
    if (m === "full") {
      if (full) return;
      if (sid === null && mac.full) { setLowerNext(false); said(m); return; }
      api.askFull(chat).then((ok) => { if (ok) { setLowerNext(false); said(m); } }, (e: unknown) => {
        console.warn("[code-space] xin Toàn quyền:", e);
        say(tr("Chưa đổi được, hãy thử lại"));
      });
      return;
    }
    if (!full) { setMode(m); said(m); return; }
    if (!chat) { setLowerNext(true); setMode(m); said(m); return; }
    api.lower(chat).then(() => { setMode(m); said(m); }, (e: unknown) => {
      console.warn("[code-space] hạ mức quyền:", e);
      say(tr("Chưa đổi được, hãy thử lại"));
    });
  };
  return { mode: shown, onMac: !!app?.machine, old, pick };
}
