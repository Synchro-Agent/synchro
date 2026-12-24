// Ai đang cầm máy giả lập. Model và người dùng dùng chung một máy: người dùng chạm vào lúc model đang làm thì model
// đứng lại, chờ tới khi được trả máy. Mỗi bước của model được báo ra để khung hiện nó đang làm gì. Bấm Dừng thì bước
// đang chạy, đang chờ hay đang xếp hàng đều thôi ngay.
export type Step = { id: number; chat: string; text: string; state: "doing" | "done" | "error" };
export type Hand = { udid: string; held: boolean; waiting: boolean; step: Step | null };

type Rec = { held: boolean; waiting: number; step: Step | null; end: number; touched: number; tail: Promise<unknown>;
  wake: Set<() => void> };
// Model nghỉ lâu hơn chừng này giữa hai bước thì coi như đã xong: người dùng chạm lúc ấy không phải là giành máy.
const ACTIVE_MS = 90_000;
// Người dùng cầm máy rồi bỏ đi: model không chờ mãi vì một cú chạm từ lâu.
const HELD_MS = 5 * 60_000;
// Người dùng vừa chạm ngay trước khi model bắt đầu (model viết mã một lúc rồi mới quay lại máy): họ đang dùng dở.
const JUST_MS = 2500;
const LOOK_MS = 400;

/** Chờ p, hoặc báo "Đã dừng" ngay khi người dùng bấm Dừng, dù p còn đang chạy nốt. */
function orStop<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((ok, fail) => {
    const stop = () => fail(new Error("Đã dừng."));
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    p.then(ok, fail).finally(() => signal.removeEventListener("abort", stop));
  });
}

export class Hands {
  private all = new Map<string, Rec>();
  private subs = new Set<(h: Hand) => void>();
  private seq = 0;
  /** Người dùng còn thấy máy không. Khung đã đóng thì họ không còn cầm nó: model không chờ một nút không ai thấy. */
  visible: () => boolean = () => true;
  constructor(private now: () => number = Date.now) {}

  on(f: (h: Hand) => void) { this.subs.add(f); return () => this.subs.delete(f); }
  private of(udid: string): Rec {
    let r = this.all.get(udid);
    if (!r) this.all.set(udid, r = { held: false, waiting: 0, step: null, end: 0, touched: -Infinity,
      tail: Promise.resolve(), wake: new Set() });
    return r;
  }
  view(udid: string): Hand {
    const r = this.of(udid);
    return { udid, held: r.held, waiting: r.waiting > 0, step: r.step };
  }
  private emit(udid: string) {
    const h = this.view(udid);
    for (const f of this.subs) f(h);
  }

  /** Người dùng vừa chạm, gõ hay bấm nút trên máy. */
  touch(udid: string) {
    const r = this.of(udid);
    r.touched = this.now();
    const active = r.step?.state === "doing" || r.waiting > 0 || (r.end > 0 && this.now() - r.end < ACTIVE_MS);
    if (r.held || !active) return;
    r.held = true;
    this.emit(udid);
  }
  /** Trả máy cho model. */
  back(udid: string) {
    const r = this.of(udid);
    r.touched = -Infinity;
    if (!r.held) return;
    r.held = false;
    for (const f of [...r.wake]) f();
    this.emit(udid);
  }

  /**
   * Một bước của model: lần lượt từng bước một, và chỉ chạy khi người dùng không cầm máy. f nhận true khi bước này đã
   * phải chờ: màn hình có thể không còn như lúc model quyết định.
   */
  async step<T>(udid: string, chat: string, text: string, o: { signal: AbortSignal; onWait(): void },
    f: (waited: boolean) => Promise<T>): Promise<T> {
    const r = this.of(udid);
    // Bước sau chỉ vào máy khi việc trước đã thật sự xong, kể cả việc bị Dừng còn đang chạy nốt.
    let last = r.tail;
    let free = () => {};
    r.tail = new Promise<void>((ok) => { free = ok; });
    try {
      await orStop(last, o.signal);
      const waited = await this.turn(udid, r, o);
      const s: Step = { id: ++this.seq, chat, text, state: "doing" };
      r.step = s;
      this.emit(udid);
      try {
        const run = f(waited);
        last = run.then(() => undefined, () => undefined);
        const out = await orStop(run, o.signal);
        s.state = "done";
        return out;
      } catch (e) {
        s.state = "error";
        throw e;
      } finally {
        r.end = this.now();
        this.emit(udid);
      }
    } finally {
      if (o.signal.aborted) this.over(udid, r);
      void last.then(free);
    }
  }
  /** Lượt bị dừng: model thôi làm nên người dùng không còn gì để trả lại. */
  private over(udid: string, r: Rec) {
    r.end = 0;
    if (r.waiting || !r.held) return;
    r.held = false;
    this.emit(udid);
  }
  private async turn(udid: string, r: Rec, o: { signal: AbortSignal; onWait(): void }): Promise<boolean> {
    // Bỏ máy đã lâu, hoặc đã đóng khung: máy tự về với model.
    const left = () => {
      if (r.held && (this.now() - r.touched > HELD_MS || !this.visible())) this.back(udid);
    };
    if (this.now() - r.touched < JUST_MS) r.held = true;
    left();
    if (!r.held) return false;
    r.waiting++;
    this.emit(udid);
    o.onWait();
    const look = setInterval(left, LOOK_MS);
    let end = () => {};
    try {
      await orStop(new Promise<void>((ok) => r.wake.add(end = ok)), o.signal);
    } finally {
      clearInterval(look);
      r.wake.delete(end);
      r.waiting--;
      this.emit(udid);
    }
    return true;
  }
}
