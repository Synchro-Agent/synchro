// Bản đọc kèm mốc từng từ để chữ sáng theo tiếng: gọi đường có mốc của ElevenLabs, không được thì gọi đường thường. Và
// bản nghe thử của một giọng, đưa qua máy chủ này để trình duyệt đo được nét giọng (CSP không cho nối thẳng ra ngoài).
import "server-only";
import { SpeechErr, audioOf, fmtOf, speechProviderList } from "./speechapi";
import { allowPrivate } from "./safefetch";
import { previewUrl } from "./speechvoices";
import type { UserRow } from "./authstore";
import type { Align, Segment } from "../shared/speech/marks";

/** Chữ dài hơn thế thì đọc đường thường: âm thanh nằm trong JSON nặng thêm một phần ba và mốc của cả bài quá nặng. */
export const MARK_CHARS = 5000;
const REST = 60 * 60_000;
const g = globalThis as unknown as { __speechMarks?: Map<string, number> };
const off = () => (g.__speechMarks ??= new Map());

/**
 * send nhận phần đuôi của đường dẫn. Đường có mốc trả lỗi nội dung (không tạo gì, không tính tiền) thì gửi lại đường
 * thường ngay; đường thường chạy được nghĩa là model này không có mốc, nhớ một giờ để không hỏi hai lần mỗi bản.
 */
export async function withMarks(model: string, chars: number, send: (tail: string) => Promise<Response>) {
  if (chars > MARK_CHARS || (off().get(model) ?? 0) > Date.now()) return send("");
  try { return await send("/with-timestamps"); } catch (e) {
    // Hãng chính hỏng mà có nhà cung cấp dự phòng: dự phòng có thể chỉ có đường thường. Mất mạng hay quá giờ thì không gửi
    // lại, vì lần đầu có thể đã tính tiền.
    const other = speechProviderList().length > 1 && !["net", "budget", "plan"].includes((e as SpeechErr).code ?? "");
    if (!(e instanceof SpeechErr) || !([400, 404, 405, 422].includes(e.status) || other)) throw e;
    // Hãng nói rõ giọng, định dạng hay thông số nào sai: đường thường cũng sai y vậy. Riêng model thì có thể chỉ thiếu mốc.
    if (e.refused && e.refused.kind !== "model") throw e;
    const r = await send("");
    off().set(model, Date.now() + REST);
    console.warn(`[speech] ${model} chưa đọc kèm mốc từng từ:`, e.message);
    return r;
  }
}

export type Marked = Awaited<ReturnType<typeof audioOf>> & { align?: Align; segments?: Segment[] };
/** Âm thanh của câu trả lời, dù nằm thẳng trong thân hay trong JSON kèm mốc. */
export async function markedAudio(r: Response, format: string): Promise<Marked> {
  if (!/json/.test(r.headers.get("content-type") ?? "")) return audioOf(r, format);
  const j = await r.json() as { audio_base64?: string; alignment?: Align; normalized_alignment?: Align;
    voice_segments?: Segment[] };
  if (!j.audio_base64) throw new SpeechErr("ElevenLabs không trả về âm thanh. Thử lại sau.", 502);
  const f = fmtOf(format);
  return { buf: Buffer.from(j.audio_base64, "base64"), mime: f.mime, ext: f.ext,
    align: j.alignment ?? j.normalized_alignment, segments: j.voice_segments };
}

const MAX_PREVIEW = 4 * 1048576;
/** Bản nghe thử của giọng id. Địa chỉ lấy từ danh sách của hãng, không nhận từ người gọi. */
export async function sendPreview(u: UserRow, id: string): Promise<Response> {
  const url = await previewUrl(u, id);
  if (!url) throw new SpeechErr("Giọng này chưa có bản nghe thử.", 404);
  if (!url.startsWith("https://") && !allowPrivate()) throw new SpeechErr("Giọng này chưa có bản nghe thử.", 404);
  const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) }).catch((e: Error) => {
    console.warn("[speech] bản nghe thử:", id, e.message);
    throw new SpeechErr("Chưa tải được bản nghe thử.", 502, "net");
  });
  const type = (r.headers.get("content-type") ?? "").split(";")[0];
  if (!r.ok || !r.body || !/^(audio\/|application\/octet-stream|binary\/octet-stream)/.test(type)
    || Number(r.headers.get("content-length") ?? 0) > MAX_PREVIEW) {
    void r.body?.cancel().catch((e: Error) => console.debug("[speech] bỏ bản nghe thử:", e.message));
    throw new SpeechErr("Chưa tải được bản nghe thử.", 502);
  }
  let size = 0;
  const cap = new TransformStream<Uint8Array, Uint8Array>({ transform(b, c) {
    size += b.length;
    if (size > MAX_PREVIEW) c.error(new Error("preview > 4 MB")); else c.enqueue(b);
  } });
  return new Response(r.body.pipeThrough(cap), { headers: { "content-type": /^audio\//.test(type) ? type : "audio/mpeg",
    "cache-control": "private, max-age=604800", "x-content-type-options": "nosniff" } });
}
