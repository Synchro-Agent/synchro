// Phông nền sau khung app (ui/backdrop/), đo trên trang thật (npm run dev:mock):
// 1. Mặc định Lụa ngọc trai chạy (canvas sống + bản tĩnh dưới thanh bên); trong đoạn chat khối soạn tin không còn
//    lớp kính / quầng (::before, ::after) phủ lên phông, ô soạn tin và nút cuộn xuống không làm mờ lại phông.
// 2. Thu rồi mở lại thanh bên: bản tĩnh dưới tấm kính hiện lại.
// 3. Dừng đúng lúc: dưới hộp thoại Cài đặt, khi đi vắng (html[data-away]) 0 khung hình; Giảm chuyển động: một khung
//    hình tĩnh rồi đứng yên; tắt Giảm thì chạy lại ngay.
// 4. Cài đặt → Giao diện → Phông nền đổi phông ngay, lựa chọn còn sau khi tải lại; Chân trời chấm: đổi từ Trang chủ
//    sang đoạn chat thì bản tĩnh dưới thanh bên được chụp lại theo trang mới.
// 5. Dự phòng: không có WebGL2 thì Sương lưới và không tải phần mã của phông WebGL; chế độ nhẹ bật lúc đang chạy thì
//    sang Sương lưới, tắt thì về lại; không có bộ đếm thời GPU thì vẫn đo được thời gian vẽ (hàng rào GPU).
//    Máy không theo kịp (mỗi khung hình bị chiếm 45ms): tự xuống tới một hình đứng yên, nhớ khi tải lại; máy khoẻ vẽ
//    theo nhịp màn hình, không có khoảng dừng thấy được.
// 6. Tắt: không còn lớp nào, không để lại --bd-left. Điện thoại 390px: phông chạy, ngăn kéo mở thì dừng.
//    Không có phông ở không gian Code (/code).
// Chạy: node tests/ui/backdrop.mjs   (CDP_PORT mặc định 9440)
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "backdrop");
mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  const why = c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700);
  console.log(c ? "  ✓" : "  ✗", n, why);
  return c;
};

const STATE = `(() => {
  const s = window.__bdStats, h = document.documentElement, plate = document.querySelector(".sy-bd-plate:not(.out)");
  const live = document.querySelector(".sy-bd:not(.out)");
  return { bg: h.dataset.bg ?? null, kind: s?.kind, frames: s?.frames ?? 0, state: s?.state, fps: s?.fps,
    gpu: s?.gpuMs ? s.gpuMs.slice() : [], degrade: s?.degrade,
    live: !!live && live.classList.contains("on"), plate: !!plate && plate.classList.contains("on")
      && getComputedStyle(plate).display !== "none",
    mist: !!document.querySelector(".sy-bd-d:not(.out)"),
    layers: document.querySelectorAll(".sy-bd,.sy-bd-plate,.sy-bd-d,.sy-bd-dplate").length,
    left: h.style.getPropertyValue("--bd-left") };
})()`;

const { cookie, uid } = await login(B);
// Cài đặt nằm theo tài khoản trong localStorage (ui/userscope.ts): u:<id>:p:<tên>.
const BG_KEY = JSON.stringify(`u:${uid}:p:bg`);
let t = null;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9440), name: "backdrop", shots: SHOTS });
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.P("Page.addScriptToEvaluateOnNewDocument",
    { source: `try { localStorage.setItem("p:uilang", '"vi"'); } catch { /* bộ nhớ bị chặn: giữ ngôn ngữ mặc định */ }` });
  await t.size(1440, 900);
  const st = () => t.ev(STATE);
  const READY = `!!document.querySelector(".composer textarea") && !!document.querySelector(".app>aside.sidebar")`;
  const open = async (url = "/") => {
    await t.P("Page.navigate", { url: B + url });
    return t.until(READY, 180_000);
  };
  // Phông nạp lúc rảnh, phần mã của phông tải sau: chờ tới khi lớp sống (hay sương) đã hiện.
  const until = (cond, ms = 60_000) => t.until(`(() => { const s = ${STATE}; return ${cond}; })()`, ms);
  const center = (sel, txt) => t.ev(`(() => {
    const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => n.getBoundingClientRect().width > 0
      && (${JSON.stringify(txt ?? null)} === null || n.textContent.trim().startsWith(${JSON.stringify(txt ?? "")})));
    if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  const clickSel = async (sel, txt) => {
    const p = await center(sel, txt);
    if (!p) throw new Error(`không thấy ${sel} ${txt ?? ""}`);
    await t.click(p[0], p[1]);
  };
  const openSettings = async () => {
    await clickSel("button.user"); await sleep(700);
    await clickSel(".menu-item", "Cài đặt");
    return t.until(`!!document.querySelector(".overlay")`, 20_000);
  };
  const closeSettings = async () => { await t.key("Escape", "Escape", 27); await sleep(900); };
  const pickBg = async (label) => {
    const p = await t.ev(`(() => { const r = [...document.querySelectorAll(".row")]
      .find((n) => n.querySelector(".t")?.textContent.trim() === "Phông nền");
      const b = r?.querySelector("button.dd")?.getBoundingClientRect();
      return b ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
    if (!p) throw new Error("không thấy ô Phông nền");
    await t.click(p[0], p[1]); await sleep(700);
    await clickSel(`.dd-opt[data-value="${label}"]`); await sleep(900);
  };
  const setBg = (v) => t.ev(`localStorage.setItem(${BG_KEY}, ${JSON.stringify(JSON.stringify(v))})`);
  const framesOver = async (ms) => { const a = (await st()).frames; await sleep(ms); return (await st()).frames - a; };
  // Một đoạn chat có sẵn trong danh sách của thanh bên; chưa có thì gửi một tin để tạo.
  const openChat = async () => {
    const CHAT = `[...document.querySelectorAll(".chat-item:not(.pj-row)")]
      .some((n) => n.getBoundingClientRect().width)`;
    if (await t.until(CHAT, 15_000)) {
      await clickSel(".chat-item:not(.pj-row)");
    } else {
      await t.ev(`document.querySelector(".composer textarea").focus()`); await t.type("Xin chào");
      await sleep(300); await t.key("Enter", "Enter", 13);
    }
    await t.until(`!!document.querySelector(".app>main>.dock .composer")`, 60_000);
    await sleep(1200);
  };

  console.log("━━ 1. Mặc định Lụa ngọc trai; đoạn chat không có lớp kính trên phông");
  ok(await open(), "trang chủ sẵn sàng");
  await t.ev(`localStorage.removeItem(${BG_KEY})`); await open();
  ok(await until(`s.bg === "silk" && s.kind === "silk" && s.live && s.plate`),
    "Lụa ngọc trai: lớp sống và bản tĩnh hiện", await st());
  await openChat();
  const glass = await t.ev(`(() => {
    const d = document.querySelector(".app>main>.dock"), c = d?.querySelector(".composer");
    const ps = (e, p) => { const s = getComputedStyle(e, p); return { content: s.content, bf: s.backdropFilter }; };
    const sd = document.querySelector(".scroll-down");
    return { before: ps(d, "::before"), after: ps(d, "::after"), comp: ps(c, "::before"),
      scroll: sd ? ps(sd, "::before") : null };
  })()`);
  ok(glass.before.content === "none" && glass.after.content === "none",
    "khối soạn tin: không còn ::before (kính blur) và ::after (quầng) trên phông", glass);
  ok(glass.comp.bf === "none", "ô soạn tin đặc, không làm mờ phông", glass.comp);
  if (glass.scroll) ok(glass.scroll.bf === "none", "nút cuộn xuống không làm mờ phông", glass.scroll);
  await t.shot("chat-silk");

  await t.ev(`new Promise((y) => setTimeout(y, 1500))`);
  const pacing = await t.ev(`new Promise((y) => { const a = [window.__bdStats.frames]; const t0 = performance.now();
    const step = () => { a.push(window.__bdStats.frames);
      if (performance.now() - t0 < 2000) requestAnimationFrame(step); else y({ fps: window.__bdStats.fps,
        shown: a.length - 1, drawn: a.at(-1) - a[0], tier: window.__bdStats.degrade }); };
    requestAnimationFrame(step); })`);
  ok(pacing.fps === 60 && pacing.tier === 0 && pacing.drawn > 40 && pacing.drawn >= pacing.shown * 0.45,
    "máy khoẻ: phông vẽ theo nhịp màn hình", pacing);

  console.log("━━ 2. Thu rồi mở lại thanh bên: bản tĩnh hiện lại");
  // Đổi cỡ canvas là xóa hình: phải có lần vẽ trước khung hình kế tiếp, không thì màn chớp đen.
  await t.ev(`(() => {
    const c = document.querySelector("canvas.sy-bd"), g = c.getContext("webgl2"), arrays = g.drawArrays.bind(g);
    const w = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width");
    let clear = false; window.__blank = 0;
    Object.defineProperty(c, "width", { configurable: true, get() { return w.get.call(this); },
      set(v) { w.set.call(this, v); clear = true; } });
    g.drawArrays = (...a) => { arrays(...a); if (!g.getParameter(g.FRAMEBUFFER_BINDING)) clear = false; };
    // Vào khung mới mà vẫn chưa vẽ lại: khung trước đã tô ra màn với bộ đệm trống.
    const loop = () => { if (clear) window.__blank++; requestAnimationFrame(loop); }; loop();
  })()`);
  await clickSel(".side-mark"); await sleep(1200);
  ok(!(await st()).plate, "thu thanh bên: bản tĩnh ẩn", await st());
  await clickSel(".side-toggle"); await sleep(1500);
  ok((await st()).plate, "mở lại thanh bên: bản tĩnh hiện lại", await st());
  const blank = await t.ev("window.__blank");
  ok(blank === 0, "thu và mở thanh bên: không khung hình nào trống", blank);

  console.log("━━ 3. Dừng đúng lúc");
  await openSettings(); await sleep(800);
  ok(await framesOver(1500) === 0, "dưới hộp thoại Cài đặt: 0 khung hình", await st());
  await closeSettings();
  ok(await framesOver(1500) > 0, "đóng Cài đặt: chạy lại", await st());
  await t.ev(`document.documentElement.dataset.away = ""`); await sleep(400);
  ok(await framesOver(1500) === 0, "đi vắng (html[data-away]): 0 khung hình", await st());
  // Cửa sổ mất tiêu điểm vẫn có thể đang hiện cạnh cửa sổ khác: vòng quay / chấm chờ của câu trả lời vẫn chạy,
  // khung chờ trang trí thì dừng; dưới lớp che (data-veil) cả hai cùng dừng.
  const play = (veil) => t.ev(`(() => {
    const h = document.documentElement, host = document.querySelector(".app") ?? document.body;
    const box = document.createElement("div");
    box.innerHTML = '<span class="spinner"></span><span class="fd-css"><i></i></span><span class="sk-txt">x</span>';
    host.appendChild(box);
    if (${veil}) h.dataset.veil = "";
    const ps = (s) => getComputedStyle(box.querySelector(s)).animationPlayState;
    const r = { spinner: ps(".spinner"), dots: ps(".fd-css i"), skeleton: ps(".sk-txt") };
    box.remove(); delete h.dataset.veil;
    return r;
  })()`);
  const away = await play(false);
  ok(away.spinner === "running" && away.dots === "running" && away.skeleton === "paused",
    "đi vắng: vòng quay và chấm chờ vẫn chạy, khung chờ dừng", away);
  const veiled = await play(true);
  ok(veiled.spinner === "paused" && veiled.dots === "paused", "đi vắng dưới lớp che: vòng quay cũng dừng", veiled);
  await t.ev(`delete document.documentElement.dataset.away`);
  await t.ev(`document.documentElement.dataset.motion = "reduced"`); await sleep(600);
  const rs = await st();
  ok(rs.state === "still" && await framesOver(1500) === 0, "Giảm chuyển động: một hình tĩnh, đứng yên", rs);
  await t.ev(`document.documentElement.dataset.motion = ""`);
  ok(await framesOver(1200) > 0, "tắt Giảm chuyển động: chạy lại ngay", await st());

  console.log("━━ 4. Cài đặt → Phông nền; Chân trời chấm chụp lại bản tĩnh khi đổi trang");
  await open();
  await until(`s.live`);
  await openSettings(); await pickBg("Dot horizon"); await closeSettings();
  ok(await until(`s.bg === "horizon" && s.kind === "horizon" && s.live`, 20_000), "đổi sang Chân trời chấm ngay",
    await st());
  await open();
  ok(await until(`s.kind === "horizon" && s.live && s.plate`), "tải lại: vẫn Chân trời chấm", await st());
  await sleep(1500);
  const plateSig = `(() => { const c = document.querySelector(".sy-bd-plate:not(.out)"); if (!c) return null;
    const x = c.getContext("2d"), d = x.getImageData(0, 0, c.width, c.height).data; let h = 0;
    for (let i = 0; i < d.length; i += 4 * 97) h = (h * 31 + d[i] + 7 * d[i + 1] + 13 * d[i + 2]) % 1000000007;
    return h; })()`;
  const before = await t.ev(plateSig);
  await openChat(); await sleep(3500);
  const after = await t.ev(plateSig);
  ok(before !== null && after !== null && before !== after && (await st()).plate,
    "đổi Trang chủ → đoạn chat: bản tĩnh dưới thanh bên được chụp lại", { before, after });
  await t.shot("chat-horizon");
  await setBg("silk");

  console.log("━━ 5. Dự phòng");
  // không có bộ đếm thời gian GPU (như Safari / Firefox): thời gian vẽ đo bằng hàng rào GPU
  const noTimer = (await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const g = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (n) {
      return n === "EXT_disjoint_timer_query_webgl2" ? null : g.call(this, n); };
  })()` })).identifier;
  await open();
  ok(await until(`s.kind === "silk" && s.gpu.length >= 12`, 90_000), "không có bộ đếm GPU: vẫn có số đo thời gian vẽ",
    await st());
  const g = (await st()).gpu.slice().sort((a, b) => a - b);
  console.log(`    trung vị hàng rào: ${g[g.length >> 1]?.toFixed(2)} ms (${g.length} mẫu)`);
  ok((await st()).bg === "silk", "máy nhanh: không hạ cấp nhầm", await st());
  await t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier: noTimer });

  const noGl = (await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const g = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (k, o) { return k === "webgl2" ? null : g.call(this, k, o); };
  })()` })).identifier;
  t.reqs.length = 0;
  await open();
  ok(await until(`s.bg === "mist" && s.mist`), "không có WebGL2: Sương lưới", await st());
  await sleep(1500);
  const chunks = t.reqs.filter((u) => /backdrop[^/]*(silk|horizon|glyph)|\/(silk|horizon|glyph)[.-]/.test(u));
  ok(!chunks.length, "không có WebGL2: không tải phần mã của phông WebGL", chunks);
  await t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier: noGl });

  await open();
  await until(`s.kind === "silk" && s.live`);
  await t.ev(`document.documentElement.dataset.perf = "lite"`);
  ok(await until(`s.bg === "mist" && s.mist && !document.querySelector(".sy-bd:not(.out)")`, 10_000),
    "chế độ nhẹ bật lúc đang chạy: sang Sương lưới", await st());
  await t.ev(`delete document.documentElement.dataset.perf`);
  ok(await until(`s.bg === "silk" && s.kind === "silk" && s.live`, 20_000), "tắt chế độ nhẹ: về Lụa ngọc trai",
    await st());

  const PACE = `localStorage.getItem("sy:bd-pace")`;
  await t.ev(`(() => { const burn = () => { const t0 = performance.now(); while (performance.now() - t0 < 45);
    if (!window.__fast) requestAnimationFrame(burn); }; requestAnimationFrame(burn); })()`);
  ok(await until(`s.degrade === 3 && s.state === "still"`, 60_000), "máy không theo kịp: xuống tới một hình đứng yên",
    await st());
  ok(await t.ev(`document.documentElement.hasAttribute("data-slow")`), "lớp che của hộp thoại thôi làm mờ");
  await t.ev("window.__fast = true"); await sleep(300);
  ok(await framesOver(1500) === 0, "đứng yên: 0 khung hình", await st());
  await open();
  ok(await until(`s.kind === "silk" && s.live && s.degrade === 3`), "tải lại: máy này vẫn ở bậc đã chọn", await st());
  const saved = JSON.parse(await t.ev(PACE));
  await t.ev(`localStorage.setItem("sy:bd-pace", ${JSON.stringify(JSON.stringify({ ...saved, at: 0 }))})`);
  await open();
  await until(`s.kind === "silk" && s.live`);
  ok((await st()).degrade === 2 && await framesOver(1500) > 0, "đã lâu: thử lên lại một bậc", await st());
  await t.ev(`localStorage.removeItem("sy:bd-pace")`);

  console.log("━━ 5b. Để yên một giờ: dải cạnh thanh bên vẫn là hình mềm");
  // Tua nhanh đồng hồ của phông (uniform uT) thay vì chờ. Nét ngang = chênh sáng giữa hai điểm cách nhau 2px, tính trên
  // 200px sát thanh bên: sọc dọc và đốm sáng làm số này tăng gấp nhiều lần, vải mềm thì không.
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const G = WebGL2RenderingContext.prototype, loc = G.getUniformLocation, u1 = G.uniform1f, names = new WeakMap();
    window.__later = 0;
    G.getUniformLocation = function (p, n) { const l = loc.call(this, p, n); if (l) names.set(l, n); return l; };
    G.uniform1f = function (l, v) { return u1.call(this, l, l && names.get(l) === "uT" ? v + window.__later : v); };
  })();` });
  const detail = async (later) => {
    await t.ev(`window.__later = ${later}`); await sleep(900);
    const x = Math.round(await t.ev(`document.querySelector(".app>aside.sidebar").getBoundingClientRect().right`)) + 8;
    const clip = { x, y: 80, width: 200, height: 380, scale: 1 };
    const { data } = await t.P("Page.captureScreenshot", { format: "png", clip });
    const { data: px, info } = await sharp(Buffer.from(data, "base64")).greyscale().raw()
      .toBuffer({ resolveWithObject: true });
    let sum = 0, n = 0;
    for (let y = 0; y < info.height; y++) for (let i = 2; i < info.width; i++, n++) {
      sum += Math.abs(px[(y * info.width + i) * info.channels] - px[(y * info.width + i - 2) * info.channels]);
    }
    return sum / n;
  };
  for (const kind of ["silk", "horizon"]) {
    await setBg(kind);
    await open();
    await until(`s.kind === "${kind}" && s.live`);
    const now = await detail(0), hour = Math.max(await detail(3600), await detail(5400));
    ok(hour < Math.max(now * 2.5, 1.2), `${kind}: sau một giờ không có sọc cạnh thanh bên`,
      { now: +now.toFixed(2), hour: +hour.toFixed(2) });
  }
  await setBg("silk");

  console.log("━━ 6. Tắt, điện thoại, /code");
  await setBg("off");
  await open(); await sleep(2500);
  const off = await st();
  ok(off.layers === 0 && (!off.bg || off.bg === "off") && !off.left, "Tắt: không còn lớp nào, không có --bd-left", off);
  await setBg("silk");
  await openSettings(); await pickBg("Off"); await closeSettings(); await sleep(800);
  const off2 = await st();
  ok(off2.layers === 0 && !off2.left, "Tắt từ Cài đặt khi đang chạy: gỡ hết, không để lại --bd-left", off2);
  await setBg("silk");

  await t.size(390, 844, true);
  await open();
  ok(await until(`s.kind === "silk" && s.live`), "điện thoại 390px: Lụa ngọc trai chạy", await st());
  await t.shot("phone-silk");
  const tg = await center(".side-toggle") ?? await center("button[aria-label*='thanh bên']");
  if (ok(!!tg, "điện thoại: có nút mở ngăn kéo")) {
    await t.click(tg[0], tg[1]); await sleep(1200);
    ok(await framesOver(1500) === 0, "ngăn kéo mở: 0 khung hình", await st());
    await t.key("Escape", "Escape", 27); await sleep(800);
  }
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: B + "/code" });
  await t.until(`document.readyState === "complete"`, 60_000); await sleep(5000);
  const code = await st();
  ok(code.layers === 0, "/code: không có phông nền", code);

  ok(!t.logs.length, "không có ngoại lệ JS", t.logs);
} catch (e) {
  fail++; console.log("  ✗ lỗi chạy:", e.message);
} finally {
  t?.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
