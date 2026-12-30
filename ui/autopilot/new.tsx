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
  { when: "08:30", label: "Giá cổ phiếu mỗi sáng", text: "Thứ Hai đến thứ Sáu lúc 8h30 sáng, tra giá cổ phiếu FPT và "
    + "VNM (giá đóng cửa hôm trước, khối lượng, tin mới), phân tích xu hướng và đưa ra gợi ý giao dịch kèm lý do và "
    + "rủi ro" },
  { when: "07:00", label: "Repo GitHub hay → skill", text: "Mỗi ngày lúc 7h sáng, lên GitHub tìm những repo mới có ý "
    + "tưởng hay, tốt, đột phá ở mọi lĩnh vực, phân tích từng repo và chuyển repo đáng giá nhất thành skill (hỏi tôi "
    + "trước khi tạo skill)" },
  { when: "07:00", label: "Bản tin AI buổi sáng", text: "Mỗi ngày 7h sáng tóm tắt 5 tin công nghệ và AI quan trọng "
    + "nhất trong 24 giờ qua, mỗi tin một đoạn ngắn kèm nguồn" },
  { when: 6, label: "Theo dõi giá sản phẩm", text: "Mỗi 6 giờ kiểm tra giá iPhone 17 Pro 256GB ở các nhà bán lẻ lớn "
    + "tại Việt Nam, so với lần trước và báo rõ nơi nào đang rẻ nhất" },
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
      setNow({ d: draftOf(p, { lastTz, code }), notes: { approvals: p.approvals, needs: p.needs }, guess: !model });
    } catch (e) { say(tr((e as Error).message)); }
    setBusy("");
  };
  const save = async (run: boolean) => {
    if (!now || busy) return;
    const { d } = now;
    if (lacksTime(d)) { say(tr("Hãy chọn ngày và giờ chạy.")); return; }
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
  return { text, setText, now, setNow, busy, plan, save, drop, manual: () => setNow({ d: blank() }) };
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
        <button type="button" className="btn ghost" onClick={s.manual}>{tr("Tự điền từng mục")}</button>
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
  const [open, setOpen] = useState<Part | null>(now.d.prompt ? null : "prompt");
  const { d } = now, set = (x: Partial<JobDraft>) => s.setNow({ ...now, kept: false, d: { ...d, ...x } });
  const lack = !d.title.trim() || !d.prompt.trim(), off = !!s.busy || lack;
  const again = d.kind !== "once" && d.kind !== "at";
  return <Pane onClose={onClose}
    title={<Title value={d.title} onChange={(title) => set({ title })} placeholder={tr("Việc chưa đặt tên")} />}
    meta={tr(now.guess
      ? "Chưa model nào trả lời. Lịch này là phỏng đoán từ câu bạn viết, xem lại trước khi tạo."
      : !now.notes ? "Điền việc cần làm và lịch chạy, rồi tạo."
        : "Chưa chạy gì cả. Chỗ nào chưa đúng ý, bấm vào để sửa.")}
    foot={<>
      <button type="button" className="btn dark" disabled={off} aria-busy={s.busy === "save"}
        onClick={() => void s.save(false)}>{s.busy === "save" && <Spinner className="art-spin sm" />}
        {d.kind === "once" ? tr("Chạy ngay") : d.kind === "at" ? trc("Hẹn giờ", "autopilot") : tr("Lên lịch")}</button>
      {again && <button type="button" className="btn" disabled={off} aria-busy={s.busy === "run"}
        onClick={() => void s.save(true)}>
        {s.busy === "run" ? <Spinner className="art-spin sm" /> : <I.Play size={14} />}{tr("Tạo và chạy thử")}</button>}
      <span className="au-gap" />
      <button type="button" className="btn ghost" disabled={!!s.busy} onClick={s.drop}>{tr("Viết lại")}</button>
    </>}>
    {now.kept && <p className="auj-kept">{tr("Đã mở lại phần bạn đang gõ dở.")}{" "}
      <button type="button" className="auj-lk" onClick={s.drop}>{tr("Bỏ phần này")}</button></p>}
    <Week schedule={draftSchedule(d)} />
    <Sheet d={d} set={set} open={open} onOpen={setOpen} plan={now.notes} say={say} />
  </Pane>;
}

/** Việc mới ở khung đọc. */
export function NewPane(p: NewProps) {
  const s = useNew(p);
  if (s.now) return <PlanPane s={s} now={s.now} say={p.say} onClose={p.onClose} />;
  return <Pane onClose={p.onClose} title={tr("Việc mới")}
    meta={tr("Viết như nhắn cho một người trợ lý: làm gì và khi nào")}><Writer s={s} focus /></Pane>;
}
/** Lần đầu vào, chưa có việc và kết quả nào: ô giao việc ở giữa trang, lên kế hoạch xong thì tờ việc thay vào đó. */
export function FirstRun(p: NewProps) {
  const s = useNew(p);
  if (s.now) return <PlanPane s={s} now={s.now} say={p.say} />;
  return <div className="auj-first">
    <h2>{tr("Giao một việc, Synchro tự làm đúng giờ")}</h2>
    <p>{tr("Kể cả khi bạn tắt tab hay gập máy. Việc cần quyết, Synchro hỏi bạn trước.")}</p>
    <Writer s={s} />
  </div>;
}
