"use client";
// Việc mới: câu thường → kế hoạch (máy chủ hỏi model nhanh) → xem lại, sửa rồi tạo. Hoặc tự điền từng mục.
import { useEffect, useRef, useState } from "react";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { keepDraft, readDraft, useTextDraft } from "../formdraft";
import { Spinner } from "../spinner";
import { useApp, usePref } from "../store";
import { api } from "./api";
import { zoneWhen } from "./clock";
import { draftBody, draftOf, draftSchedule, lacksTime, NEW, withKept, type JobDraft } from "./draft";
import { Pane } from "./pane";
import { Sheet, type Part } from "./sheet";
import { formZone } from "./time";
import { Title } from "./title";
import type { Plan, Task } from "./types";
import { Week } from "./week";

// Việc mẫu: bấm để điền ô giao việc rồi sửa cho đúng ý mình. when: giờ hay nhịp nói trong câu, chỉ để đọc lướt.
const EXAMPLES = [
  { when: "08:30", label: "Giá cổ phiếu mỗi sáng",
    text: "8h30 sáng các ngày làm việc, tra giá FPT và VNM, nêu xu hướng rồi gợi ý mua bán kèm lý do và rủi ro" },
  { when: "07:00", label: "Bản tin AI buổi sáng",
    text: "7h sáng mỗi ngày, tóm tắt 5 tin công nghệ và AI quan trọng nhất trong 24 giờ qua, kèm nguồn" },
  { when: "07:15", label: "Repo GitHub hay thành skill",
    text: "7h15 sáng mỗi ngày, tìm repo GitHub mới đáng chú ý, chuyển repo hay nhất thành skill, hỏi trước khi tạo" },
  { when: 6, label: "Theo dõi giá sản phẩm",
    text: "Mỗi 6 giờ kiểm tra giá iPhone 17 Pro 256GB ở các nhà bán lẻ lớn tại Việt Nam, báo nơi rẻ nhất" },
] as const;

/** Kế hoạch đang xem. guess: không model nào trả lời, lịch chỉ là phỏng đoán từ câu đã viết. kept: mở lại phần dở. */
type Doing = { d: JobDraft; notes?: Pick<Plan, "approvals" | "needs">; guess?: boolean; kept?: boolean };
type Stored = Partial<JobDraft> & { notes?: Doing["notes"]; guess?: boolean };

export type NewProps = {
  say: (m: string) => void;
  /** Đã tạo xong. ran: lượt đầu đang chạy, hoặc sắp chạy trong vòng một phút. */
  onMade: (t: Task, ran: boolean) => void;
  onClose?: () => void;
};
function useNew({ say, onMade }: NewProps) {
  const [text, setText] = useTextDraft("autopilot-ask", "");
  const [lastTz, setLastTz] = usePref("autopilotTz", "");
  const code = !!useApp().me?.perms.features.code;
  const blank = () => draftOf(null, { lastTz, code });
  const [now, setNow] = useState<Doing | null>(() => {
    const old = readDraft<Stored>(NEW);
    if (!old) return null;
    const { notes, guess, ...d } = old;
    return { d: withKept(blank(), d), notes, guess, kept: true };
  });
  const [busy, setBusy] = useState<"" | "plan" | "save" | "run">("");
  // Chưa lưu ở đâu cả nên giữ ngay từ đầu, không đợi người dùng sửa.
  useEffect(() => { if (now) keepDraft(NEW, { ...now.d, notes: now.notes, guess: now.guess }); }, [now]);
  const drop = () => { keepDraft(NEW, null); setNow(null); };
  const plan = async () => {
    if (!text.trim() || busy) return;
    setBusy("plan");
    try {
      // Cùng múi giờ tờ việc sẽ lưu, để "9h sáng mai" của bộ lên kế hoạch chạy đúng giờ đã nói.
      const { plan: p, model } = await api<{ plan: Plan; model: string | null }>("POST", "/api/tasks/plan",
        { text, tz: formZone(lastTz) });
      const notes = { approvals: p.approvals, needs: p.needs };
      const made = { d: draftOf(p, { lastTz, code }), notes, guess: !model };
      // Người dùng có thể đã mở thứ khác trong lúc chờ: giữ ngay ở đây, quay lại "Việc mới" là thấy kế hoạch.
      keepDraft(NEW, { ...made.d, notes: made.notes, guess: made.guess });
      setNow(made);
    } catch (e) { say(tr((e as Error).message)); }
    setBusy("");
  };
  const save = async (run: boolean) => {
    if (!now || busy) return;
    const { d } = now;
    setBusy(run ? "run" : "save");
    try {
      const { task } = await api<{ task: Task }>("POST", "/api/tasks", draftBody(d));
      setLastTz(d.zone); keepDraft(NEW, null); setText("");
      let ran = d.kind === "once";
      if (run) {
        await api("POST", `/api/tasks/${task.id}/run`).then(() => { ran = true; },
          (e: Error) => say(tr(e.message)));
      }
      // Việc chạy ngay hay chạy thử thì trang mở luôn lượt đó, không cần báo; việc hẹn giờ thì nói rõ lần đầu.
      if (!ran && !run && task.next_run_at) {
        say(tf("Đã lên lịch, lần đầu {t}", { t: zoneWhen(task.schedule.tz, task.next_run_at) }));
      }
      onMade(task, ran);
    } catch (e) { say(tr((e as Error).message)); setBusy(""); }
  };
  // Câu đã gõ ở ô giao việc theo sang tờ, không bắt viết lại.
  const manual = () => setNow({ d: { ...blank(), prompt: text.trim() } });
  return { text, setText, now, setNow, busy, plan, save, drop, manual };
}
type State = ReturnType<typeof useNew>;

function Writer({ s, focus }: { s: State; focus?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Chạm trên điện thoại thì không tự bật bàn phím che mất việc mẫu.
    if (focus && !matchMedia("(pointer: coarse)").matches) box.current?.focus({ preventScroll: true });
  }, [focus]);
  useEffect(() => {
    const b = box.current;
    if (b) { b.style.height = "auto"; b.style.height = `${b.scrollHeight}px`; }
  }, [s.text]);
  const use = (x: (typeof EXAMPLES)[number]) => {
    const t = tr(x.text);
    s.setText(t);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(t.length, t.length); });
  };
  return <>
    <div className="auj-wr">
      <textarea ref={box} value={s.text} rows={3} maxLength={4000} data-notr aria-label={tr("Giao việc cho Synchro")}
        placeholder={tr("Ví dụ: 8h30 sáng các ngày làm việc, tra giá cổ phiếu FPT rồi gợi ý mua bán")}
        onChange={(e) => s.setText(e.target.value)} onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void s.plan(); }
        }} />
      <div className="auj-wr-b">
        {/* Đang lên kế hoạch: tờ tự điền sẽ bị kế hoạch về sau đè mất. */}
        <button type="button" className="btn ghost" disabled={!!s.busy} onClick={s.manual}>
          {tr("Tự điền từng mục")}</button>
        <button type="button" className="btn dark" disabled={!s.text.trim() || !!s.busy} aria-busy={s.busy === "plan"}
          onClick={() => void s.plan()}>{s.busy === "plan"
            ? <><Spinner className="art-spin sm" />{tr("Đang đọc yêu cầu")}</> : tr("Lên kế hoạch")}</button>
      </div>
    </div>
    <h3 className="auj-sec">{tr("Hoặc bắt đầu từ một việc mẫu")}</h3>
    <div className="auj-exs">{EXAMPLES.map((x) => <button key={x.label} type="button" onClick={() => use(x)}>
      <time>{typeof x.when === "number" ? tf("{n} giờ", { n: x.when }) : x.when}</time>
      <span className="au-tx"><b>{tr(x.label)}</b><span>{tr(x.text)}</span></span></button>)}</div>
  </>;
}

function PlanPane({ s, now, say, onClose }: { s: State; now: Doing; say: NewProps["say"]; onClose?: () => void }) {
  const [open, setOpen] = useState<Part | null>(now.d.title && now.d.prompt ? null : "prompt");
  const { d } = now, set = (x: Partial<JobDraft>) => s.setNow({ ...now, kept: false, d: { ...d, ...x } });
  const off = !!s.busy, [asked, setAsked] = useState(false);
  const miss = !d.title.trim() ? "Hãy đặt tên cho việc." : !d.prompt.trim() ? "Hãy viết việc cần làm."
    : lacksTime(d) ? "Hãy chọn ngày và giờ chạy." : "";
  // Thiếu gì thì bấm vẫn được: dòng dưới tên việc nói thiếu gì và con trỏ tới đúng ô, thay vì để nút xám không rõ vì
  // sao. Không dùng thông báo nổi: trên điện thoại nó che đúng ô tên việc.
  const make = (run: boolean, at: HTMLElement) => {
    if (!miss) { void s.save(run); return; }
    setAsked(true);
    const pane = at.closest(".au-pane"), to = (q: string) => pane?.querySelector<HTMLElement>(q)?.focus();
    if (!d.title.trim()) { to(".auj-ttl"); return; }
    setOpen(d.prompt.trim() ? "when" : "prompt");
    // Ô của mục vừa mở chỉ có sau lần vẽ kế tiếp.
    requestAnimationFrame(() => to(".auj-row.open :is(textarea,input)"));
  };
  const again = d.kind !== "once" && d.kind !== "at";
  return <Pane onClose={onClose}
    title={<Title value={d.title} onChange={(title) => set({ title })} placeholder={tr("Việc chưa đặt tên")} />}
    meta={asked && miss ? <span role="alert">{tr(miss)}</span> : tr(now.guess
      ? "Chưa model nào trả lời. Lịch này là phỏng đoán từ câu bạn viết, xem lại trước khi tạo."
      : !now.notes ? "Điền việc cần làm và lịch chạy, rồi tạo."
        : "Chưa chạy gì cả. Chỗ nào chưa đúng ý, bấm vào để sửa.")}
    foot={<>
      <button type="button" className="btn dark" disabled={off} aria-busy={s.busy === "save"}
        onClick={(e) => make(false, e.currentTarget)}>{s.busy === "save" && <Spinner className="art-spin sm" />}
        {d.kind === "once" ? tr("Chạy ngay") : d.kind === "at" ? trc("Hẹn giờ", "autopilot") : tr("Lên lịch")}</button>
      {again && <button type="button" className="btn" disabled={off} aria-busy={s.busy === "run"}
        onClick={(e) => make(true, e.currentTarget)}>
        {s.busy === "run" ? <Spinner className="art-spin sm" /> : <I.Play size={14} />}{tr("Tạo và chạy thử")}</button>}
      <span className="au-gap" />
      <button type="button" className="btn ghost" disabled={!!s.busy} onClick={s.drop}>
        {trc("Viết lại", "autopilot")}</button>
    </>}>
    {now.kept && <p className="auj-kept">{tr("Đã mở lại phần bạn đang gõ dở.")}{" "}
      <button type="button" className="auj-lk" onClick={s.drop}>{tr("Bỏ phần này")}</button></p>}
    {/* Bảng tuần của việc chưa có ngày cũng chỉ là câu nhắc chọn ngày: không nói hai lần. */}
    {!(asked && miss && d.title.trim() && d.prompt.trim()) && <Week schedule={draftSchedule(d)} />}
    <Sheet d={d} set={set} open={open} onOpen={setOpen} plan={now.notes} say={say} />
  </Pane>;
}

/** Việc mới ở khung đọc. */
export function NewPane(p: NewProps) {
  const s = useNew(p);
  if (s.now) return <PlanPane s={s} now={s.now} say={p.say} onClose={p.onClose} />;
  return <Pane onClose={p.onClose} title={trc("Việc mới", "autopilot")}
    meta={tr("Viết như nhắn cho một người trợ lý: làm gì và khi nào")}><Writer s={s} focus /></Pane>;
}
/** Lần đầu vào, chưa có việc và kết quả nào: ô giao việc ở giữa trang, lên kế hoạch xong thì tờ việc thay vào đó. */
export function FirstRun(p: NewProps) {
  const s = useNew(p);
  if (s.now) return <div className="auj-plan"><PlanPane s={s} now={s.now} say={p.say} /></div>;
  return <div className="auj-first">
    <h2>{tr("Giao một việc, Synchro tự làm đúng giờ")}</h2>
    <p>{tr("Kể cả khi bạn tắt tab hay gập máy. Việc cần quyết, Synchro hỏi bạn trước.")}</p>
    <Writer s={s} />
  </div>;
}
