"use client";
// "Mọi việc": mỗi việc một làn trên cùng một trục giờ, kèm kết quả gần nhất, lần tới và công tắc.
import { memo, useMemo } from "react";
import { BulkCheck, type Bulk } from "../bulk";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import type { Past, View } from "./api";
import { dm, lower, rest, zoned } from "./clock";
import { Axis, Lane, spanOf, ticksOf, type Range, type Tick } from "./dayline";
import { Empty } from "./feed";
import { Mark, stateOf } from "./marks";
import { needMark } from "./needs";
import { failReason, isOn } from "./state";
import { scheduleText } from "./time";
import type { Need, Task } from "./types";

const NONE: Tick[] = [];
const running = (t: Task) => t.last?.status === "running";
const latestText = (l?: Past) => (!l ? tr("Chưa chạy lần nào") : l.status === "error"
  ? failReason((l as Past & { error?: string }).error)
  : l.status === "stopped" ? tr("Đã dừng") : l.line || trc("Đã xong", "autopilot"));

function Next({ t }: { t: Task }) {
  if (running(t)) return <span>{trc("đang chạy", "autopilot")}</span>;
  if (!t.next_run_at || !isOn(t)) {
    return <span>{t.relogin ? tr("chờ đăng nhập") : t.wait_since ? lower(trc("Chờ Chrome", "autopilot"))
      : t.schedule.kind === "once" && t.last ? trc("đã chạy", "autopilot") : trc("tạm dừng", "autopilot")}</span>;
  }
  const zone = t.schedule.tz, at = zoned(zone, t.next_run_at), today = zoned(zone, Date.now()).day;
  const soon = zoned(zone, Date.now() + 86_400_000).day === at.day;
  return <><b>{at.hm}</b><span>{at.day === today ? tf("còn {t}", { t: rest(t.next_run_at) })
    : soon ? trc("ngày mai", "autopilot") : dm(t.next_run_at, zone)}</span></>;
}

const JobRow = memo(function JobRow({ t, need, latest, ticks, range, now, wide, on, pick, picked, onOpen, onFlip }: {
  t: Task; need?: Need; latest?: Past; ticks: Tick[]; range: Range; now: number; wide: boolean; on: boolean;
  pick: boolean; picked: boolean; onOpen: (t: Task, e: React.MouseEvent | React.KeyboardEvent) => void;
  onFlip: (t: Task) => void;
}) {
  const live = running(t), st = live ? "running" : need ? needMark(need) : latest ? stateOf(latest) : "next";
  const what = live ? tr("Đang chạy") : !need || need.kind === "error" ? latestText(latest) : need.title;
  return <div className={`au-jr${on ? " on" : ""}${isOn(t) || need ? "" : " off"}`} role="row" tabIndex={0}
    data-k={t.id} data-go={`job:${t.id}`} aria-selected={pick ? picked : on} onClick={(e) => onOpen(t, e)}
    onKeyDown={(e) => {
      if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault(); onOpen(t, e);
    }}>
    <span className="au-sp" role="gridcell">{pick ? <BulkCheck on={picked} />
      : <Mark st={st} unread={!live && !need && !!latest && !latest.read} />}</span>
    <span className="au-tx" role="gridcell"><b data-notr>{t.title}</b>
      <span>{scheduleText(t.schedule)}</span></span>
    <Lane ticks={ticks} wait={t.wait_since} range={range} now={now} />
    {wide && <span className={`au-res${st === "error" ? " bad" : ""}`} role="gridcell" data-notr>{what}</span>}
    <span className="au-nx au-num" role="gridcell"><Next t={t} /></span>
    {wide && <button type="button" className={`toggle sm${isOn(t) ? " on" : ""}`} role="switch" aria-checked={isOn(t)}
      aria-label={`${tr("Chạy theo lịch")}: ${t.title}`} tabIndex={pick ? -1 : 0} disabled={pick}
      onClick={(e) => { e.stopPropagation(); onFlip(t); }} />}
  </div>;
});

/** Việc cần bạn trước, rồi việc đang bật (đang chạy, sau đó theo lần tới), rồi việc đang tạm dừng. */
export function groupsOf(tasks: Task[], needs: ReadonlyMap<string, Need>): [string, Task[]][] {
  const rank = (t: Task) => (running(t) ? 0 : t.next_run_at ?? Infinity);
  const by = (a: Task, b: Task) => (rank(a) === rank(b) ? a.title.localeCompare(b.title) : rank(a) - rank(b));
  const rest = tasks.filter((t) => !needs.has(t.id));
  return ([[tr("Cần bạn"), tasks.filter((t) => needs.has(t.id))],
    [trc("Đang bật", "autopilot"), rest.filter((t) => isOn(t) || running(t)).sort(by)],
    [trc("Đang tạm dừng", "autopilot"), rest.filter((t) => !isOn(t) && !running(t))]] as [string, Task[]][])
    .filter(([, l]) => l.length);
}

export function Board({ tasks, needs, view, now, range, wide, sel, bulk, onOpen, onFlip }: {
  tasks: Task[]; needs: Need[]; view: View | null; now: number; range: Range; wide: boolean; sel: string;
  bulk: Bulk<Task>; onOpen: (t: Task, e: React.MouseEvent | React.KeyboardEvent) => void; onFlip: (t: Task) => void;
}) {
  const asks = useMemo(() => {
    const m = new Map<string, Need>();
    for (const n of needs) for (const t of n.tasks ?? (n.task ? [n.task] : [])) if (!m.has(t.id)) m.set(t.id, n);
    return m;
  }, [needs]);
  const ticks = useMemo(() => {
    const [from, to] = spanOf(range, now), m = new Map<string, Tick[]>();
    for (const t of ticksOf(tasks, view, from, to, now)) {
      if (t.st !== "wait") m.set(t.task, [...(m.get(t.task) ?? []), t]);
    }
    return m;
  }, [tasks, view, range, now]);
  const groups = groupsOf(tasks, asks);
  return <div role="grid" aria-label={trc("Mọi việc", "autopilot")} aria-multiselectable={bulk.on || undefined}>
    <div className="au-bh" role="row"><span /><span role="columnheader">{trc("Việc", "autopilot")}</span>
      <Axis range={range} now={now} />{wide && <span role="columnheader">{tr("Kết quả gần nhất")}</span>}
      <span className="r" role="columnheader">{trc("Lần tới", "autopilot")}</span>{wide && <span />}</div>
    <div className="au-bb" role="presentation">{groups.map(([name, l]) => <section key={name} role="rowgroup"
      aria-label={name}><h3 className="au-gr"><span>{name}</span><em>{l.length}</em></h3>
      {l.map((t) => <JobRow key={t.id} t={t} need={asks.get(t.id)} latest={view?.latest[t.id]} range={range} now={now}
        ticks={ticks.get(t.id) ?? NONE} wide={wide} on={sel === t.id} pick={bulk.on} picked={bulk.on && bulk.has(t)}
        onOpen={onOpen} onFlip={onFlip} />)}</section>)}
      {!groups.length && <Empty />}</div>
  </div>;
}

/** Hàng đầu của bảng: số việc, khoảng thời gian, chọn nhiều. */
export function BoardBar({ n, range, setRange, bulk }: {
  /** null: chưa biết có bao nhiêu việc (đang tải hay tải lỗi). */
  n: number | null; range: Range; setRange: (r: Range) => void; bulk: Bulk<Task>;
}) {
  const tab = (r: Range, name: string) => <button type="button" role="tab" aria-selected={range === r}
    className={`au-tab${range === r ? " on" : ""}`} onClick={() => setRange(r)}>{name}</button>;
  return <div className="au-bar"><span>{n !== null && tf("{n} việc", { n })}</span>
    <span className="au-gap" />
    {!!n && <><div className="au-tabs" role="tablist" aria-label={trc("Khoảng thời gian", "autopilot")}>
      {tab("day", trc("Ngày", "autopilot"))}{tab("week", trc("Tuần", "autopilot"))}</div>
    <button type="button" className="icon-btn" aria-label={tr("Chọn nhiều việc")} data-tip={tr("Chọn nhiều việc")}
      aria-pressed={bulk.on} onClick={() => (bulk.on ? bulk.exit() : bulk.start())}>
      <I.ListChecks size={16} /></button></>}
  </div>;
}
