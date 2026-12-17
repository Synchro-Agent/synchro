// Nhật ký ngày của bộ não theo ngày ở nơi người dùng đang ở, không theo giờ máy chủ (bản thật chạy giờ UTC): chat lúc 1
// giờ sáng ở Việt Nam hay buổi sáng ở New Zealand phải nằm trong nhật ký hôm nay. Ghi chú có từ trước không đổi
// ngày, không sinh nhật ký trùng khi người dùng sang múi giờ khác. Tự chạy được, không cần dev:mock.
process.env.TZ = "UTC";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-brainday-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "brain-day",
  SKILLS_DIR: path.join(tmp, "skills") });
delete process.env.SYNCHRO_ENGINE_USER; delete process.env.WS_AGENT_URL;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { brain: B, authstore: AS } = await loadTs(["brain", "authstore"]);
const U = AS.createUser({ email: "d@brain.test", name: "D", verified: true }), d = AS.db();
B.ensureBase(U);

// Đồng hồ của lượt chat: 18:30 UTC ngày 16 = 1:30 sáng ngày 17 ở Việt Nam, 7:30 sáng ngày 17 ở New Zealand.
const realNow = Date.now, NOW = Date.UTC(2026, 11, 16, 18, 30);
const at = (ms, f) => { Date.now = () => ms; try { return f(); } finally { Date.now = realNow; } };
const turn = (conv, text, tz, ms = NOW) => at(ms, () => B.afterTurn(U,
  { skills: true, conv, messages: [{ role: "user", content: text }], ...(tz === undefined ? {} : { tz }) },
  { text: "Đã rõ.", model: "anthropic/claude-haiku-5-5" }));
const row = (conv) => B.allNotes(U.id).find((n) => n.conv === conv);
// Chưng cất xong (phần do model viết đóng vai), rồi dựng nhật ký bằng đúng đường thật của app.
const distilled = (conv) => {
  const n = row(conv);
  d.prepare("UPDATE brain_notes SET props = ? WHERE id = ?")
    .run(JSON.stringify({ ...n.props, gist: `tóm tắt ${conv}`, tasks: ["việc x"], distilledAt: NOW }), n.id);
  B.setTask(U, n.title, "việc x", false);
};
const dailies = () => B.allNotes(U.id).filter((n) => n.kind === "daily").map((n) => n.title).sort();

console.log("1. Ngày theo múi giờ của người dùng");
turn("vn", "Kế hoạch tuần ở Sài Gòn", "Asia/Ho_Chi_Minh");
distilled("vn");
ok(dailies().join() === "Nhật ký 2026-12-17", "1:30 sáng ở Việt Nam: nhật ký ngày 17", dailies());
ok(row("vn").body.includes("[[Nhật ký 2026-12-17]]"), "ghi chú nhánh trỏ tới nhật ký ngày 17", row("vn").body);
ok(/ngày 17\/12\/2026/.test(B.getNote(U.id, "Nhật ký 2026-12-17").body), "nội dung nhật ký ghi đúng ngày",
  B.getNote(U.id, "Nhật ký 2026-12-17").body);
turn("nz", "Kế hoạch tuần ở Auckland", "Pacific/Auckland");
distilled("nz");
const day17 = B.getNote(U.id, "Nhật ký 2026-12-17").body;
ok(dailies().length === 1 && day17.includes("tóm tắt vn") && day17.includes("tóm tắt nz"),
  "cùng ngày 17: chung một nhật ký", dailies());

console.log("2. Không biết hoặc sai múi giờ: theo giờ máy chủ như trước");
turn("none", "Chuyện không kèm múi giờ", undefined);
distilled("none");
turn("odd", "Chuyện có múi giờ lạ", "Sao/Hoa");
distilled("odd");
ok(dailies().join() === "Nhật ký 2026-12-16,Nhật ký 2026-12-17", "vào ngày 16 theo giờ máy chủ, không lỗi", dailies());

console.log("3. Đổi múi giờ: ngày của đoạn chat cũ giữ nguyên");
turn("vn", "Nói tiếp chuyện tuần này", "America/New_York", NOW + 3600_000);
distilled("vn");
ok(dailies().length === 2 && B.getNote(U.id, "Nhật ký 2026-12-17").body.includes("tóm tắt vn"),
  "đoạn chat không nhảy ngày, không có nhật ký trùng", dailies());

console.log("4. Ghi chú có từ trước (không có ngày riêng)");
const OLD = Date.UTC(2026, 10, 3, 20);
d.prepare("INSERT INTO brain_notes (id, user_id, kind, title, tkey, conv, body, props, created_at, updated_at)"
  + " VALUES ('bn_old', ?, 'chat', 'Chat cũ', ?, 'old', '', ?, ?, ?)")
  .run(U.id, B.fold("Chat cũ"), JSON.stringify({ date: OLD, gist: "tóm tắt cũ", tasks: ["việc x"], distilledAt: OLD }),
    OLD, OLD);
B.setTask(U, "Chat cũ", "việc x", false);
ok(dailies().includes("Nhật ký 2026-11-03") && B.dailyTitle(OLD) === "Nhật ký 2026-11-03",
  "vẫn ở nhật ký cũ của nó", dailies());

console.log("5. Nạp đoạn chat cũ từ trình duyệt, tải bộ não về");
const old = { id: "imp", title: "Chat nạp", msgs: [{ role: "user", text: "Một câu đủ dài để học" }] };
at(NOW, () => B.importChats(U, [old], "Asia/Ho_Chi_Minh"));
distilled("imp");
ok(B.getNote(U.id, "Nhật ký 2026-12-17").body.includes("tóm tắt imp"), "theo múi giờ trình duyệt gửi kèm");
const { default: JSZip } = await import("jszip");
const zip = await JSZip.loadAsync(await B.exportBrain(U));
const md = await Promise.all(Object.keys(zip.files).filter((f) => f.includes("Đoạn chat/"))
  .map((f) => zip.file(f)?.async("string")));
ok(md.filter((x) => x?.includes("date: 2026-12-17")).length === 3, "tệp tải về ghi cùng ngày với nhật ký",
  md.map((x) => /date: .*/.exec(x ?? "")?.[0]));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
