// Gọi model theo từng nhà cung cấp (chỉ chạy ở máy chủ): Anthropic dùng API Messages gốc,
// OpenAI dùng API Responses (chạy được mọi model chat, kể cả dòng -pro không có ở /chat/completions),
// Gemini và các nhà cung cấp tương thích OpenAI dùng /chat/completions.
import "server-only";
import type { Target } from "./providers";
import type { Effort } from "../shared/catalog";
import { noteResponse, type CallTime } from "./usage";
import { noteProviderResponse } from "./tracing";
import { learnFromRetry, modelParams } from "./modelreg";
import { visionUnsupported } from "../shared/modelrules";
import { classify, noteOddRefusal } from "./ai/errors";
import { fitClaudeImages, repairClaudeImages } from "./ai/claudeimages";
import { SHAPE_ERR, tidyHistory } from "./ai/claudehistory";

// Đo thời gian tới byte đầu tiên của hãng cho từng lượt chat (tracing.ts): từ lúc gửi tới lúc có header phản hồi.
async function timed(kind: string, f: () => Promise<Response>): Promise<Response> {
  const t0 = Date.now(), r = await f();
  noteProviderResponse(kind, t0, r.status);
  return r;
}

/** Tham số riêng của model theo sổ model (khả năng hãng báo, điều học được khi thử, kế thừa trong dòng). Không có thì gọi như trước giờ. */
const paramsOf = (t: { provider?: string; model?: string }) => { try { return modelParams(t.provider, t.model); } catch { return undefined; } };

/** kind: "vendor" hãng trả mã lỗi; "net" đường truyền tới hãng bị rớt; "refused" bộ lọc an toàn của hãng từ chối;
 *  "empty" model trả lời rỗng; "modelGone" hãng không còn model này. detail: chữ thô để xem ở phần
 *  chi tiết. wrote: đã có chữ hiện ra trước khi rớt. */
export type ErrInfo = { kind?: "vendor" | "net" | "refused" | "empty" | "modelGone"; detail?: string; wrote?: boolean };
export class HttpErr extends Error {
  constructor(public status: number, m: string, public info: ErrInfo = {}) { super(m); }
}

// ---- Đường truyền tới hãng bị rớt ----
// "fetch failed", ECONNRESET, luồng chữ đứt giữa chừng… là lỗi mạng thoáng qua, không phải hãng từ chối: gọi lại gần
// như luôn được. Trước đây một lần rớt ở bước thứ hai làm hỏng cả lượt dài và hiện nguyên chữ "fetch failed".
const DROP = new RegExp([
  "fetch failed", "network ?error", "socket hang up", "terminated", "other side closed", "premature close",
  "ECONN(?:RESET|REFUSED|ABORTED)", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "ENOTFOUND", "ENETUNREACH", "EHOSTUNREACH",
  "UND_ERR_\\w+",
].join("|"), "i");
// Hãng nhận yêu cầu rồi im lặng cả năm phút: gọi lại chỉ khiến người dùng chờ thêm chừng ấy, để Tự động đổi model.
const SILENT = /UND_ERR_(?:HEADERS|BODY)_TIMEOUT/;
export const NET_LOST = "Mất kết nối tới model. Synchro đã tự thử lại mà chưa nối được. Hãy bấm Thử lại.";
/** Luồng chữ của hãng kết thúc mà chưa có dấu hoàn tất: kết nối đứt giữa chừng. */
class StreamCut extends Error { constructor() { super("terminated: stream ended early"); } }
const errText = (e: unknown) => {
  const x = e as { message?: string; code?: string; cause?: { message?: string; code?: string } } | null;
  return [x?.message, x?.code, x?.cause?.message, x?.cause?.code].filter(Boolean).join(" · ");
};
export const isDrop = (e: unknown) =>
  !(e instanceof HttpErr) && (e as Error)?.name !== "AbortError" && DROP.test(errText(e));
const DROP_WAITS = [500, 2000, 5000];
/** Nghỉ ms; bấm Dừng hay nhắn thêm (signal) thì thôi chờ ngay, như một lời gọi model bị hủy. */
const rest = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  const stop = () => { clearTimeout(t); no(new DOMException("Đã dừng", "AbortError")); };
  const t = setTimeout(() => { signal?.removeEventListener("abort", stop); ok(); }, ms);
  if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, { once: true });
});
/**
 * Một lần gọi model chịu được rớt mạng: chưa có chữ nào hiện ra thì nghỉ ngắn rồi gọi lại (tối đa ba lần). Đã có chữ
 * thì không gọi lại ở đây, chữ sẽ bị lặp: báo lỗi kind "net", wrote để vòng lặp công cụ viết tiếp từ phần đó.
 */
async function steady<T>(
  who: string, signal: AbortSignal | undefined, onDelta: OnDelta | undefined, call: (d?: OnDelta) => Promise<T>,
): Promise<T> {
  for (let n = 0; ; n++) {
    let wrote = false;
    const d = onDelta && ((t: string) => { if (t) wrote = true; onDelta(t); });
    try { return await call(d); }
    catch (e) {
      if (signal?.aborted || !isDrop(e)) throw e;
      const detail = errText(e).slice(0, 300);
      console.warn(`[net] ${who} rớt kết nối (lần ${n + 1}${wrote ? ", đang viết dở" : ""}): ${detail}`);
      if (wrote || n >= DROP_WAITS.length || SILENT.test(detail)) {
        throw new HttpErr(502, NET_LOST, { kind: "net", detail, wrote });
      }
      await rest(DROP_WAITS[n], signal);
    }
  }
}

type Blk = { type: string; text?: string; media_type?: string; data?: string; name?: string; fallbackText?: string; fallbackImages?: string[] };
// Chuyển khối nội dung chung → định dạng từng nhà cung cấp.
export const toAnthropic = (c: unknown) => !Array.isArray(c) ? c : (c as Blk[]).map((b) =>
  b.type === "image" ? { type: "image", source: { type: "base64", media_type: b.media_type, data: b.data } }
  : b.type === "document" ? { type: "document", title: b.name, source: { type: "base64", media_type: b.media_type, data: b.data } } : b);
export const toOpenAI = (c: unknown) => !Array.isArray(c) ? c : (c as Blk[]).map((b) =>
  b.type === "image" ? { type: "image_url", image_url: { url: `data:${b.media_type};base64,${b.data}` } }
  : b.type === "document" ? { type: "text", text: `<file name="${b.name}">\n${b.fallbackText ?? "(PDF scan: xem các ảnh trang đính kèm)"}\n</file>` } : b);
// API Responses của OpenAI đọc thẳng PDF gốc (chữ và hình từng trang, kể cả PDF scan): gửi tệp nguyên dạng, không đổi thành chữ.
export const toResponses = (c: unknown) => !Array.isArray(c) ? c : (c as Blk[]).map((b) =>
  b.type === "image" ? { type: "image_url", image_url: { url: `data:${b.media_type};base64,${b.data}` } }
  : b.type === "document" ? { type: "input_file", filename: b.name ?? "file.pdf", file_data: `data:${b.media_type ?? "application/pdf"};base64,${b.data}` } : b);
export const withPages = (c: unknown) => !Array.isArray(c) ? c : (c as Blk[]).flatMap((b) => b.type === "document" && b.fallbackImages ? [b, ...b.fallbackImages.map((d) => ({ type: "image", media_type: "image/jpeg", data: d }))] : [b]);

// Model có suy luận (Claude, GPT, Gemini, Grok, DeepSeek) tính cả token suy nghĩ vào giới hạn đầu ra: để rộng tay để câu trả lời không bị cụt hoặc rỗng.
// Hãng báo trần token đầu ra của model (Anthropic max_tokens, Gemini outputTokenLimit): không vượt trần đó.
export const outCap = (t: Target, n: number) => {
  const v = t.kind === "openai" || t.kind === "google" || t.kind === "anthropic" || t.kind === "xai" || t.kind === "deepseek" ? Math.max(n, 16000) : n;
  const max = paramsOf(t)?.maxOut;
  return max && max > 0 ? Math.min(v, max) : v;
};
/** Trần đầu ra cho một bước của vòng công cụ: tham số công cụ (cả nội dung tệp, mã dựng PDF) cùng phần suy nghĩ thích
 *  ứng nằm chung trần này; 16000 từng làm lời gọi run_code dài bị cắt giữa chừng. Chỉ nâng khi hãng báo trần của model
 *  (model cũ trần thấp trả 400 nếu gửi quá). */
export const TOOL_OUT = 64000;
export const toolOutCap = (t: Target, n: number) => {
  const max = paramsOf(t)?.maxOut;
  return max && max > 0 ? Math.min(Math.max(n, TOOL_OUT), max) : outCap(t, n);
};

/** Hãng từ chối nội dung của yêu cầu: kết nối vẫn tốt, chỉ model này không làm. */
export const REFUSED = "Model này từ chối yêu cầu theo chính sách nội dung của hãng, kết nối vẫn bình thường. "
  + "Hãy chọn model khác hoặc viết lại yêu cầu.";
// Từ chối nội dung xét trước mã lỗi: xAI trả nó kèm 403, từng hiện thành "Khóa API bị từ chối" nên người dùng đi đổi
// một khóa đang tốt. Trả 502 vì đây không phải lỗi khóa hay quyền của cả hãng.
const refusal = (raw: string, status: number | null, detail: string) =>
  classify(raw, status) === "refusal" ? new HttpErr(502, REFUSED, { kind: "refused", detail }) : null;
/** Hãng không còn model này. */
export const MODEL_GONE_SAY = "Hãng không còn cung cấp model này. Hãy chọn model khác.";
const HEAD: Record<number, string> = {
  401: "Khóa API bị từ chối (401): ", 403: "Khóa API bị từ chối (403): ",
  402: "Khóa API đã hết số dư, cần nạp thêm ở trang của nhà cung cấp (402): ",
  404: "Không tìm thấy model hoặc địa chỉ API (404): ",
  429: "Nhà cung cấp đang giới hạn lượt gọi hoặc hết hạn mức (429): ",
};
/** Câu cho người dùng của các mã trên. Chữ của hãng đi sau HEAD là tiếng Anh, có khi kèm mã tổ chức của khóa: chỉ quản
 *  trị viên thấy, ở phần chi tiết của thẻ lỗi. */
const KEY_BAD = "Khóa API của hãng này bị từ chối. Quản trị viên cần kiểm tra khóa ở Cài đặt → Providers. "
  + "Trong lúc chờ, hãy chọn model khác.";
const SAY: Record<number, string> = {
  401: KEY_BAD, 403: KEY_BAD,
  402: "Khóa API của hãng này đã hết số dư, quản trị viên cần nạp thêm. Trong lúc chờ, hãy chọn model khác.",
  404: "Không tìm thấy model này ở địa chỉ API của hãng. Hãy chọn model khác.",
  429: "Hãng của model này đang giới hạn lượt gọi hoặc đã hết hạn mức. Hãy thử lại sau ít phút hoặc chọn model khác.",
};
// Đọc lỗi của nhà cung cấp thành một câu ngắn dễ hiểu.
async function fail(r: Response, model: string): Promise<never> {
  const text = await r.text(), detail = text.slice(0, 500);
  let msg = text.slice(0, 400), code = "", plain = false;
  try {
    const j = JSON.parse(text), e = Array.isArray(j) ? j[0]?.error : j.error;
    const said = typeof e === "string" ? e : e?.message ?? j.message;
    if (typeof said === "string" && said) { msg = said; plain = true; }
    code = [e?.code, e?.type].filter((x) => typeof x === "string").join(" ");
  } catch { /* thân không phải JSON (trang lỗi của cổng trung gian): dùng nguyên chữ */ }
  const no = refusal(`${msg}\n${code}`, r.status, detail);
  if (no) throw no;
  // Mã 404 còn có nghĩa là sai địa chỉ API: chỉ khi hãng nêu chính model mới là model đã gỡ. DeepSeek báo bằng mã 400.
  if (r.status === 404 || r.status === 400) {
    if (classify(`${code}: ${msg}`) === "model") throw new HttpErr(404, MODEL_GONE_SAY, { kind: "modelGone", detail });
    noteOddRefusal(`${code}: ${msg}`, model);
  }
  // Trang HTML hay JSON lạ không phải một câu: chỉ để ở phần chi tiết.
  const why = plain || !/^\s*[<{[]/.test(msg) ? msg : r.statusText || `HTTP ${r.status}`;
  throw new HttpErr(r.status, HEAD[r.status] ? HEAD[r.status] + why : msg, { kind: "vendor", detail });
}
/**
 * Câu hiện cho người dùng của một lỗi hãng. message giữ chữ gốc của hãng cho phần xử lý bên trong (thử lại không kèm
 * tham số lạ, học khả năng của model); chữ gốc đó là tiếng Anh hay cả một trang HTML, người dùng không biết phải làm
 * gì.
 */
export function vendorSay(e: HttpErr): string {
  const s = e.status, m = e.message;
  if (e.info.kind !== "vendor" || m === MID_CUT) return m;
  if (SAY[s]) return SAY[s];
  if (s === 413 || /prompt is too long|context[ _-]?length|maximum context|too many tokens|input is too long/i.test(m))
    return "Đoạn chat đã quá dài với model này. Hãy nén đoạn chat, mở đoạn chat mới hoặc chọn model có ngữ cảnh lớn "
      + "hơn.";
  if (s === 529 || classify(m) === "rate")
    return "Hãng của model này đang quá tải. Hãy thử lại sau ít phút hoặc chọn model khác.";
  if (s >= 500) return "Hãng của model này đang gặp sự cố. Hãy thử lại sau ít phút hoặc chọn model khác.";
  return `Hãng không nhận yêu cầu này (mã ${s}). Hãy chọn model khác hoặc mở đoạn chat mới.`;
}

// ---- Truyền chữ theo thời gian thực (SSE) ----
// onDelta nhận từng đoạn chữ model vừa viết. Mỗi hàm gọi dưới đây ghép lại đúng đối tượng như khi không truyền luồng,
// nên phần xử lý phía sau (công cụ, suy luận, chữ ký suy nghĩ của Gemini) không phải đổi gì.
export type OnDelta = (text: string) => void;
// Thời gian của một lời gọi cho bản ghi theo phiên (server/usage.ts CallTime): lúc gửi, và lúc đoạn chữ đầu tiên về khi
// lời gọi chạy dạng luồng.
const callTime = (): CallTime => ({ start: Date.now() });
const firstChunk = (time: CallTime, onDelta: OnDelta): OnDelta => (text) => {
  time.first ??= Date.now();
  onDelta(text);
};
type Sse = { event: string; data: string };
async function* sse(r: Response, signal?: AbortSignal): AsyncGenerator<Sse> {
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const stop = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", stop);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let i: number;
      while ((i = buf.indexOf("\n\n")) !== -1) {
        const raw = buf.slice(0, i); buf = buf.slice(i + 2);
        let event = "", data = "";
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(5).replace(/^ /, "");
        }
        if (data) yield { event, data };
      }
    }
  } finally { signal?.removeEventListener("abort", stop); }
  if (signal?.aborted) throw new DOMException("Đã dừng", "AbortError");
}
const parse = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
// Lỗi giữa luồng (ví dụ quá tải): báo như lỗi HTTP để người dùng thấy câu dễ hiểu.
const MID_CUT = "Kết nối tới model bị ngắt giữa chừng.";
const midErr = (e: { type?: string; message?: string; code?: string } | undefined) => {
  const raw = [e?.message, e?.code, e?.type].filter(Boolean).join("\n"), detail = raw.slice(0, 500);
  return refusal(raw, null, detail)
    ?? new HttpErr(e?.type === "overloaded_error" ? 529 : 502, e?.message ?? MID_CUT, { kind: "vendor", detail });
};

export type ABlock = { type: string; text?: string; id?: string; name?: string; input?: unknown; thinking?: string; signature?: string; data?: string; _json?: string; [k: string]: unknown };
/** Đánh số một nguồn web của lượt (trùng địa chỉ thì cùng số), trả số thứ tự bắt đầu từ 1; 0: không nhận thêm nguồn. */
export type Citer = (url: string, title?: string) => number;
// Số trích dẫn [n] chèn ngay sau đoạn chữ có dẫn nguồn (không chèn giữa từ: dấu cách cuối đoạn đặt sau số).
const marks = (ns: number[]) => [...new Set(ns.filter((n) => n > 0))].map((n) => `[${n}]`).join("");
export const withMarks = (t: string, ns: number[]) => { const m = marks(ns); if (!m) return t; const k = t.search(/\s*$/); return t.slice(0, k) + m + t.slice(k); };
/** Chữ của lượt trả lời: các khối chữ liền nhau (bị cắt bởi trích dẫn) nối thẳng, khối chữ sau một bước khác (tìm web…) sang đoạn mới.
 *  cite: khối chữ có trích dẫn nguồn web (citations của Anthropic) được thêm số [n] trỏ tới nguồn trong danh sách của lượt. */
export function blocksText(blocks: ABlock[], cite?: Citer): string {
  let out = "", prev = "";
  for (const b of blocks) {
    if (b.type === "text" && b.text) {
      const cs = cite && Array.isArray(b.citations) ? (b.citations as { url?: unknown; title?: unknown }[]).filter((c) => typeof c?.url === "string" && /^https?:\/\//.test(c.url)) : [];
      out += (prev && prev !== "text" && out ? "\n\n" : "") + (cs.length ? withMarks(b.text, cs.map((c) => cite!(String(c.url), typeof c.title === "string" ? c.title : ""))) : b.text);
    }
    if (b.type !== "thinking" && b.type !== "redacted_thinking") prev = b.type;
  }
  return out;
}
/** Nguồn trong kết quả tìm web phía máy chủ của Anthropic (khối web_search_tool_result). */
export function searchResults(blocks: ABlock[], cite: Citer) {
  for (const b of blocks) if (b.type === "web_search_tool_result" && Array.isArray(b.content))
    for (const r of b.content as { url?: unknown; title?: unknown }[]) if (typeof r?.url === "string" && /^https?:\/\//.test(r.url)) cite(r.url, typeof r.title === "string" ? r.title : "");
}
// onBlock: báo từng khối khi đã nhận đủ (ví dụ công cụ phía máy chủ bắt đầu tìm web) để nhật ký làm việc hiện đúng lúc.
async function anthropicStream(r: Response, onDelta: OnDelta, signal?: AbortSignal, onBlock?: (b: ABlock) => void) {
  let msg: Record<string, unknown> & { content: ABlock[]; usage?: Record<string, number> } = { content: [] };
  let prev = "", wrote = false, ended = false;
  for await (const ev of sse(r, signal)) {
    const d = parse(ev.data);
    if (!d) continue;
    if (d.type === "message_start") msg = { ...d.message, content: [] };
    else if (d.type === "content_block_start") {
      const t = d.content_block.type;
      msg.content[d.index] = { ...d.content_block, ...(t === "tool_use" || t === "server_tool_use" ? { _json: "" } : {}) };
      if (t === "text" && wrote && prev !== "text") onDelta("\n\n");
      if (t !== "thinking" && t !== "redacted_thinking") prev = t;
    } else if (d.type === "content_block_delta") {
      const b = msg.content[d.index], x = d.delta ?? {};
      if (!b) continue;
      if (x.type === "text_delta") { b.text = (b.text ?? "") + x.text; if (x.text) { wrote = true; onDelta(x.text); } }
      else if (x.type === "input_json_delta") b._json = (b._json ?? "") + (x.partial_json ?? "");
      else if (x.type === "thinking_delta") b.thinking = (b.thinking ?? "") + x.thinking;
      else if (x.type === "signature_delta") b.signature = x.signature;
    } else if (d.type === "content_block_stop") {
      const b = msg.content[d.index];
      if (b && b._json !== undefined) { b.input = b._json ? parse(b._json) ?? {} : {}; delete b._json; }
      if (b) onBlock?.(b);
    } else if (d.type === "message_delta") { Object.assign(msg, d.delta ?? {}); if (d.usage) msg.usage = { ...msg.usage, ...d.usage }; }
    else if (d.type === "message_stop") ended = true;
    else if (d.type === "error") throw midErr(d.error);
  }
  // Luồng hết mà không có lý do dừng: kết nối đứt, câu trả lời (hay tham số công cụ) còn dở, không được coi là xong.
  if (!ended && !msg.stop_reason) throw new StreamCut();
  // Hết max_tokens khi đang viết tham số công cụ: khối công cụ chưa có content_block_stop vẫn mang
  // trường tạm _json. Không chốt lại ở đây thì nó đi vào lịch sử, và mọi lượt sau bị Anthropic từ chối (400 "tool_use._json: Extra inputs").
  msg.content = msg.content.filter(Boolean);
  for (const b of msg.content) if (b._json !== undefined) { b.input = b._json ? parse(b._json) ?? {} : {}; delete b._json; }
  return msg;
}
/** Bỏ các trường tạm (tên bắt đầu bằng "_") khỏi khối nội dung trước khi gửi: lịch sử cũ đã lỡ lưu _json vẫn gửi được. */
function cleanMessages(body: Record<string, unknown>) {
  const ms = body.messages;
  if (!Array.isArray(ms)) return body;
  let dirty = false;
  const next = ms.map((m) => {
    if (!m || !Array.isArray(m.content)) return m;
    if (!m.content.some((b: unknown) => b && typeof b === "object" && Object.keys(b).some((k) => k.startsWith("_")))) return m;
    dirty = true;
    return { ...m, content: m.content.map((b: unknown) => (b && typeof b === "object" ? Object.fromEntries(Object.entries(b).filter(([k]) => !k.startsWith("_"))) : b)) };
  });
  return dirty ? { ...body, messages: next } : body;
}

// Chữ ký khối suy nghĩ (Opus 5.5, Fable 5.2…) gắn với đúng phần lịch sử trước nó; lịch sử bị sửa (dữ liệu cũ, lượt
// trước của Synchro từng lược kết quả trình duyệt) thì hãng trả 400 cho cả lượt. Lưới an toàn: gửi lại một lần, bỏ các
// khối suy nghĩ không còn khớp thay vì hỏng lượt.
const BOUND_ERR = /bound to a different conversation/i;
// Cùng họ lỗi: hãng không nhận khối suy nghĩ trong lịch sử (chữ ký hỏng, khối bị coi là đã sửa).
const HISTORY_ERR = new RegExp([
  BOUND_ERR.source, String.raw`invalid [\`'"]?signature`, String.raw`thinking[\s\S]{0,80}cannot be modified`,
  String.raw`thinking[\s\S]{0,80}must remain`,
].join("|"), "i");
/** Bản yêu cầu không còn khối suy nghĩ nào trong lịch sử; null khi vốn không có khối nào. */
function withoutThinking(body: Record<string, unknown>): Record<string, unknown> | null {
  const ms = Array.isArray(body.messages) ? (body.messages as { role?: string; content?: unknown }[]) : [];
  const th = (b: unknown) => /^(redacted_)?thinking$/.test(String((b as { type?: unknown } | null)?.type));
  if (!ms.some((m) => Array.isArray(m.content) && m.content.some(th))) return null;
  const messages = ms.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.filter((b) => !th(b)) } : m))
    .filter((m) => !Array.isArray(m.content) || m.content.length);
  return { ...body, messages };
}
export const BINDING_BETA = "thinking-binding-controls-2026-08-01";
export const CONTEXT_BETA = "context-management-2025-06-27";
// Lược kết quả công cụ trình duyệt cũ (ảnh chụp, nội dung trang) ở phía máy chủ của Anthropic. Sửa lịch sử ở phía
// Synchro (thay kết quả cũ bằng một dòng) làm chữ ký khối suy nghĩ của Opus 5.5 / Fable 5.2 không còn khớp: hãng trả
// 400 sau vài chục bước, và bộ đệm prompt bị ghi lại mỗi bước. Context editing không tính là sửa lịch sử.
// keep: tên các công cụ không bao giờ bị lược (tệp đã đọc, lệnh đã chạy ở Synchro Code).
export const browserEdits = (keep: string[] = []) => ({
  edits: [{
    type: "clear_tool_uses_20250919", trigger: { type: "input_tokens", value: 60_000 },
    keep: { type: "tool_uses", value: 4 },
    clear_at_least: { type: "input_tokens", value: 10_000 },
    ...(keep.length ? { exclude_tools: keep } : {}),
  }],
});
/** Model Claude của Anthropic (không phải hãng khác dùng chung định dạng API): có context editing. */
export const serverEdits = (t: { model?: string }) => /^claude-/.test(t.model ?? "");
const dropBlocks = (body: Record<string, unknown>) => {
  const th = (body.thinking ?? { type: "adaptive" }) as Record<string, unknown>;
  if (th.type !== "adaptive") return null;
  return { ...body, thinking: { ...th, block_binding: { prefix_mismatch_behavior: "drop_block" } } };
};
export async function anthropicCall(
  t: Target, body: Record<string, unknown>, signal?: AbortSignal, onDelta?: OnDelta, onBlock?: (b: ABlock) => void,
  betas: string[] = [],
) {
  const send = (b: Record<string, unknown>, bs: string[]) => timed("anthropic", () => fetch(`${t.base}/v1/messages`, {
    method: "POST", signal,
    headers: {
      "x-api-key": t.key, "anthropic-version": "2023-06-01", "content-type": "application/json",
      ...(t.workspace ? { "anthropic-workspace-id": t.workspace } : {}),
      ...(bs.length ? { "anthropic-beta": bs.join(",") } : {}),
    },
    body: JSON.stringify({ model: t.model, ...cleanMessages(b), ...(onDelta ? { stream: true } : {}) }),
  }));
  return steady(`anthropic ${t.model}`, signal, onDelta, async (say) => {
    const time = callTime();
    // Chỉnh trước khi gửi: vị trí ảnh hãng nêu trong lỗi (messages.N) phải khớp đúng bản đã gửi.
    let req = tidyHistory(body), bs = betas, keep: (() => void) | undefined;
    let r = await send(await fitClaudeImages(req), bs);
    // Mỗi cách sửa dùng một lần rồi gửi lại, nên nhiều nhất năm lần gửi. Xét lại lỗi sau mỗi lần: sửa ảnh làm lịch sử
    // khác đi, và hãng có thể báo tiếp chữ ký khối suy nghĩ không còn khớp.
    const left = new Set(["drop", "bare", "shape", "images"]);
    const once = (k: string) => left.delete(k);
    while (r.status === 400 && left.size) {
      const said = await r.clone().text().catch((e: Error) => {
        console.warn(`[anthropic] ${t.model}: không đọc được nội dung lỗi 400: ${e.message}`);
        return "";
      });
      const again = BOUND_ERR.test(said) && once("drop") ? dropBlocks(req) : null;
      // Hãng vẫn từ chối lịch sử: gửi lại không kèm khối suy nghĩ nào (chữ và kết quả công cụ giữ nguyên).
      const bare = !again && HISTORY_ERR.test(said) && once("bare")
        ? withoutThinking({ ...req, thinking: body.thinking }) : null;
      const shaped = !again && !bare && SHAPE_ERR.test(said) && once("shape") ? tidyHistory(req, true) : null;
      if (shaped && shaped !== req) {
        console.warn(`[anthropic] ${t.model}: lịch sử còn lần tìm web dở dang, gửi lại không kèm lần đó`);
        req = shaped;
        r = await send(await fitClaudeImages(req), bs);
        continue;
      }
      const fixed = !again && !bare && /invalid_request_error/.test(said) && once("images")
        ? await repairClaudeImages(req, said) : null;
      if (again) {
        console.warn(`[anthropic] ${t.model}: khối suy nghĩ không khớp lịch sử, gửi lại và bỏ các khối đó`);
        req = again;
        bs = [...new Set([...betas, BINDING_BETA])];
      } else if (bare) {
        console.warn(`[anthropic] ${t.model}: lịch sử vẫn bị từ chối, gửi lại không kèm khối suy nghĩ`);
        req = bare;
        bs = betas;
      } else if (fixed) {
        console.warn(`[anthropic] ${t.model}: ảnh bị từ chối, sửa ảnh rồi gửi lại: ${said.slice(0, 300)}`);
        req = fixed.body;
        keep = fixed.keep;
      } else break;
      r = await send(await fitClaudeImages(req), bs);
    }
    if (r.ok) keep?.();
    if (!r.ok) await fail(r, t.model);
    const j = say ? await anthropicStream(r, firstChunk(time, say), signal, onBlock) : await r.json();
    noteResponse(t.provider ?? "unknown", t.model, j, time);
    return j;
  });
}
// Mức nỗ lực → tham số của từng hãng ("extra" là xhigh). Gemini chỉ tới high (đã hạ sẵn ở clampEffort). Không chọn thì để model dùng mặc định.
// Grok: reasoning_effort low / medium / high / xhigh, chỉ từ Grok 4.5 trở lên (và bản nhiều agent); DeepSeek: low / high / max.
// Sổ model (server/modelreg.ts): model hãng báo không có mức nỗ lực thì không gửi; chỉ có một số mức thì hạ xuống mức gần nhất nó nhận;
// model dùng chế độ suy nghĩ thích ứng (Claude đời mới) thì gửi thinking: { type: "adaptive" } cùng mức nỗ lực.
const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const fitLevel = (v: string, ok?: string[] | null) => (!ok?.length || ok.includes(v) ? v : [...ok].sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b)).filter((x) => LEVELS.indexOf(x) <= LEVELS.indexOf(v)).pop() ?? ok[0]);
export function effortParams(t: Pick<Target, "kind"> & { model?: string; provider?: string }, e?: Effort): Record<string, unknown> {
  if (!e) return {};
  const v0 = e === "extra" ? "xhigh" : e;
  const p = paramsOf(t);
  if (p?.effort && !p.effort.length) return t.kind === "anthropic" && p.thinking === "adaptive" ? { thinking: { type: "adaptive" } } : {};
  const v = t.kind === "anthropic" ? fitLevel(v0, p?.effort) : v0;
  if (t.kind === "anthropic") return { ...(p?.thinking === "adaptive" ? { thinking: { type: "adaptive" } } : {}), output_config: { effort: v } };
  if (t.kind === "openai") return { reasoning: { effort: v } };
  if (t.kind === "google") return { reasoning_effort: v === "xhigh" || v === "max" ? "high" : v };
  if (t.kind === "xai") return t.model && !grokEffort(t.model) ? {} : { reasoning_effort: v === "max" ? "xhigh" : v };
  if (t.kind === "deepseek") return { reasoning_effort: v === "max" ? "max" : v === "low" ? "low" : "high" };
  return {};
}

// ---- Grok (xAI) và DeepSeek qua /chat/completions ----
/** Grok nhận reasoning_effort từ 4.5 trở lên (và bản nhiều agent); model cũ hơn không có tham số này. */
const grokEffort = (model: string) => /^grok-(4\.[5-9]|[5-9])|multi-agent/i.test(model);
/** DeepSeek Flash đọc được ảnh; V4 Pro chỉ nhận chữ. */
export const deepseekVision = (model: string) => /flash|vision/i.test(model);
const NO_IMAGE = "[Ảnh đính kèm: model này chỉ đọc chữ nên không xem được ảnh. Nói với người dùng chọn DeepSeek Flash hoặc model khác nếu cần đọc ảnh.]";
/** Thay ảnh bằng một dòng ghi chú (model không nhận ảnh trả lỗi 400 cho cả lượt). */
export function textOnly(msgs: unknown[]): unknown[] {
  return msgs.map((m) => {
    const x = m as { content?: unknown };
    if (!Array.isArray(x.content) || !(x.content as { type?: string }[]).some((p) => p.type === "image_url")) return m;
    return { ...x, content: (x.content as { type?: string }[]).map((p) => (p.type === "image_url" ? { type: "text", text: NO_IMAGE } : p)) };
  });
}
/**
 * Chỉnh yêu cầu /chat/completions cho từng hãng trước khi gửi:
 * - DeepSeek ở chế độ suy nghĩ có công cụ đòi gửi lại reasoning_content của mọi lượt trả lời trước (thiếu là lỗi 400). Bước gọi công cụ
 *   trong lượt này đã giữ nguyên reasoning_content; lượt cũ trong lịch sử của Synchro chỉ còn chữ nên điền chuỗi rỗng.
 * - DeepSeek V4 Pro không đọc ảnh: thay ảnh bằng ghi chú. Grok: bỏ reasoning_content khi gửi lại (suy luận của Grok đã mã hóa ở máy chủ).
 */
export function compatBody(t: Pick<Target, "kind" | "model"> & { provider?: string }, body: Record<string, unknown>): Record<string, unknown> {
  // Model hãng báo (hoặc lần thử cho thấy) chỉ đọc chữ: thay ảnh bằng ghi chú thay vì để cả lượt lỗi 400.
  if (paramsOf(t)?.vision === false && Array.isArray(body.messages)) body = { ...body, messages: textOnly(body.messages as unknown[]) };
  if (t.kind !== "deepseek" && t.kind !== "xai") return body;
  let msgs = Array.isArray(body.messages) ? (body.messages as unknown[]) : [];
  if (t.kind === "deepseek") {
    // Sổ model biết model DeepSeek mới đọc được ảnh (thử đạt) thì giữ ảnh; không biết thì theo tên (Flash / vision).
    if (paramsOf(t)?.vision !== true && !deepseekVision(t.model)) msgs = textOnly(msgs);
    if (Array.isArray(body.tools) && body.tools.length) msgs = msgs.map((m) => { const x = m as { role?: string; reasoning_content?: unknown }; return x.role === "assistant" && typeof x.reasoning_content !== "string" ? { ...x, reasoning_content: "" } : m; });
  } else msgs = msgs.map((m) => { const x = m as { role?: string; reasoning_content?: unknown }; if (x.role !== "assistant" || x.reasoning_content === undefined) return m; const { reasoning_content: _r, ...rest } = x; return rest; });
  return { ...body, messages: msgs };
}
/** Grok chỉ nhận ảnh JPG / PNG: ảnh định dạng khác (WebP, GIF…) đổi sang PNG trước khi gửi. */
export async function compatImages(t: Pick<Target, "kind">, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (t.kind !== "xai" || !Array.isArray(body.messages) || !/"data:image\/(?!png|jpe?g)/.test(JSON.stringify(body.messages))) return body;
  const sharp = (await import("sharp")).default;
  const fix = async (url: string) => {
    const m = /^data:image\/([\w.+-]+);base64,([\s\S]*)$/.exec(url);
    if (!m || /^(png|jpe?g)$/i.test(m[1])) return url;
    try { return `data:image/png;base64,${(await sharp(Buffer.from(m[2], "base64"), { animated: false }).png().toBuffer()).toString("base64")}`; } catch { return url; }
  };
  const messages = await Promise.all((body.messages as { content?: unknown }[]).map(async (msg) => {
    if (!Array.isArray(msg.content)) return msg;
    return { ...msg, content: await Promise.all((msg.content as { type?: string; image_url?: { url: string } }[]).map(async (p) => (p.type === "image_url" && p.image_url?.url ? { ...p, image_url: { ...p.image_url, url: await fix(p.image_url.url) } } : p))) };
  }));
  return { ...body, messages };
}
/** Hãng từ chối một tham số Synchro gửi (400): bản yêu cầu bỏ tham số đó để thử lại một lần, hoặc null. */
export function compatRetry(t: Pick<Target, "kind">, body: Record<string, unknown>, msg: string): Record<string, unknown> | null {
  const msgs = Array.isArray(body.messages) ? (body.messages as unknown[]) : [];
  // Model không nhận ảnh (bản mới của hãng đổi khả năng): gửi lại chỉ có chữ. DeepSeek, Grok: mọi lỗi về ảnh như trước giờ; hãng khác chỉ khi
  // hãng nói rõ model không nhận ảnh (ảnh hỏng hay quá lớn thì báo lỗi cho người dùng, không lặng lẽ bỏ ảnh).
  const imageErr = t.kind === "deepseek" || t.kind === "xai" ? /image|vision|multimodal|modalit/i.test(msg) : visionUnsupported(msg);
  if (imageErr && JSON.stringify(msgs).includes('"image_url"')) return { ...body, messages: textOnly(msgs) };
  // Gemini và nhà cung cấp tương thích OpenAI: model mới không nhận mức nỗ lực hay tool_choice thì gửi lại không kèm tham số đó.
  if (t.kind !== "deepseek" && t.kind !== "xai") {
    if (body.reasoning_effort !== undefined && /reasoning|effort/i.test(msg)) { const { reasoning_effort: _e, ...rest } = body; return rest; }
    if (body.tool_choice !== undefined && /tool_choice/i.test(msg)) { const { tool_choice: _c, ...rest } = body; return rest; }
    return null;
  }
  // DeepSeek vẫn báo thiếu suy luận của lượt cũ: tắt chế độ suy nghĩ cho lần gọi này (lịch sử không còn suy luận gốc để gửi lại).
  if (t.kind === "deepseek" && /reasoning/i.test(msg) && (body.thinking as { type?: string } | undefined)?.type !== "disabled") {
    const { reasoning_effort: _e, ...rest } = body;
    return { ...rest, thinking: { type: "disabled" }, messages: msgs.map((m) => { const x = m as { reasoning_content?: unknown }; if (x.reasoning_content === undefined) return m; const { reasoning_content: _r, ...r2 } = x; return r2; }) };
  }
  // Grok: model không nhận reasoning_effort.
  if (t.kind === "xai" && body.reasoning_effort !== undefined && /reasoning|effort/i.test(msg)) { const { reasoning_effort: _e, ...rest } = body; return rest; }
  // Bước cuối (không gọi công cụ nữa) mà hãng không nhận tool_choice: gửi lại không kèm tham số đó.
  if (body.tool_choice !== undefined && /tool_choice/i.test(msg)) { const { tool_choice: _c, ...rest } = body; return rest; }
  return null;
}

// ---- OpenAI Responses API ----
type Item = Record<string, unknown>;
type Part = { type: string; text?: string; image_url?: { url: string }; filename?: string; file_data?: string };
// Tin nhắn dạng chat (role + content) → đầu vào của Responses. Lượt trả lời trước của model ({ items }) và kết quả công cụ được giữ nguyên.
export function respInput(msgs: unknown[]): Item[] {
  return msgs.flatMap((m) => {
    const x = m as { role?: string; content?: unknown; items?: Item[] };
    if (x.items) return x.items;
    if (!x.role) return [x as Item];
    if (!Array.isArray(x.content)) return [{ role: x.role, content: String(x.content ?? "") }];
    const out = x.role === "assistant" ? "output_text" : "input_text";
    return [{ role: x.role, content: (x.content as Part[]).map((p) => (p.type === "image_url" ? { type: "input_image", image_url: p.image_url?.url } : p.type === "input_file" ? { type: "input_file", filename: p.filename, file_data: p.file_data } : { type: out, text: p.text ?? "" })) }];
  });
}
type RespOut = { type: string; content?: { type: string; text?: string }[]; call_id?: string; name?: string; arguments?: string };
// cite: chú thích url_citation của OpenAI (vị trí end_index trong đoạn chữ) thành số [n] ngay sau phần được dẫn.
export function respParse(j: { output?: RespOut[]; status?: string; incomplete_details?: { reason?: string } }, cite?: Citer) {
  const out = j.output ?? [];
  const cited = (c: { text?: string; annotations?: unknown }) => {
    const t = c.text ?? "";
    const an = cite && Array.isArray(c.annotations) ? (c.annotations as { type?: string; url?: unknown; title?: unknown; end_index?: unknown }[]).filter((a) => a?.type === "url_citation" && typeof a.url === "string" && /^https?:\/\//.test(a.url)) : [];
    if (!an.length) return t;
    const at = new Map<number, number[]>();
    for (const a of an) { const e = Math.min(t.length, Math.max(0, Number(a.end_index) || t.length)); at.set(e, [...(at.get(e) ?? []), cite!(String(a.url), typeof a.title === "string" ? a.title : "")]); }
    let r = t;
    for (const e of [...at.keys()].sort((a, b) => b - a)) r = withMarks(r.slice(0, e), at.get(e)!) + r.slice(e);
    return r;
  };
  let text = out.filter((o) => o.type === "message").flatMap((o) => o.content ?? []).filter((c) => c.type === "output_text").map((c) => cited(c as { text?: string; annotations?: unknown })).join("");
  if (!text && j.status === "incomplete" && j.incomplete_details?.reason === "max_output_tokens") text = "Model đã dùng hết giới hạn token khi đang suy nghĩ nên chưa kịp trả lời. Hãy hỏi lại ngắn gọn hơn.";
  const calls = out.filter((o) => o.type === "function_call").map((o) => {
    let input: Record<string, unknown> = {};
    try { input = JSON.parse(o.arguments || "{}"); } catch {}
    return { id: o.call_id!, name: o.name!, input };
  });
  return { text, calls, items: out as Item[] };
}
export const respTools = (tools: { name: string; description: string; input_schema: unknown }[]) => tools.map((x) => ({ type: "function", name: x.name, description: x.description, parameters: x.input_schema }));
// Responses: chữ đến qua response.output_text.delta, đối tượng hoàn chỉnh nằm trong response.completed.
async function responsesStream(r: Response, onDelta: OnDelta, signal?: AbortSignal, onItem?: (it: Item) => void) {
  let done: Record<string, unknown> | null = null;
  for await (const ev of sse(r, signal)) {
    const d = parse(ev.data);
    if (!d) continue;
    if (d.type === "response.output_text.delta" && typeof d.delta === "string") onDelta(d.delta);
    else if (d.type === "response.output_item.done" && d.item) onItem?.(d.item);
    else if (d.type === "response.completed" || d.type === "response.incomplete") done = d.response;
    else if (d.type === "response.failed") throw midErr(d.response?.error);
    else if (d.type === "error") throw midErr(d.error ?? d);
  }
  if (!done) throw new StreamCut();
  return done;
}
export async function responsesCall(t: { base: string; key: string; model: string; provider?: string }, body: Record<string, unknown>, signal?: AbortSignal, onDelta?: OnDelta, onItem?: (it: Item) => void) {
  return steady(`${t.provider ?? "openai"} ${t.model}`, signal, onDelta, async (say) => {
    const time = callTime();
    const r = await timed(t.provider ?? "openai", () => fetch(`${t.base}/responses`, {
      method: "POST", signal,
      headers: { Authorization: `Bearer ${t.key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: t.model, ...body, ...(onDelta ? { stream: true } : {}) }),
    }));
    if (!r.ok) await fail(r, t.model);
    const j = say ? await responsesStream(r, firstChunk(time, say), signal, onItem) : await r.json();
    noteResponse(t.provider ?? "unknown", t.model, j, time);
    return j;
  });
}

// Chat Completions (Gemini và các hãng tương thích OpenAI): ghép chữ và lời gọi công cụ theo index;
// giữ mọi trường khác của lời gọi (ví dụ extra_content.google.thought_signature của Gemini) để gửi lại đúng ở bước sau.
type TCall = { index?: number; id?: string; type?: string; function?: { name?: string; arguments?: string }; [k: string]: unknown };
function deepMerge(a: Record<string, unknown>, b: Record<string, unknown>) {
  for (const [k, v] of Object.entries(b)) {
    if (v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object") deepMerge(a[k] as Record<string, unknown>, v as Record<string, unknown>);
    else if (v !== undefined && v !== null) a[k] = v;
  }
}
async function chatStream(r: Response, onDelta: OnDelta, signal?: AbortSignal) {
  let content = "", finish: string | null = null, usage: unknown = undefined, id = "", ended = false;
  const calls: TCall[] = [];
  const extra: Record<string, unknown> = {};
  for await (const ev of sse(r, signal)) {
    if (ev.data === "[DONE]") { ended = true; break; }
    const d = parse(ev.data);
    if (!d) continue;
    if (d.error) throw midErr(d.error);
    id ||= d.id ?? "";
    if (d.usage) usage = d.usage;
    const ch = d.choices?.[0];
    if (!ch) continue;
    if (ch.finish_reason) finish = ch.finish_reason;
    const x = ch.delta ?? {};
    if (typeof x.content === "string" && x.content) { content += x.content; onDelta(x.content); }
    for (const tc of (x.tool_calls ?? []) as TCall[]) {
      const i = tc.index ?? calls.length;
      const cur = (calls[i] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
      const { index: _i, function: fn, ...rest } = tc;
      if (fn?.name) cur.function!.name = (cur.function!.name ?? "") + fn.name;
      if (fn?.arguments) cur.function!.arguments = (cur.function!.arguments ?? "") + fn.arguments;
      deepMerge(cur, rest);
    }
    // Trường khác của tin nhắn: chuỗi đến từng đoạn (reasoning_content của DeepSeek, Grok) thì nối lại; đối tượng (chữ ký suy nghĩ của Gemini) thì giữ bản cuối.
    for (const [k, v] of Object.entries(x)) if (!["role", "content", "tool_calls"].includes(k) && v != null) extra[k] = typeof v === "string" && typeof extra[k] === "string" ? extra[k] + v : v;
  }
  // Không có finish_reason lẫn [DONE]: kết nối đứt khi đang viết, không được coi phần dở là câu trả lời xong.
  if (!ended && !finish) throw new StreamCut();
  const tool_calls = calls.filter(Boolean);
  return { id, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: content || (tool_calls.length ? null : ""), ...(tool_calls.length ? { tool_calls } : {}), ...extra }, finish_reason: finish }], ...(usage ? { usage } : {}) };
}
export async function openaiCall(t: Target, body: Record<string, unknown>, signal?: AbortSignal, onDelta?: OnDelta) {
  const send = (b: Record<string, unknown>) => steady(`${t.kind} ${t.model}`, signal, onDelta, async (say) => {
    const time = callTime();
    const r = await timed(t.kind, () => fetch(`${t.base}/chat/completions`, {
      method: "POST", signal,
      headers: { Authorization: `Bearer ${t.key}`, "content-type": "application/json" },
      // Gemini không nhận stream_options; các hãng khác trả số token ở đoạn cuối khi bật include_usage.
      body: JSON.stringify({ model: t.model, ...b, ...(onDelta ? { stream: true, ...(t.kind === "google" ? {} : { stream_options: { include_usage: true } }) } : {}) }),
    }));
    if (!r.ok) await fail(r, t.model);
    const j = say ? await chatStream(r, firstChunk(time, say), signal) : await r.json();
    noteResponse(t.provider ?? "unknown", t.model, j, time);
    return j;
  });
  const b = await compatImages(t, compatBody(t, body));
  try { return await send(b); } catch (e) {
    // Lỗi 400 trả về trước khi có chữ nào: thử lại một lần không kèm tham số hãng không nhận.
    const again = e instanceof HttpErr && e.status === 400 ? compatRetry(t, b, e.message) : null;
    if (!again) throw e;
    const j = await send(again);
    // Chạy được khi bỏ tham số: ghi vào sổ model để các lượt sau không phải bị từ chối trước. Chỉ ghi khi lỗi của hãng nói rõ là tham số
    // không được hỗ trợ: một ảnh hỏng hay quá lớn của một người không được tắt đọc ảnh của model cho mọi người. Quản trị viên bấm
    // "Thử lại" thì điều đã học được xóa và học lại.
    try {
      const m = (e as Error).message;
      if (b.reasoning_effort !== undefined && again.reasoning_effort === undefined && again.thinking === undefined && /\b(unsupported|not support|does not support|unknown|unrecognized|extra inputs|not allowed|not permitted)/i.test(m)) learnFromRetry(t.provider, t.model, { effort: [] });
      if (visionUnsupported(m) && JSON.stringify(b.messages ?? "").includes('"image_url"') && !JSON.stringify(again.messages ?? "").includes('"image_url"')) learnFromRetry(t.provider, t.model, { vision: false });
    } catch {}
    return j;
  }
}

// Một lượt hỏi đáp không có công cụ: dùng cho chat thường và nút "Gửi thử" ở Cài đặt → Providers.
export async function chatOnce(t: Target, system: string, messages: { role: string; content: unknown }[], maxTokens: number, signal?: AbortSignal, effort?: Effort, onDelta?: OnDelta): Promise<string> {
  const ef = effortParams(t, effort);
  if (t.kind === "mock") return `[mock] ${String(messages[messages.length - 1]?.content ?? "").slice(0, 80)}`;
  if (t.kind === "anthropic") {
    // Bộ nhớ đệm prompt: điểm đệm ở cuối hướng dẫn hệ thống và cuối tin nhắn mới nhất (phần lặp lại tính giá rẻ hơn).
    const msgs = messages.map((m) => ({ ...m, content: toAnthropic(m.content) }));
    const last = msgs[msgs.length - 1] as { content: unknown } | undefined;
    if (last) { const bl = typeof last.content === "string" ? [{ type: "text", text: last.content }] : Array.isArray(last.content) ? (last.content as Record<string, unknown>[]) : []; if (bl.length) last.content = bl.map((x, k) => (k === bl.length - 1 ? { ...x, cache_control: { type: "ephemeral" } } : x)); }
    const j = await anthropicCall(t, { max_tokens: outCap(t, maxTokens), ...ef, ...(system ? { system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] } : {}), messages: msgs }, signal, onDelta);
    return (j.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
  }
  if (t.kind === "openai") {
    const j = await responsesCall(t, { max_output_tokens: outCap(t, maxTokens), ...ef, ...(system ? { instructions: system } : {}), input: respInput(messages.map((m) => ({ ...m, content: toResponses(m.content) }))) }, signal, onDelta);
    return respParse(j).text;
  }
  const j = await openaiCall(t, { max_tokens: outCap(t, maxTokens), ...ef, messages: [...(system ? [{ role: "system", content: system }] : []), ...messages.map((m) => ({ ...m, content: toOpenAI(withPages(m.content)) }))] }, signal, onDelta);
  const c = j.choices?.[0]?.message?.content;
  return typeof c === "string" ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p.text ?? "").join("") : "";
}
