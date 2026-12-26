"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Không gian lập trình Levitate (/code): danh sách phiên Code, khung hội thoại với agent, ô soạn tin, hộp thoại Cài
// đặt của chủ nhà. Khung trang theo cấu trúc mà lớp áo Obsidian Prism nhận ra (data-testid của thanh bên, khung hội
// thoại, ô soạn tin); dữ liệu và việc chạy là của Synchro Code (ui/codespace/session.ts). Đoạn chat của Synchro không
// xuất hiện ở đây.
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { IconSetContext } from "../iconset";
import { LEVITATE_ICONS } from "../levitateicons";
import { getLang, tf, tr, trc, trs, useLangVer } from "../i18n";
import { AUTO, seedModels } from "../models";
import { seedCaps } from "../capsclient";
import {
  deleteServerSession, listServerSessions, patchServerSession, pushSession, seedCodePrefs, useCodePrefs,
} from "../codesync";
import { setActiveModel } from "../llm";
import { reloadPrefs, usePref } from "../store";
import { ls, setUserScope } from "../userscope";
import { useDesk } from "../desktop/bridge";
import type { CodeItem } from "../hometypes";
import type { BootData } from "../../server/bootdata";
import { codeSpaceName } from "./name";
import { Composer } from "./composer";
import { ScrollBottom, Thread, TurnRail } from "./thread";
import { blocksOf, type Att } from "./compose";
import { movePermDraft, useCodeSession, type Meta } from "./session";
import { type HostAsk, letScriptClicks, setPrismSession, startPrismHost } from "./prismhost";
import { usePrismLang } from "./hostlang";
import { watchPrismLayers } from "./hostlayers";
import { Popper, type PalItem } from "./menus";
import { Dialog } from "./attach";
import { PaneHost, PaneToggles, useWorkspace } from "./panes";
import { useMacPanes } from "./desk/macpanes";
import { Overview } from "./review";
import { AskLine, ProjectHeader, type ProjectApi } from "./repo";
import { useHomeClear, useWholeOnly } from "./fit";
import { HeadMenu, OV_ALL, OV_BESIDE, OV_PANE, SLIM, useWorkWidth } from "./workfit";
import { SettingsDialog } from "./settingsdialog";
import { useHostTheme } from "./hosttheme";
import { watchSmooth } from "./smooth";
import { HostStore, hostState, useHostStore } from "./hoststore";
import { cascadeOf } from "../../shared/prismid";
import { WORK } from "../../shared/workroot";
import { Guide } from "./guide";
import { fixedPanel, fixPrompt } from "./work";
import { commandItems } from "./frame/commands";
import type { SpaceCtx } from "./frame/spacectx";
import type { PaneKey } from "./frame/panes";
import { LiveBar } from "./machine/livebar";
import { PlaceHost, Places } from "./powers/places";
import { ShipHost } from "./ship/shiphost";
import { gitOp } from "../wsclient";
import { redact, unredact } from "../devtools";
// Dấu trên lời chào: cùng ngôi sao Prism vẽ vào ô biểu tượng đầu thanh bên (style.css,
// app-icon-new-conversation-button).
const HELLO_MARK = "M12 1c0 7 4 11 11 11-7 0-11 4-11 11 0-7-4-11-11-11 7 0 11-4 11-11Z";
// Ba gợi ý ở màn phiên mới: bấm thì điền sẵn câu vào ô soạn (chưa gửi), như khung Code cũ.
const SUGGEST = [
  { t: "Sửa lỗi đăng nhập", d: "Viết hàm login có xử lý lỗi", q: "Viết hàm login bằng TypeScript gọi /api/login" },
  { t: "Dựng trang demo HTML", d: "Có nút bấm, chạy thử được ngay", q: "Tạo demo html có nút bấm để chạy thử" },
  { t: "Lập kế hoạch kiến trúc", d: "Chia module, luồng dữ liệu",
    q: "Lập kế hoạch kiến trúc cho app quản lý công việc" },
];
// Chỉ Synchro Desktop tải phần này: trang trên web không mang mã và CSS của nó.
const CodeDesk = dynamic(() => import("./desk/codedesk").then((m) => m.CodeDesk), { ssr: false });
const NARROW = "(max-width: 860px)";
const NA_CHAT = "synPrismNaChat";
function useNarrow() {
  const [n, setN] = useState(() => typeof window !== "undefined" && matchMedia(NARROW).matches);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const f = () => setN(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return n;
}
const hashSid = (h = location.hash) => { const m = /^#s=(\d+)$/.exec(h); return m ? Number(m[1]) : null; };
// /code#settings mở Cài đặt (cũng là nơi địa chỉ cũ #s=Synchro%20Code của trang chat chuyển tới), #guide mở Hướng dẫn.
const hashOverlay = (h = location.hash) => (h === "#settings" ? "settings" : h === "#guide" ? "guide" : null);

function useToast() {
  const [msg, setMsg] = useState("");
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((m: string) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(""), Math.min(9000, Math.max(2600, m.length * 55)));
  }, []);
  return { msg, say };
}

// Prism đến sau trang vài trăm mili giây rồi mới tô màu, đổi icon, thêm nút đầu trang và thẻ thống kê (đẩy ô soạn
// xuống): để lộ thì mỗi lần tải lại chớp một màn hình khác. Màn che cùng nền giữ tới khi các phần đó đã vào chỗ.
// Người dùng tắt phần nào trong Prism thì phần đó không bao giờ tới: sau khi đã có màu chỉ đợi thêm một nhịp. Prism
// không tới (mất mạng, daemon chậm) thì cũng mở ra, khung vẫn dùng được.
const COVER_MAX_MS = 6_000, COVER_PARTS_MS = 1_200;
const dressed = () => {
  const has = (sel: string) => !!document.querySelector(sel);
  const stats = !has('[data-testid="home-greeting"]') || (has("[data-stat]") && !has("[data-stat][data-skeleton]"));
  return stats && has("#ag-prism-theme-toggle") && has('[data-testid="ag-prism-dock-trigger"]');
};
function useCover(lift: boolean): "on" | "off" | "gone" {
  const [st, setSt] = useState<"on" | "off" | "gone">("on");
  useEffect(() => {
    if (st === "gone") return;
    if (st === "off") {
      const t = setTimeout(() => setSt("gone"), 200);
      return () => clearTimeout(t);
    }
    if (lift) { setSt("off"); return; }
    let painted = 0;
    const check = () => {
      if (!painted && document.documentElement.getAttribute("data-ag-cs-style") === "1") painted = performance.now();
      if (painted && (dressed() || performance.now() - painted > COVER_PARTS_MS)) setSt("off");
    };
    const t = setInterval(check, 50), end = setTimeout(() => setSt("off"), COVER_MAX_MS);
    return () => { clearInterval(t); clearTimeout(end); };
  }, [st, lift]);
  return st;
}

// Danh sách phiên đồng bộ với máy chủ khi bật "Đồng bộ phiên": phiên mở ở thiết bị khác, trạng thái mới, phiên đã xóa.
function useSessionSync(list: CodeItem[], setList: (f: (l: CodeItem[]) => CodeItem[]) => void, on: boolean) {
  const listRef = useRef(list); listRef.current = list;
  useEffect(() => {
    if (!on) return;
    let since = 0, stop = false;
    const tick = async () => {
      const j = await listServerSessions(since ? since - 3000 : 0);
      if (!j || stop || !j.sync) return;
      const first = !since;
      since = j.now;
      const remote = new Map(j.sessions.map((x) => [x.id, x]));
      for (const x of j.sessions) if (x.deleted) ls.remove("codeS:" + x.id);
      setList((l) => {
        let next = l.filter((x) => !remote.get(x.id)?.deleted);
        for (const x of j.sessions) {
          if (x.deleted) continue;
          const item: CodeItem = {
            id: x.id, title: x.title || next.find((y) => y.id === x.id)?.title || "Phiên code", pinned: x.pinned,
            archived: x.archived, state: x.state, reason: x.reason, running: x.running, upd: x.touched, pr: x.pr,
          };
          const i = next.findIndex((y) => y.id === x.id);
          next = i < 0 ? [item, ...next] : next.map((y, k) => (k === i ? { ...y, ...item } : y));
        }
        return next;
      });
      // Phiên chỉ có ở thiết bị này: đẩy lên một lần để thiết bị khác cũng thấy.
      if (first) for (const x of listRef.current) if (!remote.has(x.id)) {
        let data: Record<string, unknown> | null = null;
        try { data = JSON.parse(ls.get("codeS:" + x.id) ?? "null"); }
        catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); }
        if (data) pushSession(x.id, x.title, data, undefined, !!x.pinned);
      }
    };
    void tick();
    const t = setInterval(() => { if (!document.hidden) void tick(); }, 15_000);
    return () => { stop = true; clearInterval(t); };
  }, [on, setList]);
}

/** Tuổi của phiên, ngắn như hàng hội thoại của chủ nhà gốc ("3m", "5h"). */
function age(ts: number) {
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return tr("vừa xong");
  if (m < 60) return tf("{n} phút", { n: m });
  return m < 1440 ? tf("{n} giờ", { n: Math.floor(m / 60) }) : tf("{n} ngày", { n: Math.floor(m / 1440) });
}
function Row({ c, cur, open, patch, remove }: {
  c: CodeItem; cur: boolean; open: (id: number) => void; patch: (id: number, p: Partial<CodeItem>) => void;
  remove: (id: number) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [ask, setAsk] = useState<"rename" | "delete" | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => { if (!(e.target as Element | null)?.closest?.("[data-cs-rowmenu]")) setMenu(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", k);
    };
  }, [menu]);
  const pick = (f: () => void) => () => { setMenu(false); f(); };
  return (
    // data-cascade-id: mã hội thoại mà Prism đọc ở hàng đang chọn khi địa chỉ trang không mang /c/<mã> (/btw, …).
    <div data-testid="conversation-row-sidebar" data-selected={cur} data-cascade-id={cascadeOf(c.id)}
      data-state={c.state ?? undefined} role="button"
      tabIndex={0} className="cs-row" title={c.reason ?? c.title} onClick={() => open(c.id)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && open(c.id)}>
      {c.running && <span data-testid="status-loading-spinner" className="cs-spin" aria-label={tr("Đang chạy")} />}
      {!c.running && c.state === "blocked" && <span className="cs-dot" aria-label={tr("Cần bạn")} />}
      <span className="cs-row-m">
        <span className="cs-row-t" data-notr>{c.title}</span>
        {c.branch && <span className="cs-row-b" data-notr><I.Branch size={11} /><span>{c.branch}</span></span>}
      </span>
      {!c.running && <span className="cs-row-age" data-notr>{age(c.upd ?? c.id)}</span>}
      <span className="agy-row-actions cs-row-acts" data-open={menu || undefined} onClick={(e) => e.stopPropagation()}>
        <button type="button" data-testid="conversation-pin-button" aria-label={c.pinned ? tr("Bỏ ghim") : tr("Ghim")}
          title={c.pinned ? tr("Bỏ ghim") : tr("Ghim")} onClick={() => patch(c.id, { pinned: !c.pinned })}>
          {c.pinned ? <I.PinOff size={14} /> : <I.Pin size={14} />}</button>
        <button type="button" data-testid="conversation-archive-button"
          aria-label={c.archived ? tr("Bỏ lưu trữ") : tr("Lưu trữ")}
          title={c.archived ? tr("Bỏ lưu trữ") : tr("Lưu trữ")}
          onClick={() => patch(c.id, { archived: !c.archived })}><I.Archive size={14} /></button>
        <button ref={btn} type="button" data-testid="cs-row-menu-button" aria-haspopup="menu" aria-expanded={menu}
          aria-label={tr("Thêm")} title={tr("Thêm")} data-cs-rowmenu="" onClick={() => setMenu(!menu)}>
          <I.Dots size={14} /></button>
      </span>
      {menu && (
        <Popper anchor={btn} right>
          <div data-testid="context-menu-popup" role="menu" className="cs-menu cs-menu-fit" data-cs-rowmenu=""
            onClick={(e) => e.stopPropagation()}>
            <button type="button" role="menuitem" className="agy-overlay-item cs-mi" data-testid="cs-row-rename"
              onClick={pick(() => setAsk("rename"))}><span className="cs-mi-l"><I.Pencil size={15} />
                {tr("Đổi tên")}</span></button>
            <button type="button" role="menuitem" className="agy-overlay-item cs-mi"
              onClick={pick(() => patch(c.id, { pinned: !c.pinned }))}><span className="cs-mi-l">
                {c.pinned ? <I.PinOff size={15} /> : <I.Pin size={15} />}{c.pinned ? tr("Bỏ ghim") : tr("Ghim")}
              </span></button>
            <button type="button" role="menuitem" className="agy-overlay-item cs-mi"
              onClick={pick(() => patch(c.id, { archived: !c.archived }))}><span className="cs-mi-l">
                <I.Archive size={15} />{c.archived ? tr("Bỏ lưu trữ") : tr("Lưu trữ")}</span></button>
            <button type="button" role="menuitem" className="agy-overlay-item cs-mi" data-testid="cs-row-delete"
              data-danger="" onClick={pick(() => setAsk("delete"))}><span className="cs-mi-l"><I.Trash size={15} />
                {tr("Xóa")}</span></button>
          </div>
        </Popper>
      )}
      {ask === "rename" && (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <AskLine title={tr("Đổi tên phiên")} init={c.title} ok={tr("Lưu")} need onCancel={() => setAsk(null)}
            onOk={(t) => { setAsk(null); patch(c.id, { title: t.slice(0, 80) }); }} /></span>
      )}
      {ask === "delete" && (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Dialog label={tr("Xóa phiên này?")} onClose={() => setAsk(null)}>
            <p className="cs-muted" data-notr>{c.title}</p>
            <p className="cs-muted">{trs(
              "Phiên và toàn bộ hội thoại của nó bị xóa, cả ở các thiết bị đang đồng bộ.",
              "Không hoàn tác được.")}</p>
            <div className="cs-row-btns">
              <button type="button" className="cs-chip" onClick={() => setAsk(null)}>{tr("Hủy")}</button>
              <button type="button" className="cs-chip" data-primary data-testid="cs-row-delete-ok"
                onClick={() => { setAsk(null); remove(c.id); }}>{tr("Xóa")}</button>
            </div>
          </Dialog></span>
      )}
    </div>
  );
}

/** Nhắc xác minh email (như dải nhắc của trang chat) bằng callout của Prism: gửi lại thư tại chỗ; xác minh ở tab khác
 *  thì quay lại trang là tự ẩn. */
function VerifyNote({ email, pending }: { email: string; pending: boolean }) {
  const [on, setOn] = useState(pending);
  const [st, setSt] = useState<"" | "busy" | "sent" | "limit">("");
  useEffect(() => {
    if (!on) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json())
        .then((j: { user?: { verifyPending?: boolean } }) => { if (j.user && !j.user.verifyPending) setOn(false); },
          (e: unknown) => console.warn("[code-space] kiểm tra xác minh email", e));
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [on]);
  if (!on) return null;
  const resend = async () => {
    setSt("busy");
    try {
      const r = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ resend: true, lang: getLang() }) });
      setSt(r.ok ? "sent" : "limit");
    } catch (e) {
      console.warn("[code-space] gửi lại thư xác minh", e);
      setSt("limit");
    }
  };
  return (
    <div className="agy-callout cs-wsnote" role="status" data-testid="cs-verify-note">
      <I.Alert size={15} />
      <span className="cs-flex">{tr("Hãy xác minh email của bạn.")} <span data-notr>{email}</span>
        {st === "sent" && <> · {tr("Đã gửi. Hãy xem hộp thư và mục Spam.")}</>}
        {st === "limit" && <> · {tr("Chưa gửi được. Hãy thử lại sau, hoặc nhờ quản trị viên.")}</>}</span>
      <button type="button" className="cs-chip" disabled={st === "busy"} onClick={() => void resend()}>
        {tr("Gửi lại thư")}</button>
      <button type="button" className="cs-icon" aria-label={trc("Ẩn", "codeSpace")} title={trc("Ẩn", "codeSpace")}
        onClick={() => setOn(false)}><I.X size={14} /></button>
    </div>
  );
}

function Space({ me }: { me: BootData["user"] }) {
  const { msg, say } = useToast();
  const cp = useCodePrefs();
  const [list, setListRaw] = usePref<CodeItem[]>("codeList", []);
  const setList = useCallback((f: (l: CodeItem[]) => CodeItem[]) => setListRaw(f), [setListRaw]);
  useSessionSync(list, setList, !!cp?.sync);
  // Tự lưu trữ phiên không hoạt động khi không đồng bộ (đồng bộ thì máy chủ tự làm). Phiên đang chạy, đã ghim thì giữ.
  useEffect(() => {
    const days = cp?.archiveAfter ?? 0;
    if (!days || cp?.sync) return;
    const run = () => {
      const before = Date.now() - days * 86_400_000;
      const old = (x: CodeItem) => !x.archived && !x.pinned && !x.running && (x.upd ?? x.id) < before;
      setList((l) => (l.some(old) ? l.map((x) => (old(x) ? { ...x, archived: true } : x)) : l));
    };
    run();
    const t = setInterval(run, 3600_000);
    return () => clearInterval(t);
  }, [cp?.archiveAfter, cp?.sync, setList]);
  const [sid, setSid] = useState<number | null>(hashSid);
  const [model, setModel] = usePref("codeModel", AUTO);
  useEffect(() => { setActiveModel(model); }, [model]);
  const [q, setQ] = useState<string | null>(null);
  const [showArch, setShowArch] = useState(false);
  const [collapsed, setCollapsed] = usePref("codeSideClosed", false);
  // Màn hẹp (điện thoại, cửa sổ nhỏ): thanh bên là ngăn kéo phủ lên khung hội thoại, mặc định đóng, chọn phiên thì
  // đóng.
  const narrow = useNarrow();
  const [drawer, setDrawer] = useState(false);
  useEffect(() => { if (!narrow) setDrawer(false); }, [narrow]);
  const hideSide = narrow ? () => setDrawer(false) : () => setCollapsed(true);
  const showSide = narrow ? () => setDrawer(true) : () => setCollapsed(false);
  const go = (id: number | null) => { setSid(id); if (narrow) setDrawer(false); };
  // Hộp thoại Cài đặt gốc của chủ nhà (thẻ cài đặt của Prism tự gắn vào mục Giao diện; các mục khác là của Synchro) và
  // Hướng dẫn: mở bằng nút settings-button, menu ⋮, bảng lệnh hay địa chỉ /code#settings, #guide.
  const [overlay, setOverlay] = useState<"settings" | "guide" | null>(hashOverlay);
  const closeOverlay = useCallback(() => setOverlay(null), []);
  const [wsNote, setWsNote] = useState(false);
  const desk = useDesk();
  const [prismErr, setPrismErr] = useState("");
  const cover = useCover(!!prismErr);
  // Đường truyền để daemon Prism (chạy ở máy chủ) giao Prism vào tab này, như vào một cửa sổ Antigravity.
  const ask = useRef<(a: HostAsk) => void>(() => {});
  useEffect(() => { startPrismHost(setPrismErr, (a) => ask.current(a)); }, []);
  useEffect(() => watchPrismLayers(), []);
  useEffect(() => watchSmooth(), []);
  usePrismLang();
  // Đổi ngôn ngữ thì vẽ lại: câu có biến ("Thoát Levitate", "4 giờ") dựng lúc vẽ, bộ dịch trang không đổi được.
  useLangVer();
  useEffect(() => { setPrismSession(sid); }, [sid]);
  // Sáng / tối của chủ nhà theo cài đặt giao diện của Synchro (class trên <body>); Prism với themeOverride "auto" theo.
  useHostTheme();
  useEffect(() => {
    history.replaceState(null, "", overlay ? `#${overlay}` : sid === null ? location.pathname : `#s=${sid}`);
  }, [sid, overlay]);
  useEffect(() => {
    const f = (e: HashChangeEvent) => {
      // Đọc địa chỉ từ sự kiện: lúc trang vừa mở, bộ định tuyến còn ghi lại /code trước khi sự kiện này tới, đọc
      // location.hash khi đó ra rỗng và mất phiên mà liên kết trỏ tới.
      const h = new URL(e.newURL).hash, o = hashOverlay(h);
      if (o) setOverlay(o); else { setOverlay(null); setSid(hashSid(h)); }
    };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  const onMeta = useCallback((id: number, m: Meta) => {
    setList((l) => l.map((x) => (x.id === id ? {
      ...x, ...(m.state !== undefined ? { state: m.state, reason: m.reason ?? null } : {}),
      ...(m.running !== undefined ? { running: m.running } : {}), upd: Date.now(), archived: false,
    } : x)));
  }, [setList]);
  const onCreate = useCallback((id: number, title: string) => {
    movePermDraft(id);
    setList((l) => (l.some((x) => x.id === id) ? l : [{ id, title, upd: Date.now() }, ...l]));
    setSid(id);
  }, [setList]);
  // Khung workspace cần một phiên: chưa có thì tạo phiên trống ngay (như nút Terminal, GitHub của khung Code cũ).
  const sidRef = useRef(sid); sidRef.current = sid;
  const ensureSid = useCallback(() => {
    if (sidRef.current !== null) return sidRef.current;
    const id = Date.now();
    sidRef.current = id;
    onCreate(id, tr("Phiên code"));
    return id;
  }, [onCreate]);
  const work = useWorkWidth();
  // Không đủ chỗ cạnh hội thoại thì khung phủ cả vùng làm việc.
  const fills = narrow || work.width < OV_PANE;
  const { w, folder: macFolder, review } = useMacPanes(useWorkspace({ sid, ensureSid, say, fills }), sid);
  const tight = work.width < OV_ALL;
  // Khung và bảng không đủ chỗ cùng lúc: khung đang mở thì bảng nhường, đóng khung là bảng trở lại.
  const railOn = w.rail && !(w.pane && tight);
  const toggleRail = () => {
    if (railOn) { w.setRail(false); return; }
    if (w.pane && tight) w.close();
    w.setRail(true);
  };
  const proj = useRef<ProjectApi>(null);
  // Nhánh git của phiên ghi vào hàng của nó ở thanh bên khi workspace báo, để phiên khác đang mở vẫn thấy.
  const branch = w.git?.git ? w.git.branch : "";
  useEffect(() => {
    if (sid === null || !branch) return;
    setList((l) => (l.some((x) => x.id === sid && x.branch !== branch)
      ? l.map((x) => (x.id === sid ? { ...x, branch } : x)) : l));
  }, [sid, branch, setList]);
  useEffect(() => {
    ask.current = (a) => {
      if (a.op === "na") {
        if (a.what === "wallpaper") {
          say(trs("Không áp dụng trên web: Synchro không đọc được tệp và thư viện game trên máy của bạn."));
          return;
        }
        // Prism hỏi dịch vụ Trò chuyện mỗi lần trang mở khi công tắc đang bật: nói một lần cho mỗi tab.
        if (sessionStorage.getItem(NA_CHAT)) return;
        sessionStorage.setItem(NA_CHAT, "1");
        say(trs("Không áp dụng ở Levitate: chế độ Trò chuyện cần dịch vụ chạy trong ứng dụng máy tính gốc.",
          "Để trò chuyện, dùng khung chat của Synchro."));
        return;
      }
      if (a.op === "reveal") {
        w.reveal(a.path);
        say(tr("Đã mở thư mục chứa tệp trong khung Tệp"));
        return;
      }
      const el = document.createElement("a");
      el.href = a.url; el.download = a.path.split("/").pop() || "tep"; el.click();
      say(tr("Đã tải tệp về để mở bằng ứng dụng trên máy của bạn"));
    };
  });
  const s = useCodeSession({ sid, model, say, onCreate, onMeta, onUi: w.onUi });
  // Auto-Fix: code chạy lỗi trong khung bên phải thì nhờ agent sửa (một tin ẩn, bong bóng chỉ ghi Auto-Fix); lượt
  // xong thì khối chạy được cuối của câu trả lời mở lại trong khung và chạy, đếm lần sửa (tối đa 3).
  const fixN = useRef(0);
  const autoFix = (err: string, code: string, name: string) => {
    if (s.busy) { say(tr("Đợi lượt đang chạy xong rồi Auto-Fix")); return; }
    fixN.current = (w.panel?.fix ?? 0) + 1;
    if (!s.send(tr("Auto-Fix: code chạy bị lỗi"), { hid: fixPrompt(name, err, redact(code).text) })) fixN.current = 0;
  };
  useEffect(() => {
    if (s.busy || !fixN.current) return;
    const last = s.path[s.path.length - 1];
    const n = fixN.current; fixN.current = 0;
    const p = last?.done ? fixedPanel(blocksOf(unredact(last.ai)), n) : null;
    if (p) w.setPanel(p);
  }, [s.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lượt xong mà có gọi công cụ thì git của phiên có thể đã khác: bảng tổng quan và nhánh ở đầu khung đọc lại.
  const ran = useRef<number | null>(null);
  useEffect(() => {
    const was = ran.current;
    ran.current = s.busy ? sid : null;
    if (!s.busy && was !== null && was === sid && s.path.at(-1)?.steps?.length) void w.afterTurn(was);
  }, [s.busy, sid]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearAll = async () => {
    if (cp?.sync) {
      try {
        const j = await listServerSessions(0);
        const remote = (j?.sessions ?? []).filter((x) => !x.deleted).map((x) => x.id);
        const ids = new Set([...list.map((x) => x.id), ...remote]);
        await Promise.all([...ids].map((id) => deleteServerSession(id)));
      } catch (e) {
        // Máy chủ không xóa được (mất mạng): giữ phiên ở trình duyệt để không lệch với máy chủ, báo để thử lại.
        console.warn("[code-space] xóa phiên trên máy chủ lỗi", e);
        say(tr("Chưa xóa được phiên trên máy chủ. Thử lại sau."));
        return;
      }
    }
    ls.keys().filter((k) => k.startsWith("codeS:")).forEach((k) => ls.remove(k));
    setList(() => []);
    setSid(null);
    say(tr("Đã xóa mọi phiên Code"));
  };
  const openSettings = () => setOverlay("settings");
  useEffect(() => letScriptClicks(() => setOverlay("settings")), []);
  const pal = (): PalItem[] => [
    { t: tr("Cài đặt"), d: tf("Cài đặt của {name}", { name: codeSpaceName() }), f: () => openSettings() },
    { t: tr("Hướng dẫn"), d: tr("Chế độ, lệnh, phím tắt, chạy thử, ngữ cảnh, bảo mật"), f: () => setOverlay("guide") },
    { t: tr("Mở Terminal"), d: tr("Terminal của workspace"), f: () => w.toggle("terminal") },
    { t: tr("Mở Trình duyệt"), d: tr("Trình duyệt của workspace"), f: () => w.toggle("browser") },
    { t: trc("Mở Tệp", "codeSpace"), d: tr("Cây thư mục của workspace"), f: () => w.toggle("files") },
    { t: tr("Tổng quan phiên"), d: tr("Workspace, git, pull request"), f: toggleRail },
    ...commandItems(),
  ];
  const patch = (id: number, p: Partial<CodeItem>) => {
    setList((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
    if (cp?.sync) void patchServerSession(id, { title: p.title, pinned: p.pinned, archived: p.archived });
  };
  const remove = (id: number) => {
    setList((l) => l.filter((x) => x.id !== id));
    ls.remove("codeS:" + id);
    if (cp?.sync) void deleteServerSession(id);
    if (sid === id) setSid(null);
  };
  const title = list.find((c) => c.id === sid)?.title;
  const shown = useMemo(() => {
    const k = (q ?? "").trim().toLowerCase();
    const f = list.filter((c) => !!c.archived === showArch && (!k || c.title.toLowerCase().includes(k)));
    return { pinned: f.filter((c) => c.pinned), rest: f.filter((c) => !c.pinned) };
  }, [list, q, showArch]);
  const nArch = list.filter((c) => c.archived).length;
  const bypass = cp?.allowBypass !== false;
  // Chữ (và đính kèm) điền sẵn vào ô soạn đang mở: thẻ gợi ý ở màn phiên mới, đoạn trích từ code block trong luồng.
  const [seed, setSeed] = useState<{ text: string; n: number; atts?: Att[] }>();
  // ⌘K: luồng nhận trước (đang bôi chọn thì mở Inline Edit), không thì ô soạn mở bảng lệnh.
  const kRef = useRef<(() => boolean) | null>(null);
  // Thư mục script của agent trong workspace phiên, như chủ nhà gốc đưa cho ô soạn: Prism suy ra gốc workspace từ đây.
  const agentScripts = useMemo(() => ({ workspaceScriptsDir: sid === null ? "" : `file://${WORK}/s${sid}/.agents` }),
    [sid]);
  const composer = (home: boolean) => (
    <Composer s={s} model={model} setModel={setModel} bypass={bypass} say={say} home={home} sid={sid}
      seed={seed} onSeeded={() => setSeed(undefined)} onModK={() => kRef.current?.() ?? false}
      onNew={() => { go(null); say(tr("Đã tạo phiên mới")); }} onGuide={() => setOverlay("guide")}
      onSettings={() => openSettings()} pal={pal} agentScripts={agentScripts} />
  );
  // Gói truyền cho từng mảng của Levitate (frame/spacectx.ts).
  const ctx: SpaceCtx = {
    sid, ensureSid, busy: s.busy, desk: !!desk, folder: macFolder, narrow, say, send: s.sendOrLater, stop: s.stop, go,
    seed: (text, atts) => setSeed({ text, atts, n: Date.now() }), openSettings,
    openPane: (k: PaneKey) => { if (k === "terminal" || k === "browser" || k === "files") w.open(k); },
  };
  // Bám đáy: đo "đang ở đáy" lúc người dùng cuộn (không phải sau khi nội dung mới đã làm khung cao thêm, lúc đó thẻ
  // duyệt hay đầu ra dài đã đẩy đáy đi xa), rồi mỗi lần cột hội thoại đổi chiều cao thì kéo xuống nếu vẫn đang bám.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const hasPath = s.path.length > 0;
  const tips = useRef<HTMLDivElement>(null);
  useWholeOnly(tips, !hasPath);
  const home = useRef<HTMLDivElement>(null);
  useHomeClear(home, !hasPath);
  useEffect(() => {
    const el = scroller.current;
    const col = el?.firstElementChild;
    if (!el || !col) return;
    stick.current = true;
    el.scrollTop = el.scrollHeight;
    // Sự kiện cuộn tới trước ResizeObserver trong cùng khung hình: nội dung vừa cao thêm thì đáy đã xa dù không ai
    // cuộn. Chỉ thôi bám khi chỗ đang đọc thật sự đi lên.
    let top = el.scrollTop;
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) stick.current = true;
      else if (el.scrollTop < top - 1) stick.current = false;
      top = el.scrollTop;
    };
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      top = el.scrollTop;
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    ro.observe(col);
    // Khung thấp đi khi thẻ tin chờ hay ô soạn cao lên: dòng cuối cũng phải theo lên, không nằm khuất dưới chúng.
    ro.observe(el);
    return () => { el.removeEventListener("scroll", onScroll); ro.disconnect(); };
  }, [sid, hasPath]);
  // Gửi lượt mới thì luôn về đáy để thấy câu vừa gửi. Cuộn ngay ở đây: chỉ bật cờ thì sự kiện cuộn do ô soạn co lại tới
  // trước ResizeObserver, đo thấy câu mới nằm dưới đáy và tắt cờ.
  useEffect(() => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [s.path.length]);
  const rows = (cs: CodeItem[]) => cs.map((c) => (
    <Row key={c.id} c={c} cur={c.id === sid} open={go} patch={patch} remove={remove} />
  ));
  // Kho trạng thái mà Prism đọc qua fiber (người dùng, phiên đang mở, phiên đang chạy), dựng từ dữ liệu sẵn có.
  const runIds = list.filter((c) => c.running).map((c) => c.id).join(",");
  const team = !!s.path.at(-1)?.orch;
  const st = useMemo(() => hostState(me, sid, runIds ? runIds.split(",").map(Number) : [], s.busy, team),
    [me, sid, runIds, s.busy, team]);
  const store = useHostStore(st, w.web.store);
  return (
    <HostStore store={store} browser={w.web.browser}>
    {/* Bố cục hẹp mang mốc mobile-layout của chủ nhà gốc (Prism nhận bố cục điện thoại qua mốc này). */}
    <div className="cs-root" data-cs-desk={desk ? "" : undefined} data-testid={narrow ? "mobile-layout" : undefined}>
      {desk && <CodeDesk sid={sid} used={s.path.length > 0} busy={s.busy} create={onCreate} say={say}
        ask={s.sendOrLater} />}
      <div data-testid="sidebar-split" className="agy-shell cs-split"
        data-collapsed={(!narrow && collapsed) || undefined} data-narrow={narrow || undefined}
        data-drawer={(narrow && drawer) || undefined}>
        <div className="cs-side">
          <div className="cs-side-top">
            {/* Ô biểu tượng của chủ nhà (bấm để mở phiên mới): Levitate không có logo nên chỉ đặt một khung SVG trống,
                Prism vẽ dấu của Prism vào đó như vào biểu tượng của cửa sổ chủ nhà gốc. */}
            <button type="button" className="cs-brand" data-testid="app-icon-new-conversation-button"
              onClick={() => go(null)} aria-label={trc("Phiên mới", "codeSpace")} title={trc("Phiên mới", "codeSpace")}>
              <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden /></button>
            <span className="cs-name" data-notr>{codeSpaceName()}</span>
            <span className="cs-flex" />
            <button type="button" data-testid="sidebar-search-button" className="cs-icon"
              aria-label={trc("Tìm phiên", "codeSpace")} title={trc("Tìm phiên", "codeSpace")}
              aria-pressed={q !== null} onClick={() => setQ(q === null ? "" : null)}><I.Search size={16} /></button>
            <button type="button" data-testid="sidebar-toggle" className="cs-icon" aria-label={tr("Thu gọn thanh bên")}
              title={tr("Thu gọn thanh bên")} onClick={hideSide}><I.Panel size={16} /></button>
          </div>
          <nav data-testid="sidebar-navigation-items" className="cs-nav">
            <button type="button" data-testid="new-conversation-button" className="cs-new" onClick={() => go(null)}>
              <I.Plus size={15} />{trc("Phiên mới", "codeSpace")}</button>
            <Places c={ctx} />
          </nav>
          {q !== null && (
            <input className="cs-search agy-fastpick" autoFocus value={q} placeholder={trc("Tìm phiên…", "codeSpace")}
              aria-label={trc("Tìm phiên", "codeSpace")} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQ(null)} />
          )}
          <div data-testid="conversation-list-sidebar" className="cs-list">
            {!!shown.pinned.length && <div data-testid="pinned-section-header" className="cs-sec">{tr("Đã ghim")}</div>}
            {rows(shown.pinned)}
            {!!shown.rest.length && <div data-testid="section-header" className="cs-sec">
              {showArch ? tr("Đã lưu trữ") : tr("Gần đây")}</div>}
            {rows(shown.rest)}
            {!shown.pinned.length && !shown.rest.length && (
              <div className="cs-empty">{q ? tr("Không có phiên nào khớp") : showArch ? tr("Chưa lưu trữ phiên nào")
                : tr("Chưa có phiên Code nào")}</div>
            )}
          </div>
          <div className="cs-side-foot">
            {(nArch > 0 || showArch) && (
              <button type="button" className="cs-foot-btn" aria-pressed={showArch}
                onClick={() => setShowArch(!showArch)}>
                <I.Archive size={15} />{showArch ? tr("Phiên đang dùng")
                  // Chữ và số là hai nút văn bản: bản dịch của Prism tra nguyên câu, có số đi kèm thì không khớp.
                  : <>{tr("Đã lưu trữ")}<span>({nArch})</span></>}</button>
            )}
            <button type="button" data-testid="settings-button" className="cs-foot-btn"
              aria-expanded={overlay === "settings"} onClick={openSettings}><I.Gear size={15} />
              {tr("Cài đặt")}</button>
          </div>
        </div>
        <div data-testid="sidebar-sash" className="cs-sash" aria-hidden />
        <div data-testid="aux-pane-split" className="cs-main">
          {/* Thân khung chính của chủ nhà (main-content-body): thanh đầu khung, hội thoại, tổng quan và khung
              workspace. */}
          <main data-testid="main-content-body" className="cs-mainbody"
            data-slim={work.width <= SLIM || undefined}>
          <header className="cs-head">
            {/* Nhóm trái như đầu khung của chủ nhà gốc (div > nút mở thanh bên, tên phiên, dự án), nhóm công cụ đứng
                cuối: Prism dời đúng hai nhóm này cùng cột chữ khi thu thanh bên. */}
            <div className="cs-head-lead">
              {(narrow || collapsed) && (
                <button type="button" className="cs-icon" data-testid="cs-open-side" aria-label={tr("Mở thanh bên")}
                  title={tr("Mở thanh bên")} onClick={showSide}><I.Panel size={16} /></button>
              )}
              <span data-testid="breadcrumb-segment" className="cs-crumb" data-notr={!!title || undefined}>
                {title ?? trc("Phiên mới", "codeSpace")}</span>
              <ProjectHeader git={w.git} available={w.status?.available !== false} reason={w.status?.reason}
                api={proj} ensureSid={ensureSid} say={say} onCloned={(g, id) => { w.setGitOf(id, g); w.open("files"); }}
                onBranch={(b) => {
                  const id = ensureSid();
                  gitOp(id, "branch", { name: b }).then((g) => {
                    w.setGitOf(id, g); say(tf("Đã chuyển sang nhánh {b}", { b }));
                  },
                    (e: unknown) => say((e as Error).message));
                }} />
            </div>
            <div data-testid="pane-titlebar-toolbar" className="agy-layout-vars cs-tools">
              <HeadMenu w={w} rail={railOn} onRail={toggleRail} git={w.git} proj={proj} />
              <PaneToggles w={w} />
              <button type="button" className="cs-icon" data-testid="toggle-overview-panel" aria-pressed={railOn}
                aria-label={tr("Tổng quan phiên")} title={tr("Tổng quan phiên")} onClick={toggleRail}>
                <I.PanelR size={16} /></button>
              {/* Tải hẳn trang chat: Prism đã đổi thuộc tính và kiểu của cả tài liệu, trang chat cần một tài liệu
                  sạch. */}
              <button type="button" className="cs-exit" data-testid="cs-exit" title={tr("Về khung chat của Synchro")}
                aria-label={tf("Thoát {name}", { name: codeSpaceName() })} onClick={() => location.assign("/")}>
                <I.Out size={15} /><span className="cs-exit-t">{tf("Thoát {name}", { name: codeSpaceName() })}</span>
              </button>
            </div>
          </header>
          {me?.verifyPending && <VerifyNote email={me.email} pending />}
          {w.status && !w.status.available && !wsNote && (
            <div className="agy-callout cs-wsnote" role="status" data-testid="cs-ws-note">
              <I.InfoCircle size={15} />
              <span className="cs-flex">{w.status.reason ?? tr("Workspace chưa sẵn sàng")}</span>
              <button type="button" className="cs-chip" onClick={w.refreshStatus}>{tr("Thử lại")}</button>
              <button type="button" className="cs-icon" aria-label={trc("Ẩn", "codeSpace")}
                title={trc("Ẩn", "codeSpace")}
                onClick={() => setWsNote(true)}><I.X size={14} /></button>
            </div>
          )}
          <div className="cs-work" ref={work.ref} data-max={(w.pane && w.max) || undefined}
            data-over={fills || undefined}
            data-ov={!railOn ? undefined : work.width < OV_BESIDE ? "float" : "side"}>
          <div data-testid="overview-panel-host" className="cs-stage">
            {s.path.length ? (
              <div data-testid="conversation-view" data-cascade-id={sid !== null ? cascadeOf(sid) : undefined}
                className="cs-conv">
                <TurnRail ids={s.path.map((n) => n.id)} scroller={scroller} />
                <div data-testid="autoscroll-viewport" className="cs-scroll" ref={scroller}>
                  <Thread s={s} sid={sid} say={say} kRef={kRef} onPanel={w.openPanel} onReview={review}
                    onQuote={(text, att) => setSeed({ text, atts: [att], n: Date.now() })} />
                </div>
                {/* Ô soạn phải là con đầu của dock: Prism dời đúng con đầu đó cùng cột chữ khi thu thanh bên. */}
                <div className="cs-dock">{composer(false)}<LiveBar c={ctx} />
                  <ScrollBottom scroller={scroller} /></div>
              </div>
            ) : (
              <div className="agy-home cs-home">
                {/* Cột giữa như trang chủ của replica: nhóm lời chào canh giữa, rồi ô soạn. Home Studio của Prism chèn
                    thẻ ngay sau home-greeting. Dấu nằm trong home-greeting với lớp home-greeting-mark để cỡ và màu
                    (Logo trong cài đặt của Prism) do style.css của Prism quyết. Chữ đặt thẳng trong h1 như replica: lớp
                    home-greeting-title đổi tiêu đề sang phông có chân, trái với phông của Levitate. */}
                <div className="cs-home-col" ref={home}>
                  <div className="cs-hello">
                    <h1 data-testid="home-greeting" className="cs-greet">
                      <svg className="home-greeting-mark" width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                        <path fill="currentColor" d={HELLO_MARK} /></svg>
                      {tr("Hôm nay bạn muốn xây gì?")}</h1>
                  </div>
                  {composer(true)}
                  <LiveBar c={ctx} />
                  <div className="cs-tips" ref={tips}>
                    {SUGGEST.map((x) => (
                      <button key={x.t} type="button" className="agy-tip-card cs-tip" data-testid="cs-suggest-card"
                        onClick={() => setSeed({ text: tr(x.q), n: Date.now() })}>
                        <b>{tr(x.t)}</b><span className="cs-muted">{tr(x.d)}</span></button>
                    ))}
                  </div>
                  <p className="cs-hint">
                    {macFolder ? tf("{name} làm việc trong {folder} trên máy Mac này: đọc, sửa tệp và chạy lệnh.",
                      { name: codeSpaceName(), folder: macFolder })
                      : tf("{name} làm việc trong workspace riêng của bạn: đọc, sửa tệp và chạy lệnh.",
                        { name: codeSpaceName() })}{" "}
                    {/* Prism thay chữ mờ của ô soạn (mặc định của nó) nên lời nhắc hai phím này nằm ở đây. */}
                    {tr("Gõ @ để chọn tệp, / để chọn lệnh.")}
                  </p>
                </div>
              </div>
            )}
          </div>
          {/* Prism biến khối div cha trực tiếp của overview-panel thành thẻ nổi của bảng tổng quan (nền, viền, cao
              theo nội dung): bọc riêng một lớp để Prism trang trí lớp này, không trang trí cả hàng chứa hội thoại. */}
          {railOn && (
            <div className="cs-ovw" data-testid="overview-panel-host-sibling">
              <Overview sid={sid} status={w.status} git={w.git} onGit={w.setGit} say={say} ctx={s.ctx}
                setCtx={s.setCtx} onFile={w.viewFile} onStatus={w.refreshStatus} onPane={w.open} /></div>
          )}
          <PaneHost w={w} sid={sid} say={say} onFix={autoFix} rail={railOn} />
          </div>
          <PlaceHost c={ctx} />
          </main>
        </div>
        {/* Nền mờ của ngăn kéo đứng cuối khung chia: Prism vẽ con đầu của sidebar-split thành thanh bên và con thứ hai
            thành vạch 1px, nên thanh bên và vạch phải giữ đúng hai chỗ đó. */}
        {narrow && drawer && <div className="cs-scrim" aria-hidden onClick={() => setDrawer(false)} />}
      </div>
      <ShipHost c={ctx} />
      {overlay === "settings" && (
        <SettingsDialog onClose={closeOverlay} say={say} nSessions={list.length} onClearAll={clearAll} />
      )}
      {overlay === "guide" && <Guide onClose={closeOverlay} />}
      {/* Gắn vào body: cs-root là một lớp xếp chồng riêng, thông báo nằm trong đó không nổi lên trên Prism Dock
          được. */}
      {prismErr && createPortal(
        <div className="agy-toast cs-toast" role="alert" data-cs-desk={desk ? "" : undefined}>
          {prismErr}
        </div>, document.body)}
      {msg && createPortal(<div className="agy-toast cs-toast" role="status" data-cs-desk={desk ? "" : undefined}>
        {msg}</div>, document.body)}
      {cover !== "gone" && (
        <div className="cs-cover" data-testid="cs-cover" data-off={cover === "off" || undefined} aria-hidden>
          <span>{tf("Đang mở {name}…", { name: codeSpaceName() })}</span></div>
      )}
    </div>
    </HostStore>
  );
}

/** Trang /code: vào vùng dữ liệu của tài khoản (gói khởi động dựng ở máy chủ) rồi mới vẽ, để danh sách phiên, model và
 *  cài đặt Code là của đúng tài khoản ngay lần vẽ đầu. */
export default function CodeSpace({ boot }: { boot: BootData }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!boot.user) return;
    setUserScope(boot.user.id);
    reloadPrefs();
    seedModels(boot.models);
    seedCaps(boot.caps);
    seedCodePrefs(boot.codePrefs);
    document.title = codeSpaceName();
    setReady(true);
  }, [boot]);
  if (!ready) return <div className="cs-root cs-boot" aria-busy />;
  return <IconSetContext value={LEVITATE_ICONS}><Space me={boot.user} /></IconSetContext>;
}
