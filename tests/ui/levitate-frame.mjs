// Khung trang của Levitate trên giao diện thật với dev:mock: không có thanh nào nằm trên các cột, ba cột chạm bốn mép cửa
// sổ, một khung bên phải với một dải thẻ (chỉ những gì đang mở, + mở thêm), đúng một lối mở Terminal, thanh ngữ cảnh
// dưới ô soạn, "Về Synchro" ở chân thanh bên. Ba bề ngang 1440, 1024, 390. Rồi trong Synchro Desktop (cầu nối giả):
// không nút nào nằm dưới đèn giao thông, chỗ trống của hàng trên kéo được cửa sổ còn nút thì không, khung của app nằm
// khít khung bên phải, toàn màn hình thì hết khoảng chừa.
// Chạy: SYNCHRO_URL=http://localhost:3400 node tests/ui/levitate-frame.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { tempUser } from "../lib/tempuser.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", J = JSON.stringify;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : J(x ?? null).slice(0, 600));
};
const u = await tempUser(B, "lev-frame");
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9641), name: `levframe-${process.pid}`,
  shots: process.env.SHOTS });
const { P, ev } = t;
const shot = (n) => (process.env.SHOTS ? t.shot("frame-" + n) : null);
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const need = async (expr, what, ms = 30000) => { if (!(await t.until(expr, ms))) throw new Error("quá giờ: " + what); };
const click = async (id) => {
  await need(`!!${tid(id)}?.offsetWidth`, id);
  const [x, y] = await ev(`(() => { const e = ${tid(id)}; e.scrollIntoView({ block: "nearest", inline: "nearest" });
    const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y); await sleep(350);
};
const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(250); };
const open = async (hash = "") => {
  await P("Page.navigate", { url: "about:blank" });
  await P("Page.navigate", { url: B + "/code" + hash });
  await need(`!!${tid("cs-editor")} && ${PRISM_READY}`, "Levitate cùng Prism", 120000);
  await sleep(1500);
};
// Các cột đang thấy, mỗi cột: mép trên có đúng là của cột đó không (không có gì phủ lên), và hình chữ nhật.
const COLS = `(() => {
  const seen = (e) => e && e.getClientRects().length && e.getBoundingClientRect().right > 1;
  const cols = [".cs-side", ".cs-mainbody", ".cs-pane"].map((s) => document.querySelector(s)).filter(seen);
  const box = (e) => { const r = e.getBoundingClientRect(); return { n: e.classList[0], l: Math.round(r.left),
    r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
  const bare = cols.filter((c) => { const r = c.getBoundingClientRect();
    const h = document.elementFromPoint(Math.min(innerWidth - 3, r.left + r.width / 2), 2);
    return !(c.contains(h) || h?.closest(".cs-pane, .cs-side") || h?.closest(".deskrow")); }).map((c) => c.classList[0]);
  return { cols: cols.map(box), bare, W: innerWidth, H: innerHeight,
    scroll: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight }; })()`;
const edges = (c) => !c.scroll && !c.bare.length && c.cols.every((x) => x.t === 0 && x.b === c.H)
  && Math.min(...c.cols.map((x) => x.l)) === 0 && Math.max(...c.cols.map((x) => x.r)) === c.W;
// Mọi lối mở Terminal đang thấy (nút, mục menu), không tính thẻ đang mở của nó.
const TERMS = `[...document.querySelectorAll('button, a, [role^="menuitem"]')].filter((e) => e.getClientRects().length
  && getComputedStyle(e).visibility !== "hidden" && !e.closest(".cs-pane") && !e.closest(".cs-conv")
  && /terminal/i.test(e.getAttribute("aria-label") ?? e.innerText)).map((e) => e.dataset.testid ?? e.innerText)`;
const tabs = () => ev(`[...document.querySelectorAll('.cs-pane-tabs [role="tab"]')].map((e) =>
  e.dataset.testid.replace("cs-pane-tab-", ""))`);
const BAR = `(() => { const b = ${tid("cs-context")}.getBoundingClientRect(), a = ${tid("agent-input-box")}
  .querySelector(".surface-composer-card, .cs-card")?.getBoundingClientRect() ?? ${tid("agent-input-box")}.getBoundingClientRect();
  const rs = [...document.querySelectorAll(".cs-cx")].map((e) => e.getBoundingClientRect());
  return { below: Math.round(b.top - a.bottom), h: Math.round(b.height), in: rs.every((r) => r.left >= b.left - 1
    && r.right <= b.right + 1), hit: rs.some((r, i) => i && r.left < rs[i - 1].right - 0.5), bottom: Math.round(b.bottom) };
})()`;

try {
  await P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1440, 900); await open();

  console.log("— 1440: ba cột chạm mép, không có thanh trên cùng");
  let c = await ev(COLS);
  ok(edges(c) && c.cols.length === 2 && c.cols[0].r - c.cols[0].l === 260, "thanh bên và hội thoại chạm bốn mép", c);
  ok((await ev(TERMS)).length === 1, "đúng một lối mở Terminal", await ev(TERMS));
  ok((await ev(TERMS))[0] === "cs-pane-terminal", "lối đó là nút ở đầu hội thoại");
  let b = await ev(BAR);
  // Hình nền của Prism đổi màu ngay sau thanh: chữ phải đứng trên nền của thanh, và nền đó chỉ ôm các chip.
  const back = await ev(`(() => { const e = ${tid("cs-context")}, s = getComputedStyle(e).backgroundColor, x = document
    .createElement("canvas").getContext("2d"); x.fillStyle = s; x.fillRect(0, 0, 1, 1);
    return { a: x.getImageData(0, 0, 1, 1).data[3] / 255, w: e.offsetWidth, all: e.parentElement.offsetWidth }; })()`);
  ok(back.a > 0.75 && back.w < back.all / 2, "chữ của thanh ngữ cảnh đứng trên nền riêng, vừa khít các chip", back);
  ok(b.below >= 0 && b.below <= 14 && b.in && !b.hit && b.bottom <= 900, "thanh ngữ cảnh nằm ngay dưới ô soạn", b);
  ok(await ev(`["project-header", "cs-place"].every((x) => document.querySelector('[data-testid="' + x + '"]')?.offsetWidth)`),
    "có chip GitHub và nơi chạy");
  await click("cs-place");
  ok(await ev(`!!document.querySelector(".cdk-menu .cdk-info")?.innerText`), "chip nơi chạy nói rõ phiên chạy ở đâu");
  await shot("1440-noi-chay"); await esc();
  const exit = await ev(`(() => { const e = ${tid("cs-exit")}, r = e.getBoundingClientRect();
    return { text: e.innerText.trim(), foot: !!e.closest(".cs-side-foot"), low: r.top > innerHeight / 2 }; })()`);
  ok(exit.text === "Về Synchro" && exit.foot && exit.low, "Về Synchro ở chân thanh bên", exit);
  await shot("1440-moi");

  console.log("— 1440: một khung bên phải, một dải thẻ");
  await click("cs-pane-terminal");
  await need(`!!${tid("bottom-terminal-panel")}`, "khung Terminal"); await sleep(600);
  c = await ev(COLS);
  ok(edges(c) && c.cols.length === 3, "khung bên phải chạm mép trên, phải và dưới", c);
  ok((await ev(`document.querySelectorAll(".cs-pane [data-testid^='cs-term-']").length`)) === 0,
    "trên web Terminal chỉ có đám mây, không có thẻ con");
  ok(J(await tabs()) === J(["terminal"]), "dải chỉ có thẻ đang mở", await tabs());
  const pic = (sel) => ev(`document.querySelector(${J(sel)})?.querySelector("svg:not(.cs-tab-x svg)")?.innerHTML`);
  ok(!!(await pic('[data-testid="cs-pane-terminal"]')) && await pic('[data-testid="cs-pane-terminal"]')
    === await pic('[data-testid="cs-pane-tab-terminal"]'), "nút Terminal ở đầu hội thoại mang đúng hình của thẻ Terminal");
  await click("cs-pane-add");
  const rest = await ev(`[...document.querySelectorAll('[data-testid^="cs-pane-add-"]')].map((e) => e.dataset.testid.slice(12))`);
  ok(rest.includes("files") && !rest.includes("terminal"), "+ liệt kê các khung chưa mở", rest);
  await shot("1440-them-khung");
  await click("cs-pane-add-files");
  ok(J(await tabs()) === J(["terminal", "files"]) && await ev(`!!${tid("cs-files")}?.offsetWidth`),
    "chọn Tệp thì có thêm thẻ Tệp", await tabs());
  await click("cs-pane-tab-terminal");
  await click("cs-pane-x-terminal");
  ok(J(await tabs()) === J(["files"]) && await ev(`!!${tid("cs-files")}?.offsetWidth`),
    "đóng thẻ đang xem thì sang thẻ bên cạnh", await tabs());
  await click("cs-pane-files");
  ok(!(await ev(`!!${tid("cs-pane")}`)), "bấm lại nút đang sáng thì đóng khung");
  await click("cs-pane-files");
  await click("cs-pane-x-files");
  ok(!(await ev(`!!${tid("cs-pane")}`)), "đóng thẻ cuối cùng thì khung đóng");
  await click("cs-head-more");
  const more = await ev(`[...document.querySelectorAll('.cdk-menu [role^="menuitem"]')].map((e) => e.innerText.trim())`);
  ok(["Tổng quan phiên", "Trình duyệt"].every((x) => more.includes(x))
    && !["Xem trước", "Thay đổi", "Terminal", "Tệp"].some((x) => more.includes(x)),
  "menu ⋮ có các khung còn lại, không lặp khung đã có nút bên cạnh", more);
  await esc();

  console.log("— phóng to, thu thanh bên");
  await click("cs-pane-terminal"); await click("toggle-maximize-pane");
  c = await ev(COLS);
  ok(edges(c) && c.cols.map((x) => x.n).join() === "cs-side,cs-pane", "phóng to: khung chiếm chỗ hội thoại", c);
  await click("toggle-maximize-pane"); await click("sidebar-toggle"); await sleep(500);
  c = await ev(COLS);
  ok(edges(c) && c.cols.at(-2).n === "cs-mainbody" && c.cols.at(-2).l === 0, "thu thanh bên: hội thoại ra tới mép trái", c);
  await shot("1440-thu-thanh-ben");
  await click("cs-open-side"); await sleep(400);

  console.log("— 1024");
  await t.size(1024, 768); await sleep(600);
  c = await ev(COLS);
  const pane = c.cols.find((x) => x.n === "cs-pane"), body = c.cols.find((x) => x.n === "cs-mainbody");
  ok(edges(c) && c.cols[0].r - c.cols[0].l === 240, "thanh bên 240px, các cột chạm mép", c);
  ok(pane.r - pane.l <= 512 && body.r - body.l >= 380, "khung không quá nửa cửa sổ, hội thoại còn đọc được", c);
  b = await ev(BAR);
  ok(b.in && !b.hit && b.bottom <= 768, "thanh ngữ cảnh không tràn", b);
  ok(await ev(`(() => { const b = document.querySelector('[data-testid="toggle-aux-sidebar"]'), r = b.getBoundingClientRect(),
    v = b.querySelector(".ai-part-rail")?.getBoundingClientRect(); return !!v && v.left > r.left + r.width / 2; })()`),
    "hội thoại hẹp: một nút khung, vạch của hình nằm bên phải như khung");
  await shot("1024-khung");
  await click("cs-pane-close");
  await shot("1024");

  console.log("— 390");
  await t.size(390, 844, true); await open(await ev("location.hash"));
  c = await ev(COLS);
  ok(edges(c) && c.cols.length === 1, "điện thoại: hội thoại chiếm cả màn", c);
  ok(await ev(`!!${tid("cs-context-one")}?.offsetWidth && !${tid("cs-place")}`), "một chip gộp dưới ô soạn");
  await click("cs-context-one");
  const sheet = await ev(`${tid("cs-context-sheet")}?.innerText ?? ""`);
  ok(/GitHub/.test(sheet) && /Đám mây/.test(sheet), "bấm chip thì mở bảng có đủ repo và nơi chạy", sheet);
  await shot("390-bang"); await esc();
  ok(!(await ev(TERMS)).length, "đầu khung hẹp không có nút Terminal riêng", await ev(TERMS));
  await click("cs-head-more");
  ok((await ev(TERMS)).length === 1, "menu ⋮ có đúng một mục Terminal", await ev(TERMS));
  await shot("390-menu");
  await click("cs-head-terminal"); await sleep(600);
  c = await ev(COLS);
  const full = c.cols.find((x) => x.n === "cs-pane");
  ok(edges(c) && full?.l === 0 && full.r === 390, "khung phủ kín màn", c);
  const vis = await ev(`(() => { const r = ${tid("cs-pane-back")}.getBoundingClientRect(), h = document.elementFromPoint(
    r.left + r.width / 2, r.top + r.height / 2); return ${tid("cs-pane-back")}.contains(h); })()`);
  ok(vis, "có nút về hội thoại bấm được");
  await shot("390-khung");
  await click("cs-pane-back");
  ok(!(await ev(`!!${tid("cs-pane")}`)), "bấm thì về hội thoại");

  console.log("— Synchro Desktop");
  await P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true, shell: { panel: null,
    panels: ["terminal", "files", "diff", "preview"], fullscreen: false, testServer: true, slot: true } }) });
  await t.size(1440, 900); await open();
  // Đèn giao thông do macOS vẽ (shared/desktop/toprow.ts): x 16 đến 76, tâm 26.
  const under = () => ev(`[...document.querySelectorAll("button, a, input, .cs-crumb, [role=tab]")].filter((e) => {
    const r = e.getBoundingClientRect(); return e.getClientRects().length && getComputedStyle(e).visibility !== "hidden"
      && r.left < 80 && r.right > 12 && r.top < 36 && r.bottom > 16; }).map((e) => e.dataset.testid ?? e.className)`);
  const region = (sel) => ev(`[...document.querySelectorAll(${J(sel)})].filter((e) => e.getClientRects().length)
    .map((e) => getComputedStyle(e).getPropertyValue("-webkit-app-region") || getComputedStyle(e).appRegion)`);
  // Nút trong hàng kéo mà thiếu no-drag thì bấm vào là kéo cửa sổ: đọc từ chính nút lên tới hàng.
  const dead = () => ev(`[...document.querySelectorAll(":is(.cs-side-top,.cs-head,.cs-pane-h,.cs-pane-acts) :is(button,[role=tab])")]
    .filter((e) => e.getClientRects().length && (getComputedStyle(e).getPropertyValue("-webkit-app-region")
      || getComputedStyle(e).appRegion) !== "no-drag").map((e) => e.dataset.testid ?? e.className)`);
  c = await ev(COLS);
  ok(edges(c), "trong app: các cột chạm bốn mép", c);
  ok(!(await under()).length, "không nút nào nằm dưới đèn giao thông", await under());
  ok(J(await region(".cs-side-top, .cs-head")) === J(["drag", "drag"]) && !(await dead()).length,
    "chỗ trống của hàng trên kéo cửa sổ, nút thì không", [await region(".cs-side-top, .cs-head"), await dead()]);
  const mid = await ev(`["sidebar-toggle", "cs-head-more", "cs-pane-terminal"].map((x) => {
    const r = document.querySelector('[data-testid="' + x + '"]').getBoundingClientRect(); return Math.round(r.top + r.height / 2); })`);
  ok(mid.every((y) => Math.abs(y - 26) <= 1), "nút trên hàng cùng đường tâm với đèn", mid);
  ok((await ev(TERMS)).length === 1, "trong app cũng đúng một lối mở Terminal", await ev(TERMS));
  await shot("desk-1440");
  await click("cs-pane-terminal"); await sleep(400);
  ok(await ev(`!!${tid("cs-term-mac")} && !!${tid("cs-term-cloud")}`) && J(await tabs()) === J(["terminal"]),
    "một thẻ Terminal, bên trong có Máy Mac và Đám mây");
  ok(await ev(`${tid("cs-term-cloud")}.getAttribute("aria-checked") === "true"`), "chưa mở thư mục: đám mây trước");
  await click("cs-term-mac"); await sleep(400);
  const fit = await ev(`(() => { const r = document.querySelector(".cs-slot").getBoundingClientRect(), s = window.__deskSlot;
    return { s, r: [r.x, r.y, r.width, r.height].map(Math.round), W: innerWidth, H: innerHeight }; })()`);
  ok(fit.s?.panel === "terminal" && J([fit.s.x, fit.s.y, fit.s.width, fit.s.height]) === J(fit.r)
    && fit.r[0] + fit.r[2] === fit.W && fit.r[1] + fit.r[3] === fit.H, "terminal của máy nằm khít khung, tới mép cửa sổ", fit);
  const pal = await ev(`window.__deskCalls.filter((c) => c[0] === "setView").at(-1)[1][0].palette`);
  ok(["bg", "card", "text", "border", "accent"].every((k) => /^#[0-9a-f]{6}$/i.test(pal?.[k] ?? "")),
    "trang gửi bảng màu của Levitate cho khung của app", pal);
  ok(!(await dead()).length, "dải thẻ: thẻ và nút bấm được, không kéo cửa sổ", await dead());
  const inner = await ev(`(() => { const h = document.querySelector(".cs-pane-h").getBoundingClientRect(),
    b = ${tid("cs-term-mac")}.getBoundingClientRect(), s = document.querySelector(".cs-slot").getBoundingClientRect();
    return [b.top - h.top, h.bottom - b.bottom, s.top - h.bottom]; })()`);
  ok(inner[0] >= 5 && inner[1] >= 5 && Math.abs(inner[2]) <= 1,
    "Máy Mac / Đám mây nằm trong hàng thẻ, terminal ngay dưới",
    inner);
  await shot("desk-1440-terminal");
  await click("sidebar-toggle"); await sleep(500);
  ok(!(await under()).length, "thu thanh bên: đầu hội thoại chừa chỗ cho đèn", await under());
  await click("toggle-maximize-pane"); await sleep(300);
  ok(!(await under()).length, "phóng to khung khi thanh bên thu: dải thẻ chừa chỗ cho đèn", await under());
  await shot("desk-1440-phong-to");
  await click("toggle-maximize-pane"); await click("cs-open-side");
  await ev(`window.__deskSet({ shell: { fullscreen: true } }), 1`); await sleep(300);
  const top = await ev(`document.querySelector(".cs-brand, .cs-side-top button").getBoundingClientRect().top`);
  ok(top < 14, "toàn màn hình: không còn khoảng chừa cho đèn", top);
  await ev(`window.__deskSet({ shell: { fullscreen: false } }), 1`);
  await t.size(1024, 768); await sleep(500);
  c = await ev(COLS);
  ok(edges(c) && !(await under()).length, "app 1024px: chạm mép, không gì dưới đèn", [c, await under()]);
  await shot("desk-1024");
  ok(!t.logs.length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "chạy hết bài", e.stack ?? String(e));
  if (process.env.SHOTS) await t.shot("frame-dung");
} finally {
  await t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
