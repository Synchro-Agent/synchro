"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Không gian lập trình Runo (/code): danh sách phiên Code, khung hội thoại với agent, ô soạn tin, Cài đặt (Prism Dock).
// Khung trang theo cấu trúc mà lớp áo Obsidian Prism nhận ra (data-testid của thanh bên, khung hội thoại, ô soạn tin);
// dữ liệu và việc chạy là của Synchro Code (ui/codespace/session.ts). Đoạn chat của Synchro không xuất hiện ở đây.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { AUTO, seedModels } from "../models";
import { seedCaps } from "../capsclient";
import {
  deleteServerSession, listServerSessions, patchServerSession, pushSession, seedCodePrefs, useCodePrefs,
} from "../codesync";
import { setActiveModel } from "../llm";
import { reloadPrefs, usePref } from "../store";
import { ls, setUserScope } from "../userscope";
import { useDesk } from "../desktop/bridge";
import { DeskRow } from "../desktop/deskrow";
import type { CodeItem } from "../hometypes";
import type { BootData } from "../../server/bootdata";
import { CodeMark, codeSpaceName } from "./mark";
import { Composer } from "./composer";
import { Thread } from "./thread";
import type { Att } from "./compose";
import { useCodeSession, type Meta } from "./session";
import { THEMES, bootPrism, prismSync, prismTheme, setDiffSession, setPrismTheme, type PrismTheme } from "./prism";

const PRISM_SRC = "https://github.com/RMvdesi/obsidian-prism";
// Ba gợi ý ở màn phiên mới: bấm thì điền sẵn câu vào ô soạn (chưa gửi), như khung Code cũ.
const SUGGEST = [
  { t: "Sửa lỗi đăng nhập", d: "Viết hàm login có xử lý lỗi", q: "Viết hàm login bằng TypeScript gọi /api/login" },
  { t: "Dựng trang demo HTML", d: "Có nút bấm, chạy thử được ngay", q: "Tạo demo html có nút bấm để chạy thử" },
  { t: "Lập kế hoạch kiến trúc", d: "Chia module, luồng dữ liệu",
    q: "Lập kế hoạch kiến trúc cho app quản lý công việc" },
];
const LEGAL = ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"];
const NARROW = "(max-width: 860px)";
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
const hashSid = () => { const m = /^#s=(\d+)$/.exec(location.hash); return m ? Number(m[1]) : null; };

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

function Row({ c, cur, open, patch, remove }: {
  c: CodeItem; cur: boolean; open: (id: number) => void; patch: (id: number, p: Partial<CodeItem>) => void;
  remove: (id: number) => void;
}) {
  const [sure, setSure] = useState(false);
  return (
    <div data-testid="conversation-row-sidebar" data-selected={cur} data-state={c.state ?? undefined} role="button"
      tabIndex={0} className="cs-row" title={c.reason ?? c.title} onClick={() => open(c.id)}
      onKeyDown={(e) => e.key === "Enter" && open(c.id)} onMouseLeave={() => setSure(false)}>
      {c.running && <span data-testid="status-loading-spinner" className="cs-spin" aria-label={tr("Đang chạy")} />}
      {!c.running && c.state === "blocked" && <span className="cs-dot" aria-label={tr("Cần bạn")} />}
      <span className="cs-row-t" data-notr>{c.title}</span>
      <span className="agy-row-actions cs-row-acts" onClick={(e) => e.stopPropagation()}>
        <button type="button" data-testid="conversation-pin-button" aria-label={c.pinned ? tr("Bỏ ghim") : tr("Ghim")}
          title={c.pinned ? tr("Bỏ ghim") : tr("Ghim")} onClick={() => patch(c.id, { pinned: !c.pinned })}>
          {c.pinned ? <I.PinOff size={14} /> : <I.Pin size={14} />}</button>
        <button type="button" data-testid="conversation-archive-button"
          aria-label={c.archived ? tr("Bỏ lưu trữ") : tr("Lưu trữ")}
          title={c.archived ? tr("Bỏ lưu trữ") : tr("Lưu trữ")}
          onClick={() => patch(c.id, { archived: !c.archived })}><I.Archive size={14} /></button>
        {c.archived && (
          <button type="button" className={sure ? "cs-danger" : ""}
            aria-label={sure ? tr("Bấm lần nữa để xóa hẳn") : tr("Xóa")}
            title={sure ? tr("Bấm lần nữa để xóa hẳn") : tr("Xóa")}
            onClick={() => (sure ? remove(c.id) : setSure(true))}><I.Trash size={14} /></button>
        )}
      </span>
    </div>
  );
}

// Cài đặt của Runo. Ghi công Obsidian Prism (GPL-3.0) chỉ ở đây, sau dòng "Giấy phép & ghi công" của mục Giao diện.
function About({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useState<PrismTheme>(prismTheme);
  const [credit, setCredit] = useState(false);
  const openDock = () => {
    onClose();
    const b = document.querySelector<HTMLElement>('[data-testid="pane-titlebar-toolbar"] [aria-label*="Prism Dock"]');
    if (b) b.click(); else console.warn("[code-space] chưa thấy nút Prism Dock");
  };
  return (
    <div className="cs-about" role="dialog" aria-label={tr("Cài đặt")}>
      <div className="cs-about-h"><CodeMark size={22} /><b data-notr>{codeSpaceName()}</b></div>
      <div className="cs-about-sec">
        <div className="cs-mgroup-h">{trc("Giao diện", "codeSpace")}</div>
        <div className="cs-themes" role="radiogroup" aria-label={trc("Giao diện", "codeSpace")}>
          {THEMES.map((t) => (
            <button key={t.k} type="button" role="radio" aria-checked={theme === t.k} data-theme-k={t.k}
              onClick={() => { setPrismTheme(t.k); setTheme(t.k); }}>
              <span className={`cs-sw cs-sw-${t.k}`} aria-hidden /><span data-notr>{t.label}</span></button>
          ))}
        </div>
        <button type="button" className="cs-link-btn" onClick={openDock}>
          {tr("Mở Prism Dock (mọi cài đặt giao diện)")}
        </button>
        <button type="button" className="cs-credit-row" aria-expanded={credit} data-testid="cs-credit-row"
          onClick={() => setCredit(!credit)}>
          <span>{tr("Giấy phép & ghi công")}</span><I.ChevronR size={13} />
        </button>
        {credit && (
          <div className="cs-credit" data-testid="cs-credit">
            <p>{tr("Giao diện của Runo dùng Obsidian Prism của RMvdesi, giấy phép GPL-3.0, không chỉnh sửa.")}</p>
            <p>{tr("Cùng các dự án gốc mà Prism ghi công trong NOTICE và THIRD_PARTY_NOTICES.md.")}</p>
            <p data-notr>Obsidian Prism · RMvdesi · <a href={PRISM_SRC} target="_blank" rel="noreferrer">{PRISM_SRC}</a>
              {" "}· GPL-3.0</p>
            <p className="cs-legal">
              {LEGAL.map((f) => (
                <a key={f} href={`/code-space/prism/${f}`} target="_blank" rel="noreferrer" data-notr>{f}</a>
              ))}
              <a href="/code-space/README.md" target="_blank" rel="noreferrer" data-notr>README.md</a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Space() {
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
  const [about, setAbout] = useState(false);
  const desk = useDesk();
  const [prismErr, setPrismErr] = useState(false);
  useEffect(() => {
    bootPrism().catch((e: unknown) => { console.error("[code-space] Prism", e); setPrismErr(true); });
  }, []);
  // Mã màu của Synchro (khối code, bảng) theo nền sáng / tối của giao diện Prism đang dùng.
  useEffect(() => {
    const h = document.documentElement;
    const mirror = () => {
      const t = h.getAttribute("data-ag-cs-theme");
      if (t === "light" || t === "dark") h.dataset.theme = t;
    };
    mirror();
    const mo = new MutationObserver(mirror);
    mo.observe(h, { attributes: true, attributeFilter: ["data-ag-cs-theme"] });
    return () => mo.disconnect();
  }, []);
  useEffect(() => {
    setDiffSession(sid);
    history.replaceState(null, "", sid === null ? location.pathname : `#s=${sid}`);
  }, [sid]);
  useEffect(() => {
    const f = () => setSid(hashSid());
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
    setList((l) => (l.some((x) => x.id === id) ? l : [{ id, title, upd: Date.now() }, ...l]));
    setSid(id);
  }, [setList]);
  const s = useCodeSession({ sid, model, say, onCreate, onMeta });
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
  // Lớp áo vẽ lại khi khung đổi (lượt mới, chữ chảy, menu mở).
  const raf = useRef(0);
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(prismSync);
  });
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
  const composer = (home: boolean) => (
    <Composer s={s} model={model} setModel={setModel} bypass={bypass} say={say} home={home}
      seed={seed} onSeeded={() => setSeed(undefined)} onModK={() => kRef.current?.() ?? false}
      onNew={() => { go(null); say(tr("Đã tạo phiên mới")); }} />
  );
  // Bám đáy: đo "đang ở đáy" lúc người dùng cuộn (không phải sau khi nội dung mới đã làm khung cao thêm, lúc đó thẻ
  // duyệt hay đầu ra dài đã đẩy đáy đi xa), rồi mỗi lần cột hội thoại đổi chiều cao thì kéo xuống nếu vẫn đang bám.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const hasPath = s.path.length > 0;
  useEffect(() => {
    const el = scroller.current;
    const col = el?.firstElementChild;
    if (!el || !col) return;
    stick.current = true;
    el.scrollTop = el.scrollHeight;
    const onScroll = () => { stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
    const ro = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; });
    el.addEventListener("scroll", onScroll, { passive: true });
    ro.observe(col);
    return () => { el.removeEventListener("scroll", onScroll); ro.disconnect(); };
  }, [sid, hasPath]);
  // Gửi lượt mới thì luôn về đáy để thấy câu vừa gửi.
  useEffect(() => { stick.current = true; }, [s.path.length]);
  const rows = (cs: CodeItem[]) => cs.map((c) => (
    <Row key={c.id} c={c} cur={c.id === sid} open={go} patch={patch} remove={remove} />
  ));
  return (
    <div className="cs-root" data-cs-desk={desk ? "" : undefined}>
      {desk && <DeskRow />}
      <div data-testid="sidebar-split" className="agy-shell cs-split"
        data-collapsed={(!narrow && collapsed) || undefined} data-narrow={narrow || undefined}
        data-drawer={(narrow && drawer) || undefined}>
        {narrow && drawer && <div className="cs-scrim" aria-hidden onClick={() => setDrawer(false)} />}
        <div className="cs-side">
          <div className="cs-side-top">
            {/* Không mang data-testid ô biểu tượng của ứng dụng gốc: Prism thay hình trong ô đó bằng hình của Prism,
                còn đây là biểu tượng của Runo. */}
            <button type="button" className="cs-brand" onClick={() => go(null)} aria-label={tr("Phiên mới")}>
              <CodeMark size={20} /><span className="cs-name" data-notr>{codeSpaceName()}</span></button>
            <span className="cs-flex" />
            <button type="button" data-testid="sidebar-search-button" className="cs-icon"
              aria-label={trc("Tìm phiên", "codeSpace")} title={trc("Tìm phiên", "codeSpace")}
              onClick={() => setQ(q === null ? "" : null)}><I.Search size={16} /></button>
            <button type="button" data-testid="sidebar-toggle" className="cs-icon" aria-label={tr("Thu gọn thanh bên")}
              title={tr("Thu gọn thanh bên")} onClick={hideSide}><I.Panel size={16} /></button>
          </div>
          <nav data-testid="sidebar-navigation-items" className="cs-nav">
            <button type="button" data-testid="new-conversation-button" className="cs-new" onClick={() => go(null)}>
              <I.Plus size={15} />{tr("Phiên mới")}</button>
          </nav>
          {q !== null && (
            <input className="cs-search agy-fastpick" autoFocus value={q} placeholder={trc("Tìm phiên…", "codeSpace")}
              aria-label={trc("Tìm phiên", "codeSpace")} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQ(null)} />
          )}
          <div data-testid="conversation-list-sidebar" className="cs-list">
            {!!shown.pinned.length && <div data-testid="pinned-section-header" className="cs-sec">{tr("Đã ghim")}</div>}
            {rows(shown.pinned)}
            {!!shown.pinned.length && !!shown.rest.length && <div data-testid="section-header" className="cs-sec">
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
                <I.Archive size={15} />{showArch ? tr("Phiên đang dùng") : `${tr("Đã lưu trữ")} (${nArch})`}</button>
            )}
            <button type="button" data-testid="settings-button" className="cs-foot-btn" aria-expanded={about}
              onClick={() => setAbout(!about)}><I.Gear size={15} />{tr("Cài đặt")}</button>
            {about && <About onClose={() => setAbout(false)} />}
          </div>
        </div>
        <div data-testid="sidebar-sash" className="cs-sash" aria-hidden />
        <div data-testid="aux-pane-split" className="cs-main">
          <header className="cs-head">
            {(narrow || collapsed) && (
              <button type="button" className="cs-icon" data-testid="cs-open-side" aria-label={tr("Mở thanh bên")}
                title={tr("Mở thanh bên")} onClick={showSide}><I.Panel size={16} /></button>
            )}
            <span data-testid="breadcrumb-segment" className="cs-crumb" data-notr={!!title || undefined}>
              {title ?? tr("Phiên mới")}</span>
            <div data-testid="pane-titlebar-toolbar" className="agy-layout-vars cs-tools">
              {/* Tải hẳn trang chat: Prism đã đổi thuộc tính và kiểu của cả tài liệu, trang chat cần một tài liệu
                  sạch. */}
              <button type="button" className="cs-exit" data-testid="cs-exit" title={tr("Về khung chat của Synchro")}
                onClick={() => location.assign("/")}><I.Out size={15} />
                {tf("Thoát {name}", { name: codeSpaceName() })}</button>
            </div>
          </header>
          <div data-testid="overview-panel-host" className="cs-stage">
            {s.path.length ? (
              <div data-testid="conversation-view" data-cascade-id={sid ?? undefined} className="cs-conv">
                <div data-testid="autoscroll-viewport" className="cs-scroll" ref={scroller}>
                  <Thread s={s} sid={sid} say={say} kRef={kRef}
                    onQuote={(text, att) => setSeed({ text, atts: [att], n: Date.now() })} />
                </div>
                <div className="cs-dock">{composer(false)}</div>
              </div>
            ) : (
              <div className="agy-home cs-home">
                <h1 data-testid="home-greeting" className="cs-greet">
                  <CodeMark size={30} />
                  <span className="home-greeting-title">{tr("Hôm nay bạn muốn xây gì?")}</span></h1>
                {composer(true)}
                <div className="cs-tips">
                  {SUGGEST.map((x) => (
                    <button key={x.t} type="button" className="agy-tip-card cs-tip" data-testid="cs-suggest-card"
                      onClick={() => setSeed({ text: tr(x.q), n: Date.now() })}>
                      <b>{tr(x.t)}</b><span className="cs-muted">{tr(x.d)}</span></button>
                  ))}
                </div>
                <p className="cs-hint">
                  {tf("{name} làm việc trong workspace riêng của bạn: đọc, sửa tệp và chạy lệnh.",
                    { name: codeSpaceName() })}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      {prismErr && (
        <div className="cs-toast" role="alert">{tr("Không tải được giao diện Prism. Khung Code vẫn dùng được.")}</div>
      )}
      {msg && <div className="cs-toast" role="status">{msg}</div>}
    </div>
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
  return ready ? <Space /> : <div className="cs-root cs-boot" aria-busy />;
}
