// Nhóm Orchestra đang chạy và vừa xong của từng tài khoản, ở máy chủ: một nguồn chung cho mục "danh sách việc" sau
// này, kể cả nhóm của việc Autopilot chạy nền hay của phiên Code không mở trên thiết bị nào. Chỉ giữ trong bộ nhớ của
// tiến trình: đủ cho "đang chạy và vừa xong"; khởi động lại máy chủ thì danh sách bắt đầu lại.
import "server-only";
import { flowDone, flowOf, type OrchFlow } from "../../shared/orchflow";
import type { OrchState } from "../../shared/orchestra";

// Mỗi tài khoản giữ tối đa chừng này nhóm; nhóm đã xong quá lâu thì bỏ (danh sách chỉ cần việc gần đây).
const PER_USER = 20;
const KEEP_MS = 60 * 60_000;
// Nhóm không gửi bản chụp nào quá lâu mà chưa xong (tiến trình chạy nó đã tắt): coi như không còn chạy.
const STALE_MS = 30 * 60_000;
// state: bản chụp đủ của nhóm, cho nơi theo dõi một lượt chờ kết quả (cuộc gọi, Code không workspace) vẽ thẻ khi lượt
// chưa xong; chỉ giữ khi nhóm còn chạy và ít lâu sau đó.
// parts: phần từng nhánh đã nộp, để mở xem từ thẻ của Levitate; quá lớn để gửi kèm mỗi bản chụp nên chỉ lấy khi bấm.
type Seen = OrchFlow & { seen: number; state?: OrchState; parts?: Map<string, string> };
const PARTS_RUNS = 6;
const STATE_MS = 10 * 60_000;
const g = globalThis as { __synchroOrchFlows?: Map<string, Seen[]> };
const byUser: Map<string, Seen[]> = (g.__synchroOrchFlows ??= new Map());

/**
 * Ghi bản chụp mới nhất của một nhóm. where: nơi nhóm chạy (xem OrchFlow.chat). Nhóm không chia thì bỏ khỏi danh
 * sách.
 */
export function noteServerFlow(uid: string, where: string, s: OrchState, at = Date.now()) {
  if (!s.id) return;
  const all = byUser.get(uid) ?? [], parts = all.find((f) => f.id === s.id)?.parts;
  const list = all.filter((f) => f.id !== s.id && at - (f.ended ?? f.seen) < KEEP_MS);
  if (!s.off) list.unshift({ ...flowOf(s.id, where, s), seen: at, state: s, ...(parts ? { parts } : {}) });
  for (const f of list) if (f.state && at - f.seen > STATE_MS) delete f.state;
  list.sort((a, b) => b.started - a.started);
  if (list.length) byUser.set(uid, list.slice(0, PER_USER)); else byUser.delete(uid);
  if (byUser.size > 5000) byUser.delete(byUser.keys().next().value!);
}

/** Ghi phần một nhánh vừa nộp. Chỉ phiên Levitate có chỗ xem lại, nên nơi khác không giữ chữ nào trong bộ nhớ. */
export function noteServerPart(uid: string, id: string, part: string, text: string) {
  const list = byUser.get(uid) ?? [], f = list.find((x) => x.id === id);
  if (!f || !/^code[:-]/.test(f.chat)) return;
  (f.parts ??= new Map()).set(part, text);
  for (const old of list.filter((x) => x.parts).slice(PARTS_RUNS)) delete old.parts;
}
/** Phần một nhánh đã nộp; null: nhóm không còn trong bộ nhớ (quá lâu, máy chủ vừa khởi động lại) hay chưa nộp. */
export const serverPart = (uid: string, id: string, part: string): string | null =>
  (byUser.get(uid) ?? []).find((f) => f.id === id)?.parts?.get(part) ?? null;

/** Nhóm của tài khoản, mới nhất trước; nhóm lâu không có tin mà chưa xong được ghi là đã dừng. */
export function listServerFlows(uid: string, at = Date.now()): OrchFlow[] {
  const live = (byUser.get(uid) ?? []).filter((f) => at - (f.ended ?? f.seen) < KEEP_MS);
  return live.map(({ seen, state: _s, parts: _p, ...f }) => (
    !flowDone(f) && at - seen > STALE_MS ? { ...f, phase: "stopped" as const, ended: seen } : f));
}

/**
 * Bản chụp mới nhất của nhóm chạy ở nơi này (chat: mã nơi chạy mà lượt gửi kèm, xem orchTag ở chat/routing.ts). null:
 * chưa có nhóm nào (câu đơn giản, hay luật chưa chia), hay nhóm đã xong quá lâu.
 */
export function serverFlowState(uid: string, chat: string): OrchState | null {
  return (byUser.get(uid) ?? []).find((f) => f.chat === chat)?.state ?? null;
}
