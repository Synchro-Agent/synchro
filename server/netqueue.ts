// Hàng gọi ra máy chủ công cộng (chỉ chạy ở máy chủ): mỗi nơi có số lời gọi cùng lúc và khoảng nghỉ riêng, dùng chung
// cho cả tiến trình. Gọi dồn thì Wikimedia trả 429 rồi khóa theo địa chỉ máy chủ, mọi tài khoản cùng mất ảnh.
// Số đo theo quy định công khai của họ (wikitech: Robot policy, 12/2026): Action API 1 lời gọi một lúc, lời gọi quá
// 1 giây thì nghỉ 5 giây; REST tối đa 3 cùng lúc, dưới 5 lời gọi mỗi giây; tải ảnh tối đa 2 cùng lúc. Ảnh chưa có sẵn ở
// máy đệm của họ mà gọi sát nhau thì nhận 429 liên tiếp (25 trong 33 lời gọi); cách nhau 0,3 giây thì không lần nào.
import "server-only";
import { retryAfterMs, safeFetch, TempFail } from "./safefetch";

export type Fetcher = (url: string, init: RequestInit & { timeout?: number }) => Promise<Response>;
// slow / rest: lời gọi lâu hơn slow (gồm khoảng nửa giây đường truyền) thì nơi đó nghỉ thêm rest.
type Rule = { key: string; max: number; gap: number; slow?: number; rest?: number };
type Lane = { running: number; next: number; line: (() => void)[]; low: (() => void)[] };

function ruleOf(url: string): Rule {
  const u = new URL(url);
  const wiki = /\.(?:wikimedia|wikipedia)\.org$/.test(u.hostname);
  if (/^(?:upload|thumb)\.wikimedia\.org$/.test(u.hostname)) return { key: "wm-media", max: 2, gap: 300 };
  if (wiki && u.pathname.startsWith("/w/rest.php/")) return { key: "wm-rest", max: 3, gap: 250 };
  if (wiki) return { key: "wm-api", max: 1, gap: 250, slow: 1500, rest: 5000 };
  if (u.hostname === "api.openverse.org") return { key: u.hostname, max: 1, gap: 250 };
  return { key: u.hostname, max: 4, gap: 0 };
}

const g = globalThis as { __synchroNetLanes?: Map<string, Lane> };
const lanes = (g.__synchroNetLanes ??= new Map());
function laneOf(key: string): Lane {
  let l = lanes.get(key);
  if (!l) lanes.set(key, (l = { running: 0, next: 0, line: [], low: [] }));
  // Tên miền lẻ trong artifact có thể là bất cứ đâu: bỏ hàng đang trống để bảng không lớn mãi.
  if (lanes.size > 200) {
    for (const [k, v] of lanes) if (k !== key && !v.running && !v.line.length && !v.low.length) lanes.delete(k);
  }
  return l;
}

/** Máy chủ đang bận hoặc giới hạn tốc độ: thử lại được. wait: máy chủ bảo chờ bao lâu (mili giây). */
export class Busy extends Error { constructor(m: string, public status = 0, public wait?: number) { super(m); } }
/** Máy chủ từ chối hẳn (400, 404…): thử lại cũng vậy. */
export class Refused extends Error { constructor(public status: number) { super(`HTTP ${status}`); } }
export class OutOfTime extends Error { constructor() { super("hết giờ"); } }
const stopped = () => new DOMException("Đã dừng", "AbortError");

/** Chờ tới lúc wake (lời gọi của hàng) hoặc hết giờ, bị dừng. */
function pause(ms: number, end: number, signal?: AbortSignal | null, on?: (wake: () => void) => void): Promise<void> {
  if (signal?.aborted) return Promise.reject(stopped());
  const left = end - Date.now();
  // Biết trước là không kịp thì báo ngay, để bên gọi còn giờ làm việc khác.
  if (left <= 0 || (ms !== Infinity && ms > left)) return Promise.reject(new OutOfTime());
  return new Promise((ok, no) => {
    const done = (f: () => void) => { clearTimeout(t); signal?.removeEventListener("abort", halt); f(); };
    const halt = () => done(() => no(stopped()));
    const t = setTimeout(() => done(() => (ms <= left ? ok() : no(new OutOfTime()))), Math.ceil(Math.min(ms, left)));
    signal?.addEventListener("abort", halt, { once: true });
    on?.(() => done(ok));
  });
}

const wakeNext = (l: Lane) => { (l.line.shift() ?? l.low.shift())?.(); };
/** low: việc làm trước cho lần sau: mỗi lúc một lời gọi, và chỉ khi không ai khác đang chờ. */
async function enter(l: Lane, r: Rule, end: number, signal: AbortSignal | null | undefined, low: boolean) {
  const line = low ? l.low : l.line;
  const full = () => l.running >= (low ? 1 : r.max) || (low && l.line.length > 0);
  while (full() || Date.now() < l.next) {
    if (full()) {
      let wake: (() => void) | undefined;
      try { await pause(Infinity, end, signal, (w) => { wake = w; line.push(w); }); } catch (e) {
        const at = wake ? line.indexOf(wake) : -1;
        if (at >= 0) line.splice(at, 1); else wakeNext(l);
        throw e;
      }
    } else {
      // Bỏ cuộc lúc đang giữ lượt vừa được gọi: chuyển lượt cho người kế tiếp, không thì hàng đứng im.
      try { await pause(l.next - Date.now(), end, signal); } catch (e) { wakeNext(l); throw e; }
    }
  }
  l.running++;
  l.next = Math.max(l.next, Date.now() + r.gap);
}

export type AskOpts = {
  /** Hạn chót của cả việc (Date.now()), tính cả lúc xếp hàng và lúc chờ thử lại. */
  end: number; timeout?: number; tries?: number; signal?: AbortSignal | null; fetcher?: Fetcher;
  headers?: Record<string, string>;
  /** Có thì gửi POST dạng biểu mẫu. */
  form?: string;
  /** Làm trước ở nền: nhường mọi lời gọi khác của cùng nơi. */
  low?: boolean;
};
/**
 * Gọi một địa chỉ qua hàng của nơi đó; read đọc hết phản hồi trong lúc còn giữ chỗ và tự ném Busy khi thân phản hồi là
 * lời báo bận (HTTP 200 vẫn có thể là lỗi). Bận, quá giờ, mất kết nối: thử lại tối đa tries − 1 lần, theo Retry-After
 * hoặc 1 giây rồi 3 giây; không kịp hạn chót thì báo lỗi ngay để bên gọi chuyển nguồn khác.
 */
export async function ask<T>(url: string, read: (r: Response) => Promise<T>, o: AskOpts): Promise<T> {
  const rule = ruleOf(url), lane = laneOf(rule.key), fetcher: Fetcher = o.fetcher ?? safeFetch;
  for (let n = 1; ; n++) {
    await enter(lane, rule, o.end, o.signal, !!o.low);
    const t0 = Date.now();
    let err: unknown;
    try {
      const timeout = Math.max(1, Math.ceil(Math.min(o.timeout ?? 8000, o.end - t0)));
      const r = await fetcher(url, o.form === undefined ? { headers: o.headers, signal: o.signal, timeout } : {
        method: "POST", body: o.form, signal: o.signal, timeout,
        headers: { ...o.headers, "content-type": "application/x-www-form-urlencoded" },
      });
      if (r.ok) return await read(r);
      await r.body?.cancel().catch(() => {});
      if (r.status !== 429 && r.status < 500) throw new Refused(r.status);
      throw new Busy(`HTTP ${r.status}`, r.status, retryAfterMs(r.headers.get("retry-after")));
    } catch (e) { err = e; } finally {
      lane.running--;
      if (rule.slow && Date.now() - t0 > rule.slow) lane.next = Math.max(lane.next, Date.now() + rule.rest!);
      wakeNext(lane);
    }
    if (o.signal?.aborted) throw stopped();
    const told = err instanceof Busy ? err.wait : undefined;
    // Máy chủ bảo chờ thì cả hàng chờ, không để lời gọi kế tiếp lại nhận 429. Chờ quá lâu là giới hạn riêng của một
    // loại tệp (ảnh gốc Wikimedia: 10 phút), địa chỉ khác của cùng nơi vẫn dùng được.
    if (told !== undefined && told <= 30_000) lane.next = Math.max(lane.next, Date.now() + told);
    const again = err instanceof Busy || err instanceof TempFail || (err as Error)?.name === "TimeoutError";
    if (!again || n >= (o.tries ?? 3)) throw err;
    const wait = told ?? (n === 1 ? 1000 : 3000) * (0.85 + Math.random() * 0.3);
    if (Date.now() + wait >= o.end) throw err;
    await pause(wait, o.end, o.signal);
  }
}
