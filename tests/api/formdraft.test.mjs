// Bản nháp của các ô chữ dài (ui/formdraft.ts): giữ theo tài khoản, đổi mục hay đóng hộp rồi mở lại vẫn còn, lưu xong
// và đăng xuất thì hết, không lẫn sang tài khoản khác, trình duyệt chặn bộ nhớ thì ô vẫn dùng được. Không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
class Store {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.get(k) ?? null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
globalThis.localStorage = new Store();
globalThis.sessionStorage = new Store();
const { "ui/formdraft": D, "ui/userscope": U } = await loadTs(["ui/formdraft", "ui/userscope"]);

console.log("1. Giữ và lấy lại theo tài khoản");
U.setUserScope("A");
D.keepDraft("ins", "Tôi là học sinh lớp 12");
D.keepDraft("bug", { title: "", body: "Nút Gửi đứng im", shots: 2 });
ok(D.readDraft("ins") === "Tôi là học sinh lớp 12" && D.readDraft("bug").shots === 2, "chữ và mẫu nhiều ô");
ok(D.readDraft("note:khác") === null, "ô chưa gõ gì: không có nháp");
U.setUserScope("B");
ok(D.readDraft("ins") === null, "tài khoản khác trên cùng trình duyệt không thấy");
D.keepDraft("ins", "của B");
U.setUserScope("A");
D.keepDraft("ins", null);
ok(D.readDraft("ins") === null && D.readDraft("bug") !== null, "lưu xong ô nào bỏ nháp ô đó");

console.log("2. Đăng xuất");
sessionStorage.setItem("draft:A", "ô soạn tin");
D.dropDrafts("A");
ok(D.readDraft("bug") === null, "không còn nháp nào của A");
U.setUserScope("B");
ok(D.readDraft("ins") === "của B", "nháp của B còn nguyên");
U.setUserScope(null);
D.keepDraft("ins", "gõ sau khi đăng xuất");
ok(![...sessionStorage.m.values()].some((v) => v.includes("sau khi đăng xuất")), "chưa đăng nhập: không ghi gì");
U.setUserScope("B");
U.clearAccountData("B");
ok(D.readDraft("ins") === null, "Xóa dữ liệu trên thiết bị này cũng dọn nháp");

console.log("3. Bản đã lưu đổi trong lúc ô đang mở");
ok(D.followSaved("cũ", "cũ", "mới") === "mới", "chưa sửa gì: theo bản mới");
ok(D.followSaved("đang gõ", "cũ", "mới") === "đang gõ", "đang gõ dở: giữ chữ người dùng");

console.log("4. Bản nháp dài hơn chỗ trình duyệt cho giữ");
{
  const say = console.warn, set = Store.prototype.setItem;
  console.warn = () => {};
  Store.prototype.setItem = function setItem(k, v) {
    if (v.length > 1000) throw new Error("QuotaExceededError");
    set.call(this, k, v);
  };
  const big = "a".repeat(5000);
  D.keepDraft("dài", "ngắn");
  D.keepDraft("dài", big);
  ok(D.readDraft("dài") === big, "vẫn còn đủ trong trang, không lùi về bản ngắn cũ", D.readDraft("dài")?.length);
  D.keepDraft("dài", "rút gọn");
  ok(D.readDraft("dài") === "rút gọn", "ngắn lại: theo bản mới");
  D.keepDraft("dài", big);
  D.keepDraft("dài", null);
  ok(D.readDraft("dài") === null, "gửi xong: hết");
  D.keepDraft("dài", big);
  D.dropDrafts("B");
  ok(D.readDraft("dài") === null, "đăng xuất: hết");
  Store.prototype.setItem = set;
  console.warn = say;
}

console.log("5. Bộ nhớ bị chặn hoặc hỏng");
sessionStorage.setItem("u:B:fd:ins", "{hỏng");
ok(D.readDraft("ins") === null, "chữ hỏng: coi như không có nháp");
const warn = console.warn;
let warned = 0;
console.warn = () => { warned++; };
globalThis.sessionStorage = {
  get length() { throw new Error("blocked"); }, getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); },
};
let threw = false;
try { D.readDraft("x"); D.keepDraft("x", "y"); D.dropDrafts("B"); } catch { threw = true; }
console.warn = warn;
ok(!threw && warned === 1, "trình duyệt chặn bộ nhớ: không ném lỗi, có ghi lại", { threw, warned });

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
