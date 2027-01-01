// Phần máy chủ của trang Autopilot chỉ có việc: lịch sử chạy chỉ đường tới đoạn chat kết quả, đoạn chat mở đầu bằng điều
// tìm được và có tên tách được ngày, thông báo của Synchro đọc riêng cho nút chuông, mở đúng một kết quả cũ theo mã lượt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-apview-"));
Object.assign(process.env, { DATA_DIR: tmp, SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "ap-key" });
const { authstore: A, tasks: T, runs: R, apview: V, autopilot: P, "shared/autopilottag": TAG, "shared/i18n-dict": D } =
  await loadTs(["authstore", "tasks", "runs", "apview", "autopilot", "shared/autopilottag", "shared/i18n-dict"]);
const HOUR = 3_600_000, now = Date.now();
try {
  const u = A.createUser({ email: "v@synchro.test", name: "V", verified: true });
  const v = A.createUser({ email: "w@synchro.test", name: "W", verified: true });
  R.getRun("", u.id);
  const six = T.createTask(u.id, { title: "Mỗi sáu giờ", prompt: "Làm",
    schedule: { tz: "UTC", kind: "hourly", every: 6 } });
  const add = (id, at, result) => A.db().prepare(`INSERT INTO task_runs
    (run_id, task_id, owner, title, at, read, kind, result) VALUES (?, ?, ?, 'x', ?, 0, 'run', ?)`)
    .run(id, six.id, u.id, at, JSON.stringify({ end: at + 5000, ...result }));
  add("r-old", now - 40 * HOUR, { status: "done", text: "Cũ rồi." });
  add("r-bad", now - 10 * HOUR, { status: "error", error: "Lỗi" });
  add("r-new", now - 4 * HOUR, { status: "done", text: "Giá giảm 2%.\n\nChi tiết", chat: 77 });
  const runs = T.taskRuns(u.id, six.id);
  ok(runs.map((r) => r.chat ?? 0).join() === "77,0,0", "lịch sử chạy: lần nào có đoạn chat thì chỉ tới nó", runs);
  ok(!runs.some((r) => "text" in r), "lịch sử chạy không gửi cả chữ kết quả", runs);

  console.log("Đoạn chat kết quả");
  const chat = P.deliverResult({ uid: u.id, run: "r-chat", task: null, title: "Bản tin · sáng", kind: "action", at: now,
    status: "done", doneAt: now, result: { text: "Mình sẽ tìm trên web trước.\n\nFPT tăng 2,1%." } });
  const saved = JSON.parse(A.db().prepare("SELECT data FROM user_items WHERE user_id = ? AND id = ?")
    .get(u.id, String(chat)).data);
  ok(saved.msgs[1].text === "FPT tăng 2,1%.", "mở đầu bằng điều tìm được, không phải lời kể", saved.msgs[1]);
  ok(saved.tags.join() === TAG.AUTOPILOT_TAG, "đoạn chat mang thẻ để thanh bên xếp vào nhóm Autopilot", saved.tags);
  const cut = TAG.splitResult(saved.title);
  ok(cut?.name === "Bản tin · sáng" && /^\d\d\/\d\d$/.test(cut.at), "tên tách được thành tên việc và ngày", saved.title);
  ok(TAG.splitResult("Giá vàng · 08:30 01/01")?.at === "08:30 01/01" && !TAG.splitResult("Hỏi về 01/01"),
    "lần thứ hai trong ngày có giờ; tên thường không bị tách");

  console.log("Thông báo của Synchro");
  ok(T.inboxCount(u.id).notes === 0 && !T.notices(u.id).length, "chưa có thông báo nào");
  const note = (id, at, title) => A.db().prepare(`INSERT INTO notices (id, owner, title, text, link, at)
    VALUES (?, ?, ?, 'Chi tiết', 'settings:Providers', ?)`).run(id, u.id, title, at);
  note("n-1", now - HOUR, "Đã cập nhật Codex"); note("n-2", now, "ElevenLabs có thay đổi: 1 model mới");
  const before = T.inboxCount(u.id);
  ok(before.notes === 2, "chuông đếm riêng thông báo chưa đọc", before);
  ok(T.notices(u.id).map((n) => n.run).join() === "n-2,n-1" && T.notices(u.id)[0].link === "settings:Providers",
    "mới nhất trước, có nơi để tới", T.notices(u.id));
  T.markRead(u.id, ["n-2"]);
  ok(T.inboxCount(u.id).notes === 1, "đọc một thông báo: số giảm một");
  T.removeItems(u.id, ["n-1"]);
  ok(T.notices(u.id).map((n) => n.run).join() === "n-2" && T.taskRuns(u.id, six.id).length === 3,
    "gỡ thông báo không đụng lịch sử chạy");
  ok(!T.notices(v.id).length, "người khác không thấy thông báo nào");
  const en = (x) => D.VI2EN[x] ?? D.RULES_EN.map(([re, f]) => re.exec(x) && f(re.exec(x))).find(Boolean) ?? x;
  for (const [vi, want] of [
    ["ElevenLabs có thay đổi: 1 model mới, 2 giọng đã mất", "ElevenLabs changed: new models: 1, voices lost: 2"],
    ["Đã cập nhật Codex; Gemini chưa cập nhật được", "Updated Codex; Gemini not updated"],
    ["- **Codex**: đã là bản mới nhất (1.2.3).", "- **Codex**: up to date (1.2.3)."],
    ["Lan nhắc bạn trong Kế hoạch", "Lan mentioned you in Kế hoạch"],
  ]) ok(en(vi) === want, `tiếng Anh: ${want}`, en(vi));

  console.log("Một kết quả theo mã lượt");
  ok(V.oneItem(u.id, "r-old")?.line === "Cũ rồi.", "mở một kết quả cũ theo mã lượt", V.oneItem(u.id, "r-old"));
  ok(V.oneItem(v.id, "r-old") === null && V.oneItem(u.id, "khong-co") === null, "của người khác hay không còn: null");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
