// #thẻ trong ghi chú của Bộ não. Máy chủ (lọc theo thẻ) và trang (tô thẻ trong bài) dùng chung một cách nhận.
// Mã màu (#ff0000, #0af) và số (#1, #2027) viết trong bài không phải thẻ. Từ chỉ có chữ như #facade vẫn là thẻ.
const HEX = /^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
export const isTag = (name: string) => !/^\d+$/.test(name)
  && !(HEX.test(name) && (/\d/.test(name) || /^(.)\1+$/.test(name)));

const TAG = /(^|[\s(])#([\p{L}\p{N}][\p{L}\p{N}_\-/]*)/gu;
/** Các thẻ viết trong bài, chữ thường, không lặp, bỏ phần trong khối code. */
export const tagsIn = (body: string) => [...new Set([...body.replace(/```[\s\S]*?```/g, "").matchAll(TAG)]
  .map((m) => m[2].toLowerCase()).filter(isTag))];
