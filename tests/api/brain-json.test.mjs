// JSON model viết sai cú pháp trong việc nền của bộ não: đọc được thì dùng, không đọc được thì hỏi lại một lần rồi bỏ
// qua sạch sẽ (không mất dữ liệu đang có, không gọi lại mãi), và bộ não hỏng của một người không chặn người khác.
// Dùng CLI giả lập, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-brainjson-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "brain-json-key", SYNCHRO_MOCK_OFFLINE: "1",
  SYNCHRO_BRAIN_IDLE_MS: "1", SYNCHRO_BRAIN_WAIT_MS: "5000", SYNCHRO_HELPER_BASE: "200", SYNCHRO_HELPER_DAY_MAX: "200",
  SYNCHRO_HELPER_STOP_PCT: "1000",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9", startMs: 20 }));
const lines = [], log0 = console.log, err0 = console.error, warn0 = console.warn;
console.log = (...a) => {
  const s = a.join(" ");
  if (s.startsWith("[timing]")) lines.push(s); else if (!s.startsWith("[design]")) log0(...a);
};
console.error = console.warn = () => {};
const calls = () => lines.filter((l) => /^\[timing\] claude haiku .*job=brain/.test(l)).length;

const mods = await loadTs(["authstore", "brain", "loosejson", "automate", "ai/cli_auth", "skillstudio"]);
const { authstore: AU, brain: BR, loosejson: LJ, automate: AT, "ai/cli_auth": A, skillstudio: ST } = mods;
ST.getTag("x");
const d = AU.db();
let k = 0;
const mk = async () => {
  const u = AU.createUser({ email: `brjson${k++}@synchro.test`, name: "J", verified: true });
  await A.startLogin("claude", u.id, "oauth");
  await A.submitCode("claude", u.id, "MOCK-CLAUDE-OK");
  await A.status("claude", u.id, { fresh: true });
  return u;
};
const chat = (u, id, mark = "") => BR.importChats(u, [{ id, title: id, msgs: [
  { role: "user", text: `${mark} Mình đang học lập trình Python, đoạn chat ${id}` }, { role: "ai",
    text: "Đây là kế hoạch." }] }]);
const queued = (u) => d.prepare("SELECT conv, tries, updated_at AS at FROM brain_queue WHERE user_id = ?").all(u.id);
const note = (u, conv) => d.prepare("SELECT props FROM brain_notes WHERE user_id = ? AND conv = ?").get(u.id, conv);

try {
  console.log("1. Đọc JSON viết gần đúng");
  const L = (s, want = ["a"]) => JSON.stringify(LJ.looseObject(s, want));
  const same = (s, v, n, want) => ok(L(s, want) === JSON.stringify(v), n, L(s, want));
  same('{"a":1}', { a: 1 }, "JSON đúng chuẩn");
  same("{a: 1, 'b': 'x', c: True, d: None,}", { a: 1, b: "x", c: true, d: null },
    "khóa trần, ngoặc đơn, dư dấu phẩy, True / None");
  same('Kết quả {tóm tắt}:\n```json\n{\n  a: ["x", "y",],\n}\n```\nXong {nhé}', { a: ["x", "y"] },
    "lời dẫn có dấu { trước và sau");
  same('{"a":"dòng một\ndòng hai","b":[1,-2.5e1]}', { a: "dòng một\ndòng hai", b: [1, -25] }, "xuống dòng trong chuỗi");
  same('{"a":"anh ấy nói "được" rồi đi", "b":"C:\\\\x \\u00e1"}', { a: 'anh ấy nói "được" rồi đi', b: "C:\\x á" },
    "ngoặc kép quên thoát");
  same('{“a”: “x”, /* ghi chú */ "b": 2 // hết\n}', { a: "x", b: 2 }, "ngoặc cong và chú thích");
  same('{"a":"x"\n "b":"y"}', { a: "x", b: "y" }, "quên dấu phẩy cuối dòng");
  same('{"a":[{"n":1},{"n":2}', null, "bị cắt giữa chừng: không nhận nửa danh sách");
  same('{"title":"x","a":[{"n":1,"m":"y"},{"n":', null, "bị cắt: không nhận nhầm đối tượng con", ["title"]);
  same("không có gì", null, "không có JSON");
  same("{a: __proto__}", null, "giá trị lạ thì thôi, không đoán");
  ok(LJ.looseObject('{__proto__: {x: 1}, a: 1}', ["a"])?.x === undefined, "khóa __proto__ không đổi được đối tượng");

  console.log("2. Chưng cất đoạn chat");
  const u = await mk();
  chat(u, "bad", "[mock:badjson]");
  await BR.distillPending({ uid: u.id, now: true });
  ok(queued(u).length === 0 && JSON.parse(note(u, "bad").props).distilledAt > 0, "JSON sai cú pháp: học được ngay",
    queued(u));
  lines.length = 0;
  chat(u, "cut", "[mock:cutjson]");
  await BR.distillPending({ uid: u.id, now: true });
  ok(queued(u).length === 0 && JSON.parse(note(u, "cut").props).gist,
    "câu trả lời bị cắt: hỏi lại một lần thì học được",
    queued(u));
  const v = await mk();
  chat(v, "no", "[mock:nojson]");
  lines.length = 0;
  const t0 = Date.now();
  await BR.distillPending();
  const q1 = queued(v)[0];
  ok(calls() === 2 && q1?.tries === 1, "vẫn hỏng: đúng hai lời gọi, tính một lần lỗi", [calls(), q1]);
  ok(q1?.at >= t0 + 4 * 60_000, "lần thử sau cách vài phút, không phải ở nhịp 30 giây kế tiếp", q1);
  lines.length = 0;
  for (let i = 0; i < 5; i++) await BR.distillPending();
  ok(calls() === 0 && queued(v)[0].tries === 1, "các nhịp sau không gọi lại ngay", [calls(), queued(v)]);

  // Đoạn chat luôn làm model trả sai: hết lượt thì thôi, không được thử lại mỗi khi đoạn khác học xong.
  d.prepare("UPDATE brain_queue SET tries = 3 WHERE user_id = ?").run(v.id);
  for (const id of ["ok1", "ok2"]) { chat(v, id); await BR.distillPending({ uid: v.id, now: true }); }
  lines.length = 0;
  await BR.distillPending({ uid: v.id, now: true });
  ok(queued(v).length === 1 && queued(v)[0].tries === 3, "hết lượt thử thì nằm chờ người dùng bấm Học lại", queued(v));

  console.log("3. Vòng chăm sóc lỗi: giữ dữ liệu, giãn dần, không chặn người khác");
  const w = await mk();
  chat(w, "g1");
  await BR.distillPending({ uid: w.id, now: true });
  const p = d.prepare("SELECT id, props FROM brain_notes WHERE user_id = ? AND kind = 'topic' LIMIT 1").get(w.id);
  const props = { ...JSON.parse(p.props), stale: true };
  props.facts = [...(props.facts ?? []), { t: "Điều mới [mock:nojson]", at: Date.now() }];
  d.prepare("UPDATE brain_notes SET props = ? WHERE id = ?").run(JSON.stringify(props), p.id);
  const age = () => d.prepare("UPDATE brain_state SET garden_at = 0, dirty = 3 WHERE user_id = ?").run(w.id);
  lines.length = 0;
  age();
  await BR.distillPending();
  const first = calls();
  const kept = JSON.parse(d.prepare("SELECT props FROM brain_notes WHERE id = ?").get(p.id).props);
  ok(first >= 2 && kept.stale && kept.facts.length === props.facts.length,
    "trang biên soạn lỗi: điều đã biết còn nguyên",
    [first, kept]);
  lines.length = 0;
  for (let i = 0; i < 4; i++) { age(); await BR.distillPending(); }
  ok(calls() === 0, "nhịp 30 phút kế tiếp không làm lại ngay: giãn dần", calls());
  // Ghi chú hỏng của một người: vòng chăm sóc của họ ném lỗi ở mọi nhịp, người xếp sau vẫn phải được chăm sóc.
  const x = await mk(), y = await mk();
  for (const z of [x, y]) { chat(z, "z1"); await BR.distillPending({ uid: z.id, now: true }); }
  d.prepare("UPDATE brain_notes SET props = 'null' WHERE user_id = ? AND kind = 'topic'").run(x.id);
  d.prepare("UPDATE brain_state SET garden_at = 0, dirty = 3 WHERE user_id IN (?, ?)").run(x.id, y.id);
  await BR.distillPending().catch(() => {});
  const g = (z) => d.prepare("SELECT garden_at, dirty FROM brain_state WHERE user_id = ?").get(z.id);
  ok(g(y).dirty === 0, "người xếp sau vẫn được tổng hợp", g(y));
  ok(g(x).garden_at > 0, "người bị hỏng không chiếm nhịp nào nữa trong 30 phút", g(x));

  console.log("4. Hồ sơ viết xong mà hướng dẫn chưa kịp: lần sau làm tiếp");
  const h = await mk();
  chat(h, "i1");
  await BR.distillPending({ uid: h.id, now: true });
  const about = d.prepare("SELECT id, props FROM brain_notes WHERE user_id = ? AND kind = 'about'").get(h.id);
  const ap = { ...JSON.parse(about.props), stale: false, profile: [{ cat: "who", t: "Người dùng là kỹ sư.", at: 1 }] };
  d.prepare("UPDATE brain_notes SET props = ? WHERE id = ?").run(JSON.stringify(ap), about.id);
  d.prepare("DELETE FROM instructions_history WHERE user_id = ?").run(h.id);
  d.prepare("UPDATE brain_state SET garden_at = 0, ins_at = 0, dirty = 0, profile_dirty = 1 WHERE user_id = ?")
    .run(h.id);
  await BR.distillPending();
  const s4 = d.prepare("SELECT profile_dirty, ins_at FROM brain_state WHERE user_id = ?").get(h.id);
  ok(s4.profile_dirty === 0 && s4.ins_at > 0, "hướng dẫn được viết và cờ chờ được gỡ, không lặp lại mỗi 30 phút", s4);

  console.log("5. Kế hoạch Autopilot viết sai cú pháp");
  const r = await AT.planAutomation(u, "[mock:badplan] Mỗi thứ Hai 07:30 tóm tắt tin công nghệ", "Asia/Ho_Chi_Minh");
  ok(r.plan.schedule.kind === "weekly" && r.plan.schedule.time === "07:30", "giữ đúng lịch người dùng dặn", r.plan);
} finally {
  console.log = log0; console.error = err0; console.warn = warn0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
