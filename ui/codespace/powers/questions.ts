// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần thuần của thẻ câu hỏi: câu nào đã trả lời, gộp câu trả lời để gửi, đọc khối ```ask của lượt không có workspace.
import { askAnswer, parseAsk } from "../../askcard";
import type { AskA, AskQ } from "../../../shared/types/agent";

export const answered = (a?: AskA) => !!a && (a.pick.length > 0 || !!a.other?.trim());
/** Bấm một lựa chọn: câu chọn một thì thay, câu chọn nhiều thì bật tắt. */
export const toggle = (q: AskQ, a: AskA | undefined, label: string): AskA => {
  const cur = a?.pick ?? [];
  if (!q.multi) return { pick: [label] };
  return { ...a, pick: cur.includes(label) ? cur.filter((x) => x !== label)
    : q.options.map((o) => o.label).filter((x) => x === label || cur.includes(x)) };
};
/** Gõ ý khác: câu chọn một thì ý gõ tay thay cho lựa chọn đã bấm. */
export const typed = (q: AskQ, a: AskA | undefined, other: string): AskA =>
  ({ pick: q.multi || !other.trim() ? a?.pick ?? [] : [], other });
export const saidOf = (a?: AskA) => [...(a?.pick ?? []), ...(a?.other?.trim() ? [a.other.trim()] : [])];
export const summary = (as?: AskA[]) => (as ?? []).map((a) => saidOf(a).join(", ")).join(" · ");
export const cleaned = (qs: AskQ[], draft: (AskA | undefined)[]): AskA[] => qs.map((_, i) => {
  const a = draft[i], other = a?.other?.trim();
  return { pick: a?.pick ?? [], ...(other ? { other } : {}) };
});

/** Khối ```ask trong câu trả lời (lượt không có workspace): cùng thẻ, câu trả lời là tin nhắn kế tiếp. */
export function questionsOf(code: string): AskQ[] | null {
  const qs = parseAsk(code);
  return qs ? qs.map((q) => ({ q: q.q, options: q.options.map((label) => ({ label })),
    ...(q.multi ? { multi: true } : {}) }))
    : null;
}
export const messageOf = (qs: AskQ[], as: AskA[]) =>
  askAnswer(qs.map((q) => ({ q: q.q, options: [], multi: !!q.multi })), as.map(saidOf));

/** Công cụ đã có thẻ riêng trong lượt (danh sách việc, câu hỏi): không hiện thêm thành một bước, không đếm vào số bước. */
export const hasCard = (tool: string) => tool === "update_plan" || tool === "ask_user";
