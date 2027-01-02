// Hộp thoại Cài đặt của chủ nhà trên /code (Synchro giả lập, Prism do daemon giao qua đường truyền thay CDP):
//   1. kiểm kê lúc chạy: không phần tử nào ngoài shadow root của Prism mang lớp dock-* / prism-dock, không còn ngăn kéo
//      Cài đặt cũ, không còn khóa trình duyệt codePrism, và các chunk JS trang đã nạp không còn chữ của bản tự viết
//      (chủ đề 4 nút, nút mở Dock, khối ghi công, CSS Dock, mặc định riêng);
//   2. nút settings-button, menu ⋮ và địa chỉ /code#settings mở hộp thoại gốc ở mục Giao diện, thẻ của Prism gắn
//      vào đó;
//   3. bảy mục của Synchro nằm ngoài Giao diện (thẻ Prism không có ở đó, gắn lại khi quay về), đọc / ghi đúng chỗ cũ:
//      /api/code/prefs cho cài đặt ở máy chủ, khóa lưu của trình duyệt cho cài đặt ở máy; thẻ, nhóm phân đoạn, nút
//      đang chọn và công tắc của chúng có đúng kiểu (đo bằng getComputedStyle) như của trung tâm cài đặt Prism; không
//      còn dòng "Gợi ý câu nhắn tiếp" (trùng Prompt Suggester của Prism);
//   4. phông và cỡ chữ của trình soạn: Monaco đặt chữ lên các phần tử mà font-customizer của Prism trang trí (đo trên
//      trang bằng luật Prism vừa cài), nên chủ nhà không còn dòng nào cho hai thứ đó và khóa cũ không còn tác dụng.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-settings.mjs (mặc định cổng 3200).
import { mkdirSync } from "node:fs";
import os from "node:os";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-settings`;
mkdirSync(SHOTS, { recursive: true });
const { cookie, uid } = await login(B);
const J = JSON.stringify;
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : J(body),
});
const prefs0 = await (await api("GET", "/api/code/prefs")).json().catch(() => ({}));
const p0 = prefs0?.prefs ?? prefs0;
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9374), name: "levitate-settings",
  shots: SHOTS });
const { P, ev, shot } = t;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : J(x)).slice(0, 600));
};
const until = async (expr, ms = 30000, what = expr) => {
  if (!(await t.until(expr, ms))) throw new Error("timeout: " + what);
};
const click = async (expr, what = expr) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
  if (!r) throw new Error("không thấy để bấm: " + what);
  await t.click(r[0], r[1]); await sleep(300);
};
const q = (sel) => `document.querySelector(${J(sel)})`;
const tid = (id) => q(`[data-testid="${id}"]`);
const DLG = '[role="dialog"][aria-modal="true"]';
const dlg = q(DLG);
const CARD = `${DLG} #ag-cs-settings-sec`;
const sent = [];
t.on("Network.requestWillBeSent", (p) => {
  const u = new URL(p.request.url);
  if (u.pathname !== "/api/code/prefs" || p.request.method !== "PATCH") return;
  try { sent.push(JSON.parse(p.request.postData ?? "null")); }
  catch (e) { sent.push(String(p.request.postData)); void e; } // thân không phải JSON: giữ chữ để lời báo đọc được
});
const patched = async (n, ms = 10000) => {
  const t0 = Date.now();
  while (sent.length < n && Date.now() - t0 < ms) await sleep(150);
  return sent[n - 1];
};

// Phần tử mang lớp dock-* / prism-dock ở light DOM và trong mọi shadow root không phải của Prism (host do Prism tạo
// mang id / data-testid / lớp bắt đầu bằng "ag-").
const DOCK_INVENTORY = `(() => {
  const isPrismHost = (h) => /^ag-/.test(h.id || '') || /^ag-/.test(h.getAttribute('data-testid') || '')
    || [...h.classList].some((c) => c.startsWith('ag-'));
  const bad = [], roots = [document], prismRoots = [];
  for (let i = 0; i < roots.length; i++) {
    for (const el of roots[i].querySelectorAll('*')) {
      if (el.shadowRoot) (isPrismHost(el) ? prismRoots : roots).push(el.shadowRoot);
      const cls = typeof el.className === 'string' ? el.className.split(/\\s+/) : [];
      if (cls.some((c) => c.startsWith('dock-') || c.startsWith('prism-dock'))) {
        bad.push(el.tagName + '.' + cls.join('.') + (roots[i] === document ? '' : ' @shadow'));
      }
    }
  }
  return { bad: bad.slice(0, 20), nBad: bad.length, prismRoots: prismRoots.length,
    oldDrawer: !!document.querySelector('[data-testid="cs-settings"]'),
    agyDockAttr: !!document.querySelector('[data-agy-dock]'),
    oldCss: !!document.querySelector('link#syn-prism-css') };
})()`;
// Số đo nhìn thấy của một thẻ, một nhóm phân đoạn (và nút đang chọn trong đó) và một công tắc: so kiểu Synchro với
// kiểu Prism. Công tắc của Prism là [role=group] chứa núm, của chủ nhà là button[role=switch] chứa núm <i>.
const LOOK = (card, seg, sw) => `(() => {
  const pick = (el, ks) => { if (!el) return null; const c = getComputedStyle(el);
    return Object.fromEntries(ks.map((k) => [k, c.getPropertyValue(k)])); };
  const s = ${seg}, w = ${sw};
  const on = s && [...s.children].find((b) => b.hasAttribute('data-pressed'));
  return {
    card: pick(${card}, ['background-color', 'border-top-color', 'border-top-left-radius', 'box-shadow']),
    seg: pick(s, ['background-color', 'border-top-left-radius', 'padding-top', 'box-shadow']),
    pressed: pick(on, ['background-color', 'color', 'border-top-left-radius', 'box-shadow', 'height', 'font-size']),
    sw: pick(w, ['width', 'height', 'border-top-left-radius', 'background-color']),
    thumb: pick(w && w.querySelector('.ag-cs-switch-thumb, i'), ['width', 'height', 'background-color']),
  };
})()`;
// Chữ chỉ bản tự viết cũ mang: chủ đề 4 nút, nút mở Dock, khối ghi công, CSS Dock nạp vào shadow root, mặc định riêng.
const GONE = ["vendor/prism-dock/dock-tokens.css", "Bốn chủ đề của Obsidian Prism", "Mở Prism Dock", "Warm Alabaster",
  "Giấy phép & ghi công", "cs-credit-row", "cs-open-dock", "LEVITATE_DEFAULTS", "Gợi ý câu nhắn tiếp"];
const BUNDLES = `(async () => {
  const urls = performance.getEntriesByType('resource').map((e) => e.name)
    .filter((u) => u.startsWith(location.origin + '/_next/') && /\\.js(\\?|$)/.test(u));
  const hit = {};
  for (const u of urls) {
    const s = await fetch(u).then((r) => r.text());
    for (const w of ${J(GONE)}) if (s.includes(w)) (hit[w] ??= []).push(u.slice(location.origin.length));
  }
  return { n: urls.length, hit };
})()`;

try {
  await P("Network.enable");
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await t.theme("dark");
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!${tid("cs-editor")}`, 120000, "trang /code");
  await until(PRISM_READY, 120000, "Prism gắn vào /code");
  await sleep(4000);

  // Cấu hình Prism của tài khoản lúc đầu: thao tác trên các mục của chủ nhà không được đổi nó.
  // Ba mức hiệu ứng đọc từ bản máy chủ gửi: máy bận thì smooth.ts hạ chúng trong riêng trang này, không phải của tài khoản.
  const PRISM_CFG = `(() => { const f = JSON.parse(localStorage.getItem("ag-prism:lastFileConfig") ?? "{}");
    return JSON.stringify({ ...window.__agPrism.getState().cfg, performanceMode: f.performanceMode,
      homeRipple: f.homeRipple, convRipple: f.convRipple }); })()`;
  const cfgStart = JSON.parse(await ev(PRISM_CFG));
  const cfgDiff = async () => {
    const now = JSON.parse(await ev(PRISM_CFG));
    // themeOverride: chọn sáng tối ở Cài đặt trả Prism về theo chủ nhà, đó là chủ ý (setHostTheme).
    return Object.keys({ ...cfgStart, ...now }).filter((k) => k !== "themeOverride" && J(cfgStart[k]) !== J(now[k]))
      .map((k) => `${k}: ${J(cfgStart[k])} → ${J(now[k])}`);
  };
  console.log("— kiểm kê lúc chạy");
  const inv = await ev(DOCK_INVENTORY);
  ok(inv.nBad === 0, "không phần tử nào ngoài shadow root Prism mang lớp dock-* / prism-dock", inv);
  ok(!inv.oldDrawer && !inv.agyDockAttr && !inv.oldCss, "không còn ngăn kéo Cài đặt cũ, data-agy-dock, CSS cũ", inv);
  ok(!(await ev(`Object.keys(localStorage).some((k) => k.endsWith(':codePrism') || k === 'codePrism')`)),
    "không còn khóa trình duyệt codePrism");
  const bun = await ev(BUNDLES);
  ok(bun.n > 0 && !Object.keys(bun.hit).length, `${bun.n} chunk JS đã nạp không còn chữ của bản tự viết`, bun.hit);

  if (process.env.DEBUG_CFG) console.log("   cfg đổi:", await cfgDiff());
  console.log("— mở hộp thoại gốc");
  await click(tid("settings-button"), "settings-button");
  await until(`!!${dlg}`, 10000, "hộp thoại Cài đặt");
  ok(await ev(`${tid("settings-nav-item-Appearance")}?.dataset.active === "true"`), "mở ở mục Giao diện");
  ok(await t.until(`!!${q(CARD)}`, 60000), "thẻ cài đặt của Prism gắn vào mục Giao diện");
  // Kiểu của trung tâm cài đặt Prism (mở mục gập để có dòng, nhóm nút và công tắc của nó) để so với các mục Synchro.
  const head = `${q(CARD)}.querySelector('.ag-cs-settings-fold-head')`;
  if (await ev(`${head}?.getAttribute('aria-expanded') !== 'true'`)) await click(head, "mở trung tâm cài đặt Prism");
  await t.until(`!!${q(CARD)}.querySelector('.divide-y [role="group"][data-ui-kind="switch"]')`, 20000);
  const prismLook = await ev(LOOK(`${q(CARD)}.querySelector('.divide-y')`,
    `${q(CARD)}.querySelector('.divide-y [role="group"]:not([data-ui-kind="switch"])')`,
    `${q(CARD)}.querySelector('[role="group"][data-ui-kind="switch"]')`));
  // Nút của chủ nhà (ngoài thẻ của Prism): không còn chủ đề 4 nút, nút mở Dock hay khối ghi công tự viết.
  const look = await ev(`[...${dlg}.querySelectorAll('button')].filter((b) => !b.closest('#ag-cs-settings-sec'))
    .map((b) => b.textContent.trim())`);
  ok(!look.some((x) => /Obsidian|Warm Charcoal|Daylight Crystal|Warm Alabaster|Prism Dock|ghi công/.test(x)),
    "phần của chủ nhà trong hộp thoại không có chủ đề 4 nút, nút mở Dock hay ghi công", look.slice(0, 30));
  const navs = await ev(`[...${dlg}.querySelectorAll('nav [data-testid]')].map((b) => b.dataset.testid)`);
  ok(J(navs) === J(["settings-nav-item-Appearance", "cs-set-tab-sessions", "cs-set-tab-perm", "cs-set-tab-browser",
    "cs-set-tab-ext", "cs-set-tab-github", "cs-set-tab-editor", "cs-set-tab-run"]),
    "Giao diện rồi bảy mục của Synchro", navs);

  if (process.env.DEBUG_CFG) console.log("   cfg đổi:", await cfgDiff());
  console.log("— bảy mục của Synchro, ngoài Giao diện");
  const row = (name) => `[...${dlg}.querySelectorAll('.cs-setdlg-row')].find((r) => r.dataset.row === ${J(name)})`;
  for (const k of ["sessions", "perm", "browser", "github", "editor", "run"]) {
    await click(tid("cs-set-tab-" + k), "mục " + k);
    await sleep(600);
    const s = await ev(`(() => { const d = ${dlg}; const b = d.querySelector('.cs-setdlg-body');
      return { tab: b.querySelector('[data-syn-tab]')?.dataset.synTab, h2: b.querySelector('h2')?.textContent,
        anchor: !!b.querySelector('[data-prism-anchor]'), card: !!d.querySelector('#ag-cs-settings-sec'),
        rows: b.querySelectorAll('.cs-setdlg-row').length,
        dock: [...b.querySelectorAll('*')].some((e) => typeof e.className === 'string'
          && /(^|\\s)(dock-|prism-dock)/.test(e.className)) }; })()`);
    ok(s.tab === k && s.h2 && !s.anchor && !s.card && s.rows > 0 && !s.dock,
      `mục ${k}: thân riêng, không mốc Prism, không thẻ Prism, không lớp Dock`, s);
  }
  // Kiểu: thẻ, nhóm phân đoạn, nút đang chọn, công tắc của mục Synchro so với của trung tâm cài đặt Prism (cùng nền
  // tối, cùng biến màu). Mục Phiên có đủ ba loại.
  await click(tid("cs-set-tab-sessions"), "mục Phiên");
  const synLook = await ev(LOOK(`${dlg}.querySelector('.cs-setdlg-card')`, `${dlg}.querySelector('.cs-setdlg-seg')`,
    `${dlg}.querySelector('.cs-setdlg-switch[aria-checked="true"]') ?? ${dlg}.querySelector('.cs-setdlg-switch')`));
  const differ = [];
  for (const part of ["card", "seg", "pressed", "sw"]) {
    for (const [k, v] of Object.entries(prismLook[part] ?? {})) {
      // Màu nền công tắc tùy bật / tắt: so riêng bên dưới.
      if (part === "sw" && k === "background-color") continue;
      if (synLook[part]?.[k] !== v) differ.push(`${part}.${k}: Prism ${v} · Synchro ${synLook[part]?.[k]}`);
    }
  }
  ok(!differ.length && prismLook.card && synLook.card, "thẻ, nhóm phân đoạn, nút đang chọn và công tắc như của Prism",
    differ.length ? differ : { prismLook, synLook });
  ok(synLook.thumb?.width === prismLook.thumb?.width && synLook.thumb?.height === prismLook.thumb?.height,
    "núm công tắc cùng cỡ với của Prism", { prism: prismLook.thumb, syn: synLook.thumb });
  ok(!(await ev(`!!${row("Gợi ý câu nhắn tiếp")}`)), "không còn dòng Gợi ý câu nhắn tiếp (Prompt Suggester của Prism)");
  // Ô tìm và nhóm gấp như trung tâm cài đặt của Prism: tìm thấy cả dòng ở mục khác, xóa chữ thì trở lại mục đang mở.
  const find = async (v) => {
    await ev(`(() => { const i = ${tid("cs-set-find")};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${J(v)});
      i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await sleep(300);
    return ev(`({ rows: [...${dlg}.querySelectorAll('.cs-setdlg-row')].filter((x) => x.offsetHeight)
      .map((x) => x.dataset.row), none: ${dlg}.querySelector('.cs-setdlg-none').offsetHeight > 0 })`);
  };
  const all = await find(""), hit = await find("tien to nhanh"), miss = await find("zzzz"), back = await find("");
  ok(J(hit.rows) === J(["Tiền tố nhánh"]) && !hit.none, "tìm không dấu ra dòng ở mục GitHub", hit);
  ok(!miss.rows.length && miss.none, "không có dòng khớp thì báo", miss);
  ok(back.rows.length > 1 && J(back) === J(all), "xóa chữ thì trở lại mục đang mở", back);
  const grp = `${dlg}.querySelector('.cs-setdlg-group-t')`;
  await click(grp, "gấp nhóm đầu"); await sleep(300);
  const shut = await ev(`[${grp}.getAttribute('aria-expanded'), ${dlg}.querySelectorAll('.cs-setdlg-row').length]`);
  await click(grp, "mở lại nhóm đầu"); await sleep(300);
  ok(shut[0] === "false" && shut[1] < all.rows.length && (await ev(`${grp}.getAttribute('aria-expanded')`)) === "true",
    "nhóm gấp lại và mở ra được", shut);
  // Ghi đúng chỗ cũ: công tắc / lựa chọn / ô chữ ở máy chủ đi qua PATCH /api/code/prefs.
  await click(tid("cs-set-tab-sessions"), "mục Phiên");
  let n = sent.length;
  const sw = `${row("Phân loại trạng thái phiên")}?.querySelector('[role="switch"]')`;
  const was = await ev(`${sw}.getAttribute("aria-checked")`);
  ok(was === String(!!p0.classify), "công tắc Phân loại trạng thái phiên đọc đúng cài đặt máy chủ",
    { was, p0: p0.classify });
  await click(sw, "công tắc phân loại");
  ok((await patched(++n))?.classify === !p0.classify, "bật / tắt phân loại ghi lên /api/code/prefs", sent.at(-1));
  await click(`${row("Lưu trữ phiên không hoạt động")}?.querySelector('[data-value="7"]')`, "lưu trữ sau 7 ngày");
  ok((await patched(++n))?.archiveAfter === 7, "lựa chọn lưu trữ ghi archiveAfter", sent.at(-1));
  await click(tid("cs-set-tab-perm"), "mục Quyền");
  await click(`${row("Quyền mặc định")}?.querySelector('[data-value="ask"]')`, "Hỏi trước");
  ok((await patched(++n))?.permMode === "ask", "quyền mặc định ghi permMode", sent.at(-1));
  await click(tid("cs-set-tab-browser"), "mục Trình duyệt");
  await click(`${row("Giữ cookie")}?.querySelector('[data-value="session"]')`, "cookie theo phiên");
  ok((await patched(++n))?.cookies === "session", "giữ cookie ghi cookies", sent.at(-1));
  await click(tid("cs-set-tab-github"), "mục GitHub");
  await click(`${row("Tiền tố nhánh")}?.querySelector('input')`, "ô tiền tố");
  await ev(`(() => { const i = ${row("Tiền tố nhánh")}.querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'syn-s6');
    i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await t.key("Enter", "Enter", 13);
  ok((await patched(++n))?.branchPrefix === "syn-s6", "tiền tố nhánh ghi branchPrefix", sent.at(-1));
  await click(tid("cs-set-tab-editor"), "mục Trình soạn mã");
  const edRows = await ev(`[...${dlg}.querySelectorAll('.cs-setdlg-row')].map((r) => r.dataset.row)`);
  ok(J(edRows) === J(["Giao diện trình soạn"]), "Trình soạn mã chỉ còn giao diện trình soạn", edRows);
  await click(`${row("Giao diện trình soạn")}?.querySelector('[data-value="Dark"]')`, "trình soạn tối");
  ok((await ev(`localStorage.getItem(${J(`u:${uid}:p:codeEdTheme`)})`)) === J("Dark"),
    "giao diện trình soạn ghi khóa trình duyệt cũ", await ev(`localStorage.getItem(${J(`u:${uid}:p:codeEdTheme`)})`));
  await click(tid("cs-set-tab-run"), "mục Chạy thử");
  ok((await ev(`${dlg}.querySelectorAll('.cs-setdlg-badge').length`)) >= 3, "Chạy thử có trạng thái từng cách chạy");
  await click(tid("settings-nav-item-Appearance"), "mục Giao diện");
  ok(await t.until(`!!${q(CARD)}`, 30000), "quay về Giao diện thì Prism gắn lại thẻ cài đặt");
  await t.key("Escape", "Escape", 27);
  await until(`!${dlg}`, 5000, "Esc đóng");

  if (process.env.DEBUG_CFG) console.log("   cfg đổi:", await cfgDiff());
  console.log("— lối vào khác");
  await ev(`location.hash = "#settings"`);
  ok(await t.until(`!!${dlg} && !!${tid("settings-nav-item-Appearance")}`, 10000), "/code#settings mở hộp thoại gốc");
  await t.key("Escape", "Escape", 27);
  await until(`!${dlg}`, 5000, "Esc đóng");
  ok(!(await ev(`location.hash`)).startsWith("#settings"), "đóng thì bỏ #settings");
  await click(tid("cs-more-button"), "menu ⋮");
  await click(tid("cs-settings-item"), "Cài đặt trong menu ⋮");
  ok(await t.until(`!!${dlg}`, 10000), "menu ⋮ mở hộp thoại gốc");
  await t.key("Escape", "Escape", 27);
  await until(`!${dlg}`, 5000, "Esc đóng");

  console.log("— dòng Chế độ sáng tối sau khi bấm nút sáng / tối ở đầu trang");
  // Nút của Prism ghim chế độ ở phía nó; chọn ở Cài đặt sau đó phải thắng, cả sau khi tải lại trang.
  const look1 = () => ev(`JSON.stringify([document.documentElement.getAttribute("data-ag-cs-theme"),
    document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor])`);
  const pick = async (name) => {
    await ev(`location.hash = "#settings"`);
    await until(`!!${dlg} && !!${tid("settings-nav-item-Appearance")}`, 10000, "Cài đặt");
    await click(`[...${dlg}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${J(name)})`, name);
    await sleep(1500);
    await t.key("Escape", "Escape", 27);
    await until(`!${dlg}`, 5000, "Esc đóng");
    return look1();
  };
  const dark0 = await pick("Tối"), light0 = await pick("Sáng");
  ok(dark0 !== light0, "chọn Sáng / Tối đổi giao diện", { dark0, light0 });
  await click(q("#ag-prism-theme-toggle"), "nút sáng / tối ở đầu trang");
  await sleep(1500);
  ok((await look1()) === dark0, "nút đầu trang đổi sang tối", await look1());
  ok((await pick("Sáng")) === light0, "chọn Sáng ở Cài đặt: về sáng", await look1());
  await click(q("#ag-prism-theme-toggle"), "nút sáng / tối ở đầu trang");
  await sleep(1500);
  await click(q("#ag-prism-theme-toggle"), "nút sáng / tối lần hai");
  await sleep(1500);
  ok((await pick("Tối")) === dark0, "chọn Tối ở Cài đặt: sang tối", await look1());

  if (process.env.DEBUG_CFG) console.log("   cfg đổi:", await cfgDiff());
  console.log("— phông và cỡ chữ trình soạn: phần tử font-customizer trang trí");
  // Khóa cũ của dòng phông đã bỏ: còn trong trình duyệt cũng không được dùng.
  await ev(`localStorage.setItem(${J(`u:${uid}:p:codeFont`)}, ${J(J("SynOldPrefMono"))}); 1`);
  const sid = Date.now();
  await ev(`(() => {
    const s = { nodes: [{ id: 1, parent: 0, user: "demo", atts: [], done: true, mode: "code", time: ${sid},
      ai: "Mẫu:\\n\\n\`\`\`ts\\nexport const x = 1;\\n\`\`\`\\n" }], sel: {}, ws: true };
    localStorage.setItem("u:${uid}:codeS:${sid}", JSON.stringify(s));
    const k = "u:${uid}:p:codeList", l = JSON.parse(localStorage.getItem(k) ?? "[]");
    l.unshift({ id: ${sid}, title: "Demo phông", upd: Date.now() });
    localStorage.setItem(k, JSON.stringify(l)); return 1; })()`);
  await P("Page.navigate", { url: "about:blank" });
  await sleep(300);
  await P("Page.navigate", { url: `${B}/code#s=${sid}` });
  await until(`document.querySelectorAll(".cs-turn").length === 1`, 60000, "phiên demo");
  await until(PRISM_READY, 120000, "Prism gắn lại");
  await click(`document.querySelector('.cs-turn [data-cb] button[title="Mở trong khung soạn thảo"], `
    + `.cs-turn [data-cb] button[title="Chạy thử"]')`, "mở khối code");
  if (await ev(`!!${tid("cs-art-code")}`)) await click(tid("cs-art-code"), "thẻ Mã");
  const monaco = await t.until(`!!document.querySelector('[data-testid="artifact-view"] .monaco-editor .view-lines')
    && !!window.monaco?.editor?.getEditors?.().length`, 60000);
  ok(monaco, "trình soạn Monaco mở");
  if (monaco) {
    const old = await ev(`[...document.querySelectorAll('.monaco-editor *')]
      .some((e) => (e.style?.fontFamily || '').includes('SynOldPrefMono'))`);
    ok(!old, "khóa phông cũ của chủ nhà không còn đặt chữ cho trình soạn");
    // Phần tử nào nhận phông / cỡ chữ khi trình soạn được đặt chữ (đúng chỗ hai dòng cũ đổi qua tùy chọn Monaco).
    const probe = await ev(`(async () => {
      const ed = monaco.editor.getEditors()[0];
      ed.updateOptions({ fontFamily: 'SynProbeMono', fontSize: 17 });
      await new Promise((r) => setTimeout(r, 400));
      const els = [...document.querySelectorAll('.monaco-editor *')]
        .filter((e) => (e.style?.fontFamily || '').includes('SynProbeMono'));
      els.forEach((e) => e.setAttribute('data-syn-probe', ''));
      return els.map((e) => e.className.split(' ')[0]);
    })()`);
    ok(probe.includes("view-lines"), "Monaco đặt phông của trình soạn lên .view-lines", probe);
    const c0 = await ev(`(({ codeFont, codeFontCustom, uiFontSize }) => ({ codeFont, codeFontCustom, uiFontSize }))(
      window.__agPrism.getState().cfg)`);
    for (const [k, v] of [["codeFont", "custom"], ["codeFontCustom", "Courier New"], ["uiFontSize", "16px"]]) {
      await ev(`window.__agPrismSetting(${J(J({ key: k, value: v }))})`);
      await t.until(`window.__agPrism.getState().cfg[${J(k)}] === ${J(v)}`, 20000);
    }
    const styled = await t.until(`!!document.getElementById('ag-prism-custom-fonts-style')`, 20000);
    ok(styled, "font-customizer của Prism cài luật phông trên /code");
    const hits = await ev(`(() => {
      const sh = document.getElementById('ag-prism-custom-fonts-style')?.sheet;
      const els = [...document.querySelectorAll('[data-syn-probe]')];
      const out = [];
      for (const r of sh ? sh.cssRules : []) {
        if (!r.selectorText) continue;
        const m = els.filter((e) => { try { return e.matches(r.selectorText); } catch { return false; } });
        if (m.length) out.push({ props: [...r.style].filter((p) => /^font/.test(p)), on: m.map((e) =>
          e.className.split(' ')[0]) });
      }
      const vl = document.querySelector('[data-syn-probe].view-lines');
      return { out, family: vl && getComputedStyle(vl).fontFamily };
    })()`);
    const props = new Set(hits.out.flatMap((h) => h.props));
    ok(props.has("font-family") && props.has("font-size"),
      "luật của font-customizer chọn đúng phần tử trình soạn được đặt phông và cỡ chữ", hits.out);
    ok(/Courier New/.test(hits.family ?? ""), "phông Prism thắng trên trình soạn", hits.family);
    for (const [k, v] of Object.entries(c0)) {
      await ev(`window.__agPrismSetting(${J(J({ key: k, value: v }))})`);
      await t.until(`window.__agPrism.getState().cfg[${J(k)}] === ${J(v)}`, 20000);
    }
  }
  ok((await look1()) === dark0, "tải lại trang vẫn giữ chế độ đã chọn", await look1());

  console.log("— thẻ Prism trong Cài đặt ở màn hẹp");
  await t.size(390, 844);
  await ev(`location.hash = "#settings"`);
  await until(`!!${q(CARD)}`, 20000, "thẻ Prism");
  await sleep(800);
  const cut = await ev(`(() => { const c = ${q(CARD)}, r = c.getBoundingClientRect(), up = c.previousElementSibling;
    const h = c.querySelector(".ag-cs-settings-fold-head"), k = [...h.querySelectorAll("svg")].at(-1);
    const b = k.getBoundingClientRect(), hb = h.getBoundingClientRect();
    return { gap: up ? Math.round(r.top - up.getBoundingClientRect().bottom) : null,
      right: Math.round(hb.right - b.right),
      wide: h.scrollWidth - h.clientWidth, off: Math.round(r.right - innerWidth) }; })()`);
  ok(cut.right >= 4 && cut.wide <= 0 && cut.off <= 0, "390: mũi tên ở đầu thẻ nằm trọn trong thẻ", cut);
  ok(cut.gap === null || cut.gap >= 8, "390: thẻ cách phần phía trên", cut);
  await shot("the-prism-390");
  await t.key("Escape", "Escape", 27);
  const changed = await cfgDiff();
  ok(!changed.length, "cấu hình Prism của tài khoản không đổi sau mọi thao tác của chủ nhà", changed);
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  await api("PATCH", "/api/code/prefs", { classify: p0.classify, archiveAfter: p0.archiveAfter, permMode: p0.permMode,
    cookies: p0.cookies, branchPrefix: p0.branchPrefix })
    .catch((e) => console.log("không trả lại cài đặt:", e.message));
  t.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
