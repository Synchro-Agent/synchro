// Kiểm thử Ch16 contextMenu (context-menu-btw.js), Ch22 visualAccents (src/runtime/visual-accents.js), Ch26 hostPerf
// (host-perf-accelerator.js, host-media-reclaim.js), markdown của chủ nhà mà Prism trang trí (bảng, thẻ cảnh báo) và
// quầng sáng chờ quyết định của conv-aura.js, chạy nguyên văn y hệt trên /code của Levitate và trên replica gốc
// (tests/prism-host/run.mjs, PRISM_SUITE=enhancer, so `same`). Mỗi mục mang tên bộ test upstream mà nó chuyển sang.
//
// Lệnh / mà menu chuột phải của Prism chèn (/compact, /plan, /learn, /grill-me, /btw) đi nguyên văn: Prism gõ lệnh
// vào ô soạn của chủ nhà rồi bấm nút gửi; ở /code bộ kiểm thử bắt yêu cầu gửi lên máy chủ và đối chiếu chữ của lượt
// hỏi.
import { sleep } from "../prism-ref/lib.mjs";
import { AGENT_P, EDITOR, ESC, J, STEPS, centerOf, clearComposer, clickOn, conversation, openNewSession, press,
  prismCfg, setPrism, shot, submit } from "./enhancer-lib.mjs";

const MENU = `document.querySelector('.ag-cs-ctx-menu')`;
const MENU_OPEN = `!!${MENU}?.isConnected`;
const TOAST = `document.querySelector('.ag-cs-ctx-toast')`;
const editorText = (tab) => tab.ev(`(${EDITOR}?.innerText ?? '').replace(/\\u00a0/g, ' ')`);
const lastUser = `[...document.querySelectorAll('[data-testid="user-input-step"]')].at(-1)`;
const BUBBLE = `'[data-testid="user-message-bubble"], .agy-user-bubble'`;
const lastUserText = (tab) => tab.ev(`(${lastUser}?.querySelector(${BUBBLE}) ?? ${lastUser})?.innerText.trim()
  ?? ''`);

/** Tâm dòng chữ đầu của đoạn trả lời (đè lên chữ thật, không vào khoảng trống sau cuối dòng: bấm chuột phải ở đó
 *  thì trình duyệt bỏ vùng chọn). */
async function textPoint(tab) {
  if (!(await centerOf(tab, AGENT_P, "center"))) throw new Error("không thấy đoạn trả lời để chọn");
  return tab.ev(`(() => { const r = document.createRange(); r.selectNodeContents(${AGENT_P});
    const b = [...r.getClientRects()].find((x) => x.width > 8);
    return [b.x + Math.min(b.width / 2, 120), b.y + b.height / 2]; })()`);
}

/** Chọn cả đoạn văn trả lời (nhấp ba lần) rồi bấm chuột phải lên chữ đã chọn; trả chữ đã chọn. */
async function selectAndMenu(tab) {
  const c = await textPoint(tab);
  await press(tab, c[0], c[1], { clickCount: 3 });
  await sleep(250);
  const sel = await tab.ev("getSelection().toString().trim()");
  await press(tab, c[0], c[1], { button: "right" });
  await tab.until(MENU_OPEN, 2000);
  return sel;
}

/** Bấm chuột phải lên đoạn văn không chọn gì (menu thường). */
async function plainMenu(tab) {
  const c = await textPoint(tab);
  await press(tab, c[0] + 20, c[1]);
  await tab.ev("getSelection().removeAllRanges()");
  await press(tab, c[0], c[1], { button: "right" });
  await tab.until(MENU_OPEN, 2000);
}

const menuItems = (tab) => tab.ev(`[...${MENU}.querySelectorAll('[data-ctx-action]')]
  .map((b) => b.getAttribute('data-ctx-action'))`);
const pick = (tab, id) => clickOn(tab, `${MENU}.querySelector('[data-ctx-action=${J(id)}]')`, "mục " + id);

async function closeMenu(tab) {
  if (await tab.ev(MENU_OPEN)) await tab.key(...ESC);
  await tab.until(`!${MENU_OPEN}`, 2000);
}

/** Menu chuột phải gắn trong cổng phủ #ag-prism-overlay-portal, ngăn cách bằng div[role=separator], hai chế độ. */
async function contextMenuPortal(tab) {
  await conversation(tab);
  await closeMenu(tab);
  const sel = await selectAndMenu(tab);
  const r = await tab.ev(`(() => { const m = ${MENU}; return { portal: m.parentElement?.id ?? '',
    mode: m.getAttribute('data-ag-cs-ctx-mode'), seps: m.querySelectorAll('div[role="separator"]').length,
    hr: m.querySelectorAll('hr').length, quote: !!m.querySelector('[data-ctx-quote]'),
    inView: (() => { const b = m.getBoundingClientRect(); return b.left >= 0 && b.top >= 0
      && b.right <= innerWidth && b.bottom <= innerHeight; })() }; })()`);
  const items = await menuItems(tab);
  await sleep(300);
  await shot(tab, "ctx-menu-open");
  await tab.key(...ESC);
  const closed = Boolean(await tab.until(`!${MENU_OPEN}`, 2000));
  await plainMenu(tab);
  const plain = { mode: await tab.ev(`${MENU}.getAttribute('data-ag-cs-ctx-mode')`), items: await menuItems(tab) };
  await closeMenu(tab);
  // Shift + chuột phải: menu gốc của trình duyệt, Prism không chặn.
  const c = await textPoint(tab);
  await press(tab, c[0], c[1], { button: "right", modifiers: 8 });
  const shiftPass = !(await tab.until(MENU_OPEN, 500));
  const want = ["copy", "btw", "plan", "compact", "learn", "grill-me"];
  const ok = r.portal === "ag-prism-overlay-portal" && r.mode === "selection" && r.hr === 0 && r.seps > 0
    && J(items) === J(want) && closed && plain.mode === "plain" && shiftPass;
  return { ok, same: { ...r, items, closedByEsc: closed, plain, shiftPass }, info: { selected: sel.slice(0, 80) } };
}

/** /btw: chủ nhà không có kho side panel kiểu gốc thì Prism lùi về ô soạn trống ("/btw " + đoạn chọn); /compact khi ô
 *  soạn đang có chữ thì báo và để nguyên bản nháp; /compact và /grill-me (kèm đoạn chọn) gửi nguyên văn. */
async function contextMenuBtw(tab) {
  await conversation(tab);
  await closeMenu(tab);
  await clearComposer(tab);
  // /btw kèm đoạn chọn.
  const sel = await selectAndMenu(tab);
  await pick(tab, "btw");
  await sleep(600);
  const side = await tab.ev(`!!document.querySelector('[data-testid="side-question-panel"]')?.getClientRects()
    .length`);
  const btwText = await editorText(tab);
  const btw = side ? "side-panel" : btwText.startsWith("/btw ") ? "composer" : "none";
  const btwQuote = btwText.replace(/\s+/g, " ").includes(sel.replace(/\s+/g, " ").slice(0, 30));
  if (side) await tab.key(...ESC);
  await clearComposer(tab);
  // Bản nháp đang có: /compact không ghi đè, báo bằng toast.
  await clickOn(tab, EDITOR, "ô soạn");
  await tab.P("Input.insertText", { text: "bản nháp giữ nguyên" });
  await plainMenu(tab);
  await pick(tab, "compact");
  const toast = Boolean(await tab.until(`!!${TOAST}?.isConnected`, 2000));
  const draftKept = (await editorText(tab)).trim() === "bản nháp giữ nguyên";
  await clearComposer(tab);
  // Gửi nguyên văn: /compact (không kèm trích) rồi /grill-me kèm đoạn chọn.
  const sent = {}, quoted = {};
  const body = [];
  if (tab.side === "code") {
    await tab.P("Network.enable");
    tab.on("Network.requestWillBeSent", (p) => {
      if (p.request.method === "POST" && /\/(grill-me|compact)/.test(p.request.postData ?? "")) {
        body.push({ path: new URL(p.request.url).pathname, data: p.request.postData });
      }
    });
  }
  for (const [cmd, withSel] of [["compact", false], ["grill-me", true]]) {
    const n = await tab.ev(`${STEPS}.length`);
    let quote = "";
    if (withSel) quote = await selectAndMenu(tab); else await plainMenu(tab);
    await pick(tab, cmd);
    const grew = Boolean(await tab.until(`${STEPS}.length > ${n}`, 15000));
    await sleep(600);
    const text = await lastUserText(tab);
    const flat = text.replace(/\s+/g, " ").trim();
    sent[cmd] = { grew, startsWithCommand: text.startsWith("/" + cmd) };
    quoted[cmd] = withSel ? flat.includes(quote.replace(/\s+/g, " ").slice(0, 30)) : flat === "/" + cmd;
    if (tab.side === "code") await tab.until(`!document.querySelector('[data-testid="input-cancel-button"]')`, 60000);
  }
  let wire = null;
  if (tab.side === "code") {
    // Chữ lượt hỏi trong yêu cầu gửi lên máy chủ: bắt đầu đúng bằng lệnh /.
    const has = (cmd) => body.some((b) => b.data.includes(J("/" + cmd).slice(0, -1)));
    wire = { compact: has("compact"), grillMe: has("grill-me"), paths: [...new Set(body.map((b) => b.path))] };
  }
  // Đoạn trích đi kèm lệnh chỉ đòi ở /code: bảng lệnh / của replica có sẵn /grill-me, Prism bấm mục đó và replica.js
  // thêm lượt ngay với chữ của mục, trước khi Prism kịp nối đoạn trích (Levitate không có mục nào trùng lệnh này).
  const okSent = Object.values(sent).every((v) => v.grew && v.startsWithCommand)
    && (tab.side !== "code" || (quoted.compact && quoted["grill-me"] && wire.compact && wire.grillMe));
  const ok = btw !== "none" && toast && draftKept && okSent;
  return { ok, same: { btwHandled: btw !== "none", btwQuote, toast, draftKept, sent },
    info: { btw, btwText: btwText.slice(0, 80), quoted, wire } };
}

/** Kiểu bóng câu hỏi prism / aura và biểu tượng hai tông của nút quyền (Ch22, mặc định tắt). */
async function visualAccents(tab) {
  await conversation(tab);
  const saved = { userBubbleStyle: await prismCfg(tab, "userBubbleStyle"),
    permissionIconTone: await prismCfg(tab, "permissionIconTone") };
  const VA = `window.__agPrismVisualAccents?.getStatus?.()`;
  const bubble = `document.querySelector('[data-testid="user-message-bubble"]')`;
  const centerBubble = () => tab.ev(`${lastUser}.scrollIntoView({ block: 'center' })`);
  const out = {};
  for (const style of ["prism", "aura"]) {
    await setPrism(tab, "userBubbleStyle", style);
    const on = Boolean(await tab.until(`document.documentElement.getAttribute('data-ag-prism-bubble-style')
      === ${J(style)} && ${VA}?.bubbleStyle === ${J(style)}`, 15000));
    await centerBubble();
    await sleep(700);
    out[style] = { on, painted: await tab.ev(`(() => { const s = getComputedStyle(${bubble});
      return s.backgroundImage !== 'none' || s.boxShadow !== 'none'; })()`) };
    await shot(tab, "bubble-" + style);
  }
  await setPrism(tab, "userBubbleStyle", "classic");
  await setPrism(tab, "permissionIconTone", "duotone");
  const trig = `document.querySelector('[data-testid="permissions-selector-trigger"]')`;
  const icon = Boolean(await tab.until(`!!${trig}?.querySelector('[data-ag-prism-va-icon]')`, 15000));
  const preset = await tab.ev(`${trig}?.getAttribute('data-ag-prism-perm-preset')`);
  await clickOn(tab, trig, "nút quyền");
  await tab.until(`!!document.querySelector('[data-testid="permissions-menu"]')`, 3000);
  await sleep(700);
  const menuIcons = await tab.ev(`document.querySelectorAll(
    '[data-testid="permissions-menu"] [data-ag-prism-va-icon]').length`);
  await shot(tab, "perm-icons-duotone");
  await tab.key(...ESC);
  if (await tab.ev(`!!document.querySelector('[data-testid="permissions-menu"]')?.getClientRects().length`)) {
    await clickOn(tab, trig, "nút quyền");
  }
  for (const [k, v] of Object.entries(saved)) await setPrism(tab, k, v);
  const cleared = Boolean(await tab.until(`!document.documentElement.hasAttribute('data-ag-prism-bubble-style')
    && !document.querySelector('[data-ag-prism-va-icon]')`, 15000));
  const ok = out.prism.on && out.aura.on && out.prism.painted && out.aura.painted && icon && cleared;
  return { ok, same: { prism: out.prism, aura: out.aura, triggerIcon: icon, cleared },
    info: { preset, menuIcons, saved } };
}

/** Ch26 hostPerf: tạm dừng hiệu ứng của phần ngoài màn hình, lúc đang chạy thì nhẹ hóa các lượt cũ (trừ hai lượt
 *  cuối và lượt đang chạy), chạy xong thì trả lại. */
async function hostPerf(tab) {
  await conversation(tab);
  const ST = `window.__agPrismHostPerf?.getStatus?.()`;
  await tab.ev(`(() => { const v = document.querySelector('[data-testid="autoscroll-viewport"]');
    v.scrollTop = v.scrollHeight; return 1; })()`);
  await sleep(800);
  const idle = await tab.ev(ST);
  // Chạy một lượt: replica bật trạng thái chạy của nó (nút dừng), /code gửi một lượt chảy chậm của máy giả lập.
  let peak = null;
  if (tab.side === "replica") {
    // replica.js chỉ có nút dừng (toggle-streaming) khi đang chạy; nút gửi của nó thêm lượt mà không chạy. Bộ kiểm thử
    // trỏ tạm nút gửi sang đúng hành động bật trạng thái chạy của replica (replica vẽ lại nút sau đó).
    await tab.ev(`document.querySelector('[data-testid="send-button"]')?.setAttribute('data-sim-action',
      'toggle-streaming'), 1`);
    await clickOn(tab, `document.querySelector('[data-testid="send-button"]')`, "nút chạy");
    await tab.until(`!!document.querySelector('[data-testid="input-cancel-button"]')`, 3000);
    peak = await tab.until(`(() => { const s = ${ST}; return s?.histTurnsCount > 0 ? s : null; })()`, 5000);
    await clickOn(tab, `document.querySelector('[data-testid="input-cancel-button"]')`, "nút dừng");
  } else {
    const n = await tab.ev(`${STEPS}.length`);
    await clickOn(tab, EDITOR, "ô soạn");
    await tab.P("Input.insertText", { text: "Lượt chạy chậm để đo tải #streamslow" });
    await tab.key("Enter", "Enter", 13);
    await tab.until(`${STEPS}.length > ${n}`, 15000);
    peak = await tab.until(`(() => { const s = ${ST}; return s?.histTurnsCount > 0 ? s : null; })()`, 15000);
    await tab.until(`!document.querySelector('[data-testid="input-cancel-button"]')`, 120000);
  }
  const after = await tab.until(`(() => { const s = ${ST}; return s && !s.streamingActive && s.histTurnsCount === 0
    && !document.querySelector('[data-ag-hp-hist]') ? s : null; })()`, 10000);
  const ok = idle?.status === "active" && idle.offscreenCount > 0 && !!peak && !!after;
  return { ok, same: { active: idle?.status === "active", offscreenPaused: idle?.offscreenCount > 0,
    historyOffloadWhileRunning: !!peak?.histTurnsCount, restoredAfterRun: !!after },
    info: { idle, peak, after } };
}

/** Ch26 thu hồi bộ nhớ ảnh: không phá ảnh (không thay src); hai trang không có ảnh trong hội thoại. */
async function mediaReclaim(tab) {
  await conversation(tab);
  const r = await tab.ev(`(() => { const s = window.__agPrismHostMediaReclaim?.getStatus?.();
    const imgs = [...document.querySelectorAll('[data-testid="conversation-view"] img')];
    return { status: s?.status, observed: s?.observedCount ?? -1, imgs: imgs.length,
      srcKept: imgs.every((i) => !!i.getAttribute('src')) }; })()`);
  return { ok: r.status === "active" && r.srcKept, same: { active: r.status === "active", srcKept: r.srcKept },
    info: r };
}

/** Markdown của chủ nhà mà Prism tô: bảng (md-table-scroll > table) và thẻ cảnh báo kiểu GitHub. */
async function markdown(tab) {
  await conversation(tab);
  const r = await tab.ev(`(() => { const t = document.querySelector('[data-testid="conversation-view"] table');
    const al = [...document.querySelectorAll('.markdown-alert')].map((a) => (a.className.match(/markdown-alert-(\\w+)/)
      || [])[1]);
    return { table: !!t, scroller: !!t?.closest('.md-table-scroll'), alerts: al,
      tasks: document.querySelectorAll('.task-list-item').length > 0 }; })()`);
  await tab.ev(`document.querySelector('[data-testid="conversation-view"] table').scrollIntoView({ block: 'center' })`);
  await sleep(700);
  await shot(tab, "md-table", { narrow: true, prep: () => tab.ev(`document.querySelector(
    '[data-testid="conversation-view"] table').scrollIntoView({ block: 'center' })`) });
  await tab.ev(`document.querySelector('.markdown-alert').scrollIntoView({ block: 'center' })`);
  await sleep(700);
  await shot(tab, "md-alert");
  const ok = r.table && r.scroller && J(r.alerts) === J(["tip", "important"]) && r.tasks;
  return { ok, same: r, info: {} };
}

/** Quầng sáng của khung hội thoại (conv-aura.js) đổi sang pha chờ quyết định khi có thẻ duyệt
 *  (interaction-takeover-card). /code: phiên riêng ở chế độ hỏi trước, lượt chạy lệnh của máy giả lập dừng ở thẻ duyệt.
 *  Replica không có thẻ duyệt trong màn hội thoại: bộ kiểm thử chèn tạm một thẻ đúng mốc của chủ nhà
 *  (data-testid="interaction-takeover-card", đánh dấu data-prism-test-injected) vào lượt cuối rồi gỡ. */
async function awaitingDecision(tab) {
  const AURA = `document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-phase')`;
  let injected = false, prev = null;
  if (tab.side === "replica") {
    await conversation(tab);
    await tab.ev(`(() => { const card = document.createElement('div');
      card.setAttribute('data-testid', 'interaction-takeover-card'); card.setAttribute('data-prism-test-injected', '1');
      card.className = 'rounded-xl border border-border bg-card px-4 py-3 text-sm';
      card.textContent = 'Run command: rm -rf build — Allow / Deny';
      const steps = document.querySelectorAll('[data-testid="user-input-step"]');
      const turn = steps[steps.length - 1].parentElement; turn.appendChild(card);
      card.scrollIntoView({ block: 'center' });
      return 1; })()`);
    injected = true;
  } else {
    const PERM = `document.querySelector('[data-testid="permissions-selector-trigger"]')`;
    // Chế độ và model đang chọn của tài khoản thử (khóa lưu mang tiền tố tài khoản), để trả lại sau khi thử.
    prev = await tab.ev(`(() => { const g = (k) => { const key = Object.keys(localStorage).find((x) =>
      x.endsWith(':p:' + k)); try { return key ? JSON.parse(localStorage.getItem(key)) : null; }
      catch (e) { return null; } }; return { mode: g('codeMode') ?? 'auto', model: g('codeModel') }; })()`);
    await openNewSession(tab);
    // Kịch bản công cụ của máy giả lập (#seq) chỉ chạy ở chế độ Code với một model Claude (API Anthropic giả lập).
    await clickOn(tab, `document.querySelector('[data-testid="cs-mode-trigger"]')`, "nút chế độ");
    await clickOn(tab, `document.querySelector('[data-testid="cs-mode-code"]')`, "chế độ Code");
    await clickOn(tab, `document.querySelector('[data-testid="model-selector-trigger"]')`, "bộ chọn model");
    const ROW = '[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]';
    await tab.until(`!!document.querySelector(${J(ROW)})`, 15000);
    await clickOn(tab, `[...document.querySelectorAll(${J(ROW)})].find((e) => e.getAttribute('aria-disabled')
      !== 'true')`, "model Claude");
    await tab.key(...ESC);
    await sleep(300);
    await clickOn(tab, PERM, "nút quyền");
    await clickOn(tab, `document.querySelector('[data-testid="permissions-preset-option-ask"]')`, "hỏi trước");
    await sleep(300);
    const steps = J([{ tool: "bash", args: { command: "rm -rf build", description: "Xóa thư mục build" } }]);
    await submit(tab, `Xóa thư mục build cũ rồi dựng lại dự án. #seq=${steps}`);
    if (!(await tab.until(`!!document.querySelector('[data-testid="interaction-takeover-card"][data-state="wait"]')`,
      30000))) throw new Error("không có thẻ duyệt");
  }
  const phase = await tab.until(`${AURA} === 'awaiting-decision' ? ${AURA} : null`, 8000);
  await tab.ev(`document.querySelector('[data-testid="interaction-takeover-card"]')?.scrollIntoView(
    { block: 'center' })`);
  await sleep(900);
  await shot(tab, "awaiting-decision-aura");
  if (injected) await tab.ev(`document.querySelector('[data-prism-test-injected]')?.remove(), 1`);
  else {
    await clickOn(tab, `document.querySelector('[data-testid="interaction-takeover-card"] [data-ask="no"]')`,
      "từ chối");
    await tab.until(`!document.querySelector('[data-testid="input-cancel-button"]')`, 30000);
    await clickOn(tab, `document.querySelector('[data-testid="permissions-selector-trigger"]')`, "nút quyền");
    await clickOn(tab, `document.querySelector('[data-testid="permissions-preset-option-auto"]')`, "tự động");
    await clickOn(tab, `document.querySelector('[data-testid="cs-mode-trigger"]')`, "nút chế độ");
    await clickOn(tab, `document.querySelector('[data-testid="cs-mode-${prev.mode}"]')`, "chế độ cũ");
    if (prev.model) {
      await clickOn(tab, `document.querySelector('[data-testid="model-selector-trigger"]')`, "bộ chọn model");
      const row = `document.querySelector('[data-key=${J(prev.model)}]')`;
      if (await tab.until(`!!${row}`, 5000)) await clickOn(tab, row, "model cũ");
      await tab.key(...ESC);
    }
  }
  const cleared = Boolean(await tab.until(`${AURA} !== 'awaiting-decision'`, 8000));
  return { ok: phase === "awaiting-decision" && cleared, same: { phase, clearedAfterDecision: cleared },
    info: { injected, restored: prev } };
}

export const ENHANCER_REST_CHECKS = [
  { name: "bảng và thẻ cảnh báo của markdown chủ nhà", upstream: "host-markdown (md-table, md-alert)",
    run: markdown },
  { name: "menu chuột phải trong cổng phủ, hai chế độ, Shift để menu gốc", upstream: "context-menu-portal",
    run: contextMenuPortal },
  { name: "/btw về ô soạn, bản nháp được giữ, lệnh / gửi nguyên văn", upstream: "v107-context-menu-btw",
    run: contextMenuBtw },
  { name: "bóng câu hỏi prism / aura, biểu tượng quyền hai tông", upstream: "visual-accents", run: visualAccents },
  { name: "tạm dừng ngoài màn, nhẹ hóa lượt cũ khi đang chạy", upstream: "host-perf-accelerator", run: hostPerf },
  { name: "thu hồi bộ nhớ ảnh không phá ảnh", upstream: "host-gpu-and-media-reclaim", run: mediaReclaim },
  { name: "quầng sáng chờ quyết định khi có thẻ duyệt", upstream: "conv-aura (awaiting-decision)",
    run: awaitingDecision },
];
