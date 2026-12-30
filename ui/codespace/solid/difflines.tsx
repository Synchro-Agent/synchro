// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các dòng của một bản so sánh: thêm, bớt, đầu đoạn.
const kind = (l: string) => (l.startsWith("+") && !l.startsWith("+++") ? "add"
  : l.startsWith("-") && !l.startsWith("---") ? "del" : l.startsWith("@@") ? "hunk" : "");

export function DiffLines({ lines, className }: { lines: string[]; className: string }) {
  return <pre className={className} data-notr>{lines.map((l, i) => (
    <div key={i} className={kind(l)}>{l || " "}</div>))}</pre>;
}
