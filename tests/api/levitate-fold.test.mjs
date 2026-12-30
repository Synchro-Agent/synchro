// Dòng gọn của một lượt đã xong trong Levitate (ui/codespace/frame/fold.ts): đúng một dòng, phần thiếu thì bỏ, phần hỏng
// hay dở dang đứng đầu và ở lại; danh sách việc lúc đang làm chỉ còn việc hiện tại và hai việc kế tiếp.
// Chạy tay: node tests/api/levitate-fold.test.mjs
import { loadTs } from "../lib/ts.mjs";

const { "ui/codespace/frame/fold": F } = await loadTs(["ui/codespace/frame/fold"]);
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)); };
const tf = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
let id = 0;
const tool = (name, input, o = {}) => ({ k: "tool", id: `t${++id}`, name, input, done: true, ok: true, ...o });
const edit = (path, add, del, o = {}) => tool("edit_file", { path }, { diff: { path, add, del }, ...o });
const sh = (command, good) => tool("bash", { command }, { ok: good });
const plan = (...st) => st.map((status, i) => ({ content: `việc ${i + 1}`, status }));
const line = (p) => F.foldText(F.foldOf(p), p.team ?? null, tf).join(" · ");
const D = "completed", N = "in_progress", P = "pending";

// Đủ và xong
const many = Array.from({ length: 17 }, (_, i) => edit(`src/${i}.ts`, i, 1));
ok(line({ steps: many, plan: plan(...Array(10).fill(D)) }) === "17 tệp đã đổi · 10 việc đã xong", "tệp rồi tới việc");
ok(line({ steps: many, plan: plan(D), team: { text: "nhóm 5/5 phần", bad: false } })
  === "17 tệp đã đổi · 1 việc đã xong · nhóm 5/5 phần", "nhóm đứng cuối khi mọi thứ đã xong");
ok(line({ steps: many }) === "17 tệp đã đổi" && line({ steps: [], plan: plan(D, D) }) === "2 việc đã xong",
  "thiếu phần nào thì bỏ phần đó");
ok(line({ steps: [{ k: "text", text: "chào" }, tool("read_file", { path: "a" })] }) === "",
  "không đổi gì, không có việc: không có dòng nào");
ok(line({ steps: [tool("ask_user", {}, { ok: false })] }) === "", "câu hỏi có thẻ riêng, không tính là một bước hỏng");

// Cùng một tệp gộp lại, lần sửa hỏng không tính
const twice = F.filesOf([edit("a.ts", 3, 1), edit("b.ts", 1, 0), edit("a.ts", 2, 2), edit("c.ts", 9, 9, { ok: false })]);
ok(JSON.stringify(twice) === JSON.stringify([{ path: "a.ts", add: 5, del: 3 }, { path: "b.ts", add: 1, del: 0 }]),
  "gộp theo tệp, giữ thứ tự, bỏ lần sửa không thành", twice);
ok(JSON.stringify(F.sumOf(twice)) === JSON.stringify({ add: 6, del: 3 }), "cộng số dòng");

// Hỏng và dở dang
const bad = { steps: [...many, sh("npm test", false), sh("npm run build", false)],
  plan: plan(D, D, D, D, D, D, D, N, P, P) };
const b = F.foldOf(bad);
ok(line(bad) === "2 bước lỗi · 7/10 việc · 17 tệp đã đổi", "phần hỏng nói trước, rồi việc dở, rồi tệp", line(bad));
ok(b.bad && b.failed.length === 2 && b.left.map((x) => x.content).join() === "việc 8,việc 9,việc 10",
  "các hàng chưa xong ở lại", b);
ok(line({ steps: many, plan: plan(D), team: { text: "nhóm 3/5 phần", bad: true } })
  === "nhóm 3/5 phần · 17 tệp đã đổi · 1 việc đã xong", "nhánh hỏng của nhóm đứng đầu");
ok(F.foldOf({ steps: [], team: { text: "x", bad: true } }).bad && !F.foldOf({ steps: many, plan: plan(D) }).bad,
  "nhóm hỏng tính là hỏng; xong hết thì không");

// Bước hỏng nào mới là việc hỏng
const names = (...s) => F.failedOf(s).map((t) => t.input.command ?? t.name).join("|");
ok(names(sh("npm test", false), edit("a", 1, 1), sh("cd app && CI=1 npm test -- --run", true)) === "",
  "chạy lại cùng lệnh thành công thì không còn là lỗi");
ok(names(sh("npm test", false), sh("npm run build", true)) === "npm test", "lệnh khác thành công không xóa được lỗi");
ok(names(sh("npm test", true), sh("npm test", false)) === "npm test", "lần cuối hỏng thì vẫn là lỗi");
ok(names(edit("a.ts", 0, 0, { ok: false }), edit("a.ts", 1, 1)) === ""
  && names(edit("a.ts", 0, 0, { ok: false }), edit("b.ts", 1, 1)) === "edit_file", "sửa lại đúng tệp đó mới tính");
ok(names(sh("grep -rn foo src", false), sh("ls nope", false), tool("read_file", { path: "x" }, { ok: false }),
  tool("browser_read", {}, { ok: false })) === "", "dò không thấy không phải việc hỏng");
ok(names(tool("bash", { command: "npm i" }, { ok: undefined, done: false })) === "", "bước chưa có kết quả không tính");

// Danh sách việc lúc đang làm
const w = F.planWindow(plan(D, D, D, D, N, P, P, P, P, P));
ok(w.done === 4 && w.from === 4 && w.items.map((x) => x.content).join() === "việc 5,việc 6,việc 7",
  "việc đang làm và hai việc kế tiếp", w);
ok(F.planWindow(plan(D, P, P, P)).from === 1, "chưa việc nào đang làm: bắt đầu ở việc chưa xong đầu tiên");
ok(F.planWindow(plan(D, N, P)).items.length === 3, "chỉ có ba việc thì hiện cả");
ok(F.planWindow(plan(D, D, D, D)).items.length === 1 && F.planWindow(plan(D, D, D, D)).from === 3,
  "xong hết mà lượt còn chạy: còn việc cuối");

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
