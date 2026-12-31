// Bộ não hiện và tải về: tải về không mất ghi chú có tên gần giống, bảng đoạn chat ghi tên model thay cho mã, và phần
// khung của các trang tự động có bản tiếng Anh đủ từng dòng. Tự chạy được, không cần dev:mock.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-brainshow-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "brain-show",
  SKILLS_DIR: path.join(tmp, "skills") });
delete process.env.SYNCHRO_ENGINE_USER; delete process.env.WS_AGENT_URL;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { brain: B, authstore: AS, modelreg: G, "shared/brainframe": F } =
  await loadTs(["brain", "authstore", "modelreg", "shared/brainframe"]);
const U = AS.createUser({ email: "s@brain.test", name: "S", verified: true }), d = AS.db();
B.ensureBase(U);

console.log("1. Tải về: ghi chú có tên gần giống nhau");
const put = (title, body, kind = "note") => d.prepare(`INSERT INTO brain_notes
  (id, user_id, kind, title, tkey, conv, body, props, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, '{}', 1, 1)`)
  .run(`bn_${Math.random()}`, U.id, kind, title, B.fold(title), body);
const long = "Kế hoạch ra mắt ".repeat(9);
const mine = [["A/B", "một"], ["A:B", "hai"], ["A?B", "ba"], ["a-b", "bốn"], [`${long}1`, "năm"], [`${long}2`, "sáu"]];
for (const [t, b] of mine) put(t, `nội dung ${b}`);
const JSZip = createRequire(path.join(process.cwd(), "package.json"))("jszip");
const zip = await JSZip.loadAsync(await B.exportBrain(U));
const files = Object.values(zip.files).filter((f) => !f.dir);
const text = (await Promise.all(files.map((f) => f.async("string")))).join("\n");
ok(files.length === B.allNotes(U.id).length, "số tệp bằng số ghi chú", files.map((f) => f.name));
ok(mine.every(([, b]) => text.includes(`nội dung ${b}`)), "đủ nội dung của mọi ghi chú");
const low = files.map((f) => f.name.normalize("NFC").toLowerCase());
ok(new Set(low).size === low.length, "không tên nào trùng trên máy không phân biệt hoa thường", low);
ok(files.some((f) => f.name.endsWith("/A-B (2).md")), "tên sau có thêm số", files.map((f) => f.name));

console.log("2. Tên model thay cho mã");
G.syncPlan("sub-codex", [{ id: "gpt-9-luna", name: "GPT-9 Luna" }], { by: "admin", valid: true });
B.afterTurn(U, { skills: true, conv: "c1", messages: [{ role: "user", content: "Kế hoạch tuần" }] },
  { text: "Đã rõ.", model: "sub-codex/gpt-9-luna" });
B.afterTurn(U, { skills: true, conv: "c2", messages: [{ role: "user", content: "Việc khác" }] },
  { text: "Đã rõ.", model: "openai/gpt-la-lung" });
const names = B.brainTable(U.id, "chats").flatMap((r) => r.models);
ok(names.includes("GPT-9 Luna"), "bảng ghi tên trong sổ model", names);
ok(names.includes("GPT la lung"), "model lạ thì suy tên từ mã", names);
B.ensureBase(U);

console.log("3. Bản tiếng Anh của phần khung");
const row = B.allNotes(U.id).find((n) => n.conv === "c1");
d.prepare("UPDATE brain_notes SET props = ? WHERE id = ?").run(JSON.stringify({ ...row.props, gist: "gist", points: ["p"],
  decisions: ["q"], tasks: ["x"], topics: ["T"], entities: ["E"], related: ["R"], skills: ["s"], connectors: ["c"],
  distilledAt: Date.now() }), row.id);
B.setTask(U, row.title, "x", false);
const L = ["Học từ [[T]]: cập nhật [[A]], [[B]]", "Học từ [[T]]", "Biên soạn lại [[A]], [[B]]",
  "Gộp “A” vào [[B]] (cùng một thứ; tên cũ thành tên khác)", "Tự nối 3 chỗ nhắc tên thành liên kết",
  "Xếp chủ đề vào 2 bản đồ: [[A]], [[B]]", "Viết lại chân dung trong [[Về bạn]]",
  "Tự cập nhật Hướng dẫn cho Synchro từ [[Về bạn]]", "Tổng hợp lại [[Bộ não]]",
  "Bộ não vừa được tạo và nhận [[Quy tắc hàng đầu]] của người dùng", "Chưa học được một đoạn chat: timeout"];
const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const vi = (s) => VI.test(s.replace(/\[\[[^\]]*\]\]/g, ""));
const left = [];
for (const l of [...L, ...L.map((x) => `- 10:20 · ${x}`)]) if (vi(F.brainFrameEn(l, (s) => s))) left.push(l);
const KINDS = ["hub", "about", "model", "index", "log", "chat", "daily"];
const seen = new Set();
// Mục lục và Gần đây kèm câu đầu của từng trang: đó là nội dung, không phải khung.
for (const n of B.allNotes(U.id)) {
  if (!KINDS.includes(n.kind)) continue;
  seen.add(n.kind);
  for (const l of n.body.split("\n")) {
    const own = /^- \[\[.+?\]\]: /.test(l) && !/Synchro luôn|của bạn$|mọi trang$|vừa học$/.test(l);
    if (!own && vi(F.brainFrameEn(l, (s) => s))) left.push(`${n.kind}: ${l}`);
  }
}
ok(seen.size === KINDS.length, "xét đủ các loại trang", [...seen]);
ok(!left.length, "không dòng khung nào còn tiếng Việt", left);
ok(F.brainFrameEn("- An thích cà phê", (s) => s) === "- An thích cà phê", "nội dung học được giữ nguyên");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
