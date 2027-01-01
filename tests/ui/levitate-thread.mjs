// Luồng hội thoại của không gian Levitate (/code) trên giao diện thật với dev:mock: giai đoạn của chế độ Tự động, code
// block có tên tệp và So sánh thay đổi với lượt trước, chép / thử lại câu trả lời, bôi
// chọn trong code block (giải thích, Inline Edit ⌘K) thành đoạn trích có số dòng, sửa tin thành nhánh mới và chuyển
// nhánh ‹ 1/2 ›, kiểu xem Bình thường / Suy nghĩ / Chi tiết, "Đã làm trong …", danh sách việc gọn trên ô soạn khi đang
// chạy, câu hỏi duyệt với lời dặn "Bảo làm khác…", xuất .md, tệp đã gửi vẫn hiện sau khi tải lại trang.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 CDP_PORT=9472 node tests/ui/levitate-thread.mjs (mặc định cổng 3200).
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";
// Hàng model của bảng chọn model trong ô soạn Code (hàng nhóm mức suy luận, mang data-key của model).
const MODEL_ROW = '[data-testid="model-selector-effort-group-row"]';

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
// Đường dẫn tuyệt đối: Chrome đọc lại tệp đã chọn theo đường dẫn lúc trang mở xem tệp đã gửi.
const SHOTS = path.resolve(process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-thread`);
mkdirSync(SHOTS, { recursive: true });
// Tài khoản riêng: hạn mức 5 giờ của tài khoản quản trị dùng chung hay hết sau vài bộ kiểm.
const user = await tempUser(B, "lvthread", { verified: true }), { cookie } = user;
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : JSON.stringify(body),
});
await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
const t = await openChrome({
  base: B, port: Number(process.env.CDP_PORT ?? 9372), name: "levitate-thread", shots: SHOTS,
});
const { P, ev, shot } = t;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const until = async (expr, ms = 30000, what = expr) => {
  if (!(await t.until(expr, ms))) throw new Error("timeout: " + what);
};
const at = async (expr, what) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("not found: " + what);
  return r;
};
const click = async (expr, what = expr) => {
  const [x, y] = await at(expr, what); await t.click(x, y); await sleep(200);
};
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const tid = (id) => q(`[data-testid="${id}"]`);
const has = (sel) => ev(`!!${q(sel)}`);
const CMD = 4; // modifier: Meta
const key = (k, code, kc, mods = 0) => t.key(k, code, kc, mods);
const enter = (mods = 0) => key("Enter", "Enter", 13, mods);
const editor = tid("cs-editor");
const text = () => ev(`${editor}.innerText.replace(/\\n$/, "")`);
const typeBox = async (s) => { await click(editor, "ô soạn"); await t.type(s); await sleep(250); };
const toast = () => ev(`[...document.querySelectorAll(".cs-toast")].map((e) => e.textContent).join(" | ")`);
const idle = () => until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 90000, "lượt xong");
const busy = () => until(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy");
const turns = () => ev(`document.querySelectorAll(".cs-turn").length`);
const lastTurn = `[...document.querySelectorAll(".cs-turn")].at(-1)`;
const seq = (a, more = "") => `Làm theo các bước ${more}#seq=${JSON.stringify(a)}`;
const menuItem = (label) => `[...document.querySelectorAll('[data-testid="context-menu-popup"] [role^="menuitem"]')]
  .find((e) => e.textContent.includes(${JSON.stringify(label)}))`;
// Bôi chọn một đoạn chữ trong code block thứ i (đếm trong cả luồng), từ ký tự a tới b của khối, rồi thả chuột như
// người dùng (luồng nghe mouseup để hiện nút nổi).
// Cuộn khối vào giữa màn trước rồi mới chọn: luồng cuộn thì ẩn nút nổi, như khi người dùng cuộn đi.
const selectIn = async (i, a, b) => {
  await ev(`document.querySelectorAll(".cs-col [data-cb] .ag-code-body")[${i}]?.scrollIntoView({ block: "center" })`);
  await sleep(300);
  return ev(`(() => {
  const pre = document.querySelectorAll(".cs-col [data-cb] .ag-code-body")[${i}];
  if (!pre) return false;
  const w = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  let pos = 0, n, r = document.createRange(), s = false, e = false;
  while ((n = w.nextNode())) {
    const len = n.textContent.length;
    if (!s && ${a} <= pos + len) { r.setStart(n, ${a} - pos); s = true; }
    if (s && ${b} <= pos + len) { r.setEnd(n, ${b} - pos); e = true; break; }
    pos += len;
  }
  if (!e) return false;
  const g = getSelection(); g.removeAllRanges(); g.addRange(r);
  pre.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  return getSelection().toString();
})()`);
};

// Ghi lại mọi yêu cầu /api/agent và /api/approve của trang (thân yêu cầu, phương thức) từ sự kiện mạng của Chrome.
const sentReqs = [];
t.on("Network.requestWillBeSent", (p) => {
  const u = new URL(p.request.url);
  if (!u.pathname.startsWith("/api/agent") && u.pathname !== "/api/approve") return;
  let body = null;
  try { body = p.request.postData ? JSON.parse(p.request.postData) : null; }
  // Thân không phải JSON (không có ở hai đường này): giữ nguyên chữ để thông báo lỗi của bài thử còn đọc được.
  catch (e) { body = String(p.request.postData); void e; }
  sentReqs.push({ u: u.pathname, m: p.request.method, body });
});
const reqs = (m, path) => sentReqs.filter((r) => r.m === m && r.u === path);
const waitReq = async (m, path, n, ms, what) => {
  const t0 = Date.now();
  while (reqs(m, path).length < n) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(150);
  }
  return reqs(m, path).at(-1)?.body ?? null;
};
const sendTurn = async (act) => {
  const n = reqs("POST", "/api/agent").length;
  await act();
  return waitReq("POST", "/api/agent", n + 1, 30000, "yêu cầu lượt mới");
};
const lastUser = (b) => {
  const c = b?.messages?.at(-1)?.content;
  return typeof c === "string" ? c : JSON.stringify(c ?? "");
};

try {
  await t.size(1440, 900);
  await P("Browser.grantPermissions", { origin: B, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${editor} && !document.querySelector(".cs-cover")`, 60000, "ô soạn của Levitate");
  await sleep(800);
  // Chế độ đi theo tài khoản: bộ kiểm khác chạy trước có thể đã để ở Debug.
  await click(tid("cs-mode-trigger"), "nút chế độ");
  await click(tid("cs-mode-auto"), "chế độ Tự động");

  console.log("— lượt đầu: giai đoạn, code block, chép, thử lại");
  // "#khoi" (tools/mock-providers.mjs): model giả lập trả đúng code block này, không đi đọc skill trước.
  const block = (body) => `#khoi=src/lib/greet.ts|export function greet(name = "bạn") { return ${body}; }`;
  const FIRST = `Viết hàm greet bằng typescript ${block('"Chào " + name')}`;
  await typeBox(FIRST);
  await sendTurn(() => enter());
  await idle();
  const ph = await ev(`(() => { const p = ${lastTurn}.querySelector('[data-testid="autonomous-mode-inline"]');
    return p && { mode: p.dataset.mode, phases: [...p.querySelectorAll("[data-phase]")].map((e) => e.dataset.phase) };
  })()`);
  ok(ph?.mode === "auto" && ph.phases.includes("code"), "chế độ Tự động kể giai đoạn đã đi qua", ph);
  ok((await ev(`${lastTurn}.querySelector("[data-cb] .cb-name")?.textContent`)) === "src/lib/greet.ts",
    "code block lấy tên tệp từ dòng filepath");
  ok(!(await ev(`/Trả lời giả lập/.test(${lastTurn}.querySelector('[data-testid="user-message"]').innerText)`)),
    "tin của người dùng tách khỏi câu trả lời");
  await click(`${lastTurn}.querySelector('[data-testid="cs-copy-answer"]')`, "chép câu trả lời");
  await until(`[...document.querySelectorAll(".cs-toast")].some((e) => e.textContent.includes("Đã sao chép"))`, 5000,
    "báo đã chép");
  const clip = await ev(`navigator.clipboard.readText()`);
  ok(clip.includes("export function greet"), "chép đúng câu trả lời", clip.slice(0, 200));
  const r0 = reqs("POST", "/api/agent").length;
  await click(`${lastTurn}.querySelector('[data-testid="cs-retry"]')`, "thử lại");
  const br = await waitReq("POST", "/api/agent", r0 + 1, 30000, "lượt thử lại");
  ok(lastUser(br).includes("Viết hàm greet bằng typescript") && br.messages.length === 1,
    "thử lại gửi lại đúng tin cuối, không thêm lượt", br?.messages?.length);
  await idle();
  ok((await turns()) === 1, "thử lại thay câu trả lời của lượt cuối", await turns());

  console.log("— lượt hai: so sánh với lượt trước");
  await typeBox(`Sửa hàm greet cho gọn hơn ${block('["Chào", name].join(" ")')}`);
  await sendTurn(() => enter());
  await idle();
  const diff = await ev(`[...${lastTurn}.querySelectorAll("[data-cb] .cb-tools button")]
    .find((b) => b.querySelector(".cb-pm"))?.disabled`);
  ok(diff === false, "lượt sau so sánh được với code block của lượt trước", diff);
  // ⌥↑ / ⌥↓ giữa các lượt: tests/ui/levitate-keep.mjs.

  console.log("— bôi chọn trong code block");
  const picked = await selectIn(1, 30, 75);
  ok(!!picked, "đã bôi chọn trong khối", picked);
  await until(`!!${tid("cs-selection-pill")}`, 5000, "nút nổi khi bôi chọn");
  ok(await ev(`${tid("cs-selection-pill")}.classList.contains("agy-selection-pill")`),
    "nút nổi dùng bề mặt agy-selection-pill của Prism");
  await shot("selection-pill");
  await click(`[...${tid("cs-selection-pill")}.querySelectorAll("button")]
    .find((b) => b.textContent.includes("Giải thích"))`, "Giải thích đoạn này");
  await sleep(300);
  ok((await text()) === "Giải thích đoạn này giúp tôi", "câu nhờ giải thích vào ô soạn, chưa gửi", await text());
  ok(await has('[data-testid="attached-context-pill"][data-kind="quote"]'), "đoạn trích thành thẻ đính kèm");
  const bq = await sendTurn(() => enter());
  ok(/Trích dẫn: dòng \d/.test(lastUser(bq)) && /\n2: /.test(lastUser(bq)),
    "máy chủ nhận đoạn trích kèm số dòng trong khối", lastUser(bq).slice(0, 600));
  await idle();

  console.log("— Inline Edit (⌘K khi đang bôi chọn)");
  await selectIn(1, 30, 75);
  await key("k", "KeyK", 75, CMD);
  await until(`!!${tid("cs-inline-edit")}`, 5000, "ô Inline Edit");
  ok(!(await has(".agy-fastpick")), "⌘K khi đang bôi chọn mở Inline Edit, không mở bảng lệnh");
  await shot("inline-edit");
  await t.type("dùng const thay cho let");
  const bi = await sendTurn(() => enter());
  ok(lastUser(bi).includes("Viết lại đoạn code đã chọn theo yêu cầu: dùng const thay cho let")
    && lastUser(bi).includes("Trích dẫn: Inline Edit"), "Inline Edit gửi câu nhờ cùng đoạn trích",
  lastUser(bi).slice(0, 400));
  ok(String(bi?.system ?? "").includes("filepath") || JSON.stringify(bi).includes("filepath"),
    "Inline Edit dặn trả code block có đường dẫn để so sánh");
  await idle();
  await click(editor);
  await ev(`getSelection().removeAllRanges()`);
  await key("k", "KeyK", 75, CMD);
  await until(`!!document.querySelector(".agy-fastpick")`, 5000, "bảng lệnh");
  ok(true, "⌘K khi không bôi chọn vẫn mở bảng lệnh");
  await key("Escape", "Escape", 27);
  await sleep(200);

  console.log("— sửa tin thành nhánh mới, chuyển nhánh");
  const n0 = await turns();
  await click(`document.querySelector(".cs-turn [data-testid='cs-edit-button']")`, "sửa tin đầu");
  await until(`!!${tid("cs-edit")}`, 5000, "ô sửa tin");
  await ev(`document.querySelector('[data-testid="cs-edit"] textarea').select()`);
  await t.type("Viết hàm chao bằng typescript");
  await shot("edit-branch");
  const be = await sendTurn(() => click(tid("cs-edit-send"), "Gửi nhánh mới"));
  ok(be.messages.length === 1 && lastUser(be).includes("Viết hàm chao"), "nhánh mới chạy từ chỗ tin được sửa",
    be?.messages?.length);
  await idle();
  ok((await turns()) === 1, "nhánh mới chỉ còn lượt vừa sửa", await turns());
  ok((await ev(`${tid("cs-branch-pager")}?.textContent`)) === "2/2", "thanh chuyển nhánh hiện 2/2");
  await click(`${tid("cs-branch-pager")}.querySelector("button")`, "nhánh trước");
  await sleep(400);
  ok((await ev(`${tid("cs-branch-pager")}.textContent`)) === "1/2" && (await turns()) === n0,
    "về nhánh cũ: đủ các lượt cũ", [await turns(), n0]);
  ok((await ev(`document.querySelector('[data-testid="user-message-content"]').textContent`))
    === FIRST, "nhánh cũ giữ nguyên tin gốc");
  await shot("branch-pager");
  // Phiên gom thay đổi 1,2 giây rồi mới lưu lên máy chủ: chờ bản lưu tới nơi trước khi tải lại.
  await sleep(3500);
  ok((await ev(`${tid("cs-branch-pager")}.textContent`)) === "1/2", "lưu phiên xong vẫn ở nhánh đã chọn",
    await ev(`(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("codeS:"));
      return [k, JSON.stringify(JSON.parse(localStorage.getItem(k) ?? "{}").sel)]; })()`));
  await P("Page.reload", {});
  await until(`!!${editor} && !!${tid("cs-branch-pager")}`, 60000, "mở lại phiên");
  ok((await ev(`${tid("cs-branch-pager")}.textContent`)) === "1/2" && (await turns()) === n0,
    "tải lại trang: vẫn ở nhánh đã chọn", [await ev(`${tid("cs-branch-pager")}.textContent`), await turns()]);

  console.log("— xuất .md");
  // Tệp tải về: giữ Blob mà trang tạo và tên tệp của thẻ <a download>, không để Chrome tải thật.
  await ev(`(() => { window.__md = null; const mk = URL.createObjectURL.bind(URL); const blobs = new Map();
    URL.createObjectURL = (b) => { const u = mk(b); blobs.set(u, b); return u; };
    const c = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      const b = this.download && blobs.get(this.href);
      if (!b) return c.call(this);
      const name = this.download;
      void b.text().then((x) => { window.__md = { name, x }; });
    }; return 1; })()`);
  await click(tid("cs-more-button"));
  await until(`!!${menuItem("Xuất cuộc trò chuyện")}`, 5000, "menu ⋮");
  await click(menuItem("Xuất cuộc trò chuyện"), "xuất .md");
  await until(`!!window.__md`, 5000, "tệp .md");
  const md = await ev(`window.__md`);
  ok(md.name.endsWith(".md") && md.x.includes("Viết hàm greet bằng typescript") && md.x.includes("```"),
    "tệp .md có các lượt và code block", md.name);

  console.log("— phiên mới cho các kịch bản công cụ");
  await click(tid("new-conversation-button"), "phiên mới");
  await until(`!document.querySelector(".cs-turn")`, 10000, "màn phiên mới");
  console.log("— kiểu xem, Đã làm trong …");
  // Kịch bản công cụ của máy giả lập chạy ở chế độ Code (chế độ Tự động trả lời theo giai đoạn, không gọi công cụ).
  await click(tid("cs-mode-trigger"));
  await click(tid("cs-mode-code"), "chế độ Code");
  // Kịch bản công cụ (#seq) chỉ có ở API Anthropic giả lập: chọn hẳn một model Claude thay cho Tự động.
  await click(tid("model-selector-trigger"), "bộ chọn model");
  await t.until(`!!document.querySelector('${MODEL_ROW}[data-key^="anthropic/"]')`, 15000);
  const claude = await ev(`[...document.querySelectorAll('${MODEL_ROW}[data-key^="anthropic/"]')]
    .find((e) => e.getAttribute("aria-disabled") !== "true")?.dataset.key`);
  ok(!!claude, "có model Claude để chạy kịch bản công cụ", claude);
  await click(`document.querySelector('${MODEL_ROW}[data-key="${claude}"]')`, "chọn Claude");
  // Chọn hàng chưa chọn thì Prism đổi model mà giữ bảng mở (như chủ nhà gốc): đóng bảng trước bước sau.
  await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  await sleep(300);
  await typeBox(seq([{ tool: "bash", args: { command: "echo xin-chao", description: "In lời chào" } },
    { tool: "read_file", args: { path: "README.md" } }], "#think "));
  await sendTurn(() => enter());
  await idle();
  const wf = `${lastTurn}.querySelector('[data-testid="worked-for-collapsible"]')`;
  const groupsOf = () => ev(`[...${lastTurn}.querySelectorAll('[data-testid="tool-group-collapsible"]')]
    .map((b) => b.dataset.state)`);
  const worked = await ev(`${wf}?.textContent`);
  ok(/Đã làm trong \d+s · 2 bước/.test(worked ?? ""), "lượt xong ghi thời gian và số bước", worked);
  ok((await ev(`${wf}.getAttribute("aria-expanded")`)) === "false" && !(await groupsOf()).length
    && !(await ev(`!!${lastTurn}.querySelector('[data-testid="cs-think"]')`))
    && (await ev(`!!${lastTurn}.querySelector('[data-testid="planner-response-text"]')`)),
  "Bình thường: công cụ và suy nghĩ thu vào dòng Đã làm trong …, giữ chữ trả lời");
  await shot("view-normal");
  await click(wf, "mở Đã làm trong …");
  await until(`[...${lastTurn}.querySelectorAll('[data-testid="tool-group-collapsible"]')].length === 2`, 5000,
    "nhóm công cụ hiện ra");
  ok(!(await ev(`!!${lastTurn}.querySelector('[data-testid="cs-think"]')`)), "Bình thường: mở ra vẫn ẩn suy nghĩ");
  await click(tid("cs-more-button"));
  await click(menuItem("Chi tiết"), "kiểu xem Chi tiết");
  await sleep(400);
  const gv = await groupsOf();
  ok(gv.length === 2 && gv.every((x) => x === "open") && (await ev(`!!${lastTurn}
    .querySelector('[data-testid="cs-tool-input"]')`)), "Chi tiết: mở sẵn mọi nhóm công cụ kèm đầu vào", gv);
  ok(await ev(`!!${lastTurn}.querySelector('[data-testid="cs-think"] .cs-think-body')`), "Chi tiết: mở suy nghĩ");
  await shot("view-verbose");
  await click(wf, "thu Đã làm trong …");
  ok(!(await groupsOf()).length && (await ev(`!!${lastTurn}.querySelector('[data-testid="planner-response-text"]')`)),
    "thu lại thì ẩn công cụ, giữ chữ trả lời");
  await click(tid("cs-more-button"));
  await click(menuItem("Suy nghĩ"), "kiểu xem Suy nghĩ");
  await sleep(400);
  ok(await ev(`!!${lastTurn}.querySelector('[data-testid="cs-think"]')`), "Suy nghĩ: hiện suy nghĩ");
  await shot("view-thinking");
  await click(tid("cs-more-button"));
  await click(menuItem("Bình thường"), "kiểu xem Bình thường");
  await sleep(200);

  console.log("— danh sách việc khi đang chạy");
  const items = [{ content: "Đọc mã", status: "completed" }, { content: "Sửa lỗi", status: "in_progress" },
    { content: "Chạy thử", status: "pending" }];
  await typeBox(seq([{ tool: "update_plan", args: { items } },
    { tool: "bash", args: { command: "sleep 6", description: "Chờ" } }]));
  await sendTurn(() => enter());
  await busy();
  const plan = `${lastTurn}?.querySelector('[data-testid="step-plan"]')`;
  await until(`!!${plan}`, 20000, "thẻ danh sách việc trong lượt");
  const card = await ev(`${plan}.textContent`);
  ok(card.includes("1/3") && card.includes("Sửa lỗi"), "thẻ ghi số việc xong và việc đang làm", card);
  await sleep(600);
  ok(!(await has('[data-testid="step-plan-chip"]')), "thẻ ở trước mắt: ô soạn không lặp lại nó");
  ok(await ev(`${lastTurn}.querySelectorAll('[data-testid="step-plan-item"]').length === 3`),
    "danh sách đầy đủ trong lượt");
  ok(await ev(`!!${lastTurn}.querySelector('[data-testid="cs-status"]')`), "dòng trạng thái khi đang làm");
  await shot("plan-chip");
  await idle();
  ok(!(await has('[data-testid="step-plan-chip"]')), "lượt xong thì thẻ danh sách việc rời ô soạn");

  console.log("— câu hỏi duyệt: Bảo làm khác…");
  await click(tid("permissions-selector-trigger"), "nút quyền");
  await click(`document.querySelector('[data-testid^="permissions-preset-option-ask"]')`, "hỏi trước mỗi lần");
  await sleep(300);
  await typeBox(seq([{ tool: "bash", args: { command: "rm -rf build", description: "Xóa thư mục build" } }]));
  await sendTurn(() => enter());
  await until(`!!${lastTurn}.querySelector('[data-testid="interaction-takeover-card"][data-state="wait"]')`, 30000,
    "thẻ duyệt");
  await shot("ask-card");
  await click(`${lastTurn}.querySelector('[data-ask="other"]')`, "Bảo làm khác…");
  await until(`!!${tid("ask-question-writein")}`, 5000, "ô lời dặn");
  await t.type("chỉ xóa build/cache thôi");
  const a0 = reqs("POST", "/api/approve").length;
  await enter();
  const ba = await waitReq("POST", "/api/approve", a0 + 1, 10000, "gửi câu trả lời duyệt");
  ok(ba.ok === false && ba.note === "chỉ xóa build/cache thôi", "từ chối kèm lời dặn gửi đúng máy chủ", ba);
  await idle();
  ok(await ev(`${lastTurn}.querySelector('[data-testid="cs-ask-done"]')?.dataset.state === "no"`),
    "thẻ ghi đã từ chối");
  await click(tid("permissions-selector-trigger"), "nút quyền");
  await click(`document.querySelector('[data-testid^="permissions-preset-option-auto"]')`, "tự động");
  await sleep(300);

  console.log("— tệp đã gửi sau khi tải lại");
  await click(tid("cs-plus-button"));
  await click(tid("cs-upload"));
  await until(`!!${tid("cs-upload-zone")}`, 5000, "hộp tải lên");
  const file = `${SHOTS}/tinh-tong.py`;
  writeFileSync(file, "def tong(a, b):\n    return a + b\n");
  const { root } = await P("DOM.getDocument", { depth: -1, pierce: true });
  const { nodeId } = await P("DOM.querySelector", { nodeId: root.nodeId,
    selector: '[data-testid="cs-upload-zone"] input[type="file"][multiple]' });
  await P("DOM.setFileInputFiles", { nodeId, files: [file] });
  await until(`!!document.querySelector('[data-testid="input-attachment"]')`, 15000, "thẻ tệp");
  await until(`!document.querySelector('[data-testid="input-attachment"][data-state="uploading"]')`, 30000, "tải xong");
  await typeBox("xem tệp này");
  await sendTurn(() => enter());
  await idle();
  const chipOf = `${lastTurn}.querySelector('[data-testid="user-message-document-chip"]')?.textContent ?? ""`;
  ok((await ev(chipOf)).includes("tinh-tong.py"), "tin đã gửi hiện thẻ tệp", await ev(chipOf));
  await click(`${lastTurn}.querySelector('[data-testid="user-message-document-chip"]')`, "mở tệp đã gửi");
  await until(`!!document.querySelector('[role="dialog"].cs-dialog')`, 5000, "hộp xem tệp");
  const viewer = `document.querySelector('[role="dialog"].cs-dialog').innerText`;
  ok(await t.until(`${viewer}.includes("return a + b")`, 5000), "xem lại nội dung tệp đã gửi",
    await ev(viewer));
  await key("Escape", "Escape", 27);
  await sleep(300);
  await sleep(1500); // phiên lưu lên máy chủ sau một nhịp
  await P("Page.reload", {});
  await until(`!!${editor} && document.querySelectorAll(".cs-turn").length > 0`, 60000, "mở lại phiên");
  await sleep(800);
  ok((await ev(chipOf)).includes("tinh-tong.py"), "tải lại trang: thẻ tệp đã gửi vẫn còn", await ev(chipOf));
  await shot("after-reload");
  // Liên kết tới phiên khi trang vừa mở: bộ định tuyến ghi lại /code sau khi địa chỉ đổi mà trước khi trang nhận
  // hashchange. Trình nghe của window chạy theo thứ tự đăng ký, nên cài trước khi trang chạy để dựng đúng thứ tự đó.
  const link = await ev("location.hash");
  await P("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("hashchange", () =>
    History.prototype.replaceState.call(history, history.state, "", "/code"), { once: true });` });
  await P("Page.navigate", { url: "about:blank" });
  await P("Page.navigate", { url: `${B}/code` });
  await until(`location.pathname === "/code" && !!${editor}`, 60000, "mở trang chủ Levitate");
  await sleep(1500);
  await ev(`location.hash = ${JSON.stringify(link)}, 0`);
  ok(await t.until(`location.hash === ${JSON.stringify(link)} && document.querySelectorAll(".cs-turn").length > 0`,
    15000), "liên kết #s= mở đúng phiên dù địa chỉ bị ghi lại giữa chừng", await ev("location.href"));
  ok(!/Không sao chép được/.test(await toast()), "không có lỗi chép");
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  t.close();
  await user.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
