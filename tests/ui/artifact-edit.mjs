// Tự chỉnh artifact bằng khung THẬT (ui/artifactui.tsx, ui/artifactedit.tsx) trong Chrome ẩn, chuột và bàn phím thật:
// đổi chữ, đổi màu, hoàn tác, làm lại, lưu thành phiên bản mới, mở lại thấy đúng; bộ slide, hình SVG, React, tài liệu;
// ảnh mới lên máy chủ; đóng khung không mất phần đã chỉnh; câu trả lời đang chạy thì chờ; nhờ model về một phần tử.
// Chạy tay: node tests/ui/artifact-edit.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700)); };
const fx = (n) => fs.readFileSync(`tests/fixtures/visualedit/${n}/index.html`, "utf8").trimEnd();
const PAGE = `<!doctype html>
<html>
<head><style>
  body { margin: 0; font: 16px/1.5 system-ui; padding: 32px }
  .the { padding: 16px; border-radius: 8px; background: #eef2f7; margin-bottom: 12px }
</style></head>
<body>
<h1 id="t">Quán cà phê</h1>
<p>Mở cửa từ 7 giờ.</p>
<div class="the"><b>Cà phê sữa</b></div>
<div class="the"><b>Bạc xỉu</b></div>
<img id="anh" src="https://image.synchro.invalid/anhquan01.png" alt="Quán" width="80" height="60">
</body>
</html>`;
const ARTS = {
  trang: { type: "html", title: "Trang quán cà phê", content: PAGE },
  slide: { type: "html", title: "Bộ slide", content: fx("deck") },
  hinh: { type: "svg", title: "Hình", content: '<svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n  <rect width="200" height="100" fill="#dde"/>\n  <text x="20" y="55" font-size="24">Xin chào</text>\n</svg>' },
  app: { type: "react", title: "Ứng dụng", content: 'export default function App() {\n  return (\n    <main className="p-8">\n      <h1 className="text-3xl">Đếm số</h1>\n      <p>Bấm để tăng</p>\n    </main>\n  );\n}' },
  bai: { type: "markdown", title: "Tài liệu", content: "# Kế hoạch\n\nĐoạn mở đầu của **tài liệu**.\n\n- Việc một\n- Việc hai\n\nĐoạn kết." },
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ArtifactPanel } from "./ui/artifactui";
import { editedArtifact } from "./ui/artpatch";
import { splitArtifacts } from "./shared/artifacts";
import { resolveArt } from "./shared/vfs";
import { I18n, useLangReady } from "./ui/i18n";
import { AppCtx } from "./ui/store";
const app = { say() {}, confirm() {}, me: { id: "U1" } };
const ARTS = ${JSON.stringify(ARTS)};
const all = Object.fromEntries(Object.entries(ARTS).map(([ident, a]) => [ident, [{ ident, complete: true, lang: null, v: 1, ...a }]]));
window.all = all; window.asked = []; window.said = [];
// Lưu đúng như ứng dụng: thành một câu trả lời có <artifact>, rồi đọc lại thành phiên bản.
const add = (ident, text) => { const l = all[ident], s = splitArtifacts(text).find((x) => x.kind === "art").art;
  all[ident] = [...l, resolveArt(l[l.length - 1], s)]; window.draw(); };
Object.assign(window, { add });
const Page = () => {
  const [id, setId] = useState("trang"), [busy, setBusy] = useState(false), [, n] = useState(0), [open, setOpen] = useState(true);
  Object.assign(window, { setId, setBusy, setOpen, draw: () => n((x) => x + 1) });
  return useLangReady() && open ? <div className="main has-art" style={{ position: "fixed", inset: 0, "--art-w": "min(100vw, 900px)" }}>
    <ArtifactPanel versions={all[id]} index={all[id].length - 1} setIndex={() => {}} ai={false} onClose={() => {}} busy={busy} conv="c1"
      onAsk={(x) => window.asked.push(x)} onEdited={(a, after) => add(a.ident, editedArtifact(a, after))}
      expanded={false} setExpanded={() => {}} say={(m) => window.said.push(m)} /></div> : null;
};
createRoot(document.getElementById("app")).render(<AppCtx.Provider value={app}><I18n /><Page /></AppCtx.Provider>);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/artpanel.css", "shared/visualedit/inspector.css", "ui/styles/artifactedit.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC", "base64");
const ups = [];
const server = http.createServer(async (q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname))
    : /^\/(fonts|vendor)\/[\w./-]+$/.test(pathname) && !pathname.includes("..") ? path.join("public", pathname) : null;
  if (file && fs.existsSync(file)) {
    r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2", "access-control-allow-origin": "*" });
    return r.end(fs.readFileSync(file));
  }
  if (pathname === "/api/artimg") { r.writeHead(200, { "content-type": "image/png" }); return r.end(PNG); }
  if (pathname === "/api/outputs") {
    const c = [];
    for await (const x of q) c.push(x);
    ups.push(Buffer.concat(c));
    r.writeHead(200, { "content-type": "application/json" });
    return r.end('{"url":"https://image.synchro.invalid/anhmoi0001.png"}');
  }
  if (pathname.startsWith("/api/")) { r.writeHead(200, { "content-type": "application/json" }); return r.end("{}"); }
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(`<!doctype html><html lang="vi" data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9661), name: `artedit-${process.pid}`, shots: process.env.SHOTS,
  // Để DevTools thấy được phần tử trong khung cô lập ngay từ trang ngoài.
  args: ["--disable-features=IsolateSandboxedIframes,IsolateOrigins,site-per-process", "--disable-site-isolation-trials"] });
const until = async (js, ms = 15000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(80)) if (await t.ev(js)) return true;
  return false;
};
const mid = (js) => t.ev(`(() => { const b = ${js}?.getBoundingClientRect(); return b && [b.x + b.width / 2, b.y + b.height / 2]; })()`);
const tap = async (js) => { const p = await mid(js); if (!p) throw new Error("không thấy " + js); await t.click(p[0], p[1]); await sleep(80); };
const q = (id) => `document.querySelector('[data-testid="${id}"]')`;
// Khung hiện không cùng nguồn gốc: tìm phần tử của trang qua DevTools rồi bấm bằng chuột thật.
await t.P("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }).catch(() => {});
await t.P("DOM.enable");
const inPage = async (sel) => {
  await t.P("DOM.getDocument", { depth: -1, pierce: true });
  const { root } = await t.P("DOM.getDocument", { depth: -1, pierce: true });
  let hit = null;
  const walk = (n, inside) => {
    if (n.contentDocument) walk(n.contentDocument, true);
    if (inside && n.nodeName.toLowerCase() === "html") hit = n.nodeId;
    for (const c of n.children ?? []) walk(c, inside);
  };
  walk(root, false);
  if (!hit) return null;
  const { nodeId } = await t.P("DOM.querySelector", { nodeId: hit, selector: sel });
  if (!nodeId) return null;
  const { model } = await t.P("DOM.getBoxModel", { nodeId }).catch(() => ({ model: null }));
  if (!model) return null;
  const c = model.border;
  return { x: (c[0] + c[4]) / 2, y: (c[1] + c[5]) / 2, id: nodeId };
};
const press = async (sel, n = 1) => {
  let p = null;
  for (let i = 0; i < 100 && !p; i++) { p = await inPage(sel); if (!p) await sleep(100); }
  if (!p) throw new Error("trang không có " + sel);
  for (let i = 1; i <= n; i++) for (const type of ["mousePressed", "mouseReleased"])
    await t.P("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: 1, clickCount: i });
  await sleep(250);
};
const htmlOf = async (sel) => { const p = await inPage(sel); return p ? (await t.P("DOM.getOuterHTML", { nodeId: p.id })).outerHTML : ""; };
const field = async (js, v) => { await t.ev(`(() => { const e = ${js}; e.focus(); e.select?.(); })()`);
  await t.P("Input.insertText", { text: v }); await t.ev(`${js}.blur()`); await sleep(350); };
const content = (id) => t.ev(`all[${JSON.stringify(id)}].at(-1).content`), count = (id) => t.ev(`all[${JSON.stringify(id)}].length`);
const start = async (id) => {
  await t.ev(`setId(${JSON.stringify(id)})`); await sleep(150);
  await until(`!!${q("art-edit-b")}`); await tap(q("art-edit-b"));
  if (!await until(`!!${q("art-edit")}`)) throw new Error("không mở được chỉnh: " + id);
  await until(`!document.querySelector(".pv-frame[data-wait]") && !!document.querySelector(".pv-frame, .ae-doc")`);
  await sleep(300);
};
const save = async () => { await tap(q("ae-save")); await until(`!${q("art-edit")}`); };
const texts = '.vx [aria-label="Nội dung"] textarea';
const shot = (n) => (process.env.SHOTS ? t.shot(n) : null);
try {
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: B });
  await until(`!!${q("art-edit-b")}`, 30000);

  console.log("— trang web");
  await start("trang");
  await press("#t");
  ok(await until(`!!document.querySelector('${texts}')`), "bấm vào tiêu đề: khung chỉnh mở đúng phần đó");
  await shot("html-1440");
  await field(`document.querySelector('${texts}')`, "Quán Mây");
  ok(await until(`!${q("ae-undo")}.disabled`), "đã có việc để hoàn tác");
  await press(".the");
  await field(`document.querySelector('.vx-hex[data-prop="background-color"]')`, "#ffe8cc");
  await tap(q("ae-undo")); await sleep(500);
  ok(await t.ev(`!${q("ae-redo")}.disabled`), "hoàn tác được, làm lại được");
  await tap(q("ae-redo")); await sleep(500);
  ok(await count("trang") === 1, "chưa bấm Lưu thì chưa có phiên bản mới");
  await save();
  ok(await count("trang") === 2 && await content("trang") === PAGE.replace("Quán cà phê</h1>", "Quán Mây</h1>")
    .replace('<div class="the"><b>Cà phê sữa', '<div class="the" style="background-color: #ffe8cc"><b>Cà phê sữa'),
    "một lần chỉnh là một phiên bản, chỉ đúng hai chỗ đó đổi, thẻ cùng lớp không đổi theo", await content("trang"));

  console.log("— ảnh");
  await start("trang");
  await press("#anh");
  ok(await t.ev(`document.querySelector('.vx [data-attr="src"]')?.value`) === "https://image.synchro.invalid/anhquan01.png",
    "ô địa chỉ hiện địa chỉ trong mã, không phải ảnh nhúng", await t.ev(`document.querySelector('.vx [data-attr="src"]')?.value.slice(0, 80)`));
  fs.writeFileSync(path.join(bundle.dir, "moi.png"), PNG);
  await t.P("Page.setInterceptFileChooserDialog", { enabled: true });
  const chosen = new Promise((y) => t.on("Page.fileChooserOpened", (p) => y(p.backendNodeId)));
  await tap(`[...document.querySelectorAll('.vx [aria-label="Ảnh"] button')].at(-1)`);
  await t.P("DOM.setFileInputFiles", { files: [path.join(bundle.dir, "moi.png")], backendNodeId: await chosen });
  await until(`!${q("ae-undo")}.disabled`);
  ok(ups.length === 1 && ups[0].equals(PNG), "ảnh chọn từ máy được giữ ở máy chủ", ups.length);
  ok(/src="data:image\/png/.test(await htmlOf("#anh")), "ảnh mới hiện ngay trên trang", (await htmlOf("#anh")).slice(0, 200));
  await save();
  ok((await content("trang")).includes('src="https://image.synchro.invalid/anhmoi0001.png" alt="Quán"'), "mã giữ địa chỉ ảnh, không nhúng dữ liệu");

  console.log("— bộ slide");
  await start("slide");
  const deck = await content("slide");
  ok(await until(`!!${q("ae-next")}`), "thấy số slide");
  await tap(q("ae-next")); await sleep(400);
  const sel = "section:nth-of-type(2) h2, section:nth-of-type(2) h1, section:nth-of-type(2) p";
  await press(sel);
  const old = await t.ev(`document.querySelector('${texts}').value`);
  await field(`document.querySelector('${texts}')`, "Chữ mới trên slide");
  await shot("deck-1440");
  await save();
  ok(old && await content("slide") === deck.replace(old, "Chữ mới trên slide"), "sửa chữ ở slide 2, mã quanh nó y nguyên", { old });

  console.log("— hình SVG, ứng dụng React");
  await start("hinh");
  await press("text");
  await field(`document.querySelector('${texts}')`, "Tạm biệt");
  await save();
  ok(await content("hinh") === ARTS.hinh.content.replace("Xin chào", "Tạm biệt"), "SVG", await content("hinh"));
  await start("app");
  await press("h1");
  await field(`document.querySelector('${texts}')`, "Đếm nhanh");
  await save();
  ok(await content("app") === ARTS.app.content.replace("Đếm số", "Đếm nhanh"), "React: tìm đúng chữ trong JSX", await content("app"));

  console.log("— tài liệu");
  await start("bai");
  await tap(`document.querySelectorAll('[data-testid="ae-block"]')[1]`);
  ok(await t.ev(`${q("ae-text")}.value`) === "Đoạn mở đầu của **tài liệu**.", "bấm vào đoạn: thấy đúng chữ gốc của đoạn");
  await shot("doc-1440");
  await field(q("ae-text"), "Đoạn mở đầu đã sửa.");
  await tap(q("ae-add"));
  await field(q("ae-text"), "Đoạn thêm ở cuối.");
  await tap(q("ae-undo")); await tap(q("ae-redo"));
  await save();
  ok(await content("bai") === `${ARTS.bai.content.replace("Đoạn mở đầu của **tài liệu**.", "Đoạn mở đầu đã sửa.")}\n\nĐoạn thêm ở cuối.`,
    "sửa một đoạn, thêm một đoạn, phần khác y nguyên", await content("bai"));

  console.log("— không mất, không đè");
  await start("trang");
  await press("#t");
  await field(`document.querySelector('${texts}')`, "Quán Gió");
  const had = await count("trang");
  await t.ev("setOpen(false)"); await sleep(200);
  ok(await count("trang") === had + 1 && (await content("trang")).includes("Quán Gió"), "đóng khung khi chưa lưu: vẫn được lưu");
  await t.ev("setOpen(true)");
  await start("trang");
  await press("#t");
  await field(`document.querySelector('${texts}')`, "Quán Nắng");
  await t.ev("setBusy(true)"); await sleep(100);
  ok(await t.ev(`${q("ae-save")}.disabled`), "câu trả lời đang chạy: chưa lưu được");
  // Model vừa sửa chỗ khác của cùng artifact.
  await t.ev(`add("trang", '<artifact identifier="trang" mode="patch">\\n<<<<<<< SEARCH\\n<p>Mở cửa từ 7 giờ.</p>\\n=======\\n<p>Mở cửa cả ngày.</p>\\n>>>>>>> REPLACE\\n</artifact>')`);
  await sleep(600);
  await t.ev("setBusy(false)"); await sleep(100);
  await save();
  const both = await content("trang");
  ok(both.includes("Quán Nắng</h1>") && both.includes("Mở cửa cả ngày."), "model sửa chỗ khác trong lúc đó: giữ cả hai", both);
  await start("trang");
  await press("#t");
  await field(`document.querySelector('${texts}')`, "Sẽ bỏ");
  const n = await count("trang");
  await tap(q("ae-drop")); await until(`!${q("art-edit")}`);
  ok(await count("trang") === n && !(await content("trang")).includes("Sẽ bỏ"), "Bỏ thay đổi: không có phiên bản mới");

  console.log("— nhờ model");
  await start("trang");
  await press(".the b");
  await field(`document.querySelector('${texts}')`, "Cà phê muối");
  await field(`document.querySelector(".vx-ask textarea")`, "làm phần này nổi bật hơn");
  await tap(`document.querySelector(".vx-send")`); await sleep(300);
  const asked = await t.ev("asked.at(-1)");
  ok(asked?.includes('identifier="trang"') && asked.includes("<point_edit>") && asked.includes("làm phần này nổi bật hơn")
    && asked.includes("Cà phê muối"), "câu nhờ nói rõ artifact nào, phần tử nào", asked);
  ok((await content("trang")).includes("Cà phê muối"), "phần vừa chỉnh được lưu trước khi nhờ");

  console.log("— điện thoại, nền tối");
  await t.size(390, 844);
  await t.ev(`document.documentElement.dataset.theme = "dark"`);
  await start("trang");
  await press("#t");
  await sleep(200);
  ok(await t.ev(`(() => { const s = document.querySelector(".ae-side").getBoundingClientRect(), r = document.querySelector(".ae-room").getBoundingClientRect();
    return s.top >= r.bottom - 1 && s.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth; })()`), "khung chỉnh nằm dưới trang, không tràn ngang");
  await shot("html-390-dark");
  await tap(q("ae-drop"));
  await start("bai");
  await shot("doc-390-dark");
  await t.size(1024, 800);
  await start("slide").catch(() => {});
  await press("section:nth-of-type(1) h1, section:nth-of-type(1) h2");
  await shot("deck-1024-dark");
  ok(!t.logs.some((l) => /TypeError|ReferenceError/.test(l)), "không có lỗi trong trang", t.logs.slice(-4));
} catch (e) { fail++; console.log("  ✗ dừng giữa chừng:", e.message); await shot("dung"); }
await t.close?.();
server.close(); bundle.remove();
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
