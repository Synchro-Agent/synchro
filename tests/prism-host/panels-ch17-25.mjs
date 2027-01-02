// Kiểm thử hành vi của năm kênh Prism quanh ô soạn và các khung: Ch19 customAssets (custom.css, phông terminal), Ch18
// sidePanelVtabs (thẻ dọc của khung bên phải), Ch17 projectPartitions (phân vùng dự án ở thanh bên), Ch25
// composerDrafts (bản nháp ô soạn) và Ch24 contextGuard (tự thu gọn khi ngữ cảnh gần đầy). Chạy y hệt trên /code của
// Levitate và trên replica gốc (tests/prism-host/run.mjs, PRISM_SUITE=panels, so phần `same`). Mỗi mục ứng với một bộ
// test upstream vốn dựng DOM giả rồi gọi thẳng mã của kênh; ở đây là chính kênh do daemon giao vào trang thật, bật /
// tắt bằng công tắc thật của Dock, thao tác bằng chuột / phím thật, đọc DOM, tệp trên đĩa và trạng thái mà Prism để
// lại. Phần `same` không chứa chữ hiển thị (replica tiếng Anh, /code tiếng Việt). Bản cài mới tắt cả năm kênh; mỗi mục
// tự tắt lại.
//
// Mỗi tab có tab.install (run.mjs): root là thư mục cài mà daemon đọc custom.css / ghi project-partitions.json
// (replica: bản chép của cây upstream; /code: thư mục Prism của tài khoản giả lập), home là thư mục nhà của daemon
// (bản nháp nằm ở <home>/.gemini/config). /code có thêm base, cookie, db, uid để dựng dữ liệu ngữ cảnh cho Ch24.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sleep } from "../prism-ref/lib.mjs";
import { centerOf, clickOn, EDITOR, J, mouse, REPLICA_CONV, shot, STEPS } from "./enhancer-lib.mjs";
import { clickAt, clickDock, closeOverlays, cfgOf, dockTab, inDock } from "./stage-lib.mjs";

const SW = (key) => `[data-testid="prism-dock-${key}-switch"]`;
const html = (attr) => `document.documentElement.getAttribute(${J(attr)})`;

// Thẻ Không gian làm việc của Dock chia ba thẻ con (dock-tab-workspace.js: telemetry, models, sidebar); công tắc của
// thẻ con khác bị ẩn.
const WS_SUB = { contextGuard: "telemetry", composerDrafts: "models", projectPartitions: "sidebar",
  sidePanelVerticalTabs: "sidebar" };

/** Bật / tắt một công tắc của Dock nếu nó chưa ở trạng thái muốn, đợi cấu hình trong trang đổi theo. */
async function flip(tab, dockId, key, on, cfgWant) {
  const sub = dockId === "workspace" ? WS_SUB[key] : null;
  // Dock vẽ lại thẻ khi trạng thái daemon về: cú bấm trúng lúc đó mất theo công tắc cũ, có khi Dock cũng đóng. Mở lại
  // thẻ, đọc công tắc và cấu hình, chưa đúng thì bấm lại như người dùng.
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) {
    await dockTab(tab, dockId);
    if (sub && (await tab.ev(`${inDock(`[data-subtab="${sub}"]`)}?.getAttribute('aria-selected')`)) !== "true") {
      await clickDock(tab, `[data-subtab="${sub}"]`);
      await sleep(500);
    }
    const now = await tab.ev(`${inDock(SW(key))}?.getAttribute('aria-checked')`);
    if (now !== String(on)) await clickDock(tab, SW(key));
    const want = `(() => { const c = window.__agPrism?.getState?.()?.cfg || {};
      return Object.entries(${J(cfgWant)}).every(([k, v]) => c[k] === v); })()`;
    ok = Boolean(await tab.until(want, 8000));
    if (ok) { await sleep(700); ok = await tab.ev(want); }
    if (!ok) console.warn("[panels] công tắc chưa ăn:", tab.side, key, "đang", now, "muốn", on);
  }
  await closeOverlays(tab);
  return ok;
}

/** Chọn một giá trị ở ô chọn của Dock như người dùng đổi ô chọn (giá trị + sự kiện change). */
async function pickDock(tab, dockId, key, value) {
  await dockTab(tab, dockId);
  const sel = inDock(`[data-testid="prism-dock-${key}-select"]`);
  await clickAt(tab, sel, "Dock " + key);
  await tab.ev(`(() => { const s = ${sel}; s.value = ${J(value)};
    s.dispatchEvent(new Event('change', { bubbles: true })); s.blur(); })()`);
  return Boolean(await tab.until(`window.__agPrism?.getState?.()?.cfg?.[${J(key)}] === ${J(value)}`, 20000));
}

// ── Ch19 customAssets ────────────────────────────────────────────────────────────────────────────────────────────
// custom.css theo mẫu của upstream (custom-css-io.cjs: DEFAULT_CUSTOM_CSS_TEMPLATE, ví dụ 2 "theme tokens override"),
// thêm một @import mà Prism phải bỏ và một luật nhìn thấy được trong ảnh: chữ của danh sách phiên mang màu nhấn đó.
const css = (accent) => `/* custom.css của người dùng */\n@import url("https://example.com/remote.css");\n`
  + `html:root[data-ag-cs-style][data-ag-cs-style] {\n  --ag-cs-accent: ${accent} !important;\n`
  + `  --primary: ${accent} !important;\n}\n`
  + `[data-testid="conversation-list-sidebar"] * {\n  color: ${accent} !important;\n}\n`;
const ACCENT = `getComputedStyle(document.documentElement).getPropertyValue('--ag-cs-accent').trim().toLowerCase()`;
const USER_CSS = `document.getElementById('ag-prism-custom-css')`;
const CA_STATE = `(() => { const s = window.__agPrismCustomAssets?.getState?.()?.customCss; const e = ${USER_CSS};
  return { status: s?.status ?? null, blockedImports: s?.blockedImports ?? null,
    last: e ? e === document.head.lastElementChild : null, attr: ${html("data-ag-prism-custom-css")},
    accent: ${ACCENT}, text: getComputedStyle(document.evaluate('.//text()[normalize-space()]/..',
      document.querySelector('[data-testid="conversation-row-sidebar"]'), null, 9).singleNodeValue).color }; })()`;
const XTERM_FONTS = `[...(window.__agXtermInstances || [])].map((t) => t.options.fontFamily)`;
const VTABS_RESIDUE = `(() => { let attrs = 0, cls = 0;
  for (const e of document.querySelectorAll('*')) {
    for (const a of e.attributes) if (a.name.startsWith('data-ag-vtabs')) attrs++;
    if ([...e.classList].some((c) => c.startsWith('ag-cs-vtabs'))) cls++;
  }
  return { attrs, cls, styles: document.querySelectorAll('style[id*="vtabs"]').length }; })()`;

// ── Ch18 sidePanelVtabs ──────────────────────────────────────────────────────────────────────────────────────────
// Replica của upstream không có khung bên phải; bộ test upstream (side-panel-vtabs.test.mjs, createVtabsTestEnv) dựng
// một khung đúng hình của chủ nhà gốc: thanh thẻ [data-side-panel-strip] với các .agy-aux-tab[role=tab][data-tab-id]
// và thân [data-side-panel-body], đặt trong aux-pane-split. Ở replica dựng đúng khung đó, trước khi bật kênh.
const REPLICA_SIDE_PANEL = `(() => {
  if (document.querySelector('[data-test-side-panel]')) return true;
  const split = document.querySelector('[data-testid="aux-pane-split"]');
  if (!split) return false;
  const host = document.createElement('div');
  host.setAttribute('data-test-side-panel', '1');
  host.style.cssText = 'width:560px;flex:0 0 560px;display:flex;flex-direction:column;'
    + 'border-left:1px solid rgba(148,163,184,.18)';
  const strip = document.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  strip.style.cssText = 'display:flex;align-items:center;gap:4px;padding:4px 8px;height:40px';
  const list = document.createElement('div');
  list.style.cssText = 'display:flex;gap:2px';
  const mk = (id, label, sel) => {
    const t = document.createElement('div');
    t.className = 'agy-aux-tab'; t.setAttribute('role', 'tab'); t.setAttribute('data-tab-id', id);
    t.setAttribute('aria-selected', String(sel));
    const s = document.createElement('span'); s.className = 'tab-title'; s.textContent = label;
    t.append(s); return t;
  };
  list.append(mk('doc-1', 'plan.md', true), mk('doc-2', 'spec.md', false));
  strip.append(list);
  const body = document.createElement('div');
  body.setAttribute('data-side-panel-body', 'true'); body.style.cssText = 'flex:1;padding:16px';
  body.textContent = 'plan.md';
  host.append(strip, body); split.append(host);
  return true; })()`;
const VT = `window.__agPrismSidePanelVtabs`;
const VT_STATE = `(() => { const s = ${VT}?.getState?.(); if (!s) return null;
  return JSON.parse(JSON.stringify(s, (k, v) => (v instanceof Node ? undefined : v))); })()`;

/** Gọi API của Synchro trong trang /code. */
const post = (tab, url, body) => tab.ev(`fetch(${J(url)}, { method: 'POST', headers: { 'content-type':
  'application/json' }, body: ${J(J(body))} }).then(async (r) => ({ ok: r.ok, body: await r.json() }))`);

/** Mở khung bên phải của bên đó với plan.md (đang chọn) và spec.md. Replica: dựng khung. /code: phiên mới, bấm nút Tệp
 *  của chủ nhà, hai tệp có sẵn trong workspace được mở bằng cách bấm ở cây thư mục, mỗi tệp thành một thẻ. */
async function sidePanel(tab) {
  if (tab.side === "replica") return tab.ev(REPLICA_SIDE_PANEL);
  // Khung Terminal còn mở từ mục trước làm hội thoại hẹp, nút Tệp ở đầu khung ẩn đi: mở bằng nút + của dải thẻ.
  if (await tab.ev(`!!document.querySelector('[data-testid="cs-pane-files"]')?.offsetWidth`))
    await clickOn(tab, `document.querySelector('[data-testid="cs-pane-files"]')`, "nút Tệp");
  else {
    await clickOn(tab, `document.querySelector('[data-testid="cs-pane-add"]')`, "nút +");
    await tab.until(`!!document.querySelector('[data-testid="cs-pane-add-files"]')`, 5000);
    await clickOn(tab, `document.querySelector('[data-testid="cs-pane-add-files"]')`, "mục Tệp");
  }
  const sid = await tab.until(`(location.hash.match(/s=(\\d+)/) || [])[1]`, 15000);
  for (const [f, content] of [["plan.md", "# Kế hoạch\n\n1. Sửa lỗi đăng nhập\n2. Viết kiểm thử\n"],
    ["spec.md", "# Đặc tả\n\nĐăng nhập bằng email và mật khẩu.\n"]]) {
    const r = await post(tab, "/api/ws", { op: "write", sid: String(sid), path: f, content });
    if (!r.ok) throw new Error("không ghi được tệp vào workspace giả lập: " + J(r.body));
  }
  await clickOn(tab, `document.querySelector('.fp-search button')`, "Làm mới cây thư mục");
  for (const f of ["spec.md", "plan.md"]) {
    await tab.until(`!!document.querySelector('.fp-row[title="${f}"]')`, 15000);
    await clickOn(tab, `document.querySelector('.fp-row[title="${f}"]')`, f);
    await tab.until(`document.querySelector('[data-tab-id="${f}"]')?.getAttribute('aria-selected') === 'true'`, 15000);
    if (f === "spec.md") await clickOn(tab, `document.querySelector('[data-tab-id="files"]')`, "thẻ Tệp");
  }
  return Boolean(await tab.until(`!!document.querySelector('.fp-ed .view-lines')?.textContent`, 30000));
}

// Những gì nằm trong dải thẻ dọc: thẻ (theo data-tab-id) và nút của chủ nhà bị xếp lẫn vào đó (phải không có); thân
// khung chỉ có một cột. Bản gốc không có cụm nút nào trên dải (cluster null); ở /code nút phóng to và đóng khung nằm
// ngoài vỏ khung, phía trên dải thẻ dọc (header).
const VT_STRIP = `(() => { const s = document.querySelector('[data-side-panel-strip]');
  const b = document.querySelector('[data-side-panel-body]').getBoundingClientRect(), r = s.getBoundingClientRect();
  const top = ['toggle-maximize-pane', 'cs-pane-close'].map((t) => document.querySelector('[data-testid="' + t + '"]'));
  return { tabs: [...s.querySelectorAll('[role="tab"]')].map((t) => t.getAttribute('data-tab-id')),
    strayButtons: [...s.querySelectorAll('button')].filter((x) => !x.closest('[role="tab"],[class*="ag-cs-vtabs"]'))
      .length, beside: Math.abs(b.right - r.left) <= 1, body: Math.round(b.width),
    cluster: !!document.querySelector('[data-ag-vtabs-top-cluster="1"]'),
    header: top.every((x) => x && !x.closest('.agy-inset-shell') && x.getBoundingClientRect().bottom <= r.top + 1),
    // Khung Tệp giữ nguyên trong DOM khi xem thẻ khác: chỉ cây đang thấy mới là cột thứ hai.
    trees: [...document.querySelectorAll('.fp-tree')].filter((x) => x.offsetWidth).length }; })()`;

// ── Ch17 projectPartitions ───────────────────────────────────────────────────────────────────────────────────────
const PP = `window.__agPrismProjectPartitions`;
const PP_TREE = `(() => { const r = document.querySelector('.ag-prism-partitions-root');
  if (!r) return null;
  return { parent: r.parentElement?.getAttribute('data-testid') ?? null,
    first: r.parentElement?.firstElementChild === r,
    sections: [...r.querySelectorAll('.ag-prism-part-section')].map((s) => ({
      collapsed: s.getAttribute('data-collapsed'), empty: !!s.querySelector('.ag-prism-part-empty'),
      expanded: s.querySelector('.ag-prism-part-sec-toggle')?.getAttribute('aria-expanded') ?? null })) }; })()`;
// Người dùng có nhìn thấy cây không: điểm giữa của từng đầu phân vùng phải trúng chính cây (không bị cuộn khuất, che,
// hay gỡ mất), và cây nằm trên phiên đầu tiên.
const PP_SEEN = `(() => { const r = document.querySelector('.ag-prism-partitions-root');
  const heads = r ? [...r.querySelectorAll('.ag-prism-part-sec-toggle')] : [];
  return heads.length === 2 && heads.every((h) => { const b = h.getBoundingClientRect();
    return b.height > 0 && r.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }); })()`;
const PP_NAMES = `[...document.querySelectorAll('.ag-prism-partitions-root .ag-prism-part-sec-title')]
  .map((e) => e.textContent.trim())`;
// Đếm các setInterval còn sống của trang (tên hàm + chu kỳ), cài trước khi trang chạy, để thấy vòng hỏi lúc có tiêu
// điểm của partitions-client (bộ upstream memory-leak-and-swarm-dedup đếm đúng các lời gọi setInterval này).
const INTERVAL_PROBE = `(() => { const live = window.__panelIv = new Map();
  const si = window.setInterval.bind(window), ci = window.clearInterval.bind(window);
  window.setInterval = function (fn, ms, ...a) { const id = si(fn, ms, ...a);
    live.set(id, ((fn && fn.name) || '?') + ':' + (Number(ms) || 0)); return id; };
  window.clearInterval = function (id) { live.delete(id); return ci(id); }; })()`;
const LIVE_IV = `[...window.__panelIv.values()]`;

/** Mở cửa sổ mới cùng trang của bên đó, có đếm setInterval; đợi Prism gắn. */
async function freshWithIntervals(tab, url, ready) {
  const f = await tab.fresh(INTERVAL_PROBE, { url, ready });
  f.side = tab.side;
  await f.P("Page.bringToFront");
  await sleep(9000);
  return f;
}
/** Phần chênh giữa hai danh sách (đa tập). */
const minus = (a, b) => {
  const r = [...a];
  for (const x of b) { const i = r.indexOf(x); if (i >= 0) r.splice(i, 1); }
  return r;
};

// ── Ch25 composerDrafts ──────────────────────────────────────────────────────────────────────────────────────────
const DRAFT = "Bản nháp chưa gửi: sửa lỗi đăng nhập";
const CONV_CID = `document.querySelector('[data-testid="conversation-view"][data-cascade-id]')
  ?.getAttribute('data-cascade-id')`;
const draftsFile = (tab) => path.join(tab.install.home, ".gemini", "config", "obsidian-prism-drafts.json");
const draftsOnDisk = (tab) => {
  try { return JSON.parse(fs.readFileSync(draftsFile(tab), "utf8")).entries ?? {}; }
  catch (e) { if (e.code !== "ENOENT") console.warn("[drafts]", e.message); return {}; }
};

/** Hội thoại có nội dung của bên đó: replica mở hội thoại mặc định, /code mở phiên mà run.mjs chọn. */
async function openConversation(tab) {
  if (tab.side === "replica") {
    await tab.navigate(REPLICA_CONV, `${STEPS}.length >= 3`, 60000);
  } else {
    await tab.ev(`location.hash = 's=${tab.install.sid}'`);
  }
  if (!(await tab.until(`!!${CONV_CID} && !!${EDITOR}`, 30000))) throw new Error("không mở được hội thoại");
  await sleep(2500);
  return { url: await tab.ev("location.href"), cid: await tab.ev(CONV_CID) };
}

/** Xóa sạch ô soạn bằng phím thật (chọn hết, Backspace). */
async function clearEditor(tab) {
  await clickOn(tab, EDITOR, "ô soạn");
  await tab.ev(`document.execCommand('selectAll')`);
  await tab.key("Backspace", "Backspace", 8);
  await sleep(400);
}

// ── Ch24 contextGuard ────────────────────────────────────────────────────────────────────────────────────────────
const CG = `window.__agPrismContextGuard`;
const BANNER = `document.querySelector('[data-testid="ag-prism-context-guard-countdown"]')`;
const PCT = `document.getElementById('ag-prism-pulse-bar')?.shadowRoot?.getElementById('context-percent')?.textContent`;
const CG_BRIEF = `(() => { const b = ${BANNER}; const s = ${CG}?.getDebugState?.() || {};
  return { banner: !!b, pctInText: b ? /\\b86\\s*%/.test(b.innerText) : null,
    acts: b ? [...b.querySelectorAll('[data-ag-pcg-act]')].map((x) => x.getAttribute('data-ag-pcg-act')) : [],
    primary: b?.querySelector('[data-primary="1"]')?.getAttribute('data-ag-pcg-act') ?? null,
    countdown: !!s.countdownActive, threshold: s.threshold ?? null }; })()`;
// Replica: hội thoại mặc định có công tắc "ống nghiệm 86%" trong ngăn mô phỏng (replica.js: toggle-vial-high), và bản
// chụp số liệu của nó không mang mã hội thoại, mà Ch24 chỉ tin số liệu đúng hội thoại đang mở (P1-1 của upstream). Bộ
// kiểm thử gắn mã hội thoại đang mở vào câu trả lời số liệu của replica, như chủ nhà gốc trả. Replica không có máy chủ
// ngôn ngữ nên daemon trả "renderer_ls_unavailable"; số mô phỏng của replica (agPulseHost) chỉ tới thanh đo khi Prism
// gắn sau replica.js, mà ở cửa sổ mới Prism gắn trước. Gặp câu trả lời đó thì đưa đúng số mô phỏng ấy cho Prism.
const REPLICA_METRICS_CID = `(() => {
  const orig = window.__agPrismMetricsCall;
  if (typeof orig !== 'function' || orig.__panelWrap) return;
  const w = (raw) => {
    const res = window.__agPrismMetricsResolve;
    window.__agPrismMetricsResolve = function (id, snap) {
      window.__agPrismMetricsResolve = res;
      const cid = ${CONV_CID} || '';
      const sim = window.agPulseHost, noHost = snap?.error === 'renderer_ls_unavailable' && !sim?.__prismFallback;
      const own = (x) => (x && !x.conversationId ? { ...x, conversationId: cid } : x);
      if (!noHost || typeof sim?.getMetrics !== 'function') return res.call(this, id, own(snap));
      return Promise.resolve(sim.getMetrics()).then((m) => res.call(this, id, own(m)));
    };
    return orig(raw);
  };
  w.__panelWrap = true; window.__agPrismMetricsCall = w; })()`;
const VIAL = `document.querySelector('#wb-sim-drawer [data-sim-action="toggle-vial-high"]')`;

/** Replica: bật "ống nghiệm 86%" bằng ngăn mô phỏng của chính replica (mở ngăn, bấm, đóng ngăn). */
async function replicaVial(tab) {
  await clickOn(tab, `document.getElementById('sim-toggle-drawer')`, "ngăn mô phỏng");
  await clickOn(tab, VIAL, "ống nghiệm 86%");
  await clickOn(tab, `document.getElementById('sim-toggle-drawer')`, "ngăn mô phỏng");
}

const sqlite = (db, q) => execFileSync("sqlite3", ["-json", db, q], { encoding: "utf8" });
const sqlRows = (db, q) => JSON.parse(sqlite(db, q) || "[]");

/**
 * /code: phiên của run.mjs đang ở 86% ngữ cảnh. Sổ model của máy giả lập không có cỡ cửa sổ ngữ cảnh (nhà cung cấp giả
 * không báo), nên đặt cỡ 200 000 cho model của phiên như nhà cung cấp thật báo, và nâng số token vào của lời gọi cuối
 * để phần đã dùng là 86%; nạp lại sổ model của máy chủ bằng một thao tác quản trị không đổi gì (ghim như đang ghim).
 * Trả hàm trả lại như cũ.
 */
async function contextAt86(tab) {
  const { db, uid, sid, base, cookie } = tab.install;
  const [last] = sqlRows(db, `SELECT id, model, input, cache_read, cache_write, output FROM code_usage
    WHERE user_id = '${uid}' AND sid = ${sid} AND sub = '' ORDER BY id DESC LIMIT 1`);
  const [reg] = sqlRows(db, `SELECT ctx, pinned FROM model_registry WHERE key = '${last.model}'`);
  const reload = async () => {
    const r = await fetch(base + "/api/admin/models", { method: "POST",
      headers: { "content-type": "application/json", origin: base, cookie: `synchro_session=${cookie}` },
      body: J({ action: "pin", key: last.model, on: Boolean(reg.pinned) }) });
    if (!r.ok) throw new Error("không nạp lại được sổ model: " + r.status);
  };
  const used = Math.round(200000 * 0.86) - last.cache_read - last.cache_write - last.output;
  sqlite(db, `UPDATE model_registry SET ctx = 200000 WHERE key = '${last.model}';
    UPDATE code_usage SET input = ${used} WHERE id = ${last.id}`);
  await reload();
  return async () => {
    sqlite(db, `UPDATE model_registry SET ctx = ${reg.ctx ?? "NULL"} WHERE key = '${last.model}';
      UPDATE code_usage SET input = ${last.input} WHERE id = ${last.id}`);
    await reload();
  };
}

/** Đợi Ch24 dựng đếm ngược. Ch24 lấy mẫu theo các thay đổi DOM của trang; trang đứng yên thì gọi evaluateNow của chính
 *  nó (lời gọi Prism dùng khi số liệu về). */
async function awaitCountdown(tab) {
  if (await tab.until(`!!${BANNER}`, 12000)) return { nudged: false, seen: true };
  const seen = await tab.until(`(void ${CG}?.evaluateNow?.(), !!${BANNER})`, 15000);
  return { nudged: true, seen: Boolean(seen) };
}

export const PANELS_CHECKS = [
  {
    // Ch19: bật "Phông & Kiểu tùy chỉnh" trong thẻ Giao diện của Dock (mặc định bật custom.css). Prism đọc custom.css
    // của thư mục cài, bỏ @import, gắn #ag-prism-custom-css làm thẻ cuối của <head> (đè mọi kiểu khác). Sửa tệp rồi
    // bấm "Nạp lại" trong Dock: kiểu mới thay ngay. Trên web người dùng không có thư mục cài để sửa tệp này: chỉ chạy
    // được trên máy giả lập (danh sách bỏ ở cuối tệp).
    name: "custom.css: bật trong Dock, gắn cuối <head>, bỏ @import, nạp lại sau khi sửa tệp",
    upstream: "custom-css-fonts",
    run: async (tab) => {
      const file = path.join(tab.install.root, "custom.css");
      fs.writeFileSync(file, css("#f5a524"));
      await closeOverlays(tab);
      const before = await tab.ev(`!!${USER_CSS}`);
      const on = await flip(tab, "appearance", "customAssets", true, { customCss: "on" });
      const mounted = await tab.until(`${ACCENT} === '#f5a524'`, 20000);
      // Kênh khác vừa giao thẻ kiểu của nó có thể đứng sau trong chốc lát: Prism phải tự đưa custom.css về cuối.
      await tab.until(`${USER_CSS} === document.head.lastElementChild`, 10000);
      const first = await tab.ev(CA_STATE);
      await shot(tab, "custom-css-on", { narrow: true });
      fs.writeFileSync(file, css("#22c55e"));
      await dockTab(tab, "appearance");
      await clickDock(tab, '[data-testid="prism-custom-css-reload"]');
      const reloaded = await tab.until(`${ACCENT} === '#22c55e'`, 20000);
      const second = await tab.ev(CA_STATE);
      await closeOverlays(tab);
      const same = { before, on, mounted: Boolean(mounted), first, reloaded: Boolean(reloaded), second };
      return { ok: !before && on && Boolean(mounted) && Boolean(reloaded) && first.last && first.blockedImports === 1
        && second.accent === "#22c55e" && first.text === "rgb(245, 165, 36)"
        && second.text === "rgb(34, 197, 94)", same };
    },
  },
  {
    // Ch19 terminal-font-sync: chọn JetBrains Mono ở "Phông terminal". Prism đánh dấu <html> và đặt
    // options.fontFamily cho từng terminal xterm của chủ nhà (tìm qua window.__agXtermInstances). /code mở terminal
    // của phiên trước; replica của upstream không có terminal xterm nên chỉ so phần đánh dấu.
    name: "Phông terminal JetBrains Mono: Prism đặt phông cho terminal xterm của chủ nhà",
    upstream: "custom-css-fonts",
    run: async (tab) => {
      let fontsBefore = null;
      if (tab.side === "code") {
        await clickOn(tab, `document.querySelector('[data-testid="cs-pane-terminal"]')`, "nút Terminal");
        const open = await tab.until(`(window.__agXtermInstances?.size ?? 0) > 0`, 20000);
        if (!open) throw new Error("terminal chưa mở");
        fontsBefore = await tab.ev(XTERM_FONTS);
        tab.xtermFontsBefore = fontsBefore;
      }
      const picked = await pickDock(tab, "appearance", "terminalFont", "jetbrains");
      const marked = await tab.until(`${html("data-ag-cs-terminal-font")} === 'jetbrains'`, 15000);
      const fonts = tab.side === "code"
        ? await tab.until(`(() => { const f = ${XTERM_FONTS};
          return f.length && f.every((x) => /JetBrains Mono/.test(x)) && f; })()`, 15000) : null;
      await shot(tab, "terminal-font");
      await closeOverlays(tab);
      await sleep(800);
      await shot(tab, "terminal-font-dong-dock"); // Dock che gần hết terminal: ảnh thứ hai để thấy chữ của nó
      const same = { picked, marked: Boolean(marked) };
      const info = tab.side === "code" ? { fontsBefore, fonts } : "replica của upstream không có terminal xterm";
      return { ok: picked && Boolean(marked) && (tab.side !== "code" || Boolean(fonts)), same, info };
    },
  },
  {
    // Tắt "Phông & Kiểu tùy chỉnh": không còn thẻ kiểu của custom.css, không còn đánh dấu trên <html>, terminal về
    // phông cũ (CUSTOM_ASSETS_REMOVE_EXPRESSION / destroy() của upstream: không để lại gì).
    name: "Tắt Phông & Kiểu tùy chỉnh: không còn kiểu, đánh dấu, terminal về phông cũ",
    upstream: "custom-css-fonts",
    run: async (tab) => {
      const off = await flip(tab, "appearance", "customAssets", false,
        { customCss: "off", uiFont: "default", terminalFont: "default" });
      const gone = await tab.until(`!${USER_CSS} && !${html("data-ag-cs-terminal-font")}
        && !${html("data-ag-prism-custom-css")}`, 15000);
      const restored = tab.side === "code"
        ? await tab.until(`JSON.stringify(${XTERM_FONTS}) === ${J(J(tab.xtermFontsBefore))}`, 15000) : true;
      const same = { off, gone: Boolean(gone), accentBack: (await tab.ev(ACCENT)) !== "#22c55e" };
      return { ok: off && Boolean(gone) && Boolean(restored) && same.accentBack, same,
        info: tab.side === "code" ? { xtermRestored: Boolean(restored) } : undefined };
    },
  },
  {
    // Ch18: bật "Tab dọc bên phải" trong thẻ Không gian làm việc của Dock. Prism nhận khung bên phải qua hai mốc của
    // chủ nhà và dựng dải thẻ dọc ở mép phải; nút thu gọn đưa dải về 42px, bấm lại mở ra; kéo sash đổi bề rộng và lưu.
    name: "Thẻ dọc khung bên phải: bật trong Dock, thu gọn / mở rộng, kéo sash",
    upstream: "side-panel-vtabs",
    run: async (tab) => {
      const panel = await sidePanel(tab);
      const on = await flip(tab, "workspace", "sidePanelVerticalTabs", true, { sidePanelVerticalTabs: "on" });
      let mounted = await tab.until(`${VT}?.getState?.()?.mounted === true`, 10000);
      // Replica dựng khung sau khi trang đứng yên: khi Prism chưa thấy, gọi sync() (Prism tự gọi khi DOM đổi).
      const synced = !mounted;
      if (!mounted) mounted = await tab.until(`(void ${VT}?.sync?.(), ${VT}?.getState?.()?.mounted === true)`, 30000);
      await sleep(1200);
      const s0 = await tab.ev(VT_STATE);
      const strip = await tab.ev(VT_STRIP);
      await shot(tab, "vtabs-expanded", { narrow: true });
      await clickOn(tab, `document.querySelector('.ag-cs-vtabs-toggle')`, "nút thu gọn thẻ dọc");
      const collapsed = await tab.until(`${VT}.getState().collapsed === true`, 8000);
      await sleep(900);
      const s1 = await tab.ev(VT_STATE);
      const aria1 = await tab.ev(`document.querySelector('.ag-cs-vtabs-toggle')?.getAttribute('aria-expanded')`);
      await shot(tab, "vtabs-collapsed");
      await clickOn(tab, `document.querySelector('.ag-cs-vtabs-toggle')`, "nút mở thẻ dọc");
      const expanded = await tab.until(`${VT}.getState().collapsed === false`, 8000);
      await sleep(900);
      // Sash ở mép trái của dải thẻ dọc: kéo sang trái 40px thì dải rộng thêm, bề rộng mới được lưu.
      const at = await centerOf(tab, `document.querySelector('.ag-cs-vtabs-sash')`);
      let drag = null;
      if (at) {
        const w0 = (await tab.ev(VT_STATE)).expandedWidth;
        await mouse(tab, "mouseMoved", at[0], at[1]);
        await mouse(tab, "mousePressed", at[0], at[1], { buttons: 1 });
        for (let i = 1; i <= 8; i++) await mouse(tab, "mouseMoved", at[0] - i * 5, at[1], { buttons: 1 });
        await mouse(tab, "mouseReleased", at[0] - 40, at[1]);
        await sleep(600);
        const w1 = (await tab.ev(VT_STATE)).expandedWidth;
        const stored = await tab.ev(`Object.keys(localStorage).filter((k) => k.startsWith('ag-prism:side-panel-vtabs'))
          .map((k) => [k, localStorage.getItem(k)])`);
        drag = { wider: w1 > w0, stored: stored.some(([, v]) => v === String(w1)) };
      }
      const same = { panel: Boolean(panel), on, mounted: Boolean(mounted), docs: strip.tabs.length >= 2,
        strayButtons: strip.strayButtons, cluster: strip.cluster, beside: strip.beside,
        collapsed0: s0?.collapsed ?? null, collapsed: Boolean(collapsed), width: s1?.effectiveWidth ?? null, aria1,
        expanded: Boolean(expanded), drag };
      return { ok: on && Boolean(mounted) && s0.tabCount >= 2 && !strip.strayButtons && strip.beside
        && (tab.side !== "code" || (strip.trees === 0 && strip.header))
        && !strip.cluster
        && Boolean(collapsed) && same.width === 42
        && Boolean(expanded) && Boolean(drag?.wider && drag?.stored), same, info: { synced, strip } };
    },
  },
  {
    // Tắt "Tab dọc bên phải": không còn thuộc tính data-ag-vtabs-*, lớp ag-cs-vtabs-* hay thẻ kiểu của kênh
    // (SIDE_PANEL_VTABS_REMOVE_EXPRESSION của upstream: không để lại gì).
    name: "Tắt thẻ dọc: không còn thuộc tính, lớp hay kiểu nào của kênh",
    upstream: "side-panel-vtabs",
    run: async (tab) => {
      const off = await flip(tab, "workspace", "sidePanelVerticalTabs", false, { sidePanelVerticalTabs: "off" });
      const clean = await tab.until(`(() => { const r = ${VTABS_RESIDUE};
        return !r.attrs && !r.cls && !r.styles && r; })()`, 15000);
      const residue = await tab.ev(VTABS_RESIDUE);
      if (tab.side === "replica") await tab.ev(`document.querySelector('[data-test-side-panel]')?.remove()`);
      else {
        await clickOn(tab, `document.querySelector('[data-testid="cs-pane-close"]')`, "đóng khung");
      }
      return { ok: off && Boolean(clean), same: { off, residue } };
    },
  },
  {
    // Ch17: bật "Phân vùng dự án" trong Dock, tạo hai phân vùng (lời gọi của nút "+" ở mục Dự án; cả hai trang đều
    // không có mục Dự án mang nút đó). Cây phân vùng nằm đầu thanh bên, phân vùng chưa có dự án báo trống; bấm đầu
    // phân vùng thì gập và trạng thái gập được lưu ra project-partitions.json cạnh config.json. Cửa sổ mới dựng lại
    // cây từ tệp. Vòng hỏi lúc có tiêu điểm của kênh chạy chậm hơn 8 giây, dừng khi cửa sổ mất tiêu điểm và chạy lại
    // khi có lại (memory-leak-and-swarm-dedup, mục partitions-client): đo bằng các setInterval của cửa sổ mới khi kênh
    // bật so với khi tắt.
    name: "Phân vùng dự án: cây đầu thanh bên, gập, lưu tệp, cửa sổ mới dựng lại; vòng hỏi ≥ 8 giây",
    upstream: "project-partitions",
    run: async (tab) => {
      const on = await flip(tab, "workspace", "projectPartitions", true, { projectPartitions: "on" });
      await tab.until(`!!${PP}`, 15000);
      // Lúc gắn, kênh hỏi tệp trên đĩa và câu trả lời thay cả trạng thái trong trang (applyPersistedState): phân vùng
      // tạo trước khi câu trả lời về (trên /code khoảng 0,3 giây) bị ghi đè. Đợi lần nạp đó xong rồi mới tạo.
      await sleep(3000);
      const made = await tab.ev(`[${PP}.createPartition('Frontend'), ${PP}.createPartition('Backend')]
        .map((r) => r?.ok === true)`);
      const tree = await tab.until(`(() => { const t = ${PP_TREE}; return t?.sections?.length === 2 && t; })()`, 15000);
      await clickOn(tab, `document.querySelector('.ag-prism-part-section .ag-prism-part-sec-toggle')`, "đầu phân vùng");
      const folded = await tab.until(`${PP_TREE}?.sections?.[0]?.collapsed === 'true'`, 8000);
      await sleep(1500);
      const file = path.join(tab.install.root, "project-partitions.json");
      const disk = JSON.parse(fs.readFileSync(file, "utf8"));
      const seen = await tab.ev(PP_SEEN);
      await shot(tab, "partitions-tree");
      const url = tab.side === "code" ? tab.install.base + "/code" : "http://127.0.0.1:3390/?view=home";
      const ready = `!!${PP} && !!document.querySelector('.ag-prism-partitions-root')`;
      const a = await freshWithIntervals(tab, url, ready);
      const reopened = { names: await a.ev(PP_NAMES), tree: await a.ev(PP_TREE) };
      const ivOn = await a.ev(LIVE_IV);
      await a.ev(`window.dispatchEvent(new Event('blur'))`); await sleep(500);
      const ivBlur = await a.ev(LIVE_IV);
      await a.ev(`window.dispatchEvent(new Event('focus'))`); await sleep(500);
      const ivFocus = await a.ev(LIVE_IV);
      await tab.closeTab(a);
      await tab.P("Page.bringToFront");
      for (const id of await tab.ev(`${PP}.getState().partitions.map((p) => p.id)`)) {
        await tab.ev(`${PP}.deletePartition(${J(id)})`);
      }
      const off = await flip(tab, "workspace", "projectPartitions", false, { projectPartitions: "off" });
      const gone = await tab.until(`!document.querySelector('.ag-prism-partitions-root')`, 15000);
      const b = await freshWithIntervals(tab, url, "document.readyState === 'complete' && !!window.__agPrism");
      const ivOff = await b.ev(LIVE_IV);
      await tab.closeTab(b);
      await tab.P("Page.bringToFront");
      const poll = minus(ivOn, ivOff);
      const ms = poll.map((x) => Number(x.split(":").pop()));
      const pollSame = { count: poll.length, slow: ms.length > 0 && ms.every((x) => x >= 8000),
        stopsOnBlur: poll.every((x) => !ivBlur.includes(x)), backOnFocus: poll.every((x) => ivFocus.includes(x)) };
      const same = { on, made, tree: tree || null, folded: Boolean(folded), seen,
        disk: { partitions: disk.partitions?.length ?? 0, collapsed: disk.partitions?.[0]?.collapsed ?? null },
        reopened: { count: reopened.names.length, collapsed: reopened.tree?.sections?.[0]?.collapsed ?? null },
        poll: pollSame, off, gone: Boolean(gone) };
      return { ok: on && made.every(Boolean) && Boolean(tree) && tree.first && Boolean(folded) && seen
        && same.disk.partitions === 2 && same.reopened.count === 2 && pollSame.count === 1 && pollSame.slow
        && pollSame.stopsOnBlur && pollSame.backOnFocus && off && Boolean(gone), same,
        info: { names: reopened.names, poll } };
    },
  },
  {
    // Ch25: bật "Tự lưu bản nháp chưa gửi" trong Dock, gõ vào ô soạn của một hội thoại: Prism lưu bản nháp theo mã hội
    // thoại vào obsidian-prism-drafts.json ở thư mục nhà của daemon. Mở lại hội thoại trong cửa sổ mới: bản nháp về ô
    // soạn. Xóa hết ô soạn: bản nháp bị xóa khỏi tệp.
    name: "Bản nháp ô soạn: lưu theo hội thoại, cửa sổ mới khôi phục, xóa ô soạn thì xóa bản nháp",
    upstream: "composer-drafts",
    run: async (tab) => {
      const on = await flip(tab, "workspace", "composerDrafts", true, { composerDrafts: "on" });
      await tab.until(`!!window.__agPrismComposerDrafts`, 15000);
      const conv = await openConversation(tab);
      const key = "c:" + conv.cid;
      // Replica mở hội thoại bằng cách nạp lại trang: đợi daemon giao lại kênh và Prism nhận ô soạn của đúng hội thoại
      // rồi mới gõ, nếu không chữ gõ trước lúc đó không có ai lưu.
      const bindMs0 = Date.now();
      const bound = await tab.until(`(window.__agPrismComposerDrafts?.getDebugState?.().scopeKeys ?? [])
        .includes(${J(key)})`, 30000);
      if (!bound) throw new Error("Prism chưa nhận ô soạn của hội thoại " + key);
      const bindMs = Date.now() - bindMs0;
      await clearEditor(tab);
      await tab.P("Input.insertText", { text: DRAFT });
      await sleep(1200);
      await tab.ev(`document.activeElement?.blur?.()`);
      let saved = false;
      const s0 = Date.now();
      while (!saved && Date.now() - s0 < 8000) { await sleep(250); saved = draftsOnDisk(tab)[key]?.text === DRAFT; }
      const saveMs = Date.now() - s0;
      const f = await tab.fresh("", { url: conv.url, ready: `!!window.__agPrismComposerDrafts && !!${EDITOR}` });
      f.side = tab.side;
      const restored = await f.until(`(${EDITOR})?.innerText?.trim() === ${J(DRAFT)}`, 12000);
      await shot(f, "drafts-restored");
      await tab.closeTab(f);
      await tab.P("Page.bringToFront");
      await clearEditor(tab);
      await tab.ev(`document.activeElement?.blur?.()`);
      let cleared = false;
      for (let i = 0; i < 24 && !cleared; i++) { await sleep(250); cleared = !draftsOnDisk(tab)[key]; }
      const off = await flip(tab, "workspace", "composerDrafts", false, { composerDrafts: "off" });
      const same = { on, scope: key.slice(0, 2), saved, restored: Boolean(restored), cleared, off };
      return { ok: on && saved && Boolean(restored) && cleared && off, same,
        info: { bindMs, saveMs, cid: conv.cid } };
    },
  },
  {
    // Ch24: hội thoại đang ở 86% ngữ cảnh (/code: phiên của run.mjs với dữ liệu ngữ cảnh dựng ở contextAt86; replica:
    // công tắc ống nghiệm 86% của chính nó). Bật "Tự thu gọn khi gần giới hạn" (ngưỡng mặc định 80%): thanh đếm ngược
    // nổi trên ô soạn với Hủy / Hoãn 2 phút / Thu gọn ngay; Hủy thì thanh biến mất. Cửa sổ mới: thanh hiện lại, bấm
    // "Thu gọn ngay" thì Prism viết /compact vào ô soạn, đợi mục /compact của bảng lệnh / của chủ nhà rồi gửi.
    name: "Bảo vệ ngữ cảnh: 86% > ngưỡng 80% thì đếm ngược; Hủy; cửa sổ mới bấm Thu gọn ngay",
    upstream: "context-guard",
    run: async (tab) => {
      const restore = tab.side === "code" ? await contextAt86(tab) : null;
      try {
        const conv = await openConversation(tab);
        if (tab.side === "replica") { await tab.ev(REPLICA_METRICS_CID); await replicaVial(tab); }
        const pct = await tab.until(`${PCT} === '86%' && ${PCT}`, 30000);
        const on = await flip(tab, "workspace", "contextGuard", true, { contextGuard: "on" });
        const cd = await awaitCountdown(tab);
        const shield = await tab.ev(CG_BRIEF);
        await shot(tab, "context-guard-shield", { narrow: true });
        await clickOn(tab, `${BANNER}?.querySelector('[data-ag-pcg-act="cancel-countdown"]')`, "Hủy");
        const cancelled = await tab.until(`!${BANNER} && !${CG}.getDebugState().countdownActive`, 5000);
        // Cửa sổ mới: Ch24 dựng lại từ đầu (Hủy chỉ có hiệu lực trong cửa sổ đó).
        const f = await tab.fresh("", { url: conv.url, ready: `!!${CG} && !!${CONV_CID}` });
        f.side = tab.side;
        await sleep(3000);
        if (tab.side === "replica") { await f.ev(REPLICA_METRICS_CID); await replicaVial(f); }
        const pct2 = await f.until(`${PCT} === '86%' && ${PCT}`, 30000);
        if (!pct2) throw new Error("cửa sổ mới: thanh đo không hiện 86%");
        const cd2 = await awaitCountdown(f);
        const n0 = await f.ev(`${STEPS}.length`);
        await clickOn(f, `${BANNER}?.querySelector('[data-ag-pcg-act="compact-now"]')`, "Thu gọn ngay");
        const sent = await f.until(`${STEPS}.length > ${n0}
          && /(^|\\s)\\/compact(\\s|$)/.test([...${STEPS}].at(-1).innerText)`, 8000);
        await sleep(1500);
        const takeover = { sent: Boolean(sent), banner: await f.ev(`!!${BANNER}`),
          editor: await f.ev(`(${EDITOR})?.innerText?.trim() ?? null`), steps: (await f.ev(`${STEPS}.length`)) - n0 };
        await shot(f, "context-guard-takeover");
        await tab.closeTab(f);
        await tab.P("Page.bringToFront");
        if (tab.side === "replica") await replicaVial(tab);
        const off = await flip(tab, "workspace", "contextGuard", false, { contextGuard: "off" });
        const gone = await tab.until(`!${BANNER} && !document.getElementById('ag-prism-context-guard-cd-css')`, 10000);
        const same = { pct, on, seen: cd.seen, shield, cancelled: Boolean(cancelled), seenAgain: cd2.seen,
          sent: takeover.sent, steps: takeover.steps, editor: takeover.editor, off, gone: Boolean(gone) };
        return { ok: pct === "86%" && on && cd.seen && shield.pctInText && shield.acts.length === 3
          && Boolean(cancelled) && cd2.seen && takeover.sent && off && Boolean(gone), same,
        info: { nudged: [cd.nudged, cd2.nudged], takeover } };
      } finally {
        if (restore) await restore();
      }
    },
  },
];

/** Phần của các bộ test upstream không chạy được hay không so được trên trang web, kèm lý do. */
export const PANELS_NA = [
  { upstream: "custom-css-fonts", why: "custom.css trên web: người dùng web không có thư mục cài Prism để viết tệp này"
    + " (tệp nằm trong thư mục của tài khoản trên máy chủ); kênh đọc tệp đúng như trên PC nhưng chỉ kiểm được trên máy"
    + " giả lập. Nút Mở custom.css và Tạo tệp mẫu mở / tạo tệp bằng trình soạn của máy chạy daemon: Levitate không cho"
    + " daemon chạy chương trình nào (exec/spawn bị chặn), nên hai nút báo lỗi trên web." },
  { upstream: "custom-css-fonts", why: "phông terminal: replica của upstream không có terminal xterm, chỉ so phần"
    + " đánh dấu trên <html>; phông đặt vào terminal chỉ kiểm trên /code" },
  { upstream: "side-panel-vtabs", why: "replica của upstream không có khung bên phải: bộ kiểm thử dựng khung đúng"
    + " hình mà bộ test upstream dựng (thanh thẻ + thân, hai thẻ) rồi bật kênh" },
  { upstream: "project-partitions", why: "cả replica lẫn /code đều không có danh mục dự án (mục Dự án có nút + và"
    + " hàng dự án): phân vùng tạo qua lời gọi mà nút + gọi, và luôn trống. Levitate không có khái niệm dự án" },
  { upstream: "context-guard", why: "máy giả lập: sổ model không có cỡ cửa sổ ngữ cảnh nên bộ kiểm thử đặt 200 000 cho"
    + " model của phiên và nâng token vào của lời gọi cuối (trả lại sau mục); replica dùng công tắc 86% của nó: số mô"
    + " phỏng của nó, kèm mã hội thoại, thay câu trả lời không có máy chủ ngôn ngữ của daemon" },
];
