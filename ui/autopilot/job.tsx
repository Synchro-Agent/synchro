"use client";
// Một việc: trạng thái và lần tới ở đầu, tờ việc đọc và sửa tại chỗ, các lần chạy ở dưới.
import { useEffect, useState } from "react";
import { keepDraft, readDraft } from "../formdraft";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { Spinner } from "../spinner";
import { useApp, usePref } from "../store";
import { api } from "./api";
import { dm, dur, hm, rest, zoneWhen } from "./clock";
import { draftBody, draftName, draftOf, lacksTime, sameDraft, withKept, type JobDraft } from "./draft";
import type { RunLine } from "./history";
import { Mark, stateOf } from "./marks";
import { Pane } from "./pane";
import { Rhythm } from "./rhythm";
import { Sheet, type Part } from "./sheet";
import { failReason, isOn } from "./state";
import { Title } from "./title";
import type { Task } from "./types";

const SHOWN = 6;

/** Dòng dưới tên: việc đang ở đâu và bao giờ chạy tiếp. */
function jobLine(t: Task): string {
  if (t.relogin) return tf("Tạm dừng, chờ đăng nhập lại gói {name}", { name: t.relogin });
  if (t.last?.status === "running") return tf("Đang chạy từ {t}", { t: hm(t.last.at) });
  if (t.wait_since) return tf("Chờ Chrome của bạn từ {t}", { t: hm(t.wait_since) });
  if (t.enabled && t.next_run_at) {
    return `${tf("Lần tới {t}", { t: zoneWhen(t.schedule.tz, t.next_run_at) })}, `
      + tf("còn {t}", { t: rest(t.next_run_at) });
  }
  return tr(!t.enabled && t.schedule.kind === "once" && t.last ? "Đã chạy xong" : "Đang tạm dừng, chưa hẹn lần nào");
}

export type JobProps = {
  t: Task;
  /** Các lần chạy, mới nhất trước; null là đang tải. */
  runs: RunLine[] | null;
  /** Dòng nhắc ở đầu: việc đang cần người dùng. */
  ask?: React.ReactNode;
  sending: boolean; say: (m: string) => void; part?: Part | null;
  onRun: () => void; onStop: (run: string) => Promise<void>; onFlip: () => void; onSaved: () => Promise<void>;
  onOpen: (run: string, at?: number) => void; onAll: () => void; onClose?: () => void; menu: React.ReactNode;
};
export function JobPane({ t, runs, ask, sending, say, part, onRun, onStop, onFlip, onSaved, onOpen, onAll, onClose,
  menu }: JobProps) {
  const [lastTz, setLastTz] = usePref("autopilotTz", "");
  const code = !!useApp().me?.perms.features.code;
  const base = draftOf(t, { lastTz, code }), name = draftName(t);
  // Chỉ giữ những ô người dùng đã đổi: việc được sửa ở máy khác thì các ô còn lại vẫn theo bản mới.
  const [edits, setEdits] = useState<Partial<JobDraft>>(() => readDraft<Partial<JobDraft>>(name) ?? {});
  const [back] = useState(() => !sameDraft(withKept(base, edits), base));
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState<Part | null>(part ?? null);
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false);
  const d = withKept(base, edits), dirty = !sameDraft(d, base);
  useEffect(() => { keepDraft(name, dirty ? edits : null); }, [name, dirty, edits]);
  const set = (x: Partial<JobDraft>) => { setTouched(true); setEdits((e) => ({ ...e, ...x })); };
  const undo = () => { setEdits({}); setOpen(null); };
  const save = async () => {
    if (busy) return;
    if (lacksTime(d)) { say(tr("Hãy chọn ngày và giờ chạy.")); setOpen("when"); return; }
    setBusy(true);
    try {
      const { task } = await api<{ task: Task }>("PATCH", `/api/tasks/${t.id}`, draftBody(d));
      setLastTz(d.zone); setOpen(null);
      // Đổi lịch của việc một lần thành chạy ngay thì nó chạy trong vòng một phút, không phải "lần chạy tới".
      say(tr(task.schedule.kind === "once" && !task.schedule.at && task.enabled
        ? "Đã lưu, Synchro bắt đầu trong vòng một phút" : "Đã lưu, dùng từ lần chạy tới"));
      // Bản mới về rồi mới bỏ phần đang sửa, không thì các ô nháy lại chữ cũ. Gõ thêm trong lúc chờ thì giữ.
      await onSaved();
      setEdits((e) => (e === edits ? {} : e));
    } catch (e) { say(tr((e as Error).message)); }
    setBusy(false);
  };
  const live = t.last?.status === "running" ? t.last.run : null, on = isOn(t);
  const stop = () => { if (live) { setStopping(true); void onStop(live).finally(() => setStopping(false)); } };
  const ended = (runs ?? []).filter((r) => r.status !== "running"), good = ended.filter((r) => r.status === "done");
  const timed = good.filter((r) => r.end), latest = ended[0];
  const avg = timed.length ? timed.reduce((n, r) => n + r.end! - r.at, 0) / timed.length : 0;
  return <Pane onClose={onClose} title={<Title value={d.title} onChange={(title) => set({ title })} />}
    meta={<span data-notr>{jobLine(t)}</span>}
    acts={<><span className="auj-swl"><span>{tr(on ? "Đang bật" : "Đang tắt")}</span>
      <button type="button" className={`toggle sm${on ? " on" : ""}`} role="switch" aria-checked={on}
        aria-label={tr("Chạy theo lịch")} data-tip={on ? tr("Tạm dừng") : trc("Bật lại", "autopilot")}
        onClick={onFlip} /></span>{menu}</>}
    foot={dirty ? <>
      <button type="button" className="btn dark" disabled={busy || !d.title.trim() || !d.prompt.trim()}
        aria-busy={busy} onClick={() => void save()}>{busy && <Spinner className="art-spin sm" />}
        {tr("Lưu thay đổi")}</button>
      <button type="button" className="btn" disabled={busy} onClick={undo}>{tr("Bỏ")}</button>
    </> : live ? <>
      <button type="button" className="btn" disabled={stopping} aria-busy={stopping} onClick={stop}>
        {stopping ? <Spinner className="art-spin sm" /> : <I.Stop size={14} />}{tr("Dừng")}</button>
      <button type="button" className="btn" onClick={() => onOpen(live)}>{tr("Xem đang làm gì")}</button>
    </> : <>
      <button type="button" className="btn dark" disabled={sending} aria-busy={sending} onClick={onRun}>
        {sending ? <Spinner className="art-spin sm" /> : <I.Play size={14} />}{tr("Chạy ngay")}</button>
      {latest && <button type="button" className="btn" onClick={() => onOpen(latest.run, latest.at)}>
        {tr("Kết quả gần nhất")}</button>}
    </>}>
    {back && dirty && !touched && <p className="auj-kept">{tr("Đã mở lại phần bạn đang gõ dở.")}{" "}
      <button type="button" className="auj-lk" onClick={undo}>{tr("Bỏ phần này")}</button></p>}
    {ask}
    <Sheet d={d} set={set} open={open} onOpen={setOpen} init={t} say={say} />
    {runs && <section className="auj-hist">
      <h3 className="auj-sec">{ended.length > 1
        ? `${tf("{a} trên {n} lần gần nhất xong", { a: good.length, n: ended.length })}${avg
          ? tf(", mỗi lần khoảng {t}", { t: dur(avg) }) : ""}`
        : tr(runs.length ? "Các lần chạy" : "Chưa chạy lần nào")}</h3>
      {ended.length > 1 && <Rhythm runs={ended} wide
        onGo={(id) => onOpen(id, ended.find((r) => r.run === id)?.at)} />}
      {runs.length > 0 && <div className="auj-runs">{runs.slice(0, SHOWN).map((r) => (
        <button key={r.run} type="button" onClick={() => onOpen(r.run, r.at)}>
          <time>{new Date(r.at).toDateString() === new Date().toDateString() ? hm(r.at) : dm(r.at)}</time>
          <Mark st={stateOf(r)} unread={!r.read} />
          <span className="auj-one" data-notr>{r.line || (r.error ? failReason(r.error) : runWord(r))}</span>
          <span className="auj-fig">{r.end ? dur(r.end - r.at) : ""}</span></button>))}</div>}
      {t.runs > SHOWN && <button type="button" className="auj-lk auj-all" onClick={onAll}>
        {tf("Xem cả {n} lần", { n: t.runs })}</button>}
    </section>}
  </Pane>;
}
const WORD: Record<string, string> = {
  running: "Đang chạy", error: "Chưa xong", stopped: "Đã dừng", expired: "Kết quả đã quá cũ, không còn lưu",
};
const runWord = (r: RunLine) => (WORD[r.status] ? tr(WORD[r.status]) : trc("Đã xong", "autopilot"));
