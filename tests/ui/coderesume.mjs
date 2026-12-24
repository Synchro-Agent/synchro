// Không gian Levitate (/code) trên giao diện thật: rời phiên giữa lượt rồi quay lại và tải lại trang giữa lượt không
// mất lượt, nút Dừng dừng ở máy chủ, workspace không dùng được thì nói rõ và để người dùng chọn, tìm phiên ở thanh bên,
// nút của code block theo tiếng Anh. Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/coderesume.mjs
import { mkdirSync } from "node:fs";
import os from "node:os";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
// Hàng model của bảng chọn model trong ô soạn Code (hàng nhóm mức suy luận, mang data-key của model).
const MODEL_ROW = '[data-testid="model-selector-effort-group-row"]';

const B = process.env.SYNCHRO_URL ?? process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/coderesume`;
mkdirSync(SHOTS, { recursive: true });
const { cookie } = await login(B);
const api = async (method, p, body) => {
  const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, cookie },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9361), name: "coderesume", shots: SHOTS });
const { P, ev, shot } = t;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};
const until = async (expr, ms = 30000, what = expr) => {
  if (!(await t.until(expr, ms))) throw new Error("timeout: " + what);
};
const click = async (expr, what = expr) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("not found: " + what);
  await t.click(r[0], r[1]); await sleep(200);
};
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const editor = tid("cs-editor");
const turns = `document.querySelectorAll(".cs-turn")`;
const lastTurn = `[...${turns}].at(-1)`;
const running = `!!${tid("input-cancel-button")}`;
const idle = () => until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 60000, "lượt xong");
const steps = (a) => `Làm theo các bước #seq=${JSON.stringify(a)}`;
const sendMsg = async (text) => {
  await click(editor, "ô soạn"); await t.type(text); await sleep(200);
  await t.key("Enter", "Enter", 13);
};
const sidNow = () => ev(`Number(/^#s=(\\d+)$/.exec(location.hash)?.[1] ?? 0) || null`);
// Tên phiên viết hoa chữ đầu của câu người dùng gõ: so không phân biệt hoa thường.
const row = (title) => `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
  .find((r) => r.textContent.toLowerCase().includes(${JSON.stringify(title.toLowerCase())}))`;

try {
  await t.size(1440, 900);
  // Cờ __wsOff: /api/ws báo workspace đang khởi động lại; đếm lời gọi trả lời suông (không workspace).
  await P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch; window.__llm = 0;
    window.fetch = (u, o) => { const s = String(u);
      if (localStorage.getItem("__wsOff") && s === "/api/ws" && !o?.method) return Promise.resolve(new Response(
        JSON.stringify({ available: false, reason: "Workspace đang khởi động lại." }),
        { status: 200, headers: { "content-type": "application/json" } }));
      if (s.startsWith("/api/llm") || s.startsWith("/api/runs")) window.__llm++;
      return f(u, o); }; })()` });
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${editor}`, 60000, "ô soạn của Levitate");
  await until(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace giả lập");
  await sleep(800);

  // Chế độ Code: máy giả lập chạy đúng các bước #seq (chế độ Tự động trả lời mẫu theo giai đoạn).
  await click(tid("cs-mode-trigger"), "nút chế độ");
  await click(tid("cs-mode-code"), "chế độ Code");
  await sleep(300);
  // Kịch bản công cụ (#seq) chỉ có ở API Anthropic giả lập: chọn hẳn một model Claude thay cho Tự động.
  await click(tid("model-selector-trigger"), "bộ chọn model");
  await until(`!!document.querySelector('${MODEL_ROW}[data-key^="anthropic/"]')`, 15000,
    "danh sách model");
  const claude = await ev(`[...document.querySelectorAll('${MODEL_ROW}[data-key^="anthropic/"]')]
    .find((e) => e.getAttribute("aria-disabled") !== "true")?.dataset.key`);
  await click(`document.querySelector('${MODEL_ROW}[data-key="${claude}"]')`, "chọn Claude");
  // Chọn hàng chưa chọn thì Prism đổi model mà giữ bảng mở (như chủ nhà gốc): đóng bảng trước bước sau.
  await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  await sleep(300);

  console.log("1. Rời phiên giữa lượt rồi quay lại");
  await sendMsg(steps([{ tool: "bash", args: { command: "sleep 6 && echo xong > a.txt", description: "Chờ rồi ghi" } }]));
  await until(running, 15000, "lượt đang chạy");
  const id = await sidNow();
  ok(!!id, "biết mã phiên", id);
  await sleep(1200);
  await click(tid("new-conversation-button"), "Phiên mới");
  await sleep(1000);
  ok((await ev(`location.hash`)) === "", "đang ở màn phiên mới");
  await click(`${row("Làm theo các bước")}`, "phiên đang chạy");
  await until(`${turns}.length >= 1`, 15000, "phiên quay lại");
  ok(await t.until(running, 6000), "quay lại: vẫn thấy lượt đang chạy, có nút Dừng");
  await shot("back");
  await idle();
  ok(await ev(`!${lastTurn}.querySelector(".cs-stopped")`), "lượt chạy hết, không bị coi là đã dừng");

  console.log("2. Tải lại trang giữa lượt");
  await sendMsg(steps([{ tool: "bash", args: { command: "sleep 6 && echo xong > b.txt", description: "Chờ lần hai" } }]));
  await until(running, 15000, "lượt hai đang chạy");
  await sleep(1500);
  await P("Page.reload", {});
  await until(`${turns}.length >= 2`, 30000, "phiên mở lại");
  ok(await t.until(running, 15000), "tải lại: lượt vẫn ở trong phiên, đang chạy tiếp");
  await idle();
  ok(await ev(`!${lastTurn}.querySelector(".cs-stopped")`), "tải lại: lượt chạy hết, có kết quả",
    await ev(`${lastTurn}.innerText.slice(0, 300)`));

  console.log("3. Nút Dừng dừng ở máy chủ");
  await sendMsg(steps([{ tool: "bash", args: { command: "sleep 8", description: "Chờ lâu" } }]));
  await until(`(${lastTurn}?.innerText ?? "").includes("Chờ lâu")`, 15000, "bước công cụ");
  await click(tid("input-cancel-button"), "Dừng");
  await until(`!!${lastTurn}?.querySelector(".cs-stopped")`, 10000, "giao diện báo đã dừng");
  ok(true, "giao diện báo đã dừng, giữ phần đã viết");
  const t0 = Date.now();
  for (;;) {
    const j = (await api("GET", `/api/agent?sid=${id}&json=1`)).j;
    if (!j?.running || Date.now() - t0 > 15000) { ok(!j?.running, "máy chủ đã dừng lượt", j); break; }
    await sleep(300);
  }

  console.log("4. Workspace không dùng được");
  await ev(`localStorage.setItem("__wsOff", "1"), 1`);
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${editor}`, 60000, "ô soạn");
  await sleep(800);
  await sendMsg("sửa bug trong repo của tôi");
  await until(`!!document.querySelector(".cs-wswait")`, 10000, "lời báo workspace");
  ok(await ev(`document.querySelector(".cs-wswait").innerText.includes("Workspace đang khởi động lại.")`),
    "nói rõ lý do ngay trong luồng");
  ok(await ev(`window.__llm === 0`), "không tự gửi sang trả lời suông");
  await shot("wswait");
  await click(tid("cs-ws-skip"), "Trả lời không cần workspace");
  await until(`!!document.querySelector(".cs-note")`, 10000, "nhãn không workspace");
  await idle();
  ok(await ev(`window.__llm >= 1 && !document.querySelector(".cs-wswait")`), "trả lời không cần workspace: có nhãn rõ",
    await ev(`window.__llm`));
  await shot("nows");
  await sendMsg("sửa tiếp đi");
  await until(`document.querySelectorAll(".cs-note").length >= 2`, 10000, "nhãn lần hai");
  ok(await ev(`!document.querySelector(".cs-wswait")`), "cùng phiên không hỏi lại, vẫn có nhãn");
  await idle();
  await ev(`localStorage.removeItem("__wsOff"), 1`);

  console.log("5. Tìm phiên ở thanh bên");
  await click(tid("sidebar-search-button"), "Tìm phiên");
  await until(`!!document.querySelector(".cs-search")`, 5000, "ô tìm phiên");
  await t.type("sửa bug trong repo"); await sleep(400);
  ok(await ev(`!!${row("sửa bug trong repo")}`), "gõ tên: thấy phiên");
  await click(row("sửa bug trong repo"), "phiên tìm được");
  await until(`${turns}.length >= 2`, 10000, "mở đúng phiên");
  ok(true, "chọn kết quả thì mở đúng phiên");

  console.log("6. Tiếng Anh");
  await ev(`localStorage.setItem("p:uilang", '"en"'), 1`);
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${editor}`, 60000, "ô soạn tiếng Anh");
  await until(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace bật");
  await sleep(800);
  await sendMsg("write a python function greet");
  await until(`!!${lastTurn}?.querySelector("[data-cb]")`, 30000, "code block");
  await idle();
  const tools = await ev(`[...${lastTurn}.querySelectorAll("[data-cb] .cb-tools button")]
    .map((b) => (b.title || b.textContent || "").trim()).join(" | ")`);
  ok(!/Mở|Sao chép|Chạy thử/.test(tools), "nút khối mã không còn tiếng Việt", tools);
  await shot("english");
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  await ev(`localStorage.setItem("p:uilang", '"vi"'), localStorage.removeItem("__wsOff"), 1`)
    .catch((e) => console.log("không trả lại ngôn ngữ:", e.message));
  t.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
