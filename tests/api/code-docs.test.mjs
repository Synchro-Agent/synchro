// Tệp đang mở trong khung Tệp của Levitate: giữ theo phiên, lưu không đè lên bản người khác vừa sửa, hỏi trước khi bỏ
// phần sửa dở, đọc lại sau lượt; Esc chỉ đóng lớp trên cùng.
import { loadTs } from "../lib/ts.mjs";
import { createHash } from "node:crypto";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error("✗ " + m); } };
const heard = new Map();
Object.assign(globalThis, {
  addEventListener: (t, f) => heard.set(t, f), removeEventListener: (t) => heard.delete(t),
  dispatchEvent: (e) => { saved.push(e.detail?.path); return true; },
});
const saved = [], said = [], disk = new Map(), calls = [];
const say = (m) => said.push(m);
const hash = (t) => createHash("sha256").update(t).digest("hex").slice(0, 32);
const reply = (o, status = 200) => Response.json(o, { status });
let slow = null, down = false;
globalThis.fetch = async (_url, o) => {
  const b = JSON.parse(o.body), k = `${b.sid}:${b.path}`, now = disk.get(k);
  calls.push(b);
  if (down) throw new TypeError("mất mạng");
  if (b.op === "read") {
    const t = now;
    if (slow) await slow;
    return t === undefined ? reply({ error: "Không tìm thấy tệp" }, 400)
      : reply({ content: t, hash: hash(t), size: t.length });
  }
  if (b.op === "git") return reply({ diff: `+${now}` });
  if (b.base !== undefined && b.base !== (now === undefined ? "" : hash(now)))
    return reply({ error: "Tệp đã được sửa", conflict: true, ...(now === undefined ? { gone: true, hash: "" }
      : { content: now, hash: hash(now) }) }, 409);
  disk.set(k, b.content);
  return reply({ hash: hash(b.content), size: b.content.length });
};
const mods = await loadTs(["ui/codespace/solid/filedocs", "ui/userscope", "ui/esclayer", "ui/codespace/solid/fileops"]);
const D = mods["ui/codespace/solid/filedocs"], L = mods["ui/esclayer"], F = mods["ui/codespace/solid/fileops"];
mods["ui/userscope"].setUserScope("u1");
const doc = (sid, p) => D.openOf(sid).docs.find((d) => d.path === p);

// Giữ theo phiên.
disk.set("1:a.ts", "một"); disk.set("2:a.ts", "hai");
await D.openDoc(1, "a.ts", false, say);
D.editDoc(1, "a.ts", "một sửa");
await D.openDoc(2, "a.ts", false, say);
ok(doc(1, "a.ts").content === "một sửa" && doc(2, "a.ts").content === "hai", "đổi phiên không mất phần đang sửa");
ok(D.openOf(1).act === "a.ts" && D.docTitle(doc(1, "a.ts")) === "a.ts •", "phiên cũ còn đúng thẻ và dấu chưa lưu");
mods["ui/userscope"].setUserScope("u2");
ok(D.openOf(1).docs.length === 0, "tài khoản khác trên cùng trình duyệt không thấy tệp đang mở");
mods["ui/userscope"].setUserScope("u1");

// Đóng trang, đóng thẻ.
const off = D.guardUnload();
let stopped = 0;
heard.get("beforeunload")({ preventDefault: () => stopped++ });
ok(stopped === 1, "còn sửa dở thì trình duyệt hỏi trước khi rời trang");
D.closeDoc(2, "a.ts");
ok(!doc(2, "a.ts"), "tệp không sửa gì thì đóng luôn");
D.closeDoc(1, "a.ts");
ok(!!doc(1, "a.ts"), "tệp đang sửa dở chưa đóng khi còn chờ trả lời");
await D.answerClose("stay", say);
ok(!!doc(1, "a.ts"), "Hủy thì vẫn mở");
D.closeDoc(1, "a.ts");
await D.answerClose("save", say);
ok(!doc(1, "a.ts") && disk.get("1:a.ts") === "một sửa", "Lưu rồi mới đóng");
stopped = 0;
heard.get("beforeunload")({ preventDefault: () => stopped++ });
ok(stopped === 0, "lưu hết thì rời trang không bị hỏi");
off();
ok(!heard.has("beforeunload"), "gỡ được lời hỏi");
await D.openDoc(1, "a.ts", false, say);
D.editDoc(1, "a.ts", "bỏ đi");
D.closeDoc(1, "a.ts");
await D.answerClose("drop", say);
ok(!doc(1, "a.ts") && disk.get("1:a.ts") === "một sửa", "Không lưu thì tệp trên đĩa giữ nguyên");

// Lưu hai lần liền.
await D.openDoc(1, "a.ts", false, say);
D.editDoc(1, "a.ts", "x1");
const p1 = D.saveDoc(1, "a.ts", say);
D.editDoc(1, "a.ts", "x2");
const p2 = D.saveDoc(1, "a.ts", say);
ok(await p1 && await p2 && disk.get("1:a.ts") === "x2" && !doc(1, "a.ts").clash,
  "lưu hai lần liền không tự báo xung đột");
ok(!D.dirty(doc(1, "a.ts")) && saved.includes("a.ts"), "lưu xong hết dấu chưa lưu, khung Xem trước được báo");

// Agent vừa ghi vào tệp đang mở.
disk.set("1:a.ts", "agent ghi");
await D.refreshDocs(1);
ok(doc(1, "a.ts").content === "agent ghi" && !doc(1, "a.ts").clash, "chưa sửa gì thì sau lượt thấy ngay bản mới");
D.editDoc(1, "a.ts", "của tôi");
disk.set("1:a.ts", "agent ghi nữa");
ok(await D.saveDoc(1, "a.ts", say) === false && disk.get("1:a.ts") === "agent ghi nữa", "lưu không đè lên bản vừa đổi");
ok(doc(1, "a.ts").clash?.content === "agent ghi nữa" && doc(1, "a.ts").content === "của tôi", "có cả hai bản để chọn");
await D.settle(1, "a.ts", false, say);
ok(doc(1, "a.ts").content === "agent ghi nữa" && !D.dirty(doc(1, "a.ts")), "Lấy bản mới");
D.editDoc(1, "a.ts", "của tôi 2");
disk.set("1:a.ts", "bản A");
await D.refreshDocs(1);
ok(doc(1, "a.ts").clash?.content === "bản A", "đang sửa dở mà tệp đổi thì báo ngay, không đợi tới lúc lưu");
disk.set("1:a.ts", "bản B");
ok(await D.settle(1, "a.ts", true, say) === false && disk.get("1:a.ts") === "bản B" && doc(1, "a.ts").clash,
  "Giữ bản của tôi chỉ đè lên đúng bản đã báo, bản mới hơn nữa thì hỏi lại");
ok(await D.settle(1, "a.ts", true, say) && disk.get("1:a.ts") === "của tôi 2", "Giữ bản của tôi");

// Tệp bị xóa, mất mạng, đọc chậm.
disk.delete("1:a.ts");
await D.refreshDocs(1);
ok(doc(1, "a.ts").clash?.gone && doc(1, "a.ts").content === "của tôi 2", "tệp bị xóa: nói rõ, nội dung còn trên trang");
ok(await D.settle(1, "a.ts", true, say) && disk.get("1:a.ts") === "của tôi 2", "lưu lại được tệp đã bị xóa");
down = true;
D.editDoc(1, "a.ts", "ngoại tuyến");
await D.refreshDocs(1);
ok(await D.saveDoc(1, "a.ts", say) === false && doc(1, "a.ts").content === "ngoại tuyến",
  "mất mạng không mất phần đang sửa");
down = false;
let go;
slow = new Promise((r) => { go = r; });
await D.saveDoc(1, "a.ts", say);
const re = D.refreshDoc(1, "a.ts");
D.editDoc(1, "a.ts", "gõ trong lúc đọc");
go(); slow = null;
await re;
ok(doc(1, "a.ts").content === "gõ trong lúc đọc", "chữ gõ trong lúc đang đọc lại không bị thay");

// So sánh, đổi tên, xóa.
await D.openDoc(1, "a.ts", true, say);
ok(D.docTitle(doc(1, "diff:a.ts")).startsWith("Δ"), "bản so sánh có thẻ riêng");
D.movedDocs(1, "a.ts", "b/c.ts");
ok(doc(1, "b/c.ts").content === "gõ trong lúc đọc" && doc(1, "diff:b/c.ts"), "đổi tên: thẻ đi theo, phần sửa dở còn");
disk.set("1:b/d.ts", "d");
await D.openDoc(1, "b/d.ts", false, say);
D.removedDocs(1, "b");
ok(!doc(1, "b/d.ts") && doc(1, "b/c.ts").clash?.gone, "xóa thư mục: đóng thẻ, tệp đang sửa dở thì giữ lại để lưu");
D.dropDocs(1);
ok(!D.openOf(1).docs.length, "phiên bị xóa thì bỏ hết");
await D.openDoc(1, "khong-co.ts", false, say);
ok(!doc(1, "khong-co.ts") && said.at(-1).includes("khong-co.ts"), "tệp không có thì nói tên, không mở thẻ trống");

// Tên tệp.
ok(F.nameFault("") && F.nameFault("a//b") && F.nameFault("../x") && !F.nameFault("thư mục/tệp mới.md"),
  "tên tệp hợp lệ");
ok(F.joinPath(".", "a") === "a" && F.parentOf("a/b/c") === "a/b" && F.parentOf("a") === ".", "đường dẫn");

// Esc.
const docKeys = [];
globalThis.document = { addEventListener: (_t, f) => docKeys.push(f), removeEventListener: () => docKeys.pop() };
const log = [], key = (o = {}) => {
  let cut = false;
  L.onEsc({ key: "Escape", stopPropagation: () => { cut = true; }, ...o });
  return cut;
};
const a = L.pushLayer(() => log.push("hộp thoại")), b = L.pushLayer(() => log.push("menu"));
ok(docKeys.length === 1, "một chỗ nghe phím cho mọi lớp");
ok(key() && log.join() === "menu", "Esc chỉ đóng menu, không tới hộp thoại bên dưới");
b();
ok(key() && log.join() === "menu,hộp thoại", "lần sau mới tới hộp thoại");
ok(!key({ isComposing: true }) && log.length === 2, "bộ gõ đang ghép chữ thì Esc không đóng gì");
a();
ok(!key() && docKeys.length === 0, "không còn lớp nào thì Esc đi tiếp như thường");

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
