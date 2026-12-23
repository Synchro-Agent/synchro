// SPDX-License-Identifier: GPL-3.0-only
// Các "đơn vị dịch" của upstream: mảng 9 chuỗi theo thứ tự ngôn ngữ của Prism (zh-CN, zh-TW, en, ja, ko, es, fr, de,
// tr), đối tượng có cả khóa en và tr, và chuỗi 9 cột ngăn bằng "|" (cột đầu chữ Hán). Mỗi đơn vị có một id ổn định
// theo đường khóa, để bản dịch tiếng Việt (data/*.json) gắn đúng chỗ.
import { keyName, parse } from "./ast.mjs";

const LOCS = new Set(["zh-CN", "zh-TW", "en", "ja", "ko", "es", "fr", "de", "tr", "auto"]);
const isStr = (n) => n && ((n.type === "Literal" && typeof n.value === "string") || n.type === "TemplateLiteral");
export const strVal = (n, src) => (n.type === "Literal" ? n.value : src.slice(n.start + 1, n.end - 1));

/** Chuỗi trong giá trị (không lấy tên khóa của đối tượng): những chỗ bản tiếng Việt thay chữ. */
function literals(v) {
  const a = [];
  const rec = (x, isKey) => {
    if (!x || typeof x.type !== "string") return;
    if (isStr(x) && !isKey) { a.push(x); return; }
    for (const k of Object.keys(x)) {
      const c = x[k];
      if (Array.isArray(c)) c.forEach((e) => rec(e, false));
      else if (c && typeof c.type === "string") rec(c, x.type === "Property" && k === "key" && !x.computed);
    }
  };
  rec(v, false);
  return a;
}

export function units(src) {
  const out = [], seen = new Map();
  const uid = (base) => { const c = seen.get(base) || 0; seen.set(base, c + 1); return c ? `${base}~${c}` : base; };
  const rec = (n, stack) => {
    if (!n || typeof n.type !== "string") return;
    if (n.type === "ArrayExpression" && n.elements.length === 9 && n.elements.every(isStr)
      && !n.elements.every((e) => e.type === "Literal" && LOCS.has(e.value))) {
      out.push({ kind: "arr", id: uid("A:" + stack.join(".")), node: n,
        en: [strVal(n.elements[2], src)], tr: [strVal(n.elements[8], src)] });
    }
    if (n.type === "Literal" && typeof n.value === "string") {
      const seg = n.value.split("|");
      if (seg.length === 9 && /[一-鿿]/.test(seg[0]) && !/[一-鿿]/.test(seg[2])) {
        out.push({ kind: "pipe", id: uid("P:" + stack.join(".")), node: n, en: [seg[2]], tr: [seg[8]] });
      }
    }
    if (n.type === "ObjectExpression") {
      const ks = n.properties.map(keyName);
      if (ks.includes("en") && ks.includes("tr")) {
        const en = n.properties.find((p) => keyName(p) === "en"), tr = n.properties.find((p) => keyName(p) === "tr");
        const enL = literals(en.value);
        out.push({ kind: "obj", id: uid("O:" + stack.join(".")), node: n, enProp: en, trProp: tr, lits: enL,
          en: enL.map((x) => strVal(x, src)), tr: literals(tr.value).map((x) => strVal(x, src)) });
      }
    }
    for (const k of Object.keys(n)) {
      const v = n[k];
      const label = n.type === "Property" && k === "value" ? keyName(n)
        : n.type === "VariableDeclarator" && k === "init" ? n.id.name
          : n.type === "AssignmentExpression" && k === "right" ? (n.left.property?.name ?? n.left.name) : null;
      const st = label ? [...stack, label] : stack;
      if (Array.isArray(v)) v.forEach((c, i) => rec(c, n.type === "ArrayExpression" ? [...st, i] : st));
      else if (v && typeof v.type === "string") rec(v, st);
    }
  };
  rec(parse(src), []);
  return out;
}
