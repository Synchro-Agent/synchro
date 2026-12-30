// Câu đầu của một kết quả Autopilot: dòng kết quả mở đầu bằng điều tìm được, không phải tên việc. Bỏ tiêu đề, bảng, khối
// mã, artifact, lời chào và câu dẫn ("Dưới đây là…:"); chỉ có những thứ đó thì lấy tiêu đề đầu tiên.
// Hàm thuần, dùng chung cho máy chủ, giao diện và kiểm thử.
const GREET = new RegExp("^(?:(?:xin )?chào|dạ|vâng|được rồi|dưới đây|sau đây|đây là|mình đã|tôi đã (?:hoàn|làm|tổng)|hi\\b|"
  + "hello\\b|sure\\b|okay\\b|ok\\b|here(?:'s| is| are)\\b|below (?:is|are)\\b|i(?:'ve| have) (?:completed|finished))", "i");
// Nhãn đứng trước kết luận: "Tóm tắt: giá tăng" chỉ còn "Giá tăng".
const LABEL = /^(?:tóm tắt|kết luận|kết quả|điều chính|điểm chính|tl;?dr|summary|conclusion|key point|result)\s*[:：-]\s*/i;

/** Chữ thuần của một dòng Markdown. */
const plain = (s: string) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "")
  .replace(/(\*\*|__|~~|`)/g, "").replace(/(^|\s)[*_](\S[^*_]*)[*_](?=[\s.,;:!?)]|$)/g, "$1$2")
  .replace(/^\s*(?:>+|[-*+]|\d+[.)])\s+/, "").replace(/\s+/g, " ").trim();
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function firstLine(text: string, max = 160): string {
  const body = text.replace(/<artifact[\s\S]*?(?:<\/artifact>|$)/g, "\n")
    .replace(/^(```|~~~)[\s\S]*?(?:^\1.*$|$(?![\s\S]))/gm, "");
  let head = "", intro = "";
  for (const raw of body.split("\n")) {
    const s = raw.trim();
    if (!s || /^\|/.test(s) || /^(?:[-*_=]\s*){3,}$/.test(s)) continue;
    const t = plain(s.replace(/^#{1,6}\s+/, "").replace(/\s+#+$/, ""));
    if (!t) continue;
    if (/^#{1,6}\s/.test(s)) { head ||= t; continue; }
    if (/[:：]$/.test(t) || GREET.test(t)) { intro ||= t; continue; }
    const line = upper(t.replace(LABEL, ""));
    if (line.length <= max) return line;
    // Đoạn dài: đủ câu đầu thì dừng ở đó, một câu quá dài thì cắt ở ranh giới từ.
    const one = /^.{12,}?[.!?…](?=\s)/.exec(line)?.[0];
    return one && one.length <= max ? one : `${line.slice(0, max).replace(/\s+\S*$/, "")}…`;
  }
  return (head || intro).slice(0, max);
}
