// Tìm trong nội dung phiên Synchro Code, không phân biệt dấu và hoa thường: máy chủ tìm trong phiên đã đồng bộ, trình
// duyệt tìm trong phiên chỉ có ở máy này.
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
  .toLowerCase();
export const wordsOf = (q: string) => plain(q).split(/\s+/).filter(Boolean).slice(0, 12);

type Said = { user?: unknown; ai?: unknown };
/** Đoạn chữ quanh chỗ khớp đầu tiên (mọi từ cùng nằm trong một tin), null khi không có. */
export function hitOf(nodes: Said[], words: string[]): string | null {
  if (!words.length) return null;
  for (const n of nodes) for (const raw of [n.user, n.ai]) {
    if (typeof raw !== "string" || !raw) continue;
    const s = raw.normalize("NFC"), p = plain(s);
    if (!words.every((w) => p.includes(w))) continue;
    // Bỏ dấu của chữ đã gộp (NFC) giữ nguyên số chữ, nên vị trí trong bản bỏ dấu cũng là vị trí trong bản gốc.
    const at = p.length === s.length ? p.indexOf(words[0]) : 0;
    const from = Math.max(0, at - 30);
    return `${from ? "…" : ""}${s.slice(from, at + 90).replace(/\s+/g, " ").trim()}${at + 90 < s.length ? "…" : ""}`;
  }
  return null;
}
