// Mục của Synchro Desktop trong menu + của ô soạn tin: Thêm tệp hoặc ảnh (hộp chọn gốc, ⌘U), Thêm thư mục (thành chip,
// cấp quyền cho đoạn chat), Chụp ảnh màn hình, Lệnh gạch chéo, và Plugin trên máy ▸ chỉ khi đã cài máy chủ MCP cục bộ
// (việc nâng cao, quản lý ở Connectors → Nâng cao). Chỉ dựng khi có window.synchroDesktop, nên tải chậm: trình duyệt
// thường không tải mã này.
"use client";
import * as I from "../icons";
import { tr } from "../i18n";
import { desk, pickedToFiles } from "./bridge";
import { addDeskFolder, pickDeskFiles } from "./plusitems";

type Say = (m: string) => void;

/** Chụp vùng màn hình bằng công cụ của macOS rồi đính kèm như ảnh tải lên. */
export async function deskCapture(attach: (f: File[]) => string | undefined, say: Say): Promise<void> {
  const d = desk();
  if (!d) return;
  try {
    const p = await d.capture();
    if (!p) return;
    const { files } = pickedToFiles([p]);
    if (files.length && !attach(files)) say("Đã đính kèm ảnh chụp màn hình");
  } catch (e) {
    console.warn("[desk] capture:", e);
    say("Không chụp được màn hình");
  }
}

export function DeskPlusItems(p: {
  chat: string;
  close: () => void;
  attach: (f: File[]) => string | undefined;
  say: Say;
  onSlash: () => void;
  plugins: boolean;
  /** Đã cài ít nhất một máy chủ MCP cục bộ hay tiện ích trên máy. */
  hasPlugins: boolean;
  onPlugins: () => void;
}) {
  return (
    <>
      <button className="menu-item" onClick={() => { p.close(); void pickDeskFiles(p.attach, p.say); }}>
        <I.Clip />{tr("Thêm tệp hoặc ảnh")}<span className="sc">⌘U</span>
      </button>
      <button className="menu-item" onClick={() => { p.close(); void addDeskFolder(p.chat, p.say); }}>
        <I.FolderPlus />{tr("Thêm thư mục")}
      </button>
      <button className="menu-item" onClick={() => { p.close(); void deskCapture(p.attach, p.say); }}>
        <I.Camera />{tr("Chụp ảnh màn hình")}
      </button>
      <button className="menu-item" onClick={() => { p.close(); p.onSlash(); }}>
        <I.Icon name="TextIn" />{tr("Lệnh gạch chéo")}<span className="sc">/</span>
      </button>
      {p.hasPlugins && (
        <button className={`menu-item${p.plugins ? " on" : ""}`} aria-haspopup="menu" aria-expanded={p.plugins}
          onClick={p.onPlugins}>
          <I.Plugins />{tr("Plugin trên máy")}<span className="sc"><I.ChevronR size={16} /></span>
        </button>
      )}
    </>
  );
}
