// Trình phát âm thanh thật (ui/audioplayer.tsx, trình phát đáy trang Speech) trong Chrome ẩn, không cần máy chủ Synchro:
// - Tệp 404 hay không phải âm thanh: nói "Không phát được bản này", nút Phát tắt, không còn đồng hồ 0:00 / 0:00.
// - Chưa biết độ dài: hiện --:--, không hiện 0:00.
// - Bản ghi webm không có thời lượng: ra đúng độ dài, dạng sóng chạy theo khi phát.
// Mọi chỗ chờ đều chờ đúng điều kiện, không theo giờ đồng hồ: máy bận thì chậm hơn chứ không đổi kết quả.
// Chạy tay: node tests/ui/audio-states.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome } from "../lib/cdp.mjs";
import { CSS } from "../lib/homepage.mjs";
import { bundleUi } from "../lib/uibundle.mjs";
import { waitFor } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { Dock, Player } from "./ui/speech/parts";
import { I18n } from "./ui/i18n";
function App() {
  const [list, set] = useState([]);
  useEffect(() => { window.show = set; }, []);
  return <div style={{ display: "grid", gap: 12, padding: 16 }}>
    {list.map((x) => <div key={x.id} id={x.id}><Player src={x.src} title={x.title} dl={x.src} /></div>)}
    <Dock />
  </div>;
}
createRoot(document.getElementById("app")).render(<><App /><I18n /></>);
`);
const css = CSS + fs.readFileSync("ui/styles/speech.css", "utf8");
// Yêu cầu tới /slow chờ bài kiểm cho đi tiếp: trạng thái chưa biết độ dài đứng yên để đọc.
const held = [];
const server = http.createServer((q, w) => {
  const u = new URL(q.url, "http://x");
  const send = (code, type, b) => { w.writeHead(code, { "content-type": type }); w.end(b); };
  if (u.pathname === "/slow") { held.push(w); return; }
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (/^\/fonts\/[\w.-]+$/.test(u.pathname) && fs.existsSync(`public${u.pathname}`)) {
    return send(200, "font/woff2", fs.readFileSync(`public${u.pathname}`));
  }
  if (u.pathname === "/hong.mp3") return send(200, "audio/mpeg", "đây không phải âm thanh");
  if (u.pathname !== "/") return send(404, "application/json", `{"error":"không có"}`);
  send(200, "text/html; charset=utf-8", `<!doctype html><html lang="vi" data-theme="light"><head>` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head>` +
    `<body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const base = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9743), name: "audio-states",
  shots: process.env.SHOTS, args: ["--autoplay-policy=no-user-gesture-required"] });
const s = JSON.stringify;
const open = async (lang) => {
  await t.P("Page.addScriptToEvaluateOnNewDocument", {
    source: `try { localStorage.setItem("p:uilang", ${s(s(lang))}) } catch {}`,
  });
  await t.P("Page.navigate", { url: `${base}/?${lang}` });
  // React dựng xong mới có window.show, và phải là của trang mới chứ không phải trang vừa rời.
  await t.until(`location.search === "?${lang}" && typeof window.show === "function"`);
};
const show = (list) => t.ev(`window.show(${s(list)}); 1`);
const card = (id) => t.ev(`(() => { const p = document.querySelector("#${id} .aud-player");
  return { text: p.innerText, off: p.querySelector(".aud-btn").disabled, over: p.scrollWidth - p.clientWidth,
    wave: !!p.querySelector(".aud-wave"), time: p.querySelector(".aud-time")?.textContent ?? null }; })()`);

try {
  await open("vi");
  await t.size(900, 420);
  console.log("1. Tệp không phát được");
  await show([{ id: "mat", src: "/khong-co.mp3", title: "Bản đã xóa" }, { id: "hong", src: "/hong.mp3", title: "Tệp hỏng" }]);
  for (const [id, what] of [["mat", "404"], ["hong", "không phải âm thanh"]]) {
    ok(await t.until(`document.querySelector("#${id}").innerText.includes("Không phát được bản này")`), `${what}: nói rõ`);
    const c = await card(id);
    ok(c.off && !c.wave && c.time === null, `${what}: nút Phát tắt, không còn đồng hồ và thanh tua`, c);
  }
  await t.shot("loi-sang");
  await t.ev(`document.documentElement.dataset.theme = "dark"; 1`);
  await t.shot("loi-toi");
  await t.ev(`document.documentElement.dataset.theme = "light"; 1`);
  await t.size(390, 420, true);
  ok((await card("mat")).over <= 0, "điện thoại 390px: không tràn", await card("mat"));
  await t.shot("loi-390");
  await t.size(900, 420);

  console.log("2. Chưa biết độ dài, rồi tải lại được");
  await show([{ id: "cho", src: "/slow", title: "Đang tải" }]);
  await t.until(`!!document.querySelector("#cho .aud-time")`);
  // Yêu cầu đã tới máy chủ mà chưa có trả lời: trạng thái này đứng yên tới hết bài.
  await waitFor(() => held.length);
  const wait = await card("cho");
  ok(wait.time === "0:00 / --:--" && !wait.off, "hiện gạch thay cho độ dài", wait);
  await t.shot("cho");

  console.log("3. Bản ghi webm không có thời lượng");
  await t.ev(`(async () => {
    const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination();
    o.connect(g); g.connect(d); o.start();
    g.gain.setValueAtTime(0.8, c.currentTime); g.gain.setValueAtTime(0.02, c.currentTime + 1);
    const r = new MediaRecorder(d.stream, { mimeType: "audio/webm;codecs=opus" }), parts = [];
    r.ondataavailable = (e) => parts.push(e.data);
    const from = c.currentTime;
    r.start(100); while (c.currentTime - from < 3) await new Promise((y) => setTimeout(y, 50));
    await new Promise((y) => { r.onstop = y; r.stop(); });
    const blob = new Blob(parts, { type: "audio/webm" });
    window.rec = URL.createObjectURL(blob);
    window.len = (await c.decodeAudioData(await blob.arrayBuffer())).duration;
    const a = new Audio(window.rec); await new Promise((y) => { a.onloadedmetadata = y; });
    window.meta = String(a.duration);
  })()`);
  ok(/Infinity|NaN/.test(await t.ev("window.meta")), "bản ghi không có thời lượng ở metadata", await t.ev("window.meta"));
  // Cùng một thẻ, đổi từ tệp không tải được sang bản ghi: hết lời báo lỗi, phát được.
  await show([{ id: "ghi", src: "/khong-co.mp3", title: "Bản ghi" }]);
  await t.until(`!!document.querySelector("#ghi .aud-bad")`);
  await show([{ id: "ghi", src: await t.ev("window.rec"), title: "Bản ghi" }]);
  // Máy bận thì bản ghi dài ngắn khác nhau: so với độ dài thật của chính nó.
  const total = (sel) => `Math.abs(Number(/ 0:(\\d+,\\d)$/.exec(document.querySelector("${sel}")?.textContent)?.[1]
    .replace(",", ".")) - window.len) < 0.3`;
  ok(await t.until(total("#ghi .aud-time")), "ra đúng độ dài của bản ghi", [await card("ghi"), await t.ev("window.len")]);
  ok(await t.until(`new Set([...document.querySelectorAll("#ghi .aud-wave-row:first-child i")]
    .map((i) => i.style.height)).size > 3`), "dạng sóng vẽ từ âm thanh thật");
  const clip = `document.querySelector("#ghi .aud-wave-row.on").style.clipPath`;
  // Bản ghi chỉ dài vài giây, phát xong là đồng hồ và vệt về 0. Hỏi từ ngoài vào mà thưa thì lỡ mất cả lần phát, nên
  // trang tự ghi lại mọi lần đổi.
  await t.ev(`(() => {
    window.seen = [];
    new MutationObserver(() => window.seen.push([${clip}, document.querySelector("#ghi .aud-time").textContent]))
      .observe(document.querySelector("#ghi"), { subtree: true, childList: true, characterData: true, attributes: true });
    window.from = ${clip};
    document.querySelector("#ghi .aud-btn").click();
  })()`);
  ok(await t.until(`window.seen.some(([c]) => c !== window.from) && window.seen.some(([, x]) => /^0:0[1-9]/.test(x))`),
    "phát: vệt tiến độ và đồng hồ chạy", await t.ev("window.seen.slice(-5)"));
  ok(await t.until(total(".sp-dock .aud-time")), "trình phát ở đáy trang có cùng độ dài",
    await t.ev(`document.querySelector(".sp-dock")?.innerText`));
  await t.shot("webm");

  console.log("4. Tiếng Anh");
  await open("en");
  await show([{ id: "mat", src: "/khong-co.mp3", title: "x" }]);
  ok(await t.until(`document.querySelector("#mat").innerText.includes("This clip can't be played")`),
    "lời báo có bản tiếng Anh", await card("mat"));
  ok(!t.logs.length, "trang không có lỗi script", t.logs);
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally {
  t.close();
  held.forEach((w) => w.destroy());
  server.closeAllConnections();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
