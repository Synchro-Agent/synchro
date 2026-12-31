// Mức nỗ lực thật của từng model, theo tài liệu công khai của hãng (tháng 12/2026): bộ chọn chỉ hiện mức có tác dụng,
// và máy chủ chỉ gửi mức model nhận. Hãng tự báo khả năng (Claude, danh sách model của Codex) thì tin lời hãng hơn
// bảng này. "ultra" chỉ có khi hãng tự báo cho tài khoản, bảng này không đoán.
// - Claude: năm mức từ 4.7; Opus 4.6 và Sonnet 4.6 không có xhigh; Opus 4.5 tới high; đời cũ hơn không có.
// - OpenAI: max từ GPT-5.6; xhigh từ 5.2; GPT-5 và 5.1 tới high; bản pro bắt đầu từ medium; GPT-4, bản chat không có.
// - Gemini: low / medium / high; thêm xhigh ở Neon, Helium, Hydrogen; thêm minimal ở các bản Flash và Helium.
// - Grok: xhigh từ 4.6; 4.5 tới high; 4.3 chỉ low, medium; đời cũ hơn không có.
// - DeepSeek: low, high, max. Nhà cung cấp tương thích: Synchro không gửi mức nào nên không có gì để chọn.
// Chỉ máy chủ dùng: trình duyệt nhận kết quả đã tính ở ModelInfo.efforts.
import { EFFORTS, effortsFor, type Effort } from "./catalog";

const upTo = (top: Effort, from: Effort = "low") => EFFORTS.slice(EFFORTS.indexOf(from), EFFORTS.indexOf(top) + 1);
/** Số phiên bản trong mã model: "gpt-5.6-sol" → 5.6, "claude-opus-4-7" → 4.7, "gpt-6-luna" → 6. */
const verOf = (id: string, re: RegExp) => {
  const m = re.exec(id);
  return m ? Number(m[1]) + Number(m[2] ?? 0) / 10 : null;
};

function claude(id: string): Effort[] {
  if (/mythos-preview|opus-4-6|sonnet-4-6/.test(id)) return ["low", "medium", "high", "max"];
  if (/opus-4-5/.test(id)) return upTo("high");
  // Claude 3 ghi số trước tên dòng (claude-3-5-haiku); số ngày (…-4-20250514) không phải số phiên bản.
  if (/claude-[123]\b/.test(id)) return [];
  const v = verOf(id, /(?:fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d)(?!\d))?/);
  return v !== null && v < 4.7 ? [] : upTo("max");
}
function openai(id: string): Effort[] {
  if (/^o\d/.test(id)) return /^o1-(?:mini|preview)/.test(id) ? [] : upTo("high");
  if (/chat/.test(id)) return [];
  const v = verOf(id, /^gpt-(\d+)(?:\.(\d+))?/);
  if (v === null) return upTo("high");
  if (v < 5) return [];
  if (v < 5.1 && /-pro\b/.test(id)) return ["high"];
  if (/codex-max/.test(id)) return upTo("extra");
  return upTo(v >= 5.6 ? "max" : v >= 5.2 ? "extra" : "high", /-pro\b/.test(id) ? "medium" : "low");
}
function gemini(id: string): Effort[] {
  if (/helium/.test(id)) return upTo("extra", "minimal");
  if (/neon|hydrogen/.test(id)) return upTo("extra");
  if (/gemini-3-pro/.test(id)) return ["low", "high"];
  if (/gemini-3(?:\.[156])?-flash/.test(id)) return upTo("high", "minimal");
  return upTo("high");
}
function grok(id: string): Effort[] {
  if (/multi-agent/.test(id)) return upTo("extra");
  const v = verOf(id, /^grok-(\d+)(?:\.(\d)(?!\d))?/);
  if (v === null) return [];
  return v >= 4.6 ? upTo("extra") : v === 4.5 ? upTo("high") : v === 4.3 ? upTo("medium") : [];
}

/** Tên mức của hãng → mức của Synchro ("xhigh" là "extra"); mức Synchro không dùng (none) thì bỏ. */
export const fromVendor = (levels: string[]): Effort[] =>
  EFFORTS.filter((e) => levels.includes(e === "extra" ? "xhigh" : e));

/**
 * Các mức của một model. kind: hãng; id: mã model ở API của hãng (không có hoặc "default": model mặc định của gói).
 * said: các mức hãng tự báo cho model này, theo tên của hãng.
 */
export function effortLevels(kind: string, id?: string, said?: string[] | null): Effort[] {
  if (said) return fromVendor(said);
  const m = (id ?? "").toLowerCase().replace(/^models\//, "");
  if (kind === "compatible" || kind === "mock") return [];
  if (!m || m === "default") return effortsFor(kind);
  return kind === "anthropic" ? claude(m) : kind === "openai" ? openai(m) : kind === "google" ? gemini(m)
    : kind === "xai" ? grok(m) : effortsFor(kind);
}
