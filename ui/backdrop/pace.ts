// Nhịp vẽ của phông nền tự chỉnh theo máy đang mở Synchro. Máy khoẻ: vẽ theo nhịp màn hình. Máy yếu: khung hình trễ kéo
// dài hay GPU vẽ chậm thì xuống từng bậc (nửa số điểm ảnh → nửa nhịp → một hình đứng yên), để gõ chữ, bấm và cuộn luôn
// được phần máy còn lại. Bậc đã chọn nhớ trong trình duyệt của máy này, không theo tài khoản: cùng một người mở trên máy
// bàn vẫn đủ hiệu ứng, trên máy cũ thì nhẹ. Máy chỉ bận tạm thời thì sau một lúc thử lên lại một bậc; thử mà vẫn trễ thì
// lần sau đợi lâu gấp đôi, nên phông không nhấp nhổm giữa hai bậc.
export type Tier = { px: number; fps: number };
export const TIERS: readonly Tier[] = [{ px: 1, fps: 60 }, { px: 0.5, fps: 60 }, { px: 0.5, fps: 30 },
  { px: 0.5, fps: 0 }];

const KEY = "sy:bd-pace";
// Một cửa sổ đo; hai cửa sổ trễ liền nhau mới xuống bậc, nên một lần khựng (mở trang nặng) không tính.
const WINDOW_MS = 1500, SLOW_WINDOWS = 2;
// Khung hình trễ: lâu hơn 1,6 nhịp màn hình, và không bao giờ dưới 22ms (màn 120Hz chạy được 60 vẫn là mượt).
const LATE_X = 1.6, LATE_MIN_MS = 22, LATE_SHARE = 0.35;
// Nhịp màn hình chậm nhất coi là bình thường (60Hz): mọi khung hình đều 33ms là máy không theo kịp, không phải màn 30Hz.
const REFRESH_MAX_MS = 17;
// Trình duyệt ở chế độ tiết kiệm pin khóa mọi khung hình ở 30 mỗi giây, đều tăm tắp. Bậc nửa nhịp vốn chỉ vẽ từng ấy nên
// dừng lại ở đó, phông vẫn trôi; máy hụt hơi thật thì khoảng cách giữa các khung hình lúc ngắn lúc dài.
const LOCK_MIN_MS = 30, LOCK_MAX_MS = 37;
// Khoảng hở dài hơn chừng này là trang vừa dừng (thẻ ẩn, máy ngủ), không phải máy chậm.
const PAUSE_MS = 700;
const WAIT_MIN_MS = 3 * 60_000, WAIT_MAX_MS = 24 * 3_600_000, TRIAL_MS = 60_000;

type Saved = { tier: number; wait: number; at: number };
type Store = Pick<Storage, "getItem" | "setItem">;

export type Pace = ReturnType<typeof makePace>;

/** now: giờ thật (Date.now). store: nơi nhớ bậc của máy này; null khi trình duyệt chặn bộ nhớ. */
export function makePace(now: () => number, store: Store | null) {
  let s: Saved = { tier: 0, wait: WAIT_MIN_MS, at: now() };
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<Saved> | null;
    if (v && Number.isInteger(v.tier) && TIERS[v.tier!] && Number.isFinite(v.wait) && Number.isFinite(v.at)) {
      s = { tier: v.tier!, wait: Math.min(WAIT_MAX_MS, Math.max(WAIT_MIN_MS, v.wait!)), at: Math.min(now(), v.at!) };
    }
  } catch (e) { console.warn("backdrop: không đọc được bậc đã nhớ, dùng bậc đầy đủ", e); }
  let last = 0, from = 0, slow = 0, quietUntil = 0, raised = false;
  let gaps: number[] = [];
  const reset = () => { last = 0; from = 0; gaps = []; };
  const set = (tier: number, wait: number) => {
    s = { tier, wait, at: now() };
    slow = 0; reset();
    try { store?.setItem(KEY, JSON.stringify(s)); }
    catch (e) { console.warn("backdrop: không nhớ được bậc của máy này", e); }
  };
  const down = () => {
    if (s.tier >= TIERS.length - 1) return false;
    // Vừa thử lên mà đã trễ lại: bậc này máy không kham nổi, đợi lâu hơn. Trễ sau khi đã chạy ổn là lần bận khác.
    const failed = raised && now() - s.at < TRIAL_MS;
    set(s.tier + 1, failed ? Math.min(WAIT_MAX_MS, s.wait * 2) : WAIT_MIN_MS);
    raised = false;
    return true;
  };
  return {
    get tier() { return s.tier; },
    get now(): Tier { return TIERS[s.tier]; },
    /** Bỏ qua các khung hình trong chừng này: trang vừa mở, vừa đổi trang, vừa quay lại. t: performance.now(). */
    skip(t: number, ms: number) { quietUntil = Math.max(quietUntil, t + ms); reset(); },
    /** Mỗi khung hình của trình duyệt gọi một lần; true khi vừa đổi bậc. */
    frame(t: number): boolean {
      if (t < quietUntil) { reset(); return false; }
      const gap = t - last, first = !last;
      last = t;
      if (first || gap > PAUSE_MS) { gaps = []; from = t; return false; }
      gaps.push(gap);
      if (t - from < WINDOW_MS) return false;
      const sorted = gaps.slice().sort((a, b) => a - b);
      const refresh = Math.min(REFRESH_MAX_MS, sorted[Math.floor(sorted.length / 10)]);
      const limit = Math.max(LATE_MIN_MS, refresh * LATE_X);
      const late = gaps.filter((g) => g > limit).length / gaps.length;
      gaps = []; from = t;
      const locked = TIERS[s.tier].fps <= 30 && sorted[Math.floor(sorted.length / 10)] >= LOCK_MIN_MS
        && sorted[Math.floor(sorted.length * 0.9)] <= LOCK_MAX_MS;
      slow = late > LATE_SHARE && !locked ? slow + 1 : 0;
      return slow >= SLOW_WINDOWS && down();
    },
    /** GPU vẽ một khung hình quá lâu (trung vị của nhiều mẫu): xuống bậc ngay; true khi đổi được. */
    gpuSlow: down,
    /** Đủ lâu từ lần đổi bậc trước thì thử lên một bậc; true khi vừa lên. */
    retry(): boolean {
      if (!s.tier || now() - s.at < s.wait) return false;
      set(s.tier - 1, s.wait);
      raised = true;
      return true;
    },
  };
}

/** Bậc của máy này, nhớ trong localStorage. */
export function devicePace(): Pace {
  let store: Store | null = null;
  try { store = localStorage; }
  catch (e) { console.warn("backdrop: localStorage bị chặn, bậc chỉ giữ trong phiên này", e); }
  return makePace(() => Date.now(), store);
}
