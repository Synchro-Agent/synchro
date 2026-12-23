// Ai đang cầm máy giả lập. Model và người dùng dùng chung một máy: người dùng chạm vào lúc model đang làm thì model
// đứng lại, chờ tới khi được trả máy. Mỗi bước của model được báo ra để khung hiện nó đang làm gì.
export type Step = { id: number; chat: string; text: string; state: "doing" | "done" | "error" };
export type Hand = { udid: string; held: boolean; waiting: boolean; step: Step | null };

type Rec = { held: boolean; waiting: number; step: Step | null; end: number; touched: number; tail: Promise<unknown>;
  wake: Set<() => void> };
// Model nghỉ lâu hơn chừng này giữa hai bước thì coi như đã xong: người dùng chạm lúc ấy không phải là giành máy.
const ACTIVE_MS = 90_000;
// Người dùng cầm máy rồi bỏ đi: bước sau của model không chờ mãi vì một cú chạm từ lâu.
const HELD_MS = 5 * 60_000;

export class Hands {
  private all = new Map<string, Rec>();
  private subs = new Set<(h: Hand) => void>();
  private seq = 0;
  constructor(private now: () => number = Date.now) {}

  on(f: (h: Hand) => void) { this.subs.add(f); return () => this.subs.delete(f); }
  private of(udid: string): Rec {
    let r = this.all.get(udid);
    if (!r) this.all.set(udid, r = { held: false, waiting: 0, step: null, end: 0, touched: 0,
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
    if (!r.held) return;
    r.held = false;
    for (const f of [...r.wake]) f();
    this.emit(udid);
  }

  /** Một bước của model: lần lượt từng bước một, và chỉ chạy khi người dùng không cầm máy. */
  async step<T>(udid: string, chat: string, text: string, o: { signal: AbortSignal; onWait(): void },
    f: () => Promise<T>): Promise<T> {
    const r = this.of(udid);
    const before = r.tail;
    let free = () => {};
    r.tail = new Promise<void>((ok) => { free = ok; });
    try {
      await before;
      await this.turn(udid, r, o);
      const s: Step = { id: ++this.seq, chat, text, state: "doing" };
      r.step = s;
      this.emit(udid);
      try {
        const out = await f();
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
      free();
    }
  }
  private async turn(udid: string, r: Rec, o: { signal: AbortSignal; onWait(): void }) {
    if (r.held && !r.waiting && this.now() - r.touched > HELD_MS) this.back(udid);
    if (r.held) {
      r.waiting++;
      this.emit(udid);
      o.onWait();
      await new Promise<void>((ok) => {
        const end = () => {
          r.wake.delete(end);
          o.signal.removeEventListener("abort", end);
          ok();
        };
        r.wake.add(end);
        o.signal.addEventListener("abort", end);
        if (o.signal.aborted) end();
      });
      r.waiting--;
      this.emit(udid);
    }
    if (o.signal.aborted) throw new Error("Đã dừng.");
  }
}
