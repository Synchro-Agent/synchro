// Nhóm Orchestra trong một lượt của Levitate, bằng thành phần thật (AgentTurn) trên trang trắng có đúng CSS:
// - Đang làm: một dòng (tên việc, giai đoạn, số phần, thời gian) và dải dấu, mỗi phần một dấu, mỗi tình trạng một hình.
// - Mở ra: bốn giai đoạn theo thứ tự, phần nào dưới giai đoạn của nó, phần chờ nói chờ ai; bấm phần thì thấy kết quả và
//   bản vá, "Xem" mở khung Thay đổi đúng tệp; máy chủ không còn giữ thì nói rõ.
// - Có phần hỏng: lý do và "Thử lại phần này" gửi đúng lời nhờ. Dừng, xong, chờ người dùng, nhóm chất liệu, tải lại.
// Chạy tay: node tests/ui/levitate-workflow.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openLev, sleep } from "../lib/levbundle.mjs";

const DIFF = ["--- a/src/lich.ts", "+++ b/src/lich.ts", "@@ -1,3 +1,4 @@", " export const ngay = [", "-  \"hai\",",
  "+  \"hai\",", "+  \"ba\",", " ];", "--- /dev/null", "+++ b/src/moi.ts", "@@ -0,0 +1 @@", "+export const moi = 1;"].join("\n");
const L = await openLev(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AgentTurn } from "./ui/codespace/turn";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
Object.assign(window, { reviewed: [], asked: [] });
function App() {
  const [o, set] = useState({ n: null, live: false, key: 0 });
  [, window.setLang] = usePref("uilang", "vi");
  window.put = (p) => set((x) => ({ ...x, ...p }));
  return <div className="cs-root"><I18n />
    <div data-testid="autoscroll-viewport" className="cs-scroll" style={{ height: "100vh", overflow: "auto" }}>
      <div className="cs-col" style={{ maxWidth: 740, margin: "0 auto", padding: "24px 20px" }}>
        {o.n && <div className="cs-turn" key={o.key}><AgentTurn n={o.n} live={o.live} onAnswer={async () => ""}
          say={() => {}} view="normal" sid={5} onReview={(p, n) => window.reviewed.push([p, n])}
          onAsk={o.live ? undefined : (t) => window.asked.push(t)} /></div>}
      </div></div></div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`, { port: 9646, name: "levflow", api: (m, u) => {
  if (u.pathname !== "/api/orchestra") return undefined;
  const p = u.searchParams.get("part");
  return p === "doc" ? { text: "Đã sửa **lịch**.\n\n```diff\n" + DIFF + "\n```", diff: DIFF }
    : [404, { error: "Synchro không còn giữ kết quả của phần này." }];
} });
const { t, ev, until, ok, got, click } = L;
const J = JSON.stringify, now = Date.now(), at = (s) => now - 90000 + s * 1000;
const members = [["boss", "anthropic/claude-opus-5-5", "Claude Opus 5.5"], ["manager", "openai/gpt-6", "GPT-6"],
  ["staff", "google/gemini-3.5-pro", "Gemini 3.5 Pro"], ["intern", "deepseek/deepseek-v4", "DeepSeek V4"]]
  .map(([role, model, name]) => ({ role, model, name, status: "idle", tokens: 1200 }));
const task = (id, title, status, o = {}) => ({ id, title, role: "staff", model: "google/gemini-3.5-pro",
  name: "Gemini 3.5 Pro", status, deps: [], tokens: status === "done" ? 2400 : 0, ...o });
const state = (o) => ({ v: 1, id: "nhom-1", surface: "code", phase: "work", title: "Đổi trang đặt bàn", members, tokens: 9000,
  usd: 0, started: at(0), tasks: [
    task("doc", "Sửa lịch đặt bàn", "done", { ms: 21000 }),
    task("gia", "Tính lại giá theo ngày", "run", { role: "intern", model: "deepseek/deepseek-v4", name: "DeepSeek V4" }),
    task("ve", "Vẽ lại phần chọn giờ cho vừa màn điện thoại nhỏ", "wait", { deps: ["doc", "gia"] })],
  log: [{ at: at(1), k: "assign", t: "doc", m: "Gemini 3.5 Pro" }, { at: at(22), k: "done", t: "doc", m: "Gemini 3.5 Pro" }],
  ...o });
const node = (orch, o = {}) => ({ id: 7, parent: 0, user: "x", atts: [], ai: "", mode: "code", done: true, time: now - 1e5,
  took: 90000, orch, steps: [{ k: "text", text: "Tôi chia việc cho cả nhóm." }], ...o });
const put = async (n, live, o = {}) => { await ev(`window.put(${J({ n, live, ...o })})`); await sleep(150); };
const tid = (x, r = "document") => `${r}.querySelector('[data-testid="${x}"]')`;
const strip = () => ev(`[...document.querySelectorAll('[data-testid="cs-team-strip"] i')].map((e) => ({ c: e.dataset.cell,
  w: e.offsetWidth, d: e.querySelector("path")?.getAttribute("d")?.slice(0, 40) ?? e.innerHTML.slice(0, 40) }))`);
const phases = () => ev(`[...document.querySelectorAll('[data-testid="cs-phase"]')]
  .map((e) => e.dataset.k + ":" + e.dataset.cell).join(" ")`);
const text = (js) => ev(`${js}?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
const wide = () => ev(`(() => { const c = document.querySelector(".cs-col"), t = ${tid("cs-team")};
  return c.scrollWidth <= c.clientWidth && t.scrollWidth <= t.clientWidth + 1; })()`);
const shots = async (name) => {
  for (const th of ["light", "dark"]) {
    await L.theme(th);
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
      await t.size(w, h, w < 500); await sleep(120);
      ok(await wide(), `${name}: không tràn ngang ở ${w}`);
      await t.shot(`flow-${name}-${th}-${w}`);
    }
  }
  await L.theme("light"); await t.size(1440, 900); await sleep(80);
};

try {
  await t.size(1440, 900);
  await put(node(state(), { done: false }), true);
  const head = await text(tid("coordinator-section-header"));
  ok(/Đổi trang đặt bàn/.test(head) && /Cả nhóm đang làm/.test(head) && /1\/3 phần/.test(head) && /1m 3\ds/.test(head),
    "đang làm: tên việc, giai đoạn, số phần, thời gian trên một dòng", head);
  let s = await strip();
  ok(s.map((x) => x.c).join() === "done,run,wait,wait", "dải dấu: ba phần và bước của trưởng nhóm", s);
  ok(new Set(s.slice(0, 3).map((x) => x.d)).size === 3, "ba tình trạng là ba hình khác nhau", s);
  ok(!await ev(`!!${tid("cs-team-body")}`), "đang gọn thì chưa vẽ phần trong");

  await click(tid("coordinator-section-header"));
  ok(await phases() === "plan:done work:run review:wait final:wait", "bốn giai đoạn đúng thứ tự, một giai đoạn đang chạy",
    await phases());
  ok(await ev(`document.querySelectorAll('[aria-current="step"]').length`) === 1, "chỉ giai đoạn đang chạy được đánh dấu");
  ok(/chờ: Sửa lịch đặt bàn|chờ: Tính lại giá theo ngày/.test(await text(`document.querySelectorAll('[data-testid="cs-part"]')[2]`)),
    "phần đang chờ nói chờ phần nào", await text(`document.querySelectorAll('[data-testid="cs-part"]')[2]`));
  ok(!/Sửa lịch đặt bàn/.test(await text(`document.querySelectorAll('[data-testid="cs-part"]')[2]`)), "phần đã xong thì thôi chờ");
  const row = await text(`document.querySelector('[data-testid="cs-part"] .cs-wf-row')`);
  ok(/Gemini 3.5 Pro/.test(row) && /21s/.test(row) && /2.4k/.test(row), "phần: ai làm, bao lâu, bao nhiêu token", row);
  ok(got.every((g) => !g.url.startsWith("/api/orchestra")), "chưa bấm thì chưa hỏi kết quả");
  await click(`document.querySelector('[data-testid="cs-part"] .cs-wf-row')`);
  ok(await until(`!!${tid("cs-part-result")}`), "bấm phần đã xong: hiện kết quả");
  ok(got.some((g) => g.url === "/api/orchestra?id=nhom-1&part=doc"), "hỏi đúng nhóm, đúng phần", got.map((g) => g.url));
  const files = await ev(`[...document.querySelectorAll(".cs-wf-file")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`);
  ok(files.length === 2 && /src\/lich\.ts \+2 −1/.test(files[0]) && /src\/moi\.ts \+1 −0/.test(files[1]),
    "bản vá theo từng tệp với số dòng", files);
  ok(!/@@|```/.test(await text(tid("cs-part-result"))), "chữ của phần không lặp lại bản vá");
  await click(`document.querySelector(".cs-wf-file-b")`);
  ok(await ev(`document.querySelectorAll('.cs-wf-diff [data-k="add"]').length`) === 2, "bấm tệp: xem dòng thêm và bớt");
  await click(tid("cs-part-review"));
  ok(J(await ev("window.reviewed")) === J([["src/lich.ts", 7]]), "Xem: mở khung Thay đổi ở đúng tệp của đúng lượt",
    await ev("window.reviewed"));
  await shots("working");

  // Thành viên: vai, số phần, mở ra các phần của người đó.
  const n4 = await ev(`[...document.querySelectorAll('[data-testid="subagent-node"]')].map((e) => e.innerText.replace(/\\s+/g, " "))`);
  ok(n4.length === 4 && /2 phần/.test(n4[2]) && /1 phần/.test(n4[3]), "thành viên: vai và số phần nhận", n4);
  await click(`document.querySelectorAll('[data-testid="subagent-node"]')[0]`);
  ok(/Chia việc và viết câu trả lời/.test(await text(tid("cs-sub-pop")) ?? ""), "trưởng nhóm: nói việc của mình");

  // Lượt chờ người dùng: bước của trưởng nhóm mang dấu chờ, không quay.
  const all = state().tasks.map((x) => ({ ...x, status: "done" }));
  await put(node(state({ phase: "final", tasks: all }), { done: false, steps: [{ k: "ask", id: "a1", name: "run_command",
    input: { command: "npm i" }, state: "wait" }] }), true);
  ok((await strip()).at(-1).c === "hold" && /Chờ bạn duyệt/.test(await text(tid("coordinator-section-header"))),
    "chờ duyệt: dấu cuối là chờ bạn", await strip());

  // Phần hỏng, bản vá chưa vào: lý do hiện sẵn, nhờ làm lại đúng phần.
  const failed = state({ phase: "done", ended: at(80), tasks: [state().tasks[0],
    { ...state().tasks[1], status: "fail", note: "Model không trả lời" },
    { ...state().tasks[2], status: "done", unapplied: true, note: "Bản vá không khớp tệp hiện tại" }] });
  await put(node(failed), false, { key: 1 });
  ok(await ev(`!!${tid("cs-team")} || !!${tid("cs-fold-line")}`), "xong: nhóm nằm trong dòng gọn của lượt");
  if (!await ev(`!!${tid("cs-team")}`)) await click(tid("cs-fold-line"));
  if (!await ev(`!!${tid("cs-team-body")}`)) await click(tid("coordinator-section-header"));
  ok(/1\/3 phần/.test(await text(tid("coordinator-section-header"))) && /work:fail/.test(await phases()),
    "phần hỏng và bản vá chưa vào không tính là xong, như dòng gọn", await phases());
  ok((await strip()).map((x) => x.c).join() === "done,fail,conflict,done", "dải dấu: hỏng và bản vá cần xem", await strip());
  ok(/Model không trả lời/.test(await text(`document.querySelectorAll('[data-testid="cs-part"]')[1]`)), "lý do hỏng hiện sẵn");
  if (!await ev(`!!${tid("cs-part-retry")}`)) await click(`document.querySelectorAll('[data-testid="cs-part"] .cs-wf-row')[1]`);
  const over = await ev(`[...document.querySelectorAll('[data-testid="subagent-node"]')].map((e) => e.innerText).join(" ")`);
  ok(over.includes("Claude Opus 5.5") && !over.includes("Đang chờ"), "nhóm đã xong: không còn nói thành viên đang chờ", over);
  await shots("failed");
  await click(tid("cs-part-retry"));
  const asked = await ev("window.asked");
  ok(asked.length === 1 && /Tính lại giá theo ngày/.test(asked[0]) && /Model không trả lời/.test(asked[0]),
    "Thử lại phần này: nhờ trưởng nhóm làm lại đúng phần, kèm lý do", asked);
  await click(`document.querySelectorAll('[data-testid="cs-part"] .cs-wf-row')[2]`);
  ok(await until(`/không còn giữ/.test(${tid("cs-part-gone")}?.innerText ?? "")`), "máy chủ không còn giữ kết quả: nói rõ");

  // Tải lại: cùng bản chụp, vẽ lại từ đầu thì cùng số phần và cùng dấu.
  const before = J((await strip()).map((x) => x.c));
  await L.open(); await t.size(1440, 900);
  await put(node(failed), false);
  if (!await ev(`!!${tid("cs-team")}`)) await click(tid("cs-fold-line"));
  ok(J((await strip()).map((x) => x.c)) === before, "tải lại: thẻ như cũ", await strip());

  // Người dùng bấm Dừng giữa chừng.
  await put(node(state({ phase: "stopped", ended: at(40), tasks: state().tasks
    .map((x) => (x.status === "done" ? x : { ...x, status: "skip", note: "Đã dừng" })) }), { stopped: true }), false, { key: 3 });
  if (!await ev(`!!${tid("cs-team")}`)) await click(tid("cs-fold-line"));
  if (!await ev(`!!${tid("cs-team-body")}`)) await click(tid("coordinator-section-header"));
  ok(/plan:done work:stop review:skip final:stop|plan:done work:stop review:skip final:skip/.test(await phases()),
    "dừng: giai đoạn đang dở mang dấu dừng, giai đoạn sau không chạy", await phases());
  ok(!await ev(`!!document.querySelector('[data-testid="cs-team"] .cs-spin')`), "đã dừng thì không còn gì quay");
  await shots("stopped");

  // Nhóm chuẩn bị chất liệu: trưởng nhóm làm từ đầu, không bao giờ "đang chờ".
  await put(node(state({ kind: "material" }), { done: false }), true, { key: 4 });
  if (!await ev(`!!${tid("cs-team-body")}`)) await click(tid("coordinator-section-header"));
  ok(await phases() === "work:run final:run" && (await strip()).at(-1).c === "run", "nhóm chất liệu: hai việc song song", await phases());

  await ev(`window.setLang("en")`); await sleep(150);
  const en = await text(tid("cs-team"));
  ok(!/[ăâđêôơưĂÂĐÊÔƠƯ]/.test(en.replace(/Đổi trang đặt bàn|Sửa lịch đặt bàn|Tính lại giá theo ngày|Vẽ lại phần chọn giờ cho vừa màn điện thoại nhỏ/g, "")),
    "tiếng Anh: không sót chữ Việt của giao diện", en);
  await t.shot("flow-material-en-1440");
  ok(!t.logs.length, "không có lỗi trong trang", t.logs);
} catch (e) { ok(false, "bài thử chạy trọn", String(e)); }
await L.end();
