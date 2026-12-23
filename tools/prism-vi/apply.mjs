// SPDX-License-Identifier: GPL-3.0-only
// Chèn tiếng Việt (vi) làm ngôn ngữ thứ mười vào một tệp upstream: chỉ thêm, không xóa hay sửa byte nào của upstream.
// Mảng 9 chuỗi thêm phần tử thứ mười; đối tượng {…, tr} thêm "vi: …" ngay sau tr (giá trị là biểu thức của en với chữ
// thay bằng bản dịch, giữ kiểu ngoặc); chỉ số ngôn ngữ (tr: 8) thêm vi: 9; chuỗi 9 cột thêm "|<bản dịch>".
import { units } from "./units.mjs";

// Phần giữ chỗ phải giống hệt bản en (biến {x}, ${x}, $1, %s, thẻ HTML) để mã upstream thay được như với tiếng Anh.
const PH = /\{[A-Za-z0-9_.]+\}|\$\{[^}]+\}|\$\d|%[sd]|<\/?[a-z][^>]*>/g;
const bag = (s) => (String(s).match(PH) || []).sort().join(" ");
const pipes = (s) => String(s).split("|").length;

function quoteLike(str, q) {
  if (q === "`") return "`" + str + "`";
  if (q === '"') return JSON.stringify(str);
  return "'" + str.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029") + "'";
}
const lineStart = (src, pos) => src.lastIndexOf("\n", pos - 1) + 1;
const indentAt = (src, pos) => src.slice(lineStart(src, pos)).match(/^[ \t]*/)[0];
const ownLine = (src, pos) => /^[ \t]*$/.test(src.slice(lineStart(src, pos), pos));

/** Chèn một mục mới ngay sau mục `node` (phần tử mảng hay thuộc tính), theo cách xuống dòng của chính mục đó. */
function afterItem(src, node, text, inline) {
  const comma = src.slice(node.end).match(/^[ \t]*,/);
  if (ownLine(src, node.start)) {
    return comma ? [node.end + comma[0].length, "\n" + indentAt(src, node.start) + text + ","]
      : [node.end, ",\n" + indentAt(src, node.start) + text];
  }
  return [node.end, inline];
}

/** vi: { id: [chuỗi…] | null } — null là chỗ trông như bảng ngôn ngữ nhưng không phải (bỏ qua có chủ ý). */
export function applyUnits(src, file, vi, problems) {
  const ins = [];
  for (const u of units(src)) {
    let v = vi[u.id];
    if (v === undefined) {
      const tv = u.trProp?.value;
      if (u.kind === "obj" && !u.en.length && tv?.type === "Literal" && typeof tv.value === "number") v = "__index__";
      else { problems.push(`${file} ${u.id}: thiếu bản tiếng Việt`); continue; }
    }
    if (v === null) continue;
    const check = (s, en, where) => {
      if (bag(s) !== bag(en) || pipes(s) !== pipes(en)) problems.push(`${file} ${where}: giữ chỗ/cột khác bản en`);
    };
    if (u.kind === "pipe") {
      if (!Array.isArray(v) || v.length !== 1 || v[0].includes("|")) {
        problems.push(`${file} ${u.id}: cần đúng 1 chuỗi không có "|"`); continue;
      }
      check(v[0], u.en[0], u.id);
      ins.push([u.node.end - 1, "|" + quoteLike(v[0], src[u.node.start]).slice(1, -1)]);
      continue;
    }
    if (u.kind === "arr") {
      if (!Array.isArray(v) || v.length !== 1) { problems.push(`${file} ${u.id}: cần đúng 1 chuỗi`); continue; }
      check(v[0], u.en[0], u.id);
      const e8 = u.node.elements[8], lit = quoteLike(v[0], src[e8.start]);
      ins.push(afterItem(src, e8, lit, ", " + lit));
      continue;
    }
    const P = u.trProp, k = src.slice(P.key.start, P.key.end).replace("tr", "vi");
    let expr;
    if (v === "__index__") expr = String(P.value.value + 1);
    else {
      if (!Array.isArray(v) || v.length !== u.lits.length) {
        problems.push(`${file} ${u.id}: cần ${u.lits.length} chuỗi, có ${v?.length}`); continue;
      }
      const E = u.enProp.value, reps = [];
      let s = src.slice(E.start, E.end);
      u.lits.forEach((L, i) => {
        check(v[i], u.en[i], `${u.id}#${i}`);
        reps.push([L.start - E.start, L.end - E.start, quoteLike(v[i], src[L.start])]);
      });
      for (const [a, b, t] of reps.sort((x, y) => y[0] - x[0])) s = s.slice(0, a) + t + s.slice(b);
      expr = s;
    }
    const sep = /:\s/.test(src.slice(P.key.end, P.value.start)) ? ": " : ":";
    const space = /,\s/.test(src.slice(u.enProp.end, u.enProp.end + 2)) ? " " : "";
    ins.push(afterItem(src, P, `${k}: ${expr}`, (src[P.end - 1] === " " ? "" : ",") + space + k + sep + expr));
  }
  return ins;
}

export function applyInsertions(src, ins) {
  for (const [pos, text] of [...ins].sort((a, b) => b[0] - a[0])) src = src.slice(0, pos) + text + src.slice(pos);
  return src;
}
