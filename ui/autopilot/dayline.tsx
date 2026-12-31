"use client";
// Đường ngày (18 giờ trước, 18 giờ sau, bây giờ ở chính giữa) và làn giờ của từng việc trong bảng: cùng một bộ vạch.
import { useEffect, useMemo, useState } from "react";
import { tf, trc } from "../i18n";
import { dm, hm, wdShort, whenAt } from "./clock";
import { markWord, type MarkState } from "./marks";
import { useWidth } from "./size";
import type { View } from "./api";
import type { Sel, Task } from "./types";

const HOUR = 3_600_000;
/** Đường ngày nhìn ra mỗi phía chừng này. */
export const HALF = 18 * HOUR;
/** Bề rộng một vạch kể cả khe: gần hơn thì xếp chồng lên nhau. */
const STEP = 8, RISE = 16;

/** Giờ hiện tại, tự đổi mỗi phút khi trang đang hiện. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const f = () => { if (!document.hidden) setNow(Date.now()); };
    const t = setInterval(f, 60_000);
    document.addEventListener("visibilitychange", f);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", f); };
  }, []);
  return now;
}

export type Tick = { id: string; at: number; st: MarkState; task: string; title: string; go: NonNullable<Sel> };
const stOf = (s: string): MarkState => (s === "error" ? "error" : s === "stopped" ? "stopped" : s === "running"
  ? "running" : "done");
/** Mọi vạch của các việc trong khoảng [from, to], theo thứ tự thời gian. */
export function ticksOf(tasks: Task[], view: View | null, from: number, to: number, now: number): Tick[] {
  const names = new Map(tasks.map((t) => [t.id, t.title])), out: Tick[] = [];
  for (const m of view?.marks ?? []) {
    const title = names.get(m.task), st = stOf(m.status);
    if (title === undefined || (m.at <= from && st !== "running")) continue;
    out.push({ id: m.run, at: st === "running" ? now : m.at, st, task: m.task, title,
      go: { k: "run", id: m.run, at: m.at } });
  }
  for (const t of tasks) {
    if (t.wait_since && t.wait_since > from) {
      out.push({ id: `wait_${t.id}`, at: t.wait_since, st: "wait", task: t.id, title: t.title,
        go: { k: "need", id: `wait_${t.id}` } });
    }
    for (const at of view?.fires[t.id] ?? []) {
      if (at > now && at < to) {
        out.push({ id: `${t.id}@${at}`, at, st: "next", task: t.id, title: t.title, go: { k: "job", id: t.id } });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export type Placed = { t: Tick; x: number; lv: number; more: number };
/** Chỗ của từng vạch trên bề ngang w: gần nhau thì chồng lên, tối đa levels tầng. Hết tầng thì vạch thường gộp vào vạch
 *  trên cùng (more), còn lần chưa xong, đang chờ, đang chạy hay đang mở thì luôn được hiện. */
export function place(ticks: Tick[], w: number, levels: number, from: number, to: number, on?: string): Placed[] {
  const top: number[] = [], last: Placed[] = [], out: Placed[] = [];
  for (const t of ticks) {
    let x = ((t.at - from) / (to - from)) * w;
    if (t.st !== "running" && Math.abs(x - w / 2) < STEP) x = w / 2 + (t.st === "next" ? STEP : -STEP);
    let lv = 0;
    while (lv < levels && top[lv] !== undefined && x - top[lv] < STEP) lv++;
    const p: Placed = { t, x, lv, more: 0 };
    if (lv === levels) {
      const under = last[levels - 1];
      if (!["error", "wait", "running"].includes(t.st) && t.id !== on) { under.more++; continue; }
      p.lv = levels - 1; p.more = under.more + 1;
      out.splice(out.indexOf(under), 1);
    }
    last[p.lv] = p; top[p.lv] = Math.max(top[p.lv] ?? -Infinity, x);
    out.push(p);
  }
  return out;
}

type Hour = { at: number; x: number; mid: boolean };
/** Nhãn giờ mỗi 6 tiếng; nửa đêm ghi ngày. Nhãn sát nhãn "bây giờ", sát nhãn ngày hay sát mép thì bỏ. */
export function hoursOf(w: number, from: number, to: number): Hour[] {
  const d = new Date(from), out: Hour[] = [];
  d.setMinutes(0, 0, 0);
  for (; d.getTime() < to; d.setHours(d.getHours() + 1)) {
    if (d.getHours() % 6 === 0 && d.getTime() > from) {
      out.push({ at: d.getTime(), x: ((d.getTime() - from) / (to - from)) * w, mid: d.getHours() === 0 });
    }
  }
  const half = (h: Hour) => (h.mid ? 26 : 17), mids = out.filter((h) => h.mid);
  return out.filter((h) => h.x > half(h) && h.x < w - half(h) && Math.abs(h.x - w / 2) > half(h) + 30
    && (h.mid || !mids.some((m) => Math.abs(m.x - h.x) < half(h) + half(m) + 10)));
}
const midText = (t: number) => `${wdShort(new Date(t).getDay())} ${dm(t)}`;

/** Chữ gợi ý và nhãn của một vạch. */
const say = (t: Tick, more = 0) => `${whenAt(t.at)}  ${t.title}`
  + (t.st === "done" ? "" : `, ${markWord(t.st).toLowerCase()}`)
  + (more ? `, ${tf("và {n} việc nữa", { n: more })}` : "");

/** lit: việc đang được rê tới ở danh sách, vạch của việc khác lùi lại. */
export function DayLine({ tasks, view, now, sel, low, onGo, bind }: {
  tasks: Task[]; view: View | null; now: number; sel?: string; low: boolean; onGo: (s: NonNullable<Sel>) => void;
  bind: React.RefObject<((task: string | null) => void) | null>;
}) {
  const [ref, w] = useWidth<HTMLDivElement>(), [lit, setLit] = useState<string | null>(null);
  useEffect(() => { bind.current = setLit; return () => { bind.current = null; }; }, [bind]);
  const from = now - HALF, to = now + HALF;
  const ticks = useMemo(() => ticksOf(tasks, view, from, to, now), [tasks, view, from, to, now]);
  const put = useMemo(() => (w ? place(ticks, w, low ? 3 : 4, from, to, sel) : []), [ticks, w, low, from, to, sel]);
  const n = (st: MarkState) => ticks.filter((t) => t.st === st).length, next = ticks.find((t) => t.st === "next");
  const sum = [tf("{n} lần xong", { n: n("done") }), n("error") && tf("{n} lần chưa xong", { n: n("error") }),
    next && tf("lần tới {t}", { t: whenAt(next.at) })].filter(Boolean).join(", ");
  // Chồng vạch sát giờ hiện tại đã cao tới chỗ chữ thì nhường chỗ cho vạch, và bỏ cả hai chữ: một chữ thì cụt ý.
  const named = w > 0 && !put.some((p) => p.lv > 1 && Math.abs(p.x - w / 2) < 84);
  // Vạch chỉ rộng 6px: chạm vào khoảng gần đó thì lấy vạch gần nhất.
  const near = (e: React.MouseEvent) => {
    const b = ref.current!.getBoundingClientRect(), x = e.clientX - b.left, y = b.height - 4 - (e.clientY - b.top);
    const far = (p: Placed) => Math.abs(p.x - x) + Math.abs(p.lv * RISE + 6 - y) / 4;
    const p = [...put].sort((a, c) => far(a) - far(c))[0];
    if (p && Math.abs(p.x - x) < 22) onGo(p.t.go);
  };
  return <div className="au-day" role="group" aria-label={`${trc("Đường ngày", "autopilot")}: ${sum}`}>
    <div className={`au-marks${lit ? " dim" : ""}`} ref={ref} onClick={near}>{put.map((p) => <button key={p.t.id}
      type="button" tabIndex={-1} data-tip={say(p.t, p.more)} aria-label={say(p.t, p.more)}
      className={["au-dm", p.t.st, p.more && "pile", p.t.id === sel && "sel", lit === p.t.task && "hot"]
        .filter(Boolean).join(" ")}
      style={{ transform: `translate(${p.x.toFixed(1)}px,${-p.lv * RISE}px)` }}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setLit(p.t.task); }} onPointerLeave={() => setLit(null)}
      onClick={(e) => { e.stopPropagation(); onGo(p.t.go); }} />)}</div>
    <i className="au-now" />
    {named && <><span className="au-side was" aria-hidden>{trc("đã chạy", "đường ngày")}</span>
      <span className="au-side soon" aria-hidden>{trc("sắp chạy", "đường ngày")}</span></>}
    <div className="au-hrs au-num" aria-hidden>{hoursOf(w, from, to).map((h) => <span key={h.at}
      className={h.mid ? "mid" : ""} style={{ left: h.x }}>{h.mid ? midText(h.at) : hm(h.at)}</span>)}<em>{hm(now)}</em>
    </div>
  </div>;
}

/* ---------- Bảng việc: một trục chung cho mọi làn ---------- */
export type Range = "day" | "week";
/** Khoảng của trục. Tuần: ba ngày trước, hôm nay, ba ngày sau, tròn ngày. */
export function spanOf(range: Range, now: number): [number, number] {
  if (range === "day") return [now - HALF, now + HALF];
  const a = new Date(now), b = new Date(now);
  a.setHours(0, 0, 0, 0); a.setDate(a.getDate() - 3);
  b.setHours(0, 0, 0, 0); b.setDate(b.getDate() + 4);
  return [a.getTime(), b.getTime()];
}
export function Axis({ range, now }: { range: Range; now: number }) {
  const [from, to] = spanOf(range, now);
  if (range === "week") {
    return <div className="au-hrs week">{Array.from({ length: 7 }, (_, i) => {
      const d = new Date(from);
      d.setDate(d.getDate() + i);
      return <span key={i} className={i === 3 ? "on" : ""}>{wdShort(d.getDay())}<s> {d.getDate()}</s></span>;
    })}</div>;
  }
  return <DayAxis from={from} to={to} now={now} />;
}
function DayAxis({ from, to, now }: { from: number; to: number; now: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  return <div className="au-hrs au-num" ref={ref}>{hoursOf(w, from, to).map((h) => <span key={h.at}
    className={h.mid ? "" : "h"} style={{ left: h.x }}>{h.mid ? dm(h.at) : hm(h.at)}</span>)}<em>{hm(now)}</em></div>;
}
export function Lane({ ticks, wait, range, now }: { ticks: Tick[]; wait: number | null; range: Range; now: number }) {
  const [from, to] = spanOf(range, now), pc = (t: number) => ((t - from) / (to - from)) * 100;
  const start = wait ? Math.max(wait, from) : 0;
  return <span className={`au-lane${range === "week" ? " week" : ""}`} role="gridcell">
    {start > 0 && <i className="au-tk wait" data-tip={tf("Chờ từ {t}", { t: whenAt(wait!) })}
      style={{ left: `${pc(start)}%`, width: `${pc(now) - pc(start)}%` }} />}
    {ticks.map((t) => <i key={t.id} className={`au-tk ${t.st}`} style={{ left: `${pc(t.at).toFixed(2)}%` }}
      data-run={t.go.k === "run" ? t.go.id : undefined}
      data-tip={t.st === "next" ? tf("Hẹn {t}", { t: whenAt(t.at) })
        : `${whenAt(t.at)}  ${markWord(t.st)}`} />)}
    <b style={{ left: `${pc(now)}%` }} /></span>;
}
