// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hiệu ứng của Prism theo sức của từng máy. Cấu hình Prism đi theo tài khoản, còn máy thì mạnh yếu khác nhau: cùng một
// tài khoản mở ở máy yếu vẫn phải gõ và rê chuột mượt. Prism có tự hạ ở máy yếu, nhưng chỉ khi config.json không ghi
// performanceMode; config.json của tài khoản ở đây luôn ghi (mức mặc định), nên phần đó không bao giờ chạy.
// Trang đo nhịp khung hình thật trong lúc người dùng thao tác, và chỉ khi khung hình trễ kéo dài mới hạ từng nấc:
//   0  đúng cấu hình của tài khoản
//   1  mức "performance" của Prism: đủ hiệu ứng, vẽ nhỏ hơn và tối đa 60 lần mỗi giây
//   2  quầng sáng đứng yên, tắt gợn sóng
// Nấc chỉ áp trong trang này (Prism.refreshConfig không gửi gì lên máy chủ) và chỉ nhớ trong trình duyệt này. Người
// dùng tự chọn mức hiệu ứng trong Prism thì lựa chọn đó thắng và phần này thôi can thiệp ở máy đó.
import { ls } from "../userscope";

type Level = 0 | 1 | 2;
/** Điều nhớ cho máy này. at: lúc đổi nấc gần nhất; next: sớm nhất được thử lên nấc; fails: số lần thử lên rồi lại phải
 *  hạ; up: lần đổi gần nhất là lên nấc; own: người dùng đã tự chọn mức hiệu ứng ở máy này. */
export type Smooth = { lv: Level; at: number; next: number; fails: number; up?: boolean; own?: boolean };
/** Một lần đo. fps: khung mỗi giây; late: phần thời gian nằm trong khung dài hơn 25 ms; work: 90% số khung có luồng
 *  chính làm xong trong chừng này ms. */
export type Sample = { fps: number; late: number; work: number };

const MIN = 60_000, DAY = 86_400_000;
/** Chờ trước khi thử lên nấc, dài dần theo số lần thử hỏng: không đổi qua đổi lại trước mắt người dùng. */
const RETRY = [10 * MIN, DAY, 4 * DAY, 16 * DAY];
/** Hạ trong chừng này sau khi lên thì tính là lần thử hỏng. */
const TRIAL = 3 * DAY;
const LONG_AGO = 7 * DAY;
/** Hạ nấc khi bấy nhiêu lần trong các lần đo gần nhất bị trễ. Tắt hẳn hiệu ứng động thì cần bằng chứng dài hơn. */
const BAD = [{ need: 3, of: 4 }, { need: 8, of: 10 }];
/** Lần đo này có đáng hạ từ nấc lv không. Trình duyệt tiết kiệm pin khóa ở 30 khung mỗi giây: đáng xuống nấc 1, không
 *  đáng tắt gợn sóng. Nên từ nấc 1 phải dưới 28 khung, hoặc luồng chính làm không kịp một khung: sóng của Prism tính
 *  trên luồng chính, tắt đi là phần đó rảnh ngay. */
const slow = (lv: Level, x: Sample) => x.fps < (lv ? 28 : 45) || (lv > 0 && x.fps < 45 && x.work > 20);
const NEED_GOOD = 12;

export const FRESH: Smooth = { lv: 0, at: 0, next: 0, fails: 0 };

export function sampleOf(frames: number[], works: number[]): Sample {
  const total = frames.reduce((a, b) => a + b, 0);
  const sorted = [...works].sort((a, b) => a - b);
  return {
    fps: total ? (frames.length / total) * 1000 : 0,
    late: total ? frames.reduce((a, b) => a + (b > 25 ? b : 0), 0) / total : 0,
    work: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] ?? 0,
  };
}

/** Nấc mới theo các lần đo kể từ lần đổi nấc trước (cũ trước, mới sau); null: giữ nguyên. */
export function decide(s: Smooth, seen: Sample[], now: number): Smooth | null {
  if (s.own) return null;
  const bad = BAD[s.lv];
  if (bad && seen.slice(-bad.of).filter((x) => slow(s.lv, x)).length >= bad.need) {
    const fails = s.up && now - s.at < TRIAL ? s.fails + 1 : s.fails;
    return { lv: (s.lv + 1) as Level, at: now, next: now + RETRY[Math.min(fails, RETRY.length - 1)], fails };
  }
  const last = seen.slice(-NEED_GOOD);
  if (s.lv > 0 && now >= s.next && last.length === NEED_GOOD) {
    // Dư sức rõ ràng, hoặc đã lâu và đang chạy ổn (lần chậm trước có thể do một việc khác của máy).
    const spare = now - s.at > LONG_AGO ? last.every((x) => x.late < 0.1)
      : last.every((x) => x.late < 0.03 && x.work < 6);
    if (spare) return { lv: (s.lv - 1) as Level, at: now, next: now + RETRY[0], fails: s.fails, up: true };
  }
  return null;
}

export type PrismCfg = Record<string, unknown>;
/** Phần cấu hình của một nấc, tính từ cấu hình của tài khoản (thứ người dùng đã tắt thì vẫn tắt). Không đụng
 *  motionLevel: hạ nó thì Prism đổi luôn cả bộ biểu tượng. */
export function patchOf(lv: Level, file: PrismCfg): PrismCfg {
  return {
    performanceMode: lv ? "performance" : file.performanceMode ?? "balanced",
    homeRipple: lv < 2 && file.homeRipple !== false,
    convRipple: lv < 2 ? file.convRipple ?? "off" : "off",
  };
}

const PICK: Record<string, string> = { performanceMode: "performanceMode", homeRipple: "homeRipple",
  ripple: "homeRipple", convRipple: "convRipple" };
/** Các lựa chọn về mức hiệu ứng trong một lần Prism lưu cài đặt; null: lần lưu này về việc khác. */
export function picked(payload: string): PrismCfg | null {
  let m: { key?: string; value?: unknown; entries?: PrismCfg };
  try { m = JSON.parse(payload) as typeof m; }
  catch { return null; } // Prism gửi cả chuỗi không phải JSON qua các đường khác: không phải lần lưu cài đặt.
  const all = m?.entries ?? (m?.key ? { [m.key]: m.value } : {});
  const out: PrismCfg = {};
  for (const [k, v] of Object.entries(all)) if (PICK[k]) out[PICK[k]] = v === "on" ? true : v;
  if ("homeRipple" in out && out.homeRipple !== true) out.homeRipple = false;
  return Object.keys(out).length ? out : null;
}

// ------------------------------------------------------------------------------------------------- phần trong trang
type PrismWin = Window & {
  __agPrism?: { getState?: () => { cfg?: PrismCfg }; refreshConfig?: (c: PrismCfg) => unknown };
  __agPrismDomBus?: { detectLowEndHardware?: () => boolean };
};
const KEY = "levitateSmooth", FILE_CFG = "ag-prism:lastFileConfig";
/** Mỗi lần đo dài chừng này, cách nhau ít nhất GAP, và chỉ trong lúc người dùng gõ, cuộn, rê chuột. */
const SPAN = 1200, GAP = 3000;
/** Trang vừa mở (nạp mã, vẽ lần đầu), tab vừa hiện lại hay vừa đổi nấc: khung hình lúc đó không nói gì về máy. */
const WARM = 8000, SETTLE = 3000;
/** Một khoảng trống dài thế này là việc khác (máy ngủ, hộp thoại của hệ điều hành), không phải hiệu ứng. Ngắn hơn thì
 *  vẫn tính: máy không có chip đồ họa có thể vẽ một khung hình mất hơn nửa giây, đó chính là máy cần hạ nhất. */
const HOLE = 2000;
/** Đổi nấc thì Prism dò lại cả trang (phiên dài ở máy yếu: gần một giây), nên chờ người dùng ngừng tay chừng này. */
const REST = 700;

function load(): Smooth | null {
  try {
    const v = JSON.parse(ls.get(KEY) ?? "null") as Smooth | null;
    return v && [0, 1, 2].includes(v.lv) ? v : null;
  } catch (e) { console.warn("[code-space] mức hiệu ứng đã nhớ bị hỏng, đo lại", e); return null; }
}
/** Cấu hình của tài khoản như máy chủ gửi lần gần nhất (Prism giữ bản này trong trình duyệt). */
function fileCfg(): PrismCfg {
  try { return JSON.parse(localStorage.getItem(FILE_CFG) ?? "{}") as PrismCfg; }
  catch (e) { console.warn("[code-space] không đọc được cấu hình Prism", e); return {}; }
}

let onPick: ((p: PrismCfg) => void) | null = null;
/** Prism vừa lưu một cài đặt người dùng bấm (prismhost.ts gọi, trước khi gửi lên máy chủ). */
export function sawPrismCall(name: string, payload: string) {
  if (!onPick || !/Setting|Dock/.test(name)) return;
  const p = picked(payload);
  if (p) onPick(p);
}

export function watchSmooth(): () => void {
  // on: nấc đang áp trong trang; st.lv: nấc đã nhớ, áp từ lần mở trang sau nếu thấp hơn.
  const w = window as PrismWin, html = document.documentElement;
  let st = load(), on: Level = st?.lv ?? 0;
  let seen: Sample[] = [], quietTo = performance.now() + WARM, lastEnd = 0, measuring = false, off = false;
  const save = (n: Smooth) => { st = n; ls.set(KEY, JSON.stringify(n)); };
  const push = (want: PrismCfg) => {
    const cur = w.__agPrism?.getState?.().cfg;
    if (!cur || !w.__agPrism?.refreshConfig || Object.entries(want).every(([k, v]) => cur[k] === v)) return;
    w.__agPrism.refreshConfig(want);
    seen = []; quietTo = Math.max(quietTo, performance.now() + SETTLE);
  };
  // Tài khoản đã chọn một mức khác mặc định, hoặc đã tắt chuyển động: người dùng đã quyết, không đo.
  const chosen = () => {
    const f = fileCfg();
    return !!st?.own || (!!f.performanceMode && f.performanceMode !== "balanced") || f.motionLevel === "off";
  };
  // Chạy mỗi lần Prism ghi mức hiệu ứng lên <html>: lúc Prism vừa gắn, và khi máy chủ gửi lại cấu hình của tài khoản.
  const apply = () => {
    if (!w.__agPrism?.getState || chosen()) return;
    // Máy chưa đo bao giờ mà chính Prism nhận là yếu: bắt đầu từ nấc 1, dư sức thì tự lên.
    if (!st) {
      const low = !!w.__agPrismDomBus?.detectLowEndHardware?.(), now = Date.now();
      on = low ? 1 : 0;
      save(low ? { ...FRESH, lv: 1, at: now, next: now + RETRY[0] } : FRESH);
    }
    if (on) push(patchOf(on, fileCfg()));
  };
  onPick = (p) => {
    // Tắt bớt hiệu ứng thì không trái với việc hạ nấc; chọn mức hay bật lại thì người dùng tự quyết từ đây.
    if (!("performanceMode" in p) && Object.values(p).every((v) => v === false || v === "off")) return;
    save({ ...FRESH, own: true });
    if (on) push({ ...patchOf(0, fileCfg()), ...p });
    on = 0;
  };

  let resting = 0;
  const rest = () => {
    clearTimeout(resting);
    resting = window.setTimeout(() => {
      resting = 0;
      if (off || !st || st.lv <= on) return; // vừa rời trang, hoặc người dùng vừa tự chọn mức
      on = st.lv;
      push(patchOf(on, fileCfg()));
    }, REST);
  };

  const measure = () => {
    measuring = true;
    const frames: number[] = [], works: number[] = [];
    const ch = new MessageChannel();
    let t0 = 0, from = 0;
    // Tin nhắn gửi trong khung hình được nhận sau khi khung đó tính kiểu, dàn trang và vẽ xong.
    ch.port1.onmessage = (e: MessageEvent<number>) => { works.push(performance.now() - e.data); };
    const end = () => { measuring = false; lastEnd = performance.now(); ch.port1.close(); };
    const tick = (t: number) => {
      if (off || document.hidden || performance.now() < quietTo) { end(); return; }
      if (t0) {
        if (t - t0 > HOLE) { end(); return; }
        frames.push(t - t0);
      } else from = t;
      t0 = t;
      ch.port2.postMessage(t);
      if (t - from < SPAN) { requestAnimationFrame(tick); return; }
      end();
      seen = [...seen, sampleOf(frames, works)].slice(-NEED_GOOD);
      const n = decide(st ?? FRESH, seen, Date.now());
      if (!n) return;
      console.info(`[code-space] mức hiệu ứng ở máy này: ${st?.lv ?? 0} → ${n.lv}`, seen.slice(-4));
      save(n);
      seen = [];
      // Lên nấc thì để lần mở trang sau: bật lại gợn sóng giữa chừng, Prism vẽ nó trên luồng chính chứ không trong
      // worker nữa.
      if (n.lv > on) rest();
    };
    requestAnimationFrame(tick);
  };
  const onUse = () => {
    if (resting) { rest(); return; }
    const now = performance.now();
    if (measuring || now < quietTo || now - lastEnd < GAP || document.hidden || !w.__agPrism) return;
    // Tab khác có thể vừa ghi: người dùng tự chọn mức ở đó thì tab này không được đo rồi ghi đè.
    st = load() ?? st;
    // Người dùng đã quyết, hoặc đang chờ lần mở sau để lên nấc: GAP sau mới xem lại, vì mỗi lần xem phải đọc cấu hình
    // trong localStorage mà rê chuột gọi vào đây ở mọi khung hình.
    if (chosen() || on > (st?.lv ?? 0)) { lastEnd = now; return; }
    measure();
  };
  const onShow = () => { quietTo = Math.max(quietTo, performance.now() + SETTLE); };
  const USE = ["pointermove", "keydown", "scroll"] as const;
  for (const k of USE) window.addEventListener(k, onUse, { passive: true, capture: true });
  document.addEventListener("visibilitychange", onShow);
  const mo = new MutationObserver(apply);
  mo.observe(html, { attributes: true, attributeFilter: ["data-ag-cs-perf-mode"] });
  apply();
  return () => {
    off = true; onPick = null; mo.disconnect(); clearTimeout(resting);
    for (const k of USE) window.removeEventListener(k, onUse, { capture: true });
    document.removeEventListener("visibilitychange", onShow);
  };
}
