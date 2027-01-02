// Máy chủ thử tối giản cho bài thử, chạy trong thư mục dự án React như "npm run dev": đóng gói src/App.tsx, trả một
// trang, và bảo trang tự nạp lại khi tệp nguồn đổi. In ra cổng.
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// esbuild đi cùng app Mac, thư mục gốc không có.
const { build } = createRequire(path.join(ROOT, "desktop/package.json"))("esbuild");
const css = `body{margin:0;font:16px/1.5 system-ui}main{max-width:56rem;margin:auto;padding:24px}
.text-4xl{font-size:36px}.font-semibold{font-weight:600}.text-slate-900{color:#0f172a}.bg-blue-600{background:#2563eb}
.text-white{color:#fff}.rounded-lg{border-radius:8px}.px-4{padding-inline:16px}.py-2{padding-block:8px}.border{border:1px solid #cbd5e1}
.grid{display:grid;gap:16px}.p-4{padding:16px}.rounded-xl{border-radius:12px}`;
// Tệp chưa đổi thì trả bản đã dựng.
let last = { at: "", out: null };
const made = (f) => { const at = stamp(); if (last.at !== at) last = { at, out: f() }; return last.out; };
const stamp = () => fs.readdirSync("src").map((f) => fs.statSync(path.join("src", f)).mtimeMs).join();
http.createServer(async (q, r) => {
  if (q.url === "/stamp") return r.end(stamp());
  if (q.url === "/app.js" || q.url === "/app.css") {
    const out = await made(() =>
      build({ stdin: { contents: 'import {createRoot} from "react-dom/client";import App from "./src/App";'
      + 'createRoot(document.getElementById("root")).render(<App/>)', resolveDir: process.cwd(), loader: "tsx" },
        bundle: true,
    write: false, outfile: "app.js", jsx: "automatic", nodePaths: [path.join(ROOT, "node_modules")],
      loader: { ".module.css": "local-css" },
    define: { "process.env.NODE_ENV": '"development"' }, logLevel: "silent" }).catch((e) =>
      ({ outputFiles: [{ path: "app.js",
      text: `document.body.textContent=${JSON.stringify(String(e))}` }] })));
    r.setHeader("content-type", q.url === "/app.js" ? "text/javascript" : "text/css");
    return r.end(out.outputFiles.find((f) => f.path.endsWith(q.url.slice(4)))?.text ?? "");
  }
  r.setHeader("content-type", "text/html; charset=utf-8");
  r.end(`<!doctype html><title>Mộc</title><style>${css}</style><link rel="stylesheet" href="/app.css"><div id="root"></div>
<script src="/app.js"></script><script>let s="";setInterval(async()=>{const n=await(await fetch("/stamp")).text();
if(s&&n!==s)location.reload();s=n},300)</script>`);
}).listen(0, "127.0.0.1", function ready() { console.log(this.address().port); });
