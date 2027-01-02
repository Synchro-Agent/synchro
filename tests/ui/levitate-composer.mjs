// Ô soạn của không gian Levitate (/code) trên giao diện thật với dev:mock: gợi ý ở màn phiên mới, nút + (tải tệp, log
// lỗi), dán nhiều dòng thành thẻ kèm gợi ý, dán khóa bí mật thì che trước khi gửi, lệnh / và @, chế độ làm việc /
// nghiêm ngặt vào đúng yêu cầu gửi máy chủ, nhắn thêm khi agent đang làm (↵ ghép vào lượt, ⌘↵ gửi sau, không bao giờ
// dừng), Dừng gọi đúng một lần, phiên đang chạy ở nơi khác thì tin vào hàng chờ, bảng lệnh ⌘K, bảng ngữ cảnh / mức
// dùng, làm gọn phiên. Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-composer.mjs (mặc định cổng
// 3200).
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-composer`;
mkdirSync(SHOTS, { recursive: true });
// Tài khoản riêng: hạn mức 5 giờ của tài khoản quản trị dùng chung hay hết sau vài bộ kiểm.
const user = await tempUser(B, "lvcomposer", { verified: true }), { cookie } = user;
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : JSON.stringify(body),
});
await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
const t = await openChrome({
  base: B, port: Number(process.env.CDP_PORT ?? 9371), name: "levitate-composer", shots: SHOTS,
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
const CMD = 4; // modifiers: Meta
const key = (k, code, kc, mods = 0) => t.key(k, code, kc, mods);
const enter = (mods = 0) => key("Enter", "Enter", 13, mods);
const esc = () => key("Escape", "Escape", 27);
const editor = tid("cs-editor");
const text = () => ev(`${editor}.innerText.replace(/\\n$/, "")`);
const clearBox = async () => { await ev(`(() => { const e = ${editor}; e.textContent = "";
  e.dispatchEvent(new InputEvent("input", { bubbles: true })); return 1; })()`); };
const typeBox = async (s) => { await click(editor, "ô soạn"); await t.type(s); await sleep(250); };
const toast = () => ev(`[...document.querySelectorAll(".cs-toast")].map((e) => e.textContent).join(" | ")`);
const paste = (s) => ev(`(() => { const e = ${editor}; e.focus(); const d = new DataTransfer();
  d.setData("text/plain", ${JSON.stringify(s)});
  e.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return 1; })()`);
const steps = (a) => `Làm theo các bước #seq=${JSON.stringify(a)}`;
const longRun = (s) => steps([{ tool: "bash", args: { command: `sleep ${s}`, description: "Chờ" } }]);
const idle = () => until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 90000, "lượt xong");
const busy = () => until(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy");
// Khung hội thoại mang mã GUID Prism đọc (shared/prismid.ts): 12 chữ số hex cuối là mã phiên.
const sidNow = () => ev(`(() => { const id = document.querySelector('[data-testid="conversation-view"]')?.dataset
  .cascadeId; return id ? String(parseInt(id.slice(-12), 16)) : null; })()`);

// Ghi lại mọi yêu cầu /api/agent của trang (thân yêu cầu, phương thức) từ sự kiện mạng của Chrome, để kiểm tra máy
// chủ nhận đúng.
const sentReqs = [];
t.on("Network.requestWillBeSent", (p) => {
  const u = new URL(p.request.url);
  if (!u.pathname.startsWith("/api/agent")) return;
  let body = null;
  try { body = p.request.postData ? JSON.parse(p.request.postData) : null; }
  // Thân không phải JSON (không có ở /api/agent hiện nay): giữ nguyên chữ để thông báo lỗi của bài thử còn đọc được.
  catch (e) { body = String(p.request.postData); void e; }
  sentReqs.push({ u: u.pathname, m: p.request.method, body });
});
// Trả lời thay cho /api/scrape khi bài thử đang cần (addDoc).
let onScrape = null;
t.on("Fetch.requestPaused", (p) => { if (p.request.url.includes("/api/scrape")) void onScrape?.(p); });
const reqs = async (m, path) => sentReqs.filter((r) => r.m === m && r.u === path);
const countReq = (m, path) => sentReqs.filter((r) => r.m === m && r.u === path).length;
const waitReq = async (m, path, n, ms, what) => {
  const t0 = Date.now();
  while (countReq(m, path) < n) {
    if (Date.now() - t0 > ms) throw new Error("timeout: " + what);
    await sleep(150);
  }
};
const lastTurn = async () => (await reqs("POST", "/api/agent")).at(-1)?.body ?? null;
// Gửi rồi chờ yêu cầu lượt mới thật sự đi (trang tải tệp lên xong rồi mới gọi /api/agent).
const sendTurn = async (act) => {
  const n = countReq("POST", "/api/agent");
  await act();
  await waitReq("POST", "/api/agent", n + 1, 30000, "yêu cầu lượt mới");
  return lastTurn();
};

try {
  await t.size(1440, 900);
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${editor}`, 60000, "ô soạn của Levitate");
  await sleep(800);

  console.log("— màn phiên mới");
  const cards = await ev(`document.querySelectorAll('[data-testid="cs-suggest-card"].agy-tip-card').length`);
  ok(cards === 3, "ba thẻ gợi ý", cards);
  await click(`document.querySelectorAll('[data-testid="cs-suggest-card"]')[1]`, "thẻ gợi ý");
  ok((await text()) === "Tạo demo html có nút bấm để chạy thử", "bấm thẻ thì điền sẵn câu, chưa gửi", await text());
  ok(!(await reqs("POST", "/api/agent")).length, "chưa gửi gì");
  await clearBox();
  const foot = await ev(`(() => { const f = document.querySelector('[data-testid="input-box-bottom-toolbar"]');
    const first = f.children[0]; return { plus: !!first.querySelector(':scope > button[aria-haspopup="menu"]'),
    ids: ["model-selector-trigger", "cs-mode-trigger", "permissions-selector-trigger", "cs-ctx-button",
      "cs-usage-button", "cs-more-button", "send-button"]
      .filter((x) => !f.querySelector('[data-testid="' + x + '"]')) };
  })()`);
  ok(foot.plus && !foot.ids.length, "thanh dưới: nút + ở ô đầu, model, chế độ, quyền, ngữ cảnh, mức dùng, ⋮, gửi",
    foot);
  // Thu dần ô soạn như khi mở khung bên, với tên model dài: tên chế độ và quyền hiện trọn hoặc ẩn hẳn, tên model
  // không bị cắt. Thanh nhường chỗ theo bậc (hai vòng số đo, tên chế độ, rồi mới tới tên quyền),
  // nên thu tới cỡ điện thoại; tên quyền ở lại khi còn chỗ. Chế độ Tự động không ghi tên, nên đo với một chế độ khác.
  const squeezed = await ev(`(async () => {
    const c = document.querySelector(".surface-composer-card"), label = c.querySelector(".cs-mtrig-l");
    const mode = c.querySelector('[data-testid="cs-mode-trigger"]'), had = mode.dataset.mode;
    mode.dataset.mode = "code";
    const name = label.firstChild, was = name.data, effort = label.querySelector("span"), bad = [], shown = [];
    // Tên kèm mức nỗ lực, đổi tạm trên trang: model đang chọn của tài khoản thử có thể khác nhau giữa các lần chạy.
    name.data = "Claude Fable 5.1 Medium"; if (effort) effort.style.display = "none";
    for (let w = 660; w >= 320; w -= 10) {
      c.style.width = w + "px"; await new Promise((r) => setTimeout(r, 60));
      const seen = [...c.querySelectorAll(".cs-foot-l .cs-chip > span, .cs-foot-r .cs-chip > .cs-chip-t")]
        .filter((e) => e.getClientRects().length);
      shown.push(seen.filter((e) => e.matches(".cs-chip-t")).length);
      for (const e of seen) if (e.scrollWidth > e.clientWidth + 1) bad.push([w, e.textContent, e.clientWidth]);
    }
    c.style.width = ""; mode.dataset.mode = had; name.data = was; if (effort) effort.style.display = ""; return { bad, wide: shown[0], narrow: shown.at(-1) }; })()`);
  ok(!squeezed.bad.length && squeezed.wide === 2 && squeezed.narrow < squeezed.wide,
    "ô soạn hẹp dần: không nút nào ở thanh dưới bị cắt tên", squeezed);
  await shot("home");

  console.log("— nút +");
  await click(tid("cs-plus-button"));
  const plus = await ev(`[...document.querySelectorAll('[data-testid="context-menu-popup"] [role="menuitem"]')]
    .map((e) => e.textContent.trim())`);
  ok(["Tải tệp lên", "thư mục", ".zip", "log lỗi"].every((x, i) => plus[i]?.includes(x)) && plus.includes("Skill"),
    "menu + có tải tệp, thư mục, .zip, log lỗi, rồi tới phần của Synchro", plus);
  await shot("plus-menu");
  await esc(); await sleep(200);
  ok(!(await has('[data-testid="context-menu-popup"]')), "Esc đóng menu +");
  await click(tid("cs-usage-button"));
  await until(`!!document.querySelector('[data-testid="agy-stats-popup"]')`, 5000, "bảng mức dùng");
  await sleep(800);
  await shot("usage-popup");
  await esc(); await sleep(200);
  ok(!(await has('[data-testid="agy-stats-popup"]')), "Esc đóng bảng mức dùng");
  await click(tid("cs-plus-button"));
  await click(tid("cs-upload"));
  await until(`!!${tid("cs-upload-zone")}`, 5000, "hộp tải lên");
  const file = `${SHOTS}/ghi-chu.ts`;
  writeFileSync(file, "export function cong(a: number, b: number) {\n  return a + b;\n}\n");
  const { root } = await P("DOM.getDocument", { depth: -1, pierce: true });
  const { nodeId } = await P("DOM.querySelector", { nodeId: root.nodeId,
    selector: '[data-testid="cs-upload-zone"] input[type="file"][multiple]' });
  await P("DOM.setFileInputFiles", { nodeId, files: [file] });
  await until(`!!document.querySelector('[data-testid="input-attachment"]')`, 15000, "thẻ tệp");
  ok(!(await has('[role="dialog"].cs-dialog')), "chọn tệp xong thì hộp tải lên đóng");
  await until(`!document.querySelector('[data-testid="input-attachment"][data-state="uploading"]')`, 30000, "tải xong");
  ok((await ev(`document.querySelector('[data-testid="input-attachment"]').textContent`)).includes("ghi-chu.ts"),
    "thẻ tệp mang tên tệp");
  await shot("attach-chip");

  console.log("— dán");
  const trace = "TypeError: boom\n"
    + Array.from({ length: 20 }, (_, i) => `    at f${i} (src/a.ts:${i + 1}:3)`).join("\n");
  await paste(trace);
  await until(`!!document.querySelector('[data-testid="attached-context-pill"][data-kind="error"]')`, 5000, "thẻ log");
  ok((await text()) === "", "đoạn dán dài không vào ô soạn");
  const pills = await ev(`document.querySelectorAll('[data-testid="cs-paste-actions"] button').length`);
  ok(pills >= 2, "thẻ dán có gợi ý hành động", pills);
  await shot("paste-card");
  await paste("dùng khóa sk-abcdefghijklmnopqrstuv1234 cho api");
  await sleep(300);
  ok(/Đã bảo vệ 1 thông tin/.test(await toast()), "dán khóa bí mật: báo số thông tin đã che", await toast());
  ok((await text()).includes("<REDACTED_KEY_") && !(await text()).includes("sk-abc"), "ô soạn giữ bản đã che",
    await text());
  const b1 = await sendTurn(() => click(tid("send-button"), "gửi"));
  const sent = JSON.stringify(b1?.messages ?? []);
  ok(!sent.includes("sk-abcdefghijklmnopqrstuv1234") && sent.includes("<REDACTED_KEY_"), "máy chủ nhận bản đã che",
    JSON.stringify(sentReqs).slice(0, 1500));
  ok(sent.includes("TypeError: boom") && b1?.files?.some((f) => f.name === "ghi-chu.ts"),
    "lượt gửi kèm log lỗi và tệp đã tải", JSON.stringify(b1?.files));
  ok(!(await has('[data-testid="input-attachment"]')) && !(await has('[data-testid="attached-context-pill"]')),
    "gửi xong thì bỏ đính kèm khỏi ô soạn");
  await idle();
  const sid = await sidNow();
  ok(!!sid, "phiên mới đã có mã", sid);
  // Trong hội thoại Prism chèn cụm số đo cạnh tên model: tên vẫn phải đọc được trọn (mức nỗ lực theo sau cắt được), nút
  // quyền vẫn nói bằng chữ "Hỏi trước" hay "Tự động".
  await until(`!!document.querySelector("#ag-prism-pulse-bar")?.offsetWidth`, 20000, "cụm số đo của Prism");
  // Lượt vừa rồi dùng trình duyệt nên khung của nó tự mở; ở đây đo ô soạn khi có cả chiều rộng.
  if (await has('[data-testid="cs-pane-close"]')) await click(tid("cs-pane-close"));
  for (const w of [1440, 1024, 900, 768]) {
    await t.size(w, 900); await sleep(900);
    const m = await ev(`(async () => {
      const name = document.querySelector(".cs-mtrig-n").firstChild, was = name.data;
      const perm = document.querySelector('[data-testid="permissions-selector-trigger"] .cs-chip-t');
      const mode = perm.firstChild, had = mode.data;
      name.data = "Claude Haiku 5.5"; mode.data = "Hỏi trước"; await new Promise((r) => setTimeout(r, 60));
      const cut = (e) => e.offsetWidth ? e.scrollWidth - e.clientWidth : "ẩn";
      const out = [...document.querySelectorAll(".cs-foot-r > *")].at(-1).getBoundingClientRect().right
        - document.querySelector(".surface-composer-card").getBoundingClientRect().right;
      const r = { name: cut(name.parentElement), perm: cut(perm), out };
      name.data = was; mode.data = had; return r; })()`);
    ok(m.name <= 1 && m.out <= 0, `${w}px: tên model đọc được cạnh cụm số đo`, m);
    ok(m.perm <= 1, `${w}px: nút quyền nói bằng chữ`, m);
  }
  await t.size(1440, 900); await sleep(600);

  console.log("— lệnh / và @");
  await typeBox("/re");
  const sl = await ev(`[...document.querySelectorAll('[data-testid="slash-command-menu"] [role="option"] b')]
    .map((e) => e.textContent)`);
  // Skill quản trị viên chia sẻ có chữ "re" trong tên cũng hiện, nhưng phải đứng sau lệnh.
  ok(sl.slice(0, 2).join() === "/review,/refactor" && !sl.slice(2).some((x) => x.startsWith("/")),
    "gõ /re gợi ý /review, /refactor trước, skill đứng sau", sl);
  await shot("slash-menu");
  await key("Tab", "Tab", 9);
  await sleep(200);
  ok((await text()).trim() === "/review", "Tab chèn lệnh", await text());
  await t.type("hàm cong");
  const br = await sendTurn(() => enter());
  ok(String(br?.system).includes("Review code"), "lệnh /review vào lời dặn của lượt");
  await idle();
  await typeBox("xem @");
  await until(`!!document.querySelector('[data-testid="slash-command-menu"][aria-label]')`, 5000, "menu @");
  const mg = await ev(`[...document.querySelectorAll('[data-testid="slash-command-menu"] [data-group]')]
    .map((e) => e.dataset.group)`);
  ok(mg.includes("File") && mg.includes("Codebase") && mg.includes("Docs"), "@ gợi ý tệp, codebase, tài liệu", mg);
  await shot("mention-menu");
  await esc(); await clearBox();
  // Liên kết không đọc được: phải nói rõ, vì người dùng sẽ tưởng agent đã có nội dung tài liệu.
  const addDoc = async (code, body) => {
    await P("Fetch.enable", { patterns: [{ urlPattern: "*/api/scrape*", requestStage: "Request" }] });
    const answer = (p) => P("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: code,
      responseHeaders: [{ name: "content-type", value: "application/json" }],
      body: Buffer.from(JSON.stringify(body)).toString("base64") })
      .catch((e) => console.log("không trả lời thay được:", e.message));
    onScrape = answer;
    await typeBox("@");
    await until(`!!document.querySelector('[data-group="Docs"] [role="option"]')`, 5000, "mục tài liệu");
    await click(`document.querySelector('[data-group="Docs"] [role="option"]')`, "Tài liệu");
    await until(`!!document.querySelector("#cs-cmd input")`, 5000, "ô dán liên kết");
    await t.type(`docs.example.com/${code}`); await enter();
    await until(`!document.querySelector("#cs-cmd")`, 10000, "thêm tài liệu xong"); await sleep(300);
    onScrape = null; await P("Fetch.disable"); await clearBox();
    return toast();
  };
  const bad = await addDoc(502, { error: "không đọc được" });
  ok(bad.includes("chỉ lưu liên kết") && !bad.includes("Đã thêm tài liệu"), "liên kết không đọc được: báo đúng", bad);
  const good = await addDoc(200, { text: "Nội dung tài liệu" });
  ok(good.includes("Đã thêm tài liệu"), "liên kết đọc được: báo đã thêm", good);

  console.log("— chế độ, nghiêm ngặt");
  await click(tid("cs-mode-trigger"));
  await click(tid("cs-mode-plan"), "chế độ Plan");
  ok((await ev(`${tid("cs-mode-trigger")}.dataset.mode`)) === "plan", "nút chế độ hiện Plan");
  await typeBox("viết hàm trừ");
  const b2 = await sendTurn(() => enter(CMD));
  ok(b2?.mode === "plan", "chế độ vào yêu cầu gửi máy chủ", b2?.mode);
  ok(String(b2?.system).includes("CHỈ trả về code block"), "⌘↵ khi rảnh: chế độ nghiêm ngặt vào lời dặn");
  await idle();

  console.log("— nhắn thêm khi agent đang làm");
  await click(tid("cs-mode-trigger"));
  await click(tid("cs-mode-code"), "chế độ Code");
  await typeBox(longRun(8));
  await sendTurn(() => enter()); await busy();
  await sleep(800);
  const del0 = (await reqs("DELETE", "/api/agent")).length;
  await typeBox("nhớ thêm chú thích");
  await enter();
  await waitReq("POST", "/api/agent/steer", 1, 5000, "gọi /api/agent/steer");
  ok((await reqs("POST", "/api/agent/steer"))[0]?.body?.text === "nhớ thêm chú thích", "↵ ghép tin vào việc đang làm");
  ok((await reqs("DELETE", "/api/agent")).length === del0 && (await has('[data-testid="input-cancel-button"]')),
    "nhắn thêm không dừng lượt");
  await typeBox("sau đó viết README");
  await enter(CMD);
  await until(`!!document.querySelector('[data-testid="queued-messages-card"] [data-mode="later"]')`, 5000, "thẻ chờ");
  ok((await ev(`document.querySelector('[data-testid="queued-messages-card"]').textContent`)).includes("Gửi sau"),
    "⌘↵ khi đang làm: tin vào thẻ gửi sau");
  // Tin chờ phải còn thấy và bỏ được: qua hết hiệu ứng xuất hiện, hàng vẫn hiện rõ và nút bỏ nhận cú bấm.
  await sleep(600);
  const row = await ev(`(() => {
    const r = document.querySelector('[data-testid="queued-messages-card"] [data-mode="later"]');
    const x = r?.querySelector("button"); if (!r || !x) return null; const b = x.getBoundingClientRect();
    const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return { op: +getComputedStyle(r).opacity, pe: getComputedStyle(r).pointerEvents, hit: !!hit && x.contains(hit) };
  })()`);
  ok(row && row.op > 0.9 && row.pe !== "none" && row.hit, "tin chờ hiện rõ, nút bỏ tin bấm được", row);
  const end = await ev(`(() => { const s = document.querySelector('[data-testid="autoscroll-viewport"]');
    return s ? s.scrollHeight - s.clientHeight - s.scrollTop : null; })()`);
  ok(end !== null && end < 2, "thẻ chờ đẩy khung thấp đi thì hội thoại vẫn đứng ở cuối", end);
  await shot("queued-card");
  // Tin ghép chưa kịp vào lượt cũng thành tin gửi sau (đi trước); tin README phải thành một lượt mới.
  const readme = () => sentReqs.some((r) => r.m === "POST" && r.u === "/api/agent"
    && JSON.stringify(r.body?.messages?.at(-1) ?? "").includes("sau đó viết README"));
  for (const t0 = Date.now(); !readme() && Date.now() - t0 < 150000;) await sleep(300);
  ok(readme(), "tin gửi sau thành lượt mới", JSON.stringify(sentReqs.map((r) => r.body?.messages?.at(-1)?.content
    ?? r.body?.text)).slice(-600));
  await until(`!document.querySelector('[data-testid="queued-messages-card"]')`, 120000, "hết tin chờ");
  await idle();

  console.log("— máy chủ không nhận tin nhắn thêm; đính kèm khi đang làm");
  // Máy chủ trả queued:false (lượt vừa xong ở máy chủ, mất mạng…): tin thành gửi sau, không bao giờ thành lệnh dừng.
  await P("Fetch.enable", { patterns: [{ urlPattern: "*/api/agent/steer*", requestStage: "Request" }] });
  const refuse = (p) => P("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200,
    responseHeaders: [{ name: "content-type", value: "application/json" }],
    body: Buffer.from(JSON.stringify({ queued: false })).toString("base64") })
    .catch((e) => console.log("không trả lời thay được:", e.message));
  t.on("Fetch.requestPaused", (p) => { if (p.request.url.includes("/api/agent/steer")) void refuse(p); });
  await typeBox(longRun(8));
  await sendTurn(() => enter()); await busy();
  await sleep(800);
  const del1 = (await reqs("DELETE", "/api/agent")).length;
  await typeBox("thêm kiểm tra rỗng");
  await enter();
  await until(`!!document.querySelector('[data-testid="queued-messages-card"] [data-mode="later"]')`, 8000,
    "tin bị từ chối thành gửi sau");
  ok((await reqs("DELETE", "/api/agent")).length === del1 && (await has('[data-testid="input-cancel-button"]')),
    "máy chủ không nhận: tin thành gửi sau, lượt vẫn chạy");
  await P("Fetch.disable");
  // Đoạn dán dài khi đang làm: không ghép được vào bước đang chạy nên cả tin và đính kèm vào hàng gửi sau.
  await paste(trace);
  await until(`!!document.querySelector('[data-testid="attached-context-pill"][data-kind="error"]')`, 5000, "thẻ log");
  await typeBox("xem log này");
  await enter();
  await until(`document.querySelectorAll('[data-testid="queued-messages-card"] [data-mode="later"]').length === 2`,
    5000, "tin có đính kèm vào hàng chờ");
  ok(!(await has('[data-testid="attached-context-pill"]')) && (await text()) === "",
    "đính kèm khi đang làm: rời ô soạn vào hàng chờ, không mất");
  ok((await reqs("DELETE", "/api/agent")).length === del1, "tin có đính kèm không dừng lượt");
  const withLog = () => sentReqs.some((r) => r.m === "POST" && r.u === "/api/agent"
    && JSON.stringify(r.body?.messages?.at(-1) ?? "").includes("TypeError: boom")
    && JSON.stringify(r.body?.messages?.at(-1) ?? "").includes("xem log này"));
  for (const t0 = Date.now(); !withLog() && Date.now() - t0 < 180000;) await sleep(300);
  ok(withLog(), "tin chờ có đính kèm gửi thành lượt mới kèm log");
  await until(`!document.querySelector('[data-testid="queued-messages-card"]')`, 180000, "hết tin chờ");
  await idle();

  console.log("— Dừng");
  await typeBox(longRun(20));
  await sendTurn(() => enter()); await busy();
  await sleep(1200);
  const d0 = (await reqs("DELETE", "/api/agent")).length;
  await click(tid("input-cancel-button"), "Dừng");
  await until(`!!${tid("send-button")}`, 10000, "dừng xong");
  await sleep(800);
  ok((await reqs("DELETE", "/api/agent")).length - d0 === 1, "Dừng gọi dừng ở máy chủ đúng một lần");

  console.log("— phiên đang chạy ở nơi khác");
  const other = new AbortController();
  // Lượt vừa dừng có thể chưa đóng hẳn ở máy chủ: thử lại tới khi máy chủ nhận lượt mới.
  let run;
  for (let i = 0; i < 30; i++) {
    run = await fetch(`${B}/api/agent`, { method: "POST", signal: other.signal,
      headers: { "content-type": "application/json", origin: B, cookie },
      body: JSON.stringify({ sid, model: "auto", messages: [{ role: "user", content: longRun(10) }], skills: false,
        perm: { mode: "auto", allow: [] } }) });
    if (run.status !== 409) break;
    await sleep(1000);
  }
  ok(run.ok, "lượt chạy từ nơi khác đã bắt đầu", run.status);
  await sleep(800);
  await typeBox("tin từ tab này");
  await enter();
  await until(`[...document.querySelectorAll(".cs-toast")].some((e) => e.textContent.includes("đang chạy ở tab"))`,
    15000, "báo phiên đang chạy nơi khác");
  ok(await has('[data-testid="queued-messages-card"]'), "tin của người dùng vào hàng chờ");
  ok(await has('[data-testid="input-cancel-button"]'), "trang nối vào lượt đang chạy (bấm được Dừng)");
  await shot("already-running");
  other.abort();
  await until(`!document.querySelector('[data-testid="queued-messages-card"]')`, 120000, "tin chờ đã gửi");
  await idle();
  const tail = await ev(`[...document.querySelectorAll(".cs-turn")].at(-1).innerText`);
  ok(tail.includes("tin từ tab này") && !tail.includes("đang có một lượt chạy"),
    "lượt kia xong thì tin chờ thành lượt mới, không báo lỗi", tail.slice(0, 300));

  console.log("— bảng lệnh, ngữ cảnh, mức dùng, làm gọn");
  await click(editor);
  await key("k", "KeyK", 75, CMD);
  await until(`!!document.querySelector(".agy-fastpick")`, 5000, "bảng lệnh");
  await t.type("Debug");
  await sleep(200);
  await shot("palette");
  await enter();
  await sleep(300);
  ok(!(await has(".agy-fastpick")) && (await ev(`${tid("cs-mode-trigger")}.dataset.mode`)) === "debug",
    "⌘K chạy lệnh đổi chế độ");
  // Cụm số đo của Prism đang hiện: hai vòng nhường chỗ cho tên model và thành hai dòng trong menu ⋮.
  const ring = async (btn, item) => {
    if (await ev(`!!${tid(btn)}?.offsetWidth`)) { await click(tid(btn)); return; }
    await click(tid("cs-more-button")); await sleep(200);
    await click(tid(item), "dòng trong menu ⋮");
  };
  await ring("cs-ctx-button", "cs-ctx-item");
  await sleep(200);
  ok(await has('[data-testid="agy-context-popup"]'), "mở bảng ngữ cảnh");
  await shot("context-popup");
  await esc(); await sleep(200);
  ok(!(await has('[data-testid="agy-context-popup"]')), "Esc đóng bảng ngữ cảnh");
  await ring("cs-usage-button", "cs-usage-item");
  await until(`!!document.querySelector('[data-testid="agy-stats-popup"]')`, 5000, "bảng mức dùng");
  await sleep(800);
  await shot("usage-popup");
  await esc(); await sleep(200);
  ok(!(await has('[data-testid="agy-stats-popup"]')), "Esc đóng bảng mức dùng");
  // Cụm số đo đã có mức dùng nên vòng mức dùng nhường chỗ; bảng đầy đủ vẫn mở được từ bảng chọn model.
  ok(!(await ev(`${tid("cs-usage-button")}.offsetWidth`)), "vòng mức dùng nhường chỗ cho tên model");
  await click(tid("model-selector-trigger"));
  await t.hover(...(await at(tid("model-selector-view-usage"), "Xem mức dùng")));
  await until(`!!document.querySelector(".cs-musage")?.offsetWidth`, 5000, "mức dùng trong bảng model");
  await shot("usage-in-models");
  await esc(); await esc(); await sleep(200);
  const turns0 = await ev(`document.querySelectorAll(".cs-turn").length`);
  await click(tid("cs-more-button"));
  await shot("more-menu");
  await click(`[...document.querySelectorAll('[data-testid="context-menu-popup"] [role="menuitem"]')]
    .find((e) => e.textContent.includes("Làm gọn phiên"))`, "Làm gọn phiên");
  await sleep(600);
  const turns1 = await ev(`document.querySelectorAll(".cs-turn").length`);
  ok(turns0 > 1 && turns1 === turns0 + 1, "làm gọn thêm một lượt tóm tắt, các lượt cũ còn nguyên", [turns0, turns1]);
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
