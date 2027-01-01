// Trình phát âm thanh thật (ui/audioplayer.tsx) trong Chrome ẩn, không cần máy chủ Synchro:
// - Tệp 404 hay không phải âm thanh: nói "Không phát được bản này", nút Phát tắt, không còn đồng hồ 0:00 / 0:00.
// - Chưa biết độ dài: hiện --:--, không hiện 0:00.
// - Bản ghi webm không có thời lượng: ra đúng độ dài, dạng sóng chạy theo khi phát.
// - Tua bằng bấm, kéo, phím; ở điện thoại chạm và kéo ngang thì tua, vuốt dọc thì cuộn trang.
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
import { AudioPlayer } from "./ui/audioplayer";
import { I18n } from "./ui/i18n";
function App() {
  const [list, set] = useState([]);
  useEffect(() => { window.show = set; }, []);
  return <div style={{ display: "grid", gap: 12, padding: 16, minHeight: "200vh", alignContent: "start" }}>
    {list.map((x) => <div key={x.id} id={x.id}><AudioPlayer src={x.src} title={x.title} dl={x.src} /></div>)}
  </div>;
}
createRoot(document.getElementById("app")).render(<><App /><I18n /></>);
`);
// WAV 6 giây: một phần ba to, một phần ba rất nhỏ, một phần ba to. Dạng sóng phải theo đúng như vậy.
const wav = (() => {
  const rate = 8000, n = rate * 6, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.round(Math.sin(i / 6) * (i >= n / 3 && i < n * 2 / 3 ? 0.03 : 0.8) * 32000), 44 + i * 2);
  }
  return b;
})();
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
  if (u.pathname === "/sau-giay.wav") { // không trả từng khoảng thì trình duyệt không tua được
    const from = Number(/bytes=(\d+)/.exec(q.headers.range ?? "")?.[1] ?? 0);
    w.writeHead(206, { "content-type": "audio/wav", "accept-ranges": "bytes",
      "content-range": `bytes ${from}-${wav.length - 1}/${wav.length}` });
    return w.end(wav.subarray(from));
  }
  if (u.pathname === "/hong.mp3") return send(200, "audio/mpeg", "đây không phải âm thanh");
  if (u.pathname !== "/") return send(404, "application/json", `{"error":"không có"}`);
  send(200, "text/html; charset=utf-8", `<!doctype html><html lang="vi" data-theme="light"><head>` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head>` +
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
  await t.shot("webm");

  console.log("4. Dạng sóng theo tiếng thật; tua bằng bấm, kéo, phím");
  await show([{ id: "sau", src: "/sau-giay.wav", title: "Sáu giây" }]);
  const st = () => t.ev(`(() => { const w = document.querySelector("#sau .aud-wave"), b = w.getBoundingClientRect();
    const is = [...w.querySelectorAll(".aud-wave-row:not(.on) i")], on = w.querySelector(".aud-wave-row.on");
    return { now: Number(w.getAttribute("aria-valuenow")), max: Number(w.getAttribute("aria-valuemax")),
      played: 100 - Number(/ ([\\d.]+)%/.exec(on.style.clipPath)?.[1] ?? 100), h: is.map((i) => parseFloat(i.style.height)),
      gap: [is[0].getBoundingClientRect().left - b.left, b.right - is.at(-1).getBoundingClientRect().right],
      x: b.x, y: b.y + b.height / 2, w: b.width, top: scrollY,
      clock: document.querySelector("#sau .aud-time").getBoundingClientRect().left - b.right }; })()`);
  await t.until(`(() => { const h = [...document.querySelectorAll("#sau .aud-wave-row:not(.on) i")]
    .map((i) => parseFloat(i.style.height)); return Math.max(...h) - Math.min(...h) > 20; })()`);
  let a = await st();
  const mid = a.h.slice(Math.ceil(a.h.length / 3) + 2, Math.floor(a.h.length * 2 / 3) - 2);
  const loud = a.h.slice(2, Math.floor(a.h.length / 3) - 2), mean = (l) => l.reduce((x, y) => x + y, 0) / l.length;
  ok(mean(mid) < mean(loud) / 2, "đoạn nhỏ tiếng có vạch thấp", [mean(mid), mean(loud)]);
  ok(a.gap.every((g) => g <= 1), "vạch trải hết thanh tua", a.gap);
  await t.click(a.x + a.w / 2, a.y);
  a = await st();
  ok(Math.abs(a.now - 3) < 0.3 && Math.abs(a.played - 50) < 6, "bấm giữa: tua tới giữa, vệt tô theo", [a.now, a.played]);
  const mouse = (type, f) => t.P("Input.dispatchMouseEvent", { type, x: a.x + a.w * f, y: a.y, button: "left",
    buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  await mouse("mousePressed", 0.2);
  for (const f of [0.4, 0.6, 0.8]) await mouse("mouseMoved", f);
  await mouse("mouseReleased", 0.8);
  ok(Math.abs((await st()).now - 4.8) < 0.3, "kéo: tua theo tay", (await st()).now);
  const keyed = [];
  for (const [k, code] of [["Home", 36], ["ArrowRight", 39], ["End", 35]]) {
    await t.ev(`document.querySelector("#sau .aud-wave").focus()`);
    await t.key(k, k, code);
    keyed.push((await st()).now);
  }
  ok(keyed[0] === 0 && keyed[1] > 0.3 && keyed[1] < 1.1 && Math.abs(keyed[2] - 6) < 0.15, "phím Home, →, End", keyed);
  await t.size(390, 500, true);
  await t.P("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await t.key("Home", "Home", 36);
  a = await st();
  ok(a.clock >= 8, "điện thoại: dạng sóng không chạm đồng hồ", a.clock);
  await t.P("Input.synthesizeScrollGesture", { x: a.x + a.w * 0.6, y: a.y, yDistance: -200, xDistance: 0,
    gestureSourceType: "touch", speed: 800, preventFling: true });
  const down = await st();
  ok(down.top - a.top > 60 && down.now === a.now, "vuốt dọc trên dạng sóng: cuộn trang, không tua", [down.top, down.now]);
  await t.ev("scrollTo(0, 0)");
  await t.P("Input.synthesizeTapGesture", { x: a.x + a.w / 4, y: a.y, gestureSourceType: "touch" });
  ok(await t.until(`Math.abs(Number(document.querySelector("#sau .aud-wave").getAttribute("aria-valuenow")) - 1.5) < .3`,
    3000), "chạm nhẹ: tua tới chỗ chạm", (await st()).now);
  const finger = (type, f) => t.P("Input.dispatchTouchEvent", { type,
    touchPoints: f ? [{ x: a.x + a.w * f, y: a.y, id: 1 }] : [] });
  await finger("touchStart", 0.3);
  for (const f of [0.4, 0.55, 0.7, 0.85]) await finger("touchMove", f);
  await finger("touchEnd");
  ok(await t.until(`Math.abs(Number(document.querySelector("#sau .aud-wave").getAttribute("aria-valuenow")) - 5.1) < .3`,
    3000), "kéo ngang bằng ngón tay: tua theo", (await st()).now);
  await t.P("Emulation.setTouchEmulationEnabled", { enabled: false });
  await t.size(900, 420);

  console.log("5. Tiếng Anh");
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
