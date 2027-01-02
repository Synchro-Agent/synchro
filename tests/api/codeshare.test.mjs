// "Chia sẻ phiên" từ đầu tới cuối: xem trước, tạo, đổi hạn, ngừng, với một phiên có đủ thứ không được lộ (khóa, đường
// dẫn có tên người, email, suy nghĩ, đầu ra công cụ, tệp .env). Lượt sửa tệp có bản chụp thật trong workspace.
// Chạy: node tests/api/codeshare.test.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { counter, openShip, wait } from "../lib/shiplab.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const { ok, end } = counter();
const S = await openShip(), U = "/api/codeshare";
const an = S.as("an@synchro.test"), binh = S.as("binh@synchro.test"), moi = S.as("moi@synchro.test",
  { verified: false });
const boss = S.as("lab@synchro.test");
const SID = 1001, CS = S.L.m["server/codestore"], SH = S.L.m["server/sharestore"], SN = S.L.m["server/codesnap"];
// Máy đang bận thì việc quá bốn giây trả về mã để hỏi lại: chờ như trang vẫn chờ.
const go = async (who, op, more = {}, sid = SID) =>
  wait(who, U, sid, await who.post(U, { op, sid, lang: "vi", ...more }));
const rnd = () => crypto.randomBytes(16).toString("hex");
const KEY = `sk_${"live"}_${rnd()}`, ENV = rnd(), THINK = "suy nghĩ riêng của model", OUT = "đầu ra dài của công cụ";

// Khóa riêng viết thẳng trong mã: bản vá trải nó ra từng dòng, mỗi dòng đứng riêng không còn khớp mẫu nào.
const ROWS = Array.from({ length: 6 }, () => crypto.randomBytes(48).toString("base64"));
const PEM = ["-----BEGIN PRIVATE KEY-----", ...ROWS, "-----END PRIVATE KEY-----"].join("\n");
const LONG = `curl -H 'a: ${"x".repeat(128)}' -H 'k: ${KEY}' b.example`;
const root = S.project(an.id, SID, { "src/gia.js": "export const gia = 1;\n", ".env": `API_TOKEN=${ENV}\n` });
await SN.before(an.id, SID, 1);
fs.writeFileSync(path.join(root, "src/gia.js"),
  `export const gia = 2;\n// </script><script>alert(1)</script> ${ENV}\n`);
fs.writeFileSync(path.join(root, "src/khoa.js"), `export const khoa = \`${PEM}\`;\n`);
fs.appendFileSync(path.join(root, ".env"), `KHOA_MOI=${rnd()}\n`);
await SN.after(an.id, SID, 1);
const tool = (name, input, more = {}) => ({ k: "tool", name, input, ok: true, done: true, output: OUT, ...more });
const T = [
  { id: 1, parent: 0, done: true, user: `Sửa giá giúp tôi, khóa là ${KEY}`,
    atts: [{ name: "ghi-chu.txt", text: "ghi chú gửi kèm" }],
    ai: "Đã sửa.", steps: [
      { k: "think", text: THINK },
      tool("bash", { command: "cat /Users/nguyenvanan/du-an/src/gia.js" }),
      tool("bash", { command: LONG }),
      tool("edit_file", { path: "src/gia.js" }, { diff: { path: "src/gia.js", add: 2, del: 1 } }),
      { k: "text", text: `Đã sửa ở /Users/nguyenvanan/du-an, báo cho an@synchro.test. <!-- ẩn --> `
        + `git: https://an:${rnd()}@github.com/x/y [bấm](javascript:alert(1)) <img src=x onerror=alert(1)>` },
    ] },
  { id: 2, parent: 1, done: true, user: "Nhánh bỏ", ai: "câu trả lời nhánh bỏ" },
  { id: 3, parent: 1, done: true, user: "Nhánh chọn", ai: "câu trả lời nhánh chọn" },
  { id: 4, parent: 3, done: false, user: "đang chạy dở", ai: "chưa xong" },
];
CS.putSession(an.id, SID, { title: `Sửa giá ${KEY}`, data: { nodes: T, sel: { 1: 3 } } });

console.log("1. Bản xem trước là đúng thứ sẽ công khai");
let r = await go(an, "preview");
const flat = JSON.stringify(r.j);
ok(r.s === 200 && r.j.snap.kind === "code" && r.j.turns === 2, "đúng nhánh đang xem, bỏ câu chưa xong", r.j);
ok(flat.includes("nhánh chọn") && !flat.includes("nhánh bỏ") && !flat.includes("chưa xong"), "không kèm nhánh khác");
ok(!flat.includes(KEY) && !flat.includes(ENV) && r.j.hidden >= 3 && flat.includes("khóa đã ẩn"),
  "khóa trong câu hỏi, tên phiên và trong code đều bị che, có đếm", r.j.hidden);
ok(!/nguyenvanan|an@synchro\.test|an:[0-9a-f]+@/.test(flat), "tên người trong đường dẫn, email, token git bị bỏ", flat);
ok(!flat.includes(THINK) && !flat.includes(OUT) && !flat.includes("ẩn -->"), "không có suy nghĩ, đầu ra, chữ ẩn");
const diff = r.j.snap.msgs.flatMap((m) => m.segs).find((s) => s.k === "diff");
ok(diff.files.find((f) => f.path === "src/gia.js").hunks[0].lines.some((l) => l.startsWith("+export const gia = 2")),
  "code đã đổi có trong bản chia sẻ", diff);
const pem = diff.files.find((f) => f.path === "src/khoa.js").hunks[0].lines;
ok(pem.length === 8 && !ROWS.some((x) => flat.includes(x)) && pem[0].startsWith("+"),
  "khóa riêng nhiều dòng trong code: che cả thân khóa, giữ số dòng", pem);
ok(flat.includes("curl -H") && !flat.includes(KEY.slice(0, 12)), "lệnh dài bị cắt giữa khóa: không để lại khúc đầu");
ok(diff.files.find((f) => f.path === ".env")?.hid && !diff.files.find((f) => f.path === ".env").hunks,
  ".env: chỉ tên, không nội dung", diff);
ok(r.j.atts.length === 1 && !flat.includes("ghi chú gửi kèm"), "tệp gửi kèm mặc định không đi theo", r.j.atts);
const withAtt = await go(an, "preview", { attach: [r.j.atts[0].id] });
ok(JSON.stringify(withAtt.j.snap).includes("ghi chú gửi kèm"), "chọn thì mới kèm");
const noCode = await go(an, "preview", { code: false });
ok(!JSON.stringify(noCode.j).includes("gia = 2"), "bỏ chọn code đã đổi: không còn dòng code nào");
const upto = await go(an, "preview", { node: 1 });
ok(upto.j.turns === 1 && !JSON.stringify(upto.j).includes("nhánh chọn"), "chia sẻ từ một câu trả lời: tới đúng câu đó");

console.log("2. Tạo, xem, đổi hạn, ngừng");
r = await go(an, "preview");
CS.putSession(an.id, SID, { data: { nodes: [...T, { id: 5, parent: 3, done: true, user: "câu mới", ai: "bí mật mới" }],
  sel: { 1: 3, 3: 5 } } });
let p = await go(an, "publish", { key: r.j.key, days: 7 });
const token = p.j.share.token;
const seen = SH.publicShare(token);
ok(p.s === 200 && JSON.stringify(seen.snap) === JSON.stringify(r.j.snap),
  "công khai đúng bản vừa xem, không kèm câu mới có sau đó", p.j);
ok(!JSON.stringify(seen).includes(an.id) && Object.keys(seen).join() === "snap,at", "người xem không biết chủ là ai");
ok((await go(an, "publish", { key: r.j.key, days: 7 })).s === 409, "mã xem trước chỉ dùng một lần");
SH.countView(token);
SH.countView(token);
ok((await go(an, "status")).j.share.views === 2, "đếm lượt xem");
r = await go(an, "preview");
p = await go(an, "publish", { key: r.j.key, days: 0 });
ok(p.j.share.token === token && p.j.share.expiresAt === null
  && JSON.stringify(SH.publicShare(token)).includes("bí mật mới"), "cập nhật giữ nguyên đường dẫn", p.j);
p = await go(an, "expiry", { days: 1 });
ok(Math.abs(p.j.share.expiresAt - Date.now() - 86_400_000) < 60_000, "đổi hạn");
for (const days of [2, -1, "x", null, 1e9]) {
  const x = await go(an, "expiry", { days });
  ok(days === null ? x.s === 200 : x.s === 400, `hạn lạ: ${days}`, x);
}
await go(an, "expiry", { days: 1 });
S.db.prepare("UPDATE shares SET expires_at = ? WHERE token = ?").run(Date.now() - 1, token);
ok(SH.publicShare(token) === null && (await go(an, "status")).j.share === null, "hết hạn: đường dẫn chết ngay");
r = await go(an, "preview");
p = await go(an, "publish", { key: r.j.key, days: 7 });
ok(p.j.share.token !== token && SH.publicShare(token) === null,
  "tạo lại sau khi hết hạn: địa chỉ mới, địa chỉ cũ vẫn chết");
const now = p.j.share.token;
S.db.prepare("UPDATE shares SET expires_at = 5 WHERE token = ?").run(now);
ok(SH.sweepShares() === 1 && !S.db.prepare("SELECT 1 FROM shares WHERE token = ?").get(now), "dọn hẳn bản hết hạn");
r = await go(an, "preview");
p = await go(an, "publish", { key: r.j.key, days: 30 });
ok((await go(binh, "stop")).j.ok === false && SH.publicShare(p.j.share.token), "người khác không ngừng được");
ok((await go(an, "stop")).j.ok && !SH.publicShare(p.j.share.token), "ngừng chia sẻ: chết ngay");

console.log("3. Người khác, khách, phiên đã xóa");
ok((await go(binh, "preview")).s === 409, "phiên cùng số của người khác không đọc được");
ok((await S.post("", U, { op: "status", sid: SID })).s === 401, "chưa đăng nhập");
ok((await an.post(U, { op: "stop", sid: SID }, { origin: "https://ke-xau.test" })).s === 403, "trang khác gọi thay");
r = await go(an, "preview");
ok((await go(binh, "publish", { key: r.j.key, days: 7 })).s === 409, "mã xem trước của người khác không dùng được");
CS.putSession(moi.id, 5, { title: "x", data: { nodes: [{ id: 1, parent: 0, done: true, user: "a", ai: "b" }],
  sel: {} } });
r = await go(moi, "preview", {}, 5);
ok(r.s === 200 && (await go(moi, "publish", { key: r.j.key, days: 7 }, 5)).s === 403,
  "chưa xác minh: không công khai được", r);
r = await go(an, "preview", {}, 7);
ok(r.s === 409 && r.j.unsynced, "phiên chỉ có ở trình duyệt: nói rõ để hỏi người dùng", r);
r = await go(an, "preview", { data: { title: "Tắt đồng bộ", nodes: [{ id: 1, parent: 0, done: true, user: `k ${KEY}`,
  ai: "trả lời" }], sel: {} } }, 7);
ok(r.s === 200 && !JSON.stringify(r.j).includes(KEY) && !CS.getSession(an.id, 7),
  "gửi một lần: vẫn lọc, không lưu phiên", r);
for (const data of [{ nodes: "x" }, { nodes: [null, 1, { id: 1, parent: 1 }], sel: 5 }, []]) {
  const x = await go(an, "preview", { data }, 8);
  ok(x.s >= 400 && x.s < 500, "dữ liệu méo: từ chối gọn", x);
}
r = await go(an, "preview");
p = await go(an, "publish", { key: r.j.key, days: 7 });
const last = p.j.share.token;
r = await go(an, "preview");
await S.L.m["app/api/code/sessions/route"].DELETE(new Request(`http://localhost/api/code/sessions?id=${SID}`,
  { method: "DELETE", headers: { host: "localhost", origin: "http://localhost", cookie: an.cookie } }));
ok(!SH.publicShare(last), "xóa phiên thì đường dẫn chia sẻ chết");
ok((await go(an, "publish", { key: r.j.key, days: 7 })).s >= 400, "bản xem trước cũ không hồi sinh được phiên đã xóa");

console.log("4. Phiên trên máy Mac");
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "share-mac-")));
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));
fs.writeFileSync(path.join(home, ".env"), `API_TOKEN=${ENV}\n`);
const M = 2001, mac = S.mac;
await S.pair(boss, M, home);
CS.putSession(boss.id, M, { title: "Máy", data: { nodes: [{ id: 1, parent: 0, done: true, user: "sửa",
  ai: `Xong trên MacBook của Lan, ở ${home}/a.js, API_TOKEN=${ENV}`, steps: [tool("edit_file", { path: `${home}/a.js` },
    { diff: { path: "a.js", add: 1, del: 0 } })] }], sel: {} } });
mac.changes.files = [{ path: "a.js", state: "edit", add: 1, del: 0 }];
mac.changes.patches["a.js"] = { path: "a.js", add: 1, del: 0, hunks: [{ head: "@@ -1 +1,2 @@",
  lines: [" let a", `+let token = "${ENV}"`] }] };
r = await go(boss, "preview", {}, M);
const txt = JSON.stringify(r.j);
ok(r.s === 200 && mac.asked.length === 1 && txt.includes("let token"), "code đã đổi đi qua thẻ hỏi trên máy", r);
ok(!txt.includes(ENV) && !txt.includes(home) && !txt.includes("MacBook của Lan"),
  "khóa trong .env của máy, đường dẫn, tên máy bị che", txt);
r = await go(boss, "preview", { again: true }, M);
ok(r.s === 200 && mac.asked.length === 1, "đổi lựa chọn trong hộp thoại: không hỏi lại");
mac.say = () => false;
r = await go(boss, "preview", {}, M);
ok(r.s === 409 && /từ chối/.test(r.j.error), "từ chối trên máy: không có bản xem trước", r);
r = await go(boss, "preview", { code: false }, M);
ok(r.s === 200 && mac.asked.length === 2 && !JSON.stringify(r.j).includes(ENV),
  "không kèm code: không hỏi, khóa trong câu trả lời vẫn bị che", r);
ok(!mac.sent.join().includes(ENV) && mac.sent.length > 3, "giá trị khóa chưa bao giờ rời máy", mac.sent.length);
const id = mac.id;
mac.id = "";
r = await go(boss, "preview", { code: false }, M);
ok(r.s === 409 && /Mở Synchro Desktop/.test(r.j.error), "máy vắng mặt: không lọc được thì không chia sẻ", r);
mac.id = id;
end();
