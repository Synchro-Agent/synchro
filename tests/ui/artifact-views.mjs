// Artifact ở ngoài khung chat và các trạng thái ít gặp của khung: bộ slide ở trang chia sẻ và trang ứng dụng, gỡ
// ứng dụng phải hỏi, danh sách ứng dụng lỗi thì thử lại được, tìm không dấu, ảnh nhỏ của văn bản dài, Esc khi con trỏ nằm trong
// khung, trình chiếu ở máy không có toàn màn hình, PNG của trang ngắn, máy chủ không vẽ được D2.
// Thành phần giao diện THẬT đóng gói bằng webpack (tests/lib/uibundle.mjs), chạy trong Chrome ẩn; không cần máy chủ.
// Chạy tay: node tests/ui/artifact-views.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

const sharp = createRequire(path.join(process.cwd(), "package.json"))("sharp");
let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};

// ---------------------------------------------------------------- mẫu
const slide = (n, color) =>
  `<section class="slide" style="width:1280px;height:720px;background:${color}"><h1>Trang ${n}</h1></section>`;
const DECK = `<!doctype html><html data-sx-preset="swiss-grid"><head><meta charset="utf-8"><style>body{margin:0}</style>
</head><body>${slide(1, "#e8f0fe")}${slide(2, "#fde8e8")}${slide(3, "#e8fdea")}</body></html>`;
const SHORT = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff}</style></head>
<body><h1 style="margin:0;padding:20px;height:60px">Trang ngắn</h1><input id="i" style="margin:20px"></body></html>`;
const KIT = `<!doctype html><html data-sx-preset="swiss-grid"><head><meta charset="utf-8"></head><body>
${[1, 2].map((n) => `<section class="slide sx-slide"><h1 class="sx-display">Trang ${n}</h1></section>`).join("")}
</body></html>`;
const REACT = `export default function App() { return <div><h1>Bảng giá</h1><p>Ba gói cho cả nhóm.</p></div>; }`;
let saved = "";
const LETTER = JSON.stringify({
  loai: "cong-van",
  coQuan: "Sở Thử nghiệm",
  kyHieu: "STN-VP",
  so: "12",
  diaDanh: "Hà Nội",
  trichYeu: "về việc kiểm tra bản xem trước",
  kinhGui: ["Ủy ban nhân dân thành phố"],
  noiDung: Array.from({ length: 60 }, (_, i) =>
    `Đoạn ${i + 1}: ${"nội dung dài để vượt sáu nghìn ký tự. ".repeat(3)}`),
  chucVu: "Giám đốc",
  nguoiKy: "Nguyễn Văn A",
});
const app = (id, title, visibility = "org") => ({
  id, title, visibility, type: "html", mine: true, ownerName: "Trần Thị Bích Phượng", opens: 3,
  updated_at: 1_800_000_000_000,
});
const item = (id, title, type, content) => ({
  id, conv: "1", ident: id, title, type, lang: null, updated_at: 1_800_000_000_000, count: 3,
  preview: content.slice(0, 6000), full: content.length <= 6000,
});

// ---------------------------------------------------------------- giao diện thật
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ArtifactPanel, ArtifactsGallery } from "./ui/artifactui";
import { AppRunner, AppsGallery } from "./ui/appsui";
import { ShareView } from "./ui/shareview";
import { AppCtx } from "./ui/store";
const say = (m) => window.__say.push(m);
function Panel({ art }) {
  const [i, setI] = useState(0), [full, setFull] = useState(false);
  return <div className="main has-art" style={{ "--art-w": "900px", position: "relative", height: "100vh" }}>
    <ArtifactPanel versions={[art]} index={i} setIndex={setI} ai={false} onClose={() => {}}
      expanded={full} setExpanded={setFull} say={say} /></div>;
}
// Hộp hỏi của ứng dụng: giữ lại câu hỏi, bài kiểm tự bấm đồng ý.
const ctx = { confirm: (title, text, okText, run) => { window.__ask = { title, text, okText }; window.__yes = run; } };
let root;
window.mount = (kind, p) => {
  window.__say = []; window.__ask = null; window.__dl = [];
  root?.unmount(); root = createRoot(document.getElementById("app"));
  root.render(<AppCtx.Provider value={ctx}>
    {kind === "panel" ? <Panel {...p} /> : kind === "share" ? <ShareView {...p} />
      : kind === "app" ? <AppRunner {...p} /> : kind === "apps" ? <AppsGallery q="" say={say} {...p} />
      : <ArtifactsGallery q="" ai={false} say={say} onOpenChat={() => true} {...p} />}</AppCtx.Provider>);
};
const blobs = new Map(), mk = URL.createObjectURL.bind(URL);
URL.createObjectURL = (b) => { const u = mk(b); blobs.set(u, b); return u; };
HTMLAnchorElement.prototype.click = function () {
  const b = blobs.get(this.href), name = this.download;
  if (!b) return;
  const f = new FileReader();
  f.onload = () => window.__dl.push({ name, data: String(f.result).split(",")[1] });
  f.readAsDataURL(b);
};
window.ready = true;
`);
const SHELL = ["tokens", "globals", "glass", "synchro-ds", "features"].map((n) => `app/_shell/${n}.css`);
const CSS = [...SHELL, "ui/styles/artpanel.css", "ui/styles/skills.css", "ui/styles/share.css"]
  .filter((f) => fs.existsSync(f))
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, ""))
  .join("\n");
let appsDown = true;
const removed = [];
const ITEMS = [item("l1", "Tài liệu công văn", "vbhc", LETTER), item("d1", "Bộ slide", "html", DECK)];
const server = http.createServer(async (q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  const send = (code, type, body) => {
    r.writeHead(code, { "content-type": type, "access-control-allow-origin": "*" });
    r.end(body);
  };
  const json = (x, code = 200) => send(code, "application/json", JSON.stringify(x));
  for await (const _ of q);
  if (p === "/")
    return send(
      200,
      "text/html; charset=utf-8",
      `<!doctype html><html lang="vi" data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`,
    );
  if (p === "/saved") return send(200, "text/html; charset=utf-8", saved);
  if (p.startsWith("/b/") || p.startsWith("/vendor/")) {
    const f = path.join(p.startsWith("/b/") ? bundle.dir : "public/vendor", path.basename(p));
    return fs.existsSync(f)
      ? send(200, f.endsWith(".css") ? "text/css" : "text/javascript", fs.readFileSync(f))
      : send(404, "text/plain", "");
  }
  if (p === "/api/apps" && appsDown) return json({ error: "Máy chủ đang bận." }, 503);
  if (p === "/api/apps") return json({ apps: [app("a1", "Khảo sát"), app("a2", "Sổ riêng", "private")] });
  if (/^\/api\/apps\/a\d$/.test(p) && q.method === "DELETE") return removed.push(p.slice(-2)), json({ ok: true });
  if (p === "/api/apps/deck")
    return json({ app: { ...app("deck", "Báo cáo quý ba của cả công ty"), mine: false, content: DECK } });
  if (/\/comments$/.test(p)) return json({ comments: [] });
  if (p === "/api/artifacts") return json({ artifacts: ITEMS });
  if (p === "/api/artifacts/l1") return json({ content: LETTER });
  if (p === "/api/d2") return json({ error: "Máy chủ này chưa vẽ được sơ đồ D2.", off: true }, 422);
  return json({}, 404);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({
  port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `artviews-${process.pid}`,
  shots: process.env.SHOTS,
});
const home = async () => {
  await t.P("Page.navigate", { url: `${B}/?${Math.random()}` });
  if (!(await t.until("window.ready === true", 20000))) throw new Error("gói giao diện không chạy: " + t.logs.join(" | "));
};
const mount = (kind, props = {}) => t.ev(`window.mount(${JSON.stringify(kind)}, ${JSON.stringify(props)}); 1`);
const art = (type, content, title = "Bản thử") => ({ ident: "a", title, type, lang: null, content, complete: true });
const rect = (sel) =>
  t.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null; })()`);
const count = () => t.ev(`document.querySelector(".deck-count")?.textContent ?? ""`);

try {
  console.log("1. Bộ slide ở trang chia sẻ và trang ứng dụng");
  const seg = { k: "art", title: "Slide", type: "html", lang: null, content: DECK };
  const snap = { title: "Chia sẻ", msgs: [{ r: "a", segs: [seg] }] };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    for (const kind of ["share", "app"]) {
      await t.size(w, h, w < 500);
      await home();
      await mount(kind, kind === "share" ? { at: 1_800_000_000_000, token: "x".repeat(24), snap } : { id: "deck" });
      ok(await t.until(`/1 \\/ 3/.test(document.querySelector(".deck-count")?.textContent)`, 20000),
        `${kind} ${w}: đếm được ba slide`, await t.ev("document.body.innerText"));
      const s = await rect(".deck-stage");
      ok(s && Math.abs(s.w / s.h - 16 / 9) < 0.05 && s.x >= 0 && s.x + s.w <= w,
        `${kind} ${w}: một slide 16:9, không bị cắt`, s);
      await t.ev(`document.querySelector(".deck [aria-label='Slide sau']").click(); 1`);
      ok(await t.until(`/2 \\/ 3/.test(document.querySelector(".deck-count").textContent)`, 8000),
        `${kind} ${w}: nút Slide sau chuyển slide`, await count());
      if (kind === "app") {
        const nav = await rect(".deck-play");
        ok(nav && nav.y + nav.h <= h, `app ${w}: hàng nút nằm trong màn`, nav);
        const bar = await t.ev(`(() => { const m = document.querySelector(".app-meta"), b = m.closest(".app-bar");
          return { h: m.offsetHeight, wide: b.scrollWidth - b.clientWidth }; })()`);
        ok(bar.h < 24 && bar.wide <= 0, `app ${w}: thanh trên một dòng, không tràn`, bar);
      }
      await sleep(400);
      await t.shot(`${kind}-${w}`);
    }
  }
  await t.size(1280, 860);

  console.log("2. Ứng dụng đã xuất bản");
  await home();
  await mount("apps");
  ok(await t.until(`!!document.querySelector(".err-box button")`, 8000), "danh sách lỗi: có nút Thử lại");
  await t.shot("apps-error");
  appsDown = false;
  await t.ev(`document.querySelector(".err-box button").click(); 1`);
  ok(await t.until(`document.querySelectorAll(".apps-row").length === 2`, 8000), "bấm Thử lại: danh sách hiện ra");
  const bin = (i) => t.ev(`document.querySelectorAll(".apps-row")[${i}]
    .querySelector("[aria-label='Gỡ ứng dụng']").click(); 1`);
  await bin(0);
  await sleep(300);
  const ask = await t.ev("window.__ask");
  ok(/Khảo sát/.test(ask?.title) && /mọi người/.test(ask?.text) && !removed.length,
    "gỡ ứng dụng chung: hỏi trước, nói rõ dữ liệu của mọi người", ask);
  await bin(1);
  ok(!/mọi người/.test(await t.ev("window.__ask.text")), "ứng dụng riêng: câu hỏi chỉ nói dữ liệu của ứng dụng");
  await t.ev("window.__yes(); 1");
  ok((await t.until(`document.querySelectorAll(".apps-row").length === 1`, 5000)) && removed.join() === "a2",
    "đồng ý mới xóa", removed);
  await mount("apps", { q: "khao sat" });
  ok(await t.until(`document.querySelectorAll(".apps-row").length === 1`, 5000), "tìm ứng dụng không cần dấu");

  console.log("3. Trang Artifacts");
  await home();
  await mount("gallery");
  ok(await t.until(`!!document.querySelector(".t-vbhc iframe")`, 10000),
    "văn bản dài hơn 6.000 ký tự: ảnh nhỏ là trang giấy, không phải JSON",
    await t.ev(`document.querySelector(".t-vbhc")?.innerText`));
  const tile = await rect(".art-tile");
  await t.hover(tile.x + 40, tile.y + 40);
  await sleep(500);
  const overlap = await t.ev(`(() => { const c = document.querySelector(".art-tile"), b = [...c.querySelectorAll("button")]
      .find((x) => /xóa/i.test(x.getAttribute("aria-label") ?? "")), m = c.querySelector(".art-tile-meta");
    if (!b || !m) return "thiếu nút hoặc dòng";
    const d = b.getBoundingClientRect();
    return [...m.querySelectorAll("*")].filter((x) => !x.children.length && x.textContent.trim()).filter((x) => {
      const r = x.getBoundingClientRect();
      return r.right > d.left + 1 && r.left < d.right && r.bottom > d.top + 1 && r.top < d.bottom - 1; }).map((x) => x.textContent); })()`);
  ok(Array.isArray(overlap) && !overlap.length, "rê chuột: nút Xóa không che số phiên bản", overlap);
  await t.shot("gallery");
  await mount("gallery", { q: "tai lieu" });
  ok(await t.until(`document.querySelectorAll(".art-tile").length === 1 && /Tài liệu/.test(document.body.innerText)`,
    5000), "gõ tai lieu: thấy Tài liệu");

  console.log("4. Văn bản hành chính trong khung");
  for (const w of [1280, 390]) {
    await t.size(w, 860);
    await home();
    // Đếm số lần trang được nạp: nạp lại ngay sau khi hiện là lúc Chrome có thể để khung trắng.
    await t.ev(`window.__loads = 0; new MutationObserver((l) => { for (const m of l)
      if (m.type === "attributes" && m.target.matches?.(".vbhc-frame")) window.__loads++; })
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["srcdoc"] }); 1`);
    await mount("panel", { art: art("vbhc", LETTER) });
    await t.until(`!!document.querySelector(".vbhc-frame")`, 8000);
    await sleep(500);
    const v = await t.ev(`(() => { const f = document.querySelector(".vbhc-frame").getBoundingClientRect(),
      b = document.querySelector(".vbhc-box").getBoundingClientRect();
      return { loads: window.__loads, dw: Math.round(f.width - b.width), dh: Math.round(f.height - b.height), w: b.width }; })()`);
    ok(v.loads === 0 && Math.abs(v.dw) <= 2 && Math.abs(v.dh) <= 2, `${w}: trang nạp một lần, vừa khung`, v);
    await t.shot(`letter-${w}`);
  }
  await t.size(1280, 860);

  console.log("5. Khung xem trước");
  await home();
  await mount("panel", { art: art("html", SHORT) });
  await t.until(`!!document.querySelector(".art-frame")`, 8000);
  await sleep(600);
  await t.ev(`document.querySelector("[aria-label='Toàn màn hình']").click(); 1`);
  const big = async () => (await rect(".art-panel"))?.w;
  await t.until(`document.querySelector(".art-panel").getBoundingClientRect().width >= 1279`, 5000);
  const f = await rect(".art-frame");
  await t.click(f.x + 60, f.y + 110);
  await sleep(150);
  ok(await t.ev(`document.activeElement?.tagName === "IFRAME"`), "bấm vào trang: con trỏ nằm trong khung");
  await t.key("Escape", "Escape", 27);
  ok(await t.until(`document.querySelector(".art-panel").getBoundingClientRect().width < 1200`, 4000),
    "Esc khi con trỏ trong khung: thu nhỏ lại", await big());

  await t.ev(`document.querySelector(".art-dl .icon-btn").click(); 1`);
  await t.until(`!!document.querySelector(".art-dl-menu")`, 3000);
  await t.ev(`[...document.querySelectorAll(".art-dl-menu .menu-item")]
    .find((b) => b.querySelector("b").textContent === "PNG").click(); 1`);
  await t.until("window.__dl.length > 0", 20000);
  const dl = await t.ev("window.__dl[0] ?? null");
  const meta = dl ? await sharp(Buffer.from(dl.data, "base64")).metadata() : {};
  ok(meta.height > 200 && meta.height < 400, "PNG của trang ngắn: cao vừa nội dung (gấp đôi điểm ảnh)",
    { w: meta.width, h: meta.height });

  await home();
  await mount("panel", { art: art("d2", "kho -> cửa hàng") });
  ok(await t.until(`/kho -> cửa hàng/.test(document.querySelector(".art-d2-src pre")?.textContent)`, 8000),
    "không có trình vẽ D2: cho đọc mã sơ đồ");
  await sleep(300);
  const d2 = await t.ev("document.body.innerText");
  ok(!/sandbox|image|Nhờ Synchro sửa/i.test(d2), "không mời nhờ model sửa, không có câu kỹ thuật", d2);
  await t.shot("d2-off");

  console.log("6. Đổi phong cách và tệp tải về theo giao diện đang xem");
  await home();
  await mount("panel", { art: art("html", KIT) });
  await t.until(`/1 \\/ 2/.test(document.querySelector(".deck-count")?.textContent)`, 15000);
  await sleep(1500);
  const small = async () => {
    const { x, y, w, h } = await rect(".deck-thumbs button:nth-child(2) .deck-th-frame");
    const clip = { x: x + w * 0.3, y: y + h * 0.55, width: w * 0.4, height: h * 0.3, scale: 1 };
    const { data } = await t.P("Page.captureScreenshot", { format: "png", clip });
    return (await sharp(Buffer.from(data, "base64")).stats()).channels.slice(0, 3).map((c) => Math.round(c.mean));
  };
  const old = await small();
  await t.ev(`document.querySelector("[aria-label='Đổi phong cách']").click(); 1`);
  const pick = async (i) => {
    await t.ev(`document.querySelectorAll(".art-style-menu .menu-item")[${i}].click(); 1`);
    await sleep(700);
    return small();
  };
  const seen = [await pick(1), await pick(2), await pick(3)];
  ok(seen.some((c) => c.some((v, i) => Math.abs(v - old[i]) > 8)), "thử phong cách: ảnh nhỏ đổi màu theo", { old, seen });

  await home();
  await mount("panel", { art: art("react", REACT) });
  await t.until(`!!document.querySelector(".art-dl .icon-btn")`, 8000);
  await t.ev(`document.querySelector(".art-dl .icon-btn").click(); 1`);
  await t.until(`!!document.querySelector(".art-dl-menu")`, 3000);
  await t.ev(`[...document.querySelectorAll(".art-dl-menu .menu-item")]
    .find((b) => b.querySelector("b").textContent === "HTML").click(); 1`);
  await t.until("window.__dl.length > 0", 20000);
  saved = Buffer.from((await t.ev("window.__dl[0]?.data")) ?? "", "base64").toString("utf8");
  await t.P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await t.P("Page.navigate", { url: `${B}/saved` });
  ok(await t.until(`!!document.querySelector("h1")`, 20000), "tệp React tải về chạy được", saved.slice(0, 200));
  const paint = await t.ev(`(() => { const lum = (c) => { const [r, g, b, a = 1] = c.match(/[\\d.]+/g).map(Number);
      return a ? (r * 3 + g * 6 + b) / 2550 : null; };
    let bg = null; for (let e = document.querySelector("h1"); e && bg === null; e = e.parentElement)
      bg = lum(getComputedStyle(e).backgroundColor);
    const dark = getComputedStyle(document.documentElement).colorScheme;
    return { bg: bg ?? (/dark/.test(dark) && !/light/.test(dark) ? 0 : 1), fg: lum(getComputedStyle(document.querySelector("h1")).color) }; })()`);
  ok(paint.bg > 0.8 && paint.fg < 0.5, "mở trên máy để giao diện tối: vẫn nền sáng, chữ đọc được", paint);
  await t.shot("react-saved-dark-machine");
  await t.P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });

  console.log("7. Trình chiếu ở trình duyệt không có toàn màn hình");
  await t.size(390, 844, true);
  await home();
  await t.ev("Element.prototype.requestFullscreen = undefined; 1");
  await mount("panel", { art: art("html", DECK) });
  await t.until(`/1 \\/ 3/.test(document.querySelector(".deck-count")?.textContent)`, 15000);
  await t.ev(`document.querySelector(".deck-play").click(); 1`);
  ok(await t.until(`!!document.querySelector(".deck-stage.cover")`, 3000), "bấm Trình chiếu: slide phủ cửa sổ");
  const c = await rect(".deck-stage");
  ok(c?.w === 390 && c?.h === 844, "phủ đủ 390 × 844", c);
  await sleep(400);
  await t.shot("present-390");
  await t.key("ArrowRight", "ArrowRight", 39);
  ok(await t.until(`/2 \\/ 3/.test(document.querySelector(".deck-hud")?.textContent)`, 5000),
    "mũi tên chuyển slide khi trình chiếu", await t.ev(`document.querySelector(".deck-hud")?.textContent`));
  await t.ev(`document.querySelector(".deck-x").click(); 1`);
  ok(await t.until(`!document.querySelector(".deck-stage.cover")`, 3000), "nút thoát trả lại khung");
  ok(!t.logs.length, "không có lỗi JavaScript", t.logs.join(" | "));
} catch (e) {
  ok(false, "lỗi khi chạy kiểm thử", e.stack);
}
t.close();
server.close();
bundle.remove();
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
