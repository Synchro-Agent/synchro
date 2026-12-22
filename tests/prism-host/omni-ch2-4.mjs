// Kiểm thử hành vi của ba kênh Prism: Ch2 omniViewer (trang xem tệp Omni, menu chuột phải của đường dẫn), Ch3
// sidebarStudio (Chat Beta của thanh bên) và Ch4 hostI18n (dịch chữ chủ nhà). Chạy y hệt trên /code của Levitate và
// trên replica gốc (tests/prism-host/run.mjs, PRISM_SUITE=omni, so phần `same`). Mỗi mục ứng với một bộ test upstream
// vốn dựng DOM giả; ở đây là chính kênh do daemon giao vào trang thật, bấm bằng chuột / phím thật, trang xem do chính
// omni-server.mjs phục vụ: replica qua cổng loopback, /code qua route cùng origin (chặn loopback như trang web thật).
// Đăng nhập, khóa của người khác, tệp ngoài phiên và đổi phiên: tests/prism-host/omni-gate.mjs.
//
// Replica của upstream không có khung bên phải, không có gốc workspace và không có hàm mở thẻ trang web của chủ nhà.
// Bộ test upstream (omni-client.test.mjs: mountMockHostRoot, binShell) dựng các phần đó bằng DOM và fiber giả; ở
// replica dựng đúng các phần đó. /code dùng khung bên phải và thẻ thật của Levitate (ui/codespace/webtabs.ts).
import fs from "node:fs";
import path from "node:path";
import { sleep } from "../prism-ref/lib.mjs";
import { clickOn, conversation, EDITOR, ESC, J, newSession, press, setPrism, shot } from "./enhancer-lib.mjs";
import { clickDock, closeDock, inDock, openDock, railTo } from "./dock-ch20.mjs";
import { closeOverlays, webOnly } from "./stage-lib.mjs";

// ── Tệp mẫu, giống nhau hai bên ──────────────────────────────────────────────────────────────────────────────────
const PAGE = `<!doctype html>\n<html lang="vi">\n<meta charset="utf-8">\n<title>Trang mẫu</title>\n`
  + `<link rel="stylesheet" href="a.css">\n<h1>Trang mẫu</h1>\n<p>Trang này nằm trong thư mục của phiên.</p>\n`
  + `<p id="js">Chưa chạy mã</p>\n<script>document.getElementById("js").textContent = "Mã của trang đã chạy, origin "`
  + ` + self.origin;</script>\n</html>\n`;
const CSS = "body {\n  margin: 0;\n  padding: 40px;\n  font: 16px/1.6 system-ui, sans-serif;\n  color: #223;\n"
  + "  background: #f4f1ea;\n}\nh1 {\n  font-weight: 400;\n}\n";
const CSV = "tháng,doanh thu,chi phí\nTháng 1,120,80\nTháng 2,135,90\nTháng 3,150,95\nTháng 4,170,101\n";
// Tệp âm thanh thật (WAV 8 bit, im lặng): tệp nhị phân mà chủ nhà không xem được. Mọi byte < 0x80 nên đi qua JSON
// nguyên vẹn.
const WAV = "RIFF\x24\x3e\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\0\x3e\0\0"
  + "\x7f".repeat(0x3e00);
const FILES = { "trang/index.html": PAGE, "trang/a.css": CSS, "trang/bang.csv": CSV, "trang/tieng.wav": WAV };
const TEXT = "Trang mẫu nằm ở trang/index.html, kiểu chữ ở trang/a.css và bảng số liệu ở trang/bang.csv cả.";

const post = (tab, url, body) => tab.ev(`fetch(${J(url)}, { method: 'POST', headers: { 'content-type':
  'application/json' }, body: ${J(J(body))} }).then(async (r) => ({ ok: r.ok, body: await r.json() }))`);

// Khung bên phải của replica: mỗi thẻ là một iframe như thẻ trang web của chủ nhà; mở tệp thì thân khung là vỏ
// .relative.h-full.w-full mang địa chỉ tệp, như binShell của bộ test upstream. Fiber giả trên body có hàm
// openUrlInBrowserPane và gốc workspace.
const replicaHost = (root) => `(() => {
  if (window.__omniFixture) return true;
  const split = document.querySelector('[data-testid="aux-pane-split"]');
  if (!split) return false;
  const pane = document.createElement('div');
  pane.style.cssText = 'width:559px;flex:0 0 559px;display:none;flex-direction:column;'
    + 'border-left:1px solid rgba(148,163,184,.18)';
  const strip = document.createElement('div');
  strip.style.cssText = 'height:40px;flex:none;display:flex;align-items:center;padding:0 14px;font-size:13px';
  const body = document.createElement('div');
  body.style.cssText = 'flex:1;min-height:0';
  pane.append(strip, body); split.append(pane);
  window.__omniFixture = {
    file(uri, name, kids) {
      pane.style.display = 'flex'; strip.textContent = name;
      const shell = document.createElement('div');
      shell.className = 'relative h-full w-full'; shell.setAttribute('data-active-file-uri', uri);
      if (!kids) { const d = document.createElement('div'); d.setAttribute('data-testid', 'binary-file-no-preview');
        d.setAttribute('data-file-uri', uri); d.textContent = 'No preview'; shell.append(d); }
      for (const k of kids ?? []) { const d = document.createElement('div'); d.textContent = k;
        d.style.cssText = 'white-space:pre;font:12px/1.7 ui-monospace,monospace;padding:0 14px'; shell.append(d); }
      body.replaceChildren(shell);
    },
    close() { pane.style.display = 'none'; body.replaceChildren(); },
    opened: [],
  };
  document.body.__reactFiber$omni = { memoizedProps: {
    store: { getState: () => ({ vcsWorkspaceState: { byWorkspaceUri: { ${J("file://" + root)}: {} } } }),
      dispatch: (a) => a, subscribe: () => () => {} },
    value: { isBrowserPaneAvailable: true, openUrlInBrowserPane(url) {
      window.__omniFixture.opened.push(url);
      pane.style.display = 'flex'; strip.textContent = new URL(url).searchParams.get('path')?.split('/').pop() ?? url;
      const f = document.createElement('iframe');
      f.setAttribute('data-testid', 'sidecar-iframe'); f.src = url;
      f.style.cssText = 'width:100%;height:100%;border:0;display:block';
      body.replaceChildren(f); return true;
    } },
  } };
  return true; })()`;

/** Hội thoại có câu trả lời nhắc ba tệp mẫu, và ba tệp đó trong workspace của bên đó. */
async function ready(tab) {
  await webOnly(tab);
  if (tab.side === "replica") {
    if (tab.omni) return;
    await conversation(tab);
    const root = path.join(path.dirname(tab.install.home), "omni-ws");
    for (const [f, c] of Object.entries(FILES)) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), c);
    }
    if (!(await tab.ev(replicaHost(root)))) throw new Error("replica không có aux-pane-split");
    await tab.ev(`(() => { const p = document.createElement('p'); p.className = 'm-0'; p.textContent = ${J(TEXT)};
      [...document.querySelectorAll('[data-testid="planner-response-text"]')].at(-1).append(p); })()`);
    tab.omni = { root };
    return;
  }
  if (tab.omni) return;
  const href = await newSession(tab, "Trang mẫu của dự án ở trong thư mục nào? #omnilink");
  const sid = href.match(/s=(\d+)/)[1];
  for (const [f, content] of Object.entries(FILES)) {
    const r = await post(tab, "/api/ws", { op: "write", sid, path: f, content });
    if (!r.ok) throw new Error("không ghi được tệp vào workspace giả lập: " + J(r.body));
  }
  tab.omni = { root: `/home/user/work/s${sid}` };
}

/** Mở trang/<name> trong khung bên phải của bên đó (chưa có Prism thì đó là mã nguồn của tệp). */
async function openFile(tab, name) {
  const rel = "trang/" + name;
  if (tab.side === "replica") {
    return tab.ev(`window.__omniFixture.file(${J("file://" + tab.omni.root + "/" + rel)}, ${J(name)},
      ${name.endsWith(".wav") ? "null" : J(FILES[rel].split("\n"))})`);
  }
  // Tệp mở trước đó đang chiếm khung: về thẻ Tệp.
  if (await tab.ev(`!!document.querySelector('[data-tab-id="files"]')`)) {
    await clickOn(tab, `document.querySelector('[data-tab-id="files"]')`, "thẻ Tệp");
  }
  if (!(await tab.ev(`!!document.querySelector('.fp-search button')`))) {
    await clickOn(tab, `document.querySelector('[data-testid="cs-pane-files"]')`, "nút Tệp");
    await tab.until(`!!document.querySelector('.fp-search button')`, 15000);
  }
  await clickOn(tab, `document.querySelector('.fp-search button')`, "Làm mới cây thư mục");
  const row = (f) => `document.querySelector('.fp-row[title="${f}"]')`;
  if (!(await tab.until(`!!${row("trang")}`, 15000))) throw new Error("cây thư mục chưa có trang/");
  if (!(await tab.ev(`!!${row(rel)}`))) await clickOn(tab, row("trang"), "thư mục trang");
  await tab.until(`!!${row(rel)}`, 15000);
  await clickOn(tab, row(rel), name);
}
async function closePane(tab) {
  if (tab.side === "replica") return tab.ev("window.__omniFixture.close()");
  const x = `document.querySelector('[data-side-panel-strip] .cs-tab-x')`;
  for (let i = 0; i < 6 && await tab.ev(`!!${x}`); i++) { await clickOn(tab, x, "đóng thẻ"); await sleep(400); }
  const on = `document.querySelector('[data-testid="cs-pane-files"][aria-pressed="true"]')`;
  if (await tab.ev(`!!${on}`)) await clickOn(tab, on, "nút Tệp");
}

// ── Ch2 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const LAYER = `document.querySelector('#ag-prism-aux-portal [data-testid="ag-omni-aux-layer"]')`;
const NT = ["translate", "data-no-translate", "data-ag-localization-skip", "data-agy-no-translate",
  "data-antigravity-zh-skip", "data-ag-no-i18n"];
/** Phần tử mang đủ dấu "không dịch" của Prism. */
const untranslated = (e) => `${J(NT)}.every((n) => ${e}.hasAttribute(n))`;
const AUX = `(() => { const l = ${LAYER}; if (!l) return null;
  const f = l.querySelector('[data-testid="ag-omni-aux-iframe"]');
  const host = document.querySelector('.relative.h-full.w-full[data-active-file-uri]');
  const a = l.getBoundingClientRect(), b = host?.getBoundingClientRect();
  return { mode: l.getAttribute('data-active-mode'), buttons: l.querySelectorAll('.ag-omni-btn').length,
    badge: !!l.querySelector('[data-testid="ag-omni-sandbox-badge"]'), frame: f?.getAttribute('sandbox') ?? null,
    shown: f ? getComputedStyle(f).display !== 'none' && getComputedStyle(f).opacity === '1' : false,
    covers: b ? Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2 && Math.abs(a.width - b.width) < 2
      && Math.abs(a.height - b.height) < 2 : null,
    hostKids: host ? host.querySelectorAll('[class*="ag-omni"]').length : null, plain: ${untranslated("l")} }; })()`;

/** Đọc trong trang xem (khung cùng tiến trình với nó, hoặc khung khác origin của replica): mọi khung của tab. */
async function inViewer(tab, expr) {
  const { frameTree } = await tab.P("Page.getFrameTree");
  const all = [];
  const walk = (n) => { all.push(n.frame); for (const c of n.childFrames ?? []) walk(c); };
  walk(frameTree);
  const f = all.filter((x) => new URL(x.url, "about:blank").pathname.endsWith("/viewer")).at(-1);
  if (!f) return null;
  const { executionContextId } = await tab.P("Page.createIsolatedWorld", { frameId: f.id });
  const r = await tab.P("Runtime.evaluate", { contextId: executionContextId, returnByValue: true, expression: expr });
  return r.result.value;
}
const untilViewer = async (tab, expr, ms = 20000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(250)) {
    const v = await inViewer(tab, expr).catch(() => null);
    if (v) return v;
  }
  return null;
};
/** Trang xem đi qua đúng cổng của bên đó: /code là route cùng origin, replica là cổng loopback của omni-server. */
const originOf = (tab, u) => (u ? (tab.side === "code" ? new URL(u).origin === new URL(tab.install.base).origin
  && new URL(u).pathname.startsWith("/api/code/prism/omni/") : new URL(u).hostname === "127.0.0.1") : false);

const TOKEN = (rel) => `(() => { const w = document.createTreeWalker([...document.querySelectorAll(
    '[data-testid="planner-response-text"]')].at(-1), NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { const i = n.nodeValue.indexOf(${J(rel)}); if (i < 0) continue;
    n.parentElement.scrollIntoView({ block: 'center' });
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${rel.length});
    const b = r.getClientRects()[0]; return [b.x + b.width / 2, b.y + b.height / 2]; }
  return null; })()`;
const MENU = `document.querySelector('[data-testid="ag-omni-context-menu"]')`;
const MENU_STATE = `(() => { const m = ${MENU}; if (!m) return null; const b = m.getBoundingClientRect();
  return { header: m.querySelector('.ag-omni-menu-header')?.textContent,
    actions: [...m.querySelectorAll('[data-omni-action]')].map((x) => x.getAttribute('data-omni-action')),
    active: m.querySelector('[data-active="1"]')?.getAttribute('data-omni-action') ?? null,
    inView: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
    portal: m.parentElement.id, plain: ${untranslated("m")} }; })()`;

async function tokenAt(tab, rel) {
  await tab.ev(TOKEN(rel)); await sleep(700);
  const at = await tab.ev(TOKEN(rel));
  if (!at) throw new Error("không thấy đường dẫn trong câu trả lời: " + rel);
  return at;
}

export const OMNI_CHECKS = [
  { upstream: "omni-viewer", name: "tệp HTML trong khung bên phải tự mở trang xem Omni, trang chạy trong sandbox",
    run: async (tab) => {
      await ready(tab); await closeOverlays(tab);
      await openFile(tab, "index.html");
      await tab.until(`${AUX}?.shown === true`, 30000);
      // Trang của người dùng nằm trong khung sandbox của trang xem: chạy mã được, origin rỗng, tải được tệp cạnh nó.
      const inner = await untilViewer(tab, `(() => { const f = document.querySelector('.wb-sandbox-frame');
        return f && f.src ? { sandbox: f.getAttribute('sandbox'), src: f.src } : null; })()`);
      await sleep(2500);
      const page = await tab.frameEv("/sandbox/", `({ js: document.getElementById('js').textContent,
        font: getComputedStyle(document.querySelector('h1')).fontWeight,
        pad: getComputedStyle(document.body).paddingLeft })`);
      const src = await tab.ev(`${LAYER}?.querySelector('iframe')?.src ?? ''`);
      await shot(tab, "omni-file-open", { narrow: true });
      const open = await tab.ev(AUX);
      await clickOn(tab, `${LAYER}.querySelectorAll('.ag-omni-btn')[1]`, "Mã nguồn");
      await sleep(700);
      const raw = await tab.ev(`({ ...${AUX}, through: getComputedStyle(${LAYER}).pointerEvents })`);
      await clickOn(tab, `${LAYER}.querySelectorAll('.ag-omni-btn')[0]`, "Xem trước");
      const back = Boolean(await tab.until(`${AUX}?.shown === true`, 8000));
      const same = { open, raw, back, inner: inner?.sandbox ?? null, page };
      return { ok: Boolean(open?.shown && open.covers && open.hostKids === 0 && open.plain && raw?.mode === null
        && !raw.shown && back && page?.js.endsWith("origin null") && originOf(tab, src)), same, src };
    } },

  { upstream: "omni-viewer", name: "tệp nhị phân chủ nhà không xem được: trang xem Omni thay chỗ (âm thanh phát được)",
    run: async (tab) => {
      await ready(tab); await closeOverlays(tab);
      await openFile(tab, "tieng.wav");
      await tab.until(`${AUX}?.shown === true`, 30000);
      const audio = await untilViewer(tab, `(() => { const a = document.querySelector('audio');
        return a && a.readyState >= 1 ? { seconds: Math.round(a.duration * 10) / 10 } : null; })()`);
      await sleep(800);
      await shot(tab, "omni-binary-file");
      const open = await tab.ev(AUX);
      await closePane(tab);
      const gone = Boolean(await tab.until(`!${LAYER}`, 8000));
      return { ok: Boolean(open?.shown && open.covers && open.hostKids === 0 && audio?.seconds === 2 && gone),
        same: { open, audio, gone } };
    } },

  { upstream: "omni-client", name: "chuột phải lên đường dẫn trong câu trả lời mở menu Omni", run: async (tab) => {
    await ready(tab); await closePane(tab); await closeOverlays(tab);
    const lit = await tab.ev(`[...(CSS.highlights?.keys?.() ?? [])].filter((k) => k.startsWith('ag-omni')).sort()`);
    const nodes = await tab.ev(`document.querySelectorAll('.ag-omni-autolink').length`);
    const at = await tokenAt(tab, "trang/index.html");
    await press(tab, at[0], at[1], { button: "right" });
    await tab.until(`!!${MENU}`, 5000);
    const menu = await tab.ev(MENU_STATE);
    await shot(tab, "omni-link-menu");
    // /code nói việc web làm thật (hiện trong cây tệp, tải về); replica mở trình quản lý tệp và ứng dụng của máy.
    const says = await tab.ev(`['reveal-folder', 'open-external'].map((a) =>
      ${MENU}.querySelector('[data-omni-action="' + a + '"]')?.textContent.trim())`);
    const words = tab.side === "code" ? [["Hiện trong cây tệp", "Tải tệp về"]]
      : [["Reveal in Folder", "Open in Default App"], ["Hiện trong thư mục", "Mở bằng ứng dụng mặc định"]];
    const named = words.some((w) => J(w) === J(says));
    await tab.key("ArrowDown", "ArrowDown", 40);
    const down = await tab.ev(`${MENU_STATE}?.active`);
    await tab.key(...ESC); await sleep(300);
    const gone = await tab.ev(`!${MENU}`);
    // Ô soạn không bị menu của Omni chiếm.
    const ed = await tab.ev(`(() => { const b = ${EDITOR}.getBoundingClientRect();
      return [b.x + 40, b.y + b.height / 2]; })()`);
    await press(tab, ed[0], ed[1], { button: "right" }); await sleep(400);
    const own = await tab.ev(`!${MENU}`);
    await tab.key(...ESC);
    // /code: "Hiện trong cây tệp" đưa tệp ra trước trong cây thư mục của khung Tệp. Trên replica mục này mở trình quản
    // lý tệp của máy thật nên không bấm.
    let tree = null;
    if (tab.side === "code") {
      const again = await tokenAt(tab, "trang/index.html");
      await press(tab, again[0], again[1], { button: "right" });
      await tab.until(`!!${MENU}`, 5000);
      await clickOn(tab, `${MENU}.querySelector('[data-omni-action="reveal-folder"]')`, "Hiện trong cây tệp");
      tree = await tab.until(`document.querySelector('.fp-row[aria-current="true"]')?.title`, 15000);
      await sleep(900);
      await shot(tab, "omni-reveal-in-tree", { narrow: true });
      await closePane(tab);
    }
    const shows = tab.side !== "code" || tree === "trang/index.html";
    return { ok: Boolean(shows && named && menu?.header === "index.html" && menu.actions[0] === "open-preview"
      && menu.inView && menu.plain && down === "reveal-folder" && gone && own && nodes === 0 && lit.length),
    same: { lit, nodes, menu, down, gone, own }, says };
  } },

  { upstream: "omni-client", name: "bấm đường dẫn: trang xem mở trong thẻ của khung bên phải, bấm lại dùng đúng thẻ đó",
    run: async (tab) => {
      await ready(tab); await closeOverlays(tab);
      const open = async (rel) => {
        const at = await tokenAt(tab, rel);
        await press(tab, at[0], at[1]);
        return tab.until(`[...document.querySelectorAll('[data-testid="sidecar-iframe"]')].some((f) =>
          decodeURIComponent(f.src).includes(${J("/" + rel)}))`, 20000);
      };
      const csv = Boolean(await open("trang/bang.csv"));
      const table = await untilViewer(tab, `(() => { const t = document.querySelector('table'); return t
        ? { heads: [...t.querySelectorAll('th')].map((x) => x.textContent.trim()).filter(Boolean).length,
          has: t.textContent.includes('Tháng 4') } : null; })()`);
      await sleep(1200);
      await shot(tab, "omni-link-preview", { narrow: true });
      const src = await tab.ev(`document.querySelector('[data-testid="sidecar-iframe"]').src`);
      const css = Boolean(await open("trang/a.css"));
      const again = Boolean(await open("trang/bang.csv"));
      const tabs = tab.side === "code"
        ? await tab.ev(`document.querySelectorAll('[data-testid^="cs-pane-tab-web"]').length`) : null;
      const dark = await untilViewer(tab, `document.documentElement.getAttribute('data-theme')
        ?? getComputedStyle(document.body).backgroundColor`);
      await closePane(tab);
      return { ok: Boolean(csv && table?.has && css && again && originOf(tab, src) && (tabs === null || tabs === 2)),
        same: { csv, table, css, again, dark }, tabs, src };
    } },

  // Khác biệt đã biết: replica hiện thanh Code | Chat Beta (danh sách ghim của nó trống nên chốt chống màn trống của
  // sidebar-client không bật), /code thì không, vì chế độ Chat hai cực không áp dụng trên web (OMNI_NA).
  { upstream: "sidebar-studio", name: "bật Sidebar Studio: danh sách phiên của chủ nhà giữ nguyên, tắt thì gỡ sạch",
    run: async (tab) => {
      await ready(tab); await closePane(tab); await closeOverlays(tab);
      const rows = `document.querySelectorAll('[data-testid="conversation-row-sidebar"]').length`;
      const list = `(() => { const b = document.querySelector('[data-testid="conversation-list-sidebar"]')
        .getBoundingClientRect(); return [b.x, b.y, b.width].map(Math.round); })()`;
      const before = [await tab.ev(rows), await tab.ev(list)];
      // Công tắc trong Dock: /code khóa và nói lý do (không áp dụng), replica để nguyên.
      await openDock(tab); await railTo(tab, "workspace");
      await clickDock(tab, '[data-testid="prism-ws-subtab-sidebar"]'); await sleep(700);
      const sw = await tab.ev(`(() => { const r = ${inDock('.prism-row[data-prism-key="sidebarStudio"]')};
        return { off: r.querySelector('[role="switch"]').disabled, why: !!r.querySelector('[data-syn-na]') }; })()`);
      await shot(tab, "sidebar-studio-setting");
      await closeDock(tab);
      const told = tab.side === "code" ? sw.off && sw.why : !sw.off && !sw.why;
      const on = await setPrism(tab, "sidebarStudio", "on");
      const mounted = Boolean(await tab.until("!!window.__agPrismSidebar?.getState", 20000));
      await sleep(4000);
      const st = await tab.ev(`(() => { const s = window.__agPrismSidebar.getState(); return { engaged: s.engaged,
        live: s.hasLsClient, psp: s.hasPsp, attr: document.documentElement.getAttribute('data-ag-prism-sidebar-studio'),
        chat: document.querySelectorAll('[data-testid^="prism-bipolar"]').length,
        hidden: document.querySelectorAll('.ag-prism-sb-native-hidden').length }; })()`);
      const after = [await tab.ev(rows), await tab.ev(list)];
      await shot(tab, "sidebar-studio-on", { narrow: true });
      const off = await setPrism(tab, "sidebarStudio", "off");
      await sleep(1500);
      const left = await tab.ev(`document.querySelectorAll('[data-testid^="prism-bipolar"]').length`);
      // /code: danh sách không xê dịch; replica: chỉ dời xuống một hàng cho thanh Code | Chat Beta.
      const kept = tab.side === "code" ? J(before) === J(after) && !st.engaged && st.chat === 0
        : before[0] === after[0] && st.engaged && st.chat > 0;
      return { ok: Boolean(told && on && mounted && off && !st.live && st.attr === "on" && st.hidden === 0
        && kept && left === 0 && before[0] > 0), same: { on, mounted, attr: st.attr, live: st.live, off }, st, sw };
    } },

  { upstream: "host-i18n", name: "dịch chữ chủ nhà zh-CN: chữ trong hội thoại không đổi, tắt thì trả lại",
    run: async (tab) => {
      await ready(tab); await closeOverlays(tab);
      // Nút gập code và các nhãn khác của chính Prism đổi theo ngôn ngữ của Prism, không phải chữ hội thoại.
      const PROSE = `[...document.querySelectorAll('[data-testid="user-input-step"],`
        + `[data-testid="planner-response-text"]')].map((e) => { const c = e.cloneNode(true);
          for (const x of c.querySelectorAll('button,[class*="ag-"],[data-ag-prism-owned]')) x.remove();
          return c.textContent; }).join('|')`;
      const SIDE = `document.querySelector('[data-testid="sidebar-split"]').innerText`;
      const was = { prose: await tab.ev(PROSE), side: await tab.ev(SIDE) };
      const lang = await setPrism(tab, "language", "zh-CN");
      // Để "Tự động", /code nhường: từ điển của Prism chỉ khớp vài chữ của Levitate nên dịch là lẫn hai thứ tiếng.
      let whole = true;
      if (tab.side === "code") {
        // Nhường thì Prism ghi "yielded" hoặc gỡ hẳn lớp dịch; đợi quá thời gian nó cần để dịch xong rồi mới xem chữ.
        await sleep(9000);
        whole = (await tab.ev(`document.documentElement.getAttribute('data-ag-prism-host-i18n')`)) !== "active"
          && await tab.ev(`!/[\\u4e00-\\u9fff]/.test(${SIDE})`);
        await shot(tab, "host-i18n-zh-auto", { narrow: true });
      }
      const on = await setPrism(tab, "hostLocalization", "on");
      const attr = await tab.until(`document.documentElement.getAttribute('data-ag-prism-host-i18n') || null`, 20000);
      await sleep(3000);
      const prose = (await tab.ev(PROSE)) === was.prose;
      const han = await tab.ev(`(${SIDE}.match(/[\\u4e00-\\u9fff]/g) || []).length`);
      const errors = tab.errors.length;
      const settings = await tab.ev(`${SIDE}.includes('设置')`);
      // /code: chọn tiếng Trung trong Prism thì Synchro sang bản tiếng Anh, là chữ mà từ điển của Prism tra.
      const uiNow = () => tab.ev(`JSON.parse(localStorage.getItem('p:uilang') ?? '"vi"')`);
      const ui = tab.side === "code" ? await uiNow() : "";
      await shot(tab, "host-i18n-zh", { narrow: true });
      await setPrism(tab, "hostLocalization", "off");
      let follow = true;
      if (tab.side === "code") {
        // Đổi Synchro về tiếng Việt ở nơi khác rồi mở lại /code: Prism trở về "auto", tức là theo tiếng Việt.
        const other = await tab.fresh(`localStorage.setItem('p:uilang', '"vi"')`);
        follow = Boolean(await other.until(`window.__agPrism?.getState?.().cfg?.language === 'auto'
          && document.documentElement.getAttribute('data-ag-cs-lang') === 'vi'`, 60000)) && (await uiNow()) === "vi";
        await tab.closeTab(other);
        // Chọn tiếng Việt trong Prism ở tab này: Synchro của tab cũng về tiếng Việt.
        await setPrism(tab, "language", "vi"); await sleep(1500);
      }
      await setPrism(tab, "language", "auto");
      await sleep(2500);
      const back = (await tab.ev(PROSE)) === was.prose;
      await setPrism(tab, "hostLocalization", "auto");
      const moved = tab.side !== "code" || (ui === "en" && whole && settings && follow);
      return { ok: Boolean(lang && on && attr && prose && back && moved), ui, whole, follow, han, settings, errors,
        same: { lang, on, attr, prose, back } };
    } },
];

export const OMNI_NA = [
  { upstream: "sidebar-studio", why: "chế độ Chat hai cực (Code | Chat Beta, Pure / Spark): gửi tin, đổi quyền dự án"
    + " và đọc danh mục qua dịch vụ live của chủ nhà gốc (live-host-adapter.mjs); Levitate không có dịch vụ đó, và phần"
    + " Spark thao tác thư mục trên máy chạy daemon (ở đây là máy chủ dùng chung). Binding bị giữ ở"
    + " server/prismdaemon.mjs nên thanh bên luôn là của Levitate, kể cả với tài khoản chưa có phiên nào" },
  { upstream: "omni-client", why: "Mở trình quản lý tệp và ứng dụng của máy: web không mở được. Hai mục menu nối sang"
    + " việc web làm được: hiện tệp trong cây thư mục của khung Tệp, và tải tệp về cho ứng dụng trên máy mở" },
  { upstream: "host-i18n", why: "từ điển của upstream nhắm chữ tiếng Anh của chủ nhà gốc: Synchro sang bản tiếng Anh"
    + " khi Prism đặt ngôn ngữ khác tiếng Việt, chữ nào của Levitate không có trong từ điển thì giữ tiếng Anh."
    + " Để Tự động thì Prism nhường bản tiếng Anh của Synchro; chỉ dịch khi người dùng chọn Bật" },
  { upstream: "omni-viewer", why: "replica của upstream không có khung bên phải, gốc workspace hay hàm mở thẻ trang"
    + " web: bộ kiểm thử dựng các phần đó như bộ test upstream (mountMockHostRoot, binShell)" },
];
