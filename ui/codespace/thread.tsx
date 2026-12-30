"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Luồng hội thoại của một phiên Levitate: tin của người dùng (tệp, ảnh, đoạn dán đã gửi; sửa thành nhánh mới; chuyển
// nhánh ‹ 1/2 ›), câu trả lời của agent (ui/codespace/turn.tsx) với nút chép / thử lại, bôi chọn trong code block để
// hỏi giải thích, báo lỗi dòng hay viết lại tại chỗ (Inline Edit, ⌘K), luồng dài thì hiện dần lượt cũ. Alt+↑/↓ để
// Prism nhảy giữa các lượt như ở cửa sổ chủ nhà gốc; chủ nhà không bắt phím đó. Cấu trúc theo data-testid của khung
// hội thoại gốc (user-input-step, user-message-actions, cascade-system-message-toolbar, agy-selection-pill,
// agy-floating-composer-pill…) để Prism trang trí như của chính nó.
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import { unredact } from "../devtools";
import { docText, getBlob, hasBlob, LINES_RE, useFileStatus } from "../filestate";
import type { DevCtx } from "../md";
import { AgentTurn } from "./turn";
import { Dialog, TextViewer } from "./attach";
import { blocksOf, inlineEdit, PAGE_TURNS, quoteAtt, QUOTE_ASK, type Att, type Sent } from "./compose";
import { PickChips } from "./powers/pickui";
import type { CNode, CodeSession } from "./session";
import { openShare } from "./ship/open";
import type { AcceptOpts } from "./solid/accept";

type Say = (m: string) => void;
const IMG = /\.(png|jpe?g|gif|webp|avif)$/i;
const copy = (t: string, say: Say, done: string) => {
  void navigator.clipboard?.writeText(t).then(() => say(done), (e: unknown) => {
    console.warn("[code-space] không chép được", e);
    say(tr("Không sao chép được"));
  });
};

/** Tệp / ảnh đã gửi kèm một tin: ảnh hiện thu nhỏ (sau khi tải lại thì lấy từ máy chủ theo mã tệp), tệp khác là thẻ
 *  tên + số dòng / số tệp. Bấm để xem. */
function SentFile({ f, onOpen }: { f: Sent; onOpen: (f: Sent, thumb?: string) => void }) {
  const st = useFileStatus(f.name);
  const img = !f.folder && IMG.test(f.name);
  const thumb = st?.thumb ?? (img && f.id ? `/api/files/thumb?id=${f.id}` : undefined);
  if (img && thumb) {
    return (
      <button type="button" className="cs-sent-img" aria-label={f.name} onClick={() => onOpen(f, thumb)}>
        <img src={thumb} alt="" draggable={false} /></button>
    );
  }
  const n = f.count ?? st?.count;
  const sub = f.folder ? (n !== undefined ? tf("{n} tệp", { n }) : "")
    : st?.lines ? tf("{n} dòng", { n: st.lines }) : "";
  return (
    <button type="button" data-testid="user-message-document-chip" className="cs-att cs-att-open"
      onClick={() => onOpen(f)} title={f.name}>
      {f.folder ? <I.Folder size={15} /> : <I.File size={15} />}
      <span className="cs-att-n" data-notr>{f.name}</span>
      {sub && <span className="cs-muted cs-att-s">{sub}</span>}
    </button>
  );
}

/** Xem lại tệp đã gửi: ảnh cỡ lớn, tệp chữ thì nội dung; tệp còn bản gốc trong trình duyệt thì tải về được. Levitate
 * tải
 *  tệp nguyên bản vào workspace nên máy chủ không trả bản xem trước: tệp chữ thì đọc từ bản gốc còn giữ trong trang. */
function FileViewer({ f, thumb, onClose }: { f: Sent; thumb?: string; onClose: () => void }) {
  const [text, setText] = useState(docText(f.name) ?? "");
  useEffect(() => {
    const b = getBlob(f.name);
    if (text || !b || !LINES_RE.test(f.name) || b.size > 2 * 1048576) return;
    let live = true;
    b.text().then((t) => { if (live) setText(t); }, (e: unknown) => {
      console.warn("[code-space] không đọc được tệp đã gửi", e);
    });
    return () => { live = false; };
  }, [f.name, text]);
  const [url, setUrl] = useState(thumb ?? "");
  useEffect(() => {
    const b = getBlob(f.name);
    if (thumb || !b || !b.type.startsWith("image/")) return;
    const u = URL.createObjectURL(b);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [f.name, thumb]);
  const download = () => {
    const b = getBlob(f.name) ?? new Blob([text], { type: "text/plain" });
    const u = URL.createObjectURL(b);
    const a = document.createElement("a"); a.href = u; a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 500);
  };
  return (
    <Dialog label={f.name} onClose={onClose} wide>
      {url ? <img src={url} alt={f.name} className="cs-viewer-img" />
        : text ? <pre className="cs-trace" data-notr>{text}</pre>
          : <p className="cs-muted">{tr("Không có bản xem trước cho loại tệp này.")}</p>}
      {(hasBlob(f.name) || !!text) && (
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" onClick={download}><I.Download size={14} />{tr("Tải về")}</button>
        </div>
      )}
    </Dialog>
  );
}

function UserStep({ n, s, say, onView }: {
  n: CNode; s: CodeSession; say: Say; onView: (v: { att?: Att; file?: Sent; thumb?: string }) => void;
}) {
  const [edit, setEdit] = useState<string | null>(null);
  const sibs = s.kids(n.parent);
  const si = sibs.findIndex((x) => x.id === n.id);
  const imgs = (n.files ?? []).filter((f) => !f.folder && IMG.test(f.name));
  const docs = (n.files ?? []).filter((f) => !imgs.includes(f));
  const open = (file: Sent, thumb?: string) => onView({ file, thumb });
  const submit = () => { if (edit !== null && s.branch(n, edit)) setEdit(null); };
  return (
    <div data-testid="user-input-step" className="cs-user">
      <div data-testid="user-message" className="cs-user-in">
        {!!imgs.length && (
          <div data-testid="user-message-media-scroll" className="cs-sent">
            {imgs.map((f) => <SentFile key={f.name} f={f} onOpen={open} />)}</div>
        )}
        {(!!docs.length || !!n.atts.length) && (
          <div className="cs-sent">
            {docs.map((f) => <SentFile key={f.name} f={f} onOpen={open} />)}
            {n.atts.map((a, k) => (
              <button key={k} type="button" data-testid="user-message-document-chip" className="cs-att cs-att-open"
                data-kind={a.k} onClick={() => onView({ att: a })}>
                {a.k === "error" ? <I.Alert size={14} /> : <I.Code size={14} />}
                <span className="cs-att-n">{a.name}</span></button>
            ))}
          </div>
        )}
        {!!n.picks?.length && <PickChips picks={n.picks} />}
        {edit !== null ? (
          <div className="agy-user-bubble-frame cs-edit" data-testid="cs-edit">
            <textarea autoFocus className="agy-textarea cs-ta" aria-label={tr("Sửa tin nhắn")} value={edit}
              rows={Math.min(8, edit.split("\n").length + 1)} onChange={(e) => setEdit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
                if (e.key === "Escape") setEdit(null);
              }} />
            <div className="cs-edit-r">
              <span className="cs-muted">{tr("Gửi lại sẽ tạo nhánh mới, bản cũ vẫn được giữ.")}</span>
              <button type="button" className="cs-chip" onClick={() => setEdit(null)}>{tr("Hủy")}</button>
              <button type="button" className="cs-chip" data-primary data-testid="cs-edit-send"
                disabled={!edit.trim() || s.busy} onClick={submit}>{tr("Gửi nhánh mới")}</button>
            </div>
          </div>
        ) : (
          <div data-testid="user-message-bubble" className="agy-user-bubble">
            <div data-testid="user-message-content" data-notr>{unredact(n.user)}</div>
          </div>
        )}
        {edit === null && (
          <div data-testid="user-message-actions" className="cs-acts">
            {sibs.length > 1 && (
              <span className="cs-pager" data-testid="cs-branch-pager">
                <button type="button" className="cs-icon" disabled={si <= 0} aria-label={tr("Nhánh trước")}
                  onClick={() => s.pickBranch(n.parent, sibs[si - 1].id)}><I.ChevronL size={13} /></button>
                <span data-notr>{si + 1}/{sibs.length}</span>
                <button type="button" className="cs-icon" disabled={si >= sibs.length - 1} aria-label={tr("Nhánh sau")}
                  onClick={() => s.pickBranch(n.parent, sibs[si + 1].id)}><I.ChevronR size={13} /></button>
              </span>
            )}
            <button type="button" className="cs-icon" aria-label={tr("Sao chép")} title={tr("Sao chép")}
              onClick={() => copy(unredact(n.user), say, tr("Đã sao chép"))}><I.Copy size={14} /></button>
            {!s.busy && (
              <button type="button" className="cs-icon" data-testid="cs-edit-button" aria-label={tr("Sửa và rẽ nhánh")}
                title={tr("Sửa và rẽ nhánh")} onClick={() => setEdit(unredact(n.user))}><I.Pencil size={14} /></button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Dải chấm lượt hỏi ở mép trái khung hội thoại (conversation-navigator của cửa sổ chủ nhà gốc): mỗi lượt một nút
 *  conversation-navigator-turn có chấm span bên trong (style.css của Prism tô chấm đó), nhãn "Lượt i/N" (Prism đọc
 *  số lượt từ nhãn), data-active ở lượt đang đọc. Bấm chấm thì cuộn tới lượt; rê chuột lên dải thì Prism mở mục lục
 *  câu hỏi của nó. Phải là con đầu của conversation-view (Prism dời dải này cùng cột chữ khi thu thanh bên). */
export function TurnRail({ ids, scroller }: { ids: number[]; scroller: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState(ids.length - 1);
  const key = ids.join(",");
  useEffect(() => {
    const vp = scroller.current;
    if (!vp) return;
    let raf = 0;
    // Lượt đang đọc: lượt cuối có đầu nằm trên 35% chiều cao khung (cùng mốc Prism dùng khi không có chấm).
    const read = () => {
      raf = 0;
      const top = vp.getBoundingClientRect().top + vp.clientHeight * 0.35;
      let k = 0;
      ids.forEach((id, i) => {
        const el = document.getElementById("cs-n" + id);
        if (el && el.getBoundingClientRect().top <= top) k = i;
      });
      setAt(vp.scrollHeight - vp.scrollTop - vp.clientHeight < 4 ? ids.length - 1 : k);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    vp.addEventListener("scroll", on, { passive: true });
    return () => { vp.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [key, scroller]); // eslint-disable-line react-hooks/exhaustive-deps -- ids đổi khi key đổi
  const go = (id: number) => {
    const el = document.getElementById("cs-n" + id);
    if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
    // Lượt cũ chưa hiện (luồng dài mới hiện phần cuối): về đầu luồng, nơi có nút xem tin cũ hơn.
    else scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
  };
  // ⌥↑ / ⌥↓: sang lượt trước / lượt sau. Đang gõ dở thì phím này là của ô chữ (nhảy theo đoạn).
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !/^Arrow(Up|Down)$/.test(e.key) || ids.length < 2) return;
    const t = e.target as HTMLElement;
    const typed = t.isContentEditable ? t.textContent : (t as HTMLInputElement).value;
    if (typed || t.closest?.("[role=dialog], [role=menu], .xterm")) return;
    // Đang đọc giữa một lượt thì ⌥↑ về đầu chính lượt đó trước.
    const vp = scroller.current!, cur = document.getElementById("cs-n" + ids[Math.min(at, ids.length - 1)]);
    const inside = !!cur && cur.getBoundingClientRect().top < vp.getBoundingClientRect().top - 4;
    const next = e.key === "ArrowDown" ? at + 1 : inside ? at : at - 1;
    e.preventDefault();
    if (ids[next] !== undefined) go(ids[next]);
    else if (e.key === "ArrowDown") vp.scrollTo({ top: vp.scrollHeight, behavior: "smooth" });
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  if (ids.length < 2) return null;
  return (
    <nav data-testid="conversation-navigator" className="cs-rail absolute" aria-label={tr("Các lượt hỏi")}>
      {ids.map((id, i) => (
        <button key={id} type="button" data-testid="conversation-navigator-turn" data-turn-index={i + 1}
          data-active={i === Math.min(at, ids.length - 1)}
          aria-label={tf("Lượt {i}/{n}", { i: i + 1, n: ids.length })} onClick={() => go(id)}><span /></button>
      ))}
    </nav>
  );
}

/** Nút về cuối hội thoại của chủ nhà gốc (.agy-scroll-bottom): chỉ hiện khi đang đọc phía trên đáy. Bấm thì về đáy
 *  ngay; Prism bắt cú bấm này để lướt nhanh xuống theo cài đặt chuyển động của nó. */
export function ScrollBottom({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const vp = scroller.current;
    const col = vp?.firstElementChild;
    if (!vp) return;
    const read = () => setAway(vp.scrollHeight - vp.scrollTop - vp.clientHeight > 160);
    read();
    vp.addEventListener("scroll", read, { passive: true });
    const ro = new ResizeObserver(read);
    if (col) ro.observe(col);
    return () => { vp.removeEventListener("scroll", read); ro.disconnect(); };
  }, [scroller]);
  if (!away) return null;
  return (
    <button type="button" className="agy-scroll-bottom cs-to-end" title={tr("Về cuối hội thoại")}
      aria-label={tr("Về cuối hội thoại")}
      onClick={() => { const vp = scroller.current; if (vp) vp.scrollTop = vp.scrollHeight; }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="7 7 12 12 17 7" /><polyline points="7 13 12 18 17 13" />
      </svg>
    </button>
  );
}

type Sel = { x: number; y: number; bottom: number; text: string; full: string };
/** Đoạn đang bôi chọn trong một code block của luồng (null nếu không có). */
function codeSelection(col: HTMLElement | null): Sel | null {
  const s = getSelection();
  const text = s?.toString() ?? "";
  if (!s || s.isCollapsed || !text.trim() || !col) return null;
  const node = s.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  // Thân khối code (thẻ code kiểu chủ nhà gốc: pre[data-cb] > thẻ > đầu + .ag-code-body), không lấy chữ ở đầu thẻ.
  const pre = el?.closest("[data-cb] .ag-code-body");
  if (!pre || !col.contains(pre)) return null;
  const r = s.getRangeAt(0).getBoundingClientRect();
  return {
    x: r.left + r.width / 2, y: r.top, bottom: r.bottom, text: text.replace(/\n$/, ""), full: pre.textContent ?? "",
  };
}
export function Thread({ s, sid, say, kRef, onQuote, onPanel, onReview }: {
  s: CodeSession; sid: number | null; say: Say;
  /** Mở một code block trong khung soạn / chạy thử bên phải (run: mở thẳng thẻ Xem trước / Chạy). */
  onPanel?: DevCtx["onPanel"];
  /** Mở một tệp đã đổi ở khung Tệp, chế độ so sánh. */
  onReview?: (path: string, node?: number) => void;
  /** ⌘K: đang bôi chọn trong luồng thì mở Inline Edit (trả về true), không thì để ô soạn mở bảng lệnh. */
  kRef: MutableRefObject<(() => boolean) | null>;
  /** Đưa một đoạn trích (kèm câu hỏi) vào ô soạn, chưa gửi. */
  onQuote: (text: string, att: Att) => void;
}) {
  const col = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [inl, setInl] = useState<{ x: number; y: number; text: string; v: string } | null>(null);
  const [view, setView] = useState<{ att?: Att; file?: Sent; thumb?: string } | null>(null);
  const [more, setMore] = useState(0);
  useEffect(() => { setMore(0); setSel(null); setInl(null); }, [sid]);
  const path = s.path;
  const cap = PAGE_TURNS * (more + 1);
  const shown = path.length > cap ? path.slice(path.length - cap) : path;
  const hiddenN = path.length - shown.length;

  // Công cụ của code block. Hàm đọc phiên mới nhất qua ref để đối tượng dev không đổi mỗi lần vẽ (Markdown chỉ vẽ lại
  // khi dev đổi), trừ khi danh sách tệp ngữ cảnh đổi.
  const sRef = useRef(s); sRef.current = s;
  const onAccept = useCallback((name: string, code: string, o: AcceptOpts) =>
    sRef.current.acceptFile(name, code, o), []);
  const onExpand = useCallback((name: string, code: string) => { sRef.current.expandHidden(name, code); }, []);
  const files = useMemo(() => s.ctx.filter((c) => !c.off).map((c) => ({ name: c.name, text: c.text })), [s.ctx]);
  const blocks = useMemo(() => path.map((n) => blocksOf(n.ai)), [path]);
  const devs = useMemo(() => path.map((_, i): DevCtx => {
    const prev = i > 0 ? blocks[i - 1] : [];
    const any = blocks.slice(0, i).reverse().find((b) => b.length) ?? [];
    return { prev: prev.length ? prev : any, files, onAccept, onExpand, onPanel };
  }), [blocks, files, onAccept, onExpand, onPanel, path]);

  // Bôi chọn trong code block: hiện nút nổi ngay trên đoạn chọn; cuộn luồng thì ẩn.
  const onUp = () => setTimeout(() => setSel(codeSelection(col.current)), 0);
  useEffect(() => {
    const sc = col.current?.parentElement;
    if (!sc) return;
    const h = () => setSel(null);
    sc.addEventListener("scroll", h, { passive: true });
    return () => sc.removeEventListener("scroll", h);
  }, []);
  const quote = (kind: keyof typeof QUOTE_ASK) => {
    if (!sel) return;
    onQuote(tr(QUOTE_ASK[kind]), quoteAtt(sel.full, sel.text));
    setSel(null); getSelection()?.removeAllRanges();
  };
  const openInline = (x: number, y: number, text: string) => {
    setInl({ x: Math.max(12, Math.min(x, innerWidth - 372)), y: Math.min(y, innerHeight - 64), text, v: "" });
    setSel(null);
  };
  const submitInline = () => {
    if (!inl?.v.trim()) return;
    const r = inlineEdit(tf("Viết lại đoạn code đã chọn theo yêu cầu: {want}", { want: inl.v.trim() }), inl.text);
    if (s.sendOrLater(r.text, { atts: r.atts, hid: r.hid })) { setInl(null); getSelection()?.removeAllRanges(); }
  };
  kRef.current = () => {
    const g = getSelection();
    const text = g?.toString().trim();
    const n = g?.anchorNode;
    const el = n instanceof Element ? n : n?.parentElement;
    if (!g || !text || !el || !col.current?.contains(el)) return false;
    const r = g.getRangeAt(0).getBoundingClientRect();
    openInline(r.left, r.bottom + 8, text);
    return true;
  };
  useEffect(() => {
    if (!inl) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setInl(null); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [inl]);

  const lastId = path.length ? path[path.length - 1].id : -1;
  return (
    <div className="ag-conv-column cs-col" ref={col} onMouseUp={onUp}>
      {hiddenN > 0 && (
        <button type="button" data-testid="load-older-messages-button" className="cs-chip cs-older"
          onClick={() => setMore(more + 1)}>{tf("Xem {n} tin cũ hơn", { n: Math.min(hiddenN, PAGE_TURNS) })}</button>
      )}
      {shown.map((n) => {
        const i = path.indexOf(n);
        const last = n.id === lastId;
        return (
          <div key={n.id} className="cs-turn" id={"cs-n" + n.id}>
            <UserStep n={n} s={s} say={say} onView={setView} />
            <AgentTurn n={n} live={s.busy} onAnswer={s.answer} say={say} view={s.view}
              onAsk={last && !s.busy ? (t) => { s.send(t); } : undefined}
              thinking={s.thinking} dev={devs[i]} sid={sid} onReview={onReview}
              ws={last && !s.busy ? { retry: () => s.wsRetry(n), skip: () => s.wsSkip(n) } : undefined} />
            {n.done && !!n.ai && (
              <div data-testid="cascade-system-message-toolbar" className="cs-acts cs-acts-ai">
                <button type="button" className="cs-icon" data-testid="cs-copy-answer" aria-label={tr("Sao chép")}
                  title={tr("Sao chép")} onClick={() => copy(s.copyText(n), say, tr("Đã sao chép"))}>
                  <I.Copy size={14} /></button>
                {!!sid && <button type="button" className="cs-icon" data-testid="cs-share-here"
                  aria-label={tr("Chia sẻ tới câu trả lời này")} title={tr("Chia sẻ tới câu trả lời này")}
                  onClick={() => openShare({ node: n.id })}><I.Connect size={14} /></button>}
                {last && !s.busy && (
                  <button type="button" className="cs-icon" data-testid="cs-retry" aria-label={tr("Thử lại")}
                    title={tr("Thử lại")} onClick={() => s.retry()}><I.Retry size={14} /></button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {sel && createPortal(
        // Lớp ngoài chỉ để đặt chỗ (ngay trên đoạn chọn): bề mặt của Prism có hiệu ứng hiện ra riêng, ghi đè transform.
        <div className="cs-selpill-at" style={{ left: sel.x, top: sel.y }}>
        <div className="agy-selection-pill agy-overlay cs-selpill" data-testid="cs-selection-pill" role="toolbar"
          aria-label={tr("Đoạn đã chọn")} onMouseDown={(e) => e.preventDefault()}>
          <button type="button" onClick={() => quote("explain")}>
            <I.Bulb size={14} />{tr("Giải thích đoạn này")}</button>
          <button type="button" onClick={() => openInline(sel.x - 120, sel.bottom + 8, sel.text)}>
            <I.Pencil size={14} />{tr("Viết lại (Inline Edit)")}</button>
          <button type="button" onClick={() => quote("bug")}><I.Alert size={14} />{tr("Báo lỗi dòng này")}</button>
        </div></div>, document.body)}
      {inl && createPortal(
        <div className="agy-floating-composer-pill agy-overlay cs-inline" data-testid="cs-inline-edit"
          style={{ left: inl.x, top: inl.y }}>
          <input autoFocus className="agy-field" value={inl.v} aria-label={tr("Bạn muốn sửa đoạn này thế nào?")}
            placeholder={tr("Bạn muốn sửa đoạn này thế nào?")} onChange={(e) => setInl({ ...inl, v: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitInline(); } }} />
          <button type="button" className="cs-icon" aria-label={tr("Gửi")} disabled={!inl.v.trim()}
            onClick={submitInline}><I.Enter size={14} /></button>
        </div>, document.body)}
      {view?.att && <TextViewer att={view.att} onClose={() => setView(null)} />}
      {view?.file && <FileViewer f={view.file} thumb={view.thumb} onClose={() => setView(null)} />}
    </div>
  );
}
