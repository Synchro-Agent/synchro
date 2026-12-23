// Cửa sổ Chrome rất rộng (3440, 5120 px): ảnh chụp gửi cho model được thu nhỏ, và tọa độ model đọc trên ảnh đó vẫn
// trúng đúng chỗ trên trang; người xem dùng màn hình Retina (khung xem đặt tỉ lệ 2) và trang đang phóng to, thu nhỏ
// (Ctrl +/-) cũng vậy. Máy chủ
// (server/browsertools.ts) và mã thao tác (workspace/browser-act.mjs) đều là mã thật, chạy trên Chrome ẩn; chỉ cầu nối
// ở giữa là do bài thử đóng vai. Chạy tay: node tests/api/wide-shot.test.mjs
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { CDP } from "../../workspace/browser-core.mjs";
import { createActor } from "../../workspace/browser-act.mjs";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-wide-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "wide-shot-key";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const PAGE = `<!doctype html><title>Trang rộng</title><style>body{margin:0;height:4000px}
#t{position:absolute;left:85%;top:60vh;width:40px;height:40px;background:#c00}
#box{position:absolute;left:70%;top:100px;width:300px;height:300px;overflow:auto;background:#eee}
#box i{display:block;height:3000px}
</style><div id=t></div><div id=box><i></i></div><script>window.ev=[];
for(const k of["mousemove","mousedown","mouseup","click"])
addEventListener(k,(e)=>ev.push([k,e.clientX,e.clientY]))</script>`;
const port = 9700 + (process.pid % 90);
let actor;
const server = http.createServer((q, r) => {
  let b = "";
  q.on("data", (c) => (b += c));
  q.on("end", async () => {
    if (q.url === "/page") { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return r.end(PAGE); }
    if (q.url !== "/ext") { r.writeHead(404); return r.end(); }
    const j = JSON.parse(b || "{}");
    const out = await actor.tool("u", j.a).catch((e) => ({ error: e.message }));
    r.writeHead(200, { "content-type": "application/json" });
    r.end(JSON.stringify(out));
  });
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
process.env.WS_AGENT_URL = B;
process.env.WS_AGENT_SECRET = "x".repeat(40);
const { browsertools: T, outputs: O } = await loadTs(["browsertools", "outputs"]);

// screen: mật độ thật của màn hình. d: tỉ lệ trang thấy (khung xem của Synchro đặt giả lập trên màn hình mật độ 1).
// zoom: mức phóng trang thật của Chrome (lưu trong hồ sơ, bậc 1,2 lần). Cỡ 0: để nguyên cửa sổ, không giả lập.
async function lab(screen, sizes, zoom = 1) {
  const t = await openChrome({ port, name: `wide-${process.pid}-${screen}-${zoom}`,
    args: [`--force-device-scale-factor=${screen}`],
    prefs: { partition: { default_zoom_level: { x: Math.log(zoom) / Math.log(1.2) } } } });
  let cdp;
  try {
    await t.P("Page.navigate", { url: `${B}/page` });
    await t.until("!!window.ev", 8000);
    const tabs = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    const tab = tabs.find((x) => x.url.endsWith("/page"));
    cdp = await CDP.open(tab.webSocketDebuggerUrl);
    const state = {};
    actor = createActor({ state: () => state, ready: async () => tab,
      pages: async () => [{ id: tab.id, url: tab.url, title: tab.title }],
      switched: async () => {}, session: async () => cdp });
    state.tab = tab.id;
    await actor.prepare("u", cdp);

    for (const [ew, eh, d] of sizes) {
      if (ew) await t.P("Emulation.setDeviceMetricsOverride",
        { width: ew, height: eh, deviceScaleFactor: d, mobile: false });
      await sleep(200);
      const [w, h, dpr] = await t.ev("[innerWidth, innerHeight, devicePixelRatio]");
      const what = `${w}×${h} tỉ lệ ${+dpr.toFixed(2)}, màn hình ${screen}x`
        + (zoom === 1 ? "" : `, phóng ${zoom * 100}%`);
      if (zoom !== 1) ok(Math.abs(dpr - (d || screen) * zoom) < 0.02, `${what}: Chrome phóng trang thật`, dpr);
      await t.ev("scrollTo(0, 0); document.getElementById('box').scrollTop = 0");
      await sleep(200);
      const ctx = { def: "user", scope: "chat:1", surface: "web" };
      const run = (name, input) => T.runBrowserTool("u1", name, input, ctx);
      const shot = await run("browser_screenshot", {});
      const size = shot.image && O.imageSize(Buffer.from(shot.image, "base64"));
      const big = Math.max(w, h) > 2576;
      ok(size && Math.abs(Math.max(size.w, size.h) - (big ? 2576 : Math.max(w, h))) <= (zoom === 1 ? 0 : 2),
        `${what}: ảnh đúng cỡ khung nhìn, không quá 2576 px`,
        [size, shot.content]);
      if (!size) continue;
      ok(/thu nhỏ/.test(shot.content) === big, `${what}: chỉ báo thu nhỏ khi có thu nhỏ`, shot.content);
      // Chỗ của một điểm trên ảnh, như model nhìn thấy: theo tỉ lệ khung ảnh, không dùng số nào của mã đang thử.
      const seen = async (sel) => {
        const [x, y] = await t.ev(`(() => { const r = document.querySelector("${sel}").getBoundingClientRect();
          return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight]; })()`);
        return { x: Math.round(x * size.w), y: Math.round(y * size.h) };
      };
      const at = async (sel) => t.ev(`(() => { const r = document.querySelector("${sel}").getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      const last = (kind) => t.ev(`ev.filter((e) => e[0] === "${kind}").at(-1)`);
      const near = (e, [x, y]) => !!e && Math.abs(e[1] - x) <= 3 && Math.abs(e[2] - y) <= 3;
      const clear = () => t.ev("ev.length = 0");
      const p = await seen("#t"), real = await at("#t"), boxAt = await seen("#box"), boxReal = await at("#box");
      await clear();
      let r = await run("browser_click", p);
      ok(near(await last("click"), real), `${what}: bấm trúng`, [p, real, await last("click"), r.content]);
      await clear();
      // Con trỏ còn ở đúng chỗ vừa bấm thì Chrome không báo di chuột nữa: đưa ra chỗ khác trước.
      await t.hover(5, 5);
      await clear();
      r = await run("browser_hover", p);
      ok(near(await last("mousemove"), real), `${what}: rê chuột trúng`, [await last("mousemove"), r.content]);
      await clear();
      r = await run("browser_drag", { x: p.x, y: p.y, to_x: boxAt.x, to_y: boxAt.y });
      ok(near(await last("mousedown"), real) && near(await last("mouseup"), boxReal), `${what}: kéo thả đúng hai đầu`,
        [await last("mousedown"), await last("mouseup"), r.content]);
      r = await run("browser_scroll", { ...boxAt, dy: 400 });
      const down = await t.ev("document.getElementById('box').scrollTop");
      ok(down > 0, `${what}: cuộn đúng khung dưới con trỏ`, r.content);
      await clear();
      r = await run("browser_batch", { actions: [{ action: "hover", ...boxAt },
        { action: "click", x: String(p.x), y: String(p.y) }] });
      ok(near(await last("click"), real) && near(await t.ev(`ev.find((e) => e[0] === "mousemove")`), boxReal),
        `${what}: trong lô cũng trúng`, [await last("click"), r.content]);
      // Chụp lần nữa: số đo nhớ từ lần trước không được làm ảnh sau đổi tỉ lệ.
      await clear();
      const next = await run("browser_screenshot", {});
      const size2 = next.image && O.imageSize(Buffer.from(next.image, "base64"));
      await run("browser_click", p);
      ok(size2?.w === size.w && size2?.h === size.h && near(await last("click"), real),
        `${what}: ảnh thứ hai cùng cỡ, vẫn bấm trúng`, [size, size2, await last("click")]);
      // Lượt mới chưa chụp ảnh nào: tọa độ là của trang, không chia theo ảnh của lượt trước.
      await clear();
      await T.runBrowserTool("u1", "browser_click", { x: Math.round(real[0]), y: Math.round(real[1]) },
        { def: "user", scope: "chat:2", surface: "web" });
      ok(near(await last("click"), real), `${what}: chưa chụp ảnh thì dùng thẳng tọa độ trang`, await last("click"));
    }
  } catch (e) {
    fail++;
    console.log("  ✗", e.stack);
  } finally {
    cdp?.close();
    t.close();
    await sleep(500);
  }
}
await lab(1, [[1440, 900, 1], [1440, 900, 2], [3440, 1440, 1], [3440, 1440, 2], [5120, 1440, 1], [1200, 3000, 1]]);
await lab(2, [[1440, 900, 2], [3440, 1440, 2], [5120, 1440, 2]]);
for (const z of [0.8, 0.9, 1.25, 1.5]) await lab(1, [[0], [1440, 900, 2]], z);
for (const z of [0.8, 1.25]) await lab(2, [[0]], z);
server.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
