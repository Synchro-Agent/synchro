// Kiểm thử Ch15 workbenchEnhancer chạy nguyên văn (host-workbench-enhancer.js, host-style-index.js, sidebar-motion.js,
// middle-autoscroll.js, vendor/workbench/overlay-scrollbar-clip.js) y hệt trên /code của Levitate và trên replica gốc
// (tests/prism-host/run.mjs, PRISM_SUITE=enhancer, so `same`). Mỗi mục mang tên bộ test upstream mà nó chuyển sang:
// các bộ đó dựng DOM giả rồi gọi thẳng mã Prism; ở đây là chính mã do daemon giao vào trang thật, thao tác bằng chuột /
// phím thật và đọc kết quả trên DOM của chủ nhà. Phần `same` chỉ chứa cấu trúc và kết quả đúng / sai (replica chạy
// tiếng Anh, /code tiếng Việt; số lượt hai bên khác nhau).
import { sleep } from "../prism-ref/lib.mjs";
import { ARROW, ESC, EDITOR, J, STEPS, VP, centerOf, clearComposer, clickOn, conversation, hoverOn, mouse, press,
  prismCfg, shot } from "./enhancer-lib.mjs";

const POP = `document.querySelector('.ag-cs-nav-outline-popover')`;
const POP_OPEN = `${POP}?.getAttribute('data-open') === '1'`;
const ITEMS = `[...document.querySelectorAll('.ag-cs-nav-outline-item')]`;
const FOLD = `document.querySelector('.ag-cs-code-fold-btn')`;
const scrollTop = (tab) => tab.ev(`${VP}.scrollTop`);

/** Khung hội thoại về giữa luồng (cả hai phía còn chỗ cuộn), trả scrollTop. */
const toMiddle = (tab) => tab.ev(`(() => { const v = ${VP}; v.scrollTop = (v.scrollHeight - v.clientHeight) / 2;
  return v.scrollTop; })()`);

/** Bấm nút gập khi chính nó nằm trên cùng tại tâm (trang vừa mở hay vừa đổi cỡ còn vẽ lại khối code); trả những gì đã
 *  che nó. */
async function clickFold(tab) {
  const over = [];
  for (let i = 0; i < 20; i++) {
    const [x, y] = await centerOf(tab, FOLD);
    const top = await tab.ev(`(() => { const e = document.elementFromPoint(${x}, ${y});
      return e?.closest('.ag-cs-code-fold-btn') === ${FOLD} ? 'fold'
        : (e?.id || '') + '.' + String(e?.getAttribute('class') ?? '') + '@${Math.round(x)},${Math.round(y)}'; })()`);
    if (over.at(-1) !== top) over.push(top);
    if (top === "fold") { await tab.click(x, y); break; }
    await sleep(250);
  }
  return over;
}

async function codeFold(tab) {
  await conversation(tab);
  const lines = await tab.ev(`+(${FOLD}.textContent.match(/\\d+/) || [0])[0]`);
  const card = `${FOLD}.closest('pre').querySelector(':scope > div')`;
  const sticky = await tab.ev(`document.querySelectorAll('[data-ag-cs-code-sticky="1"]').length`);
  const autoFolded = await tab.ev(`document.querySelectorAll('[data-ag-cs-code-folded]').length`);
  const on1 = await clickFold(tab);
  const folded = Boolean(await tab.until(`${card}.getAttribute('data-ag-cs-code-folded') === '1'`, 3000));
  const aria = await tab.ev(`${FOLD}.getAttribute('aria-expanded')`);
  const center = () => tab.ev(`${FOLD}.closest('pre').scrollIntoView({ block: 'center' })`);
  await sleep(500);
  await shot(tab, "code-fold", { narrow: true, prep: center });
  const on2 = await clickFold(tab);
  const opened = Boolean(await tab.until(`!${card}.hasAttribute('data-ag-cs-code-folded')`, 3000));
  return { ok: lines >= 48 && sticky > 0 && autoFolded === 0 && folded && aria === "false" && opened,
    same: { foldButton: lines >= 48, sticky: sticky > 0, autoFolded, folded, ariaExpanded: aria, opened },
    info: { lines, label: await tab.ev(`${FOLD}.textContent`), stickyHeaders: sticky, onTop: [on1, on2] } };
}

async function navOutline(tab) {
  await conversation(tab);
  await tab.key(...ESC);
  const rail = await tab.ev(`document.querySelectorAll('[data-testid="conversation-navigator-turn"]').length`);
  await hoverOn(tab, `document.querySelector('.ag-cs-nav-outline-trigger')`, "nút mục lục");
  const open = Boolean(await tab.until(POP_OPEN, 3000));
  const title = await tab.ev(`document.querySelector('.ag-cs-nav-outline-title')?.textContent ?? ''`);
  const items = await tab.ev(`${ITEMS}.map((e) => e.getAttribute('data-turn-num') + ':' + e.textContent)`);
  const active = await tab.ev(`${ITEMS}.filter((e) => e.matches('[data-active="1"],.is-active,[aria-current]'))
    .length`);
  await sleep(300);
  await shot(tab, "nav-outline");
  // Lọc theo đúng chữ của một câu hỏi: còn lại một mục.
  const pick = items[1] ?? items[0] ?? "";
  const word = pick.replace(/^\d+:#\d+/, "").trim().slice(0, 24);
  await clickOn(tab, `document.querySelector('.ag-cs-nav-outline-search')`, "ô lọc");
  await tab.P("Input.insertText", { text: word });
  await sleep(400);
  const filtered = await tab.ev(`${ITEMS}.filter((e) => e.offsetParent !== null).length`);
  // Bấm mục: khung cuộn tới lượt đó.
  const before = await tab.ev(`${VP}.scrollTop`);
  await clickOn(tab, `${ITEMS}.find((e) => e.offsetParent !== null)`, "mục lục");
  await sleep(900);
  const jumped = (await tab.ev(`${VP}.scrollTop`)) !== before;
  await tab.key(...ESC);
  const closed = Boolean(await tab.until(`!(${POP_OPEN})`, 3000));
  const n = +(title.match(/\d+/) || [0])[0];
  return { ok: rail >= 2 && open && n >= 2 && items.length >= 2 && filtered === 1 && closed,
    same: { open, titleCountsTurns: n >= 2, items: items.length >= 2, filteredToOne: filtered === 1, jumped,
      closedByEsc: closed },
    info: { rail, title, items, active, word } };
}

/** Alt+↑/↓ (jumpUserTurn): từ trong khối code (không phải ô nhập) nhảy lượt; trong ô soạn thì để yên. */
async function altJump(tab) {
  await conversation(tab);
  await toMiddle(tab);
  await sleep(300);
  // Đặt con trỏ chuột và vùng chọn trong thân một khối code đang thấy trên màn.
  const code = `[...document.querySelectorAll('[data-testid="conversation-view"] pre .ag-code-body')].find((c) => {
    const b = c.getBoundingClientRect(); return b.height > 20 && b.top > 60 && b.bottom < innerHeight - 160; })
    || document.querySelector('[data-testid="conversation-view"] pre .ag-code-body')`;
  const c = await centerOf(tab, code, "center");
  await press(tab, c[0], c[1]);
  const inCode = await tab.ev(`!!getSelection().anchorNode?.parentElement?.closest('pre')
    && !document.activeElement?.isContentEditable`);
  const t0 = await scrollTop(tab);
  await tab.key(...ARROW.up, 1);
  await sleep(900);
  const t1 = await scrollTop(tab);
  const sonar = await tab.ev(`!!document.querySelector('[data-ag-cs-sonar="1"]')`);
  await tab.key(...ARROW.down, 1);
  await sleep(900);
  const t2 = await scrollTop(tab);
  // Trong ô soạn đang có chữ: Alt+↑ thuộc về ô soạn, khung hội thoại đứng yên. Ô còn trống thì Levitate cố ý cho phím
  // này nhảy lượt (tests/ui/levitate-keep.mjs), nên phải gõ chữ trước.
  await clickOn(tab, EDITOR, "ô soạn");
  await tab.P("Input.insertText", { text: "nháp" });
  await sleep(200);
  const t3 = await scrollTop(tab);
  await tab.key(...ARROW.up, 1);
  await sleep(700);
  const t4 = await scrollTop(tab);
  await clearComposer(tab);
  return { ok: inCode && t1 < t0 && t2 > t1 && t3 === t4,
    same: { caretInCode: inCode, upJumps: t1 < t0, downJumps: t2 > t1, composerKeepsKey: t3 === t4 },
    info: { scroll: [t0, t1, t2, t3, t4], sonar } };
}

/** Nút về cuối (.agy-scroll-bottom): Prism lướt nhanh xuống đáy (runFastScrollToBottom). */
async function scrollBottomGlide(tab) {
  await conversation(tab);
  const motion = await prismCfg(tab, "scrollBottomMotion");
  await tab.ev(`${VP}.scrollTop = 0`);
  const btn = `document.querySelector('.agy-scroll-bottom')`;
  const shown = Boolean(await tab.until(`!!${btn}`, 3000));
  const c = shown && await centerOf(tab, btn, "nearest");
  await tab.click(c[0], c[1]);
  const gliding = Boolean(await tab.until(`${btn}?.getAttribute('data-ag-scrolling') === '1'`, 300));
  const mid = await scrollTop(tab);
  const bottom = Boolean(await tab.until(`(() => { const v = ${VP}; return v.scrollHeight - v.scrollTop
    - v.clientHeight < 4; })()`, 2000));
  return { ok: shown && gliding && bottom, same: { shown, gliding, bottom, motion },
    info: { midScrollTop: mid } };
}

/** host-style-index: chỉ đánh lại chỉ mục bảng kiểu Tailwind cùng nguồn (/compiled_tailwind.css) của chủ nhà. */
async function styleIndex(tab) {
  await conversation(tab);
  const r = await tab.ev(`(() => { const m = window.__agPrismHostStyleIndex; if (!m) return null;
    const ctl = m.create(document), stats = ctl.getStats(); ctl.destroy();
    const sheets = [...document.styleSheets].map((s) => s.href && new URL(s.href).pathname).filter(Boolean);
    return { loaded: true, sample: m.reindexSelector('&:is(:where(.group)[data-open] *)'),
      rejected: m.reindexSelector('&:is(:where(.group) > a *)'), indexed: stats.indexedRules,
      hostSheet: sheets.includes('/compiled_tailwind.css') }; })()`);
  const okSample = r?.sample === ":where(.group)[data-open] &" && r?.rejected === null;
  return { ok: Boolean(r && okSample && r.indexed === 0 && !r.hostSheet),
    same: r && { loaded: r.loaded, reindexes: okSample, hostSheet: r.hostSheet, indexed: r.indexed },
    info: { why: "cả hai trang không nạp /compiled_tailwind.css của chủ nhà gốc: không có luật nào cần đánh lại" } };
}

/** overlay-scrollbar-clip: thanh cuộn nổi (cố định ở body) tràn khỏi khung hội thoại bị cắt theo khung; về trong
 *  khung thì bỏ cắt. Hai trang đều dùng thanh cuộn của trình duyệt nên bộ kiểm thử chèn tạm một thanh như của chủ nhà
 *  gốc (div[data-testid=overlay-scrollbar].fixed con của body) rồi gỡ. */
async function scrollbarClip(tab) {
  await conversation(tab);
  const r = await tab.ev(`(async () => { const api = window.__agPrismScrollbarClip, g = api?.__activeGuard;
    if (!g) return null;
    const v = ${VP}.getBoundingClientRect(), bar = document.createElement('div');
    bar.setAttribute('data-testid', 'overlay-scrollbar'); bar.className = 'fixed';
    Object.assign(bar.style, { position: 'fixed', left: (v.right - 10) + 'px', width: '8px', top: (v.top - 40) + 'px',
      height: (v.height + 80) + 'px', zIndex: 5, pointerEvents: 'none' });
    document.body.appendChild(bar);
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const s1 = g.sync(); const clipped = bar.hasAttribute(api.ATTR_CLIP) && !!bar.style.clipPath;
    Object.assign(bar.style, { top: (v.top + 20) + 'px', height: (v.height - 40) + 'px' });
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const s2 = g.sync(); const restored = !bar.hasAttribute(api.ATTR_CLIP) && !bar.style.clipPath;
    bar.remove(); g.sync();
    return { clipped, restored, n1: s1.clippedScrollbars, n2: s2.clippedScrollbars }; })()`);
  return { ok: Boolean(r?.clipped && r.restored && r.n1 === 1 && r.n2 === 0), same: r,
    info: { why: "thanh cuộn thử chèn tạm: hai trang không có thanh cuộn nổi riêng" } };
}

/** sidebar-motion: bấm nút thu thanh bên (sidebar-toggle) thì Prism nhận việc (đặt data-ag-sidebar-motion lên
 *  sidebar-split, gom cột chữ, ô soạn, dải chấm lượt, đầu khung), đo lại sau hai microtask rồi trượt các phần đã dời.
 *  Với cú bấm thật, trình duyệt chạy hết microtask ngay sau trình nghe của Prism, trước khi chủ nhà (replica cũng như
 *  /code) đổi bố cục, nên lần đo không thấy gì dời và Prism trả bố cục cho chủ nhà: hai trang giống nhau ở điểm này.
 *  Nút mở lại trên đầu khung của cả hai chủ nhà không mang mã sidebar-toggle. Có thẻ Overview trong khung thì Prism để
 *  chủ nhà tự lo; replica mở sẵn thẻ này và khi đóng chỉ ẩn nó (hidden) chứ không gỡ, nên trên replica bộ kiểm thử đóng
 *  thẻ rồi tạm tháo phần tử đã ẩn ra khỏi trang trong lúc thử, xong gắn lại đúng chỗ và mở lại. */
async function sidebarMotion(tab) {
  await conversation(tab);
  const SPLIT = `document.querySelector('[data-testid="sidebar-split"]')`;
  const REOPEN = `document.querySelector('[data-testid="cs-open-side"], #ag-header-expand-sb')`;
  const OVERVIEW = `!!document.querySelector('[data-testid="overview-panel"]')?.getClientRects().length`;
  const collapsed = `${SPLIT}.getAttribute('data-collapsed') === 'true'
    || !!document.querySelector('#ag-sidebar-pane[data-collapsed="true"]')`;
  if (await tab.ev(collapsed)) await clickOn(tab, REOPEN, "nút mở thanh bên");
  await tab.until(`!(${collapsed})`, 3000);
  const overview = await tab.ev(OVERVIEW);
  // Ở /code nút này ẩn, bảng tổng quan bật tắt từ menu ⋮ ở đầu khung.
  const flip = async () => {
    const btn = `document.querySelector('[data-testid="toggle-overview-panel"]')`;
    if (await tab.ev(`!!${btn}?.offsetWidth`)) return clickOn(tab, btn, "nút Overview");
    await clickOn(tab, `document.querySelector('[data-testid="cs-head-more"]')`, "menu ⋮");
    await clickOn(tab, `document.querySelector('[data-testid="cs-head-overview"]')`, "Tổng quan");
  };
  if (overview) await flip();
  await tab.until(`!${OVERVIEW}`, 3000);
  const parked = await tab.ev(`(() => { const o = document.querySelector('[data-testid="overview-panel"]');
    if (!o) return false; window.__prismSmPark = [o, o.parentNode, o.nextSibling]; o.remove(); return true; })()`);
  await sleep(400);
  await tab.ev(`(() => { window.__prismSm = { on: 0, moved: new Set() };
    new MutationObserver(() => { if (${SPLIT}.hasAttribute('data-ag-sidebar-motion')) window.__prismSm.on++; })
      .observe(${SPLIT}, { attributes: true, attributeFilter: ['data-ag-sidebar-motion'] });
    const tick = () => { for (const a of document.getAnimations()) if (a.effect?.target) window.__prismSm.moved
      .add(a.effect.target); if (performance.now() - t0 < 500) requestAnimationFrame(tick); };
    const t0 = performance.now(); requestAnimationFrame(tick); return 1; })()`);
  const c = await centerOf(tab, `document.querySelector('[data-testid="sidebar-toggle"]')`, "nearest");
  await tab.click(c[0], c[1]);
  await sleep(700);
  const run = await tab.ev(`(() => { const conv = document.querySelector('[data-testid="conversation-view"]');
    const m = window.__prismSm.moved;
    return { engaged: window.__prismSm.on > 0, collapsed: ${collapsed},
      slid: { chat: m.has(${VP}.firstElementChild), composer: m.has(conv.lastElementChild.firstElementChild),
        rail: m.has(conv.firstElementChild) },
      cleared: !${SPLIT}.hasAttribute('data-ag-sidebar-motion') }; })()`);
  await clickOn(tab, REOPEN, "nút mở thanh bên");
  run.reopened = Boolean(await tab.until(`!(${collapsed})`, 3000));
  if (parked) await tab.ev(`(() => { const [o, p, n] = window.__prismSmPark; p.insertBefore(o, n); return 1; })()`);
  if (overview) await flip();
  await sleep(400);
  return { ok: run.engaged && run.collapsed && run.cleared && run.reopened, same: run,
    info: { overviewClosedForTest: overview, hiddenOverviewParked: parked } };
}

/** b10-3-middle-autoscroll: bấm chuột giữa trên khung hội thoại bật cuộn tự do (tâm ngắm), kéo chuột thì cuộn, Esc
 *  thoát; bấm chuột giữa trên nút thì không bật. */
async function middleAutoscroll(tab) {
  await conversation(tab);
  await toMiddle(tab);
  await sleep(300);
  const RET = `document.querySelector('.ag-cs-mid-scroll-reticle')`;
  const shownRet = `(() => { const r = ${RET}; return !!r && r.isConnected && getComputedStyle(r).display !== 'none'
    && getComputedStyle(r).visibility !== 'hidden'; })()`;
  // Điểm trên chữ của khung hội thoại (không trúng nút, liên kết hay thẻ nổi đè lên khung).
  const v = await tab.ev(`(() => { const vp = ${VP}, b = vp.getBoundingClientRect();
    for (let fy = 0.5; fy > 0.15; fy -= 0.05) for (const fx of [0.5, 0.4, 0.6]) {
      const x = b.x + b.width * fx, y = b.y + b.height * fy, h = document.elementFromPoint(x, y);
      if (h && vp.contains(h) && !h.closest('button,a,[role="button"],input,textarea,pre')) return [x, y];
    }
    return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await press(tab, v[0], v[1], { button: "middle" });
  const started = Boolean(await tab.until(shownRet, 1500));
  const t0 = await scrollTop(tab);
  for (let dy = 20; dy <= 140; dy += 20) { await mouse(tab, "mouseMoved", v[0], v[1] + dy); await sleep(40); }
  await sleep(700);
  const t1 = await scrollTop(tab);
  await tab.key(...ESC);
  const exited = Boolean(await tab.until(`!${shownRet}`, 1500));
  const t2 = await scrollTop(tab);
  await sleep(300);
  const still = (await scrollTop(tab)) === t2;
  // Chuột giữa trên một nút của khung (nút sao chép của lượt): Prism không giành.
  const btn = `[...document.querySelectorAll('[data-testid="conversation-view"] button')].find((b) => {
    const r = b.getBoundingClientRect(); return r.width > 8 && r.top > 80 && r.bottom < innerHeight - 200; })`;
  const c = await centerOf(tab, btn, "center");
  await press(tab, c[0], c[1], { button: "middle" });
  const buttonIgnored = !(await tab.until(shownRet, 600));
  await tab.key(...ESC);
  return { ok: started && t1 > t0 && exited && still && buttonIgnored,
    same: { started, scrolled: t1 > t0, exitedByEsc: exited, stopsAfterExit: still, buttonIgnored },
    info: { scroll: [t0, t1, t2] } };
}

export const ENHANCER_CH15_CHECKS = [
  { name: "gập khối code dài (≥48 dòng), không tự gập", upstream: "host-enhancer (code fold)", run: codeFold },
  // Trước mục lục: mở mục lục lần đầu thì Prism gắn bảng mục lục làm con cuối của conversation-view (cả hai chủ
  // nhà), từ đó sidebar-motion không còn thấy ô soạn ở con cuối và để chủ nhà tự lo việc thu thanh bên.
  { name: "thu thanh bên: Prism nhận việc rồi trả bố cục cho chủ nhà", upstream: "sidebar-motion",
    run: sidebarMotion },
  { name: "dải chấm lượt: mục lục câu hỏi, lọc, bấm nhảy, Esc", upstream: "host-enhancer (navigator outline)",
    run: navOutline },
  { name: "Alt+↑/↓ nhảy lượt kể cả khi con trỏ trong khối code", upstream: "host-enhancer (Alt+Up/Down)",
    run: altJump },
  { name: "nút về cuối: Prism lướt nhanh xuống đáy", upstream: "host-enhancer (scroll-to-bottom glide)",
    run: scrollBottomGlide },
  { name: "chỉ mục bảng kiểu của chủ nhà", upstream: "host-style-index", run: styleIndex },
  { name: "cắt thanh cuộn nổi theo khung hội thoại", upstream: "overlay-scrollbar-clip", run: scrollbarClip },
  { name: "chuột giữa: cuộn tự do, Esc thoát, nút không bị giành", upstream: "b10-3-middle-autoscroll",
    run: middleAutoscroll },
];
