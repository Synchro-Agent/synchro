// Trả lời cho thẻ tệp ở khung soạn, chung cho tệp gửi một lần và tệp gửi theo khúc.
import "server-only";
import type { Stored } from "./index";

export function fileReply(r: Stored, name: string) {
  const text = r.blocks.map((b) => (b.type === "text" ? b.text : b.type === "document" ? b.fallbackText ?? "" : ""))
    .filter(Boolean).join("\n\n");
  return {
    id: r.id, name, kind: r.kind, tokens: r.tokens, large: r.large, ...(r.note ? { note: r.note } : {}),
    preview: r.raw ? "" : text.slice(0, 200_000), images: r.blocks.filter((b) => b.type === "image").length,
    ...(r.raw ? { raw: true } : {}),
  };
}
