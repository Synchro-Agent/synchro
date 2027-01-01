"use client";
// Bảng đoạn chat ở thanh bên (blueprint B2): tách khỏi home.tsx thành component memo. Tự đăng ký danh sách đoạn chat rút gọn
// (selectSideList: không có tin nhắn, dòng không đổi thì giữ đúng đối tượng), dự án và trạng thái menu (useSideUi), nên mẩu chữ đang chảy
// không làm nó vẽ lại. Prop là giá trị đơn từ Home cùng một ref hàm (hx: luôn là bản mới nhất của Home, đọc lúc bấm, không lúc vẽ).
// Chỉ phần danh sách (.chat-scroll): tấm thanh bên (aside.sidebar: logo, mục điều hướng, tài khoản), việc tự đóng
// ngăn kéo khi chọn mục và lớp phủ tối ở Home. Phiên code chỉ ở không gian lập trình riêng (/code, ui/codespace/),
// danh sách này chỉ có đoạn chat.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as I from "./icons";
import { tr, trc, useLangReady } from "./i18n";
import { Menu } from "./ui";
import { BulkBar, BulkCheck, bulkRow, useBulk, type BulkAct } from "./bulk";
import { Pager, usePage } from "./pager";
import { lazyView } from "./lazy";
import { usePref, type Project } from "./store";
import type { SpeechTool } from "../shared/speech/data";
import { usePlan as useSpeechPlan } from "./speech/plan";
import { allTags, cleanTags, hasTag, tagKey } from "./chattags";
import { AUTOPILOT_TAG, splitResult } from "../shared/autopilottag";
import { useInbox } from "./inboxcount";
import { TagFilter, TagPicker } from "./tagsui";
import { ChatListSkeleton } from "./skeleton";
import { useSyncFlag } from "./chatsync";
import { useClickAway } from "./clickaway";
import { countRender } from "./perfmark";
import { sameList, selectSideList, useChatState, useChatStore, useSideUi, type SideChat } from "./chatstore.client";
import type { View } from "./hometypes";

// Công cụ Speech dưới mục Speech: danh mục công cụ chỉ tải khi mở nhóm Speech.
const SpeechSideTools = lazyView(() => import("./speech/sidetools").then((m) => m.SpeechSideTools), null);
const ProjMenu = lazyView(() => import("./projects").then((m) => m.ProjMenu), null);

/** Số kết quả Autopilot mỗi trang: mục này đứng trên danh sách đoạn chat nên giữ ngắn. */
const MADE = 5;

/** Nhãn nhóm gập được của thanh bên (Đã ghim, Đoạn chat và tác vụ…), after: nút ở cuối nhãn. */
function SecHead({ open, toggle, label, after }: {
  open: boolean; toggle: () => void; label: ReactNode; after?: ReactNode;
}) {
  return (
    <div className="section-label sec-toggle">
      <button className="sec-btn" onClick={toggle}>
        <span>{label}</span><span className={`sec-chev ${open ? "open" : ""}`}><I.Chevron size={14} /></span>
      </button>
      {after}
    </div>
  );
}

/** Nhóm công cụ Speech gập dưới mục Speech (pref spOpen); tool: công cụ đang mở (null khi không ở Speech). */
export const SpeechFold = memo(function SpeechFold({ open, tool, pick }: {
  open: boolean; tool: SpeechTool | null; pick: (t: SpeechTool) => void;
}) {
  // Công cụ hiện theo gói ElevenLabs: chỉ quét khi nhóm đang mở hoặc đang ở Speech.
  const plan = useSpeechPlan(open || tool !== null);
  // Đã mở một lần thì giữ nội dung lúc gập lại, để nhóm co dần thay vì biến mất ngay.
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  // Lần mở đầu tiên phần mã các công cụ còn đang tải: nhóm chỉ trải ra khi các hàng đã có, không thì khung mở rỗng
  // rồi mười mấy hàng hiện ra cùng một khung hình, đẩy cả danh sách xuống.
  const [shown, setShown] = useState(false);
  const onShown = useCallback(() => setShown(true), []);
  return (
    <div className={`fold ${open && shown ? "open" : ""}`} inert={!open}>
      <div className="nav-sub" aria-label="Công cụ Speech">
        {seen && <SpeechSideTools plan={plan} tool={tool ?? "home"} pick={pick} onShown={onShown} />}
      </div>
    </div>
  );
});

/** Các thao tác của Home mà thanh bên gọi (lúc bấm). */
export type SideActs = {
  goNew: () => void; openSearch: () => void; setView: (v: View) => void; setCurProj: (id: number | null) => void;
  patchProj: (id: number, f: Partial<Project>) => void; setDelId: (id: number) => void; setDelProj: (id: number) => void; setEditProj: (id: number) => void;
  confirm: (gc: { title: string; text: string; ok: string; fn: () => void }) => void; say: (m: string) => void;
  /** Dừng câu trả lời đang chạy của đoạn chat id (xóa đoạn chat). */
  stop: (id: number) => void;
  /** Báo máy chủ đã xóa (chatsync forget). */
  forget: (ids: number[]) => void;
};

/** Danh sách thẻ của các đoạn chat (bỏ ẩn danh) — thanh bên và menu tiêu đề (Home) dùng chung. */
export function useTagsAll() {
  const list = useChatState(selectSideList, sameList);
  return useMemo(() => allTags(list), [list]);
}

type SideItem = { k: "chat"; c: SideChat };
// Hàng hiện lần lượt ở lần đầu danh sách có hàng (globals: 16ms một hàng, chậm nhất 160ms); sau khoảng này thì thôi.
const ROWS_IN_MS = 700;
// Đoạn chat vừa thêm hiện riêng một lần (row-new), lâu hơn hoạt ảnh một chút.
const ROW_NEW_MS = 600;

export const Sidebar = memo(function Sidebar({ view, cur, curProj, approvalChat, hx }: {
  view: View; cur: number | null; curProj: number | null;
  /** Đoạn chat có thẻ duyệt công cụ đang chờ (connector): nhãn "Cần bạn" dù lượt đó đã xong ở máy chủ hay chưa. */
  approvalChat: number | null;
  hx: React.RefObject<SideActs>;
}) {
  countRender("Sidebar");
  useLangReady();
  const all = useChatState(selectSideList, sameList);
  // Đoạn chat đã lưu trữ chỉ nằm ở nhóm của nó, cuối thanh bên.
  const visible = useMemo(() => all.filter((c) => !c.archived), [all]);
  const archived = useMemo(() => all.filter((c) => c.archived), [all]);
  const projects = useChatState((s) => s.projects);
  const noChats = useChatState((s) => !s.chats.length);
  // Thiết bị mới: danh sách đang về từ máy chủ (chưa lần nào hỏi được, không mất mạng) thì hiện dòng chờ.
  const listWait = useSyncFlag((st) => !st.at && !st.offline);
  const { setChats, setCur, togglePin, setChatTags, archiveChats } = useChatStore.getState();
  const { chatMenu, pickTag, pickProj, renaming, tagFilter } = useSideUi();
  const { setChatMenu, setPickTag, setPickProj, setRenaming, setTitleMenu, setTagFilter } = useSideUi.getState();
  const [pjClosed, setPjClosed] = usePref<Record<number, boolean>>("pjClosed", {});
  // Menu ⋮ (và khung Gắn thẻ thay vào chỗ nó) của hàng gần đáy danh sách mở lên trên: mở xuống thì bị đáy vùng cuộn cắt
  // và nằm dưới hàng tài khoản. Đo lúc bấm, khung Gắn thẻ cao nhất khoảng 300px.
  const [menuUp, setMenuUp] = useState(false);
  // Lật lên chỉ khi phía trên đủ chỗ: thiếu chỗ thì menu lật lên bị vùng cuộn cắt, chạm nhầm mục điều hướng. Mở xuống mà
  // thiếu chỗ thì còn cuộn tới được (hiệu ứng bên dưới).
  const opensUp = (b: HTMLElement) => {
    const box = b.closest(".chat-scroll")?.getBoundingClientRect(), r = b.getBoundingClientRect();
    if (!box) return false;
    const below = box.bottom - r.bottom;
    return below < 300 && r.top - box.top >= 330;
  };
  const [pinOpen, setPinOpen] = usePref("pinOpen", true);
  const [recentOpen, setRecentOpen] = usePref("recentOpen", true);
  const [madeOpen, setMadeOpen] = usePref("madeOpen", true);
  const results = useInbox((s) => s.results);
  const [archOpen, setArchOpen] = usePref("archOpen", false);
  const [sideProj, setSideProj] = useState<number | null>(null);
  const sideRef = useClickAway(() => setSideProj(null));
  // Điện thoại: mỗi mục 44px nên menu cao hơn chỗ còn lại ở cả hai phía, mục Xóa nằm khuất dưới hàng tài khoản. Cuộn
  // danh sách lên vừa đủ để thấy trọn menu (không quá mép trên của nó).
  useEffect(() => {
    if (chatMenu === null && sideProj === null) return;
    const id = requestAnimationFrame(() => {
      const menu = document.querySelector(".chat-scroll .menu:not(.out)"), box = menu?.closest(".chat-scroll");
      if (!menu || !box) return;
      const m = menu.getBoundingClientRect(), b = box.getBoundingClientRect();
      const by = Math.min(m.bottom + 24 - b.bottom, m.top - b.top);
      if (by > 0) box.scrollBy({ top: by });
    });
    return () => cancelAnimationFrame(id);
  }, [chatMenu, sideProj, pickTag, pickProj]);
  const x = () => hx.current!;
  const pickView = (v: View) => x().setView(v);
  const archive = (ids: number[], on: boolean) => {
    archiveChats(ids, on);
    // Đang mở đúng đoạn vừa cất: về trang chat mới, như khi xóa.
    if (on && view === "chat" && cur !== null && ids.includes(cur)) x().goNew();
    x().say(on ? tr("Đã lưu trữ đoạn chat") : tr("Đã đưa đoạn chat về danh sách"));
  };
  // Hàng hiện lần lượt chỉ ở lần đầu danh sách có hàng: lọc theo thẻ, chuyển trang, vẽ lại không chạy lại. Đoạn chat
  // mới xuất hiện về sau (vừa tạo, đồng bộ từ máy khác) hiện riêng một lần; đo trước khi vẽ để hàng mới không lóe lên
  // một khung hình rồi mới mờ đi.
  const has = visible.length > 0;
  const [rowsIn, setRowsIn] = useState(true);
  useEffect(() => {
    if (!has || !rowsIn) return;
    const t = setTimeout(() => setRowsIn(false), ROWS_IN_MS);
    return () => clearTimeout(t);
  }, [has, rowsIn]);
  const known = useRef<Set<number> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<number>>(() => new Set());
  useLayoutEffect(() => {
    if (!has) return;
    const ids = visible.map((c) => c.id), k = known.current;
    known.current = new Set(ids);
    const add = k && !rowsIn ? ids.filter((id) => !k.has(id)) : [];
    if (add.length) setFresh(new Set(add));
  }, [visible, has, rowsIn]);
  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => setFresh(new Set()), ROW_NEW_MS);
    return () => clearTimeout(t);
  }, [fresh]);
  // Thứ tự hàng trên toàn danh sách (qua các nhóm Đã ghim, dự án, gần đây) cho độ trễ khi hiện lần lượt.
  let order = 0;
  const rowCls = (id: number) => `chat-wrap${fresh.has(id) ? " row-new" : ""}`;
  const rowStyle = () => ({ "--i": order++ }) as React.CSSProperties;

  const tagsAll = useMemo(() => allTags(visible), [visible]);
  // Thẻ đang lọc không còn đoạn chat nào (vừa gỡ thẻ cuối): thôi lọc.
  const tagOn = tagFilter && tagsAll.some((t) => tagKey(t.tag) === tagKey(tagFilter)) ? tagFilter : null;
  // Chọn hàng loạt ở thanh bên: ghim, đưa vào dự án, xóa nhiều đoạn chat cùng lúc.
  const sideItems: SideItem[] = visible.map((c) => ({ k: "chat" as const, c }));
  const sb = useBulk(sideItems, (it) => `${it.k}:${it.c.id}`);
  // Thanh bên: danh sách dài chia trang gọn (20 đoạn chat / trang), không phải cuộn mãi.
  const pinPj = new Set(projects.filter((p) => p.pinned && !p.archived).map((p) => p.id));
  const pgArch = usePage(archived, 20);
  // Kết quả Autopilot có mục riêng, không lẫn với đoạn chat người dùng tự mở.
  const loose = visible.filter((c) => !c.pinned && !(c.project !== undefined && pinPj.has(c.project)));
  const isResult = (c: SideChat) => hasTag(c.tags, AUTOPILOT_TAG);
  const made = loose.filter(isResult), rest = loose.filter((c) => !isResult(c));
  const pgMade = usePage(made, MADE);
  const pgRest = usePage(rest, 20);
  // Đổi tên gọi từ thanh trên: ô sửa nằm ở hàng của đoạn chat, mà hàng đó có khi ở nhóm đang gập, trang khác hay bị lọc
  // thẻ che. Mở đúng chỗ, không thì bấm Đổi tên mà không thấy gì.
  useEffect(() => {
    const c = renaming === null ? undefined : all.find((y) => y.id === renaming);
    if (!c) return;
    if (tagFilter && (c.archived || !hasTag(c.tags, tagFilter))) setTagFilter(null);
    const at = (l: SideChat[], per = 20) => Math.floor(Math.max(0, l.findIndex((y) => y.id === c.id)) / per) + 1;
    if (c.archived) { sb.exit(); setArchOpen(true); pgArch.setPage(at(archived)); }
    else if (c.project !== undefined && pinPj.has(c.project)) {
      setPinOpen(true); setPjClosed({ ...pjClosed, [c.project]: false });
    } else if (c.pinned) setPinOpen(true);
    else if (isResult(c)) { setMadeOpen(true); pgMade.setPage(at(made, MADE)); }
    else { setRecentOpen(true); pgRest.setPage(at(rest)); }
  }, [renaming]); // eslint-disable-line react-hooks/exhaustive-deps
  const sidePager = (pg: { page: number; pages: number; from: number; to: number; total: number; setPage: (n: number) => void }) => <Pager compact page={pg.page} pages={pg.pages} from={pg.from} to={pg.to} total={pg.total} onPage={pg.setPage} />;
  const chatsOf = (l: SideItem[]) => l.map((it) => it.c);
  const sideActs: BulkAct<SideItem>[] = [
    { id: "pin", label: "Ghim", icon: <I.M icon="Pin" size={16} />, when: (l) => l.some((it) => !it.c.pinned), run: (l) => {
      const ids = new Set(chatsOf(l).map((c) => c.id)); setChats((cs) => cs.map((c) => (ids.has(c.id) ? { ...c, pinned: true } : c)));
      x().say(`Đã ghim ${l.length} mục`);
    } },
    { id: "unpin", label: "Bỏ ghim", icon: <I.M icon="PinOff" size={16} />, when: (l) => l.some((it) => it.c.pinned), run: (l) => {
      const ids = new Set(chatsOf(l).map((c) => c.id)); setChats((cs) => cs.map((c) => (ids.has(c.id) ? { ...c, pinned: false } : c)));
      x().say(`Đã bỏ ghim ${l.length} mục`);
    } },
    { id: "proj", label: "Thêm vào dự án", icon: <I.FolderPlus size={16} />, when: (l) => chatsOf(l).length > 0 && projects.some((p) => !p.archived),
      choices: () => projects.filter((p) => !p.archived).map((p) => ({ id: String(p.id), label: p.name })),
      run: (l, pid) => { const ids = new Set(chatsOf(l).map((c) => c.id)); const pr = projects.find((p) => String(p.id) === pid); if (!pr) return; setChats((cs) => cs.map((c) => (ids.has(c.id) ? { ...c, project: pr.id } : c))); x().say(`Đã thêm ${ids.size} đoạn chat vào "${pr.name}"`); } },
    { id: "unproj", label: "Gỡ khỏi dự án", icon: <I.Layers size={16} />, when: (l) => chatsOf(l).some((c) => c.project !== undefined), run: (l) => {
      const ids = new Set(chatsOf(l).map((c) => c.id)); setChats((cs) => cs.map((c) => (ids.has(c.id) ? { ...c, project: undefined } : c))); x().say("Đã gỡ khỏi dự án");
    } },
    { id: "arch", label: "Lưu trữ", icon: <I.Archive size={16} />, run: (l) => archive(chatsOf(l).map((c) => c.id), true) },
    { id: "del", label: "Xóa", icon: <I.Trash size={16} />, danger: true,
      confirm: (l) => ({
        title: `Xóa ${l.length} mục?`, ok: "Xóa",
        text: "Sẽ bị xóa khỏi mọi thiết bị, cùng với ghi chú trong Bộ não và liên kết chia sẻ. Không hoàn tác được.",
      }),
      run: (l) => {
        const ids = new Set(chatsOf(l).map((c) => c.id));
        if (ids.size) { const run = useChatStore.getState().running; for (const id of ids) if (run.has(id)) x().stop(id); setChats((cs) => cs.filter((c) => !ids.has(c.id))); x().forget([...ids]); if (cur !== null && ids.has(cur)) x().goNew(); }
        x().say(`Đã xóa ${l.length} mục`);
      } },
  ];

  const openProjs = projects.filter((p) => !p.archived);
  const row = (c: SideChat) => {
    const res = hasTag(c.tags, AUTOPILOT_TAG) ? splitResult(c.title) : null, unread = results.has(c.id);
    return (
    <div key={c.id} className={rowCls(c.id)} style={rowStyle()} {...bulkRow(sb, { k: "chat" as const, c })}>
      {renaming === c.id ? (
        <input className="field" autoFocus aria-label="Đổi tên" defaultValue={c.title} style={{ margin: 0, height: 32 }}
          onBlur={(e) => { const v = e.target.value.trim(); setChats((cs) => cs.map((y) => (y.id === c.id && v && v !== y.title ? { ...y, title: v, named: true } : y))); setRenaming(null); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key !== "Escape") return;
            // Bỏ sửa: trả lại tên cũ trước khi ô mất tiêu điểm, vì rời ô là lưu.
            e.stopPropagation();
            e.currentTarget.value = c.title;
            e.currentTarget.blur();
          }} />
      ) : (
        <button className={`chat-item ${view === "chat" && cur === c.id ? "active" : ""}`}
          aria-current={view === "chat" && cur === c.id ? "page" : undefined}
          onClick={() => { setCur(c.id); pickView("chat"); }}>
          {sb.on && <BulkCheck on={sb.has({ k: "chat" as const, c })} />}
          {unread && <i className="ct-new" role="img" aria-label={trc("Chưa đọc", "chuông")} />}
          <span key={c.title} className="ct-t" data-notr>{res?.name ?? c.title}</span>
          {res && !c.running && <time className="ct-at" data-notr>{res.at}</time>}
          {c.need || approvalChat === c.id
            ? <span className="ct-need" data-tip={tr("Đang chờ bạn duyệt")}>{tr("Cần bạn")}</span>
            : c.running && <span className="ct-run" role="img" aria-label={tr("Đang trả lời")}
              data-tip={tr("Đang trả lời")} />}
        </button>
      )}
      {!sb.on && <button className="dots" aria-label="Tùy chọn" aria-haspopup="menu" aria-expanded={chatMenu === c.id}
        onClick={(e) => {
          setMenuUp(opensUp(e.currentTarget)); setChatMenu(chatMenu === c.id ? null : c.id);
          setPickProj(false); setPickTag(false); setTitleMenu(false);
        }}><I.Dots size={16} /></button>}
        <Menu open={!!(chatMenu === c.id)} className={menuUp ? "up" : "down"}
          style={{ ...(menuUp ? { bottom: 34 } : { top: 34 }), right: 0, width: pickTag ? 240 : 220 }}>
          {pickTag ? (
            <TagPicker tags={cleanTags(c.tags)} all={tagsAll} onChange={(t) => setChatTags(c.id, t)} onBack={() => setPickTag(false)} />
          ) : !pickProj ? (
            <>
              <button className="menu-item" onClick={() => { togglePin(c.id); setChatMenu(null); }}>{c.pinned ? <I.M icon="PinOff" /> : <I.M icon="Pin" />}{c.pinned ? "Bỏ ghim" : "Ghim"}</button>
              <button className="menu-item" onClick={() => { setRenaming(c.id); setChatMenu(null); }}><I.Pencil />Đổi tên</button>
              <button className="menu-item" onClick={() => setPickTag(true)}><I.Icon name="Tag" />Gắn thẻ{c.tags?.length ? <span className="sc tag-n">{c.tags.length}</span> : <span className="sc"><I.ChevronR size={16} /></span>}</button>
              <button className="menu-item" onClick={() => (openProjs.length ? setPickProj(true) : (x().say("Hãy tạo dự án trước ở mục Dự án"), setChatMenu(null)))}><I.Layers />Thêm vào dự án<span className="sc"><I.ChevronR size={16} /></span></button>
              {c.project !== undefined && <button className="menu-item" onClick={() => { setChats((cs) => cs.map((y) => (y.id === c.id ? { ...y, project: undefined } : y))); setChatMenu(null); x().say("Đã gỡ khỏi dự án"); }}><I.Layers />Gỡ khỏi dự án</button>}
              <button className="menu-item" onClick={() => { setChatMenu(null); archive([c.id], !c.archived); }}>
                <I.Archive />{c.archived ? "Bỏ lưu trữ" : "Lưu trữ"}</button>
              <hr />
              <button className="menu-item del" onClick={() => { x().setDelId(c.id); setChatMenu(null); }}><I.Trash />Xóa</button>
            </>
          ) : (
            openProjs.map((pr) => (
              <button key={pr.id} className="menu-item" onClick={() => { setChats((cs) => cs.map((y) => (y.id === c.id ? { ...y, project: pr.id } : y))); x().say(`Đã thêm vào "${pr.name}"`); setChatMenu(null); setPickProj(false); }}><I.Layers />{pr.name}{c.project === pr.id && <span className="ck"><I.Check /></span>}</button>
            ))
          )}
        </Menu>
    </div>
    );
  };
  const pinProjs = projects.filter((p) => p.pinned && !p.archived);
  const pjIds = new Set(pinProjs.map((p) => p.id));
  const nested = (c: SideChat) => c.project !== undefined && pjIds.has(c.project);
  const projRow = (p: Project) => {
    const kids = visible.filter((c) => c.project === p.id);
    const open = !pjClosed[p.id];
    return (
      <div key={p.id}>
        <div className="chat-wrap" style={rowStyle()} ref={sideProj === p.id ? sideRef : undefined}>
          <button className={`chat-item pj-row ${view === "project" && curProj === p.id ? "active" : ""}`} onClick={() => { x().setCurProj(p.id); pickView("project"); }}>
            <span className="pj-ic"><I.Layers size={16} /></span>
            <span>{p.name}</span>
          </button>
          {/* Nút riêng đặt đè lên biểu tượng, không lồng trong nút của dòng: nút lồng nút thì bàn phím không tới được. */}
          <button className="pj-tg" aria-label={open ? "Thu gọn" : "Mở rộng"} aria-expanded={open} onClick={() => setPjClosed({ ...pjClosed, [p.id]: open })}><span className={`sec-chev ${open ? "open" : ""}`}><I.Chevron size={14} /></span></button>
          <button className="dots" aria-label="Tùy chọn" aria-haspopup="menu" aria-expanded={sideProj === p.id} onClick={() => setSideProj(sideProj === p.id ? null : p.id)}><I.Dots size={16} /></button>
          {sideProj === p.id && <ProjMenu p={p} open pin style={{ top: 34, right: 0, width: 240 }}
            onPin={() => { x().patchProj(p.id, { pinned: false }); setSideProj(null); }}
            onEdit={() => { setSideProj(null); x().setEditProj(p.id); }}
            onArchive={() => { x().patchProj(p.id, { archived: true }); setSideProj(null); if (view === "project" && curProj === p.id) pickView("projects"); x().say("Đã lưu trữ dự án"); }}
            onDelete={() => { setSideProj(null); x().setDelProj(p.id); }} />}
        </div>
        <div className={`fold ${open && kids.length ? "open" : ""}`}><div className="pj-kids">{kids.map(row)}</div></div>
      </div>
    );
  };
  const list = () => {
    const pinned = visible.filter((c) => c.pinned && !nested(c));
    if (tagOn) {
      const hit = visible.filter((c) => hasTag(c.tags, tagOn));
      return (
        <div className={`chat-scroll${rowsIn ? " rows-in" : ""}`}>
          <TagFilter all={tagsAll} cur={tagOn} onPick={setTagFilter} />
          <div className="section-label tag-sec"><span><span aria-hidden>#</span><span data-notr>{tagOn}</span> · {hit.length}</span><button className="icon-btn" onClick={() => setTagFilter(null)} aria-label="Bỏ lọc theo thẻ" data-tip="Bỏ lọc theo thẻ"><I.X size={14} /></button></div>
          <div className="chat-list">{hit.map(row)}</div>
        </div>
      );
    }
    return (
      <div className={`chat-scroll${rowsIn ? " rows-in" : ""}`}>
        <TagFilter all={tagsAll} cur={null} onPick={setTagFilter} />
        {(pinned.length > 0 || pinProjs.length > 0) && (
          <>
            <SecHead open={pinOpen} toggle={() => setPinOpen(!pinOpen)} label="Đã ghim" />
            <div className={`fold ${pinOpen ? "open" : ""}`}>
              <div className="chat-list">{pinProjs.map(projRow)}{pinned.map(row)}</div>
            </div>
          </>
        )}
        {made.length > 0 && (
          <>
            <SecHead open={madeOpen} toggle={() => setMadeOpen(!madeOpen)} label={tr("Kết quả Autopilot")} />
            <div className={`fold ${madeOpen ? "open" : ""}`}>
              <div>
                <div className="chat-list">{pgMade.items.map(row)}</div>
                {sidePager(pgMade)}
              </div>
            </div>
          </>
        )}
        <SecHead open={recentOpen} toggle={() => setRecentOpen(!recentOpen)} label="Đoạn chat và tác vụ"
          after={bulkBtn} />
        {/* Danh sách VÀ thanh phân trang nằm trong MỘT div là con duy nhất của .fold (như các khối .fold ở trên): .fold dùng grid-template-rows 0fr chỉ co được một hàng, để hai con thì khi gập, thanh phân trang "1-20/30" vẫn còn. */}
        <div className={`fold ${recentOpen ? "open" : ""}`}>
          <div>
            <div className="chat-list">
              {/* Thiết bị mới: danh sách đang về từ máy chủ thì hiện dòng chờ đúng cỡ, chưa nói "chưa có" khi chưa biết. */}
              {rest.length === 0 && (noChats && listWait
                ? <ChatListSkeleton />
                : <div className="muted side-empty">Chưa có đoạn chat nào</div>)}
              {pgRest.items.map(row)}
            </div>
            {sidePager(pgRest)}
          </div>
        </div>
        {archived.length > 0 && !sb.on && (
          <>
            <SecHead open={archOpen} toggle={() => setArchOpen(!archOpen)} label={tr("Đã lưu trữ")} />
            <div className={`fold ${archOpen ? "open" : ""}`}>
              <div>
                <div className="chat-list">{pgArch.items.map(row)}</div>
                {sidePager(pgArch)}
              </div>
            </div>
          </>
        )}
        <BulkBar b={sb} acts={sideActs} noun="mục" compact />
      </div>
    );
  };
  // Chọn hàng loạt: icon ở cuối nhãn nhóm (tìm kiếm là nút kính lúp ở đáy thanh bên và ⌘K, không lặp lại ở đây).
  const bulkLabel = sb.on ? "Xong" : "Chọn hàng loạt";
  const bulkBtn = sideItems.length > 0 && (
    <button className={`icon-btn bk-side${sb.on ? " on" : ""}`} style={{ width: 24, height: 24 }} aria-pressed={sb.on}
      aria-label={bulkLabel} data-tip={bulkLabel} onClick={() => (sb.on ? sb.exit() : sb.start())}>
      {sb.on ? <I.X size={14} /> : <I.ListChecks size={16} />}
    </button>
  );

  return list();
});
