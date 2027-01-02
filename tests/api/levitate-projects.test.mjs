// Dự án trong Levitate: danh sách nhẹ (không kéo chữ trong tệp dự án về), và các phiên thuộc một dự án. Chạy không cần
// máy chủ: node tests/api/levitate-projects.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 400)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-levproj-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "k", SYNCHRO_MIN_FREE_MB: "1" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

try {
  const { authstore: A, chatstore: CS, codestore: C } = await loadTs(["authstore", "chatstore", "codestore"]);
  const user = (n) => A.createUser({ email: `${n}@levproj.test`, name: n, verified: true }).id;
  const a = user("a"), b = user("b"), big = "chữ trong tệp ".repeat(5000);
  const proj = (id, o = {}) => ({ kind: "project", id: String(id), upd: id, data: JSON.stringify({ id, name: `Dự án ${id}`,
    ins: "Trả lời ngắn", ctx: [{ id: 1, name: "a.md", kind: "file", chars: big.length, text: big, chunks: [big] }], ...o }) });
  CS.pushItems(a, [proj(1), proj(2), { kind: "chat", id: "9", upd: 1, data: "{}" }]);
  CS.pushItems(a, [{ kind: "project", id: "2", upd: 99, deleted: true }]);
  CS.pushItems(b, [proj(3)]);

  const l = CS.projectsOf(a);
  ok(l.length === 1 && l[0].id === 1, "chỉ dự án còn dùng của chính người này", l.map((x) => x.id));
  ok(l[0].ins === "Trả lời ngắn" && l[0].ctx[0].name === "a.md" && l[0].ctx[0].chars === big.length, "đủ hướng dẫn và tên tệp", l[0].ins);
  ok(JSON.stringify(l).length < 1000, "không kèm chữ trong tệp", JSON.stringify(l).length);
  const s = CS.itemsByKey(a, ["project:1"])[0];
  ok(JSON.parse(s.data).ctx[0].text === big, "bản gốc trên máy chủ còn nguyên chữ");

  C.putSession(a, 11, { title: "Trong dự án", data: { nodes: [], project: { id: 1, name: "Dự án 1" } } });
  C.putSession(a, 12, { title: "Dự án khác", data: { nodes: [], project: { id: 2, name: "Dự án 2" } } });
  C.putSession(a, 13, { title: "Không dự án", data: { nodes: [], project: null } });
  C.putSession(a, 14, { title: "Đã xóa", data: { nodes: [], project: { id: 1, name: "Dự án 1" } } });
  C.putSession(b, 15, { title: "Người khác", data: { nodes: [], project: { id: 1, name: "Dự án 1" } } });
  C.deleteSession(a, 14);
  ok(JSON.stringify(C.sessionsOfProject(a, 1)) === "[11]", "đúng phiên của dự án, không lấy phiên đã xóa hay của người khác", C.sessionsOfProject(a, 1));
} catch (e) { fail++; console.log("  ✗ lỗi", e.stack); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
