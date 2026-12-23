// SPDX-License-Identifier: GPL-3.0-only
// Đọc mã nguồn Prism thành cây cú pháp (acorn) để tìm đúng chỗ chèn tiếng Việt, không đoán bằng biểu thức chính quy.
import { createRequire } from "node:module";

const acorn = createRequire(import.meta.url)("acorn");

/** Mô-đun ES trước; tệp CommonJS/script (có return ở cấp ngoài, with…) thì đọc lại kiểu script. */
export function parse(src) {
  const o = { ecmaVersion: "latest", allowHashBang: true, allowReturnOutsideFunction: true };
  try { return acorn.parse(src, { ...o, sourceType: "module" }); }
  catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    // Không phải mô-đun ES (ví dụ dùng with hay biến tên là await): đọc lại như script.
    return acorn.parse(src, { ...o, sourceType: "script" });
  }
}

export const keyName = (p) => p && p.key && (p.key.type === "Identifier" ? p.key.name : p.key.value);

/** Duyệt mọi nút (acorn-walk không có trong dự án). */
export function walk(node, cb) {
  if (!node || typeof node.type !== "string") return;
  cb(node);
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === "string") walk(c, cb); }
    else if (v && typeof v.type === "string") walk(v, cb);
  }
}
