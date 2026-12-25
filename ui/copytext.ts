import { splitArtifacts } from "../shared/artifacts";

/** Chép chữ vào bộ nhớ tạm; false khi trình duyệt từ chối (không có quyền, trang không an toàn). */
export const copyText = (t: string): Promise<boolean> =>
  navigator.clipboard?.writeText(t).then(() => true, () => false) ?? Promise.resolve(false);
export const NO_COPY = "Không sao chép được, hãy chép tay";
/** Chép rồi mới báo: chỉ nói đã chép khi trình duyệt đã chép thật. */
export async function copySay(t: string, say: (m: string) => void, done: string): Promise<boolean> {
  const ok = await copyText(t);
  say(ok ? done : NO_COPY);
  return ok;
}

type Q = { q?: unknown; options?: unknown };
/** Khối ```ask là JSON của thẻ hỏi lại: chép ra câu hỏi và các lựa chọn như đang thấy trên màn hình. */
const asks = (t: string) => t.replace(/```ask\s*\n([\s\S]*?)```/g, (all, body: string) => {
  try {
    const j = JSON.parse(body) as Q[] | (Q & { questions?: Q[] });
    const qs = Array.isArray(j) ? j : j.questions ?? [j];
    return qs.map((x) => [String(x.q ?? ""), ...(Array.isArray(x.options) ? x.options : []).map((o) => `- ${o}`)]
      .join("\n")).join("\n\n") || all;
  } catch { return all; } // JSON hỏng thì thẻ cũng hiện nguyên khối này
});
/**
 * Câu trả lời để chép: chữ như người đọc thấy. Artifact (kể cả bản sửa) thành một dòng tên, mỗi sản phẩm một lần; mã đầy
 * đủ của nó có nút chép riêng trong khung xem.
 */
export function answerText(text: string, titleOf: (ident: string) => string | undefined): string {
  const seen = new Set<string>();
  return asks(splitArtifacts(text).map((s) => {
    if (s.kind === "text") return s.text;
    if (seen.has(s.art.ident)) return "\n\n";
    seen.add(s.art.ident);
    return `\n\n[${s.art.title || titleOf(s.art.ident) || s.art.ident}]\n\n`;
  }).join("")).replace(/\n{3,}/g, "\n\n").trim();
}
