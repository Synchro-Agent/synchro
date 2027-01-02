// Tìm phiên Levitate theo chữ trong hội thoại. Phiên có thể nặng vài MB nên đọc từng phiên một, nhả vòng lặp giữa hai
// phiên và dừng khi hết thời gian: ô tìm của một người không được làm chậm lượt đang chạy của người khác.
import "server-only";
import { setImmediate as breathe } from "node:timers/promises";
import { hitOf, wordsOf } from "../shared/codesearch";
import { db } from "./authstore";

const BUDGET_MS = 1500, MAX_HITS = 50;

/** more: hết thời gian hay đủ số kết quả trước khi xem hết các phiên. */
export async function searchSessions(uid: string, q: string): Promise<{ hits: { id: number; text: string }[]; more: boolean }> {
  const words = wordsOf(q), hits: { id: number; text: string }[] = [];
  if (!words.length) return { hits, more: false };
  const d = db();
  const ids = d.prepare(`SELECT id FROM code_sessions WHERE user_id = ? AND deleted = 0 AND data IS NOT NULL
    ORDER BY touched_at DESC LIMIT 1000`).pluck().all(uid) as number[];
  const read = d.prepare("SELECT data FROM code_sessions WHERE user_id = ? AND id = ?").pluck();
  const end = Date.now() + BUDGET_MS;
  for (const id of ids) {
    if (hits.length >= MAX_HITS || Date.now() > end) return { hits, more: true };
    await breathe();
    const raw = read.get(uid, id) as string | null | undefined;
    try {
      const text = raw ? hitOf((JSON.parse(raw) as { nodes?: [] }).nodes ?? [], words) : null;
      if (text) hits.push({ id, text });
    } catch (e) { console.warn(`[codesearch] phiên ${id} hỏng:`, (e as Error).message); }
  }
  return { hits, more: false };
}
