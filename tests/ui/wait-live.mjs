// Những gì người dùng thấy từ lúc bấm Gửi, trên trang chat THẬT (tests/lib/homepage.mjs): tin nhắn và vòng chờ hiện
// trước khi máy chủ kịp nhận, từng giai đoạn đổi ngay khi tới, chữ hiện ngay khi có, xong là gửi tiếp được, và số đo
// của trình duyệt được gửi sau đó. Chạy tay: node tests/ui/wait-live.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (JSON.stringify(x) ?? "").slice(0, 700));
};
const H = await openHome({ name: "waitlive" });
const { S } = H;
const seen = [];
let got = 0;
S.extra = async (q, w, u, raw) => {
  if (u.pathname === "/api/llm") { await sleep(900); got ||= Date.now(); }
  if (q.method !== "POST" || !/^\/api\/runs\//.test(u.pathname)) return false;
  const b = JSON.parse(raw.toString("utf8"));
  if (!b.seen) return false;
  seen.push({ url: u.pathname, seen: b.seen, at: Date.now() });
  w.writeHead(204);
  w.end();
  return true;
};
const poll = async (f, ms = 10_000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(20)) if (await f()) return true;
  return false;
};
try {
  const d = await H.device(), t = await d.tab();
  await t.load();
  // Ghi mọi lần dòng trạng thái và câu trả lời đổi, theo giờ của trang, để so thứ tự với giờ máy chủ gửi.
  await t.ev(`window.log = []; new MutationObserver(() => {
    const e = document.querySelector(".wl-status"), m = document.querySelector("main")?.innerText ?? "";
    const k = [e?.querySelector(".wl-st-t")?.textContent ?? "", /token/.test(e?.innerText ?? "")
      ? e.querySelector(".wl-st-m").textContent.split("· ").pop() : "", m.includes("Câu hỏi của tôi"),
      m.includes("Xin chào bạn")].join("|");
    if (log.at(-1)?.k !== k) log.push({ k, at: Date.now() });
  }).observe(document.body, { subtree: true, childList: true, characterData: true }); 1`);
  const when = async (x) => (await t.ev("log")).find((l) => l.k.includes(x))?.at;
  await t.send("Câu hỏi của tôi");
  await poll(() => S.runs.length === 1);
  const r = S.runs[0];
  const first = await when("Đang suy nghĩ…||true");
  ok(first && first < got - 300, "tin nhắn và vòng chờ hiện trước khi máy chủ nhận lượt", { first, got });
  await poll(() => r.subs.size > 0);
  const at = {};
  const tell = async (k, f) => { at[k] = Date.now(); f(); await sleep(500); };
  await tell("start", () => r.stage({ p: "start", who: "Claude" }));
  await tell("sent", () => r.stage({ p: "sent", who: "Claude" }));
  await tell("think", () => r.stage({ p: "think", who: "Claude" }));
  await tell("n", () => r.stage({ p: "think", who: "Claude", n: 1234 }));
  await t.shot("dang-nghi");
  await tell("text", () => r.write("Xin chào bạn"));
  const saw = { start: await when("Đang khởi động Claude"), sent: await when("Claude đã nhận yêu cầu"),
    think: await when("Claude đang suy nghĩ, chưa viết chữ nào"), n: await when("đã nghĩ ≈ 1.234 token"),
    text: (await t.ev("log")).find((l) => l.k.endsWith("|true|true"))?.at };
  for (const k of Object.keys(at)) {
    ok(saw[k] && saw[k] - at[k] < 450, `${k}: lên màn hình trước khung kế tiếp`, { ms: saw[k] - at[k], saw, at });
  }
  ok(!(await t.text()).includes("chưa viết chữ nào"), "có chữ thì thôi nói đang nghĩ", await t.text());
  r.done();
  ok(await t.busy(false, 3000), "xong là ô soạn gửi tiếp được");
  ok(await poll(() => seen.length === 1), "số đo tới máy chủ sau khi câu trả lời đã hiện", seen);
  const m = seen[0]?.seen ?? {}, k = Object.keys(m);
  ok(seen[0]?.url === `/api/runs/${r.id}` && k.join() === "files,desk,post,run,open,stage,text,paint,done,shown",
    "đủ mốc, đúng lượt", seen);
  ok(k.every((x, i) => Number.isInteger(m[x]) && (!i || m[x] >= m[k[i - 1]])) && m.run - m.post >= 900,
    "số nguyên tăng dần, thấy được phần chờ máy chủ nhận", m);
  await t.send("Câu thứ hai");
  ok(await poll(() => S.runs.length === 2), "câu thứ hai gửi được ngay");
  S.runs[1]?.done();
  console.log("  số đo:", JSON.stringify(m), "trễ hiện:", JSON.stringify(Object.fromEntries(Object.keys(at)
    .map((x) => [x, saw[x] - at[x]]))), "vòng chờ trước khi máy chủ nhận:", got - first);
  ok(!H.errors.length, "không lỗi JavaScript", H.errors);
} catch (e) {
  fail++;
  console.log("  ✗", e.stack);
} finally {
  await H.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
