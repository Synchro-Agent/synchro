// Một nhóm Orchestra trong danh sách việc (đang chạy và vừa xong), dạng gọn dùng chung cho máy chủ
// (server/orchestra/flows.ts, /api/orchestra) và giao diện (ui/orchflows.ts): đủ để vẽ một dòng của danh sách, không
// mang nhãn hay nhật ký.
import type { OrchPhase, OrchState, OrchTaskStatus } from "./orchestra";

/**
 * id: mã của nhóm; chat: nơi nhóm chạy ("<mã đoạn chat>", "code:<phiên>", "autopilot:<việc>"); dots: trạng thái từng
 * nhánh theo thứ tự, như hàng ô của thẻ.
 */
export type OrchFlow = {
  id: string; chat: string; title: string; started: number; ended?: number; phase: OrchPhase;
  dots: OrchTaskStatus[];
};

// Viết thẳng (không nhập ORCH_ENDED) để tệp này không kéo nhãn giai đoạn vào phần tải đầu của giao diện.
const ENDED = new Set<OrchPhase>(["done", "failed", "stopped"]);
/** Nhóm đã xong: đã ghi lúc xong, hay ở giai đoạn kết thúc. */
export const flowDone = (f: Pick<OrchFlow, "ended" | "phase">) => !!f.ended || ENDED.has(f.phase);

/** Dòng của danh sách việc từ bản chụp của nhóm. */
export const flowOf = (id: string, chat: string, s: OrchState): OrchFlow => ({
  id: s.id ?? id, chat, title: s.title ?? "", started: s.started, ...(s.ended ? { ended: s.ended } : {}),
  phase: s.phase, dots: s.tasks.map((t) => t.status),
});
