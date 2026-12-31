// Danh sách artifact đọc phiên bản mới nhất ngay trong SQL; bảng lệnh chỉ lấy tên. Câu trả lời xong
// thì máy chủ tự lưu artifact. Hàm thuần, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-artlist-"));
process.env.DATA_DIR = tmp; process.env.DATA_KEY = "artlist-test";
const { artifactstore: A } = await loadTs(["artifactstore"]);
const save = (ident, content) => A.saveArtifact("u1", "conv1", { ident, title: `Tên ${ident}`, type: "text/html", content });
save("a", "bản một");
save("a", "bản hai");
const dài = `${"😀 chữ dài ".repeat(1200)}hết`;
save("b", dài);
let list = A.listArtifacts("u1");
const a = list.find((x) => x.ident === "a"), b = list.find((x) => x.ident === "b");
ok(list.length === 2 && a.count === 2 && a.preview === "bản hai" && a.full === true, "phiên bản mới nhất, đếm đủ số bản", a);
ok(b.count === 1 && b.full === false && b.preview.length >= 6000 && dài.startsWith(b.preview), "nội dung dài: xem trước 6.000 ký tự, không cắt hỏng emoji", { len: b.preview.length, full: b.full });
ok(A.getArtifact("u1", a.id).versions.length === 2, "bản đầy đủ vẫn còn nguyên các phiên bản");
const t = A.artifactTitles("u1");
ok(t.length === 2 && t.every((x) => x.conv === "conv1" && /^Tên/.test(x.title) && x.type && !("preview" in x)), "bảng lệnh: chỉ tên, không có nội dung", t);
ok(!A.listArtifacts("u2").length && !A.artifactTitles("u2").length, "người khác không thấy");

console.log("Lưu ở máy chủ khi câu trả lời xong, và thêm artifact còn thiếu khi mở đoạn chat");
{
  const { artsave: S, authstore: U, chatstore: C, autopilot: AP } =
    await loadTs(["artsave", "authstore", "chatstore", "autopilot"]);
  const [me, other] = ["me", "other"].map((n) => U.createUser({ email: `${n}@synchro.test`, name: n, verified: true }));
  const page = (x) => `<!doctype html><html><body><h1>${x}</h1></body></html>`;
  const web = (id, x) => `Đây.\n\n<artifact identifier="${id}" type="text/html" title="Trang ${id}">\n`
    + `${page(x)}\n</artifact>`;
  const edit = (id, from, to) => `<artifact identifier="${id}" mode="patch">\n<<<<<<< SEARCH\n${from}\n=======\n${to}\n`
    + ">>>>>>> REPLACE\n</artifact>";
  const mine = (u = me) => A.listArtifacts(u.id), of = (conv, u = me) => mine(u).filter((x) => x.conv === conv);
  const full = (x, u = me) => A.getArtifact(u.id, x.id);

  S.saveReplyArts(me, "10", web("quan", "Một"));
  const first = of("10")[0];
  ok(of("10").length === 1 && full(first).versions[0].content.includes("<h1>Một</h1>"), "câu trả lời xong: đã lưu");
  await new Promise((r) => setTimeout(r, 5));
  A.saveArtifact(me.id, "10", { ident: "quan", title: "Trang quan", type: "html",
    content: full(first).versions[0].content });
  ok(of("10").length === 1 && of("10")[0].count === 1 && of("10")[0].updated_at === first.updated_at,
    "trình duyệt gửi lên cùng bản: không thêm phiên bản, không đổi giờ", of("10"));
  S.saveReplyArts(me, "10", edit("quan", "<h1>Một</h1>", "<h1>Hai</h1>"), [web("quan", "Một")]);
  ok(of("10")[0].count === 2 && of("10")[0].preview.includes("<h1>Hai</h1>"),
    "bản sửa: lưu trang đầy đủ đã sửa", of("10"));
  S.saveReplyArts(me, "10", edit("quan", "<h1>Hai</h1>", "<h1>Ba</h1>"));
  ok(of("10")[0].preview.includes("<h1>Ba</h1>"), "lịch sử không có bản trước: sửa trên bản đã lưu", of("10"));
  S.saveReplyArts(me, "10", edit("quan", "<h1>Không có</h1>", "<h1>Bốn</h1>"));
  S.saveReplyArts(me, "10", web("do", "Dở").replace("</artifact>", ""));
  ok(of("10").length === 1 && of("10")[0].count === 3, "bản sửa không khớp và bản viết dở: không lưu", of("10"));

  const T0 = Date.UTC(2026, 10, 1);
  const chat = (u, id, texts) => {
    const msgs = texts.flatMap((text, i) => [{ role: "user", text: "Làm", time: T0 + i * 1000 },
      { role: "ai", text, done: true, time: T0 + i * 1000 + 500 }]);
    const data = JSON.stringify({ id, title: "Cũ", msgs });
    C.pushItems(u.id, [{ kind: "chat", id: String(id), upd: Date.now(), data }]);
  };
  chat(me, 20, [web("menu", "Cũ một"), edit("menu", "Cũ một", "Cũ hai"), web("the", "Thẻ")]);
  ok(S.fillChatArts(other, "20") === 0 && !mine(other).length, "người khác mở mã đoạn chat đó: không có gì");
  ok(S.fillChatArts(me, "20") === 2, "mở đoạn chat cũ: thêm hai artifact còn thiếu", of("20"));
  const menu = of("20").find((x) => x.ident === "menu");
  ok(menu.count === 2 && menu.created_at === T0 + 500 && menu.updated_at === T0 + 1500
    && menu.preview.includes("Cũ hai"), "đủ phiên bản, đúng giờ của tin nhắn", menu);
  ok(S.fillChatArts(me, "20") === 0 && of("20").length === 2, "mở lại: không thêm trùng");
  A.deleteArtifact(other.id, menu.id);
  ok(of("20").length === 2, "người khác không xóa được");
  A.deleteArtifact(me.id, menu.id);
  ok(S.fillChatArts(me, "20") === 0 && of("20").length === 1,
    "người dùng đã xóa: mở đoạn chat không đưa trở lại", of("20"));
  S.saveReplyArts(me, "20", web("menu", "Viết lại"));
  ok(of("20").length === 2, "model viết lại artifact đã xóa: có lại");
  chat(me, 21, [web("the", "Thẻ")]);
  ok(S.fillChatArts(me, "21") === 0, "đoạn chat tách ra với cùng artifact: không thêm bản trùng", of("21"));

  const many = U.createUser({ email: "many@synchro.test", name: "many", verified: true });
  for (let i = 0; i < A.ART_LIMITS.perUser; i++) {
    A.saveArtifact(many.id, "30", { ident: `m${i}`, title: `Trang ${i}`, type: "html", content: page(i) });
  }
  const before = mine(many).map((x) => x.ident).sort().join();
  chat(many, 31, [web("cu", "Cũ")]);
  ok(S.fillChatArts(many, "31") === 0 && mine(many).map((x) => x.ident).sort().join() === before,
    "trang Artifacts đã đầy: mở đoạn chat cũ không đẩy artifact đang có ra", of("31", many));
  C.pushItems(me.id, [{ kind: "chat", id: "20", upd: Date.now() + 5, deleted: true }]);
  S.saveReplyArts(me, "20", web("moi", "Mới"));
  ok(!of("20").some((x) => x.ident === "moi"), "đoạn chat đã xóa giữa lúc chạy: không lưu");

  const run = AP.deliverResult({ uid: me.id, run: "r1", title: "Trang mới", at: Date.now() - 1000, kind: "run",
    task: null, status: "done", result: { text: web("autopilot", "Autopilot") } });
  ok(!!run && of(String(run))[0]?.ident === "autopilot",
    "kết quả Autopilot: có ngay ở trang Artifacts", { run, l: mine() });
}

console.log("Đủ số mục: không nhận thêm, không lặng lẽ xóa sản phẩm cũ");
{
  const { authstore: U, artsave: S } = await loadTs(["authstore", "artsave"]);
  const { id: day } = U.createUser({ email: "day@synchro.test", name: "Đầy", verified: true });
  const put = (ident, content = "nội dung") => A.saveArtifact(day, "9", { ident, title: ident, type: "html", content });
  const max = A.ART_LIMITS.perUser, all = () => A.listArtifacts(day);
  const oldest = put("cu-nhat");
  for (let i = 1; i < max; i++) put(`m${i}`);
  let err = null;
  try { put("moi"); } catch (e) { err = e; }
  ok(err?.status === 413 && /đã đủ 500 mục/.test(err.message), "mục thứ 501 bị từ chối, có lý do", err?.message);
  ok(all().length === max && A.getArtifact(day, oldest), "đủ 500 mục cũ, mục cũ nhất còn nguyên", all().length);
  put("cu-nhat", "bản hai");
  ok(A.getArtifact(day, oldest).versions.length === 2, "vẫn lưu được phiên bản mới của mục đã có");
  const u = U.getUser(day);
  const art = (id, x) => `<artifact identifier="${id}" type="text/html" title="${id}">\n${x}\n</artifact>\n`;
  S.saveReplyArts(u, "9", art("hai", "<h1>Mới tinh</h1>") + art("cu-nhat", "<h1>bản ba</h1>"));
  ok(A.getArtifact(day, oldest).versions.length === 3 && all().length === max,
    "một câu trả lời có cả mục mới và bản sửa: hết chỗ cho mục mới, bản sửa vẫn được lưu");
  A.deleteArtifact(day, all().at(-1).id);
  ok(!!put("moi") && all().length === max, "xóa bớt một mục: lưu tiếp được");
  const big = { ident: "to", title: "Bản to", type: "html", content: "x".repeat(A.ART_LIMITS.content + 1) };
  ok(A.tooLong([big, { ...big, content: "ngắn" }, null]).join() === "Bản to" && !A.validArt(big),
    "nội dung quá dài: nói tên để giao diện báo", A.tooLong([big]));
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
