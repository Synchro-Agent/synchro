// Ghi tệp an toàn của phiên Levitate (server/codefiles.ts): không đè lên bản mà agent hay người khác vừa sửa.
import { loadTs } from "../lib/ts.mjs";
import { checks, wsLab } from "../lib/wslab.mjs";

const lab = await wsLab("save");
const { U } = lab;
const M = await loadTs(["server/codefiles", "server/wsupload"]), F = M["server/codefiles"];
const put = (u, d, dir, name, x) => M["server/wsupload"].uploadToSession(u, d, dir, name, new Blob([x]));
const { ok, end } = checks();
const fails = (p) => p.then(() => null, (e) => e);
const s = lab.session(201), D = "s201";

s.put("a.txt", "bản đầu\n");
const r = await F.readFile(U, D, "a.txt");
ok(r.content === "bản đầu\n" && /^[0-9a-f]{32}$/.test(r.hash), "đọc kèm mã băm", r);
s.put("a.txt", "agent vừa sửa\n");
let e = await fails(F.saveFile(U, D, "a.txt", "của tôi\n", r.hash));
ok(e?.status === 409 && e.extra.content === "agent vừa sửa\n", "tệp đã đổi: 409 kèm bản đang có", e?.extra);
ok(s.get("a.txt") === "agent vừa sửa\n", "không ghi đè");
const w = await F.saveFile(U, D, "a.txt", "của tôi\n", e.extra.hash);
ok(s.get("a.txt") === "của tôi\n" && w.hash === (await F.readFile(U, D, "a.txt")).hash, "chọn giữ bản của tôi", w);
ok((await F.saveFile(U, D, "a.txt", "nữa\n", w.hash)).ok, "lưu tiếp bằng mã băm vừa nhận");
s.rm("a.txt");
e = await fails(F.saveFile(U, D, "a.txt", "x", w.hash));
ok(e?.status === 409 && e.extra.gone === true && e.extra.hash === "", "tệp vừa bị xóa cũng báo", e?.extra);
ok(s.get("a.txt") === null, "không tự tạo lại tệp đã xóa");
e = await fails(F.saveFile(U, D, "mới/b.txt", "b", ""));
ok(!e && s.get("mới/b.txt") === "b", "base rỗng: tạo tệp mới", e?.message);
e = await fails(F.saveFile(U, D, "mới/b.txt", "c", ""));
ok(e?.status === 409 && s.get("mới/b.txt") === "b", "base rỗng mà tệp đã có: không đè");
ok((await F.saveFile(U, D, "mới/b.txt", "thẳng")).ok && s.get("mới/b.txt") === "thẳng", "không có base: ghi như trước");
ok((await fails(F.saveFile(U, D, "mới/b.txt", "x", "zz")))?.status === 400, "mã băm sai dạng bị từ chối");
ok((await fails(F.saveFile(U, D, "../ra.txt", "x", "")))?.status === 400, "không ra ngoài thư mục phiên");

const big = "dòng \"có\\ dấu\" cần thoát\n".repeat(120_000);
s.put("lớn.txt", big);
const l = await F.readFile(U, D, "lớn.txt");
ok(l.truncated && l.size === Buffer.byteLength(big) && l.content.length > 1_000_000, "hơn 2 MB: cắt và nói rõ", l.size);
s.put("lớn.txt", `${big}thêm`);
ok((await F.readFile(U, D, "lớn.txt")).hash !== l.hash, "mã băm tính cả phần bị cắt");
s.put("a.bin", Buffer.from([1, 0, 2]));
ok((await F.readFile(U, D, "a.bin")).binary, "tệp nhị phân");

s.put(".env", "A=<REDACTED_KEY_12>\nB=<REDACTED_KEY_9>\n");
s.put("ghi.md", "không có khóa");
s.put("api/.env.local", "C=<REDACTED_KEY_12>");
s.put("cấu-hình.ts", "k='<REDACTED_KEY_12>'");
const t = await F.taggedFiles(U, D, ["./cấu-hình.ts", "ghi.md", "đã-xóa", "../ngoài"]);
ok(t.files.map((x) => x.path).sort().join() === ".env,api/.env.local,cấu-hình.ts"
  && t.files.find((x) => x.path === ".env").tags.join() === "<REDACTED_KEY_12>,<REDACTED_KEY_9>",
  "tìm nhãn khóa đã che, cả trong .env không có ở danh sách thay đổi", t);
await F.untagFile(U, D, ".env", { "<REDACTED_KEY_12>": "sk-$&-1", khác: "x" });
ok(s.get(".env") === "A=sk-$&-1\nB=\n", "điền khóa thật, nhãn không còn khóa thì để trống", s.get(".env"));
console.log("Ghi thay cả tệp, không ai đọc phải bản dở");
s.put("chạy.sh", "a".repeat(200_000));
s.sh("chmod 755 'chạy.sh' && ln -s 'chạy.sh' nối");
const inode = () => s.sh("ls -Li 'chạy.sh'").trim().split(/\s+/)[0], was = inode();
await F.saveFile(U, D, "nối", "mới");
ok(s.get("chạy.sh") === "mới" && inode() !== was, "bản mới thế chỗ một lần, không cắt trống tệp đang có", [was, inode()]);
ok(/^lrwx/.test(s.sh("ls -l nối")) && /^-rwxr-xr-x/.test(s.sh("ls -l 'chạy.sh'")), "liên kết và quyền chạy còn nguyên",
  s.sh("ls -l"));
ok(!s.sh("ls -A").includes(".tmp"), "không để lại tệp tạm", s.sh("ls -A"));
console.log("Liên kết trỏ ra ngoài thư mục phiên: không ghi theo");
const far = lab.session(202);
far.put("giữ.txt", "nguyên");
s.sh("ln -s ../s202 ra && ln -s ../s202/giữ.txt ra.txt && ln -s ../s202/chưa-có.txt treo.txt");
const out = [
  ["lưu qua tệp", () => F.saveFile(U, D, "ra.txt", "x")],
  ["lưu qua thư mục", () => F.saveFile(U, D, "ra/giữ.txt", "x")],
  ["tạo mới", () => F.newPath(U, D, "ra/mới.txt", false)],
  ["chuyển ra", () => F.movePath(U, D, "ghi.md", "ra/ghi.md")],
  ["chuyển vào", () => F.movePath(U, D, "ra/giữ.txt", "lấy.txt")],
  ["điền khóa", () => F.untagFile(U, D, "ra.txt", {})],
  ["tải lên", () => put(U, D, "ra", "lên.txt", "x")],
];
for (const [name, p] of out) ok((await fails(p()))?.status === 400, `${name}: bị từ chối`);
ok(far.sh("ls -A").trim() === "giữ.txt" && far.get("giữ.txt") === "nguyên", "nơi ngoài không đổi gì", far.sh("ls -A"));
await F.saveFile(U, D, "treo.txt", "trong");
ok(far.get("chưa-có.txt") === null && s.get("treo.txt") === "trong", "liên kết treo: ghi ngay tại chỗ, không ra ngoài");
ok((await F.movePath(U, D, "ra.txt", "nối-khác.txt")).ok, "đổi tên chính liên kết thì được");
lab.close();
end();
