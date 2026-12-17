// Hai mảnh nhỏ của trang Speech: địa chỉ tệp âm thanh chỉ bị thu hồi khi không trình phát nào còn dùng (Đổi giọng: chọn
// tệp mới mà bản gốc của kết quả cũ vẫn phát được), và tên người nói lưu trễ không mất lần gõ cuối, không lưu đè ngược.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const sleep = (ms) => new Promise((y) => setTimeout(y, ms));
const { "ui/speech/blobkeep": K, "ui/speech/latesave": S } = await loadTs(["ui/speech/blobkeep", "ui/speech/latesave"]);

console.log("1. Địa chỉ tệp âm thanh");
const mk = () => URL.createObjectURL(new Blob(["x"]));
const alive = (u) => fetch(u).then(() => true, () => false);
const keep = K.blobKeep(), a = mk(), b = mk(), c = mk();
keep([a, undefined]);
keep([a, a]); // đổi giọng xong: ô gốc và kết quả cùng dùng một địa chỉ
keep([b, a]); // chọn tệp khác, kết quả cũ còn hiện
ok(await alive(a) && await alive(b), "chọn tệp mới: bản gốc của kết quả cũ vẫn phát được");
keep([b, b]);
ok(!(await alive(a)) && await alive(b), "có kết quả mới: địa chỉ cũ được thu hồi, không rò bộ nhớ");
keep([c, b]);
keep([]);
ok(!(await alive(b)) && !(await alive(c)), "đóng trang: thu hồi hết");

console.log("2. Lưu trễ");
let sent = [];
const s = S.lateSave(async (v) => { await sleep(v === "chậm" ? 60 : 1); sent.push(v); }, 20);
s.push("L"); s.push("La"); s.push("Lan");
await sleep(60);
ok(sent.join() === "Lan", "gõ liền nhau: một lần lưu với chữ cuối", sent);
sent = [];
s.push("chậm"); void s.flush(); s.push("nhanh");
await s.flush();
ok(sent.join() === "chậm,nhanh", "lần trước chưa xong: lần sau chờ, không bị chữ cũ đè", sent);
sent = [];
await s.flush();
ok(!sent.length, "không còn gì chờ: không gửi thừa");

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
