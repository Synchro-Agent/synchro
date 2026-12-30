// Tìm phiên Levitate theo chữ trong hội thoại (server/codesearch.ts, shared/codesearch.ts): không cần dấu, không lộ
// phiên của người khác hay phiên đã xóa.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { checks } from "../lib/wslab.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-codesearch-"));
process.env.DATA_DIR = tmp;
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const m = await loadTs(["server/codestore", "server/authstore", "server/codesearch", "shared/codesearch"]);
const C = m["server/codestore"], S = m["server/codesearch"], P = m["shared/codesearch"];
const { ok, end } = checks();
const user = (n) => m["server/authstore"].createUser({ email: `${n}@tim.test`, name: n, verified: true });
const a = user("a"), b = user("b");
const put = (u, id, user, ai) => C.putSession(u.id, id, { title: "Phiên", data: { nodes: [{ id: 1, parent: 0, user, ai }] } });
put(a, 1, "Sửa giao diện", `${"mở đầu ".repeat(20)}đã thêm Bảng Giá mới ở đầu trang ${"kết ".repeat(60)}`);
put(a, 2, "Viết hàm đăng nhập", "xong");
put(b, 3, "bảng giá của người khác", "x");
let r = await S.searchSessions(a.id, "bang gia");
ok(r.hits.length === 1 && r.hits[0].id === 1 && r.hits[0].text.includes("Bảng Giá mới"), "tìm không dấu, có đoạn trích", r);
ok(r.hits[0].text.startsWith("…") && r.hits[0].text.length < 140, "đoạn trích ngắn, quanh chỗ khớp", r.hits[0].text);
r = await S.searchSessions(a.id, "nhập đăng");
ok(r.hits[0]?.id === 2, "các từ không cần đúng thứ tự", r);
ok(!(await S.searchSessions(a.id, "bảng nhập")).hits.length, "các từ phải cùng nằm trong một tin");
C.deleteSession(a.id, 1);
ok(!(await S.searchSessions(a.id, "bang gia")).hits.length, "phiên đã xóa không hiện");
ok(P.hitOf([{ user: "ký tự tách dấu: tìm thấy".normalize("NFD") }], P.wordsOf("tim thay"))?.includes("tìm thấy"),
  "chữ gõ dạng tách dấu vẫn trích đúng chỗ");
end();
