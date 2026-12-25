// Máy dựng artifact giả cho bài thử: nhận POST /run như dịch vụ workspace (workspace/agent.mjs), chạy script kiểm thật
// (node check.js) trong thư mục tạm với Chrome thật của máy, trả các tệp ở outputs/. Đếm số lần chạy và số lần bị ngắt.
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CHROME = process.env.CHROME_PATH ?? (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const TYPES = { ".css": "text/css", ".woff2": "font/woff2", ".js": "text/javascript" };
const walk = (d, at = "") => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []).flatMap((e) =>
  (e.isDirectory() ? walk(path.join(d, e.name), `${at}${e.name}/`) : [`${at}${e.name}`]));

/** Máy dựng giả: trả đúng dạng tệp của script thật, mỗi slide một ảnh; tall: các slide báo tràn khung. */
export async function fakeRender(tall = []) {
  const { default: sharp } = await import("sharp");
  const dot = await sharp({ create: { width: 64, height: 36, channels: 3, background: "#246" } }).jpeg().toBuffer();
  return (files) => {
    const get = (n) => files.find((f) => f.path === n).text(), cfg = JSON.parse(get("check.json")),
      html = get("page.html");
    const n = (html.match(/<section class="slide/g) ?? []).length, all = Array.from({ length: n }, (_, i) => i + 1);
    const views = [{ slide: 0, label: "Máy tính" }, { slide: 0, label: "Điện thoại" }];
    const rows = cfg.deck ? (cfg.only ?? all).map((k) => ({ slide: k, label: `Slide ${k}` })) : views;
    const shots = rows.map((s) => ({
      ...s, at: 0, len: dot.length, issues: [], errors: [], mark: cfg.deck ? `m${s.slide}` : "",
      fit: cfg.deck ? { slide: s.slide, h: tall.includes(s.slide) ? 900 : 720, w: 1280, vh: 720, vw: 1280 } : null,
    }));
    const timing = { launch: 1, load: 1, measure: 1, shots: 1 };
    const report = { slides: cfg.deck ? n : 0, views: ["1280×720"], errors: [], missing: [], shots, timing,
      extra: cfg.deck ? [] : [{ at: 0, len: dot.length }],
      design: rows.some((s) => s.slide < 2) ? { facts: null, probe: null } : null };
    const b64 = (b) => Buffer.from(b).toString("base64");
    return { files: [{ path: "report.json", b64: b64(JSON.stringify(report)) }, { path: "shots.bin", b64: b64(dot) }] };
  };
}

/** cpu: làm chậm trang mấy lần. fake: (files) => { files } trả kết quả ngay, không mở Chrome (gỡ box.fake thì từ
 *  đó chạy thật). Đường dẫn khác /run là tệp tĩnh trong public/ (phông, thư viện của bộ thiết kế), như trang thật. */
export async function openCheckbox({ cpu = 1, fake } = {}) {
  const libs = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-checklib-"));
  fs.mkdirSync(path.join(libs, "puppeteer-core"));
  fs.copyFileSync("tests/lib/puppet.cjs", path.join(libs, "puppeteer-core", "index.js"));
  const box = { runs: 0, aborted: 0, live: 0, last: null, delay: 0, queue: false, cpu, fake };
  const real = (files, gone) => new Promise((ok) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-check-"));
    for (const f of files) fs.writeFileSync(path.join(dir, f.path), Buffer.from(f.b64, "base64"));
    const env = { ...process.env, NODE_PATH: libs, CHROME_PATH: CHROME, PUPPET_CPU: String(box.cpu) };
    const p = spawn(process.execPath, ["check.js"], { cwd: dir, env });
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    gone(() => p.kill("SIGTERM"));
    p.once("exit", (code) => {
      const o = path.join(dir, "outputs");
      const got = walk(o).map((f) => ({ path: f, b64: fs.readFileSync(path.join(o, f)).toString("base64") }));
      fs.rmSync(dir, { recursive: true, force: true });
      ok({ code: code ?? 137, out, err, files: got });
    });
  });
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (req.method !== "POST") {
      const f = path.join("public", path.normalize(url.pathname));
      const hit = !url.pathname.includes("..") && fs.existsSync(f) && fs.statSync(f).isFile();
      const type = TYPES[path.extname(f)] ?? "application/octet-stream";
      res.writeHead(hit ? 200 : 404, { "content-type": type, "access-control-allow-origin": "*" });
      return res.end(hit ? fs.readFileSync(f) : "");
    }
    const parts = [];
    for await (const c of req) parts.push(c);
    const b = JSON.parse(Buffer.concat(parts).toString("utf8"));
    box.runs++; box.live++; box.last = b;
    let stop = () => {}, cut = false;
    res.on("close", () => { if (!res.writableEnded) { cut = true; box.aborted++; stop(); } });
    if (box.queue && b.progress) {
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      res.write(`${JSON.stringify({ t: "queue", kind: "run", pos: 1 })}\n`);
    }
    if (box.delay) await new Promise((r) => { const t = setTimeout(r, box.delay); stop = () => { clearTimeout(t); r();
      }; });
    const files = b.files.map((f) => ({ ...f, text: () => Buffer.from(f.b64, "base64").toString("utf8") }));
    const r = cut ? null : box.fake ? { code: 0, out: "", err: "", ...(await box.fake(files, b)) }
      : await real(b.files, (f) => { stop = f; });
    box.live--;
    if (cut || !r) return;
    if (res.headersSent) return res.end(`${JSON.stringify({ t: "result", r })}\n`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(r));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  box.url = `http://127.0.0.1:${srv.address().port}`;
  box.close = () => { srv.closeAllConnections(); srv.close(); fs.rmSync(libs, { recursive: true, force: true }); };
  return box;
}
