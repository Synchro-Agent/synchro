import "server-only";
/**
 * Lịch sử gửi API Messages của Claude theo đúng luật của hãng. Sai một chỗ là cả lượt nhận 400:
 * - Lần tìm web phía máy chủ (server_tool_use) chưa có kết quả thì tin nhắn user kế tiếp chỉ được chứa tool_result; có
 *   thêm chữ hay ảnh (người dùng nhắn thêm, ảnh của công cụ lỗi, lời nhắc viết tiếp) là bị từ chối.
 * - Không tin nhắn nào được rỗng, không khối chữ nào được rỗng, tin nhắn của model không được kết thúc bằng khối nghĩ.
 * Hàm thuần: cùng lịch sử luôn ra cùng bản gửi, nên bộ đệm prompt và chữ ký khối nghĩ của các bước sau không đổi.
 */
type Block = { type?: string; id?: unknown; tool_use_id?: unknown; text?: unknown };
type Msg = { role?: string; content?: unknown };
const list = (m: Msg | undefined): Block[] | null => (Array.isArray(m?.content) ? (m.content as Block[]) : null);
const isServerResult = (b: Block | null) => b?.type !== "tool_result" && /_tool_result$/.test(String(b?.type));
const isThought = (b: Block | null) => /^(redacted_)?thinking$/.test(String(b?.type));
const isBlank = (b: Block | null) => b?.type === "text" && !String(b.text ?? "").trim();

/** strict: hãng vẫn chê lần tìm dở dang, bỏ mọi lần tìm chưa có kết quả kể cả khi đang chờ hợp lệ. */
export function tidyHistory<T extends Record<string, unknown>>(body: T, strict = false): T {
  const ms = Array.isArray(body.messages) ? (body.messages as Msg[]) : [];
  const done = new Set(ms.flatMap((m) => (list(m) ?? []).filter(isServerResult).map((b) => b.tool_use_id)));
  let dirty = false;
  const messages = ms.flatMap((m, i): Msg[] => {
    const bs = list(m);
    if (!bs) {
      if (typeof m?.content !== "string" || m.content.trim() || i === ms.length - 1) return [m];
      dirty = true;
      return [];
    }
    const next = ms[i + 1];
    const waits = !next || !!list(next)?.length && list(next)!.every((b) => b?.type === "tool_result");
    const drop = m.role === "assistant" && (strict || !waits);
    const kept = bs.filter((b) => !isBlank(b) && !(drop && b?.type === "server_tool_use" && !done.has(b.id)));
    // Đang nghĩ thì hết trần đầu ra: khối nghĩ cuối không dẫn tới chữ hay công cụ nào.
    while (next && m.role === "assistant" && isThought(kept[kept.length - 1] ?? null)) kept.pop();
    if (kept.length === bs.length) return bs.length ? [m] : (dirty = true, []);
    dirty = true;
    return kept.length ? [{ ...m, content: kept }] : [];
  });
  return dirty ? { ...body, messages } : body;
}

/** Hãng nói lịch sử có công cụ chưa có kết quả hay tin nhắn rỗng: cách nói thay đổi theo bản API. */
export const SHAPE_ERR = new RegExp([
  String.raw`without a corresponding`, String.raw`non-empty content`, String.raw`must be non-empty`,
  String.raw`final block in an assistant message`,
].join("|"), "i");
/** Tin nhắn cuối còn chờ kết quả tìm web của hãng: chữ người dùng nhắn thêm phải đợi bước sau. */
export function awaitsSearch(messages: unknown[]): boolean {
  const ms = messages as Msg[];
  const last = ms.findLast((m) => m?.role === "assistant"), bs = list(last) ?? [];
  const done = new Set(bs.filter(isServerResult).map((b) => b.tool_use_id));
  return bs.some((b) => b?.type === "server_tool_use" && !done.has(b.id));
}
