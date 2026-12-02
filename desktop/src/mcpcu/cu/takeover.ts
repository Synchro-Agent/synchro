// Phiên điều khiển của computer use: bật viền "Synchro đang điều khiển máy" và phím ⌃⌘Esc khi bắt đầu thao tác, tắt sau
// một quãng rảnh; dừng ngay khi người dùng giành chuột hay bàn phím, khi bấm ⌃⌘Esc, khi tạm dừng hay khóa máy.
// Bị dừng giữa lượt thì mọi thao tác còn lại của lượt đó bị từ chối; lượt mới (người dùng nhắn tiếp) mới làm tiếp.

export type StopReason = "user_input" | "hotkey" | "paused" | "panel";
export type ControlEvents = {
  onStart(): void;
  onEnd(): void;
  onStop(reason: StopReason): void;
};

const REASON: Record<StopReason, string> = {
  user_input: "Người dùng vừa thao tác chuột hoặc bàn phím, nên Synchro dừng điều khiển máy.",
  hotkey: "Người dùng đã bấm ⌃⌘Esc để dừng Synchro điều khiển máy.",
  paused: "Synchro Desktop đang tạm dừng hoặc màn hình đã khóa.",
  panel: "Người dùng đã bấm Dừng ở khung Màn hình.",
};

export class ControlState {
  private active = false;
  private idle: NodeJS.Timeout | null = null;
  private turn: string | null = null;
  private stopped: { turn: string | null; reason: StopReason } | null = null;
  private lastAction = 0;

  constructor(
    private readonly ev: ControlEvents,
    private readonly o: { idleMs: number; minGapMs: number } = { idleMs: 8000, minGapMs: 50 },
  ) {}

  isActive(): boolean {
    return this.active;
  }

  /** Lý do đã dừng cho lượt này (đưa nguyên văn cho model), hoặc null. */
  blockedFor(turn: string): string | null {
    if (!this.stopped) return null;
    if (this.stopped.reason === "paused") return REASON.paused;
    if (this.stopped.turn === null || this.stopped.turn === turn) {
      return `${REASON[this.stopped.reason]} Hãy hỏi người dùng trước khi tiếp tục.`;
    }
    // Lượt mới: người dùng đã nhắn tiếp, coi như cho phép điều khiển lại.
    this.stopped = null;
    return null;
  }

  /** Gọi trước mỗi thao tác chuột hoặc phím: bật phiên điều khiển, giữ nhịp tối thiểu giữa hai thao tác. */
  async begin(turn: string): Promise<void> {
    const why = this.blockedFor(turn);
    if (why) throw new Error(why);
    this.turn = turn;
    if (!this.active) {
      this.active = true;
      this.ev.onStart();
    }
    this.touch();
    const wait = this.lastAction + this.o.minGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastAction = Date.now();
  }

  touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.end(), this.o.idleMs);
    this.idle.unref?.();
  }

  end(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (!this.active) return;
    this.active = false;
    this.ev.onEnd();
  }

  /** Người dùng giành quyền, bấm ⌃⌘Esc, bấm Dừng, hoặc app tạm dừng. */
  stop(reason: StopReason): void {
    if (reason === "user_input" && !this.active) return;
    this.stopped = { turn: reason === "paused" ? null : this.turn, reason };
    this.end();
    this.ev.onStop(reason);
  }

  /** Người dùng bấm "Tiếp tục điều khiển" ở khung Màn hình (thao tác cục bộ, rõ ràng): gỡ mọi lần dừng. */
  clear(): void {
    this.stopped = null;
  }

  /**
   * App vừa bỏ tạm dừng hay mở khóa máy: chỉ gỡ lần dừng do tạm dừng. Lần dừng vì người dùng giành chuột hay bấm ⌃⌘Esc
   * giữ nguyên tới lượt mới hoặc tới khi người dùng bấm Tiếp tục, dù trạng thái cầu nối đổi bao nhiêu lần.
   */
  clearPause(): void {
    if (this.stopped?.reason === "paused") this.stopped = null;
  }

  state(): { active: boolean; stopped: StopReason | null } {
    return { active: this.active, stopped: this.stopped?.reason ?? null };
  }
}
