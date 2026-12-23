// Hồ sơ năng lực của từng model cho Orchestra: chín thế mạnh chấm 0-10, dùng để giao mỗi nhánh việc cho model hợp nhất.
// Điểm gốc là dữ liệu (bảng theo hạng, theo hãng, theo gói bên dưới), giống cách router.ts chấm chất lượng theo loại
// việc; điểm học được từ kết quả thật (việc qua được bước duyệt hay phải làm lại, lỗi, thời gian chạy) cộng thêm lên
// trên, để model hay hỏng một loại việc tự tụt hạng cho loại việc đó mà không ai phải sửa bảng.
import "server-only";
import { codeOnly, isFrontier, parseId, tierOf } from "../../shared/modelrules";
import { profileOf } from "../router";

export const SKILLS = ["reason", "code", "write_vi", "vision", "search", "longctx", "speed", "cost", "tools"] as const;
export type Skill = (typeof SKILLS)[number];
export type Caps = Record<Skill, number>;
export const isSkill = (x: unknown): x is Skill => typeof x === "string" && (SKILLS as readonly string[]).includes(x);

// Hạng của model (như router.ts): model nhanh rẻ, viết tốt việc ngắn; hạng mạnh nhất suy luận và viết code giỏi nhất
// nhưng chậm, đắt.
const TIER: Record<"fast" | "balanced" | "strong" | "frontier", Caps> = {
  fast: { reason: 5.5, code: 5.5, write_vi: 6.2, vision: 5, search: 5, longctx: 6, speed: 9, cost: 9, tools: 5.5 },
  balanced: { reason: 7, code: 7, write_vi: 7.3, vision: 6, search: 5.5, longctx: 7, speed: 7, cost: 7, tools: 7 },
  strong: { reason: 8.6, code: 8.6, write_vi: 8.4, vision: 6.8, search: 6, longctx: 8, speed: 5, cost: 4, tools: 8.3 },
  frontier: {
    reason: 9.3, code: 9.2, write_vi: 8.8, vision: 7.3, search: 6, longctx: 8.5, speed: 4, cost: 2, tools: 8.8,
  },
};
// Thế mạnh của hãng (cùng tinh thần EDGE của router.ts): Claude viết code và dùng công cụ, GPT suy luận, Gemini đọc ảnh
// và tài liệu dài, Grok và Gemini có dữ liệu mới, DeepSeek rẻ mà code / suy luận khá.
const VENDOR: Record<string, Partial<Caps>> = {
  anthropic: { code: 0.7, tools: 0.6, write_vi: 0.4, reason: 0.2, longctx: 0.2 },
  openai: { reason: 0.7, code: 0.4, tools: 0.3, write_vi: 0.2 },
  google: { vision: 2, longctx: 1.2, search: 0.6, speed: 0.4, write_vi: 0.3, reason: 0.2 },
  xai: { reason: 0.4, search: 0.6, speed: 0.3 },
  deepseek: { code: 0.5, reason: 0.5 },
  other: {},
};
// Nét riêng của từng dòng model trong hạng của nó. Khóa là chữ trong tên dòng, không kèm số phiên bản, nên đời sau
// (GPT-6.4 Astra, Opus 6, Gemini Helium mới…) tự nhận hồ sơ của dòng. Chênh nhỏ: hạng và hãng vẫn quyết phần lớn, phần
// này chỉ phân xử giữa các model cùng hạng.
const FAMILY: Record<string, Partial<Caps>> = {
  opus: { code: 0.2, tools: 0.1, longctx: 0.2 }, sonnet: { code: 0.3, tools: 0.2 },
  astra: { reason: 0.2, code: 0.1 }, sol: { reason: 0.1 }, luna: { speed: 0.2 },
  // Terra là bản phụ giữa các bậc của OpenAI: đứng sau Sol khi cả hai cùng có.
  terra: { reason: -0.2, code: -0.2, write_vi: -0.2 },
  helium: { speed: 0.3, vision: 0.2 }, hydrogen: { speed: 0.4 }, carbon: { reason: 0.2, longctx: 0.3 },
};
// Hạn mức gói mà mỗi lượt lấy đi, theo hạng. Gói không tính tiền từng token nhưng hạn mức có hạn và model lớn ngốn
// nhanh gấp nhiều lần: coi mọi model của gói gần như miễn phí thì việc nhỏ cũng về model mạnh nhất.
const QUOTA = [1, 3, 6, 9] as const;
// Gói subscription chạy CLI chính chủ có công cụ tìm web dựng sẵn; lời gọi bằng khóa API của Orchestra là lời gọi một
// lần không công cụ, nên việc tra cứu dữ liệu mới nên về tay gói. Antigravity, Codex chỉ trả chữ khi xong nên chậm hơn
// cảm nhận.
const VIA: Record<string, Partial<Caps>> = {
  claude: { search: 2 }, codex: { search: 2, speed: -0.6 }, agy: { search: 2.4, speed: -1 }, grok: { search: 2.4 },
  api: { search: -1.5 },
};

const clamp = (x: number, lo = 0, hi = 10) => Math.max(lo, Math.min(hi, x));
const cliOf = (key: string) => /^sub-([a-z]+)\//.exec(key)?.[1] ?? null;

/** Hạng của model: 0 nhanh, 1 cân bằng, 2 mạnh, 3 mạnh nhất (luật chung ở shared/modelrules.ts, theo dòng model). */
export const levelOf = (key: string): 0 | 1 | 2 | 3 =>
  (isFrontier(key) ? 3 : ({ fast: 0, balanced: 1, strong: 2 } as const)[tierOf(key)]);

/** Điểm gốc của một model (chưa tính phần học được). */
export function baseCaps(key: string): Caps {
  const p = profileOf(key);
  const t = TIER[p.frontier ? "frontier" : p.tier];
  const v = VENDOR[p.vendor] ?? {};
  const via = VIA[cliOf(key) ?? "api"] ?? {};
  const own = parseId(key).family.split("-").map((w) => FAMILY[w]).filter(Boolean);
  const out = {} as Caps;
  for (const s of SKILLS) out[s] = t[s] + (v[s] ?? 0) + (via[s] ?? 0) + own.reduce((a, f) => a + (f[s] ?? 0), 0);
  // Chi phí: khóa API theo bảng của router (tiền thật), gói theo hạn mức mỗi hạng lấy đi. 10 là gần như không tốn thêm.
  out.cost = clamp(10 - (p.sub ? QUOTA[levelOf(key)] : p.cost) * 0.75);
  // Model chỉ viết code (grok-build, codex, coder…) không nhận việc khác.
  if (codeOnly(key)) for (const s of SKILLS) if (s !== "code" && s !== "speed" && s !== "cost") out[s] -= 3;
  for (const s of SKILLS) out[s] = Math.round(clamp(out[s]) * 10) / 10;
  return out;
}

/**
 * Thống kê kết quả thật theo model và thế mạnh: n lần, ok lần qua được (không lỗi, không bị duyệt trả lại), ms tổng
 * thời gian, at: lần ghi gần nhất.
 */
export type Stat = { n: number; ok: number; ms: number; at?: number };
export type Learned = Record<string, Partial<Record<Skill, Stat>>>;

/**
 * Hồ sơ đã cộng phần học được. Tỷ lệ qua dưới 85% kéo điểm xuống (tối đa 2 điểm), cao hơn thì cộng nhẹ (tối đa 0,5):
 * bảng gốc vốn đã xếp model mạnh lên trên, kết quả tốt chỉ xác nhận. Ít mẫu thì nhẹ tay (đủ 10 lần mới tính trọn). Tốc
 * độ tính theo thời gian trung bình thật của các nhánh việc.
 * Kết quả cũ phai dần (hai tuần giảm một nửa): model bị tụt điểm thì không được giao việc nữa nên không bao giờ có kết
 * quả mới để gỡ lại, vài lần hỏng cũ sẽ đẩy loại việc đó lên model lớn mãi mãi. Bản ghi chưa có mốc giờ tính một nửa.
 */
const HALF_LIFE = 14 * 86_400_000;
const fade = (st: Stat, now: number) => (st.at ? 0.5 ** (Math.max(0, now - st.at) / HALF_LIFE) : 0.5);
export function capsOf(key: string, learned?: Learned, now = Date.now()): Caps {
  const c = baseCaps(key), l = learned?.[key];
  if (!l) return c;
  let n = 0, ms = 0, fresh = 0;
  for (const s of SKILLS) {
    const st = l[s];
    if (!st || !st.n) continue;
    n += st.n; ms += st.ms; fresh = Math.max(fresh, fade(st, now));
    if (s === "speed" || s === "cost") continue;
    const w = Math.min(1, st.n / 10) * fade(st, now);
    c[s] = Math.round(clamp(c[s] + clamp((st.ok / st.n - 0.85) * 5, -2, 0.5) * w) * 10) / 10;
  }
  if (n >= 3) {
    const avg = ms / n;
    const by = avg < 20_000 ? 0.5 : avg > 180_000 ? -2 : avg > 90_000 ? -1 : 0;
    c.speed = Math.round(clamp(c.speed + by * fresh) * 10) / 10;
  }
  return c;
}

/**
 * Ghi một kết quả vào bảng học (hàm thuần: trả bảng mới). Giữ tối đa 200 lần gần nhất cho mỗi ô để model đã sửa lỗi
 * được tính lại.
 */
export function noteStat(
  learned: Learned, key: string, needs: Skill[], ok: boolean, ms: number, now = Date.now(),
): Learned {
  const row = { ...(learned[key] ?? {}) };
  for (const s of new Set<Skill>([...needs, "speed"])) {
    const st = row[s] ?? { n: 0, ok: 0, ms: 0 };
    const keep = st.n >= 200 ? 199 / st.n : 1;
    row[s] = {
      n: Math.round(st.n * keep) + 1,
      ok: Math.round(st.ok * keep) + (ok ? 1 : 0),
      ms: Math.round(st.ms * keep) + Math.max(0, ms),
      at: now,
    };
  }
  return { ...learned, [key]: row };
}

/** Điểm hợp việc: trung bình các thế mạnh việc cần. */
export const fitOf = (c: Caps, needs: Skill[]) =>
  (needs.length ? needs.reduce((a, s) => a + c[s], 0) / needs.length : c.reason);
