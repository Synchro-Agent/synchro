// Kiểm thử hành vi bảng chọn model của Levitate (/code) với thanh mức suy luận của Prism chạy nguyên văn, theo các ca
// của upstream: effort-slider-cascading-menu (thanh tự gắn khi bảng mở, nhãn mức đầy đủ, đổi mức), model-selector-panel
// (khung kính và bảng cùng 368px) và periodic-picker (thứ tự ảnh biểu tượng / huy hiệu / nhãn / mũi tên ở nút chọn).
// Thêm các hàng chủ nhà có: nhãn mức của từng hàng do Prism tô màu, menu con mức suy luận bị Prism chặn khi thanh đã
// sẵn sàng, hàng Orchestra mở menu con trưởng nhóm, Xem mức dùng mở menu con số liệu, hàng gói với nút Nâng cấp.
//
// Chạy trên Synchro giả lập (làn 2): node tests/prism-host/model-menu.mjs   (SYNCHRO_URL mặc định localhost:3300)
// Thoát 1 nếu có mục hỏng.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../prism-ref/lib.mjs";
import { settlePrism } from "../prism-ref/states.mjs";

const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const q = (tid) => `document.querySelector('[data-testid="${tid}"]')`;
const PANEL = q("model-selector-panel"), TRIGGER = q("model-selector-trigger");
const ROW = (key) => `document.querySelector('[data-testid="model-selector-effort-group-row"][data-key="${key}"]')`;
const VALUE = `document.querySelector('.ces-ag-effort-value')?.textContent.trim()`;
const SLIDER = `document.querySelector('.ces-root')`;

let failed = 0;
const ok = (cond, what, info) => {
  console.log(`${cond ? "đạt " : "HỎNG"}  ${what}${cond ? "" : `  ${JSON.stringify(info)?.slice(0, 400)}`}`);
  if (!cond) failed += 1;
};

async function login() {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ email: "admin@synchro.test", password: "synchro-mock-123" }) });
  const sess = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="));
  if (!sess) throw new Error("không đăng nhập được tài khoản giả lập (" + r.status + ")");
  return sess.split(";")[0].slice("synchro_session=".length);
}

const home = mkdtempSync(path.join(os.tmpdir(), "levitate-model-menu-"));
const chrome = await openChrome({ home, profile: path.join(home, "prof"), log: path.join(home, "chrome.log") });
try {
  const t = await chrome.newTab();
  await t.P("Page.enable"); await t.P("Runtime.enable");
  const errors = [];
  t.on("Runtime.exceptionThrown", (p) => errors.push(p.exceptionDetails?.exception?.description ?? "lỗi trang"));
  await t.size(1440, 900);
  await t.P("Network.setCookie", { name: "synchro_session", value: await login(), url: BASE });
  await t.navigate(BASE + "/code", `!!${q("cs-editor")}`, 180000);
  ok(await settlePrism(t, 90000), "Prism gắn vào /code");
  await sleep(3000);

  const center = (expr) => t.ev(`(() => { const e = ${expr}; if (!e) return null;
    e.scrollIntoView({ block: 'nearest' });
    const b = e.getBoundingClientRect(); return [b.x + Math.min(40, b.width / 2), b.y + b.height / 2]; })()`);
  const click = async (expr, what) => {
    const c = await center(expr);
    if (!c) throw new Error("không thấy " + what);
    await t.click(c[0], c[1]);
  };
  const hover = async (expr) => {
    const c = await center(expr);
    if (c) await t.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: c[0], y: c[1] });
  };
  const away = () => t.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
  const esc = () => t.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  const openMenu = async () => {
    if (!(await t.ev(`!!${PANEL}`))) await click(TRIGGER, "nút chọn model");
    return Boolean(await t.until(`!!document.querySelector('.ces-ag-section .ces-root')`, 15000));
  };

  // Điểm xuất phát cố định: lựa chọn model lưu theo tài khoản, nên chọn Grok 4.7 (hàng thường) trước khi đo.
  await openMenu();
  if (!(await t.ev(`${TRIGGER}.getAttribute('data-model-label')`)).startsWith("Grok 4.7")) {
    await click(ROW("xai/grok-4.7"), "hàng Grok 4.7");
    await sleep(800);
  }
  await esc(); await sleep(400);
  // Bảng mở: thanh của Prism tự gắn ngay sau danh sách hàng (phần tử con đầu của model-selector-panel). Số đo lấy
  // theo bố cục, không theo khung đang phóng to dần khi bảng hiện.
  ok(await openMenu(), "thanh mức suy luận tự gắn khi bảng mở");
  ok(await t.ev(`${PANEL}.firstElementChild.nextElementSibling?.classList.contains('ces-ag-section')`),
    "thanh nằm ngay sau danh sách hàng, trước chân bảng");
  const box = await t.ev(`(() => { const p = ${PANEL}, o = p.closest('.agy-overlay');
    return [o.offsetWidth, o.scrollWidth <= o.clientWidth + 1]; })()`);
  ok(box[0] === 368 && box[1], "khung kính 368px như Prism đặt, không tràn ngang", box);

  // Mỗi hàng model: ảnh biểu tượng 14px (hoặc ô trống cùng cỡ), tên, nhãn mức ngay sau tên do Prism viết và tô màu.
  const rows = await t.ev(`[...document.querySelectorAll('[data-testid="model-selector-effort-group-row"]')]
    .map((r) => {
    const name = r.querySelector('[data-testid="model-selector-effort-group"]'), eff = name?.nextElementSibling;
    const icon = r.querySelector('[data-icon]');
    return { key: r.dataset.key, base: r.dataset.modelBase === name?.textContent, icon: icon?.offsetWidth,
      eff: eff?.textContent.trim(), weight: eff && getComputedStyle(eff).fontWeight, inline: !!eff?.style.color }; })`);
  ok(rows.length > 4, "bảng có các hàng model", rows.length);
  ok(rows.every((r) => r.base && r.icon === 14), "mỗi hàng có tên model và ô biểu tượng 14px", rows.slice(0, 3));
  ok(["anthropic/", "google/", "xai/"].every((v) => rows.some((r) => r.key.startsWith(v))),
    "có hàng của Claude, Gemini và Grok", rows.map((r) => r.key));
  ok(rows.every((r) => r.eff && r.weight === "600" && r.inline), "nhãn mức của từng hàng do Prism viết và tô màu",
    rows.slice(0, 3));

  // Bấm một hàng chưa chọn: đổi model, bảng vẫn mở, thanh theo các mức của model mới (Gemini: Thấp / Trung bình / Cao).
  await click(ROW("google/gemini-4-argon"), "hàng Gemini 4 Argon");
  await sleep(1200);
  ok(await t.ev(`!!${PANEL}`), "bấm hàng model khác thì bảng vẫn mở");
  const picked = await t.ev(`[${TRIGGER}.getAttribute('data-model-label'), ${SLIDER}.getAttribute('aria-valuemax'),
    ${VALUE}, ${ROW("google/gemini-4-argon")}.getAttribute('data-ces-model-selected')]`);
  ok(picked[0].startsWith("Gemini 4 Argon") && picked[1] === "2" && picked[2] === "Trung bình" && picked[3] === "true",
    "đổi sang Gemini 4 Argon: thanh có ba mức, đang ở Trung bình, hàng được đánh dấu chọn", picked);

  // Thứ tự con của nút chọn (periodic-picker): [ảnh biểu tượng, huy hiệu (nếu có), nhãn, mũi tên]. Chỉ tính phần tử
  // đang hiện: nút còn một biểu tượng riêng cho màn hẹp, ẩn ở cỡ này.
  const kids = await t.ev(`[...${TRIGGER}.children].filter((e) => e.getClientRects().length)
    .map((e) => e.matches('[data-testid="model-selector-icon"]') ? 'icon'
    : e.classList.contains('ag-pp-mini-keycap') ? 'badge' : e.tagName === 'svg' ? 'chevron'
    : e.classList.contains('min-w-0') ? 'label' : e.tagName)`);
  ok(kids[0] === "icon" && kids.at(-1) === "chevron" && kids.at(-2) === "label"
    && kids.slice(1, -2).every((k) => k === "badge"), "nút chọn: biểu tượng, huy hiệu, nhãn, mũi tên", kids);

  // Đẩy thanh lên mức cao nhất: khung thanh sáng viền tím (data-ces-max), nút chọn ghi mức mới.
  await t.ev(`${SLIDER}.focus()`);
  for (let i = 0; i < 4; i++) { await t.key("ArrowRight", "ArrowRight", 39); await sleep(250); }
  await sleep(800);
  const top = await t.ev(`[document.querySelector('.ces-ag-effort-row')?.getAttribute('data-ces-max'), ${VALUE},
    ${TRIGGER}.textContent, getComputedStyle(document.querySelector('.ces-ag-effort-row')).boxShadow]`);
  ok(top[0] === "true" && top[1] === "Cao" && top[2].includes("Cao") && top[3] !== "none",
    "mức cao nhất: khung thanh có viền sáng, nút chọn ghi Cao", top);

  // Rê chuột lên hàng khác: Prism chặn menu con mức suy luận của chủ nhà (thanh đã thay nó).
  await hover(ROW("google/gemini-3.8-flash"));
  await sleep(900);
  const nested = await t.ev(`[...document.querySelectorAll('[data-nested][role="menu"]')]
    .filter((m) => m.querySelector('[data-testid="model-selector-effort-option"]'))
    .filter((m) => { const r = m.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length`);
  ok(nested === 0, "menu con mức suy luận của chủ nhà không hiện khi thanh đã sẵn sàng", nested);
  await away(); await sleep(500);

  // Hàng Orchestra: rê chuột mở menu con trưởng nhóm (Prism không chặn menu con này).
  await hover(q("model-selector-orchestrator"));
  const l2 = await t.until(`(() => { const r = ${q("model-selector-orchestrator")};
    const id = r?.getAttribute('aria-controls');
    const m = id && document.getElementById(id); if (!m) return false; const b = m.getBoundingClientRect();
    return b.width > 0 && m.querySelectorAll('[data-testid="orchestrator-picker-row"]').length; })()`, 5000);
  ok(Number(l2) >= 2, "Orchestra mở menu con các trưởng nhóm", l2);
  const tag = await t.ev(`${q("model-selector-orchestrator")}.querySelector('.cs-mtag')?.textContent.trim()`);
  ok(tag === "Mới", "hàng Orchestra mang thẻ Mới", tag);
  await click(`document.querySelector('[data-testid="orchestrator-picker-row"]')`, "trưởng nhóm đầu");
  await sleep(800);
  const team = await t.ev(`${TRIGGER}.getAttribute('data-model-label')`);
  ok(team.startsWith("Orchestra "), "chọn trưởng nhóm thì nút chọn ghi Orchestra", team);
  await away(); await sleep(300);

  // Chân bảng: Xem mức dùng mở menu con số liệu; hàng gói có tên gói và nút Nâng cấp.
  await openMenu();
  await hover(q("model-selector-view-usage"));
  const use = await t.until(`(() => { const id = ${q("model-selector-view-usage")}.getAttribute('aria-controls');
    const m = id && document.getElementById(id); return m && m.getBoundingClientRect().width > 0
      && m.querySelectorAll('.cs-muse').length; })()`, 8000);
  ok(Number(use) >= 1, "Xem mức dùng mở menu con số liệu mức dùng", use);
  const plan = await t.ev(`[${q("model-selector-plan-name")}?.textContent.trim(),
    ${q("model-selector-plan-footer")}?.querySelector('.cs-mplan-b')?.textContent.trim()]`);
  ok(Boolean(plan[0]) && plan[1] === "Nâng cấp", "hàng gói có tên gói và nút Nâng cấp", plan);
  await away();

  // Chọn lại một hàng thường thì tắt Orchestra.
  await click(ROW("google/gemini-4-argon"), "hàng Gemini 4 Argon");
  await sleep(800);
  const back = await t.ev(`${TRIGGER}.getAttribute('data-model-label')`);
  ok(back.startsWith("Gemini 4 Argon"), "chọn hàng model thường thì thôi Orchestra", back);
  await esc();
  ok(errors.length === 0, "trang không ném lỗi", errors.slice(0, 3));
} finally {
  await chrome.close();
  rmSync(home, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
