"use client";
// Các danh mục của Autopilot: lọc, thêm của danh sách, của một lần chạy, của một việc. Gắn vào <body> để không bị khung
// cuộn cắt, tự lật lên khi phía dưới thiếu chỗ.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useClickAway } from "../clickaway";
import { tr, trc } from "../i18n";
import * as I from "../icons";
import { fold } from "../listbox";
import { Menu } from "../ui";
import type { MarkState } from "./marks";
import { markWord } from "./marks";
import type { Act, Item, Task } from "./types";

const EDGE = 8, GAP = 6, TALL = 372, MANY = 12;

/** Nút tròn có danh mục. children nhận hàm đóng. */
function MenuButton({ icon, label, lit, role, children }: {
  icon: ReactNode; label: string; lit?: boolean; role?: string; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({ visibility: "hidden" });
  const box = useClickAway(() => setOpen(false));
  const pop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const b = btn.current!.getBoundingClientRect(), m = pop.current!.querySelector<HTMLElement>(".menu")!;
    const w = m.offsetWidth, h = m.scrollHeight, under = innerHeight - b.bottom - GAP - EDGE, over = b.top - GAP - EDGE;
    const up = h > under && over > under, room = Math.min(TALL, up ? over : under);
    setPos({ left: Math.max(EDGE, Math.min(b.right - w, innerWidth - w - EDGE)), maxHeight: room,
      ...(up ? { bottom: innerHeight - b.top + GAP } : { top: b.bottom + GAP }) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // Trang cuộn hay đổi cỡ làm nút dời chỗ: đóng, như các danh mục khác.
    const shutNow = () => setOpen(false);
    const scrolled = (e: Event) => { if (!pop.current?.contains(e.target as Node)) shutNow(); };
    window.addEventListener("resize", shutNow);
    document.addEventListener("scroll", scrolled, true);
    return () => {
      window.removeEventListener("resize", shutNow);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [open]);
  const shut = () => setOpen(false);
  return <span ref={box}>
    <button type="button" ref={btn} className={`icon-btn${lit ? " lit" : ""}`} aria-label={label} data-tip={label}
      aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{icon}</button>
    {typeof document !== "undefined" && createPortal(<div ref={pop} data-floating onMouseDown={(e) => {
      // Bấm trong danh mục không phải là bấm ra ngoài. Khung nổi nằm ngoài DOM của nút.
      e.stopPropagation();
    }}><Menu open={open} className="au-menu" role={role} style={pos} opener={btn}>{open && children(shut)}</Menu></div>,
    document.body)}
  </span>;
}
const Row = ({ icon, label, onPick, name, on }: {
  icon?: ReactNode; label: string; onPick: () => void; name?: boolean; on?: boolean;
}) => <button type="button" className="menu-item" role={on === undefined ? undefined : "menuitemradio"}
  aria-checked={on} onClick={onPick}>{icon ?? (on ? <I.Check size={14} /> : <s aria-hidden />)}
  <span data-notr={name || undefined}>{label}</span></button>;

/** filter: "" mọi kết quả, "new" chưa đọc, "bad" chưa xong, "decided" đã quyết, còn lại là mã việc. */
export function FilterMenu({ filter, tasks, onPick }: { filter: string; tasks: Task[]; onPick: (f: string) => void }) {
  const [q, setQ] = useState("");
  const shown = q.trim() ? tasks.filter((t) => fold(t.title).includes(fold(q.trim()))) : tasks;
  return <MenuButton icon={<I.Sliders size={16} />} label={trc("Lọc", "autopilot")} lit={!!filter}>{(close) => {
    const pick = (f: string) => { setQ(""); close(); onPick(f); };
    return <>
      <Row label={tr("Tất cả kết quả")} on={!filter} onPick={() => pick("")} />
      <Row label={trc("Chưa đọc", "autopilot")} on={filter === "new"} onPick={() => pick("new")} />
      <Row label={trc("Chưa xong", "autopilot")} on={filter === "bad"} onPick={() => pick("bad")} />
      {tasks.length > 0 && <hr />}
      {tasks.length > MANY && <label className="au-mfi"><I.Search size={14} /><input value={q}
        placeholder={trc("Tìm việc", "autopilot")} aria-label={trc("Tìm việc", "autopilot")}
        onChange={(e) => setQ(e.target.value)} /></label>}
      {shown.map((t) => <Row key={t.id} name label={t.title} on={filter === t.id} onPick={() => pick(t.id)} />)}
    </>;
  }}</MenuButton>;
}

const SIGNS: MarkState[] = ["done", "error", "wait", "running", "next", "stopped"];
const keys = (): [string, string][] => [["↑ ↓", trc("Chuyển dòng", "autopilot")], ["← →", tr("Lần chạy trước, sau")],
  ["N", trc("Việc mới", "autopilot")], ["/", tr("Tìm")], ["Esc", tr("Đóng, quay lại")]];
export function ListMenu({ unread, phone, onReadAll, onPick, onDecided }: {
  unread: boolean; phone: boolean; onReadAll: () => void; onPick: () => void; onDecided: () => void;
}) {
  const [page, setPage] = useState<"" | "signs" | "keys">("");
  return <MenuButton icon={<I.Dots size={16} />} label={trc("Thêm", "autopilot")}>{(close) => {
    const go = (f: () => void) => () => { close(); f(); };
    if (page === "signs") {
      return <Info onGone={() => setPage("")}><div className="au-signs">
        {SIGNS.map((s) => <Sign key={s} st={s} />)}</div></Info>;
    }
    if (page === "keys") {
      return <Info onGone={() => setPage("")}><div className="au-keys">
        {keys().map(([k, t]) => <Key key={k} k={k} t={t} />)}</div></Info>;
    }
    return <>
      {unread && <Row icon={<I.Check size={14} />} label={tr("Đánh dấu đã đọc hết")} onPick={go(onReadAll)} />}
      <Row icon={<I.ListChecks size={16} />} label={tr("Chọn nhiều kết quả")} onPick={go(onPick)} />
      <Row icon={<I.ShieldCheck size={16} />} label={tr("Đã quyết gần đây")} onPick={go(onDecided)} />
      <hr />
      <Row icon={<I.InfoCircle size={16} />} label={tr("Ký hiệu trên đường ngày")} onPick={() => setPage("signs")} />
      {!phone && <Row icon={<I.Keyboard size={16} />} label={tr("Phím tắt")} onPick={() => setPage("keys")} />}
    </>;
  }}</MenuButton>;
}
/** Trang thông tin trong danh mục; đóng danh mục thì lần mở sau lại bắt đầu từ các mục. */
function Info({ children, onGone }: { children: ReactNode; onGone: () => void }) {
  useEffect(() => onGone, []); // eslint-disable-line react-hooks/exhaustive-deps
  return children;
}
const Sign = ({ st }: { st: MarkState }) => <><i className={`au-dm ${st}`} /><span>{markWord(st)}</span></>;
const Key = ({ k, t }: { k: string; t: string }) => <><span>{tr(t)}</span><kbd>{k}</kbd></>;

/** Danh mục của một kết quả ở khung đọc. */
export function RunMenu({ x, task, act }: { x: Item; task?: Task; act: Act }) {
  if (x.status === "running" || x.status === "waiting") return null;
  return <MenuButton icon={<I.Dots size={16} />} label={trc("Thêm", "autopilot")}>{(close) => {
    const go = (f: () => void) => () => { close(); f(); };
    return <>
      <Row icon={<I.Mail size={16} />} label={tr("Đánh dấu chưa đọc")}
        onPick={go(() => void act.read([x.run], false))} />
      {task && <Row icon={<I.Sliders size={16} />} label={tr("Xem mọi kết quả")}
        onPick={go(() => act.only(task.id))} />}
      <hr />
      <Row icon={<I.Trash size={16} />} label={tr("Gỡ khỏi danh sách")} onPick={go(() => void act.remove([x.run]))} />
    </>;
  }}</MenuButton>;
}

/** Danh mục của một việc ở khung đọc. */
export function JobMenu({ t, act }: { t: Task; act: Act }) {
  return <MenuButton icon={<I.Dots size={16} />} label={trc("Thêm", "autopilot")}>{(close) => {
    const go = (f: () => void) => () => { close(); f(); };
    const last = t.last;
    return <>
      <Row icon={<I.Sliders size={16} />} label={tr("Xem mọi kết quả")} onPick={go(() => act.only(t.id))} />
      {last?.chat !== undefined && <Row icon={<I.Chat2 size={16} />} label={tr("Mở đoạn chat kết quả")}
        onPick={go(() => act.openChat({ run: last.run, task: t.id, title: t.title, at: last.at, read: true,
          status: last.status, text: "", chat: last.chat }))} />}
      <hr />
      <Row icon={<I.Trash size={16} />} label={tr("Xóa việc này")} onPick={go(() => act.del(t))} />
    </>;
  }}</MenuButton>;
}
