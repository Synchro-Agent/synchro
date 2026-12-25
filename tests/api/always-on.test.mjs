// Bộ nhớ và tìm web luôn bật (không còn nút tắt ở menu +): cờ memory / web cũ mà trình duyệt cũ còn gửi không đổi
// gì; đoạn chat ẩn danh vẫn không dùng bộ nhớ. Hàm thuần của prompt.ts, không cần máy chủ (bản có máy chủ:
// memory.test.mjs).
import { loadTs } from "../lib/ts.mjs";
const { "chat/prompt": P } = await loadTs(["chat/prompt"]);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)); };
const u = { id: "u-always-on" };

console.log("1. Bộ nhớ trong lượt chat");
ok(P.useMemory({ skills: true, feature: "chat" }, u) === true, "lượt chat thường dùng bộ nhớ");
ok(P.useMemory({ skills: true, feature: "chat", memory: false, web: false }, u) === true,
  "cờ memory:false cũ: vẫn dùng bộ nhớ");
ok(P.useMemory({ skills: true, feature: "chat", incognito: true }, u) === false,
  "đoạn chat ẩn danh: không dùng bộ nhớ");
ok(P.brainOn({ skills: true, feature: "chat", incognito: true }, u) === false, "đoạn chat ẩn danh: không gọi bộ não");
ok(P.useMemory({ skills: false }, u) === false, "lời gọi nội bộ (đặt tên, tóm tắt): không kèm bộ nhớ");

console.log(`\n${fail ? "✗" : "✓"} ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
