// Chữ và icon của Levitate giữ nguyên khi giao diện chung của Synchro đổi phông, cỡ chữ, độ đậm hay bộ icon: đọc kiểu
// thật (getComputedStyle, hình vẽ) của mọi loại phần tử trên /code, các menu, hộp thoại, Cài đặt, khung bên phải và
// thanh thư mục của Synchro Desktop, sáng và tối, 1440px và 390px, rồi so với bản mẫu tests/ui/levitate-look.json.
// Mỗi loại chữ: họ phông, cỡ, độ đậm, giãn chữ, chiều cao dòng, trục phông, và bề ngang thật của một câu mẫu (bắt được
// cả khi tệp phông khác nằm dưới cùng một tên). Mỗi icon: khung, hình (mã băm của các nét), nét viền. Khác bất cứ chỗ
// nào là hỏng, kể cả loại phần tử mới hay loại không còn thấy.
// Phần tử do Prism tự dựng (shadow root của nó) không đo: mã đó giữ nguyên văn và đã có danh sách mã băm riêng.
// Chạy: SYNCHRO_URL=http://localhost:3400 node tests/ui/levitate-look.mjs   (dev:mock đang chạy)
//   UPDATE=1: ghi lại bản mẫu. Chỉ làm khi chủ ý đổi giao diện Levitate, và chạy thường một lần trước để xem chỗ khác.
//   UPDATE=add: thêm vào bản mẫu kiểu vừa gặp mà không bỏ kiểu cũ (khi thêm bước đo hay loại phần tử mới).
//   ONLY=1440-light: chỉ một cấu hình.   LEVITATE_SHOTS=<thư mục>: giữ ảnh từng trạng thái.
import { mkdirSync } from "node:fs";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { addState, CAPTURE, diffLook, saveLook } from "../lib/looksig.mjs";
import { tempUser } from "../lib/tempuser.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const BASE = new URL("levitate-look.json", import.meta.url);
const SHOTS = process.env.LEVITATE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const J = JSON.stringify;
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9782), name: "levitate-look",
  shots: SHOTS });
const { P, ev } = t;

// ---- phiên mẫu: đủ loại phần tử của một luồng hội thoại, ghi thẳng vào chỗ lưu của trình duyệt
const F = "```";
const MD = `# Tiêu đề một\n## Tiêu đề hai\n### Tiêu đề ba\n#### Tiêu đề bốn\n
Đoạn văn có **chữ đậm**, *chữ nghiêng*, ~~gạch bỏ~~, \`mã trong dòng\` và [liên kết](https://example.com).

- mục một\n- mục hai\n  - mục con\n\n1. bước một\n2. bước hai\n\n- [x] việc đã xong\n- [ ] việc chưa xong

> Câu trích dẫn.

> [!NOTE]\n> Ghi chú của bài.

> [!WARNING]\n> Cảnh báo của bài.

| Tên | Số |\n| --- | ---: |\n| Hàng | 12 |\n| Hàng hai | 34 |

---

${F}ts src/lib/cong.ts\n// filepath: src/lib/cong.ts\nexport const cong = (a: number, b: number) => a + b;\n${F}

${F}bash\nnpm test\n${F}

${F}html\n<button id="b">Bấm</button>\n${F}

Công thức $a^2 + b^2$ nằm trong dòng.`;
const T0 = 1_700_000_000_000;
const tool = (id, name, input, more = {}) => ({ k: "tool", id, name, input, done: true, ok: true, output: "xong",
  ...more });
const ask = (id, kind, state, more = {}) => ({ k: "ask", id, kind, title: "npm run build", detail: "npm run build",
  state, ...more });
const STEPS = [
  { k: "think", text: "Đọc yêu cầu rồi chọn thay đổi nhỏ nhất trước." },
  tool("t1", "bash", { command: "npm test", description: "Chạy bộ kiểm" }),
  tool("t2", "read_file", { path: "src/lib/cong.ts" }),
  tool("t3", "edit_file", { path: "src/lib/cong.ts" }, { diff: { path: "src/lib/cong.ts", add: 4, del: 1 } }),
  tool("t4", "bash", { command: "npm run lint" }, { ok: false, output: "lỗi" }),
  { k: "steer", text: "nhớ thêm bài kiểm" },
  ask("a1", "bash", "ok"), ask("a2", "edit", "no"),
  { k: "text", text: "Đã sửa xong phần tính tổng." },
];
const ORCH = { v: 1, phase: "done", tokens: 5200, usd: 0, started: T0, ended: T0 + 65_000, title: "Việc của nhóm",
  members: [{ role: "boss", model: "m1", name: "Model A", status: "done", tokens: 3000 },
    { role: "staff", model: "m2", name: "Model B", status: "failed", tokens: 2200 }],
  tasks: [{ id: "1", title: "Viết hàm", role: "staff", model: "m2", name: "Model B", status: "done", deps: [],
    tokens: 1200, ms: 8000 },
  { id: "2", title: "Viết bài kiểm", role: "staff", model: "m2", name: "Model B", status: "fail", deps: ["1"],
    tokens: 1000, ms: 9000, note: "hết giờ" }],
  log: [{ at: T0 + 1000, k: "assign", t: "1", m: "Model B" }, { at: T0 + 9000, k: "done", t: "1" }] };
const node = (id, parent, more) => ({ id, parent, user: "Sửa hàm cộng cho đúng", atts: [], ai: "", done: true,
  mode: "auto", time: T0, ...more });
const RICH = { ws: true, sel: {}, view: "verbose", ctx: [{ id: "c1", name: "cong.ts", text: "x".repeat(400) },
  { id: "c2", name: "tru.ts", text: "y".repeat(400), off: true }], nodes: [
  node(1, 0, { ai: "Bản cũ." }),
  node(2, 0, { ai: MD, atts: [{ k: "error", name: "Log lỗi", text: "Error: boom" },
    { k: "quote", name: "cong.ts:1-3", text: "a + b" }], files: [{ name: "ghi-chu.txt" }, { name: "anh", folder: true,
    count: 3 }], usage: { input: 1200, output: 300 } }),
  node(3, 2, { user: "Chạy bộ kiểm", steps: STEPS, took: 65_000, skills: ["viet-bai-kiem"], stopped: true,
    plan: [{ content: "Đọc mã", status: "completed" }, { content: "Sửa mã", status: "in_progress" },
      { content: "Chạy bài kiểm", status: "pending" }] }),
  node(4, 3, { user: "Giao cả nhóm", mode: "code", orch: ORCH, ai: "Cả nhóm đã làm xong.", noWs: true }),
  node(5, 4, { user: "Làm tiếp", mode: "plan", wsWait: "Workspace đang bật, thử lại sau ít phút." }),
] };
const SID = 1_700_000_001_000;
const LIST = [{ id: SID, title: "Sửa hàm cộng", upd: T0 },
  { id: SID + 1, title: "Phiên đã ghim", pinned: true, upd: T0 },
  { id: SID + 2, title: "Phiên cần bạn", state: "blocked", upd: T0 },
  { id: SID + 3, title: "Phiên đã cất", archived: true, upd: T0 }];
const seed = (uid) => `(() => { const p = "u:${uid}:"; localStorage.setItem(p + "codeS:${SID}", ${J(J(RICH))});
  localStorage.setItem(p + "p:codeList", ${J(J(LIST))}); return 1; })()`;

const q = (sel) => `document.querySelector(${J(sel)})`;
const tid = (id) => q(`[data-testid="${id}"]`);
const until = async (expr, ms = 30000, what = expr) => {
  if (!(await t.until(expr, ms))) throw new Error("quá giờ: " + what);
};
const click = async (expr, what = expr) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
  if (!r) throw new Error("không thấy để bấm: " + what);
  await t.click(r[0], r[1]);
  await sleep(350);
};
const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(250); };
const closePane = async () => {
  await ev(`${tid("cs-pane-close")}.click()`);
  await until(`!${tid("cs-pane")}`, 45000, "đóng khung");
  await sleep(300);
};
const MODEL_ROW = '[data-testid="model-selector-effort-group-row"]';
const POP = '.cs-pop, [role="menu"], [role="dialog"], .agy-fastpick, .cs-dialog';

/** Các trạng thái của một cấu hình; snap(tên) đo màn đang mở. */
async function states(snap, { narrow, desk }) {
  const go = async (hash = "") => {
    await P("Page.navigate", { url: "about:blank" });
    await sleep(200);
    await P("Page.navigate", { url: B + "/code" + hash });
    await until(`!!${tid("cs-editor")}`, 90000, "trang /code");
    await until(PRISM_READY, 120000, "Prism gắn vào /code");
    await sleep(2500);
  };
  const side = async (on) => { if (!narrow) return;
    if (on) await click(tid("cs-open-side"), "mở thanh bên");
    else await ev(`${q(".cs-scrim")}?.click()`);
    await sleep(500); };
  const menu = async (label, open, wait = `!!${q(POP)}`) => {
    // Máy bận: cú bấm có thể rơi trước lúc trang nhận sự kiện, chưa mở thì bấm lại một lần.
    await click(open, label);
    if (!(await t.until(wait, 15000))) await click(open, label);
    await until(wait, 45000, label); await sleep(400);
    await snap(label); };
  // Nút không hiện ở đầu khung thì nằm trong menu ⋮.
  const head = async (btn, item, label) => {
    if (await ev(`!!${tid(btn)}?.offsetWidth`)) return click(tid(btn), label);
    await click(tid("cs-head-more"), "menu ⋮");
    await until(`!!${tid(item)}`, 15000, "mục trong menu ⋮"); await snap("menu ⋮");
    await click(tid(item), label);
  };
  await go();
  await snap("phiên mới");
  if (desk) {
    // Thanh ngữ cảnh và các menu của nó: mở một thư mục có git, đủ các khung.
    await ev(`window.__deskPick = { id: "f1", name: "ung-dung", path: "/Users/demo/ung-dung", mode: "rw" }`);
    // Ô soạn hẹp: các chip gộp thành một, bấm vào thì mọi mục nằm trong một bảng.
    if (narrow) { await click(tid("cs-context-one"), "chip gộp"); await sleep(300);
      await click(q('[data-testid="cs-context-sheet"] .cs-mi'), "Mở thư mục");
      await until(`!!${q(".cs-cx-one")}?.innerText.includes("ung-dung")`, 45000, "thư mục đã mở");
    } else {
      await click(q(".cdk-main"), "Mở thư mục");
      await until(`!!${q(".cdk-main[aria-haspopup]")}`, 45000, "thư mục đã mở");
    }
    await ev(`(() => { const chat = "code-" + location.hash.replace("#s=", "");
      window.__deskCode[chat] = { git: true, branch: "main", files: 2, add: 12, del: 3 };
      window.__deskCodeEmit(chat); window.__deskSet({ pending: 2 }); })()`);
    await sleep(500);
    await snap("thanh ngữ cảnh");
    // Thông báo "đã mở thư mục" nằm đè lên thanh này ở khung hẹp và nhận mất cú bấm: chờ nó tắt.
    await until(`!${q(".cs-toast")}`, 15000, "thông báo tắt");
    if (narrow) { await click(tid("cs-context-one"), "chip gộp"); await sleep(400); await snap("bảng chip gộp"); await esc();
      return; }
    for (const [n, c] of [["menu thư mục", ".cdk-main"], ["menu nhánh", ".cdk-branch"], ["menu máy Mac", ".cdk-place"]]) {
      await click(q(c), n);
      // Menu chưa mở mà đã đo thì bản mẫu thiếu icon và không ai biết: chờ nó có mục.
      await until(`!!${q(".cdk-menu :is(.cs-mi svg, .cdk-info)")}`, 15000, `${n} hiện đủ`);
      await snap(n); await esc();
    }
    return;
  }
  await menu("menu +", tid("cs-plus-button")); await esc();
  await menu("menu + log lỗi", tid("cs-plus-button"));
  await click(tid("cs-paste-error"), "dán log lỗi"); await snap("dán log lỗi"); await esc();
  await click(tid("cs-plus-button"), "menu +"); await click(tid("cs-upload"), "tải tệp lên");
  await snap("hộp tải tệp"); await esc();
  await menu("menu chế độ", tid("cs-mode-trigger")); await esc();
  await menu("menu quyền", tid("permissions-selector-trigger")); await esc();
  await menu("bảng model", tid("model-selector-trigger"));
  for (const [n, s] of [["mức suy luận", '[data-testid="model-selector-effort-group-row"]'],
    ["xem mức dùng", '[data-testid="model-selector-view-usage"]'],
    ["trưởng nhóm", '[data-testid="model-selector-orchestrator"]']]) {
    const r = await ev(`(() => { const b = ${q(s)}?.getBoundingClientRect(); return b && [b.x + 40, b.y + 8]; })()`);
    if (!r) continue;
    await t.hover(r[0], r[1]); await sleep(700); await snap("bảng model: " + n);
  }
  await esc(); await esc();
  // Có cụm số đo của Prism hay thanh hẹp thì hai vòng nằm trong menu ⋮.
  const ring = async (label, id) => {
    if (await ev(`!!${tid(`cs-${id}-button`)}?.offsetWidth`)) return menu(label, tid(`cs-${id}-button`));
    await click(tid("cs-more-button"), "menu thêm");
    await until(`!!${tid(`cs-${id}-item`)}`, 15000, "mục trong menu ⋮");
    await menu(label, tid(`cs-${id}-item`), `!!${tid(id === "ctx" ? "agy-context-popup" : "agy-stats-popup")}`);
  };
  await ring("bảng ngữ cảnh", "ctx"); await esc();
  await ring("bảng mức dùng", "usage"); await sleep(600); await snap("bảng mức dùng"); await esc();
  await menu("menu thêm", tid("cs-more-button"));
  await click(tid("cs-rules-item"), "luật dự án"); await snap("luật dự án"); await esc();
  await click(tid("cs-editor"), "ô soạn"); await t.type("/"); await sleep(500); await snap("menu lệnh");
  await t.key("Backspace", "Backspace", 8); await t.type("@"); await sleep(700); await snap("menu @");
  await t.key("Backspace", "Backspace", 8); await sleep(200);
  await t.key("k", "KeyK", 75, 4); await until(`!!${q(".agy-fastpick")}`, 45000, "bảng lệnh"); await sleep(300);
  await snap("bảng lệnh"); await esc();
  if (narrow) { await click(tid("cs-context-one"), "chip gộp"); await sleep(300); await snap("bảng chip gộp"); }
  await click(tid("project-header"), "hộp repo"); await until(`!!${q(".gh-modal")}`, 45000, "hộp repo");
  await sleep(1200); await snap("hộp repo");
  await esc(); await ev(`${q(".gh-head .icon-btn")}?.click()`); await sleep(300);

  await side(true);
  await click(tid("sidebar-search-button"), "tìm phiên"); await snap("tìm phiên"); await esc();
  const row = `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
    .find((e) => e.textContent.includes("Sửa hàm cộng"))`;
  const at = await ev(`(() => { const b = ${row}.getBoundingClientRect(); return [b.x + 60, b.y + 12]; })()`);
  await t.hover(at[0], at[1]); await sleep(300); await snap("hàng phiên khi rê");
  const rowMenu = () => click(`${row}.querySelector('[data-testid="cs-row-menu-button"]')`, "menu của phiên");
  await rowMenu(); await snap("menu của phiên");
  await click(tid("cs-row-rename"), "đổi tên"); await snap("hộp đổi tên"); await esc();
  await t.hover(at[0], at[1]); await sleep(200);
  await rowMenu(); await click(tid("cs-row-delete"), "xóa"); await snap("hộp xóa phiên"); await esc();

  await go("#settings");
  await until(`!!${q("#ag-cs-settings-sec")}`, 60000, "thẻ cài đặt của Prism");
  await sleep(500); await snap("cài đặt: giao diện");
  for (const k of ["sessions", "perm", "browser", "ext", "github", "editor", "run"]) {
    await click(tid("cs-set-tab-" + k), "mục " + k); await sleep(500); await snap("cài đặt: " + k);
  }
  await go("#guide");
  const guide = `[...document.querySelectorAll('[data-testid^="cs-guide-"]')].map((e) => e.dataset.testid)`;
  for (const k of await ev(guide)) {
    await click(tid(k), k); await snap("hướng dẫn: " + k.replace("cs-guide-", ""));
  }

  await go("#s=" + SID);
  await until(`document.querySelectorAll(".cs-turn").length === 4`, 30000, "phiên mẫu");
  await sleep(1500);
  // Lượt đã xong gập tệp, việc và nhóm vào một dòng: mở hết thì thẻ bên trong mới được đo.
  await ev(`document.querySelectorAll('[data-testid="cs-fold-line"][aria-expanded="false"]').forEach((e) => e.click())`);
  await sleep(300);
  await ev(`document.querySelectorAll('[data-testid="coordinator-section-header"][aria-expanded="false"]')
    .forEach((e) => e.click())`);
  await sleep(300);
  await ev(`document.querySelectorAll('[data-testid="subagent-node"]')[1]?.click()`);
  await ev(`document.querySelectorAll('[data-testid="worked-for-collapsible"][aria-expanded="false"]')
    .forEach((e) => e.click())`);
  await sleep(600); await snap("luồng hội thoại");
  await click(`document.querySelector('[data-testid="cs-edit-button"]')`, "sửa tin"); await snap("sửa tin");
  await esc();
  await click(`document.querySelector('[data-testid="user-message-document-chip"][data-kind="error"]')`, "xem log");
  await snap("xem đính kèm"); await esc();
  const rail = (label) => head("toggle-overview-panel", "cs-head-overview", label);
  await rail("tổng quan"); await until(`!!${tid("overview-panel")}`, 45000, "tổng quan");
  await sleep(1500); await snap("tổng quan"); await rail("đóng tổng quan");
  // Linh vật của Prism đứng trên mép ô soạn và nhận bấm: đưa nút ra giữa màn trước khi bấm.
  const run = `document.querySelector('.cs-turn [data-cb] button[title="Chạy thử"]')`;
  await ev(`${run}.scrollIntoView({ block: "center" })`); await sleep(500);
  await click(run, "chạy thử");
  await until(`!!${tid("cs-art-code")}`, 45000, "khung chạy thử"); await sleep(800); await snap("khung chạy thử");
  await click(tid("cs-art-code"), "thẻ mã"); await sleep(2500); await snap("khung soạn mã");
  await closePane();
  for (const [n, k, item, ok] of [["khung Terminal", "cs-pane-terminal", "cs-head-terminal", "bottom-terminal-panel"],
    ["khung Tệp", "cs-pane-files", "cs-head-files", "cs-files"],
    ["khung Trình duyệt", "cs-pane-browser", "cs-head-browser", "sidecar-iframe-slot"]]) {
    await head(k, item, n);
    await until(`!!${tid(ok)}`, 45000, n);
    if (k === "cs-pane-browser") await until(`!!${q(".bp-nt-in")}`, 45000, "thẻ mới của trình duyệt");
    await sleep(3000); await snap(n);
    if (narrow) await closePane();
  }
  if (!narrow) await closePane();

  // Bôi chọn trong khối mã: nút nổi, rồi ô viết lại.
  const pick = `(() => { const pre = ${q(".cs-col [data-cb] .ag-code-body")}, r = document.createRange();
    r.selectNodeContents(pre); const g = getSelection(); g.removeAllRanges(); g.addRange(r);
    pre.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); })()`;
  await ev(`${q(".cs-col [data-cb] .ag-code-body")}.scrollIntoView({ block: "center" })`); await sleep(500);
  await ev(pick); await until(`!!${tid("cs-selection-pill")}`, 45000, "nút nổi khi bôi chọn"); await sleep(300);
  await snap("nút nổi khi bôi chọn");
  await click(`[...${tid("cs-selection-pill")}.querySelectorAll("button")]
    .find((b) => b.textContent.includes("Viết lại"))`,
    "viết lại đoạn chọn");
  await until(`!!${tid("cs-inline-edit")}`, 45000, "ô viết lại");
  await sleep(300); await snap("ô viết lại"); await esc();

  // Lượt đang chạy thật (máy giả lập): kế hoạch, công cụ đang chạy, thẻ hỏi duyệt lệnh.
  await go();
  await click(tid("permissions-selector-trigger"), "nút quyền");
  await click(q('[data-testid^="permissions-preset-option-ask"]'), "hỏi trước mỗi lần");
  // Kịch bản công cụ của máy giả lập chỉ chạy ở chế độ Code với model gọi thẳng API Anthropic giả lập.
  await click(tid("cs-mode-trigger"), "chế độ"); await click(tid("cs-mode-code"), "chế độ Code");
  await click(tid("model-selector-trigger"), "bộ chọn model");
  await until(`!!document.querySelector('${MODEL_ROW}[data-key^="anthropic/"]')`, 45000, "model Anthropic");
  const claude = await ev(`[...document.querySelectorAll('${MODEL_ROW}[data-key^="anthropic/"]')]
    .find((e) => e.getAttribute("aria-disabled") !== "true")?.dataset.key`);
  await click(q(`${MODEL_ROW}[data-key="${claude}"]`), "model chạy kịch bản công cụ");
  await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`); await sleep(300);
  await click(tid("cs-editor"), "ô soạn");
  await t.type("#think #seq=" + J([{ tool: "update_plan", args: { items: [{ content: "Đọc mã", status: "completed" },
    { content: "Dọn thư mục", status: "in_progress" }, { content: "Chạy bài kiểm", status: "pending" }] } },
  { tool: "bash", args: { command: "rm -rf build", description: "Xóa thư mục build" } }]));
  await t.key("Enter", "Enter", 13);
  const card = '[data-testid="interaction-takeover-card"][data-state="wait"]';
  await until(`!!${q(card)}`, 60000, "thẻ hỏi duyệt"); await sleep(800); await snap("lượt đang chạy, hỏi duyệt");
  await click(q(card + ' [data-ask="other"]'), "bảo làm khác"); await snap("bảo làm khác");
  await t.type("thôi"); await t.key("Enter", "Enter", 13);
  await until(`!${q('[data-testid="input-cancel-button"]')} && !${q(card)}`, 60000, "lượt xong"); await sleep(1500);
  await snap("lượt vừa xong");
}

// ---- chạy mọi cấu hình
const runs = [];
for (const w of [1440, 390]) for (const theme of ["light", "dark"]) {
  runs.push({ id: `${w}-${theme}`, w, theme }, { id: `${w}-${theme}-desk`, w, theme, desk: true });
}
const got = {}, users = [];
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : x); };
try {
  for (const r of runs.filter((x) => !process.env.ONLY || x.id === process.env.ONLY)) {
    // Mỗi cấu hình một tài khoản mới: model, quyền và phiên của cấu hình trước không lọt sang.
    const u = await tempUser(B, "levlook", { verified: true, name: "Lan" });
    users.push(u);
    await P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
    await t.size(r.w, 900, r.w < 700);
    const { identifier } = r.desk ? await P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true,
      shell: { panel: null, panels: ["terminal", "files", "diff", "preview", "simulator", "computer"],
        fullscreen: false } }) }) : {};
    await P("Page.navigate", { url: B + "/privacy" });
    await until(`document.readyState === "complete"`);
    // Máy trống: sáng tối đi theo tài khoản, màu của người trước trên cùng trình duyệt không thành màu của người này.
    await ev("localStorage.clear(); 1");
    await t.theme(r.theme);
    await ev(seed(u.uid));
    const kinds = {};
    await states(async (state) => {
      addState(kinds, await ev(CAPTURE), state);
      if (SHOTS) await t.shot(`${r.id}-${state.replace(/[^\p{L}\d]+/gu, "-")}`);
    }, { narrow: r.w < 860, desk: r.desk });
    got[r.id] = kinds;
    console.log(`— ${r.id}: ${Object.keys(kinds).length} loại phần tử`);
    if (identifier) await P("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
} catch (e) {
  fail++;
  console.log("  ✗ dừng giữa chừng:", e.stack);
  if (SHOTS) await t.shot("dừng");
} finally {
  await t.close();
  for (const u of users) await u.remove();
}

const update = process.env.UPDATE;
for (const [run, bad] of Object.entries(update === "1" ? {} : diffLook(BASE, got))) {
  const n = `${run}: ${Object.keys(got[run] ?? {}).length} loại phần tử giữ nguyên chữ và icon`;
  const list = `${bad.length} chỗ khác\n      ${bad.slice(0, Number(process.env.MAX ?? 40)).join("\n      ")}`;
  if (update) { if (bad.length) console.log(`  ~ ${run}: ${list}`); } else ok(!bad.length, n, list);
}
if (update && !fail) console.log(saveLook(BASE, got, update === "add"));
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
