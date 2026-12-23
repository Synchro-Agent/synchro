// SPDX-License-Identifier: GPL-3.0-only
// Bảng nén trong một chuỗi: các hàng ngăn bằng rowSep, mỗi hàng 9 cột ngăn bằng colSep (có thể có "khóa<key>" đầu
// hàng). Trả vị trí cuối từng hàng trong mã nguồn để chèn cột tiếng Việt.
import { parse, walk } from "./ast.mjs";

export function encRows(src, spec) {
  const at = src.indexOf(spec.anchor);
  if (at < 0 || src.indexOf(spec.anchor, at + 1) >= 0) throw new Error("mốc không duy nhất: " + spec.anchor);
  let lit = null;
  walk(parse(src), (n) => {
    const str = (n.type === "Literal" && typeof n.value === "string") || n.type === "TemplateLiteral";
    if (str && n.start <= at && at < n.end && (!lit || n.end - n.start < lit.end - lit.start)) lit = n;
  });
  if (!lit) throw new Error("không thấy chuỗi chứa mốc " + spec.anchor);
  const a = lit.start + 1, raw = src.slice(a, lit.end - 1), rows = [];
  let off = 0;
  for (const r of raw.split(spec.rowSep)) {
    const i = spec.key ? r.indexOf(spec.key) : -1;
    rows.push({ key: spec.key ? r.slice(0, i) : "", cols: (spec.key ? r.slice(i + 1) : r).split(spec.colSep),
      end: a + off + r.length, quote: src[lit.start] });
    off += r.length + spec.rowSep.length;
  }
  return rows;
}
