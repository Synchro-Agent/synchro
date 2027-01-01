// Phần đang sửa của một việc: từ việc đã lưu hay kế hoạch ra các ô của tờ việc, và ngược lại lúc gửi máy chủ.
import { getLang } from "../i18n";
import { AUTO } from "../models";
import { isEffort, type Effort } from "../../shared/catalog";
import { formZone, kindOf, tomorrow, type Kind } from "./time";
import type { BrowserPref, Engine, Plan, Schedule, Task } from "./types";

/** Giữ trong ui/formdraft.ts dưới tên `task:<id>` hay `task:new`: đóng tờ việc, đổi trang rồi mở lại vẫn còn. */
export type JobDraft = {
  title: string; prompt: string; kind: Kind; time: string; day: string; cron: string; weekday: number; every: number;
  zone: string; browser: BrowserPref; engine: Engine; model: string; effort: Effort | "auto"; memory: boolean;
  email: boolean;
  /** null: việc cũ chưa chọn, lưu việc không tự đổi thành đã chọn. acts: chỉ có khi người dùng vừa bỏ bớt trang. */
  send: boolean | null; acts?: string[];
};
export const NEW = "task:new";
export const draftName = (t?: Pick<Task, "id"> | null) => (t ? `task:${t.id}` : NEW);

type Src = Partial<Pick<Task, "model" | "effort" | "memory" | "email" | "send">> & Omit<Plan, "approvals" | "needs">;
/** lastTz: múi giờ người dùng chọn lần trước. code: tài khoản dùng được Levitate. */
export function draftOf(x: Src | null, o: { lastTz: string; code: boolean }): JobDraft {
  const s = x?.schedule;
  return {
    title: x?.title ?? "", prompt: x?.prompt ?? "", kind: kindOf(s), time: s?.time || s?.at?.slice(11) || "08:00",
    day: s?.at?.slice(0, 10) ?? tomorrow(), cron: s?.cron ?? "0 8 * * 1-5", weekday: s?.weekday ?? 1,
    every: s?.every ?? 1, zone: s?.tz ?? formZone(o.lastTz), browser: x?.browser ?? "auto",
    engine: o.code ? x?.engine ?? "chat" : "chat", model: x?.model ?? AUTO,
    effort: isEffort(x?.effort) ? x.effort : "auto", memory: x?.memory ?? true, email: x?.email ?? false,
    send: x?.send === undefined ? false : x.send,
  };
}
/** Bản nháp giữ từ trước khi việc có mức nỗ lực riêng: thiếu ô nào thì lấy của việc đang lưu. */
export const withKept = (base: JobDraft, kept: Partial<JobDraft> | null): JobDraft => ({ ...base, ...kept });

export const draftSchedule = (d: JobDraft): Schedule => ({
  kind: d.kind === "at" ? "once" : d.kind, time: d.time, weekday: d.weekday, every: d.every, tz: d.zone,
  ...(d.kind === "at" ? { at: d.day && d.time ? `${d.day}T${d.time}` : "" } : {}),
  ...(d.kind === "cron" ? { cron: d.cron } : {}),
});
export const draftBody = (d: JobDraft) => ({
  title: d.title, prompt: d.prompt, schedule: draftSchedule(d), browser: d.browser, model: d.model, effort: d.effort,
  memory: d.memory, engine: d.engine, email: d.email, lang: getLang(),
  ...(d.send === null ? {} : { send: d.send }), ...(d.acts ? { acts: d.acts } : {}),
});
export const sameDraft = (a: JobDraft, b: JobDraft) => JSON.stringify(a) === JSON.stringify(b);
/** Việc một lần chưa có ngày hay giờ: máy chủ hiểu "không có giờ hẹn" là chạy ngay, nên phải hỏi trước khi gửi. */
export const lacksTime = (d: JobDraft) => d.kind === "at" && !(d.day && d.time);
