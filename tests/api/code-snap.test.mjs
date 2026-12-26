// Bản chụp mỗi lượt của phiên Levitate (server/codesnap.ts) trên workspace giả lập: git và node chạy thật, đúng các lệnh
// chạy trong container.
import fs from "node:fs";
import { loadTs } from "../lib/ts.mjs";
import { checks, wsLab } from "../lib/wslab.mjs";

const lab = await wsLab("snap");
const { U } = lab;
const m = await loadTs(["server/codesnap", "server/authstore"]);
const S = m["server/codesnap"];
const { ok, end } = checks();
const miss = (p) => p.then(() => null, (e) => e.extra?.snap ?? e.message);
const by = (l, p) => l.find((f) => f.path === p);

console.log("1. Thư mục chưa phải repo git: tệp mới, sửa, xóa của đúng một lượt");
const a = lab.session(101);
a.put("giữ nguyên.txt", "x\n");
a.put("sửa.ts", "một\nhai\nba\n");
a.put("bỏ.txt", "tạm\n");
a.put("node_modules/p/i.js", "1");
await S.before(U, 101, 1);
a.put("sửa.ts", "một\nHAI\nba\nbốn\n");
a.put("thư mục mới/đẹp.css", "a{}\n");
a.put("node_modules/p/i.js", "2");
a.rm("bỏ.txt");
await S.after(U, 101, 1);
let d = await S.turnDiff(U, 101, 1);
ok(d.length === 3, "chỉ ba tệp thật sự đổi, không có node_modules", d);
ok(by(d, "sửa.ts")?.state === "edit" && by(d, "sửa.ts").add === 2 && by(d, "sửa.ts").del === 1, "đếm dòng đúng", d);
ok(by(d, "thư mục mới/đẹp.css")?.state === "new" && by(d, "bỏ.txt")?.state === "gone", "tên tiếng Việt nguyên vẹn", d);
const p = await S.turnPatch(U, 101, 1, "sửa.ts");
ok(p.hunks.length === 1 && p.hunks[0].lines.includes("-hai") && p.hunks[0].lines.includes("+HAI"), "nội dung đoạn đổi", p);
ok((await S.readAt(U, 101, 1, "sửa.ts", "before")).content === "một\nhai\nba\n", "đọc lại tệp trước lượt");
ok((await S.readAt(U, 101, 1, "sửa.ts", "after")).content.includes("bốn"), "đọc tệp sau lượt");
ok((await S.readAt(U, 101, 1, "thư mục mới/đẹp.css", "before")).gone === true, "tệp chưa có trước lượt thì báo chưa có");
ok(!fs.existsSync(a.at(".synchro")) && !fs.existsSync(a.at(".git")), "không thêm gì vào thư mục dự án");

console.log("2. Người dùng sửa giữa hai lượt, model commit trong lượt");
a.sh("git init -q && git add -A . && git commit -qm goc");
a.put("sửa.ts", "người dùng\n");
await S.before(U, 101, 2);
a.put("app.js", "1\n");
a.sh("git add -A && git commit -qm model");
await S.after(U, 101, 2);
d = await S.turnDiff(U, 101, 2);
ok(d.length === 1 && d[0].path === "app.js", "lượt chỉ gồm việc của lượt, commit không làm mất", d);
d = await S.turnDiff(U, 101, S.WHOLE);
ok(by(d, "app.js") && by(d, "sửa.ts") && by(d, "bỏ.txt"), "cả phiên: so với trước lượt đầu", d);

console.log("3. Lượt đang chạy, lượt bị cắt ngang");
await S.before(U, 101, 3);
a.put("dở.txt", "1\n");
ok(by(await S.turnDiff(U, 101, 3), "dở.txt"), "đang chạy: so với lúc này");
await S.before(U, 101, 4);
a.put("của lượt sau.txt", "1\n");
d = await S.turnDiff(U, 101, 3);
ok(d.length === 1 && d[0].path === "dở.txt", "lượt cũ không nhận tệp của lượt sau", d);

console.log("4. Repo clone vào thư mục con, repo trống trong thư mục con");
const b = lab.session(102);
await S.before(U, 102, 1);
b.put("web/index.html", "<p>1</p>\n");
b.sh("cd web && git init -q && git add -A && git commit -qm x");
b.put("trong/a.txt", "1\n");
b.sh("cd trong && git init -q");
await S.after(U, 102, 1);
d = await S.turnDiff(U, 102, 1);
ok(by(d, "web/index.html") && by(d, "trong/a.txt"), "thấy từng tệp trong repo con", d);
await S.before(U, 102, 2);
b.put("web/index.html", "<p>2</p>\n");
b.put("web/moi.css", "a{}\n");
await S.after(U, 102, 2);
d = await S.turnDiff(U, 102, 2);
ok(d.length === 2 && by(d, "web/index.html")?.state === "edit" && by(d, "web/moi.css"), "sửa trong repo con vẫn thấy", d);

console.log("5. Tệp nhị phân, .gitignore, tên có ký tự đặc biệt");
await S.before(U, 102, 3);
b.put(".gitignore", "bi-mat.env\n");
b.put("bi-mat.env", "K=1\n");
b.put("anh.png", Buffer.from([137, 80, 78, 71, 0, 1, 2]));
b.put(":(glob)*[a].txt", "1\n");
await S.after(U, 102, 3);
d = await S.turnDiff(U, 102, 3);
ok(by(d, "anh.png")?.binary && !by(d, "bi-mat.env"), "ảnh là nhị phân, tệp bị giấu không hiện", d);
ok((await S.turnPatch(U, 102, 3, ":(glob)*[a].txt")).hunks.length === 1, "tên có ký tự mẫu chỉ khớp đúng tệp đó");
const img = await S.readAt(U, 102, 3, "anh.png", "after", { base64: true });
ok(img.binary && Buffer.from(img.base64, "base64").length === 7, "đọc được nội dung ảnh", img);

console.log("6. Không có bản chụp: nói rõ vì sao, và chỉ giữ 40 lượt");
ok((await miss(S.turnDiff(U, 102, 999))) === "none", "lượt không có bản chụp");
ok((await miss(S.turnDiff(U, 103, 1))) === "none", "phiên chưa chụp lần nào");
const big = lab.session(104);
for (let i = 0; i < 11; i++) { big.put(`v${i}.bin`, ""); fs.truncateSync(big.at(`v${i}.bin`), 19 * 1048576); }
await S.before(U, 104, 1);
ok((await miss(S.turnDiff(U, 104, 1))) === "big", "quá 200 MB: bỏ qua và nói rõ");
ok((await miss(S.turnDiff(U, "../x", 1))) !== null && (await miss(S.turnDiff(U, 101, "1;ls"))) !== null, "mã sai bị từ chối");
const c = lab.session(105);
for (let n = 1; n <= 43; n++) { c.put("n.txt", `${n}\n`); await S.before(U, 105, n); }
const left = await S.turnsOf(U, 105);
ok(left.length === 40 && left[0] === 4, "giữ 40 lượt gần nhất", left);
ok(by(await S.turnDiff(U, 105, S.WHOLE), "n.txt")?.add === 1, "so cả phiên vẫn còn sau khi bỏ lượt cũ");

console.log("7. Công cụ ghi tệp đợi bản chụp trước lượt, công cụ đọc thì không");
const e = lab.session(106);
for (let i = 0; i < 300; i++) e.put(`f/${i}.txt`, "cũ\n");
const t = S.turnSnap(U, 106, 1), seen = [];
const g = t.guard({ seen: () => {}, check: async (n) => (n === "bash" ? null : n === "write_file" ? "không" : null) });
const order = [];
await Promise.all([
  g.check("read_file", {}).then(() => order.push("đọc")),
  g.check("write_file", {}).then((r) => { seen.push(r); order.push("bị từ chối"); }),
  g.check("bash", {}).then(() => { e.put("f/0.txt", "mới\n"); order.push("ghi"); }),
]);
ok(order.at(-1) === "ghi" && seen[0] === "không", "ghi sau cùng, lời từ chối trả về ngay", order);
ok((await S.readAt(U, 106, 1, "f/0.txt", "before")).content === "cũ\n", "bản trước lượt là nội dung cũ");
lab.close();
end();
