// Cài đặt → Nhà cung cấp → Cập nhật CLI: dòng "Cập nhật sớm…" ở Claude Code khi máy chủ đã hẹn lấy bản mới vì model vừa
// ra, bằng thành phần THẬT (ui/cliupdateui.tsx) đóng gói bằng webpack trong Chrome ẩn, API do bài kiểm đóng vai.
// Chưa tới giờ, đã tới giờ, đang cập nhật, không có hẹn, máy chủ bản cũ; tiếng Việt và tiếng Anh, sáng và tối, 390 và
// 1440.
// Chạy tay: node tests/ui/cli-early.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { CliUpdates } from "./ui/cliupdateui";
import { I18n, useLangReady } from "./ui/i18n";
import { AppCtx } from "./ui/store";
const app = { say() {}, confirm() {}, me: { id: "U1", isAdmin: true } };
const Page = () => useLangReady()
  ? <main className="sy-main" style={{ padding: 16, maxWidth: 760 }}><CliUpdates /></main> : null;
createRoot(document.getElementById("app")).render(<AppCtx.Provider value={app}><I18n /><Page /></AppCtx.Provider>);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/settings.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const NOW = Date.now(), H = 3_600_000;
const row = (cli, name, version) => ({ cli, name, installed: true, version, managed: true, prev: null, bad: [],
  canRollback: false, probation: null, last: { cli, outcome: "same", from: version, to: version,
    detail: "Đã là bản mới nhất.", at: NOW - 40 * H } });
const base = { on: true, envOff: false, running: false, lastRun: NOW - 40 * H, nextAt: NOW + 128 * H, owner: true,
  clis: [row("claude", "Claude Code", "2.1.310"), row("codex", "Codex", "0.150.0")] };
const models = ["Claude Opus 5.6", "Claude Sonnet 5.6"];
const CASES = {
  wait: { ...base, early: { at: NOW + 5 * H, models } }, due: { ...base, early: { at: NOW - 60_000, models } },
  running: { ...base, running: true, early: { at: NOW + 24 * H, models } }, none: { ...base, early: null }, old: base,
};
let kind = "wait";
const server = http.createServer((q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname))
    : /^\/fonts\/[\w.-]+$/.test(pathname) ? path.join("public", pathname) : null;
  if (file && fs.existsSync(file)) {
    r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2" });
    return r.end(fs.readFileSync(file));
  }
  if (pathname.startsWith("/api/")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify(pathname === "/api/admin/cliupdate" ? CASES[kind] : {}));
  }
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(`<!doctype html><html lang="vi" data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)),
  name: `cliearly-${process.pid}`, shots: process.env.SHOTS });
const WANT = {
  vi: { wait: /^Cập nhật sớm lúc .+ để có Claude Opus 5\.6, Claude Sonnet 5\.6\.$/,
    due: /^Cập nhật sớm trong 15 phút tới để có Claude Opus 5\.6, Claude Sonnet 5\.6\.$/ },
  en: { wait: /^Early update on .+ to get Claude Opus 5\.6, Claude Sonnet 5\.6\.$/,
    due: /^Early update within 15 minutes to get Claude Opus 5\.6, Claude Sonnet 5\.6\.$/ },
};
try {
  await t.P("Page.navigate", { url: B });
  for (const [w, lang, theme] of [[1440, "vi", "light"], [1440, "en", "dark"],
    [390, "vi", "dark"], [390, "en", "light"]]) {
    await t.size(w, 900, w < 700);
    for (kind of Object.keys(CASES)) {
      await t.ev(`localStorage.setItem("p:uilang", JSON.stringify("${lang}")); 1`);
      await t.P("Page.navigate", { url: `${B}/?${kind}-${w}-${lang}` });
      if (!(await t.until(`document.querySelectorAll(".mr-row").length === 2`, 15000)))
        throw new Error("trang không dựng được: " + t.logs.join(" | "));
      await t.theme(theme);
      await sleep(250);
      const s = await t.ev(`(() => {
        const lines = (x) => [...x.querySelectorAll(".cu-detail")].map((y) => y.textContent);
        const [claude, codex] = [...document.querySelectorAll(".mr-row")].map(lines);
        const b = document.querySelector(".cu-detail")?.getBoundingClientRect();
        const badges = [...document.querySelectorAll(".mr-row .api-badge")].map((x) => [x.textContent, x.className]);
        return { claude, codex, badges, wide: document.documentElement.scrollWidth - innerWidth,
          in: !b || (b.left >= 0 && b.right <= innerWidth) };
      })()`);
      const re = WANT[lang][kind], what = `${w}px ${lang} ${theme}, ${kind}`;
      ok(re ? s.claude.length === 1 && re.test(s.claude[0]) : !s.claude.length,
        `${what}: ${re ? "có đúng một dòng hẹn sớm" : "không có dòng hẹn sớm"}`, s);
      const [mine, other] = s.badges, fresh = lang === "vi" ? "Đã mới nhất" : "Up to date";
      ok(mine[0] === (re ? (lang === "vi" ? "Chờ cập nhật" : "Update scheduled") : fresh)
        && mine[1].includes(re ? "wait" : "ok") && other[0] === fresh,
        `${what}: nhãn ${re ? "không nói là đã mới nhất" : "là đã mới nhất"}`, s.badges);
      ok(!s.codex.length && s.wide <= 0 && s.in, `${what}: chỉ ở Claude Code, không tràn ngang`, s);
      if (kind === "wait") await t.shot(`cli-${w}-${lang}`);
    }
  }
  if (t.logs.length) console.log("Lỗi trong trang:", t.logs.join(" | ").slice(0, 600));
} catch (e) {
  fail++;
  console.log("  ✗", e.message);
} finally {
  t.close();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
