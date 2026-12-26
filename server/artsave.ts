// Lưu artifact của câu trả lời ở máy chủ: câu trả lời xong lúc không có trình duyệt nào mở (Autopilot, đóng tab, gập
// máy) thì trang Artifacts vẫn có sản phẩm. Trình duyệt đang mở cũng gửi lên cùng bản đó, saveArtifact bỏ qua bản trùng.
import "server-only";
import { splitArtifacts, hasArtifacts } from "../shared/artifacts";
import { cleanBase, resolveArt, type ArtState } from "../shared/vfs";
import {
  ART_LIMITS, fillArtifact, getArtifactByIdent, saveArtifacts, validArt, type ArtInput, type ArtVersion,
} from "./artifactstore";
import { AuthError, verifyLocked, type UserRow } from "./authstore";
import { capsState } from "./caps";
import { chatGone, itemsByKey } from "./chatstore";

const cap = (u: UserRow) => (verifyLocked(u) ? { maxBytes: ART_LIMITS.lockedBytes } : undefined);
/** Các bản đầy đủ trong một câu trả lời (đã áp bản sửa vào bản trước); st được cập nhật để đọc câu trả lời kế tiếp. Bản
 *  viết dở và bản sửa có khối không khớp không phải sản phẩm dùng được. */
function wholeArts(text: string, st: ArtState): ArtInput[] {
  return splitArtifacts(text).flatMap((sg) => {
    if (sg.kind !== "art") return [];
    const v = resolveArt(st.get(sg.art.ident), sg.art);
    st.set(sg.art.ident, v);
    const a = v.complete && !v.fix?.failed.length ? validArt(v) : null;
    return a ? [a] : [];
  });
}
const replies = (msgs: unknown) => (Array.isArray(msgs) ? msgs as Record<string, unknown>[] : []);

/** Câu trả lời của đoạn chat conv vừa xong. before: các câu trả lời trước nó (nền của bản sửa); base: nền trình duyệt
 *  gửi cho phần lịch sử đã nén. */
export function saveReplyArts(u: UserRow, conv: string, text: string, before: string[] = [], base: unknown = null) {
  if (!hasArtifacts(text) || !capsState(u).caps.art || chatGone(u.id, conv)) return;
  const st: ArtState = new Map(cleanBase(base).map((a) => [a.ident, a]));
  for (const t of before) wholeArts(t, st);
  for (const sg of splitArtifacts(text)) {
    if (sg.kind !== "art" || !sg.art.patch || st.has(sg.art.ident)) continue;
    const old = getArtifactByIdent(u.id, conv, sg.art.ident), last = old?.versions.at(-1);
    if (!old || !last) continue;
    const { ident, title, type, lang } = old;
    st.set(ident, { ident, title, type, lang, content: last.content, complete: true, v: old.versions.length });
  }
  try {
    saveArtifacts(u.id, conv, wholeArts(text, st), cap(u));
  } catch (e) {
    // Hết dung lượng: artifact vẫn nằm trong đoạn chat, và trình duyệt đang mở báo cho người dùng khi nó tự lưu.
    if (!(e instanceof AuthError)) throw e;
    console.warn(`[artifact] không lưu được artifact của đoạn chat ${conv}: ${e.message}`);
  }
}

/** Người dùng mở một đoạn chat của mình: thêm vào trang Artifacts những sản phẩm trong đó mà trang chưa có. Nội dung
 *  đọc từ kho đoạn chat của chính người dùng này, không nhận từ trình duyệt. Trả về số artifact đã thêm. */
export function fillChatArts(u: UserRow, conv: string): number {
  const it = itemsByKey(u.id, [`chat:${conv}`])[0];
  if (!it?.data || it.deleted || !capsState(u).caps.art) return 0;
  const chat = JSON.parse(it.data) as { msgs?: unknown };
  const st: ArtState = new Map(), found = new Map<string, { a: ArtInput; vs: ArtVersion[] }>();
  for (const m of replies(chat.msgs)) {
    if (m.role !== "ai" || typeof m.text !== "string" || !hasArtifacts(m.text)) continue;
    const at = typeof m.time === "number" ? m.time : it.upd;
    for (const a of wholeArts(m.text, st)) {
      const vs = found.get(a.ident)?.vs ?? [];
      if (vs.at(-1)?.content !== a.content) vs.push({ content: a.content, at });
      found.set(a.ident, { a, vs });
    }
  }
  let n = 0, full: AuthError | null = null;
  for (const { a, vs } of found.values()) {
    try { if (fillArtifact(u.id, conv, a, vs, cap(u))) n++; } catch (e) {
      // Hết chỗ cho mục mới thì vẫn thêm tiếp phiên bản của các mục đã có.
      if (!(e instanceof AuthError)) throw e;
      full = e;
    }
  }
  if (full) console.warn(`[artifact] không thêm đủ artifact của đoạn chat ${conv}: ${full.message}`);
  return n;
}
