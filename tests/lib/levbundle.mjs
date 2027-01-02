// Một mảng của Levitate (thành phần thật) trên trang trắng có đúng CSS của trang /code và của Prism, không cần máy chủ:
// đóng gói bằng webpack, mở trong Chrome ẩn, còn các API do bài thử đóng vai. Màu của Levitate do Prism đặt lúc chạy; ở
// đây không chạy Prism nên đặt sẵn một bộ sáng và một bộ tối, phần còn lại theo hosttheme.ts như trang thật.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "./cdp.mjs";
import { bundleUi } from "./uibundle.mjs";

export { sleep };
const read = (list) => list.map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const COLORS = `html{--background:#fff;--foreground:#1f2328;--card:#fff;--border:#e5e7eb;--secondary:#f2f3f5;
  --secondary-foreground:#40464d;--muted-foreground:#656d76;--primary:#2563c9;--primary-foreground:#fff;--popover:#fff;
  --success:#1a7f37;--warning:#9a6700;--destructive:#c62828}
html[data-theme="dark"]{--background:#101010;--foreground:#ddd;--card:#191919;--border:#2a2a2a;--secondary:#232323;
  --secondary-foreground:#bbb;--muted-foreground:#8c8c8c;--primary:#7aa7ff;--primary-foreground:#0d1526;--popover:#1b1b1b;
  --success:#4ac26b;--warning:#d4a72c;--destructive:#ff6b6b}
body{background:var(--background);color:var(--foreground);margin:0}`;

/**
 * entry: mã vào (nhập từ "./ui/…"), vẽ vào #app. api(phương thức, URL, thân, thân thô): trả đối tượng JSON,
 * [mã, đối tượng], undefined ({}), hay một Response thật để gửi nguyên (trang trong khung, tệp).
 * css: thêm tệp của adapter (tên) hay tệp khác (đường dẫn).
 * Trả về t (Chrome), ev, ok, end; got là các yêu cầu API trang đã gửi.
 */
export async function openLev(entry, { port, api = () => undefined, name = "lev", css = [], args = [] }) {
  const bundle = await bundleUi(`import { applyHostTheme } from "./ui/codespace/hosttheme";
    Object.assign(window, { applyHostTheme });${entry}`), got = [], n = { pass: 0, fail: 0 };
  const style = read(["app/_shell/tokens.css", "app/_shell/globals.css",
    ...["type", "structure", "frame", "powers", ...css]
      .map((f) => (f.includes("/") ? f : `public/code-space/adapter/${f}.css`)),
    "vendor/obsidian-prism/style.css"]) + COLORS;
  const srv = http.createServer(async (q, r) => {
    const u = new URL(q.url, "http://x");
    const file = u.pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(u.pathname))
      : /^\/(code-space\/)?fonts\/[\w.-]+$/.test(u.pathname) ? path.join("public", u.pathname)
        : /^\/vendor\/[\w.-]+$/.test(u.pathname) ? path.join("public", u.pathname) : null;
    if (file && fs.existsSync(file)) {
      r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2" });
      return r.end(fs.readFileSync(file));
    }
    if (u.pathname.startsWith("/api/")) {
      const parts = [];
      for await (const c of q) parts.push(c);
      const raw = Buffer.concat(parts);
      let body = null;
      try { body = JSON.parse(raw); } catch { /* yêu cầu không có thân JSON */ }
      got.push({ method: q.method, url: u.pathname + u.search, body });
      const a = await api(q.method, u, body, raw) ?? {};
      if (a instanceof Response) {
        r.writeHead(a.status, Object.fromEntries(a.headers));
        // Gửi từng phần ngay khi có: luồng của một lượt mở suốt lúc agent làm.
        if (a.body) for await (const c of a.body) r.write(c);
        return r.end();
      }
      const [code, out] = Array.isArray(a) && typeof a[0] === "number" ? a : [200, a];
      r.writeHead(code, { "content-type": "application/json" });
      return r.end(JSON.stringify(out));
    }
    r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    r.end(`<!doctype html><html lang="vi" data-theme="light" data-code-space data-ag-cs-style=""><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/code-space/fonts/fonts.css"><style>${style}</style>
<body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  });
  await new Promise((y) => srv.listen(0, "127.0.0.1", y));
  const t = await openChrome({ port: Number(process.env.CDP_PORT ?? port), name: `${name}-${process.pid}`,
    shots: process.env.SHOTS, args });
  // Bài thử hỏng giữa chừng cũng phải tắt Chrome: cái còn sót giữ cổng, và lần chạy sau sẽ gắn nhầm vào nó.
  process.once("exit", () => t.close());
  const ev = (js) => t.ev(js);
  const until = async (js, ms = 8000) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(60)) if (await ev(js)) return true;
    return false;
  };
  const ok = (c, what, x) => {
    c ? n.pass++ : n.fail++;
    console.log(c ? "  ✓" : "  ✗", what, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
  };
  // Prism tự ghi hai dấu này khi chạy; thiếu chúng thì thẻ của Prism luôn mang màu tối. world: bảng màu của Prism.
  const theme = (v, world = "obsidian") => ev(`localStorage.setItem("theme", "${v}");
    window.applyHostTheme("${v}"); document.documentElement.dataset.theme = "${v}";
    Object.assign(document.documentElement.dataset, { agCsTheme: "${v}", agCsPalette: "${world}" })`);
  const open = async () => {
    await t.P("Page.navigate", { url: `http://127.0.0.1:${srv.address().port}/code` });
    if (!await until("!!window.ready", 30000)) throw new Error("trang không dựng được: " + t.logs.join(" | "));
    await theme("light");
  };
  await open();
  const end = async () => {
    await t.close?.();
    bundle.remove();
    console.log(`${n.pass} đạt, ${n.fail} lỗi`);
    process.exit(n.fail ? 1 : 0);
  };
  /** Bấm thật vào giữa một phần tử. Đợi nó đứng yên (danh sách còn cuộn, bảng còn trượt vào) như người dùng đợi. */
  const click = async (js) => {
    const p = await ev(`(async () => { let e = ${js}, was = ""; if (!e) return null; e.scrollIntoView({ block: "nearest" });
      for (let i = 0; i < 40; i++) {
        e = ${js}; if (!e) return null;
        const b = e.getBoundingClientRect(), now = [b.x, b.y, b.width, b.height].join();
        if (now === was) return [b.x + b.width / 2, b.y + b.height / 2];
        was = now; await new Promise((r) => setTimeout(r, 50));
      }
      return [0, 0]; })()`);
    if (!p) throw new Error(`không thấy ${js}\n${t.logs.slice(-4).join("\n")}`);
    await t.click(p[0], p[1]);
    await sleep(60);
  };
  return { t, ev, until, ok, end, got, open, click, theme };
}
