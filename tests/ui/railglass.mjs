// Khung kính của thanh điều hướng và bảng bên, menu +, cách rê chuột: đo trên trang thật (npm run dev:mock).
// 1. Web và Synchro Desktop (preload giả) dùng đúng một khung: viên thuốc rộng 72px, bán kính bằng nửa bề rộng,
//    logo và ảnh đại diện đồng tâm với hai đầu tròn; mọi nhãn, icon, số chưa đọc cách mép khung ≥ 8px, hai bên
//    bằng nhau; khung và bảng bên cùng mép trên, cùng chất kính (làm mờ 18px); chữ synchro của bảng cùng đường tâm
//    với logo. Ở trang chủ, Speech, Code; sáng / tối; tiếng Việt / tiếng Anh. Desktop: tâm khung trùng tâm nhóm
//    đèn, khung bắt đầu dưới hàng trên cùng.
// 2. Menu +: không còn Tìm kiếm trên web / Bộ nhớ; Kho kỹ năng và Connectors là một mục có hai tab, tab gần nhất
//    được nhớ; giá trị "tắt" cũ trong trình duyệt bị xóa.
// 3. Rê chuột / bấm không phóng to, không dịch: nút, chip, nút chọn đoạn, nút thanh trên, nút gửi, thẻ Code, ô
//    artifact. OLD=1 dựng lại luật phóng to cũ để thấy bài thử bắt được lỗi.
// Ảnh: SHOTS (mặc định <tmp>/synchro-ui/railglass). Chạy: node tests/ui/railglass.mjs
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "railglass");
mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  const why = c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700);
  console.log(c ? "  ✓" : "  ✗", n, why);
  return c;
};
const near = (a, b, d = 1) => Math.abs(a - b) <= d;
const FRAME = 72;
// Tâm nhóm đèn giao thông của macOS trong app (shared/desktop/toprow.ts): cột thanh điều hướng canh theo đó.
const LIGHTS_CX = 46, ROW = 52;

// Khung (::before của .rail) và khoảng trống từ chữ / icon / số chưa đọc tới mép khung.
const MEASURE = `(() => {
  const rail = document.querySelector(".rail"), rr = rail.getBoundingClientRect();
  const cs = getComputedStyle(rail, "::before");
  if (cs.content === "none") return null;
  const f = { l: rr.left + parseFloat(cs.left), t: rr.top + parseFloat(cs.top), w: parseFloat(cs.width),
    b: rr.bottom - parseFloat(cs.bottom), radius: parseFloat(cs.borderTopLeftRadius), bf: cs.backdropFilter };
  f.r = f.l + f.w;
  const items = [...rail.querySelectorAll(".nav-item")].filter((n) => n.offsetWidth).map((n) => {
    const l = n.querySelector(".rail-l");
    const parts = [n.querySelector(".rail-ic"), n.querySelector(".nav-badge")].filter(Boolean);
    const rg = document.createRange(); rg.selectNodeContents(l);
    const boxes = [rg.getBoundingClientRect(), ...parts.map((p) => p.getBoundingClientRect())];
    return { label: l.textContent, gapL: Math.min(...boxes.map((b) => b.left)) - f.l,
      gapR: f.r - Math.max(...boxes.map((b) => b.right)), clipped: l.scrollWidth > l.clientWidth };
  });
  const mark = document.querySelector(".rail-mark").getBoundingClientRect();
  const user = rail.querySelector(".user").getBoundingClientRect();
  const sideEl = document.querySelector(".shell-side:not(.closed) .sidebar");
  const side = sideEl && sideEl.getBoundingClientRect();
  const top = sideEl && sideEl.querySelector(".side-top")?.getBoundingClientRect();
  const sb = sideEl && getComputedStyle(sideEl, "::before");
  return { f, items, mark: { cx: mark.left + mark.width / 2, cy: mark.top + mark.height / 2, t: mark.top },
    user: { cx: user.left + user.width / 2, b: user.bottom },
    side: side && { t: side.top, l: side.left, b: side.bottom, hdr: top && top.top + top.height / 2,
      bf: sb.backdropFilter },
    vh: innerHeight };
})()`;

function frameCheck(m, tag, desk) {
  if (!ok(!!m, `${tag}: có khung kính sau thanh điều hướng`)) return;
  const { f } = m;
  ok(near(f.w, FRAME, 0.5) && near(f.radius, FRAME / 2, 0.5), `${tag}: khung ${FRAME}px, bán kính bằng nửa bề rộng`,
    f);
  ok(/blur\(18px\)/.test(f.bf), `${tag}: khung là kính (làm mờ 18px)`, f.bf);
  ok(near(m.mark.cx, f.l + f.w / 2) && near(m.mark.cy, f.t + f.w / 2), `${tag}: logo đồng tâm với đầu tròn trên`,
    [m.mark, f]);
  ok(near(m.user.cx, f.l + f.w / 2) && near(f.b - m.user.b, f.w / 2 - 18),
    `${tag}: ảnh đại diện đồng tâm với đầu tròn dưới`, [m.user, f]);
  const tight = m.items.filter((i) => i.gapL < 8 || i.gapR < 8 || Math.abs(i.gapL - i.gapR) > 1 || i.clipped);
  ok(!tight.length, `${tag}: nhãn, icon, số chưa đọc cách mép khung ≥ 8px, hai bên đều, không bị cắt`, tight);
  const gutter = desk ? 10 : 6;
  ok(near(f.l, gutter) && near(m.vh - f.b, gutter), `${tag}: khung cách mép trái, mép dưới ${gutter}px`,
    [f.l, m.vh - f.b]);
  if (desk) {
    ok(near(f.l + f.w / 2, LIGHTS_CX) && f.t >= ROW - 0.5,
      `${tag}: tâm khung = tâm nhóm đèn, khung dưới hàng trên cùng`, f);
  }
  if (m.side) {
    ok(near(m.side.t, f.t) && near(m.side.b, f.b), `${tag}: bảng bên cùng mép trên, mép dưới với khung`,
      [m.side, f]);
    ok(near(m.side.l - f.r, gutter), `${tag}: bảng bên cách khung ${gutter}px`, [m.side.l, f.r]);
    ok(near(m.side.hdr, m.mark.cy), `${tag}: chữ synchro cùng đường tâm với logo`, [m.side.hdr, m.mark.cy]);
    ok(/blur\(18px\)/.test(m.side.bf), `${tag}: bảng bên cùng chất kính`, m.side.bf);
  }
}

const { cookie, uid } = await login(B);
let t = null;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9391), name: "railglass", shots: SHOTS });
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.size(1280, 820);
  const READY = `!!document.querySelector(".composer textarea") && !!document.querySelector(".rail-mark")`;
  const ready = () => t.until(READY, 180_000);
  const setSide = async (open) => {
    const closed = await t.ev(`!!document.querySelector(".shell-side.closed")`);
    if (closed === open) await t.ev(`document.querySelector(".rail-mark").click()`);
    await sleep(700);
  };
  const go = async (v) => {
    await t.ev(`document.querySelector('.rail .nav-item[data-nav="${v}"]')?.click()`);
    await sleep(1400);
  };
  const rest = () => t.hover(900, 760);
  // Mục dự án đổi chữ theo dữ liệu ("Thêm vào dự án" khi đã có dự án): đọc như một mục.
  const ITEMS = `[...document.querySelectorAll(".plus-menu > .menu-item, .plus-menu > hr")]
    .map((e) => e.tagName === "HR" ? "—" : e.textContent.trim())
    .map((x) => x === "Thêm vào dự án" ? "Tạo dự án để thêm vào" : x)`;
  const REST = ["Làm theo kiểu này…", "Tạo dự án để thêm vào", "—", "Skill & Connectors"];
  const openPlus = async () => {
    await t.ev(`document.querySelector(".rail-new").click()`); await sleep(500);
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
        await t.ev(`document.querySelector(".rail-new").click()`); await sleep(700);
        await setSide(true); await rest();
        frameCheck(await t.ev(MEASURE), `${tag} trang chủ`, isDesk);
        await t.shot(`${mode}-${lang}-${theme}-home`);
        await go("speech"); await setSide(true); await rest();
        frameCheck(await t.ev(MEASURE), `${tag} Speech`, isDesk);
        await go("code"); await setSide(false); await rest(); await sleep(500);
        frameCheck(await t.ev(MEASURE), `${tag} Code (bảng thu gọn)`, isDesk);
        await t.shot(`${mode}-${lang}-${theme}-code`);
        await go("autopilot");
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
  if (desk) await t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier: desk });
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
  const tabs = () => t.ev(`[...document.querySelectorAll(".cm-tabs [role=tab]")]
    .map((b) => b.textContent + (b.getAttribute("aria-selected") === "true" ? "*" : ""))`);
  ok(JSON.stringify(await tabs()) === JSON.stringify(["Skill*", "Connectors"]), "menu con có hai tab, mặc định Skill",
    await tabs());
  const fly = (re) => t.ev(`${re}.test(document.querySelector(".cm-fly")?.textContent ?? "")`);
  ok(await t.ev(`!!document.querySelector(".cm-fly .cm-list")`) && await fly("/Quản lý skill/"),
    "tab Skill: danh sách skill và Quản lý skill");
  await t.ev(`document.querySelectorAll(".cm-tabs [role=tab]")[1].click()`); await sleep(900);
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
  await t.ev(`document.querySelector(".rail-new").click()`); await sleep(600);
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
  for (const sel of [...kit, ".hero-chip", ".topbar .icon-btn", ".rail .nav-item"]) await probe(sel, "trang chủ");
  await t.ev(`document.getElementById("hover-kit")?.remove()`);
  await t.ev(`document.querySelector(".hero .composer textarea").focus()`);
  await t.type("Xin chào"); await sleep(400);
  await probe(".composer .send", "ô soạn tin");
  await go("code"); await sleep(800);
  await probe(".cv-card", "Code");
  await go("artifacts"); await sleep(1200);
  if (await t.ev(`!!document.querySelector(".art-tile")`)) await probe(".art-tile", "Artifacts");
  else console.log("  · Artifacts chưa có ô nào trong dữ liệu mock: bỏ qua .art-tile");
} catch (e) {
  ok(false, "chạy hết bài thử", e.stack ?? String(e));
} finally {
  t?.close();
}
console.log(`\n${fail ? "✗" : "✓"} ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
