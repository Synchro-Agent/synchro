// Nhập bộ nhớ (Cài đặt → Bộ não): chỉ bỏ dấu đầu dòng của danh sách ("- ", "• ", "1. ", "2) "), số mở đầu câu là
// nội dung ("18 tuổi", "2007 là năm sinh", "3.5 triệu") thì giữ nguyên. Sửa từng mục và hoàn tác xóa.
// Tự chạy được, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-memimport-"));
process.env.DATA_DIR = tmp; process.env.DATA_KEY = "mem-import"; process.env.SYNCHRO_RELAX_LIMITS = "1";
const O = "http://localhost:3200";
const { authstore: AS, "api/memory/route": R } = await loadTs(["authstore", "api/memory/route"]);
const u = AS.createUser({ email: "m@mem.test", name: "M", verified: true });
const seed = new Request(O + "/", { headers: { host: "localhost:3200" } });
const cookie = AS.createSession(u, seed, "password").split(";")[0];
const call = async (method, body, q = "") => {
  const r = await R[method](new Request(`${O}/api/memory${q}`, { method,
    headers: { origin: O, host: "localhost:3200", "content-type": "application/json", cookie },
    ...(body ? { body: JSON.stringify(body) } : {}) }));
  return (await r.json()).items.map((x) => x.content);
};

console.log("1. Dán văn bản nhiều dòng");
const lines = ["18 tuổi, đang học lớp 12", "2007 là năm sinh của tôi", "3.5 triệu là ngân sách mỗi tháng",
  "- Thích trả lời ngắn gọn", "• Đang ôn thi IELTS", "* Sống ở Auckland", "1. Học lập trình Python",
  "12) Chơi đàn guitar", "  - Nuôi một con mèo", "---", "", "-"];
const got = await call("POST", { text: lines.join("\n") });
const want = ["18 tuổi, đang học lớp 12", "2007 là năm sinh của tôi", "3.5 triệu là ngân sách mỗi tháng",
  "Thích trả lời ngắn gọn", "Đang ôn thi IELTS", "Sống ở Auckland", "Học lập trình Python", "Chơi đàn guitar",
  "Nuôi một con mèo"];
ok(JSON.stringify([...got].sort()) === JSON.stringify([...want].sort()),
  "giữ số mở đầu câu, chỉ bỏ dấu danh sách", got);

console.log("2. Mục tự thêm");
await call("DELETE");
const own = await call("POST", { items: ["1. Ưu tiên số một là gia đình", "- 5 độ là quá lạnh với tôi", "18 tuổi"] });
ok(["1. Ưu tiên số một là gia đình", "- 5 độ là quá lạnh với tôi", "18 tuổi"].every((x) => own.includes(x)),
  "lưu đúng như đã gõ", own);

console.log("3. Sửa một mục, xóa rồi hoàn tác");
const mem = () => AS.db().prepare("SELECT * FROM user_memory WHERE user_id = ? ORDER BY created_at, rowid").all(u.id);
const send = async (method, body, q = "") => {
  const r = await R[method]?.(new Request(`${O}/api/memory${q}`, { method,
    headers: { origin: O, host: "localhost:3200", "content-type": "application/json", cookie },
    ...(body ? { body: JSON.stringify(body) } : {}) }));
  return { s: r?.status, j: await r?.json() };
};
AS.db().prepare("UPDATE user_memory SET created_at = created_at - 5000 WHERE id = ?").run(mem()[0].id);
const [first, second] = mem();
let r = await send("PATCH", { id: first.id, content: "  Gia đình   là ưu tiên số một " });
ok(r.s === 200 && mem()[0].content === "Gia đình là ưu tiên số một" && mem()[0].created_at === first.created_at,
  "sửa đúng mục, giữ chỗ cũ", r);
r = await send("PATCH", { id: first.id, content: second.content });
ok(r.s === 400 && /giống vậy/.test(r.j.error), "sửa thành trùng mục khác thì báo lý do", r);
r = await send("PATCH", { id: first.id, content: " a " });
ok(r.s === 400 && mem()[0].content === "Gia đình là ưu tiên số một", "sửa quá ngắn thì giữ mục cũ", r);
const other = AS.createUser({ email: "o@mem.test", name: "O", verified: true });
AS.db().prepare("UPDATE user_memory SET user_id = ? WHERE id = ?").run(other.id, second.id);
r = await send("PATCH", { id: second.id, content: "Chữ của người khác" });
ok(r.s === 400 && AS.db().prepare("SELECT content FROM user_memory WHERE id = ?").get(second.id).content
  === second.content, "không sửa được mục của người khác", r);
r = await send("GET");
const item = r.j.items[0];
await send("DELETE", null, `?id=${item.id}`);
ok(!mem().some((m) => m.content === item.content), "xóa xong thì mục không còn");
r = await send("POST", { restore: item });
ok(r.j.items[0].content === item.content && r.j.items[0].createdAt === item.createdAt,
  "hoàn tác: mục về đúng chỗ cũ", r.j.items);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
