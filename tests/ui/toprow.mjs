// Trên giao diện, bằng Chrome ẩn trên npm run dev:mock: hàng đầu trang thẳng hàng, đo bằng khung thật của từng nút.
// 1. Trình duyệt thường: logo đầu thanh điều hướng (nút mở / đóng bảng đoạn chat, duy nhất) và mọi nút của thanh trên
//    cùng một đường tâm; lề trái của logo bằng lề phải của nút cuối; logo và bảng đoạn chat cùng mép trên.
// 2. Trong Synchro Desktop (preload giả, tests/lib/deskfake.mjs): một hàng 52px trên cùng, đèn giao thông (vẽ bởi
//    macOS, vị trí ở shared/desktop/toprow.ts), Lùi / Tới, thanh trên của trang và thanh công cụ khung cùng tâm 26px;
//    lề trái của đèn bằng lề phải của nút cuối; cột thanh điều hướng có tâm trùng tâm nhóm đèn; thanh điều hướng và
//    bảng đoạn chat bắt đầu ngay dưới hàng; không gì của trang nằm dưới đèn; đúng một nút mở bảng đoạn chat (logo).
//    Thêm: cửa sổ hẹp, toàn màn hình (trở lại như web), khung mở từ thanh công cụ, Cài đặt, màn Code.
// Mỗi trạng thái chạy ở sáng / tối, VI / EN, bảng đoạn chat mở / thu gọn, trang chủ và một đoạn chat.
// Ảnh: SHOTS (mặc định <tmp>/synchro-ui/toprow). Chạy: node tests/ui/toprow.mjs.
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { freshUsage, login, openChrome, pinModel, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { MEASURE, ROW, iconCheck, near, rowCheck } from "../lib/toprow.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "toprow");
mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
  return c;
};

const check = (m, tag, mode, o) => rowCheck(m, tag, mode, ok, o);
// Nút sang không gian Code ở hàng trên: chữ hiện, có hình hay không, chữ có nằm trọn trong nút, nút có đè nút nào khác.
const PILL = `(() => {
  const b = document.querySelector('.main>.topbar .workbar [data-wb="code"]');
  if (!b) return null;
  const r = b.getBoundingClientRect(), tx = b.querySelector(".wb-tx");
  const tr = tx ? tx.getBoundingClientRect() : null;
  const hit = (o) => o.right > r.left + 0.5 && o.left < r.right - 0.5
    && o.bottom > r.top + 0.5 && o.top < r.bottom - 0.5;
  const others = [...document.querySelectorAll(".main>.topbar button, .main>.topbar .title-wrap")]
    .filter((e) => e !== b && !b.contains(e) && !e.contains(b) && e.offsetParent);
  return { text: tx ? tx.textContent.trim() : "", svg: !!b.querySelector("svg"),
    fits: !!tr && tr.width > 0 && tr.left >= r.left && tr.right <= r.right + 0.5
      && tx.scrollWidth <= tx.clientWidth + 1,
    inView: r.left >= 0 && r.right <= innerWidth + 0.5,
    hits: others.filter((e) => hit(e.getBoundingClientRect())).map((e) => e.className || e.tagName) };
})()`;
// Nút của trang trên thanh công cụ (ngoài khung của máy Mac) theo chế độ: web và app phải như nhau.
const PAGE_ITEMS = new Set(["incognito", "products", "tasks", "browser", "chat-files", "more", "share"]);
const pageItems = {};

const { cookie, uid } = await login(B);
freshUsage(uid);
let t = null;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9383), name: "toprow", shots: SHOTS });
  // Lỗi lúc chạy của trang (ngoại lệ, console.error) làm bài thử hỏng: ảnh của trang có lỗi không chứng minh gì.
  const errors = [];
  t.on("Runtime.consoleAPICalled", (p) => {
    if (p.type !== "error") return;
    const text = p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300);
    // Lỗi mạng của tài nguyên phụ (ảnh đại diện, favicon của dev-mock) không phải lỗi của giao diện.
    if (!/Failed to load resource|net::ERR_/.test(text)) errors.push(text);
  });
  const noErrors = (tag) => {
    const all = [...t.logs.splice(0), ...errors.splice(0)];
    ok(!all.length, `${tag}: không có lỗi lúc chạy (ngoại lệ, console.error)`, all);
  };
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: pinModel(uid) });
  await t.size(1280, 820);
  const ready = () => t.until(`!!document.querySelector(".composer textarea")
    && !!document.querySelector(".app>aside.sidebar")`, 120_000);
  // Bộ não không còn trên thanh điều hướng: mở bằng địa chỉ #v=brain như menu tài khoản và ⌘K.
  const openView = (nav) => nav === "brain" ? `(location.hash = "#v=brain"), 1`
    : `document.querySelector('.sidebar .nav [data-nav="${nav}"]')?.click()`;
  const setSide = async (open) => {
    const closed = await t.ev(`!!document.querySelector(".app>aside.sidebar.closed")`);
    const btn = JSON.stringify(open ? ".side-toggle" : ".side-mark");
    if (closed === open) await t.ev(`document.querySelector(${btn}).click()`);
    await sleep(500);
  };
  // Chuột rời khỏi logo: rê vào thì logo thành icon thu thanh bên (đúng thiết kế), ảnh chụp phải thấy logo.
  const rest = () => t.hover(640, 700);
  const openChat = async () => {
    await setSide(true);
    await t.ev(`document.querySelector(".app>aside.sidebar .chat-item:not(.pj-row):not(.code-item)")?.click()`);
    // Lần đầu dev-mock còn dịch màn đoạn chat nên chờ lâu hơn.
    return t.until(`!!document.querySelector(".main>.topbar .title-wrap")`, 90_000);
  };
  const goNew = async () => {
    await t.ev(`document.querySelector(".nav-new").click()`);
    await t.until(`!!document.querySelector(".hero")`, 15_000);
  };

  // Khung artifact: mở artifact đầu tiên của thư viện Artifacts (hộp thoại giữa màn hình), rồi đoạn chat của nó (khung
  // cạnh đoạn chat), phóng to khi bảng đoạn chat thu gọn, rồi cửa sổ 760px (khung phủ cả cửa sổ).
  async function artifactCases(mode) {
    await t.size(1280, 820);
    // Tự làm một artifact có đoạn chat riêng: artifact sẵn có của tài khoản dùng chung có thể không còn đoạn chat.
    await goNew();
    await t.ev(`document.querySelector(".composer textarea").focus()`);
    await t.type("Làm trang web cho quán cà phê"); await t.key("Enter", "Enter", 13);
    ok(await t.until(`!!document.querySelector(".art-card:not(.busy)") && !document.querySelector(".wl-status")`,
      120_000), `${mode}: đoạn chat có một artifact`);
    await t.shot(`${mode}-art-made`);
    await t.ev(`document.querySelector('.sidebar .nav [data-nav="artifacts"]')?.click()`);
    if (!(await t.until(`!!document.querySelector(".art-tile:not(.sk) .art-tile-open")`, 30_000))) {
      return ok(false, `${mode}: thư viện Artifacts có artifact để mở`);
    }
    await t.ev(`document.querySelector(".art-tile:not(.sk) .art-tile-open").click()`);
    ok(await t.until(`!!document.querySelector(".art-modal .art-panel")`, 15_000), `${mode}: hộp thoại artifact`);
    for (const [w, h] of [[1280, 820], [900, 560]]) {
      await t.size(w, h);
      await sleep(500);
      const m = await t.ev(MEASURE);
      const top = await t.ev(`document.querySelector(".art-modal .art-panel").getBoundingClientRect().top`);
      if (mode === "desk") {
        ok(top >= ROW && !m.under.length, `${mode} hộp thoại artifact ${w}×${h}: dưới hàng trên cùng (${top})`,
          m.under);
      }
      await t.shot(`${mode}-art-modal-${w}x${h}`);
    }
    await t.size(1280, 820);
    await t.ev(`[...document.querySelectorAll(".art-modal button")].find((b) =>
      /Mở cuộc trò chuyện|Open (chat|conversation)/i.test(b.textContent))?.click()`);
    if (!(await t.until(`!!document.querySelector('.workbar [data-wb="products"]')`, 30_000))) {
      return ok(false, `${mode}: đoạn chat của artifact có nút Sản phẩm`);
    }
    await t.ev(`document.querySelector('.workbar [data-wb="products"]').click()`);
    ok(await t.until(`!!document.querySelector(".main.has-art .art-panel .art-head")`, 20_000),
      `${mode}: khung artifact`);
    await setSide(true);
    await rest();
    await sleep(600);
    check(await t.ev(MEASURE), `${mode} artifact cạnh đoạn chat`, mode);
    await t.shot(`${mode}-art-panel`);
    // Phóng to (nút Toàn màn hình của khung) khi bảng đoạn chat thu gọn: khung bắt đầu ngay sau thanh điều hướng.
    const headBtn = (re) => t.ev(`[...document.querySelectorAll(".main .art-head button")]
      .find((b) => ${re}.test(b.getAttribute("aria-label") ?? ""))?.click()`);
    await headBtn("/Toàn màn hình|full ?screen|expand/i");
    ok(await t.until(`!!document.querySelector(".main.art-full")`, 5000), `${mode}: khung artifact phóng to`);
    for (const open of [false, true]) {
      await setSide(open);
      await rest();
      await sleep(600);
      const m = await t.ev(MEASURE);
      const tag = `${mode} artifact phóng to, bảng đoạn chat ${open ? "mở" : "thu gọn"}`;
      ok(m.head.length > 0, `${tag}: có đầu khung`);
      if (mode === "desk") {
        ok(m.head.every((b) => near(b.cy, ROW / 2)), `${tag}: nút đầu khung cùng tâm 26`, m.head);
        ok(!m.under.length && !m.overNav.length, `${tag}: không gì dưới đèn hay Lùi / Tới`, [m.under, m.overNav]);
      }
      await t.shot(`${mode}-art-full-${open ? "open" : "collapsed"}`);
    }
    await headBtn("/Thu nhỏ|exit|collapse|minimi/i");
    await t.size(760, 820);
    await sleep(700);
    await rest();
    const m = await t.ev(MEASURE);
    ok(m.head.length > 0, `${mode} artifact ở cửa sổ 760px: có đầu khung`);
    if (mode === "desk") {
      ok(m.head.every((b) => near(b.cy, ROW / 2)), `${mode} artifact 760px: nút đầu khung cùng tâm 26`, m.head);
      ok(!m.under.length && !m.overNav.length, `${mode} artifact 760px: không gì dưới đèn hay Lùi / Tới`,
        [m.under, m.overNav]);
    }
    await t.shot(`${mode}-art-760`);
    await t.size(1280, 820);
    await headBtn("/^(Đóng|Close)$/i");
    await sleep(400);
    await goNew();
  }

  // Tài khoản mới chưa xác minh email: dải nhắc nằm dưới thanh trên của màn, nội dung bị đẩy xuống chứ không bị che.
  async function noticeCases() {
    const tag = Date.now().toString(36);
    const email = `toprow-${tag}@synchro.test`;
    const H = { "content-type": "application/json", origin: B };
    const prof = { fullName: "Người Thử", birthDate: "2000-01-01" };
    await fetch(`${B}/api/auth/signup`, { method: "POST", headers: H,
      body: JSON.stringify({ email, password: "Member-pass-123", profile: prof }) });
    const r = await fetch(`${B}/api/auth/login`, { method: "POST", headers: H,
      body: JSON.stringify({ email, password: "Member-pass-123" }) });
    const c = (r.headers.getSetCookie?.() ?? []).find((x) => x.startsWith("synchro_session="));
    if (!c) return ok(false, "tài khoản mới đăng nhập được", r.status);
    await t.P("Network.setCookie", { name: "synchro_session", value: c.split(";")[0].split("=")[1], url: B });
    await t.P("Page.navigate", { url: `${B}/` });
    ok(await t.until(`!!document.querySelector(".verify-banner")`, 90_000), "tài khoản mới: có dải xác minh");
    // Nội dung ngay dưới dải của từng màn (dải công cụ của Speech ẩn khi danh sách công cụ nằm ở thanh bên).
    const cases = [["Speech", "speech", ".sp-bar", ".sp-body"], ["Bộ não", "brain", ".bw-top", ".bw-left"],
      ["Autopilot", "autopilot", ".au-top", ".au-panel"],
      ["Trang chủ", "new", ".main>.topbar", ".composer"]];
    for (const [name, nav, bar, target] of cases) {
      if (nav === "new") await goNew();
      else await t.ev(openView(nav));
      if (!(await t.until(`!!document.querySelector(${JSON.stringify(target)})`, 30_000))) {
        ok(false, `${name}: màn mở`);
        continue;
      }
      await sleep(500);
      const g = await t.ev(`(() => {
        const b = document.querySelector(".verify-banner")?.getBoundingClientRect();
        const bar = document.querySelector(${JSON.stringify(bar)})?.getBoundingClientRect();
        const el = document.querySelector(${JSON.stringify(target)});
        const r = el?.getBoundingClientRect();
        const hit = r && document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2);
        return { b: b && [b.top, b.bottom], bar: bar && [bar.top, bar.bottom], t: r && [r.top, r.bottom],
          free: !!hit && (el === hit || el.contains(hit)) };
      })()`);
      ok(g.b && g.bar && g.b[0] >= g.bar[1] - 1, `${name}: dải xác minh nằm dưới thanh trên`, g);
      ok(g.t && g.t[0] >= g.b[1] - 1 && g.free, `${name}: nội dung dưới dải, bấm được (không bị che)`, g);
      await t.shot(`desk-notice-${nav}`);
    }
  }

  for (const mode of ["web", "desk"]) {
    console.log(`━━ ${mode === "web" ? "Trình duyệt thường" : "Trong Synchro Desktop (preload giả)"}`);
    if (mode === "desk") {
      await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ pending: 2,
        shell: { panels: ["terminal", "files", "computer"], panel: null, fullscreen: false, testServer: false } }) });
    }
    for (const lang of ["vi", "en"]) {
      await t.P("Page.navigate", { url: "about:blank" });
      await t.P("Page.navigate", { url: `${B}/` });
      await t.until(`document.readyState !== "loading"`, 60_000);
      await t.ev(`localStorage.setItem("p:uilang", JSON.stringify(${JSON.stringify(lang)}))`);
      await t.P("Page.reload", {});
      ok(await ready(), `${mode} ${lang}: trang sẵn sàng`);
      if (mode === "desk") ok(await t.until(`!!document.querySelector(".deskrow .dr-btn")`, 30_000), "có Lùi / Tới");
      for (const theme of ["light", "dark"]) {
        await t.theme(theme);
        for (const open of [true, false]) {
          for (const view of ["new", "chat"]) {
            if (view === "chat") ok(await openChat(), `${mode} ${lang}: mở một đoạn chat`);
            else await goNew();
            await setSide(open);
            await rest();
            await sleep(350);
            const tag = `${mode}-${view}-${open ? "open" : "collapsed"}-${lang}-${theme}`;
            check(await t.ev(MEASURE), tag, mode);
            await t.shot(tag);
            if (open && theme === "light") {
              // Nút trình duyệt chờ trạng thái trình duyệt của tài khoản (tải sau trang): đợi nó trước khi so.
              if (view === "chat") await t.until(`!!document.querySelector('.main>.topbar [data-wb="browser"]')`, 8000);
              const ids = await t.ev(`[...document.querySelectorAll(".main>.topbar .workbar [data-wb]")]
                .map((b) => b.dataset.wb)`);
              const key = `${view}-${lang}`;
              pageItems[key] ??= {};
              pageItems[key][mode] = ids.filter((x) => PAGE_ITEMS.has(x));
            }
          }
        }
      }
    }
    await t.theme("light");
    await goNew();
    await setSide(true);
    for (const [w, label] of [[800, "hẹp 800"], [700, "điện thoại 700"]]) {
      await t.size(w, 820);
      await sleep(600);
      await rest();
      const tag = `${mode}-narrow-${w}`;
      check(await t.ev(MEASURE), `${mode} ${label}`, mode, { narrow: w <= 860 });
      await t.shot(tag);
    }
    // Nút sang Levitate: không gian này không có logo, nên ở mọi bề rộng (cả điện thoại) nút ghi đủ tên, chữ nằm trọn
    // trong nút và nút không đè lên nút khác của hàng trên.
    for (const w of [1280, 800, 600, 390]) {
      await t.size(w, 820);
      await sleep(500);
      const p = await t.ev(PILL);
      ok(p && p.text === "Levitate" && !p.svg && p.fits && !p.hits.length && p.inView,
        `${mode} ${w}px: nút Levitate chỉ ghi tên, không logo, không tràn, không đè`, p);
      if (w === 390) await t.shot(`${mode}-pill-390`);
    }
    await t.size(1280, 820);
    await sleep(500);
    noErrors(`${mode}: trang chủ, đoạn chat`);

    console.log(`━━ ${mode}: khung artifact cạnh đoạn chat, phóng to, cửa sổ 760px; hộp thoại artifact`);
    await artifactCases(mode);
    noErrors(`${mode}: artifact`);
    if (mode !== "desk") continue;

    console.log("━━ Thanh công cụ khung: mở / đóng khung, việc chờ duyệt");
    ok(await t.until(`!!document.querySelector('.workbar [data-wb="terminal"]')`, 15_000), "nút Terminal");
    const wb = await t.ev(`[...document.querySelectorAll(".main>.topbar .workbar [data-wb]")]
      .map((b) => b.dataset.wb)`);
    // Nút chuyển sang Levitate là nút cuối của nhóm trang.
    ok(JSON.stringify(wb) === JSON.stringify(["incognito", "code", "approvals", "terminal", "files", "computer"]),
      "nút của trang trước, rồi việc chờ duyệt và chỉ khung app đã có", wb);
    ok(await t.ev(`!!document.querySelector('.workbar [data-wb="code"] + .wb-sep + [data-wb="approvals"]')`),
      "vạch ngăn giữa nút của trang và khung của máy Mac");
    await t.ev(`document.querySelector('.workbar [data-wb="terminal"]').click()`);
    ok(await t.until(`document.querySelector('.workbar [data-wb="terminal"]').classList.contains("on")`, 5000),
      "khung đang mở: nút sáng");
    ok(await t.ev(`window.__deskCalls.some((c) => c[0] === "togglePanel" && c[1][0] === "terminal")`),
      "chỉ xin app bật / tắt khung theo id");
    await t.ev(`document.querySelector('.workbar [data-wb="approvals"]').click()`);
    ok(await t.ev(`window.__deskCalls.some((c) => c[0] === "showApprovals")`), "việc chờ duyệt mở tấm duyệt");
    await rest();
    check(await t.ev(MEASURE), "khung Terminal đang mở", "desk");
    await t.shot("desk-panel-open");
    await t.ev(`document.querySelector('.workbar [data-wb="terminal"]').click()`);

    // Code là trang riêng (/code, Levitate) với hàng trên của nó, không còn là một màn của trang chat.
    console.log("━━ Speech, Bộ não, Autopilot: thanh trên riêng của màn nằm đúng trên hàng, thanh công cụ ở cuối");
    // Tìm mục theo khóa màn (data-nav), không theo chữ: trang đang ở ngôn ngữ của vòng cuối.
    for (const [name, bar, nav] of [["Speech", ".sp-bar", "speech"], ["Bộ não", ".bw-top", "brain"],
      ["Autopilot", ".au-top", "autopilot"]]) {
      await t.ev(openView(nav));
      ok(await t.until(`!!document.querySelector(${JSON.stringify(`${bar} .wb-btn`)})`, 30_000),
        `${name}: thanh công cụ`);
      for (const open of [true, false]) {
        await setSide(open);
        await rest();
        await sleep(400);
        const m = await t.ev(MEASURE);
        const tag = `${name} ${open ? "mở" : "thu gọn"}`;
        ok(m.row.every((b) => near(b.cy, ROW / 2)), `${tag}: nút cùng tâm 26`,
          m.row.filter((b) => !near(b.cy, ROW / 2)));
        ok(!m.under.length, `${tag}: không gì nằm dưới đèn`, m.under);
        ok(!m.overNav.length, `${tag}: không gì nằm dưới Lùi / Tới`, m.overNav);
        iconCheck(m, tag, ok);
        ok(!m.issues, `${tag}: không có lỗi Next lúc chạy`, m.issues);
        const arrows = m.row.filter((b) => /Quay lại|Back|Lùi|Tiến|Forward/.test(b.name));
        ok(arrows.length === 2, `${tag}: đúng một cặp mũi tên trên hàng`, arrows.map((b) => b.name));
        const back = m.row.find((b) => /Quay lại|Back/.test(b.name));
        const page = m.row.filter((b) => b !== back && !/Tiến tới|Forward/.test(b.name));
        ok(page.every((b) => b.x >= back.x + 2 * back.w + 6 - 0.5 || b.x + b.w <= back.x),
          `${tag}: không chồng Lùi / Tới`,
          page.filter((b) => b.x < back.x + 2 * back.w + 6 - 0.5 && b.x + b.w > back.x));
        await t.shot(`desk-${name === "Bộ não" ? "brain" : name.toLowerCase()}-${open ? "open" : "collapsed"}`);
      }
    }
    await setSide(true);
    await goNew();

    noErrors("Code, Speech, Bộ não");

    console.log("━━ Cài đặt → Máy Mac này, cả cửa sổ nhỏ");
    for (const [w, h] of [[1280, 820], [1000, 600], [760, 520]]) {
      await t.size(w, h);
      await t.P("Page.navigate", { url: "about:blank" });
      await t.P("Page.navigate", { url: `${B}/#s=This%20Mac` });
      ok(await t.until(`!!document.querySelector(".s-body .dk-dev")`, 60_000), `Cài đặt mở ${w}×${h}`);
      await sleep(600);
      await rest();
      const st = await t.ev(MEASURE);
      ok(!st.under.length, `Cài đặt ${w}×${h}: không gì nằm dưới đèn`, st.under);
      const top = await t.ev(`document.querySelector(".modal.settings")?.getBoundingClientRect().top ?? -1`);
      ok(top >= ROW, `Cài đặt ${w}×${h}: hộp bắt đầu dưới hàng trên cùng (${top})`);
      await t.shot(`desk-settings-${w}x${h}`);
    }
    await t.size(1280, 820);
    await t.key("Escape", "Escape", 27);
    noErrors("Cài đặt");

    console.log("━━ Toàn màn hình: không đèn, bố cục trở lại như web");
    await t.P("Page.navigate", { url: `${B}/` });
    ok(await ready(), "trang sẵn sàng");
    await t.ev(`window.__deskSet({ shell: { fullscreen: true } })`);
    await sleep(500);
    await rest();
    check(await t.ev(MEASURE), "toàn màn hình", "full");
    // Không có hàng của app, nhưng Lùi / Tới vẫn ở đầu thanh trên của trang. Hai nút nằm trong phần tải sau của trang
    // (dev-mock biên dịch nó lần đầu khi trang vừa mở), nên chờ tới 5 giây thay vì đếm ngay.
    const INL = `[...document.querySelectorAll(".main>.topbar .dr-inline .dr-btn")]
      .filter((b) => b.getBoundingClientRect().width > 0).length`;
    await t.until(`(${INL}) === 2`, 5000);
    const inl = await t.ev(INL);
    ok(inl === 2, "toàn màn hình: Lùi / Tới ở đầu thanh trên", inl);
    await t.shot("desk-fullscreen");
    await t.ev(`window.__deskSet({ shell: { fullscreen: false } })`);
    noErrors("toàn màn hình");

    console.log("━━ Dải nhắc xác minh email (tài khoản mới) không che dải công cụ của Speech, Code, Bộ não");
    await noticeCases();
  }
  for (const [k, v] of Object.entries(pageItems)) {
    ok(JSON.stringify(v.web) === JSON.stringify(v.desk), `${k}: nút của trang như nhau trên web và trong app`, v);
  }
} finally {
  t?.close();
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
