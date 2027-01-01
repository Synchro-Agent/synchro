// Tấm kính của thanh bên, menu +, cách rê chuột: đo trên trang thật (npm run dev:mock).
// 1. Web và Synchro Desktop (preload giả) dùng đúng một khung: một tấm thanh bên rộng 290px cách mép trái 10px, bo
//    26px, kính làm mờ 18px; logo ở đầu tấm cùng đường tâm với thanh trên của trang (web); mọi chữ, icon, số chưa đọc
//    của mục điều hướng và hàng tài khoản cách mép tấm ≥ 8px, không bị cắt. Ở trang chủ, Speech, Code; sáng / tối;
//    tiếng Việt / tiếng Anh. Desktop: tấm bắt đầu dưới hàng trên cùng. Thu gọn: tấm ẩn hẳn, logo mở lại ở thanh trên.
// 2. Menu +: không còn Tìm kiếm trên web / Bộ nhớ; Kho kỹ năng và Connectors là một mục có hai tab, tab gần nhất
//    được nhớ; giá trị "tắt" cũ trong trình duyệt bị xóa.
// 3. Rê chuột / bấm không phóng to, không dịch: nút, chip, nút chọn đoạn, nút thanh trên, nút gửi, thẻ Code, ô
//    artifact, nút của thư mục kính (dự án); và không luật :hover / :active nào trong CSS đã nạp làm chính phần tử
//    được rê chuột đổi cỡ hay dịch đi. OLD=1 dựng lại luật phóng to cũ để thấy bài thử bắt được lỗi.
// 4. Bàn phím: nút, chip, nút chọn đoạn, nút gửi, mục menu có vòng tiêu điểm thấy được (vòng của mục menu nằm bên
//    trong mục, không chạm viền menu).
// 5. Tên đoạn chat dài cắt bằng "…"; mục Mới một hình ở mọi trang; hàng đang chọn không viền (sáng / tối); menu tài
//    khoản trong tấm; điện thoại: lớp phủ tối + làm mờ, bấm ra ngoài đóng (lớp phủ mờ dần), mở tìm kiếm thì đóng.
// Ảnh: SHOTS (mặc định <tmp>/synchro-ui/sideglass). Chạy: node tests/ui/sideglass.mjs
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "sideglass");
mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  const why = c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700);
  console.log(c ? "  ✓" : "  ✗", n, why);
  return c;
};
const near = (a, b, d = 1) => Math.abs(a - b) <= d;
// Hàng trên cùng của Synchro Desktop (shared/desktop/toprow.ts): tấm thanh bên bắt đầu ngay dưới hàng.
const ROW = 52;

// Tấm thanh bên (aside.sidebar và lớp kính ::before) và khoảng trống từ chữ / icon / số chưa đọc tới mép tấm.
const MEASURE = `(() => {
  const side = document.querySelector(".app>aside.sidebar:not(.closed)");
  if (!side) {
    const b = document.querySelector(".side-toggle")?.getBoundingClientRect();
    return { closed: true, toggle: b && { x: b.left, cy: b.top + b.height / 2 } };
  }
  const rr = side.getBoundingClientRect(), cs = getComputedStyle(side, "::before");
  const f = { l: rr.left, t: rr.top, w: rr.width, r: rr.right, b: rr.bottom,
    radius: parseFloat(getComputedStyle(side).borderTopLeftRadius), bf: cs.backdropFilter };
  const gaps = (n, parts) => {
    const boxes = parts.filter(Boolean).map((p) => p.getBoundingClientRect()).filter((b) => b.width);
    return { gapL: Math.min(...boxes.map((b) => b.left)) - f.l, gapR: f.r - Math.max(...boxes.map((b) => b.right)) };
  };
  const items = [...side.querySelectorAll(".nav > .nav-item, .nav > .nav-row > .nav-item, .side-bottom .user")]
    .filter((n) => n.offsetWidth).map((n) => {
      const l = n.querySelector(".nav-l, .user-n");
      return { label: l?.textContent, clipped: !!l && l.scrollWidth > l.clientWidth,
        ...gaps(n, [n.querySelector("svg"), l, n.querySelector(".nav-badge")]) };
    });
  const mark = side.querySelector(".side-mark").getBoundingClientRect();
  const tb = document.querySelector(".main>.topbar .left > *, .main>.topbar .right > *")?.getBoundingClientRect();
  return { f, items, mark: { cx: mark.left + mark.width / 2, cy: mark.top + mark.height / 2 },
    bar: tb && tb.top + tb.height / 2, vh: innerHeight };
})()`;

function frameCheck(m, tag, desk) {
  if (!ok(!!m && !m.closed, `${tag}: thanh bên đang mở`, m)) return;
  const { f } = m;
  ok(near(f.w, 290, 0.5) && near(f.radius, 26, 0.5), `${tag}: tấm 290px, bo 26px`, f);
  ok(/blur\(18px\)/.test(f.bf), `${tag}: tấm là kính (làm mờ 18px)`, f.bf);
  const top = desk ? ROW : 10;
  ok(near(f.l, 10) && near(f.t, top) && near(m.vh - f.b, 10), `${tag}: tấm cách mép trái 10, trên ${top}, dưới 10`,
    [f.l, f.t, m.vh - f.b]);
  ok(near(m.mark.cx, f.l + 28) && near(m.mark.cy, f.t + 24), `${tag}: logo ở đầu tấm`, [m.mark, f]);
  if (!desk && m.bar) ok(near(m.bar, m.mark.cy), `${tag}: thanh trên của trang cùng tâm với logo`, [m.bar, m.mark.cy]);
  const tight = m.items.filter((i) => i.gapL < 8 || i.gapR < 8 || i.clipped);
  ok(m.items.length >= 5 && !tight.length, `${tag}: chữ, icon, số chưa đọc cách mép tấm ≥ 8px, không bị cắt`, tight);
}
function closedCheck(m, tag, desk) {
  ok(!!m?.closed && !!m.toggle, `${tag}: thu gọn thì tấm ẩn hẳn, logo mở lại ở thanh trên`, m);
  if (m?.toggle) ok(near(m.toggle.cy, desk ? ROW / 2 : 34), `${tag}: logo mở lại cùng tâm thanh trên`, m.toggle);
}

const { cookie, uid } = await login(B);
// Mục 5 đo một tên dài: bài thử tự có đoạn chat của mình, không trông vào dữ liệu bài khác để lại.
const NOW = Date.now(), LONG_ID = String(NOW);
const LONG = { id: NOW, title: "Kế hoạch ra mắt chuỗi cà phê mang đi ở ba thành phố lớn trong quý tới", msgs: [
  { role: "user", text: "Lập kế hoạch", time: NOW, done: true }, { role: "ai", text: "Xong.", time: NOW + 1, done: true }] };
const putChat = (item) => fetch(`${B}/api/chats`, { method: "PUT",
  headers: { "content-type": "application/json", origin: B, cookie },
  body: JSON.stringify({ items: [{ kind: "chat", id: LONG_ID, upd: Date.now(), ...item }] }) });
await putChat({ data: JSON.stringify(LONG) });
let t = null;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9391), name: "sideglass", shots: SHOTS });
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.size(1280, 820);
  const READY = `!!document.querySelector(".composer textarea") && !!document.querySelector(".app>aside.sidebar")`;
  const ready = () => t.until(READY, 180_000);
  const setSide = async (open) => {
    const closed = await t.ev(`!!document.querySelector(".app>aside.sidebar.closed")`);
    const btn = JSON.stringify(open ? ".side-toggle" : ".side-mark");
    if (closed === open) await t.ev(`document.querySelector(${btn}).click()`);
    await sleep(700);
  };
  const go = async (v) => {
    await t.ev(`document.querySelector('.sidebar .nav [data-nav="${v}"]')?.click()`);
    await sleep(1400);
  };
  const rest = () => t.hover(900, 760);
  // Mục dự án đổi chữ theo dữ liệu ("Thêm vào dự án" khi đã có dự án): đọc như một mục.
  const ITEMS = `[...document.querySelectorAll(".plus-menu > .menu-item, .plus-menu > hr")]
    .map((e) => e.tagName === "HR" ? "—" : e.textContent.trim())
    .map((x) => x === "Thêm vào dự án" ? "Tạo dự án để thêm vào" : x)`;
  const REST = ["Làm theo kiểu này…", "Tạo dự án để thêm vào", "—", "Skill & Connectors"];
  const openPlus = async () => {
    await t.ev(`document.querySelector(".nav-new").click()`); await sleep(500);
    await t.ev(`document.querySelector('.composer button[aria-label="Thêm"]').click()`); await sleep(600);
  };
  const closeMenus = async () => {
    await t.key("Escape", "Escape", 27); await t.ev(`document.body.click()`); await sleep(400);
  };
  const vi = async () => {
    await t.ev(`localStorage.setItem("p:uilang", '"vi"')`);
    await t.P("Page.reload", {});
    await ready();
    await t.theme("light"); await sleep(700);
  };
  let desk = null;

  console.log("━━ 1. Khung kính: web và Synchro Desktop");
  for (const mode of process.env.ONLY === "hover" ? ["desk"] : ["web", "desk"]) {
    if (mode === "desk") {
      const source = deskFake({ pending: 2,
        shell: { panels: ["terminal", "files", "computer"], panel: null, fullscreen: false, testServer: false } });
      desk = (await t.P("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
    }
    for (const lang of ["vi", "en"]) {
      await t.P("Page.navigate", { url: `${B}/` });
      await t.until(`document.readyState !== "loading"`, 60_000);
      await t.ev(`localStorage.setItem("p:uilang", JSON.stringify(${JSON.stringify(lang)}))`);
      await t.P("Page.reload", {});
      if (!ok(await ready(), `${mode} ${lang}: trang sẵn sàng`)) continue;
      for (const theme of lang === "vi" ? ["light", "dark"] : ["light"]) {
        await t.theme(theme); await sleep(600);
        const tag = `${mode} ${lang} ${theme}`, isDesk = mode === "desk";
        await t.ev(`document.querySelector(".nav-new").click()`); await sleep(700);
        await setSide(true); await rest();
        frameCheck(await t.ev(MEASURE), `${tag} trang chủ`, isDesk);
        await t.shot(`${mode}-${lang}-${theme}-home`);
        await go("speech"); await setSide(true); await rest();
        frameCheck(await t.ev(MEASURE), `${tag} Speech`, isDesk);
        await go("speech"); await setSide(false); await rest(); await sleep(500);
        closedCheck(await t.ev(MEASURE), `${tag} Speech (thu gọn)`, isDesk); await setSide(true);
        // Autopilot đang chọn: nhãn dài nhất, chữ đậm hơn nên rộng hơn lúc thường.
        await go("autopilot"); await rest();
        ok(await t.ev(`!!document.querySelector('.sidebar .nav-item.active[data-nav="autopilot"]')`),
          `${tag}: Autopilot đang chọn`);
        frameCheck(await t.ev(MEASURE), `${tag} Autopilot (đang chọn)`, isDesk);
        await t.shot(`${mode}-${lang}-${theme}-autopilot`);
      }
    }
  }

  console.log("━━ 2. Menu +");
  // Synchro Desktop: năm mục của máy thay hai mục đầu của web, phần còn lại như web.
  await vi();
  await openPlus();
  await t.until(`/Thêm thư mục/.test(document.querySelector(".plus-menu")?.textContent ?? "")`, 30_000);
  const dItems = (await t.ev(ITEMS)).filter((x) => x !== "Plugin trên máy");
  const dWant = ["Thêm tệp hoặc ảnh⌘U", "Thêm thư mục", "Chụp ảnh màn hình", "Lệnh gạch chéo/", ...REST];
  ok(JSON.stringify(dItems) === JSON.stringify(dWant), "Synchro Desktop: mục của máy rồi đúng các mục như web", dItems);
  await t.shot("desk-plus-menu");
  await closeMenus();
  if (desk) { await t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier: desk }); desk = null; }
  await t.P("Page.navigate", { url: `${B}/` });
  await t.until(`document.readyState !== "loading"`, 60_000);
  // Trình duyệt cũ còn lưu "tắt" cho hai nút đã bỏ: trang phải xóa đi.
  await t.ev(`localStorage.setItem("u:${uid}:p:webSearch", "false");
    localStorage.setItem("u:${uid}:p:chatMemory", "false"); localStorage.removeItem("u:${uid}:p:plusTab")`);
  await vi();
  const gone = `["webSearch", "chatMemory"].every((k) => localStorage.getItem("u:${uid}:p:" + k) === null)`;
  ok(await t.ev(gone), "giá trị \"tắt\" cũ của Tìm kiếm trên web / Bộ nhớ đã bị xóa");
  ok(await t.ev(`!document.documentElement.hasAttribute("data-desktop")`), "web: không còn preload giả của app");
  await openPlus();
  const items = await t.ev(ITEMS);
  ok(JSON.stringify(items) === JSON.stringify(["Tải lên hoặc thêm tệp⌘U", "Chụp ảnh màn hình", ...REST]),
    "đúng thứ tự mục, không còn Tìm kiếm trên web / Bộ nhớ", items);
  const hub = `[...document.querySelectorAll(".plus-menu > .menu-item")].pop().click()`;
  await t.ev(hub); await sleep(900);
  const tabs = () => t.ev(`[...document.querySelectorAll(".cm-tabs [role=menuitemradio]")]
    .map((b) => b.textContent + (b.getAttribute("aria-checked") === "true" ? "*" : ""))`);
  ok(JSON.stringify(await tabs()) === JSON.stringify(["Skill*", "Connectors"]), "menu con có hai tab, mặc định Skill",
    await tabs());
  const fly = (re) => t.ev(`${re}.test(document.querySelector(".cm-fly")?.textContent ?? "")`);
  ok(await t.ev(`!!document.querySelector(".cm-fly .cm-list")`) && await fly("/Quản lý skill/"),
    "tab Skill: danh sách skill và Quản lý skill");
  await t.ev(`document.querySelectorAll(".cm-tabs [role=menuitemradio]")[1].click()`); await sleep(900);
  ok(await fly("/Quản lý connectors/"), "tab Connectors: connector và Quản lý connectors");
  await t.shot("plus-menu-conn");
  await closeMenus();
  await openPlus();
  await t.ev(hub); await sleep(900);
  ok(JSON.stringify(await tabs()) === JSON.stringify(["Skill", "Connectors*"]), "mở lại: nhớ tab Connectors",
    await tabs());
  await closeMenus();

  console.log("━━ 3. Rê chuột không phóng to, không dịch");
  // Một mẫu của mỗi loại điều khiển có thật trên trang (và một nút / chip / nút chọn đoạn mẫu trong vùng chính khi
  // trang đang mở không có): rê chuột rồi bấm giữ, đọc scale và transform đã tính.
  const mouse = (type, x, y) => t.P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  const flat = (s) => s && (s.scale === "none" || s.scale === "1")
    && (s.transform === "none" || s.transform === "matrix(1, 0, 0, 1, 0, 0)");
  const probe = async (sel, where) => {
    const box = await t.ev(`(() => {
      const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetWidth);
      if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!box) return ok(false, `${where}: có ${sel} để rê chuột`);
    const read = `(() => { const e = document.elementFromPoint(${box.x}, ${box.y})?.closest(${JSON.stringify(sel)});
      if (!e) return null; const c = getComputedStyle(e); return { scale: c.scale, transform: c.transform }; })()`;
    await t.hover(box.x, box.y); await sleep(450);
    const hov = await t.ev(read);
    await mouse("mousePressed", box.x, box.y); await sleep(250);
    const prs = await t.ev(read);
    await mouse("mouseReleased", box.x + 400, box.y);
    await t.key("Escape", "Escape", 27); await sleep(250);
    ok(flat(hov) && flat(prs), `${where}: ${sel} giữ nguyên cỡ khi rê chuột và khi bấm`, { hov, prs });
  };
  await t.ev(`document.querySelector(".nav-new").click()`); await sleep(600);
  if (process.env.OLD === "1") {
    await t.ev(`document.head.insertAdjacentHTML("beforeend",
      "<style>:is(.chip,.btn,.seg,.topbar .icon-btn,.send,.hero-chip,.cv-card):hover{scale:1.05}</style>")`);
  }
  await t.ev(`(() => { const d = document.createElement("div");
    d.id = "hover-kit"; d.style.cssText = "position:fixed;left:420px;top:620px;display:flex;gap:12px;z-index:3";
    d.innerHTML = '<button class="btn">Nút phụ</button><button class="btn dark">Nút chính</button>'
      + '<button class="chip">Chip</button><div class="seg"><button class="on">Trình duyệt của Synchro</button>'
      + '<button>Chrome của bạn</button></div>';
    document.querySelector(".main").appendChild(d); })()`);
  const kit = ["#hover-kit .btn:not(.dark)", "#hover-kit .btn.dark", "#hover-kit .chip",
    "#hover-kit .seg button:not(.on)"];
  const homeSels = [...kit, ".hero-chip", ".topbar .icon-btn", ".sidebar .nav .nav-item"];
  for (const sel of homeSels) await probe(sel, "trang chủ");
  await t.ev(`document.getElementById("hover-kit")?.remove()`);
  await t.ev(`document.querySelector(".hero .composer textarea").focus()`);
  await t.type("Xin chào"); await sleep(400);
  await probe(".composer .send", "ô soạn tin");
  await go("artifacts"); await sleep(1200);
  if (await t.ev(`!!document.querySelector(".art-tile")`)) await probe(".art-tile", "Artifacts");
  else console.log("  · Artifacts chưa có ô nào trong dữ liệu mock: bỏ qua .art-tile");
  await go("speech"); await sleep(800);
  await go("projects"); await sleep(1200);
  if (await t.ev(`!!document.querySelector(".pj-gcard")`)) {
    await t.ev(`document.querySelector(".pj-gcard .gf-hit, .pj-gcard button, .pj-gcard")?.click()`); await sleep(1500);
  }
  if (await t.ev(`!!document.querySelector(".gf-key")`)) await probe(".gf-key", "Dự án (thư mục kính)");
  // Thư mục kính trong app (danh sách dự án, đầu trang dự án) đang dùng action="none": không có nút + / ···.
  else console.log("  · Thư mục kính đang hiện không có nút + / ···: bỏ qua .gf-key (luật :hover vẫn quét ở dưới)");
  // Mọi luật :hover / :active đã nạp (CSS của app, tấm CSS tải chậm của các mục vừa mở, <style> của thành phần đang
  // hiện): phần tử bị đổi cỡ / dịch phải là chính phần tử được rê chuột (phần cuối của bộ chọn) mới tính; icon biến
  // hình bên trong nút (.sm-logo…) và phần tử giả (::after của chú thích, chỉ canh giữa) không tính. Ngoại lệ có
  // chủ đích: tờ giấy trong thư mục kính đang mở nhô lên khi rê chuột (rút một tệp ra khỏi thư mục), không phải nút.
  const MOTION_OK = [".gf-sheet"];
  const moved = await t.ev(`(() => {
    const split = (s, seps) => { const out = []; let d = 0, cur = "";
      for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--;
        if (!d && seps.includes(ch)) { out.push(cur); cur = ""; } else cur += ch; }
      out.push(cur); return out; };
    const subject = (sel) => split(sel.replace(/\s*([>+~])\s*/g, " "), [" "]).filter(Boolean).pop() ?? "";
    const still = (p, v) => !v || ["none", "1", "0", "0px", "0px 0px", "0 0"].includes(v.trim())
      || /^(translate[XY]?\(0(px)?\)|scale\(1\)|translateY\(0(px)?\) scale\(1\))$/.test(v.trim());
    const bad = [], skipped = [];
    const walk = (rules) => { for (const r of rules) {
      if (r.selectorText && r.style) for (const sel of split(r.selectorText, [","])) {
        const sub = subject(sel);
        if (sub.includes("::") || ${JSON.stringify(MOTION_OK)}.some((k) => sub.includes(k))) continue;
        if (!/:(hover|active)/.test(sub.replace(/:not\([^)]*\)/g, ""))) continue;
        for (const p of ["transform", "scale", "translate"]) {
          const v = r.style.getPropertyValue(p);
          if (!still(p, v)) bad.push(sel.trim().slice(0, 140) + " { " + p + ": " + v + " }");
        }
      }
      if (r.cssRules) walk(r.cssRules);
    } };
    // Tấm CSS của nguồn khác (phông chữ) không đọc được quy tắc: ghi lại tên, không bỏ qua im lặng.
    for (const s of document.styleSheets) {
      try { walk(s.cssRules); } catch (e) { skipped.push(s.href + ": " + e.name); }
    }
    return { bad, skipped };
  })()`);
  if (moved.skipped.length) console.log("  · Không đọc được:", moved.skipped.join(", "));
  ok(!moved.bad.length, "không luật :hover / :active nào làm chính phần tử đổi cỡ hay dịch đi", moved.bad);

  console.log("━━ 4. Bàn phím: vòng tiêu điểm thấy được");
  await t.ev(`document.querySelector(".nav-new").click()`); await sleep(800);
  await t.ev(`(() => { const d = document.createElement("div");
    d.id = "focus-kit"; d.style.cssText = "position:fixed;left:420px;top:620px;display:flex;gap:12px;z-index:3";
    d.innerHTML = '<button class="btn">Nút phụ</button><button class="btn dark">Nút chính</button>'
      + '<button class="chip">Chip</button><div class="seg"><button class="on">Trình duyệt của Synchro</button>'
      + '<button>Chrome của bạn</button></div>';
    document.querySelector(".main").appendChild(d); })()`);
  await t.ev(`document.querySelector(".hero .composer textarea").focus()`);
  await t.type("Xin chào"); await sleep(400);
  // Đọc kiểu đã tính lúc chưa có tiêu điểm và lúc có tiêu điểm từ bàn phím (phím Tab rồi focus()): phải có outline
  // hoặc box-shadow khác đi.
  const look = (sel) => `(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})]
    .find((x) => x.offsetWidth); if (!e) return null; const c = getComputedStyle(e);
    return { fv: e.matches(":focus-visible"), o: c.outlineStyle === "none" ? "" : c.outlineStyle + " " + c.outlineWidth,
      off: parseFloat(c.outlineOffset), s: c.boxShadow }; })()`;
  const ring = async (sel, where, inside = false) => {
    await t.ev(`document.activeElement?.blur()`); await sleep(250);
    const a = await t.ev(look(sel));
    if (!a) return ok(false, `${where}: có ${sel}`);
    await t.key("Tab", "Tab", 9);
    await t.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetWidth).focus()`);
    await sleep(300);
    const b = await t.ev(look(sel));
    const shown = !!b && b.fv && (!!b.o && parseFloat(b.o.split(" ")[1]) > 0 || b.s !== a.s);
    ok(shown && (!inside || (!!b.o && b.off < 0)),
      `${where}: ${sel} có vòng tiêu điểm${inside ? " nằm bên trong mục" : ""}`, { a, b });
  };
  for (const sel of ["#focus-kit .btn:not(.dark)", "#focus-kit .btn.dark", "#focus-kit .chip",
    "#focus-kit .seg button:not(.on)", ".hero-chip", ".topbar .icon-btn", ".composer .send"]) {
    await ring(sel, "trang chủ");
  }
  await t.ev(`document.getElementById("focus-kit")?.remove()`);
  await t.ev(`document.querySelector('.composer button[aria-label="Thêm"]').click()`); await sleep(600);
  await ring(".plus-menu > .menu-item", "menu +", true);
  await t.shot("focus-plus-menu");
  await closeMenus();

  console.log("━━ 5. Thanh bên: tên dài, mục Mới, menu tài khoản, ngăn kéo điện thoại");
  // Preload giả của app thường đã gỡ ở mục 4 (desk = null); chỉ gỡ khi mục đó không chạy tới.
  if (desk) { await t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier: desk }); desk = null; }
  await t.size(1440, 900); await t.P("Page.navigate", { url: `${B}/` }); await ready(); await vi();
  await setSide(true); await rest();
  // Tên dài: dấu "…" nằm trên chính span tên (span có hoạt ảnh riêng; "…" của nút hàng không vẽ lên span đó).
  const long = await t.ev(`(() => {
    const s = [...document.querySelectorAll(".sidebar .chat-list .chat-item .ct-t")]
      .find((x) => x.scrollWidth > x.clientWidth + 1);
    if (!s) return null;
    const c = getComputedStyle(s), row = s.closest(".chat-item").getBoundingClientRect(), b = s.getBoundingClientRect();
    return { to: c.textOverflow, ov: c.overflowX, ws: c.whiteSpace, inRow: b.right <= row.right - 8 + 0.5 };
  })()`);
  ok(!!long && long.to === "ellipsis" && long.ov === "hidden" && long.ws === "nowrap" && long.inRow,
    "tên đoạn chat dài cắt bằng … trên span tên, trong lề phải của hàng", long);
  // Mục Mới: cùng một vòng tròn mực ở trang chủ (hàng đang chọn) và ở trang khác.
  const PLUS = `(() => { const p = document.querySelector(".sidebar .nav-new .plus"); if (!p) return null;
    const b = p.getBoundingClientRect(), c = getComputedStyle(p);
    return { w: b.width, h: b.height, x: b.left, bg: c.backgroundColor, r: c.borderRadius }; })()`;
  const plusHome = await t.ev(PLUS);
  await go("autopilot");
  const plusOther = await t.ev(PLUS);
  ok(!!plusHome && JSON.stringify(plusHome) === JSON.stringify(plusOther) && plusHome.w === 20,
    "mục Mới: cùng dấu + trong vòng tròn 20px ở trang chủ và trang khác", { plusHome, plusOther });
  const ring2 = await t.ev(`getComputedStyle(document.querySelector(".sidebar .nav-item.active")).boxShadow`);
  await t.theme("dark"); await sleep(500);
  const ringDark = await t.ev(`getComputedStyle(document.querySelector(".sidebar .nav-item.active")).boxShadow`);
  ok(ring2 === "none" && ringDark === "none", "hàng đang chọn không có viền ở cả sáng lẫn tối", [ring2, ringDark]);
  await t.theme("light"); await sleep(400);
  // Menu tài khoản nằm trong tấm (lề trong ≥ 8px hai bên).
  await t.ev(`document.querySelector(".sidebar .user").click()`); await sleep(600);
  const um = await t.ev(`(() => { const m = document.querySelector(".usermenu:not(.out)")?.getBoundingClientRect(),
    c = document.querySelector(".app>aside.sidebar").getBoundingClientRect();
    return m && { l: m.left - c.left, r: c.right - m.right }; })()`);
  ok(!!um && um.l >= 8 && um.r >= 8, "menu tài khoản nằm trong tấm, cách hai mép ≥ 8px", um);
  await closeMenus();
  // Điện thoại: ngăn kéo có lớp phủ tối và làm mờ ở cả hai chế độ; bấm ra ngoài thì đóng; mở tìm kiếm thì đóng.
  await t.size(390, 844, true); await sleep(900);
  for (const theme of ["light", "dark"]) {
    await t.theme(theme); await sleep(400);
    await t.ev(`document.querySelector(".side-toggle")?.click()`); await sleep(700);
    const sc = await t.ev(`(() => { const s = document.querySelector(".side-scrim"); if (!s) return null;
      const c = getComputedStyle(s), a = Number((/rgba\([^)]*,\s*([\d.]+)\)/.exec(c.backgroundColor) ?? [])[1] ?? 1);
      const side = Number(getComputedStyle(document.querySelector(".app>aside.sidebar")).zIndex);
      // Máy đang chạy bộ kiểm có thể chậm: khi đó trang cố ý bỏ lớp mờ (html[data-slow]). Đo cả hai trạng thái, không
      // phụ thuộc máy: đủ nhanh thì phải mờ, chậm thì phải bỏ mờ mà vẫn tối.
      const root = document.documentElement, slow = root.hasAttribute("data-slow");
      const bfAt = (on) => { root.toggleAttribute("data-slow", on); return getComputedStyle(s).backdropFilter; };
      const lite = root.dataset.perf === "lite", fast = bfAt(false), late = bfAt(true);
      root.toggleAttribute("data-slow", slow);
      return { a, fast, late, lite, z: Number(c.zIndex), side }; })()`);
    ok(!!sc && sc.a >= (theme === "dark" ? 0.5 : 0.25) && sc.z < sc.side
      && (sc.lite || /blur/.test(sc.fast)) && sc.late === "none",
      `điện thoại ${theme}: ngăn kéo mở có lớp phủ tối, làm mờ, nằm dưới ngăn kéo`, sc);
    await t.click(370, 600); await sleep(150);
    const fading = await t.ev(`(() => { const s = document.querySelector(".side-scrim-out");
      const c = s && getComputedStyle(s);
      return c && { hit: c.pointerEvents, moving: Number(c.opacity) < 1
        || s.getAnimations().some((a) => a.playState === "running") };
    })()`);
    await sleep(600);
    const closed = await t.ev(`!!document.querySelector(".app>aside.sidebar.closed")
      && !document.querySelector(".side-scrim, .side-scrim-out")`);
    ok(fading?.hit === "none" && fading.moving && closed,
      `điện thoại ${theme}: bấm ra ngoài thì đóng, lớp phủ mờ dần rồi gỡ`,
      { fading, closed });
  }
  await t.theme("light");
  await t.ev(`document.querySelector(".side-toggle")?.click()`); await sleep(700);
  await t.ev(`document.querySelector(".sidebar .side-search[aria-label='Tìm kiếm']").click()`); await sleep(900);
  const srch = await t.ev(`({ closed: !!document.querySelector(".app>aside.sidebar.closed"),
    pal: !!document.querySelector(".overlay") })`);
  ok(srch.closed && srch.pal, "điện thoại: mở tìm kiếm từ ngăn kéo thì ngăn kéo đóng", srch);
  await closeMenus();
} catch (e) {
  ok(false, "chạy hết bài thử", e.stack ?? String(e));
} finally {
  await putChat({ deleted: true });
  t?.close();
}
console.log(`\n${fail ? "✗" : "✓"} ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
