// Ghi tệp an toàn của phiên Levitate (server/codefiles.ts): không đè lên bản mà agent hay người khác vừa sửa.
import { loadTs } from "../lib/ts.mjs";
import { checks, wsLab } from "../lib/wslab.mjs";

const lab = await wsLab("save");
const { U } = lab;
const F = (await loadTs(["server/codefiles"]))["server/codefiles"];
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
lab.close();
end();
