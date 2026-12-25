// Ai đang cầm máy giả lập. Model và người dùng dùng chung một máy: người dùng chạm vào lúc model đang làm thì model
// đứng lại, chờ tới khi được trả máy. Mỗi bước của model được báo ra để khung hiện nó đang làm gì. Bấm Dừng thì bước
// đang chạy, đang chờ hay đang xếp hàng đều thôi ngay.
export type Step = { id: number; chat: string; text: string; state: "doing" | "done" | "error" };
/** busy: model đang làm, hoặc vừa xong một bước và có thể còn bước nữa. waiting: model đang chờ được trả máy. */
export type Hand = { udid: string; held: boolean; waiting: boolean; busy: boolean; step: Step | null };
/** Hỏi ngay trước mỗi lệnh gửi vào máy: lượt còn chạy không, và người dùng có vừa chạm vào không. */
export type Gate = { signal: AbortSignal; free(): boolean };
/** waited: phải chờ người dùng, bước này chưa làm gì. cut: người dùng chạm lúc thao tác đang chạy dở. */
export type Again = "" | "waited" | "cut";

/** Người dùng vừa giành máy; begun: thao tác đã vào máy một phần. */
export class Taken extends Error {
  constructor(readonly begun: boolean) { super("Người dùng vừa chạm vào máy giữa chừng."); }
}
export function pass(g?: Gate, begun = false) {
  if (g?.signal.aborted) throw new Error("Đã dừng.");
  if (g && !g.free()) throw new Taken(begun);
}

type Rec = { held: boolean; waiting: number; busy: boolean; step: Step | null; end: number; touched: number;
  // Người dùng đã đụng vào máy từ lần cuối model nhìn thấy màn hình.
  changed: boolean; tail: Promise<unknown>; wake: Set<() => void>; timer: NodeJS.Timeout | null };
// Model nghỉ lâu hơn chừng này giữa hai bước thì coi như đã xong lượt.
const ACTIVE_MS = 90_000;
// Không có bước nào của model trong chừng này: thôi nói nó đang dùng máy, và máy không còn bị ai giữ.
const REST_MS = 8000;
// Người dùng cầm máy rồi bỏ đi: model không chờ mãi vì một cú chạm từ lâu.
const HELD_MS = 5 * 60_000;
// Người dùng vừa chạm ngay trước khi model bắt đầu (model viết mã một lúc rồi mới quay lại máy): họ đang dùng dở.
const JUST_MS = 4000;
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
  constructor(private now: () => number = Date.now, private restMs = REST_MS) {}

  on(f: (h: Hand) => void) { this.subs.add(f); return () => this.subs.delete(f); }
  private of(udid: string): Rec {
    let r = this.all.get(udid);
    if (!r) this.all.set(udid, r = { held: false, waiting: 0, busy: false, step: null, end: 0, touched: -Infinity,
      changed: false, tail: Promise.resolve(), wake: new Set(), timer: null });
    return r;
  }
  view(udid: string): Hand {
    const r = this.of(udid);
    return { udid, held: r.held, waiting: r.waiting > 0, busy: r.busy, step: r.step };
  }
  private emit(udid: string) {
    const h = this.view(udid);
    for (const f of this.subs) f(h);
  }

  /** Người dùng vừa chạm, gõ hay bấm nút trên máy. */
  touch(udid: string) {
    const r = this.of(udid);
    r.touched = this.now();
    const working = r.step?.state === "doing" || r.waiting > 0 || (r.busy && this.now() - r.end < this.restMs);
    if (working || (r.end > 0 && this.now() - r.end < ACTIVE_MS)) r.changed = true;
    if (r.held || !working) return;
    r.held = true;
    this.rest(udid, r);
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
  /** Máy vừa tắt: không còn gì để cầm hay để làm tiếp. */
  gone(udid: string) {
    const r = this.all.get(udid);
    if (!r) return;
    this.back(udid);
    r.end = 0;
    r.changed = false;
    if (!r.busy) return;
    r.busy = false;
    this.emit(udid);
  }
  /** Model vừa được xem màn hình hiện tại. */
  saw(udid: string) { this.of(udid).changed = false; }

  /** Hẹn lúc xem lại: model không làm gì thêm thì trả khung về lúc bình thường. */
  private rest(udid: string, r: Rec) {
    if (r.timer) clearTimeout(r.timer);
    r.timer = setTimeout(() => {
      r.timer = null;
      if (r.waiting || r.step?.state === "doing") return;
      const [was, now] = [this.view(udid), this.now()];
      if (now - r.end >= this.restMs) r.busy = false;
      if (now - r.touched >= this.restMs) r.held = false;
      if (r.busy || r.held) this.rest(udid, r);
      if (was.busy !== r.busy || was.held !== r.held) this.emit(udid);
    }, this.restMs + 20);
    r.timer.unref();
  }

  /**
   * Một bước của model: lần lượt từng bước một, và chỉ chạy khi người dùng không cầm máy. again khác rỗng khi màn hình
   * có thể không còn như lúc model quyết định. Người dùng chạm vào trước khi lệnh kịp gửi thì chờ họ rồi chạy lại f.
   */
  async step<T>(udid: string, chat: string, text: string, o: { signal: AbortSignal; onWait(): void },
    f: (again: Again, gate: Gate) => Promise<T>): Promise<T> {
    const r = this.of(udid);
    // Bước sau chỉ vào máy khi việc trước đã thật sự xong, kể cả việc bị Dừng còn đang chạy nốt.
    let last = r.tail;
    let free = () => {};
    r.tail = new Promise<void>((ok) => { free = ok; });
    try {
      await orStop(last, o.signal);
      let again: Again = "";
      for (;;) {
        const waited = await this.turn(udid, r, o);
        again ||= waited || r.changed ? "waited" : "";
        r.changed = false;
        const s: Step = { id: ++this.seq, chat, text, state: "doing" };
        r.step = s;
        r.busy = true;
        this.emit(udid);
        try {
          const run = f(again, { signal: o.signal, free: () => !r.held });
          last = run.then(() => undefined, () => undefined);
          const out = await orStop(run, o.signal);
          s.state = "done";
          return out;
        } catch (e) {
          s.state = "error";
          if (!(e instanceof Taken)) throw e;
          again = e.begun ? "cut" : "waited";
          // Khung đóng hay máy được trả đúng lúc này: vẫn phải xem lại màn hình.
          await last;
        } finally {
          r.end = this.now();
          this.rest(udid, r);
          this.emit(udid);
        }
      }
    } finally {
      if (o.signal.aborted) this.over(udid, r);
      void last.then(free);
    }
  }
  /** Lượt bị dừng: model thôi làm nên người dùng không còn gì để trả lại. */
  private over(udid: string, r: Rec) {
    r.end = 0;
    if (r.waiting) return;
    r.held = r.busy = false;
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
