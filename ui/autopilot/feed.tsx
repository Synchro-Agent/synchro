"use client";
// Danh sách bên trái của "Hôm nay": cần bạn, lúc này, đã chạy theo ngày. Mỗi dòng bắt đầu bằng điều tìm được, tên việc
// đứng dưới.
import { memo, type ReactNode } from "react";
import { isExpired } from "../../shared/taskerr";
import { BulkCheck, type Bulk } from "../bulk";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { fold } from "../listbox";
import { useEvent } from "../useevent";
import { dayName, dm, dur, hm, rest } from "./clock";
import type { Tick } from "./dayline";
import { Mark, stateOf } from "./marks";
import { NeedRow } from "./needs";
import { failReason, noticeText } from "./state";
import { dayOf } from "./time";
import type { Item, Need, Proposal, Sel, Task } from "./types";

/** Lọc danh sách: "" mọi kết quả, "new" chưa đọc, "bad" chưa xong, "decided" đề xuất đã quyết, còn lại là mã việc. */
export type Filter = string;
export const isLive = (x: Item) => x.status === "running" || x.status === "waiting";
/** Dòng đầu của một kết quả: điều tìm được, hoặc vì sao không có. */
export const finding = (x: Item) => (x.kind === "notice" ? noticeText(x, x.title) : isExpired(x)
  ? tr("Kết quả đã quá cũ, không còn lưu") : x.status === "error" ? tf("Chưa xong: {why}", { why: failReason(x.error) })
    : x.status === "stopped" ? tr("Đã dừng") : x.line || trc("Đã xong", "autopilot"));

/** Bỏ dấu, chữ thường: tìm "gia vang" ra "Giá vàng". */
export const matches = (q: string, ...parts: (string | undefined)[]) => !q || fold(parts.join(" ")).includes(q);

export type Day = { day: number; rows: { x: Item; n: number }[] };
/** Các kết quả đã có, xếp theo ngày. every: hiện mọi lần chạy; không thì các lần của một việc trong một ngày gộp vào
 *  lần mới nhất, n là số lần. */
export function daysOf(items: Item[], every: boolean): Day[] {
  const days: Day[] = [], seen = new Map<string, Day["rows"][number]>();
  for (const x of [...items].sort((a, b) => b.at - a.at)) {
    const day = dayOf(x.at), last = days[days.length - 1];
    const key = x.task && x.kind !== "action" ? `${day} ${x.task}` : "";
    const same = !every && key ? seen.get(key) : undefined;
    if (same) { same.n++; continue; }
    const row = { x, n: 1 };
    if (key) seen.set(key, row);
    if (last?.day === day) last.rows.push(row); else days.push({ day, rows: [row] });
  }
  return days;
}

type Open = (s: NonNullable<Sel>, key: boolean) => void;
const Head = ({ children, side }: { children: ReactNode; side?: ReactNode }) => (
  <h3 className="au-gr"><span>{children}</span>{side}</h3>);

/** Dòng dưới của thông báo: câu đầu có nội dung. Câu dẫn kết bằng dấu hai chấm thì lấy dòng ngay sau nó. */
export const gist = (s: string) => {
  const l = s.split("\n").map((x) => x.replace(/^\s*[-*•]\s+/, "").replace(/\*\*/g, "").trim()).filter(Boolean);
  return l.find((x) => !x.endsWith(":")) ?? l[0] ?? "";
};
/** Đầu mục của một ngày. Hôm nay mới chỉ có thông báo thì không nói là đã chạy. */
const dayHead = (d: Day) => (d.day === dayOf(Date.now()) && d.rows.some(({ x }) => x.kind !== "notice")
  ? tr("Đã chạy hôm nay") : dayName(d.day));

/** now: chỉ dòng đang chạy cần, để số phút tự tăng. */
const Row = memo(function Row({ x, n, on, now, pick, picked, onOpen }: {
  x: Item; n: number; on: boolean; now: number; pick: boolean; picked: boolean;
  onOpen: (x: Item, e: React.MouseEvent) => void;
}) {
  const live = x.status === "running", unread = !x.read && !live, notice = x.kind === "notice";
  const under = live ? "" : notice ? gist(noticeText(x, x.text)) : x.title;
  return <button type="button" className={`au-row${on ? " on" : ""}${unread ? " new" : ""}${under ? "" : " one"}`}
    data-k={x.run} data-go={`run:${x.run}`} data-j={x.task || undefined} aria-current={on || undefined}
    aria-pressed={pick ? picked : undefined} disabled={pick && live} onClick={(e) => onOpen(x, e)}>
    <time>{hm(x.at)}</time>
    <span className="au-sp">{pick ? <BulkCheck on={picked} /> : <Mark st={stateOf(x)} unread={unread} />}</span>
    <span className="au-tx"><b data-notr>{live ? x.title : finding(x)}</b>
      {under && <span data-notr>{under}</span>}</span>
    <span className="au-fig au-num">{live ? dur(now - x.at) : n > 1 ? tf("{n} lần", { n }) : ""}</span></button>;
});

/** Đề xuất đã quyết, mở lại xem được đã làm gì. */
export function Decided({ list, sel, onOpen, onClose }: {
  list: Proposal[]; sel: string; onOpen: Open; onClose: () => void;
}) {
  return <><Head side={<button type="button" className="au-lk" onClick={onClose}>{trc("Bỏ lọc", "autopilot")}</button>}>
    {tr("Đã quyết gần đây")}</Head>
    {list.map((p) => <button key={p.id} type="button" className={`au-row${sel === p.id ? " on" : ""}`} data-k={p.id}
      data-go={`need:${p.id}`} onClick={(e) => onOpen({ k: "need", id: p.id }, e.detail === 0)}>
      <time>{dm(p.decidedAt ?? p.at)}</time><span className="au-sp">
        <Mark st={p.status === "failed" || p.status === "unsure" ? "error"
          : p.status === "rejected" ? "stopped" : "done"} /></span>
      <span className="au-tx"><b data-notr>{p.title}</b><span data-notr>{p.status === "rejected" ? tr("Đã bỏ qua")
        : p.result ? tr(p.result).split("\n")[0] : p.taskTitle ?? ""}</span></span></button>)}
    {!list.length && <Empty />}</>;
}
export const Empty = () => <div className="au-st"><b>{tr("Không có gì khớp")}</b></div>;
export const Failed = ({ title, retry }: { title: string; retry: () => void }) => (
  <div className="au-st" role="alert"><b>{title}</b>
    <p>{tr("Máy chủ chưa trả lời. Các việc vẫn chạy theo lịch.")}</p>
    <button type="button" className="btn" onClick={retry}>{tr("Thử lại")}</button></div>);
export const Skeleton = ({ n }: { n: number }) => <div className="au-sk" aria-busy="true" aria-label={tr("Đang tải")}>
  {Array.from({ length: n }, (_, i) => <i key={i} style={{ "--n": i } as React.CSSProperties}><s /></i>)}</div>;

const NEEDS = 5, NEEDS_PHONE = 3, COMING_MAX = 60;
export function Feed(o: {
  needs: Need[]; live: Item[]; coming: Tick[]; days: Day[]; tasks: Map<string, Task>; sel: string; bulk: Bulk<Item>;
  now: number; sending: ReadonlySet<string>; noChrome: (t?: Task) => boolean; phone: boolean;
  /** only: đang lọc hay tìm; name: chữ của bộ lọc đang bật. */
  only: boolean; name: string; allNeeds: boolean; allComing: boolean; tools: ReactNode;
  /** Danh sách kết quả hay đề xuất chưa tải được. */
  failed: boolean; needsFailed: boolean; older: boolean; olderBusy: boolean;
  onOpen: Open; onNeedAct: (n: Need, a: "run" | "login") => void; onAllNeeds: () => void; onAllComing: () => void;
  onOlder: () => void; onClear: () => void; onRetry: () => void;
}) {
  const { needs, live, coming, days, bulk, only, name, onOpen } = o, pick = bulk.on;
  const cap = o.allNeeds || only ? Infinity : o.phone ? NEEDS_PHONE : NEEDS;
  const near = o.allComing ? coming.slice(0, COMING_MAX) : coming.slice(0, 1);
  const openRow = useEvent((x: Item, e: React.MouseEvent) => {
    if (pick) bulk.toggle(x, e); else onOpen({ k: "run", id: x.run, at: x.at }, e.detail === 0);
  });
  const row = ({ x, n }: Day["rows"][number]) => <Row key={x.run} x={x} n={n} on={o.sel === x.run} pick={pick}
    now={isLive(x) ? o.now : 0} picked={pick && bulk.has(x)} onOpen={openRow} />;
  // Không danh sách nào tải được: nói một lần, một nút.
  if (o.failed && o.needsFailed) return <Failed title={tr("Chưa tải được Autopilot")} retry={o.onRetry} />;
  return <>
    {o.needsFailed && !pick && <div className="au-warn" role="alert">{tr("Chưa tải được việc cần bạn")}
      <button type="button" className="au-lk" onClick={o.onRetry}>{tr("Thử lại")}</button></div>}
    {needs.length > 0 && !name && !pick && <><Head>{tr("Cần bạn")}</Head>
      {needs.slice(0, cap).map((n) => <NeedRow key={n.id} n={n} on={o.sel === n.id}
        sending={!!n.task && o.sending.has(n.task.id)} onAct={o.onNeedAct}
        onOpen={(x, key) => onOpen({ k: "need", id: x.id }, key)} />)}
      {needs.length > cap && <button type="button" className="au-more" onClick={o.onAllNeeds}>
        {tf("Xem thêm {n} việc", { n: needs.length - cap })}</button>}</>}
    {(only || pick ? live.length > 0 : live.length + coming.length > 0) && <>
      <Head side={!only && !pick && coming.length > 1 && <button type="button" className="au-lk"
        aria-expanded={o.allComing} onClick={o.onAllComing}>{o.allComing ? trc("Thu gọn", "autopilot")
          : tf("{n} lần nữa trong 18 giờ tới", { n: coming.length - 1 })}<I.Chevron size={12} /></button>}>
        {live.length ? trc("Lúc này", "autopilot") : trc("Sắp tới", "autopilot")}</Head>
      {live.map((x) => row({ x, n: 1 }))}
      {!only && !pick && near.map((c, i) => {
        const lacks = o.noChrome(o.tasks.get(c.task));
        // Một việc chạy nhiều lần trong khoảng này: chỉ dòng gần nhất sáng lên khi việc đó đang mở.
        const on = o.sel === c.task && near.findIndex((y) => y.task === c.task) === i;
        return <button key={c.id} type="button" className={`au-row${lacks ? "" : " one"}${on ? " on" : ""}`}
          data-k={c.id} data-go={`job:${c.task}`} data-j={c.task} aria-current={on || undefined}
          onClick={(e) => onOpen(c.go, e.detail === 0)}><time>{hm(c.at)}</time>
          <span className="au-sp"><Mark st="next" /></span><span className="au-tx"><b data-notr>{c.title}</b>
            {lacks && <span className="warn">{tr("Chrome chưa kết nối")}</span>}</span>
          <span className="au-fig au-num">{i ? "" : tf("còn {t}", { t: rest(c.at) })}</span></button>;
      })}</>}
    {o.failed ? <><Head side={o.tools}>{tr("Đã chạy hôm nay")}</Head>
      <Failed title={tr("Chưa tải được kết quả")} retry={o.onRetry} /></> : <>
      {name && <Head side={<>
        <button type="button" className="au-lk" onClick={o.onClear}>{trc("Bỏ lọc", "autopilot")}</button>
        {o.tools}</>}><span data-notr>{name}</span></Head>}
      {days.map((d, i) => <section key={d.day}><Head side={!i && !name && o.tools}>
        {dayHead(d)}</Head>{d.rows.map(row)}</section>)}
      {!days.length && !name && !only && <Head side={o.tools}>{tr("Đã chạy hôm nay")}</Head>}
      {!days.length && !live.length && only && !(needs.length && !name) && <Empty />}
      {o.older && <button type="button" className="btn au-old" disabled={o.olderBusy} aria-busy={o.olderBusy}
        onClick={o.onOlder}>{tr("Xem ngày trước đó")}</button>}</>}
  </>;
}
