// Chia một tài liệu Markdown thành các khối để sửa từng đoạn: đoạn chữ, tiêu đề, danh sách, bảng, khối mã. Vị trí tính
// trên chính chuỗi gốc nên sửa một khối thì mọi khối khác giữ nguyên từng ký tự.
export type MdBlock = { from: number; to: number };

export function mdBlocks(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  let open: MdBlock | null = null, fence = "", at = 0, gap = true;
  for (const raw of src.split("\n")) {
    const line = raw.replace(/\r$/, ""), end = at + line.length, blank = !line.trim();
    const mark = /^ {0,3}(`{3,}|~{3,}|\$\$)/.exec(line)?.[1];
    if (!blank || fence) {
      // Dòng thụt vào sau một dòng trống vẫn thuộc mục danh sách phía trên.
      if (!open || (gap && !fence && !/^\s{2,}\S/.test(line))) out.push(open = { from: at, to: end }); else open.to = end;
    }
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = ""; }
    else if (mark && !(mark === "$$" && /\$\$.*\$\$\s*$/.test(line))) fence = mark;
    gap = blank && !fence;
    at += raw.length + 1;
  }
  return out;
}
/** Thay một khối. Khối thành rỗng thì bỏ luôn khoảng trống sau nó. */
export function setBlock(src: string, b: MdBlock, text: string): string {
  if (text.trim()) return src.slice(0, b.from) + text + src.slice(b.to);
  const after = /^(?:\r?\n)+/.exec(src.slice(b.to))?.[0].length ?? 0;
  return src.slice(0, b.from) + src.slice(b.to + after);
}
