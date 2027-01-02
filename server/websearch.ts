// Tìm web bằng khóa API của hãng, trả câu tóm tắt kèm nguồn như một công cụ thường: khung chat (chat/tools.ts) và lượt
// Levitate (agentpowers.ts) dùng chung. Gemini: lớp tương thích OpenAI chưa có Google Search nên gọi API gốc.
import "server-only";
import type { ToolRun } from "./skillruntime";
import type { Target } from "./providers";
import { runSignal } from "./runs";
import {
  type ABlock, anthropicCall, blocksText, type Citer, HttpErr, responsesCall, searchResults,
} from "./llmcall";
import { anthropicWebSearch } from "../shared/modelrules";
import { searchNeedsEscalation } from "./ai/webescalate";

const deadline = (signal?: AbortSignal) => signal ?? runSignal() ?? AbortSignal.timeout(90_000);
const isAbort = (e: unknown) => (e as Error)?.name === "AbortError";
// Dặn thêm cho công cụ tìm web (blueprint D2): số liệu trong ngày thì ưu tiên nguồn chính thức; chưa có con số thì thử thêm một nguồn nữa
// trước khi nói "không chắc"; nếu một trang trả về quá ít chữ hoặc còn "đang cập nhật" / "enable JavaScript" / "loading" thì mở trang đó
// trong trình duyệt (browser_navigate → browser_wait → browser_text) để đọc DOM đã dựng.
const WEB_GUIDE = " Với số liệu thay đổi trong ngày (tỷ giá, giá vàng, giá cổ phiếu, thời tiết, kết quả), ưu tiên nguồn chính thức; nếu kết quả chưa có con số, thử thêm một nguồn nữa trước khi trả lời \"không chắc\". Nếu một trang trả về quá ít chữ hoặc còn \"đang cập nhật\" / cần bật JavaScript, mở trang đó trong trình duyệt (browser_navigate → browser_wait → browser_text) để đọc nội dung đã dựng.";
export const GEMINI_WEB_TOOL = {
  name: "web_search",
  description: "Tìm thông tin mới trên web bằng Google Search. Dùng khi câu hỏi cần dữ kiện mới (tin tức, giá, tỷ giá, lịch, phiên bản phần mềm…) hoặc điều bạn không chắc. Trả về tóm tắt kèm nguồn." + WEB_GUIDE,
  input_schema: { type: "object", properties: { query: { type: "string", description: "Câu tìm kiếm ngắn, cùng ngôn ngữ người dùng" } }, required: ["query"] },
};
export const WEB_DESC = "Tìm thông tin mới trên web. Dùng khi câu hỏi cần dữ kiện mới (tin tức, giá, tỷ giá, lịch, phiên bản phần mềm…) hoặc điều bạn không chắc. Trả về tóm tắt kèm nguồn." + WEB_GUIDE;
// Kết quả tìm web kèm danh sách nguồn và cờ "kẹt" (trống / không nguồn / màn chưa dựng) để máy chủ tự mở trang nguồn (D2.1).
export type SearchRun = ToolRun & { sources?: { url: string; title: string }[]; stalled?: boolean };
async function geminiSearch(t: Target, query: string, cite: Citer, signal?: AbortSignal): Promise<SearchRun> {
  const used = { kind: "search" as const, name: "web_search" };
  if (!query.trim()) return { content: "Thiếu câu tìm kiếm.", is_error: true, used };
  const base = t.base.replace(/\/openai\/?$/, "");
  const r = await fetch(`${base}/models/${encodeURIComponent(t.model)}:generateContent`, {
    method: "POST", headers: { "x-goog-api-key": t.key, "content-type": "application/json" }, signal: deadline(signal),
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: query.slice(0, 500) }] }], tools: [{ google_search: {} }] }),
  }).catch(() => null);
  if (!r?.ok) return { content: `Chưa tìm được trên web (${r?.status ?? "mất kết nối"}).`, is_error: true, used };
  const j = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[] };
  const c = j.candidates?.[0];
  const text = (c?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  const sources = (c?.groundingMetadata?.groundingChunks ?? []).map((g) => g.web).filter((w): w is { uri: string; title?: string } => !!w?.uri && /^https?:\/\//.test(w.uri)).map((w) => ({ url: w.uri, title: w.title ?? "" }));
  const src = srcList(sources, cite);
  // Tóm tắt tìm web vốn ngắn gọn: chỉ nâng cấp khi trống / không nguồn / dính màn chưa dựng, không chỉ vì ít chữ (escalateSearch xử lý).
  return { content: `${text || "(không có kết quả)"}\n\nNguồn:\n${src}`, is_error: false, used, sources, stalled: searchNeedsEscalation(text, sources.length > 0) };
}
// Tìm web cho Grok / DeepSeek qua khóa API: /chat/completions của hai hãng không có công cụ tìm web phía máy chủ, nên Synchro gọi
// API Responses của chính hãng đó (cùng khóa, cùng model) với công cụ web_search và trả câu trả lời kèm nguồn như một công cụ thường.
async function responsesSearch(t: Target, query: string, cite: Citer, signal?: AbortSignal): Promise<SearchRun> {
  const used = { kind: "search" as const, name: "web_search" };
  if (!query.trim()) return { content: "Thiếu câu tìm kiếm.", is_error: true, used };
  try {
    const j = await responsesCall(t, { input: [{ role: "user", content: `Tìm trên web rồi tóm tắt ngắn gọn, ghi rõ nguồn: ${query.slice(0, 500)}` }], tools: [{ type: "web_search" }], max_output_tokens: 4000 }, deadline(signal)) as { output?: { type: string; content?: { type: string; text?: string; annotations?: { type?: string; url?: string; title?: string }[] }[] }[]; citations?: unknown[] };
    const parts = (j.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []).filter((c) => c.type === "output_text");
    const text = parts.map((c) => c.text ?? "").join("").trim();
    const urls = [...parts.flatMap((c) => (c.annotations ?? []).filter((a) => a.url).map((a) => ({ url: a.url!, title: a.title ?? "" }))), ...(Array.isArray(j.citations) ? j.citations : []).filter((u): u is string => typeof u === "string").map((url) => ({ url, title: "" }))];
    const sources = [...new Map(urls.filter((u) => /^https?:\/\//.test(u.url)).map((u) => [u.url, u])).values()];
    const src = srcList(sources, cite);
    return { content: `${text || "(không có kết quả)"}\n\nNguồn:\n${src}`, is_error: false, used, sources, stalled: searchNeedsEscalation(text, sources.length > 0) };
  } catch (e) {
    if (isAbort(e)) throw e;
    return { content: `Chưa tìm được trên web (${e instanceof HttpErr ? e.status : "mất kết nối"}): ${String((e as Error).message).slice(0, 200)}`, is_error: true, used };
  }
}
// Claude qua khóa API: hỏi riêng một lượt nhỏ với công cụ tìm web phía máy chủ của hãng.
async function anthropicSearch(t: Target, query: string, cite: Citer, signal?: AbortSignal): Promise<SearchRun> {
  const used = { kind: "search" as const, name: "web_search" };
  if (!query.trim()) return { content: "Thiếu câu tìm kiếm.", is_error: true, used };
  try {
    const j = await anthropicCall(t, { model: t.model, max_tokens: 2000,
      messages: [{ role: "user", content: `Tìm trên web rồi tóm tắt ngắn gọn, ghi rõ nguồn: ${query.slice(0, 500)}` }],
      tools: [{ type: anthropicWebSearch(t.model), name: "web_search", max_uses: 3 }] }, deadline(signal));
    const blocks = j.content as ABlock[], found: { url: string; title: string }[] = [];
    searchResults(blocks, (url, title = "") => found.push({ url, title }));
    const text = blocksText(blocks).trim(), sources = [...new Map(found.map((u) => [u.url, u])).values()];
    return { content: `${text || "(không có kết quả)"}\n\nNguồn:\n${srcList(sources, cite)}`, is_error: false, used, sources,
      stalled: searchNeedsEscalation(text, sources.length > 0) };
  } catch (e) {
    if (isAbort(e)) throw e;
    const why = e instanceof HttpErr ? e.status : "mất kết nối";
    return { content: `Chưa tìm được trên web (${why}): ${String((e as Error).message).slice(0, 200)}`, is_error: true, used };
  }
}
export const searchWeb = (t: Target, query: string, cite: Citer, signal?: AbortSignal) =>
  (t.kind === "google" ? geminiSearch : t.kind === "anthropic" ? anthropicSearch : responsesSearch)(t, query, cite, signal);

// Danh sách nguồn trong kết quả công cụ: số [n] là số của nguồn trong cả lượt (khớp chip nguồn dưới câu trả lời), kèm lời dặn trích dẫn.
const srcList = (list: { url: string; title: string }[], cite: Citer) => {
  const rows = list.slice(0, 8).map((u) => ({ ...u, n: cite(u.url, u.title) })).filter((u) => u.n > 0);
  return rows.length ? `${rows.map((u) => `[${u.n}] ${u.title} — ${u.url}`).join("\n")}\n\nKhi dùng thông tin từ nguồn nào, ghi số của nguồn đó dạng [n] ngay sau câu (ví dụ: … tăng 5%[2].), đúng số ở trên.` : "(không có)";
};
