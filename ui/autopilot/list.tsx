"use client";
// Danh sách việc: chỉ có việc, không có kết quả. Mỗi dòng nói việc gì, bao giờ chạy, đang bật hay tắt; việc đang cần
// người dùng đứng trên cùng và nói rõ cần gì. Kết quả nằm ở danh sách đoạn chat, thẻ Autopilot.
import { memo } from "react";
import { BulkCheck, type Bulk } from "../bulk";
import { tf, tr, trc } from "../i18n";
import { fold } from "../listbox";
import { dm, hm, zoned } from "./clock";
import { Mark, type MarkState } from "./marks";
import { needMark } from "./needs";
import { isOn } from "./state";
import { scheduleText } from "./time";
import type { Need, Task } from "./types";

/** Bỏ dấu, chữ thường: tìm "gia vang" ra "Giá vàng". */
export const matches = (q: string, ...parts: (string | undefined)[]) => !q || fold(parts.join(" ")).includes(q);
const running = (t: Task) => t.last?.status === "running";

/** Lịch, rồi lần tới khi lịch chưa tự nói ra điều đó. */
function when(t: Task): string {
  const s = scheduleText(t.schedule);
  if (!isOn(t) || !t.next_run_at || t.schedule.kind === "once") return s;
  const zone = t.schedule.tz, at = zoned(zone, t.next_run_at), now = Date.now();
  const next = at.day === zoned(zone, now).day ? at.hm
    : at.day === zoned(zone, now + 86_400_000).day ? trc("ngày mai", "autopilot") : dm(t.next_run_at, zone);
  return tf("{s}, lần tới {t}", { s, t: next });
}
/** Điều cần nói thêm về việc lúc này; việc bình thường thì không có. */
function news(t: Task | undefined, needs: Need[]): { st: MarkState; text: string } | null {
  const ask = needs.find((n) => !n.busy);
  if (ask) {
    const n = needs.filter((x) => !x.busy).length;
    return { st: needMark(ask), text: n > 1 ? tf("{n} mục chờ bạn quyết", { n })
      : ask.kind === "error" ? ask.line : ask.title };
  }
  if (t && running(t)) return { st: "running", text: tf("Đang chạy từ {t}", { t: hm(t.last!.at) }) };
  return needs.length ? { st: "running", text: tr("Synchro đang làm") } : null;
}

type Open = (e: React.MouseEvent) => void;
function Line({ go, title, sub, say, on, pick, picked, onOpen }: {
  go: string; title: string; sub?: string; say: ReturnType<typeof news>; on: boolean; pick?: boolean; picked?: boolean;
  onOpen: Open;
}) {
  return <button type="button" className={`au-row${on ? " on" : ""}`} data-go={go} aria-current={on || undefined}
    aria-pressed={pick ? picked : undefined} onClick={onOpen}>
    {pick && <BulkCheck on={!!picked} />}
    <span className="au-tx"><b data-notr>{title}</b>{sub && <span>{sub}</span>}
      {say && <span className={`au-say ${say.st}`}><Mark st={say.st} /><span data-notr>{say.text}</span></span>}</span>
  </button>;
}

const JobRow = memo(function JobRow({ t, needs, on, pick, picked, onOpen, onFlip }: {
  t: Task; needs: Need[]; on: boolean; pick: boolean; picked: boolean;
  onOpen: (t: Task, e: React.MouseEvent) => void; onFlip: (t: Task) => void;
}) {
  return <li className={`au-jr${isOn(t) || needs.length || running(t) ? "" : " off"}`} data-k={t.id}>
    <Line go={`job:${t.id}`} title={t.title} sub={when(t)} say={news(t, needs)} on={on} pick={pick} picked={picked}
      onOpen={(e) => onOpen(t, e)} />
    {!pick && <button type="button" className={`toggle sm${isOn(t) ? " on" : ""}`} role="switch" aria-checked={isOn(t)}
      aria-label={`${tr("Chạy theo lịch")}: ${t.title}`} data-tip={isOn(t) ? tr("Tạm dừng") : trc("Bật lại", "autopilot")}
      onClick={() => onFlip(t)} />}
  </li>;
});

export type Group = { name: string; tasks: Task[]; loose?: Need[] };
/** Việc cần bạn trước, rồi việc đang bật (đang chạy, sau đó theo lần tới), rồi việc đang tạm dừng. loose: mục cần bạn
 *  mà việc của nó không còn. */
export function groupsOf(tasks: Task[], asks: ReadonlyMap<string, Need[]>, loose: Need[]): Group[] {
  const rank = (t: Task) => (running(t) ? 0 : t.next_run_at ?? Infinity);
  const by = (a: Task, b: Task) => (rank(a) === rank(b) ? a.title.localeCompare(b.title) : rank(a) - rank(b));
  const asked = (t: Task) => !!asks.get(t.id)?.some((n) => !n.busy);
  const rest = tasks.filter((t) => !asked(t)), on = (t: Task) => isOn(t) || running(t);
  return [{ name: tr("Cần bạn"), tasks: tasks.filter(asked), loose },
    { name: trc("Đang bật", "autopilot"), tasks: rest.filter(on).sort(by) },
    { name: trc("Đang tạm dừng", "autopilot"), tasks: rest.filter((t) => !on(t)) }]
    .filter((g) => g.tasks.length + (g.loose?.length ?? 0));
}
/** Mục cần bạn của từng việc; một gói phải đăng nhập lại thì mọi việc dùng gói đó đều cần. */
export function asksOf(tasks: Task[], needs: Need[]) {
  const have = new Set(tasks.map((t) => t.id)), asks = new Map<string, Need[]>(), loose: Need[] = [];
  for (const n of needs) {
    const ids = (n.tasks ?? (n.task ? [n.task] : [])).map((t) => t.id).filter((id) => have.has(id));
    for (const id of ids) asks.set(id, [...(asks.get(id) ?? []), n]);
    if (!ids.length) loose.push(n);
  }
  return { asks, loose };
}

const NONE: Need[] = [];
export function JobList({ groups, asks, sel, bulk, onOpen, onNeed, onFlip }: {
  groups: Group[]; asks: ReadonlyMap<string, Need[]>; sel: string; bulk: Bulk<Task>;
  onOpen: (t: Task, e: React.MouseEvent) => void; onNeed: (n: Need, key: boolean) => void; onFlip: (t: Task) => void;
}) {
  if (!groups.length) return <div className="au-st"><b>{tr("Không có gì khớp")}</b></div>;
  return groups.map((g) => <section key={g.name} aria-label={g.name}>
    <h3 className="au-gr"><span>{g.name}</span><em>{g.tasks.length + (g.loose?.length ?? 0)}</em></h3>
    <ul>{!bulk.on && g.loose?.map((n) => <li key={n.id} className="au-jr" data-k={n.id}>
      <Line go={`need:${n.id}`} title={n.title} say={{ st: needMark(n), text: n.line || tr("Chờ bạn quyết") }}
        on={sel === n.id} onOpen={(e) => onNeed(n, e.detail === 0)} /></li>)}
    {g.tasks.map((t) => <JobRow key={t.id} t={t} needs={asks.get(t.id) ?? NONE} on={sel === t.id} pick={bulk.on}
      picked={bulk.on && bulk.has(t)} onOpen={onOpen} onFlip={onFlip} />)}</ul></section>);
}

export const Failed = ({ retry }: { retry: () => void }) => (
  <div className="au-st" role="alert"><b>{tr("Chưa tải được danh sách việc")}</b>
    <p>{tr("Máy chủ chưa trả lời. Các việc vẫn chạy theo lịch.")}</p>
    <button type="button" className="btn" onClick={retry}>{tr("Thử lại")}</button></div>);
export const Skeleton = ({ n }: { n: number }) => <div className="au-sk" aria-busy="true" aria-label={tr("Đang tải")}>
  {Array.from({ length: n }, (_, i) => <i key={i} style={{ "--n": i } as React.CSSProperties} />)}</div>;
