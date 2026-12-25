// Dữ liệu và bước dựng chung cho diff trong lượt (Prism kênh 6) ở hai phía:
//   - /code của Levitate: một phiên thật với lượt của agent sửa ba tệp trong kho git của workspace phiên (máy giả lập
//     chạy workspace ngay trên máy này: data-mock/ws/<tài khoản>/s<phiên>);
//   - replica gốc: các dòng công cụ có sẵn của replica (style.css, host-workbench-enhancer.js) mang step-patch, nên
//     Prism không hỏi daemon; replica không có dòng nào trỏ tệp thật, nên trạng thái tệp nhạy cảm trỏ dòng thứ hai của
//     replica vào tệp .env của một kho git dựng ở thư mục của lần chạy, cho daemon upstream đọc.
// Nội dung sửa là đúng oldText → newText của hai dòng replica, ở đúng số dòng replica ghi (startLine 693 và 1290).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { sleep } from "../prism-ref/lib.mjs";
// Hàng model của bảng chọn model trong ô soạn Code (hàng nhóm mức suy luận, mang data-key của model).
const MODEL_ROW = '[data-testid="model-selector-effort-group-row"]';

const HERE = path.dirname(new URL(import.meta.url).pathname);
export const ROOT = path.resolve(HERE, "../..");

const STYLE_OLD = [
  '& [data-testid="title-menu-bar-item"]{border-radius:999px !important;}',
  '& button[data-diff-action="accept"]{border-radius:999px !important;padding:0 11px !important;}',
  '& [data-testid="revert-button"]{border-radius:999px !important;}',
].join("\n");
const STYLE_NEW = [
  '& [data-testid="title-menu-bar-item"]{border-radius:var(--ag-cs-r-sm) !important;}',
  '& button[data-diff-action="accept"]{border-radius:var(--ag-cs-r-sm) !important;padding:0 9px !important;}',
  '& [data-testid="revert-button"]{border-radius:var(--ag-cs-r-sm) !important;}',
  "& .ag-cs-inline-diff-box{margin:4px 0 8px 18px;border-radius:var(--ag-cs-r-md);}",
].join("\n");
const JS_OLD = ["function sync() {", "  syncCodeBlocks();", "  syncNavRails();", "}"].join("\n");
const JS_NEW = ["function sync() {", "  syncCodeBlocks();", "  syncNavRails();",
  "  syncSidebarOverflowTools(); // preserve top 3, fold extra tools into More", "}",
  "function runFastScrollToBottom(btnEl) { /* 350~540ms fast glide + wheel interrupt */ }"].join("\n");
const ENV_OLD = "API_KEY=dev-placeholder";
const ENV_NEW = "API_KEY=dev-placeholder-rotated";

const filler = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join("\n") + "\n";
/** Tệp của kho trước khi agent sửa (đã commit). */
export const BEFORE = {
  "style.css": filler(692, (i) => `/* ${i} */`) + STYLE_OLD + "\n",
  "host-workbench-enhancer.js": filler(1289, (i) => `// ${i}`) + JS_OLD + "\n",
  ".env": ENV_OLD + "\n",
};
/** Các bước của lượt agent trên /code: sửa đúng ba tệp, như hai dòng Edited của replica cộng một tệp nhạy cảm. */
export const EDITS = [
  { tool: "edit_file", args: { path: "style.css", old_str: STYLE_OLD, new_str: STYLE_NEW } },
  { tool: "edit_file", args: { path: "host-workbench-enhancer.js", old_str: JS_OLD, new_str: JS_NEW } },
  { tool: "edit_file", args: { path: ".env", old_str: ENV_OLD, new_str: ENV_NEW } },
];

const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "Prism Test",
  GIT_AUTHOR_EMAIL: "prism-test@example.invalid", GIT_COMMITTER_NAME: "Prism Test",
  GIT_COMMITTER_EMAIL: "prism-test@example.invalid" };
export const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: GIT_ENV });

/** Kho git với BEFORE đã commit (trong `dir`). edited: ghi luôn bản sau khi sửa (phía replica, không có agent). */
export function buildRepo(dir, { edited = false } = {}) {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");
  for (const [f, c] of Object.entries(BEFORE)) writeFileSync(path.join(dir, f), c);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "Bản đầu");
  if (edited) {
    for (const e of EDITS) {
      const f = path.join(dir, e.args.path);
      writeFileSync(f, BEFORE[e.args.path].replace(e.args.old_str, e.args.new_str));
    }
  }
  return dir;
}

/** Id tài khoản quản trị của máy giả lập (thư mục workspace của nó). */
export function adminId() {
  const R = createRequire(path.join(ROOT, "package.json"));
  const db = new (R("better-sqlite3"))(path.join(ROOT, "data-mock", "synchro.db"), { readonly: true });
  try { return db.prepare("SELECT id FROM users WHERE email = ?").get("admin@synchro.test")?.id; }
  finally { db.close(); }
}
/** Thư mục phiên trong workspace giả lập (cùng chỗ mock-workspace.mjs chạy lệnh của phiên). */
export const sessionDir = (uid, sid) => path.join(ROOT, "data-mock", "ws", uid, `s${sid}`);

const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const tid = (id) => q(`[data-testid="${id}"]`);
const at = (tab, expr) => tab.ev(`(() => { const e = ${expr}; if (!e) return null;
  e.scrollIntoView({ block: "nearest" }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
async function click(tab, expr, what) {
  const p = await at(tab, expr);
  if (!p) throw new Error("không thấy để bấm: " + what);
  await tab.click(p[0], p[1]);
  await sleep(250);
}
const idle = (tab) => tab.until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 180000);
async function sendTurn(tab, steps, lead) {
  await click(tab, tid("cs-editor"), "ô soạn");
  await tab.P("Input.insertText", { text: `${lead} #seq=${JSON.stringify(steps)}` });
  await sleep(250);
  await tab.key("Enter", "Enter", 13);
  if (!(await tab.until(`!!${tid("input-cancel-button")}`, 30000))) throw new Error("lượt không bắt đầu");
  if (!(await idle(tab))) throw new Error("lượt không xong");
}
export const LAST_TURN = `[...document.querySelectorAll(".cs-turn")].at(-1)`;
export const BADGES = `[...${LAST_TURN}.querySelectorAll('[data-testid="diff-line-count"]')]`;

/** Mở mọi dòng công cụ của lượt cuối (dòng "Đã làm trong …" rồi từng nhóm công cụ). */
export async function unfoldLastTurn(tab) {
  const wf = `${LAST_TURN}?.querySelector('[data-testid="worked-for-collapsible"]')`;
  if ((await tab.ev(`${wf}?.getAttribute("aria-expanded")`)) === "false") await click(tab, wf, "Đã làm trong …");
  for (let i = 0; i < 6; i++) {
    const closed = `[...${LAST_TURN}.querySelectorAll('[data-testid="tool-group-collapsible"]')]
      .find((g) => g.dataset.state !== "open")?.querySelector('button') `;
    if (!(await tab.ev(`!!${closed}`))) break;
    await click(tab, closed, "nhóm công cụ");
  }
  return tab.until(`${BADGES}.length >= ${EDITS.length}`, 10000);
}

/**
 * Trên tab /code đã mở: phiên mới, chế độ Code, model Claude (kịch bản công cụ #seq chỉ có ở API Anthropic giả lập),
 * lượt 1 tạo thư mục phiên (xem danh sách tệp), kho git dựng thẳng trong thư mục đó (máy của người dùng), lượt 2
 * agent sửa ba tệp.
 * Trả { sid, dir, url } của phiên.
 */
export async function levitateDiffSession(tab, uid) {
  await click(tab, tid("new-conversation-button"), "phiên mới");
  await tab.until(`!document.querySelector(".cs-turn")`, 10000);
  await click(tab, tid("cs-mode-trigger"), "chọn chế độ");
  await click(tab, tid("cs-mode-code"), "chế độ Code");
  await click(tab, tid("model-selector-trigger"), "bộ chọn model");
  await tab.until(`!!document.querySelector('${MODEL_ROW}[data-key^="anthropic/"]')`, 15000);
  const claude = await tab.ev(`[...document.querySelectorAll(
    '${MODEL_ROW}[data-key^="anthropic/"]')]
    .find((e) => e.getAttribute("aria-disabled") !== "true")?.dataset.key`);
  if (!claude) throw new Error("không có model Claude để chạy kịch bản công cụ");
  await click(tab, `document.querySelector('${MODEL_ROW}[data-key="${claude}"]')`, "Claude");
  // Chọn hàng chưa chọn thì Prism đổi model mà giữ bảng mở (như chủ nhà gốc): đóng bảng trước bước sau.
  await tab.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  // Lượt đầu chỉ xem thư mục (không dùng bash: bash mở khung Terminal cạnh luồng hội thoại).
  await sendTurn(tab, [{ tool: "list_files", args: { path: "." } }], "Xem thư mục dự án trước khi chỉnh bố cục");
  const sid = Number(/#s=(\d+)/.exec(await tab.ev("location.hash"))?.[1]);
  if (!sid) throw new Error("không đọc được phiên từ địa chỉ trang");
  const dir = buildRepo(sessionDir(uid, sid));
  await sendTurn(tab, EDITS, "Sửa giao diện theo các bước");
  await unfoldLastTurn(tab);
  return { sid, dir, url: await tab.ev("location.href") };
}
