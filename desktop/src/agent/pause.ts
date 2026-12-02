// Tạm dừng (R3, R9). Hai lý do độc lập: người dùng tự tạm dừng (khay, phím tắt, hay từ Cài đặt của trang web) và
// máy bị khóa / ngủ / đổi người dùng. Mỗi lần chuyển sang tạm dừng thì tín hiệu hủy chung bị bắn: mọi lời gọi đang chạy
// hay đang chờ duyệt trả "paused". Bỏ tạm dừng của người dùng chỉ nhận LocalGesture thật (khay, phím tắt, nút Tiếp tục
// của hộp hỏi gốc); trang web chỉ được tạm dừng và xin shell hiện hộp hỏi đó (desk:askResume, luật ở main/webasks.ts).
import type { LocalGesture } from "../contracts";
import { isGesture } from "./brands";

export type PauseBy = "tray" | "hotkey" | "web" | "lock";
export type PauseView = { paused: boolean; locked: boolean; by: PauseBy | null; since: number | null };

export class PauseState {
  private user: { by: PauseBy; since: number } | null = null;
  private lockedSince: number | null = null;
  private ctl = new AbortController();
  private subs = new Set<(v: PauseView) => void>();
  private halts = new Set<(reason: string) => void>();

  view(): PauseView {
    return {
      paused: !!this.user || this.lockedSince !== null,
      locked: this.lockedSince !== null,
      by: this.user?.by ?? (this.lockedSince !== null ? "lock" : null),
      since: this.user?.since ?? this.lockedSince,
    };
  }
  /** Tín hiệu hủy hiện tại: bị bắn ở lần tạm dừng hay khóa máy kế tiếp. */
  signal(): AbortSignal {
    return this.ctl.signal;
  }
  /** Bắn tín hiệu hủy mà không tạm dừng: "Dừng mọi việc trên máy này" từ web hay đổi tài khoản. */
  haltAll(reason: string) {
    this.ctl.abort(new Error(reason));
    this.ctl = new AbortController();
    for (const f of this.halts) f(reason);
  }
  /** Mỗi lần hủy chung (tạm dừng, khóa máy, Dừng mọi việc, đổi tài khoản): dừng cả việc đã chạy xong phần chờ. */
  onHalt(cb: (reason: string) => void) {
    this.halts.add(cb);
    return () => this.halts.delete(cb);
  }
  onChange(cb: (v: PauseView) => void) {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }
  private emit() {
    const v = this.view();
    for (const f of this.subs) f(v);
  }
  pause(by: PauseBy) {
    if (by === "lock") return this.lock();
    const was = this.view().paused;
    this.user ??= { by, since: Date.now() };
    if (!was) this.haltAll("paused");
    this.emit();
  }
  /** R9: chỉ thao tác cục bộ thật mới bỏ được lần tạm dừng của người dùng. */
  resume(g: LocalGesture): boolean {
    if (!isGesture(g)) return false;
    this.user = null;
    this.emit();
    return true;
  }
  lock() {
    const was = this.view().paused;
    this.lockedSince ??= Date.now();
    if (!was) this.haltAll("locked");
    this.emit();
  }
  /** Mở khóa máy: chỉ bỏ lý do "khóa"; người dùng đã tự tạm dừng thì vẫn tạm dừng. */
  unlock() {
    this.lockedSince = null;
    this.emit();
  }
}
