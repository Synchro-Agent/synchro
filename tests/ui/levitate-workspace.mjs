// Khung workspace của không gian Levitate (/code) trên giao diện thật với dev:mock: nút Terminal / Tệp và menu ⋮ ở đầu
// khung (tạo phiên nếu chưa có), khung bên phải có thẻ, kéo đổi độ rộng (nhớ sau khi tải lại), phóng to, đóng; bảng
// tổng quan (workspace, git init / commit / nhánh mới); chip GitHub và chip nhánh dưới ô soạn; khung soạn / chạy thử code block với
// Auto-Fix; menu của phiên (đổi tên, xóa có hỏi lại); hộp thoại Cài đặt của chủ nhà, địa chỉ cũ của Cài đặt chat chuyển
// sang /code#settings; Hướng dẫn 7 mục.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-workspace.mjs (mặc định cổng 3200).
import { mkdirSync } from "node:fs";
import os from "node:os";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", GH = process.env.GH_URL ?? "http://127.0.0.1:4013";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-workspace`;
mkdirSync(SHOTS, { recursive: true });
const { cookie, uid } = await login(B);
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : JSON.stringify(body),
});
// Kết nối GitHub giả lập như khi bấm Cho phép trong cửa sổ cấp quyền (cùng cách của tests/ui/gh-repos.mjs).
const connectGh = async () => {
  const r = await fetch(B + "/api/github/connect", { redirect: "manual", headers: { cookie } });
  const state = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const page = await fetch(r.headers.get("location")).then((x) => x.text());
  const back = /id="allow" href="([^"]+)"/.exec(page)?.[1]?.replace(/&amp;/g, "&");
  if (back) await fetch(back, { redirect: "manual", headers: { cookie: [cookie, state].join("; ") } });
};
// Gợi ý câu nhắn tiếp tắt để bài thử bật nó lên; cuối bài trả lại giá trị cũ.
const prefs0 = await (await api("GET", "/api/code/prefs")).json().catch(() => ({}));
await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto", suggest: false });
const t = await openChrome({
  base: B, port: Number(process.env.CDP_PORT ?? 9372), name: "levitate-workspace", shots: SHOTS,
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
    const b = el.getBoundingClientRect(); return b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
  if (!r) throw new Error("not found: " + what);
  return r;
};
const click = async (expr, what = expr) => {
  const [x, y] = await at(expr, what); await t.click(x, y); await sleep(250);
};
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const tid = (id) => q(`[data-testid="${id}"]`);
// Khung không có nút riêng ở đầu hội thoại (và nút bị thu khi cột hẹp) thì mở từ menu ⋮.
const viaMenu = async (k, what) => { await click(tid("cs-head-more"), "menu ⋮"); await click(tid("cs-head-" + k), what); };
const pane = async (k, what) => (await ev(`!!${tid("cs-pane-" + k)}?.offsetWidth`)
  ? click(tid("cs-pane-" + k), what) : viaMenu(k, what));
const overview = (what) => viaMenu("overview", what);
const PANE_CLOSE = tid("cs-pane-close");
const has = (sel) => ev(`!!${q(sel)}`);
const enter = () => t.key("Enter", "Enter", 13);
const esc = () => t.key("Escape", "Escape", 27);

const sent = [];
t.on("Network.requestWillBeSent", (p) => {
  const u = new URL(p.request.url);
  if (!/^\/api\/(agent|code|ws)/.test(u.pathname)) return;
  let body = null;
  try { body = p.request.postData ? JSON.parse(p.request.postData) : null; }
  // Thân không phải JSON: giữ chữ để lời báo của bài thử còn đọc được.
  catch (e) { body = String(p.request.postData); void e; }
  sent.push({ u: u.pathname + u.search, m: p.request.method, body });
});
// Trang /code chặn thật mọi nguồn ngoài bằng CSP: lời chặn nào xảy ra trong bài là một tính năng của Levitate (terminal,
// Monaco, chạy Python / Node) không tải được.
const csp = [];
t.on("Log.entryAdded", (p) => { if (/Content Security Policy/.test(p.entry.text)) csp.push(p.entry.text.slice(0, 300)); });
const count = (m, re) => sent.filter((r) => r.m === m && re.test(r.u)).length;
const waitReq = async (m, re, n, ms, what) => {
  const t0 = Date.now();
  while (count(m, re) < n) { if (Date.now() - t0 > ms) throw new Error("timeout: " + what); await sleep(150); }
  return sent.filter((r) => r.m === m && re.test(r.u)).at(-1);
};

try {
  await P("Log.enable");
  await t.size(1440, 900);
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${tid("cs-editor")}`, 60000, "ô soạn của Levitate");
  await until(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace giả lập");
  await sleep(800);

  console.log("— đầu khung");
  const head = await ev(`["project-header", "cs-place", "cs-pane-terminal", "cs-pane-files",
    "cs-head-more"].filter((x) => !document.querySelector('[data-testid="' + x + '"]')?.offsetWidth)`);
  ok(!head.length, "có chip GitHub và Đám mây, nút Terminal, Tệp, menu ⋮", head);
  ok((await ev(`location.hash`)) === "", "chưa có phiên");

  console.log("— Terminal tạo phiên và mở khung bên phải");
  await pane("terminal", "nút Terminal");
  await until(`!!${tid("bottom-terminal-panel")}`, 15000, "khung Terminal");
  ok(/^#s=\d+$/.test(await ev(`location.hash`)), "mở Terminal khi chưa có phiên thì tạo phiên",
    await ev(`location.hash`));
  ok(await ev(`${tid("cs-pane-terminal")}.getAttribute("aria-pressed") === "true"`), "nút Terminal sáng");
  ok(await ev(`document.querySelectorAll('[data-testid="conversation-row-sidebar"]').length >= 1`),
    "phiên mới có trong thanh bên");
  const w0 = await ev(`Math.round(${tid("cs-pane")}.getBoundingClientRect().width)`);
  ok(w0 >= 320 && w0 <= 1440 - 380, "khung bên phải có độ rộng hợp lệ", w0);
  // Ảnh chỉ có giá trị khi terminal đã nối xong: đợi dấu nhắc của shell (hết "Đang bật workspace…"), gõ một lệnh và
  // thấy kết quả của nó, rồi mới chụp.
  const term = `[...${tid("bottom-terminal-panel")}.querySelectorAll(".tp-term")]
    .find((e) => e.style.display !== "none")`;
  const termText = `(${term}?.querySelector(".xterm-rows")?.textContent ?? "")`;
  await until(`${termText}.includes("user@workspace") && !${term}?.querySelector(".tp-wait")`, 30000,
    "dấu nhắc của shell trong Terminal");
  ok(true, "Terminal hiện dấu nhắc của shell, không còn chờ workspace");
  await click(`${term}?.querySelector(".xterm-screen")`, "màn hình terminal");
  await t.type("echo levitate-$((40+2))");
  await enter();
  await until(`${termText}.includes("levitate-42")`, 15000, "kết quả lệnh trong Terminal");
  ok(true, "gõ lệnh trong Terminal thì thấy kết quả của shell");
  await shot("terminal");

  console.log("— kéo đổi độ rộng, nhớ lại");
  const [sx, sy] = await at(tid("tiling-splitter"), "đường kéo");
  await P("Input.dispatchMouseEvent", { type: "mouseMoved", x: sx, y: sy });
  await P("Input.dispatchMouseEvent", { type: "mousePressed", x: sx, y: sy, button: "left", clickCount: 1 });
  for (let i = 1; i <= 6; i++) await P("Input.dispatchMouseEvent", { type: "mouseMoved", x: sx - i * 20, y: sy,
    button: "left", buttons: 1 });
  await P("Input.dispatchMouseEvent", { type: "mouseReleased", x: sx - 120, y: sy, button: "left", clickCount: 1 });
  await sleep(400);
  const w1 = await ev(`Math.round(${tid("cs-pane")}.getBoundingClientRect().width)`);
  ok(Math.abs(w1 - w0 - 120) <= 4, "kéo sang trái 120px thì khung rộng thêm 120px", [w0, w1]);
  await P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: sy });
  await P("Input.dispatchMouseEvent", { type: "mousePressed", x: sx - 120, y: sy, button: "left", clickCount: 1 });
  await P("Input.dispatchMouseEvent", { type: "mouseReleased", x: sx - 120, y: sy, button: "left", clickCount: 1 });

  console.log("— thẻ, Trình duyệt, Tệp, phóng to, đóng");
  await pane("files", "nút Tệp");
  await until(`!!${tid("cs-files")} && !${tid("cs-files")}.closest("[hidden]")`, 15000, "khung Tệp");
  await viaMenu("browser", "mục Trình duyệt");
  await until(`!!${tid("sidecar-iframe-slot")} && !${tid("sidecar-iframe-slot")}.closest("[hidden]")`, 15000,
    "khung Trình duyệt");
  const tabs = await ev(`[...document.querySelectorAll('[data-testid^="cs-pane-tab-"]')].map((e) => e.dataset.testid)`);
  ok(["terminal", "files", "browser"].every((k) => tabs.includes("cs-pane-tab-" + k)), "ba khung đã mở thành ba thẻ",
    tabs);
  await shot("browser");
  await click(tid("cs-pane-tab-terminal"), "thẻ Terminal");
  ok(await ev(`!${tid("bottom-terminal-panel")}.closest("[hidden]")`),
    "bấm thẻ thì về khung Terminal (vẫn giữ nguyên)");
  await click(tid("toggle-maximize-pane"), "phóng to");
  ok(await ev(`${tid("cs-pane")}.hasAttribute("data-max")
    && !${tid("overview-panel-host")}.getClientRects().length`), "phóng to: khung chiếm chỗ hội thoại");
  await shot("maximized");
  await click(tid("toggle-maximize-pane"), "thu nhỏ");
  ok(await ev(`!${tid("cs-pane")}.hasAttribute("data-max")`), "thu nhỏ lại");
  await click(PANE_CLOSE, "đóng khung");
  ok(!(await has('[data-testid="cs-pane"]')), "đóng khung bên phải");
  await P("Page.reload", {});
  await until(`!!${tid("cs-editor")}`, 60000, "tải lại");
  await sleep(600);
  await pane("files", "nút Tệp sau khi tải lại");
  await until(`!!${tid("cs-pane")}`, 15000, "khung sau khi tải lại");
  const w2 = await ev(`Math.round(${tid("cs-pane")}.getBoundingClientRect().width)`);
  ok(Math.abs(w2 - w1) <= 2, "tải lại trang: khung giữ độ rộng đã kéo", [w1, w2]);
  await click(PANE_CLOSE, "đóng khung");

  console.log("— bảng tổng quan: workspace và git");
  await overview("Tổng quan");
  await until(`!!${tid("overview-panel")}`, 5000, "bảng tổng quan");
  ok(await ev(`${tid("overview-panel")}.querySelectorAll('[data-testid="overview-decorator-row"]').length >= 3`),
    "các mục: workspace, pull request, ngữ cảnh, thay đổi");
  // Bảng tổng quan và khung bên phải cùng mở: hội thoại vẫn đủ rộng, không có gì tràn ra ngoài màn.
  await pane("files", "nút Tệp cùng Tổng quan");
  await until(`!!${tid("cs-pane")}`, 15000, "khung Tệp cùng Tổng quan");
  await sleep(300);
  const lay = await ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { stage: Math.round(r(".cs-stage").width), pane: Math.round(r(".cs-pane").width),
      right: Math.round(r(".cs-pane").right), ov: Math.round(r(".cs-ovw").width) }; })()`);
  ok(lay.stage >= 420 && lay.pane >= 320 && lay.right <= 1440 && lay.ov >= 300,
    "Tổng quan + khung Tệp: hội thoại ≥ 420px, khung ≥ 320px, không tràn", lay);
  await click(PANE_CLOSE, "đóng khung Tệp");
  ok(await ev(`Math.round(document.querySelector(".cs-mainbody").getBoundingClientRect().width)
    === Math.round(document.querySelector(".cs-main").getBoundingClientRect().width)`),
    "mở Tổng quan không làm hàng hội thoại co lại");
  // Trạng thái git đọc từ workspace vừa bật: đợi tới khi có nút khởi tạo hoặc nút nhánh mới (đã có git).
  await until(`!!document.querySelector('[data-testid="cs-git-init"], [data-testid="cs-git-branch"]')`, 30000,
    "trạng thái git");
  await shot("overview");
  if (await has('[data-testid="cs-git-init"]')) {
    await click(tid("cs-git-init"), "git init");
    await until(`!!${tid("cs-git-branch")}`, 20000, "git đã khởi tạo");
  }
  // Khởi tạo đã commit mọi tệp: ô lời commit chỉ hiện khi có thay đổi mới, còn nút nhánh mới luôn có.
  ok(await has('[data-testid="cs-git-branch"]') && !(await has('[data-testid="cs-git-init"]')),
    "khởi tạo git xong: có nút nhánh mới");
  await click(tid("cs-git-branch"), "Nhánh mới");
  await until(`!!${tid("cs-ask-input")}`, 5000, "hộp tên nhánh");
  const def = await ev(`${tid("cs-ask-input")}.value`);
  ok(/^synchro\/\d{4}-\d{2}-\d{2}$/.test(def), "tên nhánh gợi ý theo tiền tố và ngày", def);
  await ev(`(() => { const i = ${tid("cs-ask-input")}; const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype, "value").set; set.call(i, "a..b");
    i.dispatchEvent(new Event("input", { bubbles: true }));
    return 1; })()`);
  await sleep(200);
  ok(await ev(`${tid("cs-ask-ok")}.disabled`), "tên nhánh sai thì không bấm được");
  await ev(`(() => { const i = ${tid("cs-ask-input")}; const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype, "value").set; set.call(i, "thu/nhanh-moi"); i.dispatchEvent(new Event("input",
    { bubbles: true })); return 1; })()`);
  const g0 = count("POST", /^\/api\/ws/);
  await click(tid("cs-ask-ok"), "tạo nhánh");
  const gb = await waitReq("POST", /^\/api\/ws/, g0 + 1, 15000, "yêu cầu tạo nhánh");
  ok(gb.body?.action === "branch" && gb.body?.name === "thu/nhanh-moi", "tạo nhánh gửi đúng máy chủ", gb.body);
  await until(`(${tid("cs-branch-chip")}?.textContent ?? "").includes("thu/nhanh-moi")`, 15000, "chip nhánh");
  ok(true, "chip nhánh dưới ô soạn đổi theo");
  await overview("đóng Tổng quan");
  ok(!(await has('[data-testid="overview-panel"]')), "đóng bảng tổng quan");

  console.log("— GitHub");
  await click(tid("project-header"), "nút GitHub");
  await until(`!!document.querySelector(".gh-modal")`, 10000, "hộp repo GitHub");
  ok(await ev(`document.querySelector(".gh-modal").classList.contains("agy-dialog")`), "hộp repo dùng hộp thoại Prism");
  // Chụp khi hộp đã đọc xong tài khoản GitHub (hết "Đang tải…"), không chụp giữa chừng.
  await until(`![...document.querySelectorAll(".gh-modal .gh-note")].some((e) => /Đang tải/.test(e.textContent))`,
    15000, "hộp repo tải xong");
  await sleep(300);
  await shot("github");
  await esc(); await sleep(300);
  if (await has(".gh-modal")) await click(`document.querySelector(".gh-head .icon-btn")`, "đóng hộp repo");
  ok(!(await has(".gh-modal")), "đóng hộp repo");

  console.log("— clone repo vào phiên mới");
  // Lần đọc git của phiên mới chạy trên máy lúc thư mục còn trống (trước khi clone xong): kết quả "chưa có git" về
  // sau không được đè trạng thái clone vừa ghi, thanh ngữ cảnh phải giữ tên repo và nhánh.
  const ghRepo = `mock-dev/lev-clone-${Date.now().toString(36)}`;
  await fetch(GH + "/_mock/repo", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo: ghRepo }) });
  if (!(await (await api("GET", "/api/github")).json().catch(() => ({})))?.connected) await connectGh();
  await click(tid("new-conversation-button"), "phiên mới để clone");
  await sleep(600);
  await click(tid("project-header"), "nút GitHub");
  await until(`!!document.querySelector(".gh-modal .gh-url input")`, 15000, "ô owner/repo");
  await click(`document.querySelector(".gh-modal .gh-url input")`, "ô owner/repo");
  await t.type(ghRepo);
  await click(`document.querySelector(".gh-modal .gh-url .btn")`, "Clone");
  await until(`!document.querySelector(".gh-modal")`, 60000, "clone xong");
  await sleep(3000);
  const cloned = await ev(`({ repo: ${tid("project-header")}?.textContent ?? "",
    branch: ${tid("cs-branch-chip")}?.textContent ?? "" })`);
  ok(cloned.repo.includes(ghRepo.split("/")[1]) && cloned.branch === "main",
    "clone xong: thanh ngữ cảnh giữ tên repo và nhánh, không bị lần đọc cũ đè", cloned);

  console.log("— thay đổi git tự hiện, không cần bấm Làm mới");
  // Đủ rộng để khung bên phải tự mở mà bảng tổng quan vẫn đứng cạnh.
  await t.size(1800, 900); await sleep(400);
  if (await ev(`!!${PANE_CLOSE}`)) await click(PANE_CLOSE, "đóng khung Tệp sau khi clone");
  await click(tid("cs-mode-trigger"), "chế độ"); await click(tid("cs-mode-code"), "chế độ Code");
  // Kịch bản công cụ của máy giả lập chỉ chạy với model gọi thẳng API Anthropic giả lập; xong thì trả lại model cũ.
  const modelKey = `u:${uid}:p:codeModel`, model0 = await ev(`localStorage.getItem(${JSON.stringify(modelKey)})`);
  await click(tid("model-selector-trigger"), "bộ chọn model");
  const claude = '[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]:not([aria-disabled="true"])';
  await until(`!!${q(claude)}`, 45000, "model Claude");
  await click(q(claude), "model Claude");
  for (let i = 0; i < 2; i++) { await esc(); await sleep(200); }
  await overview("mở Tổng quan của repo");
  const sum = `(document.querySelector('[data-testid="overview-panel-row-review"] .cs-ov-sum')?.textContent ?? "")`;
  await until(`${sum}.includes("Không có thay đổi")`, 20000, "repo vừa clone chưa có thay đổi");
  await sleep(1500);
  const statuses = () => sent.filter((r) => r.u === "/api/ws" && r.body?.op === "git" && r.body.action === "status");
  // Bảng đổi dần từng nhịp thì người đọc thấy nháy: ghi lại mọi chữ mà dòng tổng từng hiện.
  await ev(`(() => { const seen = window.__sums = []; const f = () => { const x = ${sum};
    if (seen.at(-1) !== x) seen.push(x); }; f(); window.__sumT = setInterval(f, 16); return 1; })()`);
  const n0 = statuses().length;
  await click(tid("cs-editor"), "ô soạn");
  await t.type(`Làm theo các bước #seq=${JSON.stringify([{ tool: "write_file",
    args: { path: "loi-chao.txt", content: "xin chào\nhẹn gặp lại\n" } }])}`);
  await enter();
  await until(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy");
  await until(`!${tid("input-cancel-button")}`, 90000, "lượt xong");
  await until(`!!${tid("cs-commit-msg")}`, 8000, "ô lời commit hiện sau lượt đổi tệp");
  ok((await ev(sum)).includes("+2"), "agent đổi tệp xong: bảng tổng quan tự hiện +2 và ô commit", await ev(sum));
  await sleep(1500);
  const n1 = statuses().length, sums = await ev(`(clearInterval(window.__sumT), window.__sums)`);
  ok(n1 - n0 >= 1 && n1 - n0 <= 2, "một lượt chỉ đọc git một hai lần", n1 - n0);
  ok(sums.length === 2, "số cũ đứng yên tới khi có số mới, không nháy", sums);
  await shot("changes-after-turn");
  if (await ev(`!!${PANE_CLOSE}`)) await click(PANE_CLOSE, "đóng khung tự mở");
  await pane("terminal", "Terminal của repo");
  await until(`${termText}.includes("user@workspace") && !${term}?.querySelector(".tp-wait")`, 30000,
    "dấu nhắc của shell trong repo");
  await sleep(1000);
  await click(`${term}?.querySelector(".xterm-screen")`, "màn hình terminal");
  await t.type("echo mot-dong > tu-terminal.txt");
  await enter();
  await until(`${sum}.includes("+3")`, 10000, "lệnh terminal đổi tệp").catch(() => undefined);
  ok((await ev(sum)).includes("+3"), "lệnh trong Terminal chạy xong: bảng tự hiện +3", await ev(sum));
  const n2 = statuses().length;
  await sleep(4000);
  ok(statuses().length === n2, "ngồi yên thì không hỏi git đều đều", statuses().length - n2);
  await click(PANE_CLOSE, "đóng Terminal");
  await overview("đóng Tổng quan"); await sleep(300);
  const n3 = statuses().length;
  await overview("mở lại Tổng quan");
  ok(await ev(`${sum}.includes("+3")`), "mở lại: số cũ hiện ngay, không qua Đang tải", await ev(sum));
  await sleep(1500);
  ok(statuses().length === n3 + 1, "mở bảng thì đọc lại git đúng một lần", statuses().length - n3);
  await overview("đóng Tổng quan của repo");
  await ev(`(${JSON.stringify(model0)} === null ? localStorage.removeItem(${JSON.stringify(modelKey)})
    : localStorage.setItem(${JSON.stringify(modelKey)}, ${JSON.stringify(model0)}), 1)`);
  await t.size(1440, 900); await sleep(400);

  console.log("— khung soạn / chạy thử code block, Auto-Fix");
  // Phiên có sẵn một câu trả lời chứa khối HTML lỗi (máy giả lập không viết HTML theo yêu cầu).
  const sid = Date.now();
  const html = "<button id=\"b\">Bấm</button>\n<script>khongCoHamNay()</script>";
  await ev(`(() => {
    const s = { nodes: [{ id: 1, parent: 0, user: "demo html", atts: [], done: true, mode: "code", time: ${sid},
      ai: "Đây là demo:\\n\\n\`\`\`html\\n" + ${JSON.stringify(html)} + "\\n\`\`\`\\n" }], sel: {}, ws: true };
    localStorage.setItem("u:${uid}:codeS:${sid}", JSON.stringify(s));
    const k = "u:${uid}:p:codeList", l = JSON.parse(localStorage.getItem(k) ?? "[]");
    l.unshift({ id: ${sid}, title: "Demo HTML", upd: Date.now() });
    localStorage.setItem(k, JSON.stringify(l)); return 1; })()`);
  // Qua trang trống rồi mở: đổi riêng phần # trên cùng trang không tải lại dữ liệu phiên vừa ghi.
  await P("Page.navigate", { url: "about:blank" });
  await sleep(300);
  await P("Page.navigate", { url: `${B}/code#s=${sid}` });
  await until(`!!document.querySelector(".cs-split")`, 30000, "trang Levitate");
  await until(`document.querySelectorAll(".cs-turn").length === 1`, 30000, "phiên demo");
  // Trang vừa mở còn dồn chỗ trong vài phần mười giây (phông chữ, Prism): bấm ngay thì trượt khỏi nút.
  const RUN = `document.querySelector('.cs-turn [data-cb] button[title="Chạy thử"]')`;
  await until(`(async () => { const y = () => ${RUN}?.getBoundingClientRect().top, a = y();
    await new Promise((r) => setTimeout(r, 400)); return !!a && a === y(); })()`, 15000, "trang đứng yên");
  await click(RUN, "Chạy thử");
  await until(`!!${tid("artifact-view")} && !!${tid("sidecar-iframe")}`, 10000, "khung chạy thử");
  ok(await ev(`${tid("cs-art-run")}.getAttribute("aria-selected") === "true"`), "Chạy thử mở thẳng thẻ Xem trước");
  await until(`!!${tid("cs-autofix")}`, 10000, "thanh Auto-Fix");
  ok((await ev(`${tid("cs-autofix")}.textContent`)).includes("khongCoHamNay"), "thanh Auto-Fix ghi lỗi chạy",
    await ev(`${tid("cs-autofix")}.textContent`));
  await shot("autofix");
  await click(tid("cs-art-code"), "thẻ Mã");
  const AV = '[data-testid="artifact-view"]';
  await until(`!!document.querySelector('${AV} .monaco-editor, ${AV} .cs-art-b')`, 20000, "trình soạn mã");
  await click(tid("cs-art-run"), "thẻ Xem trước");
  const a0 = count("POST", /^\/api\/agent$/);
  await click(`${tid("cs-autofix")}.querySelector("button")`, "Auto-Fix");
  const fx = await waitReq("POST", /^\/api\/agent$/, a0 + 1, 20000, "lượt Auto-Fix");
  const body = JSON.stringify(fx.body);
  ok(body.includes("khongCoHamNay") && body.includes("chạy bị lỗi"), "Auto-Fix gửi lỗi và code cho agent",
    body.slice(0, 300));
  await until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 90000, "lượt Auto-Fix xong");
  const bubble = await ev(`[...document.querySelectorAll('[data-testid="user-message-bubble"]')].at(-1)?.textContent`);
  ok(/Auto-Fix/.test(bubble) && !bubble.includes("Code hiện tại"), "bong bóng chỉ ghi Auto-Fix, lời nhờ sửa ẩn",
    bubble);

  console.log("— menu của phiên: đổi tên, xóa");
  const row = `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
    .find((r) => r.textContent.includes("Demo HTML"))`;
  const [rx, ry] = await at(row, "hàng phiên demo");
  await t.hover(rx, ry); await sleep(200);
  await click(`${row}.querySelector('[data-testid="cs-row-menu-button"]')`, "menu của phiên");
  await until(`!!${tid("context-menu-popup")}`, 5000, "menu");
  await shot("row-menu");
  // Hàng ở gần mép trên: menu mở xuống, thấy đủ bốn mục; khung bên phải đang mở mà các nút dưới ô soạn không đè nhau.
  ok(await ev(`[...${tid("context-menu-popup")}.querySelectorAll('[role="menuitem"]')].every((e) => {
    const r = e.getBoundingClientRect(), m = ${tid("context-menu-popup")}.getBoundingClientRect();
    return r.top >= m.top - 1 && r.bottom <= m.bottom + 1 && r.top >= 0 && r.bottom <= innerHeight; })`),
    "menu của phiên hiện đủ bốn mục");
  const lap = await ev(`(() => {
    const ids = ["model-selector-trigger", "cs-mode-trigger", "permissions-selector-trigger"];
    const rs = ids.map((k) => document.querySelector('[data-testid="' + k + '"]').getBoundingClientRect());
    return rs.slice(1).map((r, i) => Math.round(rs[i].right - r.left)); })()`);
  ok(lap.every((d) => d <= 0), "nút model, chế độ, quyền không đè nhau khi khung bên phải mở", lap);
  await click(tid("cs-row-rename"), "Đổi tên");
  await until(`!!${tid("cs-ask-input")}`, 5000, "hộp đổi tên");
  ok((await ev(`${tid("cs-ask-input")}.value`)) === "Demo HTML", "hộp đổi tên điền sẵn tên cũ");
  await ev(`${tid("cs-ask-input")}.select(), 1`);
  await t.type("Phiên đã đổi tên");
  await enter(); await sleep(400);
  ok(await ev(`[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
    .some((r) => r.textContent.includes("Phiên đã đổi tên"))`), "đổi tên phiên ở thanh bên");
  const row2 = `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
    .find((r) => r.textContent.includes("Phiên đã đổi tên"))`;
  const [r2x, r2y] = await at(row2, "hàng đã đổi tên");
  await t.hover(r2x, r2y); await sleep(200);
  await click(`${row2}.querySelector('[data-testid="cs-row-menu-button"]')`, "menu của phiên");
  await click(tid("cs-row-delete"), "Xóa");
  await until(`!!${tid("cs-row-delete-ok")}`, 5000, "hỏi lại trước khi xóa");
  ok(await ev(`!!${row2}`), "chưa xóa khi chưa xác nhận");
  await shot("delete-confirm");
  await click(tid("cs-row-delete-ok"), "xác nhận xóa");
  await sleep(500);
  ok(await ev(`!${row2}`), "xác nhận thì phiên rời thanh bên");

  console.log("— hộp thoại Cài đặt của chủ nhà");
  // Nút Cài đặt ở thanh bên mở hộp thoại Cài đặt của chủ nhà (Prism gắn thẻ cài đặt của nó vào mục Giao diện).
  await click(tid("settings-button"), "Cài đặt");
  const dlg = `document.querySelector('[role="dialog"][aria-modal="true"]')`;
  await until(`!!${dlg}?.querySelector('[data-testid="settings-nav-item-Appearance"]')`, 10000, "hộp thoại Cài đặt");
  ok(await ev(`!!document.querySelector('[role="dialog"] div.p-6 > h2[data-prism-anchor="appearance"]')`),
    "mục Giao diện mang mốc của Prism");
  await esc();
  await until(`!${dlg}`, 5000, "Esc đóng hộp thoại");

  // Các mục của Synchro trong hộp thoại này (đọc / ghi, kiểm kê lớp Dock, phông trình soạn):
  // tests/ui/levitate-settings.mjs.

  console.log("— Hướng dẫn và Cài đặt từ menu ⋮, địa chỉ cũ");
  await click(tid("cs-more-button"), "menu ⋮");
  await click(tid("cs-guide-item"), "Hướng dẫn");
  await until(`!!${tid("cs-guide")}`, 5000, "Hướng dẫn từ menu ⋮");
  const gtabs = await ev(`document.querySelectorAll('[data-testid^="cs-guide-"][role="tab"]').length`);
  ok(gtabs === 7, "Hướng dẫn có 7 mục", gtabs);
  for (const k of ["modes", "cmd", "keys", "run", "ctx", "safe"]) {
    await click(tid("cs-guide-" + k), "mục " + k);
    ok((await ev(`document.querySelector('[data-testid="cs-guide"] [role="tabpanel"]').innerText.length`)) > 40,
      "mục hướng dẫn có nội dung: " + k);
  }
  await shot("guide");
  await esc(); await sleep(300);
  ok(!(await has('[data-testid="cs-guide"]')), "Esc đóng Hướng dẫn");
  await P("Page.navigate", { url: `${B}/#s=Synchro%20Code` });
  await until(`location.pathname === "/code" && location.hash === "#settings"`, 30000, "chuyển sang Cài đặt Levitate");
  await until(`!!${dlg}`, 20000, "hộp thoại Cài đặt mở");
  ok(true, "địa chỉ cũ #s=Synchro Code mở hộp thoại Cài đặt của Levitate");
  await esc(); await sleep(300);
  ok(!(await ev(`!!${dlg}`)) && !(await ev(`location.hash`)).startsWith("#settings"), "Esc đóng Cài đặt");
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
  ok(!csp.length, "CSP của /code không chặn tính năng nào của Levitate", csp);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  await api("PATCH", "/api/code/prefs", { suggest: prefs0?.prefs?.suggest ?? prefs0?.suggest ?? true })
    .catch((e) => console.log("không trả lại cài đặt:", e.message));
  t.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
