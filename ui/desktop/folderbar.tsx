// Hàng thư mục dưới ô soạn tin (chỉ trong Synchro Desktop, tải chậm): nơi Synchro làm việc ("Máy này") và chip của
// từng thư mục đã kết nối với đoạn chat. Kết nối đi theo đoạn chat (máy chủ nhớ, app nhớ quyền): mở lại đoạn chat, tải
// lại trang vẫn còn. Mỗi lượt và mỗi lần quay lại cửa sổ thì quét lại thư mục; tệp mới, đã sửa, đã xóa hiện thành một
// dòng nhỏ và đi cùng lượt kế tiếp tới model. Menu của chip: làm mới, mở trong Finder, đổi thư mục, thêm thư mục khác,
// cho thấy tệp bí mật, ngắt kết nối.
"use client";
import "../styles/desktop-compose.css";
import { useEffect, useRef, useState } from "react";
import * as I from "../icons";
import { locale, tf, tr, trc } from "../i18n";
import { useClickAway } from "../clickaway";
import { useApp } from "../store";
import { Menu } from "../ui";
import { desk, useDeskStatus, type FolderChip } from "./bridge";
import { FOLDER_LIMITS } from "../../shared/desktop/folderscan";
import {
  disconnectFolder, folderState, onFolderState, setLocalOnly, setSecrets, syncFolders, syncWhileTyping, undrop,
  type FolderRow, type FolderState,
} from "./folderlive";

type Say = (m: string) => void;
// Quay lại cửa sổ thì quét lại, nhưng không dày hơn mỗi 15 giây (chuyển qua lại giữa các app liên tục).
const FOCUS_GAP = 15_000;
// Chip hiện trọn trên hàng; nhiều hơn thì gộp thành "+N", bấm để trải hết.
const SHOWN = 2;

const warn = (what: string) => (e: unknown) => console.warn(`[folders] ${what}:`, e);
const hhmm = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

// Chữ cố định để có bản dịch: đổi FOLDER_LIMITS.perChat thì đổi cả số trong câu này (như máy chủ).
const LIMIT = "Một đoạn chat kết nối được tối đa 8 thư mục.";
const FULL = "Tài khoản đã kết nối quá nhiều thư mục. Hãy ngắt kết nối thư mục ở đoạn chat cũ rồi thử lại.";
const refusal = (r: FolderRow) => (r.refused === "limit" ? LIMIT : r.refused === "full" ? FULL : "");

function meta(r: FolderRow, busy: boolean, canScan: boolean): string {
  if (r.kind === "stale") return tr("Máy này chưa có quyền với thư mục này: chọn lại để dùng tiếp");
  if (r.refused) return `${tr("Chưa lưu vào đoạn chat")}: ${tr(refusal(r))}`;
  if (r.error) return tr("Thư mục không còn ở chỗ cũ (đã xóa, đổi tên hay ổ đã rút)");
  if (!canScan) return tr("Cập nhật Synchro Desktop để thấy số tệp và tệp mới");
  if (r.files === null || r.at === null) return busy ? trc("Đang quét…", "thư mục") : trc("Chưa quét", "thư mục");
  const base = tf("{n} tệp · quét lúc {t}", { n: r.files, t: hhmm(r.at) });
  return r.truncated ? `${base} · ${tr("thư mục lớn, quét một phần")}` : base;
}

function note(rows: FolderRow[]): string {
  let added = 0;
  let changed = 0;
  let removed = 0;
  for (const r of rows) {
    if (r.kind !== "here") continue;
    added += r.fresh.added;
    changed += r.fresh.changed;
    removed += r.fresh.removed;
  }
  return [
    added ? tf("{n} tệp mới", { n: added }) : "",
    changed ? tf("{n} tệp đã sửa", { n: changed }) : "",
    removed ? tf("{n} tệp đã xóa", { n: removed }) : "",
  ].filter(Boolean).join(" · ");
}

export function FolderBar(
  { chat, folders, say, inc }: { chat: string; folders: FolderChip[]; say: Say; inc: boolean },
) {
  const app = useApp();
  const status = useDeskStatus();
  const [st, setSt] = useState<FolderState | null>(() => folderState(chat));
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const ref = useClickAway(() => setOpen(null));
  const canScan = !!desk()?.scanFolders;

  useEffect(() => {
    setSt(folderState(chat));
    setAll(false);
    return onFolderState(chat, setSt);
  }, [chat]);
  // Thêm, gỡ, đổi quyền, hay đoạn chat nháp vừa có id thật: đồng bộ lại với máy chủ. Đoạn chat ẩn danh: chỉ trên máy.
  const sig = folders.map((f) => `${f.id}${f.mode}${f.secrets ? "s" : ""}`).join();
  useEffect(() => {
    setLocalOnly(chat, inc);
    void syncFolders(chat).catch(warn("sync"));
  }, [chat, sig, inc]);
  useEffect(() => {
    let last = Date.now();
    const back = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < FOCUS_GAP) return;
      last = Date.now();
      void syncFolders(chat).catch(warn("focus sync"));
    };
    // Bắt đầu gõ trong ô soạn: đồng bộ sẵn, lúc gửi khỏi chờ cả lần quét lẫn hai lượt đi về máy chủ.
    const typing = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(".composer")) syncWhileTyping(chat);
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    document.addEventListener("input", typing);
    return () => {
      document.removeEventListener("input", typing);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [chat]);

  // Trước lần đồng bộ đầu: chip theo quyền trên máy, chưa có số tệp.
  const rows: FolderRow[] = st?.rows ?? folders.map((f) => ({
    kind: "here", id: f.id, name: f.name, path: f.path, mode: f.mode, secrets: !!f.secrets, device: "",
    deviceName: "", files: null, truncated: false, at: null, fresh: { added: 0, changed: 0, removed: 0 },
  }));
  const chips = rows.filter((r) => r.kind !== "other");
  const others = rows.filter((r) => r.kind === "other");
  const shown = all ? chips : chips.slice(0, SHOWN);
  const busy = !!st?.busy;
  const said = note(rows);
  // Máy chủ vừa không nhận một thư mục (đủ 8 thư mục, tài khoản giữ quá nhiều): báo một lần cho mỗi thư mục.
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const r of rows) {
      const k = `${chat}/${r.id}`;
      if (!r.refused || told.current.has(k)) continue;
      told.current.add(k);
      say(tf("Chưa lưu được thư mục {name} vào đoạn chat: {why}", { name: r.name, why: tr(refusal(r)) }));
    }
  }, [rows, chat, say]);
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));
  const act = (f: () => Promise<unknown>, what: string, fail: string) => {
    setOpen(null);
    f().catch((e: unknown) => {
      warn(what)(e);
      say(fail);
    });
  };

  const add = (replace?: FolderRow) => act(async () => {
    const d = desk();
    if (!d) return;
    // Cùng giới hạn với máy chủ (tính cả thư mục ở máy Mac khác): báo ngay, không mở hộp chọn rồi mới bị từ chối.
    if (!replace && rows.length >= FOLDER_LIMITS.perChat) {
      say(LIMIT);
      return;
    }
    const c = await d.addFolder(chat);
    if (!c) return;
    undrop(c.id);
    if (replace && !(replace.kind === "here" && replace.id === c.id)) await disconnectFolder(chat, replace);
    say(tf("Synchro làm việc được trong thư mục {name}", { name: c.name }));
  }, "addFolder", "Chưa thêm được thư mục, hãy thử lại");
  const refresh = () => act(async () => {
    await syncFolders(chat);
    say("Đã quét lại thư mục");
  }, "refresh", "Chưa quét được thư mục, hãy thử lại");
  const cut = (r: FolderRow) => act(async () => {
    await disconnectFolder(chat, r);
    say(tf("Synchro không còn dùng thư mục {name}", { name: r.name }));
  }, "disconnect", "Chưa ngắt kết nối được, hãy thử lại");
  const secret = (r: FolderRow) => act(async () => {
    const on = !r.secrets;
    if (!(await setSecrets(chat, r, on))) return;
    say(on ? tf("Synchro thấy cả tệp bí mật trong {name}", { name: r.name })
      : tf("Synchro không còn thấy tệp bí mật trong {name}", { name: r.name }));
  }, "secrets", "Chưa đổi được, hãy thử lại");
  const reveal = (r: FolderRow) => act(async () => desk()?.revealFolder?.(chat, r.id), "reveal",
    "Không mở được thư mục trong Finder");

  const where = status?.device?.name ?? tr("Máy Mac này");
  const phase = status?.phase === "paused" ? tr("đã tạm dừng")
    : status?.phase === "offline" ? trc("ngoại tuyến", "máy Mac") : "";

  return (
    <div className="fbar" ref={ref} role="group" aria-label={tr("Thư mục của đoạn chat")}>
      <div className="fb-wrap">
        <button type="button" className="fb-loc" aria-haspopup="menu" aria-expanded={open === "loc"}
          onClick={() => toggle("loc")} data-tip={tr("Nơi Synchro làm việc")}>
          <I.Monitor size={14} /><span>{trc("Máy này", "nơi làm việc")}</span><I.Chevron size={12} />
        </button>
        <Menu open={open === "loc"} className="fb-menu">
          <div className="fb-head"><span className="fb-meta">{tr("Synchro làm việc trên")}</span></div>
          <div className="menu-item fb-dis" aria-disabled="true">
            <I.Monitor /><span className="cv-ell" data-notr>{where}</span>
            {phase && <span className="fb-meta">{phase}</span>}<span className="ck"><I.Check size={16} /></span>
          </div>
          {others.length > 0 && (
            <>
              <hr />
              <div className="fb-head">
                <span className="fb-meta">
                  {tr("Thư mục ở máy Mac khác: mở đoạn chat này trong Synchro trên máy đó để dùng")}
                </span>
              </div>
              {others.map((r) => (
                <div key={`${r.device}/${r.id}`} className="menu-item fb-dis" aria-disabled="true" title={r.path}>
                  <I.Folder /><span className="cv-ell" data-notr>{r.name}</span>
                  <span className="fb-meta fb-dev">
                    {tf("Trên {name}", { name: r.deviceName || trc("máy khác", "máy Mac") })}
                  </span>
                </div>
              ))}
            </>
          )}
          <hr />
          <button className="menu-item" onClick={() => { setOpen(null); app.openSettings?.("This Mac"); }}>
            <I.Gear />{tr("Cài đặt máy này…")}
          </button>
        </Menu>
      </div>
      {!chips.length && (
        <button type="button" className="fb-add" onClick={() => add()}>
          <I.FolderPlus size={14} />{tr("Kết nối thư mục")}
        </button>
      )}
      {shown.map((r) => {
        // Khóa không theo máy: trước lần đồng bộ đầu chip chưa biết id máy, menu đang mở không được đóng khi biết.
        const k = `local/${r.id}`;
        const bad = r.kind === "stale" || !!r.error || !!r.refused;
        return (
          <div className="fb-wrap" key={k}>
            <button type="button" className={`fchip${bad ? " bad" : ""}`} aria-haspopup="menu"
              aria-expanded={open === k} onClick={() => toggle(k)} title={r.path}
              aria-label={tf("Thư mục {name}", { name: r.name })}>
              {bad ? <I.Alert size={14} /> : <I.Folder size={14} />}
              <span className="fchip-n" data-notr>{r.name}</span>
              {r.mode === "ro" && <span className="fb-ro">{trc("chỉ đọc", "thư mục")}</span>}
              <I.Chevron size={12} />
            </button>
            <Menu open={open === k} className="fb-menu">
              <div className="fb-head">
                <b className="cv-ell" data-notr>{r.name}</b>
                <span className="fb-path" data-notr>{r.path}</span>
                <span className="fb-meta">{meta(r, busy || !st, canScan)}</span>
              </div>
              <hr />
              {r.kind === "stale" ? (
                <button className="menu-item" onClick={() => add(r)}><I.FolderPlus />{tr("Chọn lại thư mục…")}</button>
              ) : (
                <>
                  {canScan && <button className="menu-item" onClick={refresh}><I.Retry />{tr("Làm mới")}</button>}
                  {canScan && !!desk()?.revealFolder && (
                    <button className="menu-item" onClick={() => reveal(r)}>
                      <I.Icon name="FolderOpen" />{tr("Mở trong Finder")}
                    </button>
                  )}
                  <button className="menu-item" onClick={() => add(r)}><I.Swap />{tr("Đổi thư mục…")}</button>
                  <button className="menu-item" onClick={() => add()}>
                    <I.FolderPlus />{tr("Thêm thư mục khác…")}
                  </button>
                  {canScan && (
                    <button className="menu-item" role="menuitemcheckbox" aria-checked={r.secrets}
                      onClick={() => secret(r)}>
                      <I.Key />{tr("Cho thấy tệp bí mật (.env, khóa)")}
                      {r.secrets && <span className="ck"><I.Check size={16} /></span>}
                    </button>
                  )}
                </>
              )}
              <hr />
              <button className="menu-item del" onClick={() => cut(r)}><I.X />{tr("Ngắt kết nối")}</button>
            </Menu>
          </div>
        );
      })}
      {chips.length > shown.length && (
        <button type="button" className="fb-more" onClick={() => setAll(true)}
          aria-label={tf("Xem thêm {n} thư mục", { n: chips.length - shown.length })}>
          +{chips.length - shown.length}
        </button>
      )}
      {said && <span className="fb-note" role="status">{said}</span>}
    </div>
  );
}
