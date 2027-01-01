// Mọi trạng thái của Levitate mà tests/ui/levitate-fit.mjs đo. Một cảnh (SCENES) là một lần mở trang; các trạng thái
// trong cảnh mở lần lượt bằng thao tác người dùng (bấm, phím) rồi đóng lại. opts.scope: chỉ đo bên trong phần tử này
// (menu, hộp thoại), vì phần nền phía sau đã được đo ở trạng thái gốc của cảnh. only: chỉ có ở bề rộng đó.
import { sleep, waitFor } from "../../lib/cdp.mjs";
import { tempUser } from "../../lib/tempuser.mjs";
import { sampleSessions } from "./sessions.mjs";

const J = JSON.stringify;
const q = (sel) => `document.querySelector(${J(sel)})`;
const tid = (id) => q(`[data-testid="${id}"]`);
const EDITOR = tid("cs-editor");
const API = "(window.__agPrism || window.__agClaudeStyle)";
const PRISM = `!!${API} && !!window.__agPrismDock && document.documentElement.getAttribute("data-ag-cs-style") === "1"`;
const NARROW = 860;
const narrow = (w) => w <= NARROW;
const wide = (w) => w > NARROW;
const seq = (a, more = "") => `Làm theo các bước ${more}#seq=${J(a)}`;
const POP = "[data-radix-popper-content-wrapper]";
const DLG = '[role="dialog"][aria-modal="true"]';

/** Dữ liệu và công cụ thao tác cho một trình duyệt: phiên mẫu của tài khoản tạm, hai lượt đang chạy thật. */
export async function seed({ t, u, B, later }) {
  const must = async (expr, what, ms = 30000) => {
    if (!(await t.until(expr, ms))) throw new Error("hết giờ chờ " + what);
  };
  const at = async (expr) => t.ev(`(() => { const e = ${expr}; if (!e) return null;
    e.scrollIntoView({ block: "nearest", inline: "nearest" });
    const b = e.getBoundingClientRect(); return b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
  const click = async (expr, what = expr) => {
    const p = await waitFor(() => at(expr), 8000);
    if (!p) throw new Error("không thấy để bấm " + what);
    await t.click(p[0], p[1]);
    await sleep(120);
  };
  const park = () => t.hover(2, 2);
  const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(200); };
  let who = "";
  const goto = async (hash = "", ready = "", as = u) => {
    await t.P("Page.navigate", { url: "about:blank" });
    if (who !== as.uid) {
      await t.P("Network.setCookie", { name: "synchro_session", value: as.cookie.split("=")[1], url: B });
      who = as.uid;
    }
    await t.P("Page.navigate", { url: `${B}/code${hash}` });
    await must(`!!${EDITOR}`, "ô soạn", 180000);
    // Ngày đầu tài khoản mới, daemon Prism khởi động riêng cho tài khoản: lâu hơn các lần sau.
    await must(PRISM, "Prism gắn vào trang", 120000);
    if (ready) await must(ready, "nội dung trang", 60000);
    // Thẻ thống kê của Prism vẽ khung xám trong lúc hỏi daemon; đo khi dòng chú thích cuối thẻ đã hiện.
    const card = `${q(".ag-cs-home-tabs")}?.parentElement?.parentElement`;
    if (!hash) await t.until(`/Chỉ đếm/.test(${card}?.textContent ?? "")`, 8000);
    await park();
    await sleep(900);
  };
  const type = async (text) => { await click(EDITOR, "ô soạn"); await t.type(text); await sleep(250); };
  const clear = () => t.ev(`(() => { const e = ${EDITOR}; e.textContent = "";
    e.dispatchEvent(new InputEvent("input", { bubbles: true })); return 1; })()`);
  const paste = (text) => t.ev(`(() => { const e = ${EDITOR}; e.focus(); const d = new DataTransfer();
    d.setData("text/plain", ${J(text)});
    e.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return 1;
      })()`);
  const theme = async (name) => { await t.theme(name); ctx.themeNow = name; };
  let fresh = null;
  /** Tài khoản chưa xác minh email (chỉ để mở dải nhắc), tạo khi cần và xóa khi xong. */
  const newcomer = async () => {
    if (!fresh) { fresh = await tempUser(B, "levitate-fit-new", { name: "Minh Anh" }); later(() => fresh.remove()); }
    return fresh;
  };
  const ctx = { t, u, B, newcomer, must, click, park, esc, goto, type, clear, paste, theme, sid: {}, themeNow: "dark" };

  await t.P("Emulation.setLocaleOverride", { locale: "vi-VN" });
  // Phiên mẫu cần Đồng bộ phiên bật để máy chủ nhận.
  await u.api("PATCH", "/api/code/prefs", { sync: true, allowBypass: true, permMode: "auto" });
  for (const s of sampleSessions(Date.now())) {
    const { nodes, key, state, archived, ...head } = s;
    const r = await u.api("PUT", "/api/code/sessions", { ...head, data: { nodes, sel: {}, ws: true } });
    if (r.s !== 200) throw new Error(`không ghi được phiên mẫu ${key}: ${r.s} ${J(r.j)}`);
    if (state || archived) await u.api("PATCH", "/api/code/sessions", { id: s.id, state, archived });
    ctx.sid[key] = s.id;
  }
  await t.P("Page.bringToFront");
  await t.P("Emulation.setFocusEmulationEnabled", { enabled: true });
  await t.size(1440, 900);
  // Huy hiệu của Next dev không thuộc giao diện.
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded", () => {
    const s = document.createElement("style"); s.textContent = "nextjs-portal{display:none!important}";
    document.head.append(s); });` });
  await goto("", `document.querySelectorAll('[data-testid="conversation-row-sidebar"]').length >= 4`);
  // Nhánh git của phiên chỉ nằm ở trình duyệt (workspace báo): ghi cho một hàng để đo hàng hai dòng.
  await t.ev(`(() => { const k = ${J(`u:${u.uid}:p:codeList`)}, l = JSON.parse(localStorage.getItem(k) ?? "[]");
    localStorage.setItem(k, JSON.stringify(l.map((x) => (x.id === ${ctx.sid.rich}
      ? { ...x, branch: "sua/phien-dang-nhap" } : x)))); return 1; })()`);
  return ctx;
}

/** Chọn chế độ Code và một model Claude: kịch bản #seq chỉ có ở API Anthropic giả lập. */
async function codeMode(c) {
  await c.click(tid("cs-mode-trigger"), "nút chế độ");
  await c.click(tid("cs-mode-code"), "chế độ Code");
  const row = '[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]:not([aria-disabled="true"])';
  await c.click(tid("model-selector-trigger"), "nút model");
  await c.click(q(row), "model Claude");
  await sleep(300);
  await c.t.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
  await sleep(300);
}
/** Lượt đang chạy thật; các cỡ sau mở lại đúng phiên đó và nối vào lượt. Lệnh chạy quá giờ của máy chủ thì lượt tự kết
 *  thúc, khi đó gửi lượt mới. */
async function liveRun(c, key, steps, ready, perm) {
  if (c.sid[key]) {
    await c.goto(`#s=${c.sid[key]}`);
    if (await c.t.until(ready, 15000)) return;
    console.log(`  lượt mẫu ${key} đã kết thúc, gửi lượt mới`);
  }
  await c.goto();
  await codeMode(c);
  if (perm) {
    await c.click(tid("permissions-selector-trigger"), "nút quyền");
    await c.click(q(`[data-testid^="permissions-preset-option-${perm}"]`), "quyền " + perm);
    await sleep(300);
  }
  await c.type(seq(steps));
  await c.t.key("Enter", "Enter", 13);
  await c.must(ready, "lượt đang chạy", 60000);
  c.sid[key] = Number(/#s=(\d+)/.exec(await c.t.ev("location.hash"))?.[1]);
  await c.u.api("PATCH", "/api/code/sessions", { id: c.sid[key], title: key === "ask" ? "Dọn thư mục build"
    : "Chạy bộ kiểm thử dài" });
}

// Chỗ hẹp thì vài nút lui vào một menu: đầu khung vào ⋮, chip dưới ô soạn vào một chip gộp, hai vòng số đo vào ⋮ của ô
// soạn. Trình duyệt và Tổng quan luôn nằm trong ⋮.
const HEAD = "cs-head-more", MORE = "cs-more-button", ONE = "cs-context-one";
const MOVED = {
  "cs-pane-terminal": [HEAD, "cs-head-terminal"], "cs-pane-files": [HEAD, "cs-head-files"],
  "cs-pane-browser": [HEAD, "cs-head-browser"], "toggle-overview-panel": [HEAD, "cs-head-overview"],
  "project-header": [ONE, "project-header"], "cs-ctx-button": [MORE, "cs-ctx-item"],
  "cs-usage-button": [MORE, "cs-usage-item"],
};
/** Bấm một nút như người dùng: thấy nút thì bấm thẳng, nút đang ẩn thì đi qua menu chứa nó. */
const press = async (c, id, what = id) => {
  const to = MOVED[id];
  if (!to || await c.t.ev(`!!${tid(id)}?.offsetWidth`)) { await c.click(tid(id), what); return; }
  await c.click(tid(to[0]), "menu chứa " + what);
  await c.must(`!!${tid(to[1])}?.offsetWidth`, "mục " + what);
  await c.click(tid(to[1]), what);
};
/** Mở menu bằng một nút rồi chỉ đo menu. */
const menu = (id, btn, more = {}) => ({ id, open: async (c) => {
  await press(c, btn); await c.must(`!!${q(more.scope ?? POP)}`, "menu"); await c.park();
}, close: (c) => c.esc(), opts: { scope: more.scope ?? POP }, ...more.extra });
const openSide = async (c, w) => {
  if (narrow(w) && !(await c.t.ev(`!!${q(".cs-split[data-drawer]")}`))) await c.click(tid("cs-open-side"),
    "mở thanh bên");
  await sleep(250);
};
const shutSide = async (c, w) => {
  if (narrow(w)) await c.t.ev(`${q(".cs-scrim")}?.click(), 1`);
  await sleep(250);
};
const SIDE = { scope: ".cs-side" };
const shutPane = async (c) => {
  if (await c.t.ev(`!!${tid("cs-pane-close")}`)) await c.click(tid("cs-pane-close"), "đóng khung");
  await sleep(300);
};
// Màn hẹp: khung phủ kín hội thoại nên chỉ đo khung, không đo phần nằm khuất phía sau.
const overPane = (w) => (narrow(w) ? { scope: '[data-testid="cs-pane"]' } : {});
const pane = (id, btn, ready, more = {}) => ({ id, open: async (c) => {
  await press(c, btn); await c.must(ready, "khung " + id, 45000); await c.park(); await sleep(500);
}, close: shutPane, opts: overPane, ...more });
const lastRow = `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
  .find((r) => r.textContent.includes("Đăng nhập bằng khóa"))`;
const rowMenu = async (c, w) => {
  await openSide(c, w);
  const p = await c.t.ev(`(() => { const b = ${lastRow}.getBoundingClientRect();
    return [b.x + 40, b.y + b.height / 2]; })()`);
  await c.t.hover(p[0], p[1]); await sleep(200);
  await c.click(`${lastRow}.querySelector('[data-testid="cs-row-menu-button"]')`, "menu của phiên");
  await c.must(`!!${tid("cs-row-rename")}`, "menu của phiên");
};
const palette = async (c) => { await c.click(EDITOR, "ô soạn"); await c.t.key("k", "KeyK", 75, 4);
  await c.must(`!!${q(".cs-pal-list")}`, "bảng lệnh"); };
const scrollTo = (y) => (c) =>
  c.t.ev(`(() => { const e = ${q(".cs-scroll")}; e.scrollTop = ${y}; return e.scrollTop; })()`);
const runDemo = async (c) => {
  await c.click(`[...document.querySelectorAll('.cs-turn [data-cb] button[title="Chạy thử"]')].at(-1)`, "Chạy thử");
  await c.must(`!!${tid("cs-autofix")}`, "thanh Auto-Fix", 60000); await c.park();
};
const DOCK = { scope: '[data-testid="ag-prism-dock-host"]' };
const openDock = async (c) => { await c.t.ev("document.activeElement?.blur?.()"); await c.t.key("P", "KeyP", 80, 1 | 8);
  await c.must("!!window.__agPrismDock.getState().open", "Dock"); await sleep(1500); };
const shutDock = (c) => c.t.ev("window.__agPrismDock.close({ immediate: true })");
const pinDock = async (c, to) => {
  await c.click(`${q(DOCK.scope)}.shadowRoot.querySelector('[data-dock-action="pin"]')`, "ghim Dock");
  await c.must(`window.__agPrismDock.getState().layout === "${to}"`, "Dock " + to); await c.park(); await sleep(1200);
};
const TERM = `[...document.querySelectorAll(".tp-term")].find((e) => e.style.display !== "none")`;
const TABS = ["sessions", "perm", "browser", "github", "editor", "run"];

/** Lượt đã xong gập thành một dòng: mở dòng đó ra để thấy thẻ nhóm, tệp đã đổi và danh sách việc. */
const unfold = async (c) => {
  if (!(await c.t.ev(`!!${tid("cs-team")}`))) await c.click(tid("cs-fold-line"), "dòng gọn của lượt");
  await c.must(`!!${tid("cs-team")}`, "thẻ nhóm");
};

export const SCENES = [
  { name: "home", open: (c) => c.goto(), states: [
    { id: "home" },
    { id: "home-long-draft", open: (c) =>
      c.type("Viết hàm đọc tệp cấu hình.\n" + "Mỗi môi trường một tệp riêng, ".repeat(9)),
      close: (c) => c.clear() },
    { id: "side-closed", only: wide, open: (c) => c.click(tid("sidebar-toggle"), "thu thanh bên"),
      close: (c) => c.click(tid("cs-open-side"), "mở thanh bên") },
    { id: "side", open: openSide, close: shutSide, opts: SIDE },
    { id: "side-search", open: async (c, w) => { await openSide(c, w);
      await c.click(tid("sidebar-search-button"), "tìm phiên"); await c.t.type("khóa"); },
    close: async (c, w) => { await c.click(tid("sidebar-search-button"), "đóng tìm phiên"); await shutSide(c, w); },
    opts: SIDE },
    { id: "side-search-empty", open: async (c, w) => { await openSide(c, w);
      await c.click(tid("sidebar-search-button"), "tìm phiên"); await c.t.type("zzz"); },
    close: async (c, w) => { await c.click(tid("sidebar-search-button"), "đóng tìm phiên"); await shutSide(c, w); },
    opts: SIDE },
    { id: "side-archived", open: async (c, w) => { await openSide(c, w);
      await c.click(q(".cs-side-foot .cs-foot-btn[aria-pressed]"), "đã lưu trữ"); await c.park(); },
    close: async (c, w) => { await c.click(q(".cs-side-foot .cs-foot-btn[aria-pressed]"), "phiên đang dùng");
      await shutSide(c, w); }, opts: SIDE },
    { id: "row-menu", open: rowMenu, close: async (c, w) => { await c.esc(); await shutSide(c, w); },
      opts: { scope: POP } },
    { id: "row-hover", only: wide, open: async (c) => { const p = await c.t.ev(`(() => { const b = ${lastRow}
      .getBoundingClientRect(); return [b.x + 40, b.y + b.height / 2]; })()`); await c.t.hover(p[0], p[1]); },
    close: (c) => c.park(), opts: SIDE },
    { id: "row-rename", open: async (c, w) => { await rowMenu(c, w); await c.click(tid("cs-row-rename"), "đổi tên");
      await c.must(`!!${tid("cs-ask-input")}`, "hộp đổi tên"); },
    close: async (c, w) => { await c.esc(); await shutSide(c, w); }, opts: { scope: DLG + ",.cs-dialog" } },
    { id: "row-delete", open: async (c, w) => { await rowMenu(c, w); await c.click(tid("cs-row-delete"), "xóa");
      await c.must(`!!${tid("cs-row-delete-ok")}`, "hộp xóa"); },
    close: async (c, w) => { await c.esc(); await shutSide(c, w); }, opts: { scope: DLG + ",.cs-dialog" } },
    menu("plus-menu", "cs-plus-button"),
    menu("mode-menu", "cs-mode-trigger"),
    menu("model-menu", "model-selector-trigger", { scope: ".cs-overlay" }),
    // Menu con mức suy luận và trưởng nhóm không có ở đây: Prism ẩn chúng và thay bằng thanh trượt trong bảng model.
    { id: "model-menu-end", open: async (c) => { await c.click(tid("model-selector-trigger"), "nút model");
      await c.must(`!!${tid("model-selector-panel")}`, "bảng model");
      await c.t.ev(`(() => { const e = ${q(".cs-mlist")}; e.scrollTop = e.scrollHeight; return 1; })()`);
      await c.park();
      await sleep(600); }, close: (c) => c.esc(), opts: { scope: ".cs-overlay" } },
    menu("perm-menu", "permissions-selector-trigger"),
    menu("context-popup", "cs-ctx-button"),
    menu("usage-popup", "cs-usage-button"),
    menu("more-menu", "cs-more-button"),
    { id: "rules-menu", open: async (c) => { await c.click(tid("cs-more-button"), "⋮");
      await c.click(tid("cs-rules-item"), "luật dự án"); await c.must(`!!${tid("context-menu-submenu-popup")}`, "luật");
        },
    close: (c) => c.esc(), opts: { scope: POP } },
    { id: "slash-menu", open: async (c) => { await c.type("/"); await c.must(`!!${tid("slash-command-menu")}`,
      "menu /"); },
      close: async (c) => { await c.esc(); await c.clear(); }, opts: { scope: '[data-testid="slash-command-menu"]' } },
    { id: "mention-menu", open: async (c) => { await c.type("xem @");
      await c.must(`!!${tid("slash-command-menu")}`, "menu @"); },
    close: async (c) => { await c.esc(); await c.clear(); }, opts: { scope: '[data-testid="slash-command-menu"]' } },
    { id: "palette", open: palette, close: (c) => c.esc(), opts: { scope: ".cs-veil" } },
    { id: "upload", open: async (c) => { await c.click(tid("cs-plus-button"), "+"); await c.click(tid("cs-upload"),
      "tải tệp");
      await c.must(`!!${tid("cs-upload-zone")}`, "hộp tải lên"); }, close: (c) => c.esc(),
    opts: { scope: ".cs-dialog" } },
    { id: "attach-paste", fresh: true, open: async (c) => {
      await c.paste("TypeError: khong doc duoc\n" + Array.from({ length: 20 }, (_, i) =>
        `  at f${i} (src/a.ts:${i})`).join("\n"));
      await c.must(`!!${tid("attached-context-pill")}`, "thẻ log"); await c.park(); } },
  ] },
  { name: "conv", open: (c) => c.goto(`#s=${c.sid.rich}`, `document.querySelectorAll(".cs-turn").length === 2`),
    states: [
    { id: "conv-end" },
    { id: "conv-start", open: scrollTo(0) },
    { id: "conv-steps", open: async (c) => { await scrollTo(0)(c); await c.click(tid("worked-for-collapsible"),
      "đã làm trong");
      await c.must(`!!${tid("tool-group-collapsible")}`, "nhóm công cụ");
      await c.t.ev(`document.querySelectorAll('[data-testid="tool-group-collapsible"][data-state="closed"]')
        .forEach((b) => b.click()), 1`); await scrollTo(0)(c); await c.park(); } },
    { id: "conv-middle", open: scrollTo(620) },
    { id: "conv-edit", fresh: true, open: async (c) => { await scrollTo(0)(c); await c.click(tid("cs-edit-button"),
      "sửa tin");
      await c.must(`!!${tid("cs-edit")}`, "ô sửa tin"); await c.park(); }, close: (c) => c.esc(),
    opts: { scope: '[data-testid="user-message"]' } },
    { id: "conv-select", only: wide, open: async (c) => {
      await c.t.ev(`${q(".cs-col [data-cb] .ag-code-body")}.scrollIntoView({ block: "center" })`); await sleep(400);
      await c.t.ev(`(() => { const p = ${q(".cs-col [data-cb] .ag-code-body")}, g = getSelection();
        const r = document.createRange();
        r.selectNodeContents(p); g.removeAllRanges(); g.addRange(r);
        p.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); return 1; })()`);
      await c.must(`!!${tid("cs-selection-pill")}`, "nút nổi"); },
    opts: { scope: '[data-testid="cs-selection-pill"]' } },
    { id: "conv-inline-edit", only: wide, open: async (c) => { await c.t.key("k", "KeyK", 75, 4);
      await c.must(`!!${tid("cs-inline-edit")}`, "ô sửa tại chỗ"); }, close: (c) => c.esc(),
    opts: { scope: '[data-testid="cs-inline-edit"]' } },
    { id: "toast", fresh: true, open: async (c) => {
      await c.click(`[...document.querySelectorAll('[data-testid="cs-copy-answer"]')].at(-1)`, "chép");
      await c.must(`!!${q(".cs-toast")}`, "thông báo", 15000); } },
  ] },
  { name: "conv-long", open: (c) => c.goto(`#s=${c.sid.long}`, `document.querySelectorAll(".cs-turn").length > 5`),
    states: [
    { id: "conv-long" },
    { id: "conv-long-up", open: scrollTo(300) },
  ] },
  { name: "team", open: (c) => c.goto(`#s=${c.sid.team}`, `!!${tid("cs-fold-line")}`), states: [
    { id: "turn-folded" },
    { id: "team-closed", open: unfold },
    { id: "team-open", open: async (c) => { await unfold(c);
      if (!await c.t.ev(`!!${tid("cs-team-body")}`)) await c.click(tid("coordinator-section-header"), "nhóm");
      await c.click(`document.querySelectorAll('[data-testid="subagent-node"]')[1]`, "thành viên");
      await c.must(`!!${tid("cs-sub-pop")}`, "các nhánh"); await c.park(); } },
  ] },
  { name: "notes", open: (c) => c.goto(`#s=${c.sid.notes}`, `document.querySelectorAll(".cs-turn").length === 3`),
    states: [
    { id: "turn-notices" },
  ] },
  { name: "work", open: (c) => c.goto(`#s=${c.sid.rich}`, `document.querySelectorAll(".cs-turn").length === 2`),
    states: [
    { id: "overview", open: async (c) => { await press(c, "toggle-overview-panel", "tổng quan");
      await c.must(`!!${tid("overview-panel")}`, "tổng quan"); await c.park(); await sleep(2500); },
    close: (c) => press(c, "toggle-overview-panel", "đóng tổng quan"),
    opts: (w) => (narrow(w) ? { scope: '[data-testid="overview-panel-host-sibling"]' } : {}) },
    pane("pane-terminal", "cs-pane-terminal",
      `(${TERM}?.querySelector(".xterm-rows")?.textContent ?? "").includes("user@")`),
    pane("pane-files", "cs-pane-files", `!!${tid("cs-files")}`),
    pane("pane-browser", "cs-pane-browser", `!!${tid("sidecar-iframe-slot")}`),
    { id: "pane-max", only: wide, open: async (c) => { await c.click(tid("cs-pane-files"), "tệp");
      await c.click(tid("toggle-maximize-pane"), "phóng to"); await c.park(); },
    close: async (c) => { await c.click(tid("toggle-maximize-pane"), "thu nhỏ");
      await shutPane(c); } },
    { id: "pane-and-overview", only: wide, open: async (c) => { await press(c, "toggle-overview-panel",
      "tổng quan");
      await c.click(tid("cs-pane-files"), "tệp"); await c.must(`!!${tid("cs-pane")}`, "khung"); await c.park(); },
    close: async (c) => { await shutPane(c);
      await press(c, "toggle-overview-panel", "đóng tổng quan"); } },
    { id: "pane-run", open: runDemo, opts: overPane },
    { id: "pane-code", open: async (c) => {
      if (!(await c.t.ev(`!!${tid("cs-art-code")}`))) await runDemo(c);
      await c.click(tid("cs-art-code"), "thẻ Mã");
      await c.must(`!!${q('[data-testid="artifact-view"] .monaco-editor .view-line')}`, "trình soạn mã", 60000);
      await c.park(); },
    close: shutPane, opts: overPane },
    { id: "github", open: async (c) => { await press(c, "project-header", "GitHub");
      await c.must(`!!${q(".gh-modal")} && ![...document.querySelectorAll(".gh-modal .gh-note")]
        .some((e) => /Đang tải/.test(e.textContent))`, "hộp repo"); }, close: (c) => c.esc(),
    opts: { scope: ".gh-modal" } },
  ] },
  { name: "run", open: (c) => liveRun(c, "busy", [
    { tool: "update_plan", args: { items: [{ content: "Đọc mã", status: "completed" },
      { content: "Sửa lỗi đọc cấu hình", status: "in_progress" }, { content: "Chạy bài thử", status: "pending" }] } },
    { tool: "bash", args: { command: "sleep 3000", description: "Chạy bộ kiểm thử đầy đủ" } },
  ], `!!${tid("input-cancel-button")} && !!${tid("cs-status")}`), states: [
    // Điện thoại không tự mở khung khi agent chạy lệnh: người dùng tự mở.
    { id: "run-terminal", opts: overPane, open: async (c) => {
      if (!(await c.t.ev(`!!${tid("cs-pane")}`))) await press(c, "cs-pane-terminal", "khung Terminal");
      await c.must(`!!${tid("cs-pane")}`, "khung"); } },
    { id: "run-busy", open: shutPane },
    { id: "run-queue", open: async (c) => { await c.type("sau đó viết README cho phần cấu hình");
      await c.t.key("Enter", "Enter", 13, 4); await c.must(`!!${tid("queued-messages-card")}`, "tin chờ");
      await c.park(); },
    opts: { scope: ".cs-composer" } },
  ] },
  { name: "ask", open: (c) => liveRun(c, "ask", [
    { tool: "bash", args: { command: "rm -rf build && npm run build -- --mode production", description: "Dựng lại" } },
  ], `!!${q('[data-testid="interaction-takeover-card"][data-state="wait"]')}`, "ask"), states: [
    { id: "ask-card" },
    { id: "ask-other", open: async (c) => { await c.click(q('[data-ask="other"]'), "Bảo làm khác");
      await c.must(`!!${tid("ask-question-writein")}`, "ô lời dặn"); await c.park(); }, close: (c) => c.esc(),
    opts: { scope: '[data-testid="interaction-takeover-card"]' } },
  ] },
  { name: "guide", open: (c) => c.goto("#guide", `!!${tid("cs-guide")}`), states: [
    { id: "guide", opts: { scope: '[data-testid="cs-guide"]' } },
    ...["modes", "cmd", "keys", "run", "ctx", "safe"].map((k) => ({ id: "guide-" + k,
      // Dải thẻ trượt theo thẻ vừa chọn: chuột nằm lại thì thẻ bên cạnh sáng lên như cũng được chọn.
      open: async (c) => { await c.click(tid("cs-guide-" + k), k); await c.park(); },
      opts: { scope: '[data-testid="cs-guide"]' } })),
  ] },
  { name: "settings", open: (c) => c.goto("#settings", `!!${q(DLG)}`), states: [
    { id: "settings-appearance", opts: { scope: DLG } },
    ...TABS.map((k) => ({ id: "settings-" + k, open: async (c) => { await c.click(tid("cs-set-tab-" + k), k);
      await c.park();
      await sleep(400); }, opts: { scope: DLG } })),
  ] },
  { name: "dock", open: (c) => c.goto(), states: [
    { id: "dock-open", open: openDock, close: shutDock, opts: (w) => (narrow(w) ? DOCK : {}) },
    { id: "dock-pinned", only: (w) => w >= 1024, open: async (c) => { await openDock(c); await pinDock(c, "pinned"); },
      close: async (c) => { await pinDock(c, "overlay"); await shutDock(c); } },
  ] },
  { name: "verify", open: async (c) => c.goto("", `!!${tid("cs-verify-note")}`, await c.newcomer()), states: [
    { id: "home-verify-email" },
  ] },
];
