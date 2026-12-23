// Vòng mức dùng của chế độ Tự động: phần trăm của nguồn sẽ chạy lượt kế tiếp, không phải của hãng gần chạm nhất. Tài
// khoản miễn phí từng thấy "100%" màu đỏ (gói Gemini đã hết) trong khi khóa API chung vẫn chạy lượt sau và mới dùng 2%.
// Hàm thuần: máy chủ (app/api/usage) tính, kiểm thử không cần máy chủ.

export type WinLite = { window?: string; usedPct?: number; status?: string; group?: string };
export type LimitLite = { pct: number; limit: number | null };
/** Nguồn chạy lượt kế tiếp: model Tự động sẽ chọn, gói hay khóa API, phần trăm đã dùng của đúng nguồn đó. */
export type NextSource = { model: string; vendor: string; mode: "plan" | "api"; pct: number; group?: string };

// Gói Google chia hạn mức theo hai nhóm model (server/ai/subs.ts agyWindows).
export const AGY_GROUPS = { gemini: "Gemini models", other: "Claude and GPT models" } as const;

const CLAUDE_OWN = /^(?:five_hour|seven_day)_(opus|sonnet|haiku|fable)$/;
const bare = (s: string) => s.replace(/^.*\//, "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Cửa sổ của cả gói, hoặc hạn mức riêng của đúng model đang chọn (gói Claude chia theo dòng, gói ChatGPT theo tên). */
function counts(w: WinLite, model?: string): boolean {
  const line = CLAUDE_OWN.exec(w.window ?? "")?.[1];
  if (line) return !!model && bare(model).includes(line);
  return !w.group || (!!model && bare(model) === bare(w.group));
}

/**
 * Phần trăm đã dùng của gói: cửa sổ gần chạm nhất, cửa sổ đã bị từ chối là 100. group: nhóm của model sẽ chạy (gói
 * Google); cửa sổ không ghi nhóm của gói Google là dòng "Hạn mức gói" khi Gemini bị chặn, nên chỉ tính cho nhóm Gemini.
 * Không có group: các cửa sổ của cả gói, và hạn mức riêng của model nếu biết model. Hạn mức riêng của model khác không
 * làm vòng tròn đỏ.
 */
export function planPct(windows: WinLite[], group?: string, model?: string): number {
  const own = windows.filter((w) => {
    if (!group) return counts(w, model);
    return w.group ? w.group === group : group === AGY_GROUPS.gemini;
  });
  return Math.max(0, ...own.map((w) => (w.status === "rejected" ? 100 : w.usedPct ?? 0)));
}

/**
 * Phần trăm đã dùng khi chạy bằng khóa API: hạn mức chi phí của Synchro (phiên, tuần, ngày) và số dư đã nạp cho hãng.
 */
export function apiPct(limits: LimitLite[], credit?: { pct: number } | null): number {
  return Math.max(0, ...limits.filter((l) => l.limit !== null).map((l) => l.pct), credit?.pct ?? 0);
}
