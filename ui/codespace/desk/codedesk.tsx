"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần của Levitate chỉ có trong Synchro Desktop: hàng trên cùng của cửa sổ và thanh thư mục của phiên. Phiên mở một
// thư mục trên máy thì mọi lượt chạy trong thư mục đó, bằng shell của người dùng; không mở thì chạy trên đám mây như
// trên web. Từ thanh này: đổi thư mục, tách bản làm việc riêng, mở khung Thay đổi / Terminal / Tệp của app. Nội dung
// tệp không đi qua trang.
import "./codedesk.css";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import * as I from "../../icons";
import { getLang, tf, tr, trc, useLangVer } from "../../i18n";
import { useClickAway } from "../../clickaway";
import { desk, useDeskFolders, useDeskStatus } from "../../desktop/bridge";
import { useDeskCompose } from "../../desktop/compose";
import { DeskRow } from "../../desktop/deskrow";
import {
  disconnectFolder, folderState, onFolderState, syncFolders, undrop, type FolderRow, type FolderState,
} from "../../desktop/folderlive";
import type { DeskCode, FolderChip, PanelId } from "../../../shared/desktop/webapi";
import { hostTheme, useHostTheme } from "../hosttheme";
import { MacMenu } from "./macmenu";
import { DeskMenu } from "./menu";

type Props = {
  sid: number | null;
  /** Phiên đã có hội thoại: mở thư mục thì mở phiên mới, không đổi chỗ làm việc của phiên đang dở. */
  used: boolean;
  busy: boolean;
  create: (id: number, title: string) => void;
  say: (m: string) => void;
  /** Gửi một tin vào phiên (đang chạy thì xếp hàng): nút "Sửa lỗi này" ở khung Xcode của app. */
  ask: (text: string) => void;
};
// Lỗi từ app đi qua Electron có thêm một câu tiếng Anh ở đầu: chỉ giữ phần của Synchro.
const why = (e: unknown) =>
  tr(((e as Error)?.message ?? "").replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ""));

function useCode(chat: string | null, folders: FolderChip[]): DeskCode | null {
  const [s, setS] = useState<{ chat: string; code: DeskCode } | null>(null);
  const sig = folders.map((f) => f.id + f.path).join();
  useEffect(() => {
    const api = desk()?.code;
    if (!api || !chat || !sig) return;
    let live = true;
    api.status(chat).then((code) => { if (live) setS({ chat, code }); },
      (e: unknown) => console.warn("[code-space] trạng thái thư mục:", e));
    const off = api.onChange((c, code) => { if (c === chat) setS({ chat, code }); });
    return () => { live = false; off(); };
  }, [chat, sig]);
  return s && s.chat === chat && sig ? s.code : null;
}
/** Thư mục máy chủ nhớ cho phiên mà máy này chưa dùng được (mất quyền, hay ở máy Mac khác). */
function useAway(chat: string | null, sig: string): FolderRow | null {
  const [st, setSt] = useState<FolderState | null>(null);
  useEffect(() => {
    setSt(chat ? folderState(chat) : null);
    if (!chat) return;
    const off = onFolderState(chat, setSt);
    syncFolders(chat).catch((e: unknown) => console.warn("[code-space] đồng bộ thư mục:", e));
    return off;
  }, [chat, sig]);
  return st?.rows.find((r) => r.kind === "stale" || r.kind === "other") ?? null;
}

export function CodeDesk({ sid, used, busy, create, say, ask }: Props) {
  const langVer = useLangVer();
  const chat = sid === null ? null : `code-${sid}`;
  const folders = useDeskFolders(chat);
  const code = useCode(chat, folders);
  const away = useAway(chat, folders.map((f) => f.id).join());
  const shell = useDeskStatus();
  const [open, setOpen] = useState<"" | "folder" | "branch" | "more">("");
  const [doing, setDoing] = useState(false);
  const ref = useClickAway(() => setOpen(""));
  // Đổi sáng tối ở Cài đặt thì các khung của app (Thay đổi, Tệp, Xcode…) đổi theo ngay, không chờ sang phiên khác.
  const theme = useHostTheme();
  useEffect(() => {
    const t = hostTheme();
    desk()?.setView({ chat, lang: getLang() === "en" ? "en" : "vi", theme: t === "auto" ? "system" : t });
  }, [chat, langVer, theme]);
  useEffect(() => { setOpen(""); }, [chat]);
  // Chỉ nhận tin dành cho đúng phiên đang mở: người dùng có thể đã sang phiên khác ngay sau khi bấm ở khung.
  useDeskCompose((c) => { if (c.send && chat && c.chat === chat && c.text) ask(c.text); });

  const act = useCallback(async (f: () => Promise<void>, fail: string) => {
    setOpen("");
    setDoing(true);
    try {
      await f();
    } catch (e) {
      console.warn("[code-space] việc trên máy:", e);
      say(why(e) || tr(fail));
    }
    setDoing(false);
  }, [say]);
  const folder = folders[0] ?? null;
  const lock = doing || busy;

  const pick = () => act(async () => {
    const d = desk();
    if (!d) return;
    const id = sid === null || (used && !away) ? Date.now() : sid;
    const c = await d.addFolder(`code-${id}`);
    if (!c) return;
    undrop(c.id);
    if (away && id === sid && away.id !== c.id) await disconnectFolder(`code-${id}`, away);
    if (id !== sid) create(id, c.name);
    say(tf("Phiên làm việc trong thư mục {name}", { name: c.name }));
  }, "Chưa mở được thư mục, hãy thử lại");
  const cut = () => act(async () => {
    if (!chat || !folder) return;
    await disconnectFolder(chat, { kind: "here", id: folder.id, name: folder.name, path: folder.path,
      mode: folder.mode, secrets: !!folder.secrets, device: "", deviceName: "", files: null, truncated: false,
      at: null, fresh: { added: 0, changed: 0, removed: 0 } });
    say(tr("Đã ngắt thư mục. Lượt sau của phiên chạy trên đám mây"));
  }, "Chưa ngắt kết nối được, hãy thử lại");
  const tree = (op: "on" | "merge" | "drop") => act(async () => {
    const r = chat ? await desk()?.code?.tree(chat, op) : null;
    if (!r) return;
    if (r.clash?.length) {
      say(tf("Chưa nhập về được: {list} đã đổi khác ở thư mục gốc", { list: r.clash.slice(0, 3).join(", ") }));
    } else if (r.done && op === "on") {
      say(r.left ? tf("Đã tách bản riêng. {n} tệp chưa commit ở lại thư mục gốc", { n: r.left })
        : tr("Đã tách bản làm việc riêng"));
    } else if (r.done && op === "merge") {
      say(r.kept ? tf("Đã nhập {n} tệp về. Các commit còn ở nhánh {b}", { n: r.files ?? 0, b: r.kept })
        : tf("Đã nhập {n} tệp về, chưa commit", { n: r.files ?? 0 }));
    } else if (r.done) say(tr("Đã bỏ bản làm việc riêng"));
  }, "Chưa làm được, hãy thử lại");

  const has = (p: PanelId) => !!shell?.shell?.panels.includes(p);
  const panel = (id: PanelId, icon: ReactNode, name: string, extra?: ReactNode) => has(id) && (
    <button type="button" className="cdk-btn cdk-side" aria-pressed={shell?.shell?.panel === id} aria-label={name}
      title={name} onClick={() => desk()?.togglePanel(id)}>{icon}<span className="cdk-t">{name}</span>{extra}</button>
  );

  return (
    <>
      <DeskRow />
      <div className="cdk-bar" ref={ref} role="group" aria-label={tr("Thư mục của phiên")} data-testid="cdk-bar"
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(""); }}>
        {folder ? (
          <div className="cdk-wrap">
            <button type="button" className="cdk-btn cdk-main" aria-haspopup="menu" aria-expanded={open === "folder"}
              title={folder.path} onClick={() => setOpen(open === "folder" ? "" : "folder")}>
              <I.Folder size={14} /><span className="cdk-t" data-notr>{folder.name}</span><I.Chevron size={11} />
            </button>
            {open === "folder" && (
              <DeskMenu close={() => setOpen("")}>
                <div className="cdk-info" data-notr>{folder.tree?.from ?? folder.path}</div>
                {/* App bản cũ chưa có lệnh mở Finder: không hiện mục bấm vào không làm gì. */}
                {!!desk()?.revealFolder && (
                  <button type="button" role="menuitem" className="cdk-item"
                    onClick={() => act(async () => desk()?.revealFolder?.(chat!, folder.id),
                      "Không mở được thư mục trong Finder")}>
                    <I.Icon name="FolderOpen" size={15} />{tr("Mở trong Finder")}</button>
                )}
                <button type="button" role="menuitem" className="cdk-item" disabled={lock} onClick={cut}>
                  <I.X size={15} />{tr("Ngắt kết nối")}</button>
              </DeskMenu>
            )}
          </div>
        ) : (
          <>
            <button type="button" className="cdk-btn cdk-main cdk-pick" disabled={lock} onClick={pick}>
              <I.FolderPlus size={14} />
              <span className="cdk-t">{away ? tr("Chọn lại thư mục") : trc("Mở thư mục", "phiên")}</span></button>
            <span className="cdk-note">{away
              ? tf(away.kind === "other" ? "{name} nằm trên máy Mac khác" : "Máy này mất quyền với {name}",
                { name: away.name })
              : trc("Đang chạy trên đám mây", "phiên Levitate")}</span>
          </>
        )}
        {folder && code?.git && desk()?.code && (
          <div className="cdk-wrap">
            <button type="button" className="cdk-btn cdk-branch" aria-haspopup="menu" aria-expanded={open === "branch"}
              title={code.branch} onClick={() => setOpen(open === "branch" ? "" : "branch")}>
              <I.Branch size={14} /><span className="cdk-t" data-notr={!folder.tree || undefined}>
                {folder.tree ? trc("Bản riêng", "phiên") : code.branch || "HEAD"}</span><I.Chevron size={11} />
            </button>
            {open === "branch" && (
              <DeskMenu close={() => setOpen("")}>
                <div className="cdk-info">{folder.tree
                  ? tf("Đang sửa trong bản riêng, nhánh {b}. Thư mục gốc chưa đổi.", { b: folder.tree.branch })
                  : tr("Tách một bản riêng để Levitate sửa mà không đụng tới thư mục gốc.")}</div>
                {folder.tree ? (
                  <>
                    <button type="button" role="menuitem" className="cdk-item" disabled={lock}
                      onClick={() => tree("merge")}><I.Merge size={15} />{trc("Nhập về", "bản riêng")}</button>
                    <button type="button" role="menuitem" className="cdk-item" disabled={lock}
                      onClick={() => tree("drop")}><I.X size={15} />{tr("Bỏ bản riêng")}</button>
                  </>
                ) : (
                  <button type="button" role="menuitem" className="cdk-item" disabled={lock}
                    onClick={() => tree("on")}><I.Branch size={15} />{tr("Tách bản riêng")}</button>
                )}
              </DeskMenu>
            )}
          </div>
        )}
        {folder && code?.error && <span className="cdk-note" title={tr(code.error)}>{tr(code.error)}</span>}
        <span className="cdk-gap" />
        {!!shell?.pending && (
          <button type="button" className="cdk-btn cdk-side" onClick={() => desk()?.showApprovals()}
            aria-label={tr("Việc chờ duyệt")} title={tr("Việc chờ duyệt")}>
            <I.Icon name="ShieldCheck" size={14} /><span className="cdk-t">{tr("Việc chờ duyệt")}</span>
            <span className="cdk-num">{shell.pending}</span></button>
        )}
        {folder && panel("diff", <I.Icon name="Compare" size={14} />, tr("Thay đổi"), !!code?.files && (
          <span className="cdk-num"><span className="cdk-add">+{code.add}</span>
            <span className="cdk-del">−{code.del}</span></span>))}
        {panel("terminal", <I.Icon name="MacTerminal" size={14} />, "Terminal")}
        {folder && panel("preview", <I.Globe size={14} />, tr("Xem trước"))}
        {folder && panel("simulator", <I.Icon name="Cube" size={14} />, "Xcode")}
        {folder && panel("files", <I.Icon name="MacFolder" size={14} />, trc("Tệp", "khung"))}
        {folder && (
          <div className="cdk-wrap">
            <button type="button" className="cdk-btn cdk-more" aria-haspopup="menu" aria-expanded={open === "more"}
              aria-label={trc("Thêm", "menu")} title={trc("Thêm", "menu")}
              onClick={() => setOpen(open === "more" ? "" : "more")}>
              <I.Icon name="Dots" size={14} /></button>
            {open === "more" && <MacMenu chat={chat} screen={has("computer")} say={say} close={() => setOpen("")} />}
          </div>
        )}
      </div>
    </>
  );
}
