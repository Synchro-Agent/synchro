// Các chi tiết giao diện chỉ thấy được trên trang thật (npm run dev:mock đang chạy, Chrome ẩn):
// - Trang đăng nhập: tiêu đề mảnh, icon cùng một bộ, khoảng cách đều, màn hẹp không có đường kẻ cắt ngang nút.
// - Cài đặt: thẻ chống bot cách hàng dưới như các nhóm khác, mô tả trong thẻ là chữ nhỏ, một kiểu công tắc, nhãn trung
// tính.
// - Gợi ý khi rê chuột không biến mất khi một vùng khác cuộn.
// - Autopilot trên điện thoại: nút cuối tờ việc một hàng, không tràn; ô giờ cao bằng ô ngày.
// - Levitate: tiêu đề lớn hơn chữ thường, danh sách có dấu, vòng quay cạnh việc đang làm, thẻ tệp có đủ lề, nút model
//   không trống, tên phiên trên điện thoại còn đọc được, trang chỉ tải trước phông nó dùng.
// Chạy tay: BASE=http://localhost:3200 node tests/ui/look-app.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { adminClient, tempUser } from "../lib/tempuser.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const J = JSON.stringify;
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9765), name: "lookapp",
  shots: process.env.SHOTS });
const { P, ev } = t;
const need = async (expr, what, ms = 60000) => { if (!(await t.until(expr, ms))) throw new Error("quá giờ: " + what); };
const click = async (expr, what) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "center" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("không thấy: " + what);
  await t.click(r[0], r[1]); await sleep(400);
};
const byText = (sel, text) => `[...document.querySelectorAll(${J(sel)})]
  .find((e) => e.textContent.trim().startsWith(${J(text)}))`;
const users = [];

async function signIn() {
  console.log("Trang đăng nhập");
  for (const [w, theme] of [[1024, "light"], [390, "dark"]]) {
    await t.size(w, 844, w < 700);
    await P("Page.navigate", { url: B + "/privacy" }); await need(`document.readyState === "complete"`, "trang mở");
    await t.theme(theme);
    await P("Page.navigate", { url: B + "/" });
    await need(`!!document.querySelector(".auth-passkey") && !!document.querySelector(".auth-or")
      || !!document.querySelector(".auth-title")`, "trang đăng nhập");
    await sleep(2500);
    await t.shot(`auth-${w}`);
    const a = await ev(`(() => {
      const box = (e) => { const b = e?.getBoundingClientRect(); 
        return b && [Math.round(b.top), Math.round(b.bottom)]; };
      const one = (s) => document.querySelector(s), or = [...document.querySelectorAll("span.text-xs")]
        .find((e) => /^(or|hoặc)$/i.test(e.textContent.trim()));
      return { weight: getComputedStyle(one(".auth-title")).fontWeight,
        line: getComputedStyle(one(".auth-bg"), "::before").display,
        other: document.querySelectorAll("svg.lucide").length,
        rows: [one(".auth-socials"), one(".auth-passkey"), or, one(".glass-input-wrap")].map(box) }; })()`);
    ok(a.weight === "300", `${w}px: tiêu đề nét mảnh`, a);
    ok(a.other === 0, `${w}px: mọi icon từ bộ icon chung`, a);
    if (w < 700) ok(a.line === "none", `${w}px: không có đường kẻ nền cắt ngang nút`, a);
    const [so, pk, or, field] = a.rows;
    const gaps = so && pk && or && field ? [pk[0] - so[1], or[0] - pk[1], field[0] - or[1]] : [];
    ok(gaps.length === 3 && Math.max(...gaps) - Math.min(...gaps) <= 4, `${w}px: khoảng cách giữa các hàng đều nhau`,
      [gaps, a]);
  }
}

async function settings() {
  console.log("Cài đặt");
  const admin = await adminClient(B);
  await P("Network.setCookie", { name: "synchro_session", value: admin.cookie().split("=")[1], url: B });
  await t.size(1280, 900); await t.theme("light");
  const open = async (names) => {
    await P("Page.navigate", { url: "about:blank" });
    await P("Page.navigate", { url: B + "/" });
    await need(`!!document.querySelector("textarea") && !!document.querySelector(".sidebar .user")`, "app");
      await sleep(1000);
    await click(`document.querySelector(".sidebar .user")`, "tên người dùng");
    await need(`!!${byText(".menu-item", "Cài đặt")}`, "menu người dùng");
    await click(byText(".menu-item", "Cài đặt"), "Cài đặt");
    await need(`document.querySelectorAll(".modal.settings .s-item").length > 0`, "Cài đặt");
    await click(`[...document.querySelectorAll(".modal.settings .s-item")]
      .find((e) => ${J(names)}.includes(e.textContent.trim()))`, names[0]);
    await sleep(1800);
  };
  await open(["Quản trị viên", "Admin"]);
  await need(`!!document.querySelector(".bot-card")`, "thẻ chống bot");
  // Danh sách chia trang 10 người: tìm đúng tài khoản đang dùng để thấy nhãn của nó, không trông vào trang đầu.
  await click(`document.querySelector(".adm-bar .s-search input")`, "ô tìm người dùng");
  await t.type("admin@synchro.test");
  await need(`!!document.querySelector(".new-tag")`, "nhãn tài khoản đang dùng", 10000);
  await ev(`document.querySelector(".bot-card").scrollIntoView({ block: "start" }); 1`); await sleep(400);
  await t.shot("bot-card");
  const bot = await ev(`(() => { const c = document.querySelector(".bot-card"), d = c.querySelector(":scope>p.d");
    return { gap: Math.round(c.nextElementSibling.getBoundingClientRect().top - c.getBoundingClientRect().bottom),
      size: getComputedStyle(d).fontSize, tag: [...document.querySelectorAll(".new-tag")].map((e) => {
        const m = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number).slice(0, 3);
        return Math.max(...m) - Math.min(...m); }) }; })()`);
  ok(bot.gap >= 12, "thẻ chống bot không dính hàng bên dưới", bot);
  ok(bot.size === "12px", "mô tả trong thẻ là chữ nhỏ", bot);
  ok(bot.tag.length > 0 && bot.tag.every((x) => x <= 12), "nhãn mục hiện tại màu trung tính", bot);
  await auditLog();
  for (const names of [["Tài khoản", "Account"], ["Bộ não", "Brain"]]) {
    await open(names);
    await t.shot("switch-" + names[1]);
    const sw = await ev(`[...document.querySelectorAll('.modal.settings [role="switch"]')]
      .map((e) => { const b = e.getBoundingClientRect(); return Math.round(b.width) + "x" + Math.round(b.height); })`);
    ok(sw.length > 0 && sw.every((x) => x === "38x22"), `${names[0]}: mọi công tắc cùng một cỡ`, sw);
  }
}

// Nhật ký hoạt động: địa chỉ IPv6 đủ 39 ký tự không được ép cột chữ còn một chữ mỗi dòng, IPv4 vẫn nằm cùng hàng. Bản
// giả lập chỉ có địa chỉ của chính máy này nên thay địa chỉ ngay trong hai hàng đầu đang hiện.
async function auditLog() {
  for (const w of [360, 390, 430, 540, 640, 700, 768, 1280]) {
    await t.size(w, 844, w < 700); await sleep(500);
    const r = await ev(`(async () => {
      const rows = [...document.querySelectorAll(".adm-log")].filter((e) => e.querySelector(".ip")).slice(0, 2);
      if (rows.length < 2) return null;
      ["2001:0db8:85a3:0000:0000:8a2e:0370:7334", "203.113.174.255"].forEach((ip, i) => {
        rows[i].querySelector(".ip").textContent = ip;
        rows[i].children[1].innerHTML = '<span class="bad">Đăng nhập thất bại</span> '
          + '<span class="adm-chip">google: access_denied</span><br><span class="muted">an.nguyen@synchro.test</span>';
      });
      rows[0].scrollIntoView({ block: "center" }); await new Promise((y) => setTimeout(y, 150));
      return rows.map((e) => { const b = e.getBoundingClientRect(), [, text, ip] = [...e.children];
        const t = text.getBoundingClientRect(), p = ip.getBoundingClientRect(), g = document.createRange();
        g.selectNodeContents(ip); const lines = new Set([...g.getClientRects()].map((x) => Math.round(x.top)));
        return { h: Math.round(b.height), row: Math.round(b.width), text: Math.round(t.width),
          out: Math.round(p.right - b.right), beside: p.top < t.bottom, lines: lines.size }; }); })()`);
    await t.shot("audit-log-" + w);
    ok(r && r[0].text >= 140 && r[0].h <= 130 && r[0].out <= 0, `${w}px: hàng nhật ký có địa chỉ IPv6 đọc được`, r);
    ok(r && r[1].beside && r[1].lines === 1 && r[1].out <= 0, `${w}px: địa chỉ IPv4 cùng hàng với chữ`, r);
  }
  await t.size(1280, 900);
}

async function tips() {
  console.log("Gợi ý khi rê chuột");
  await t.size(1280, 900); await P("Page.navigate", { url: B + "/" });
  const at = `document.querySelector(".head [data-tip], header [data-tip], .top [data-tip]")
    ?? [...document.querySelectorAll("[data-tip]")].find((e) => e.getBoundingClientRect().width > 0)`;
  await need(`!!document.querySelector("textarea") && !!(${at})`, "trang chủ"); await sleep(1500);
  const box = await ev(`(() => { const b = (${at}).getBoundingClientRect(); return [b.x + b.width / 2,
    b.y + b.height / 2]; })()`);
  await t.hover(box[0], box[1]);
  await need(`!!document.querySelector(".tip-float.on")`, "gợi ý hiện", 5000);
  const scroll = (into) => ev(`(async () => { const d = document.createElement("div");
    d.innerHTML = "<p style='height:900px'></p>";
    d.style.cssText = "position:fixed;left:0;bottom:0;width:20px;height:20px;overflow:auto;opacity:0";
      document.body.append(d);
    ${into ? `document.dispatchEvent(new Event("scroll"));` : "d.scrollTop = 50;"}
    await new Promise((y) => setTimeout(y, 300)); d.remove();
    return !!document.querySelector(".tip-float.on"); })()`);
  ok(await scroll(false), "vùng khác cuộn: gợi ý đứng yên");
  ok(!(await scroll(true)), "vùng chứa nút cuộn: gợi ý ẩn");
}

async function autopilot() {
  console.log("Autopilot trên điện thoại");
  const u = await tempUser(B, "lookapp", { verified: true, name: "Lan" });
  users.push(u);
  await P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(390, 844, true);
  await P("Page.navigate", { url: B + "/?look=1#v=autopilot" });
  // Tài khoản mới: ô giao việc ở giữa trang.
  await need(`!!document.querySelector(".auj-wr-b .btn.ghost")`, "Autopilot"); await sleep(800);
  await click(`document.querySelector(".auj-wr-b .btn.ghost")`, "Tự điền từng mục");
  await need(`!!document.querySelector(".auj-sheet")`, "tờ việc");
  const foot = await ev(`(() => { const f = document.querySelector(".au-df>.au-dc"), w = f.clientWidth;
    return [...f.querySelectorAll(".btn")].map((b) => { const r = b.getBoundingClientRect();
      return [Math.round(r.top), Math.round(r.height), r.left >= 0 && r.right <= innerWidth, w]; }); })()`);
  await sleep(300); await t.shot("autopilot-foot");
  ok(foot.length >= 2 && new Set(foot.map((x) => x[0])).size === 1 && foot.every((x) => x[1] === 44 && x[2]),
    "nút cuối tờ việc: một hàng, cao 44px, không tràn", foot);
  await click(`document.querySelectorAll(".auj-row>button")[1]`, "Khi nào");
  await click(`[...document.querySelectorAll(".auj-chs button")].find((b) => b.textContent.trim() === "Một lần")`, "Một lần");
  await need(`!!document.querySelector(".auj-flds .field.tpk")`, "ô chọn giờ"); await sleep(300);
  const h = await ev(`[...document.querySelectorAll(".auj-flds :is(.field,.dd)")]
    .map((e) => Math.round(e.getBoundingClientRect().height)).filter(Boolean)`);
  await t.shot("autopilot-gio");
  ok(h.length >= 2 && new Set(h).size === 1, "ô ngày, giờ và múi giờ cao bằng nhau", h);
}

const MD = "# Tiêu đề một\n\n## Tiêu đề hai\n\n### Tiêu đề ba\n\n"
  + "Đoạn văn thứ nhất.\n\nĐoạn văn thứ hai.\n\n- mục một\n- mục hai\n  - mục con"
  + "\n\n1. bước một\n2. bước hai\n\n- [x] việc đã xong\n- [ ] việc chưa xong\n\n> Câu trích dẫn.";
const SID = 1_700_000_002_000;
const node = (id, parent, more) => ({ id, parent, user: "Sửa hàm cộng", atts: [], ai: "", done: true, mode: "auto",
  time: SID, ...more });
const TALK = { ws: true, sel: {}, view: "verbose", ctx: [], nodes: [
  node(1, 0, { ai: MD, files: [{ name: "ghi-chu.txt" }, { name: "anh", folder: true, count: 3 }] }),
  node(2, 1, { ai: "Xong.", plan: [{ content: "Đọc mã", status: "completed" },
    { content: "Sửa mã", status: "in_progress" }] })] };

async function levitate() {
  console.log("Levitate");
  const u = users[0];
  const open = async (w) => {
    await t.size(w, 900, w < 700);
    await P("Page.navigate", { url: "about:blank" });
    await P("Page.navigate", { url: `${B}/code#s=${SID}` });
    await need(`!!document.querySelector('[data-testid="cs-editor"]')`, "trang /code", 90000);
    await need(PRISM_READY, "Prism gắn vào /code", 120000);
    await need(`document.querySelectorAll(".cs-turn").length === 2`, "phiên mẫu"); await sleep(2500);
  };
  await P("Page.navigate", { url: B + "/privacy" }); await need(`document.readyState === "complete"`, "trang mở");
  await ev(`(() => { const p = "u:${u.uid}:"; localStorage.setItem(p + "codeS:${SID}", ${J(J(TALK))});
    localStorage.setItem(p + "p:codeList", ${J(J([{ id: SID, title: "Sửa hàm cộng trong bảng tính", upd: SID }]))});
    return 1; })()`);
  for (const [w, theme] of [[1440, "light"], [390, "dark"]]) {
    await t.theme(theme);
    await open(w);
    await ev(`document.querySelector(".cs-scroll")?.scrollTo(0, 0)`); await sleep(400);
    await t.shot(`code-${w}`);
    const r = await ev(`(() => { const m = document.querySelector(".cs-md"), q = (s) => m.querySelector(s);
      const cs = (e) => getComputedStyle(e), px = (e) => parseFloat(cs(e).fontSize), p = m.querySelectorAll("p");
      const chip = document.querySelector('[data-testid="user-message-document-chip"]').getBoundingClientRect();
      const inner = [...document.querySelector('[data-testid="user-message-document-chip"]').children]
        .map((e) => e.getBoundingClientRect());
      const crumb = document.querySelector(".cs-crumb");
      return { sizes: [px(q("h1")), px(q("h2")), px(q("h3")), px(p[0])], weight: cs(q("h1")).fontWeight,
        para: Math.round(p[1].getBoundingClientRect().top - p[0].getBoundingClientRect().bottom),
        ul: cs(q("ul")).listStyleType, ol: cs(q("ol")).listStyleType, task: cs(q(".contains-task-list")).listStyleType,
        pad: [Math.round(Math.min(...inner.map((b) => b.left)) - chip.left),
          Math.round(chip.right - Math.max(...inner.map((b) => b.right)))],
        quote: (() => { const b = q("blockquote").getBoundingClientRect(), g = document.createRange();
          g.selectNodeContents(q("blockquote")); const x = g.getClientRects();
          const top = Math.min(...[...x].map((k) => k.top));
          return Math.round((b.bottom - Math.max(...[...x].map((k) => k.bottom))) - (top - b.top)); })(),
        crumb: Math.round(crumb.getBoundingClientRect().width),
        over: document.documentElement.scrollWidth - innerWidth }; })()`);
    ok(r.sizes[0] > r.sizes[1] && r.sizes[1] > r.sizes[2] && r.sizes[2] > r.sizes[3],
      `${w}px: tiêu đề lớn dần theo cấp`, r);
    ok(Number(r.weight) <= 500, `${w}px: tiêu đề không quá đậm`, r.weight);
    ok(r.para >= 8, `${w}px: hai đoạn văn cách nhau`, r.para);
    ok(r.ul === "disc" && r.ol === "decimal" && r.task === "none",
      `${w}px: danh sách có dấu và số, danh sách việc thì không`, r);
    ok(r.pad[0] >= 6 && r.pad[1] >= 6, `${w}px: thẻ tệp có lề hai bên`, r.pad);
    ok(Math.abs(r.quote) <= 3, `${w}px: trích dẫn có khoảng trên và dưới bằng nhau`, r.quote);
    ok(r.over <= 0, `${w}px: không cuộn ngang`, r.over);
    if (w < 700) ok(r.crumb >= 110, `${w}px: tên phiên còn đọc được`, r.crumb);
    // Lượt đã xong gói lại một dòng: mở ra mới thấy danh sách việc.
    await ev(`(document.querySelector('[data-testid="cs-fold-line"][aria-expanded="false"]')?.click(), 1)`); await sleep(200);
    const plan = await ev(`(() => { const row = [...document.querySelectorAll('[data-testid="step-plan-item"]')][1];
      row.insertAdjacentHTML("afterbegin", '<span class="cs-spin"></span>');
      const s = row.firstElementChild.getBoundingClientRect(), g = document.createRange();
      g.selectNodeContents(row.lastChild);
      const x = g.getBoundingClientRect();
      return [Math.round(x.left - s.right),
        Math.round(Math.abs((x.top + x.bottom - s.top - s.bottom) / 2))]; })()`);
    ok(plan[0] >= 6 && plan[1] <= 3, `${w}px: vòng quay cách chữ của việc đang làm và ngang hàng`, plan);
  }
  const fonts = await ev(`[...document.querySelectorAll('link[rel="preload"][as="font"]')]
    .map((l) => l.getAttribute("href"))
    .filter((h) => h.startsWith("/code-space/"))`);
  const used = await ev(`[...document.fonts].filter((f) => f.status === "loaded")
    .map((f) => f.family.replace(/["']/g, ""))`);
  ok(fonts.length > 0 && fonts.every((h) => used.some((f) => h.includes(f.replace(/ /g, "")))),
    "chỉ tải trước phông trang này dùng",
    [fonts, [...new Set(used)]]);
  // Linh vật đứng trên mép ô soạn: cuộn tới cuối thì hàng nút của câu trả lời cuối vẫn bấm được.
  for (const w of [1440, 390]) {
    await open(w);
    await need(`!!document.querySelector(".ag-cs-dual-stage .ag-v2-mascot-actor")`, "linh vật", 30000);
    await ev(`(() => { const s = document.querySelector(".cs-scroll"); s.scrollTo(0, s.scrollHeight); })()`);
      await sleep(1500);
    await t.shot(`code-${w}-cuoi`);
    const hid = await ev(`(() => { const last = [...document.querySelectorAll(".cs-turn")].at(-1), out = [];
      const top = Math.min(...[...document.querySelectorAll(".ag-v2-mascot-actor")].map((e) => e.getBoundingClientRect().top));
      for (const b of last.querySelectorAll("button")) { const r = b.getBoundingClientRect();
        if (r.width && r.bottom > top) out.push([b.title || b.textContent, Math.round(r.bottom - top)]); }
      return out; })()`);
    ok(!hid.length, `${w}px: linh vật không che nút của câu trả lời cuối`, hid);
  }
  // Khung bên mở ở màn 1024: ô soạn hẹp, Prism thu nút model còn biểu tượng.
  await t.theme("light"); await open(1024);
  await click(`document.querySelector('[data-testid="cs-pane-files"]')`, "khung Tệp"); await sleep(2500);
  await t.shot("code-1024-khung");
  const pill = await ev(`(() => { const b = document.querySelector('[data-testid="model-selector-trigger"]');
    const seen = [...b.children].filter((e) => e.getBoundingClientRect().width > 4 && e.checkVisibility()
      && getComputedStyle(e).opacity !== "0");
      return seen.map((e) => e.tagName + "." + (e.getAttribute("class") ?? "")); })()`);
  // Mũi tên là svg nằm trực tiếp trong nút; tên và biểu tượng thì không.
  ok(pill.some((x) => !x.startsWith("svg.")),
    "1024px mở khung bên: nút model có tên hoặc biểu tượng, không chỉ mũi tên", pill);
  await t.key("P", "KeyP", 80, 1 | 8);
  await need("!!window.__agPrismDock?.getState().open", "Prism Dock mở"); await sleep(1200);
  await t.shot("code-1024-dock");
  const dock = await ev(`getComputedStyle(document.querySelector('[data-testid="ag-prism-dock-host"]')).fontFamily`);
  ok(/^"?Google Sans Flex/.test(dock), "Dock của Prism dùng phông của trang", dock);
  await t.key("P", "KeyP", 80, 1 | 8);

  // App máy tính (cầu nối giả): thông báo sau khi chọn thư mục đứng dưới đầu khung, không đè thanh ngữ cảnh.
  await P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true, approvals: true }) });
  for (const w of [1024, 390]) {
    await t.size(w, 844, w < 700);
    await P("Page.navigate", { url: "about:blank" });
    await P("Page.navigate", { url: B + "/code" });
    await need(`!!document.querySelector(".cs-cxbar .cs-cx")`, "thanh ngữ cảnh", 90000);
    await need(PRISM_READY, "Prism gắn vào /code", 120000); await sleep(2000);
    const cut = await ev(`(() => {
      const e = document.querySelector(".cs-cxbar .cs-cx-t");
      return e.scrollWidth - e.clientWidth; })()`);
    ok(cut <= 1, `${w}px: nút Mở thư mục không bị cắt chữ`, cut);
    await ev(`window.__deskPick = { id: "f1", name: "ung-dung", path: "/Users/demo/ung-dung", mode: "rw" }; 1`);
    // Màn điện thoại: các chip gộp thành một, mục Mở thư mục nằm trong bảng của nó.
    if (!(await ev(`!!document.querySelector(".cdk-pick")`))) {
      await click(`document.querySelector('[data-testid="cs-context-one"]')`, "chip gộp"); await sleep(300);
      await click(`document.querySelector('[data-testid="cs-context-sheet"] .cs-mi')`, "Mở thư mục");
    } else await click(`document.querySelector(".cdk-pick")`, "Mở thư mục");
    await need(`!!document.querySelector(".cs-toast")`, "thông báo đã mở thư mục", 20000); await sleep(400);
    const over = await ev(`(() => { const a = document.querySelector(".cs-toast").getBoundingClientRect();
      return [".cs-cxbar", ".cs-head"].filter((x) => { const b = document.querySelector(x).getBoundingClientRect();
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }); })()`);
    // Đo xong mới chụp: máy bận thì chụp lâu, thông báo tự ẩn trước khi kịp đo.
    await t.shot(`desk-toast-${w}`);
    ok(!over.length, `${w}px: thông báo không đè đầu khung và thanh ngữ cảnh`, over);
  }
}

try {
  for (const f of [signIn, settings, tips, autopilot, levitate]) {
    try { await f(); } catch (e) {
      ok(false, f.name + ": chạy hết", e.stack ?? String(e));
      await t.shot("dừng-" + f.name);
    }
  }
} finally {
  await t.close();
  for (const u of users) await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
