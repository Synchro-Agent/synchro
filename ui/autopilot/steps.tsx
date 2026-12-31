"use client";
// Các bước của một lần chạy (nhật ký, bước đang làm) và dòng "Đã dùng …" ở cuối kết quả.
import type { ReactNode } from "react";
import { stepKind, usedOf, type StepKind, type Used } from "../../shared/taskused";
import { tf, tr, trc, trCx } from "../i18n";
import * as I from "../icons";
import { Spinner } from "../spinner";
import { hm } from "./clock";
import type { RunEv } from "./types";

const ICON: Record<StepKind, (p: { size?: number }) => ReactNode> = {
  search: I.Search, read: I.Globe, chrome: I.AppWindow, browser: I.AppWindow, code: I.Code, command: I.Terminal,
  file: I.FileText, image: I.Image, brain: I.Brain, skill: I.Sparkle, connector: I.Connect, artifact: I.Layers,
  ask: I.ShieldCheck, tool: I.Wrench,
};
const icon = (k: StepKind, key?: string | number) => { const X = ICON[k]; return <X key={key} size={16} />; };
// Loại dùng nhiều lần thì đếm; trình duyệt và ứng dụng thì chỉ nói tên, số lần bấm không giúp gì cho người đọc.
const COUNT: Partial<Record<StepKind, string>> = {
  search: "tìm web {n} lần", read: "đọc {n} trang", command: "{n} lệnh", image: "làm {n} ảnh",
};
const NAME: Partial<Record<StepKind, () => string>> = {
  chrome: () => tr("Chrome của bạn"), browser: () => tr("trình duyệt của Synchro"), skill: () => "skill",
  code: () => trc("chạy code", "autopilot"), file: () => tr("đọc và sửa tệp"), brain: () => trc("bộ não", "autopilot"),
  artifact: () => tr("làm sản phẩm"),
};
// "Gửi đề xuất" không phải thứ đã dùng: người đọc thấy nó ở phần chờ quyết.
const shownOf = (used: Used[]) => used.filter((u) => u.k !== "ask");
const usedText = (used: Used[]) => used.map((u) => (u.name ?? (COUNT[u.k]
  ? tf(COUNT[u.k]!, { n: u.n }) : NAME[u.k]?.() ?? tr("công cụ khác")))).join(", ");

const LOG_KINDS = new Set(["tool", "note", "step", "say", "steer"]);
export const stepsOf = (events: RunEv[] | null) => (events ?? []).filter((e) => LOG_KINDS.has(e.kind));
/** Chữ của một bước. Bước đã xong thì bỏ chữ "Đang"; bản dịch tra theo cả câu gốc. */
export function stepText(e: RunEv, done: boolean) {
  const cx = /^Đang dùng ([^:·]+) · (.+)$/.exec(e.text);
  if (cx) return `${cx[1]}: ${trCx(cx[2])}`;
  const t = tr(e.text);
  if (t !== e.text || !done) return t;
  const s = e.text.replace(/^Đang\s+/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const stepIcon = (e: RunEv) => (e.kind === "tool" ? icon(stepKind(e.text).k)
  : e.kind === "steer" ? <I.Chat2 size={16} /> : e.kind === "note" ? <I.InfoCircle size={16} />
    : <I.Pencil size={16} />);

/** live: bước cuối đang làm. */
export function Steps({ steps, live }: { steps: RunEv[]; live?: boolean }) {
  return <ol className={`auj-steps${live ? " live" : ""}`}>{steps.map((e, i) => {
    const now = !!live && i === steps.length - 1;
    return <li key={e.seq}><time>{hm(e.at)}</time><span className="auj-ic">
      {now ? <Spinner className="art-spin sm" /> : stepIcon(e)}</span>
      <span data-notr>{stepText(e, !now)}</span></li>;
  })}</ol>;
}

/** Dòng tin cậy ở cuối kết quả. used: bản gọn máy chủ lưu; kết quả cũ chưa có thì đếm từ nhật ký còn giữ. Không có cả
 *  hai thì không hiện gì. */
export function Trust({ used, steps, open, onOpen }: {
  used?: Used[]; steps: RunEv[]; open: boolean; onOpen: () => void;
}) {
  const list = shownOf(used?.length ? used : usedOf(steps));
  if (!list.length && !steps.length) return null;
  const icons = [...new Set(list.map((u) => u.k))].slice(0, 5);
  const body = <>
    {icons.length > 0 && <span className="auj-ti">{icons.map((k) => icon(k, k))}</span>}
    <span className="auj-tt" data-notr>{list.length ? `${tr("Đã dùng")} ${usedText(list)}`
      : tr("Không dùng công cụ nào")}
    </span></>;
  return <section className={`auj-trust${open ? " open" : ""}`}>
    {steps.length ? <button type="button" aria-expanded={open} onClick={onOpen}>{body}
      <span className="auj-fig">{tr(open ? "Ẩn nhật ký" : "Xem nhật ký")}</span><I.Chevron size={14} /></button>
      : <div className="auj-line1">{body}</div>}
    {open && steps.length > 0 && <Steps steps={steps} />}
  </section>;
}
