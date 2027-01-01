// Autopilot: câu đầu của kết quả, lúc xong, việc đã làm ra ngoài, và số việc cần người dùng (cùng con số ở thanh bên và
// ở nhóm "Cần bạn"). Lượt chạy thật, bộ chạy chat là hàm của bài thử.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-apneeds-"));
Object.assign(process.env, { DATA_DIR: tmp, SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "ap-key",
  SYNCHRO_TASK_RETRY_MS: "1" });
const { authstore: A, tasks: T, runs: R, "shared/apline": L } =
  await loadTs(["authstore", "tasks", "runs", "shared/apline"]);
const warn0 = console.warn, err0 = console.error;
// Bài thử không nạp bộ chạy chat thật; bộ chạy lượt ghi lại điều đó mỗi lần.
console.warn = console.error = () => {};

try {
  console.log("1. Câu đầu của kết quả");
  for (const [text, want] of [
    ["# Báo cáo\n\nFPT tăng 2,1%, VNM đi ngang.\n\nChi tiết", "FPT tăng 2,1%, VNM đi ngang."],
    ["Chào bạn!\n\nDưới đây là bản tin hôm nay:\n\n- **Chip mới** giảm nửa điện năng", "Chip mới giảm nửa điện năng"],
    ["| Mã | Giá |\n|---|---|\n| FPT | 146 |\n\nKhông có đơn lệch.", "Không có đơn lệch."],
    ["**Tóm tắt:** giá vàng tăng, xem [nguồn](https://x.vn)", "Giá vàng tăng, xem nguồn"],
    ["```js\nconst a = 1;\n```\nĐã chạy xong 3 kiểm thử.", "Đã chạy xong 3 kiểm thử."],
    ["<artifact identifier=\"a\" type=\"text/html\" title=\"A\">\n<p>Không lấy chữ này</p>\n</artifact>\nĐã dựng trang.",
      "Đã dựng trang."],
    ["## Bảng giá\n\n| a | b |", "Bảng giá"], ["", ""], ["2 * 3 * 4 = 24", "2 * 3 * 4 = 24"],
  ]) ok(L.firstLine(text) === want, `“${want || "(trống)"}”`, L.firstLine(text));
  const long = `Giá iPhone 17 Pro thấp nhất hôm nay là 28,4 triệu ở cửa hàng A. ${"Còn lại là chi tiết dài ".repeat(20)}`;
  ok(L.firstLine(long) === "Giá iPhone 17 Pro thấp nhất hôm nay là 28,4 triệu ở cửa hàng A.", "đoạn dài: dừng ở câu đầu",
    L.firstLine(long));
  const cut = L.firstLine("từ ".repeat(100));
  ok(cut.length <= 161 && cut.endsWith("từ…"), "một câu quá dài: cắt ở ranh giới từ", cut);

  console.log("1b. Lời kể của model trước kết quả");
  const TOLD = ["Mình sẽ tìm trong kho skill xem có công cụ hỗ trợ học từ vựng nào phù hợp không, đồng thời đọc lại "
    + "ghi chú các đợt trước.",
    "Mình chưa thấy skill chuyên biệt nào cho bộ từ vựng này, nên mình sẽ kiểm tra thêm trang chủ đề "
    + "và nhật ký hai ngày gần đây.", "Mình sẽ đọc nhanh nhật ký ngày 29/12 và 30/12 để xem chi tiết các từ đã học."];
  const REAL = "Hôm nay (31/12/2026) là bộ **30 từ/cụm từ học thuật** theo chủ đề chính **Đô thị hóa**, nối tiếp mạch "
    + "chủ đề.";
  const WANT = REAL.replaceAll("**", "");
  for (const glue of ["\n", "\n\n", " "]) {
    const text = [...TOLD, REAL].join(glue);
    ok(L.firstLine(text) === WANT && text.slice(L.leadEnd(text)).trim() === REAL,
      `ba câu kể nối bằng ${JSON.stringify(glue)}: tiêu đề và bài bắt đầu từ kết quả`, L.firstLine(text));
  }
  const R1 = "FPT tăng 2,1%.";
  for (const say of ["Mình đang đọc trang cafef.vn.",
    "Để mình kiểm tra giá mới nhất.", "Trước hết, mình sẽ tra giá FPT.",
    "Tiếp theo, mình đọc báo cáo quý.", "Tôi cần xem lại bảng giá hôm qua.", "Em sẽ thử mở trang của sàn.",
    "Để có số mới nhất, mình sẽ tra trên web.", "Chúng ta sẽ bắt đầu với FPT.", "Chào bạn! Mình sẽ tìm tin về FPT.",
    "Được rồi, mình sẽ tra giá ở TP. HCM trước.", "**Mình sẽ chạy code để tính.**", "- Mình sẽ tìm trên web.",
    "1. Mình sẽ tìm trên web.", "Mình sẽ tra hai nguồn: cafef và vietstock.",
    "Kho skill không có gì hợp, nên mình sẽ tìm trên web.", "Đang tìm trên web…",
    "I'll search for the latest price.",
    "I will check two sources.", "Let me look at the log.", "I'm going to read the report.",
    "First, I need to open the page.",
    "First I check the notes.", "Now I’ll compare both days.",
    "I found no skill for this, so I'll search the web.",
  ]) ok(L.firstLine(`${say}\n${R1}`) === R1, `bỏ “${say}”`, L.firstLine(`${say}\n${R1}`));
  for (const keep of ["Giá xăng sẽ tăng từ 15 giờ chiều nay.", "Bạn sẽ nhận bản tin lúc 8 giờ sáng mai.",
    "Mình sẽ nhắc bạn uống nước lúc 15 giờ.", "Mình sẽ kiểm tra lại giá vào sáng mai.",
    "Mình cần bạn đăng nhập lại Shopee.",
    "Mình đang chờ bạn duyệt ba thư.", "Mình tìm thấy ba chuyến bay dưới 2 triệu.",
    "FPT sẽ họp cổ đông, mình đã ghi vào lịch.",
    "Let me know which one you prefer.", "I will remind you at 3 PM.",
    "I'm unable to open the page.", "I'm ready for the next list.", "Prices will rise.",
  ]) {
    const text = `${keep}\nChi tiết bên dưới.`;
    ok(L.firstLine(text) === keep && !L.leadEnd(text), `giữ “${keep}”`, L.firstLine(text));
  }
  for (const [text, want] of [
    [`${TOLD[2]}\n\n## Từ vựng hôm nay\n\n- **urban sprawl**: đô thị lan rộng`, "Urban sprawl: đô thị lan rộng"],
    [`${TOLD[2]}\n- **Chip mới** giảm nửa điện năng\n- Khác`, "Chip mới giảm nửa điện năng"],
    [`${TOLD[2]}\n\n## Bảng giá\n\n| a | b |\n|---|---|\n| 1 | 2 |`, "Bảng giá"],
    [`${R1}\nMình sẽ đọc thêm báo cáo quý.`, R1], [TOLD[2], TOLD[2]],
    [`${TOLD[2]}\n<artifact identifier="a" type="text/html" title="A">\n<p>x</p>\n</artifact>`, TOLD[2]],
  ]) ok(L.firstLine(text) === want, `“${want.slice(0, 60)}”`, L.firstLine(text));
  // Câu kể về việc của chính người đọc hay của nhóm trông giống lời kể của model: thà để nguyên còn hơn giấu kết quả.
  for (const keep of ["We will start the meeting at 9:00 on Monday.", "We need to start hiring two engineers.",
    "Chúng ta cần chuẩn bị tài liệu trước buổi họp.", "Tôi sẽ làm việc từ xa trong tuần này.",
    "Đang mở: 5 yêu cầu.", "Đang chạy 3 chiến dịch.", "Tôi cần xem giấy tờ gì khi mua nhà?",
    "Em sẽ làm bài kiểm tra vào thứ Hai.", "Tôi đang đọc sách thì trời đổ mưa.",
    "Mình xin tóm tắt: giá vàng tăng 2%.", "Let's look at the numbers: revenue rose 12%.",
  ]) ok(L.firstLine(`${keep}\nChi tiết.`) === keep && !L.leadEnd(`${keep} Chi tiết.`), `giữ “${keep}”`,
    L.firstLine(`${keep}\nChi tiết.`));
  for (const [text, want] of [
    ["Mình đã kiểm tra 12 trang, không có gì thay đổi.\n\nChi tiết bên dưới.",
      "Mình đã kiểm tra 12 trang, không có gì thay đổi."],
    ["- [x] Gửi thư cho khách\n- [ ] Gọi lại", "Gửi thư cho khách"],
    ["Mình đã tổng hợp tin hôm nay.\n\nGiá xăng giảm.", "Giá xăng giảm."],
    ["Chào bạn! Hôm nay có 5 thư cần trả lời.\n\n- Thư của An", "Hôm nay có 5 thư cần trả lời."],
    ["Chào cờ đầu tuần, học sinh xếp hàng lúc 7 giờ.\nHết.", "Chào cờ đầu tuần, học sinh xếp hàng lúc 7 giờ."],
  ]) ok(L.firstLine(text) === want, `“${want}”`, L.firstLine(text));
  ok(L.afterLine("Chào bạn! Hôm nay có 5 thư. Một thư gấp.", "Hôm nay có 5 thư.") === "Chào bạn! Một thư gấp.",
    "câu đầu sau lời chào: bài giữ lời chào, không lặp câu đầu");
  // Chỗ cắt không được làm hỏng định dạng của phần còn lại.
  for (const [text, main] of [
    ["Mình sẽ đọc `a.b. c` rồi báo. Kết quả là 5.", "Kết quả là 5."],
    ["🔍 Mình sẽ tìm trên web.\n\n---\n\nGiá tăng.", "Giá tăng."],
    ["Mình sẽ đọc [bài này](https://a.vn/x. y). Giá tăng.", "Giá tăng."],
    ["**Mình sẽ tìm tin. Giá vàng tăng** 2%.", "**Mình sẽ tìm tin. Giá vàng tăng** 2%."],
    [`${TOLD[2]} <artifact identifier="a" type="text/html" title="A">\n<p>x</p>\n</artifact>\n\n${R1}`,
      `<artifact identifier="a" type="text/html" title="A">\n<p>x</p>\n</artifact>\n\n${R1}`],
    [`Mình sẽ tìm ${"rất ".repeat(900)}lâu. ${R1}`, `Mình sẽ tìm ${"rất ".repeat(900)}lâu. ${R1}`],
  ]) ok(text.slice(L.leadEnd(text)).trim() === main, `cắt không hỏng “${main.slice(0, 50)}”`,
    text.slice(L.leadEnd(text)).slice(0, 80));
  ok(!L.leadEnd(`Mình đã gửi ba thư, mình sẽ tổng hợp phản hồi sau.\n${R1}`), "việc đã làm xong không phải lời kể");
  ok(!L.leadEnd(TOLD.join("\n")) && !L.leadEnd(""), "chỉ có lời kể thì không cắt gì");
  const t0 = Date.now();
  L.firstLine(`${"Mình chưa thấy gì, để rồi, nên ".repeat(1900)}\n${R1}`);
  L.firstLine(`Ảnh: ${"a".repeat(60_000)}`);
  ok(Date.now() - t0 < 200, "chữ dài nhất được giữ: vẫn nhanh", Date.now() - t0);

  console.log("2. Số việc cần người dùng");
  const u = A.createUser({ email: "n@synchro.test", name: "N", verified: true }), d = A.db();
  R.getRun("", u.id);
  const tz = "Asia/Ho_Chi_Minh", job = (title) => T.createTask(u.id, { title, prompt: "Làm",
    schedule: { kind: "daily", time: "08:00", tz } });
  const add = (id, task, ago, k, o = {}) => d.prepare(`INSERT INTO task_runs (run_id, task_id, owner, title, at, kind, read,
    retried, result) VALUES (?, ?, ?, 'x', ?, ?, ?, 2, ?)`).run(id, task, u.id, Date.now() - ago, o.kind ?? "run",
    o.read ?? 0, JSON.stringify(k));
  const needs = () => {
    const c = T.inboxCount(u.id), b = T.inbox(u.id);
    ok(c.needs === b.needs, "thanh bên và trang cùng một số", [c.needs, b.needs]);
    return b;
  };
  ok(needs().needs === 0, "chưa có gì: 0");
  const a = job("A"), b = job("B"), c = job("C");
  add("a1", a.id, 5000, { status: "error", error: "x" });
  add("b1", b.id, 5000, { status: "error", error: "x" });
  add("b2", b.id, 1000, { status: "done", text: "# T\n\nĐã xong." , end: Date.now() });
  add("c1", c.id, 5000, { status: "error", error: "x" }, { read: 1 });
  add("k1", a.id, 9000, { status: "error", error: "x" }, { kind: "action" });
  let p = needs();
  ok(p.needs === 1 && p.stuck.length === 1 && p.stuck[0].run === "a1",
    "chỉ lần lỗi mới nhất của việc, chưa đọc (lần còn tự thử lại đã ghi là đã đọc)", p.stuck);
  ok(p.items.find((x) => x.run === "b2").line === "Đã xong.", "kết quả có câu đầu", p.items);
  T.propose(u.id, { task: a.id, run: null, kind: "site", key: "x.vn", title: "x.vn", summary: "", payload: {} });
  const bad = T.propose(u.id, { task: a.id, run: null, kind: "tool", key: "t", title: "t", summary: "", payload: {} });
  T.claimProposal(u.id, bad.id, "running");
  ok(needs().needs === 2, "đang làm việc vừa duyệt: không tính", T.inboxCount(u.id));
  T.settleProposal(u.id, bad.id, "failed", "Lỗi");
  ok(needs().needs === 3, "đã cho phép mà công cụ lỗi: vẫn cần người dùng");
  d.prepare("UPDATE proposals SET decided_at = ? WHERE id = ?").run(Date.now() - 4 * 86_400_000, bad.id);
  ok(needs().needs === 2, "quá 3 ngày thì thôi");
  d.prepare("UPDATE tasks SET wait_since = ? WHERE id = ?").run(Date.now(), c.id);
  const hold = JSON.stringify({ cli: "agy", login: 1, n: 2, off: true });
  d.prepare("UPDATE tasks SET hold = ?, enabled = 0 WHERE id IN (?, ?)").run(hold, a.id, b.id);
  p = needs();
  ok(p.needs === 3 && p.stuck.length === 0,
    "chờ Chrome tính một; hai việc cùng gói phải đăng nhập lại tính một, lần lỗi của chúng không tính thêm", p.needs);
  T.markRead(u.id, "all");
  ok(T.inbox(u.id, { before: Date.now() }).stuck === undefined, "trang sau không gửi lại danh sách cần xem");

  console.log("3. Lúc xong và việc đã làm ra ngoài");
  R.registerExec("chat", async () => { R.markEffect("gửi thư qua Gmail"); return { http: 200, json: { text: "Đã gửi." } }; });
  const j = job("Gửi thư"), { run } = await T.runNow(u.id, j.id);
  for (let i = 0; i < 200 && R.liveRunCount(); i++) await new Promise((r) => setTimeout(r, 10));
  const it = T.inbox(u.id).items.find((x) => x.run === run);
  ok(it.status === "done" && it.end >= it.at && it.line === "Đã gửi.", "có lúc xong và câu đầu", it);
  ok(it.did?.length === 1 && /gửi thư/.test(it.did[0]), "lần xong cũng ghi việc đã làm ra ngoài", it.did);
} finally {
  console.warn = warn0; console.error = err0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
