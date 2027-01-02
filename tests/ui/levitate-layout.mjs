// Bố cục của không gian Levitate (/code) trên giao diện thật với dev:mock, ở cả bốn chủ đề của Prism (hai tối, hai
// sáng), máy tính 1440px và điện thoại 390px: đầu thanh bên ghi "Levitate" (nét mảnh, phông của Prism; ô biểu tượng để
// Prism vẽ dấu của nó),
// tiêu đề thẻ là Levitate và biểu tượng thẻ là của Synchro; các nút ở đầu khung không đè nhau, nằm trọn trong màn và
// tên phiên còn đọc được; chữ trong nút, viên thuốc và thẻ không chạm viền, không tràn; trên điện thoại ngăn kéo thanh
// bên mở đủ rộng và đóng bằng nền mờ; thanh dưới của ô soạn nằm trọn trong ô.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 CDP_PORT=9473 node tests/ui/levitate-layout.mjs (mặc định cổng 3200).
import { mkdirSync } from "node:fs";
import os from "node:os";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-layout`;
mkdirSync(SHOTS, { recursive: true });
const { cookie, uid } = await login(B);
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9373), name: "levitate-layout", shots: SHOTS });
const { P, ev, shot } = t;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
};
const until = async (expr, ms = 30000, what = expr) => {
  if (!(await t.until(expr, ms))) throw new Error("timeout: " + what);
};
const THEMES = {
  obsidian: { themeOverride: "dark", palette: "obsidian" }, warm: { themeOverride: "dark", palette: "warm" },
  crystal: { themeOverride: "light", lightPreset: "crystal" }, alabaster: { themeOverride: "light", lightPreset: "alabaster" },
};

// Chữ chạm viền / tràn: với mỗi nút, viên thuốc, thẻ có viền hay nền riêng đang hiện, so khung chữ thật (Range trên các
// nút chữ) với khung bên trong viền. Chữ bị cắt có dấu … (text-overflow) thì không tính là tràn.
const TOUCH = `(() => {
  const sel = 'button, [role="button"], [data-testid="autonomous-mode-inline"], .agy-tip-card, .cs-chip';
  const bad = [];
  for (const el of document.querySelectorAll(sel)) {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (!r.width || !r.height || cs.visibility === "hidden" || +cs.opacity === 0) continue;
    if (r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight) continue;
    const framed = parseFloat(cs.borderLeftWidth) > 0 || !/rgba\\(0, 0, 0, 0\\)|transparent/.test(cs.backgroundColor);
    if (!framed) continue;
    const texts = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent.trim()) continue;
      const p = n.parentElement, ps = getComputedStyle(p);
      if (ps.display === "none" || ps.visibility === "hidden") continue;
      // Chữ cắt có dấu … là chủ ý: phần chữ vượt khung nằm trong hộp cắt.
      const clip = p.closest('[style*="ellipsis"]') || ps.textOverflow === "ellipsis" || ps.overflow === "hidden";
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const b of rg.getClientRects()) if (b.width > 0) texts.push({ b, clip });
    }
    if (!texts.length) continue;
    // Nút ở đầu khung, đầu code block và thanh dưới ô soạn: một dòng chữ không được gãy thành hai.
    if (el.closest('.cb-tools, .cs-head, .cs-cxbar, [data-testid="input-box-bottom-toolbar"]')
      && new Set(texts.map(({ b }) => Math.round(b.top))).size > 1) {
      bad.push({ el: (el.getAttribute("data-testid") || el.className || el.tagName).toString().slice(0, 40),
        text: el.innerText.trim().slice(0, 30), wrapped: true });
      continue;
    }
    const L = r.left + parseFloat(cs.borderLeftWidth), R = r.right - parseFloat(cs.borderRightWidth);
    const T = r.top + parseFloat(cs.borderTopWidth), Bm = r.bottom - parseFloat(cs.borderBottomWidth);
    for (const { b, clip } of texts) {
      const gapL = b.left - L, gapR = R - b.right, gapT = b.top - T, gapB = Bm - b.bottom;
      if (gapL < 2 || (!clip && gapR < 2) || gapT < -1 || gapB < -1) {
        bad.push({ el: (el.getAttribute("data-testid") || el.className || el.tagName).toString().slice(0, 40),
          text: el.innerText.trim().slice(0, 30), gapL: Math.round(gapL), gapR: Math.round(gapR),
          gapT: Math.round(gapT), gapB: Math.round(gapB) });
        break;
      }
    }
  }
  return bad;
})()`;

// Đầu khung: các phần tử hiện không đè nhau, nằm trong màn; tên phiên đủ rộng để đọc.
const HEAD = `(() => {
  const head = document.querySelector(".cs-head");
  const items = [...head.querySelectorAll(":scope > *, .cs-head-lead > *, .cs-tools > *")]
    .filter((e) => !e.matches(".cs-head-lead, .cs-tools") && e.getBoundingClientRect().width > 0);
  const box = (e) => e.getBoundingClientRect();
  const hits = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = box(items[i]), b = box(items[j]);
    if (a.right > b.left + 0.5 && b.right > a.left + 0.5 && a.bottom > b.top + 0.5 && b.bottom > a.top + 0.5)
      hits.push([items[i].className, items[j].className]);
  }
  const out = items.filter((e) => box(e).left < -0.5 || box(e).right > innerWidth + 0.5).map((e) => e.className);
  const crumb = document.querySelector(".cs-crumb");
  const wrap = items.filter((e) => box(e).height > 40).map((e) => e.className);
  return { hits, out, wrap, crumbW: Math.round(crumb.getBoundingClientRect().width) };
})()`;

// Thanh dưới của ô soạn: mọi nút nằm trọn trong khung ô soạn.
const FOOT = `(() => {
  const card = document.querySelector('[data-testid="agent-input-box"] .surface-composer-card')
    ?? document.querySelector(".surface-composer-card");
  const bar = document.querySelector('[data-testid="input-box-bottom-toolbar"]');
  if (!card || !bar) return { missing: true };
  const c = card.getBoundingClientRect();
  const out = [...bar.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0)
    .filter((b) => { const r = b.getBoundingClientRect(); return r.left < c.left - 0.5 || r.right > c.right + 0.5; })
    .map((b) => b.getAttribute("aria-label") || b.className);
  // Tên model là thứ nhường chỗ sau cùng: hoặc hiện trọn, hoặc thu hẳn về biểu tượng, không cắt dở.
  const n = bar.querySelector(".cs-mtrig-n");
  const cut = n.clientWidth > 0 && n.scrollWidth > n.clientWidth ? n.textContent : null;
  return { out, cut };
})()`;

// Màn phiên mới khi ô soạn cao lên: mép dưới thẻ Home Studio còn cách ô soạn đủ cho linh vật (49px trên mép ô; 16px khi
// tắt linh vật), lời chào không bị mép trên cắt ngang, lớp cực quang của Prism vẫn phủ tới đáy khung.
const GROWN = `(() => {
  const home = document.querySelector(".cs-home").getBoundingClientRect();
  const card = document.querySelector(".ag-cs-home-panel-seat").getBoundingClientRect();
  const box = document.querySelector(".cs-home .cs-composer").getBoundingClientRect();
  const words = document.createRange(); words.selectNode(document.querySelector(".cs-greet").lastChild);
  const mark = document.querySelector(".home-greeting-mark").getBoundingClientRect();
  const text = words.getBoundingClientRect();
  const cut = [mark, text].some((r) => home.top > r.top + 6 && home.top < r.bottom - 1);
  const aura = document.querySelector(".cs-home>.ag-cs-ripple-host")?.getBoundingClientRect();
  const crab = document.documentElement.getAttribute("data-ag-cs-has-crab") === "1";
  return { gap: Math.round(box.top - card.bottom), need: crab ? 49 : 16, crab,
    over: Math.round(box.bottom - home.bottom), cut,
    bare: aura ? Math.round(home.bottom - aura.bottom) : 0 };
})()`;

const demo = Date.now();
try {
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await P("Page.navigate", { url: B + "/code" });
  await until(`!!document.querySelector('[data-testid="cs-editor"]')`, 60000, "Levitate");
  // Phiên mẫu chỉ ở trình duyệt này: một câu trả lời có code block mang đường dẫn tệp dài.
  const ai = "Hàm đây:\n\n```ts\n// src/lib/tinh-tong-hai-so.ts\nexport function tinhTong(a: number, b: number) {\n"
    + "  return a + b;\n}\n```\n";
  const sess = { nodes: [{ id: 1, parent: 0, user: "viết hàm tính tổng", atts: [], done: true, mode: "code", time: demo,
    ai }], sel: {}, ws: true };
  await ev(`(() => {
    localStorage.setItem("u:${uid}:codeS:${demo}", ${JSON.stringify(JSON.stringify(sess))});
    const k = "u:${uid}:p:codeList", l = JSON.parse(localStorage.getItem(k) ?? "[]");
    l.unshift({ id: ${demo}, title: "Bố cục mẫu", upd: Date.now() });
    localStorage.setItem(k, JSON.stringify(l)); return 1; })()`);
  for (const [k, cfg] of Object.entries(THEMES)) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const phone = w < 500, tag = `${k} ${w}px`;
      await t.size(w, h, phone);
      await ev(`localStorage.setItem("u:${uid}:codePrism", ${JSON.stringify(JSON.stringify(cfg))})`);
      await P("Page.navigate", { url: B + "/code" });
      await until(`!!document.querySelector('[data-testid="cs-editor"]') && !!window.__agPrism`, 60000, "Levitate");
      await sleep(1800);
      if (k === "obsidian" && w === 1440) {
        const id = await ev(`(() => { const n = document.querySelector(".cs-name"), cs = getComputedStyle(n);
          return { text: n.innerText, svg: !!document.querySelector(".cs-side-top svg:not(.cs-icon svg)"),
            brandSvg: !!document.querySelector(".cs-brand svg"), weight: +cs.fontWeight, font: cs.fontFamily,
            brandTid: document.querySelector(".cs-brand")?.dataset.testid,
            brandPaths: document.querySelectorAll(".cs-brand svg *").length,
            title: document.title, icons: [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.href) }; })()`);
        // Ô biểu tượng của chủ nhà (app-icon-new-conversation-button) chỉ có khung SVG trống: dấu hiệu trong đó do
        // Prism vẽ như ở cửa sổ chủ nhà gốc, Levitate không tự vẽ logo.
        ok(id.text === "Levitate" && id.brandSvg && id.brandTid === "app-icon-new-conversation-button"
          && !id.brandPaths, "đầu thanh bên ghi Levitate, ô biểu tượng để Prism vẽ", id);
        ok(id.weight <= 400 && /Google Sans Flex/.test(id.font), "tên ghi bằng phông của Prism, nét mảnh", id);
        ok(id.title === "Levitate", "tiêu đề thẻ là Levitate", id.title);
        ok(id.icons.length > 0 && !id.icons.some((u) => /code-space/.test(u)), "biểu tượng thẻ là của Synchro", id.icons);
      }
      const head = await ev(HEAD);
      ok(!head.hits.length && !head.out.length && !head.wrap.length, `${tag}: đầu khung không đè, không tràn`, head);
      ok(head.crumbW >= 60, `${tag}: tên phiên ở đầu khung còn đọc được`, head);
      const foot = await ev(FOOT);
      ok(!foot.missing && !foot.out.length, `${tag}: thanh dưới ô soạn nằm trọn trong ô`, foot);
      ok(!foot.cut, `${tag}: tên model không bị cắt dở`, foot);
      const touch = await ev(TOUCH);
      ok(!touch.length, `${tag}: chữ không chạm viền, không tràn (màn đầu)`, touch);
      await shot(`home-${k}-${w}`);
      if (phone) {
        ok(await ev(`getComputedStyle(document.querySelector(".cs-side")).boxShadow === "none"`),
          `${tag}: ngăn kéo đóng không để lại bóng ở mép trang`);
        await ev(`document.querySelector('[data-testid="cs-open-side"]').click()`);
        await sleep(700);
        const d = await ev(`(() => { const s = document.querySelector(".cs-side").getBoundingClientRect();
          const n = document.querySelector(".cs-name").getBoundingClientRect();
          return { w: Math.round(s.width), l: Math.round(s.left), nameIn: n.left >= s.left && n.right <= s.right }; })()`);
        ok(d.w >= 260 && d.l >= -1 && d.nameIn, `${tag}: ngăn kéo thanh bên mở đủ rộng`, d);
        ok(!(await ev(TOUCH)).length, `${tag}: chữ trong ngăn kéo không chạm viền`, await ev(TOUCH));
        await shot(`drawer-${k}-${w}`);
        await ev(`document.querySelector(".cs-scrim").click()`);
        await sleep(500);
        ok(!(await ev(`!!document.querySelector(".cs-split[data-drawer]")`)), `${tag}: bấm nền mờ đóng ngăn kéo`);
      }
      // Phiên có một lượt với code block (đầu khối có Diff, Chạy, Mở, tải, liên kết, Sao chép) và giai đoạn.
      await P("Page.navigate", { url: "about:blank" });
      await P("Page.navigate", { url: `${B}/code#s=${demo}` });
      await until(`document.querySelectorAll(".cs-turn [data-cb]").length === 1 && !!window.__agPrism`, 30000,
        "phiên có code block");
      await sleep(1800);
      const tt = await ev(TOUCH);
      ok(!tt.length, `${tag}: chữ không chạm viền, không tràn, nút không gãy dòng (phiên có lượt)`, tt);
      const h2 = await ev(HEAD);
      ok(!h2.hits.length && !h2.out.length && !h2.wrap.length, `${tag}: đầu khung của phiên không đè`, h2);
      const f2 = await ev(FOOT);
      ok(!f2.missing && !f2.out.length && !f2.cut,
        `${tag}: thanh dưới có cụm số đo vẫn trọn, tên model không cắt dở`, f2);
      await shot(`session-${k}-${w}`);
    }
  }
  // Cấu hình ghi đè lên bản đã lưu của tài khoản, nên linh vật phải nói rõ bật hay tắt.
  const pets = { ...THEMES.obsidian, mascot: "quad-minis", features: { mascot: true } };
  const bare = { ...THEMES.alabaster, mascot: "off" };
  for (const [w, h, cfg] of [[1440, 900, pets], [1280, 720, pets], [1024, 768, pets], [390, 844, pets],
    [1280, 720, bare], [390, 844, bare]]) {
    await t.size(w, h, w < 500);
    await ev(`localStorage.setItem("u:${uid}:codePrism", ${JSON.stringify(JSON.stringify(cfg))})`);
    await P("Page.navigate", { url: "about:blank" });
    await P("Page.navigate", { url: B + "/code" });
    await until(`/Chỉ đếm/.test(document.querySelector(".ag-cs-home-panel-seat")?.textContent ?? "")`, 60000,
      "thẻ Home Studio");
    await sleep(1200);
    const fits = (g) => g.crab === (cfg === pets) && g.gap >= g.need && g.over <= 0 && !g.cut && g.bare <= 0;
    const at = `${w}x${h}${cfg === bare ? " tắt linh vật" : ""}`, rest = await ev(GROWN);
    ok(fits(rest), `${at}: ô soạn trống không phủ thẻ Home Studio, còn chỗ trên mép ô`, rest);
    await ev(`document.querySelector('[data-testid="cs-editor"]').focus()`);
    await t.type("Viết hàm đọc tệp cấu hình.\n" + "Mỗi môi trường một tệp riêng, ".repeat(9));
    await sleep(900);
    const grown = await ev(GROWN);
    ok(fits(grown), `${at}: gõ nhiều dòng thì trang cuộn theo, thẻ vẫn đứng trên ô soạn`, grown);
    await shot(`grown-${w}${cfg === bare ? "-khong-linh-vat" : ""}`);
    // Chữ đang gõ là bản nháp, tải lại trang vẫn còn: xóa đi để cỡ sau đo ô soạn trống.
    await ev(`document.querySelector('[data-testid="cs-editor"]').focus(),
      document.execCommand("selectAll"), document.execCommand("delete")`);
    await sleep(700);
  }
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  await ev(`(() => { localStorage.removeItem("u:${uid}:codePrism"); localStorage.removeItem("u:${uid}:codeS:${demo}");
    const k = "u:${uid}:p:codeList";
    localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k) ?? "[]").filter((x) => x.id !== ${demo})));
  })()`).catch((e) => console.log("không dọn phiên mẫu:", e.message));
  t.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
