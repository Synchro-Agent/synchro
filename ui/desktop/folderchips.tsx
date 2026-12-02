// Chip thư mục trong ô soạn tin (chỉ trong Synchro Desktop): tên thư mục, rê chuột thấy đường dẫn đầy đủ, nút × để gỡ
// quyền.
"use client";
import "../styles/desktop-compose.css";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { desk, type FolderChip } from "./bridge";

export function FolderChips({ chat, list, say }: { chat: string; list: FolderChip[]; say: (m: string) => void }) {
  if (!list.length) return null;
  const remove = (f: FolderChip) => {
    desk()?.removeFolder(chat, f.id)
      .then(() => say(tf("Synchro không còn dùng thư mục {name}", { name: f.name })))
      .catch((e: unknown) => {
        console.warn("[desk] removeFolder:", e);
        say("Chưa gỡ được thư mục, hãy thử lại");
      });
  };
  return (
    <div className="desk-folders">
      {list.map((f) => (
        <span key={f.id} className="pick-chip desk-folder" title={f.path}>
          <I.Icon name="FolderOpen" size={14} />
          <span className="cv-ell" data-notr>{f.name}</span>
          {f.mode === "ro" && <span className="desk-ro">{trc("chỉ đọc", "thư mục")}</span>}
          <button className="icon-btn" aria-label={tf("Gỡ thư mục {name}",
            { name: f.name })} onClick={() => remove(f)}><I.X size={12} /></button>
        </span>
      ))}
    </div>
  );
}
