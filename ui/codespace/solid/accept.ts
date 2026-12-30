// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nút Chấp nhận của một code block: ghi đúng nội dung đang hiện vào tệp trong workspace của phiên. Người dùng chỉ thấy
// phần khác so với code block trước, nên tệp trên đĩa đang khác bản đó thì hỏi trước khi ghi đè.
import { tf } from "../../i18n";
import { WsError, wsOp, type FileNow } from "../../wsclient";

/** done: đã ghi; ask: tệp đang khác bản vừa so sánh, chờ người dùng quyết; error: không ghi được. */
export type Accepted = { done: string } | { ask: string } | { error: string };
export type AcceptOpts = { prev?: string; force?: boolean };
const trim = (t: string) => t.replace(/\s+$/, "");
// Dòng "// filepath: …" đầu khối là lời của model cho trang này, không phải nội dung tệp.
const body = (t: string) => t.replace(/^\s*(?:\/\/|#|--|<!--|\/\*)\s*filepath:.*\n/, "");

export async function acceptCode(sid: number, path: string, code: string, o: AcceptOpts): Promise<Accepted> {
  try {
    const now = await wsOp<FileNow>("read", sid, { path }).catch((e: unknown) => {
      if (e instanceof WsError && e.message === "Không tìm thấy tệp") return null;
      throw e;
    });
    const text = `${trim(body(code))}\n`;
    if (now && now.content !== undefined && trim(now.content) === trim(text))
      return { done: tf("{name} đã đúng như bản này", { name: path }) };
    const known = !now || (!now.truncated && !now.binary && now.content !== undefined
      && trim(now.content) === trim(body(o.prev ?? "")));
    if (!known && !o.force) return { ask: tf("{name} trong workspace khác bản vừa so sánh.", { name: path }) };
    await wsOp("write", sid, { path, content: text, base: now?.hash ?? "" });
    return { done: tf("Đã ghi {name}", { name: path }) };
  } catch (e) {
    console.warn("[code-space] ghi code vào tệp lỗi", e);
    return { error: (e as Error).message };
  }
}
