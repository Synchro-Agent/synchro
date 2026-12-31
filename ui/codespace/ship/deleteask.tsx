"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hộp hỏi khi xóa phiên: nói rõ trang trên web và đường dẫn chia sẻ cũng đi theo, và cho giữ lại trang.
import { useEffect, useState } from "react";
import { tr, trs } from "../../i18n";
import { Dialog } from "../attach";
import { shipApi, useSite } from "./open";

export function DeleteAsk({ sid, title, say, onCancel, onOk }: {
  sid: number; title: string; say: (m: string) => void; onCancel: () => void; onOk: () => void;
}) {
  const site = useSite(sid);
  const [page, setPage] = useState(true);
  const [busy, setBusy] = useState(false);
  // Hỏi lại máy chủ mỗi lần mở: phiên có thể vừa đưa lên web từ máy khác. Chưa có câu trả lời thì chưa cho xóa.
  const [known, setKnown] = useState(false);
  useEffect(() => {
    shipApi.status(sid).catch((e: unknown) => console.warn("[ship] trạng thái trang", e)).finally(() => setKnown(true));
  }, [sid]);
  const ok = async () => {
    if (!site) return onOk();
    setBusy(true);
    try {
      await (page ? shipApi.down(sid) : shipApi.detach(sid));
      onOk();
    } catch (e) {
      // Trang còn mở mà phiên đã mất thì người dùng không còn chỗ để gỡ: dừng lại và nói ra.
      say(tr((e as Error).message));
      setBusy(false);
    }
  };
  return (
    <Dialog label={tr("Xóa phiên này?")} onClose={onCancel}>
      <div className="cs-ship">
        <p className="cs-muted" data-notr>{title}</p>
        <p className="cs-muted">{trs(
          "Phiên và toàn bộ hội thoại của nó bị xóa, cả ở các thiết bị đang đồng bộ.",
          "Không hoàn tác được.")}</p>
        {site && !site.blocked && (
          <label className="cs-ship-tick" data-testid="cs-row-delete-page"><input type="checkbox" checked={page}
            onChange={() => setPage(!page)} /><span>{tr("Gỡ luôn trang đã đưa lên web")}
              <span className="cs-muted" data-notr>{site.title}</span></span></label>
        )}
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" onClick={onCancel}>{tr("Hủy")}</button>
          <button type="button" className="cs-chip" data-primary data-danger data-testid="cs-row-delete-ok"
            disabled={busy || !known} onClick={() => void ok()}>{tr("Xóa")}</button>
        </div>
      </div>
    </Dialog>
  );
}
