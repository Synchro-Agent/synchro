// Luật cho những lời xin từ view web (trang của máy chủ) chạm tới việc của người dùng trên máy: hỏi tiếp tục sau tạm
// dừng, mở tấm duyệt, mở / đóng khung. Trang bị chiếm quyền (XSS, máy chủ bị chiếm) gọi được mọi kênh desk:* bất cứ
// lúc nào, nên mỗi lời xin chỉ được làm điều người dùng nhìn thấy và không dồn được người dùng tới một cú bấm. Tệp này
// không nhập electron để kiểm được bằng node:test.
import type { DeskPhase, PanelId } from "../../../shared/desktop/webapi";

/** Sau một lần Hủy, trang phải chờ chừng này mới hỏi lại được (trừ khi người dùng tự tạm dừng / tiếp tục ở shell). */
export const RESUME_COOLDOWN_MS = 45_000;
/** Khoảng tối thiểu giữa hai lần trang xin hiện tấm duyệt. */
export const APPROVALS_GAP_MS = 1500;

export type ResumeRefusal = "not-paused" | "asking" | "hidden" | "cooldown";

/** Hộp hỏi "Tiếp tục Synchro?" do trang xin: một hộp một lúc, chỉ khi cửa sổ đang hiện, nghỉ sau mỗi lần Hủy. */
export class ResumeAsk {
  private open = false;
  private coolUntil = 0;

  refusal(phase: DeskPhase, visible: boolean, now = Date.now()): ResumeRefusal | null {
    if (phase !== "paused") return "not-paused";
    if (this.open) return "asking";
    // Cửa sổ đang ẩn: hộp sẽ treo trên cửa sổ không ai thấy rồi tự bật lên lúc mở lại.
    if (!visible) return "hidden";
    if (now < this.coolUntil) return "cooldown";
    return null;
  }

  begin(): void {
    this.open = true;
  }

  /** Hộp đã đóng; resumed false (Hủy) thì trang phải chờ, để không hỏi dồn tới khi người dùng chịu bấm Tiếp tục. */
  end(resumed: boolean, now = Date.now()): void {
    this.open = false;
    this.coolUntil = resumed ? 0 : now + RESUME_COOLDOWN_MS;
  }

  /** Người dùng tự tạm dừng hay tiếp tục ở khay / phím tắt: lần Hủy trước không còn là lý do chờ. */
  reset(): void {
    this.coolUntil = 0;
  }
}

/** Trang xin hiện tấm duyệt: tối đa một lần mỗi APPROVALS_GAP_MS. */
export class Throttle {
  private last = -Infinity;
  constructor(private gap: number) {}
  take(now = Date.now()): boolean {
    if (now - this.last < this.gap) return false;
    this.last = now;
    return true;
  }
}

/** Trang xin đặt một khung của app vào trong nó: chỉ khi phiên Levitate (chat code-…) đang mở trên trang /code, và chỉ
 *  khung app đang có. null: từ chối. */
export function slotAsk(p: unknown, at: { chat: string | null; path: string; panels: PanelId[] },
): { panel: PanelId; want: object } | null {
  if (typeof p !== "object" || p === null || !at.chat?.startsWith("code-") || !/^\/code(\/|$)/.test(at.path)) return null;
  const id = (p as { panel?: unknown }).panel;
  const panel = at.panels.find((x) => x === id);
  return panel ? { panel, want: p } : null;
}

/**
 * Trang xin mở / đóng một khung. Mở thì luôn được (người dùng thấy thêm, không mất gì). Đóng chỉ khi chính trang đã mở
 * khung đó và người dùng chưa mở lại nó bằng đường của app (menu, phím tắt, khay khung): trang không giấu được khung
 * Terminal hay Màn hình người dùng tự mở để theo dõi việc đang chạy. Khung người dùng tự mở thì bấm lại chỉ giữ nguyên.
 */
export class WebPanels {
  private mine: PanelId | null = null;

  decide(id: PanelId, toggle: boolean, open: PanelId | null): "show" | "hide" | "keep" {
    if (open !== id) return "show";
    if (!toggle) return "keep";
    return this.mine === id ? "hide" : "keep";
  }

  /** Gọi ngay sau khi trang mở được khung (sau changed() mà lần mở đó gây ra). */
  openedByWeb(id: PanelId): void {
    this.mine = id;
  }

  /** Mỗi lần khung đang mở đổi: đổi sang khung khác hay đóng thì khung trang đã mở không còn là của trang. */
  changed(open: PanelId | null): void {
    if (open !== this.mine) this.mine = null;
  }
}
