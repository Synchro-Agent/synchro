// Giá của yêu cầu dài (Haiku 5.5, Grok) ở Quản trị → Hạn mức sử dụng → Bảng giá và Cài đặt → Mức dùng, bằng thành phần
// THẬT (ui/usageui.tsx) đóng gói bằng webpack trong Chrome ẩn, API do bài kiểm đóng vai. Có đúng ở model có hai bậc
// giá, không ở model một giá hay giá tự đặt, không tràn ngang; tiếng Việt và tiếng Anh, sáng và tối, 390 và 1440.
// Chạy tay: node tests/ui/long-price.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { UsageAdmin, UsageSettings } from "./ui/usageui";
import { I18n, useLangReady } from "./ui/i18n";
import { AppCtx } from "./ui/store";
const app = { say() {}, confirm() {}, me: { id: "U1", isAdmin: true } };
const Toggle = ({ on, label }) => <button className={"switch" + (on ? " on" : "")} role="switch" aria-label={label} />;
const View = location.search.includes("admin") ? <UsageAdmin say={() => {}} Toggle={Toggle} /> : <UsageSettings />;
const Page = () => useLangReady()
  ? <main className="sy-main us-page" style={{ padding: 16, maxWidth: 820 }}>{View}</main> : null;
createRoot(document.getElementById("app")).render(<AppCtx.Provider value={app}><I18n /><Page /></AppCtx.Provider>);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/settings.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const haiku = { in: 0.1, out: 0.5, cache: 0.01,
  long: { from: 100_001, in: 0.5, out: 2.5, cache: 0.05 }, src: "official" };
const grok = { in: 2, out: 6, cache: 0.5, long: { from: 200_000, in: 4, out: 12, cache: 1 }, src: "official" };
const opus = { in: 4, out: 20, cache: 0.2, src: "official" }, own = { in: 1, out: 2, cache: 0.1, src: "custom" };
const used = (model, price, cost) => ({ model, price, cost, calls: 12, input: 420_000, output: 9000, cacheRead: 90_000,
  cacheWrite: 0 });
const day0 = Math.floor(Date.now() / 86_400_000) - 29;
const API = {
  "/api/admin/usage": { apiKeys: true, owner: true, users: [],
    config: { session: 2, weekly: 20, daily: null, admins: false, sharedKey: true, sharedTop: "balanced", prices: {} },
    prices: [["anthropic/claude-haiku-5-5", haiku], ["xai/grok-4.7", grok], ["anthropic/claude-opus-5-6", opus],
      ["xai/grok-4.3", own]].map(([model, p]) => ({ model, ...p })) },
  "/api/usage": { limits: [], rate: null, admin: true, plan: "", credit: null, vendors: [{ vendor: "anthropic",
    provider: "anthropic", name: "Claude", mode: "api" }] },
  "/api/usage/details": { byPlan: [], byFeature: [], byModel: [used("anthropic/claude-haiku-5-5", haiku, 0.24),
    used("anthropic/claude-opus-5-6", opus, 2.1)],
    days: Array.from({ length: 30 }, (_, i) => ({ day: (day0 + i) * 86_400_000, cost: 0, input: 0, output: 0,
      calls: {} })) },
};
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
    return r.end(JSON.stringify(API[pathname] ?? {}));
  }
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(`<!doctype html><html lang="vi" data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)),
  name: `longprice-${process.pid}`, shots: process.env.SHOTS });
const WANT = {
  vi: { admin: ["Yêu cầu dài từ 100.000 token: $0.5 đầu vào, $2.5 đầu ra, $0.05 đọc cache",
    "Yêu cầu dài từ 200.000 token: $4 đầu vào, $12 đầu ra, $1 đọc cache"],
  mine: "yêu cầu dài từ 100.000 token: $0.5 / $2.5" },
  en: { admin: ["Prompts from 100,000 tokens: $0.5 input, $2.5 output, $0.05 cache read",
    "Prompts from 200,000 tokens: $4 input, $12 output, $1 cache read"],
  mine: "prompts from 100,000 tokens: $0.5 / $2.5" },
};
try {
  await t.P("Page.navigate", { url: B });
  for (const [w, lang, theme] of [[1440, "vi", "light"], [1440, "en", "dark"],
    [390, "vi", "dark"], [390, "en", "light"]]) {
    await t.size(w, 900, w < 700);
    await t.ev(`localStorage.setItem("p:uilang", JSON.stringify("${lang}")); 1`);
    const what = `${w}px ${lang} ${theme}`;
    const open = async (page, sel) => {
      await t.P("Page.navigate", { url: `${B}/?${page}-${w}` });
      if (!(await t.until(`document.querySelectorAll(${JSON.stringify(sel)}).length > 0`, 15000)))
        throw new Error(`trang ${page} không dựng được: ${t.logs.join(" | ")}`);
      await t.theme(theme);
    };
    const wide = () => t.ev("document.documentElement.scrollWidth - innerWidth");
    await open("admin", ".adm-card");
    await t.ev(`[...document.querySelectorAll(".adm-card-h")].at(-1).click(); 1`);
    await sleep(300);
    const rows = await t.ev(`[...document.querySelectorAll(".us-pr:not(.h)")].map((r) => {
      r.scrollIntoView({ block: "center" });
      const n = r.querySelector(".us-long"), a = r.getBoundingClientRect(), b = n?.getBoundingClientRect();
      const src = r.querySelector(".us-src"), name = src.parentElement.getBoundingClientRect();
      const boxes = [...r.querySelectorAll(".us-money")].map((x) => x.getBoundingClientRect());
      return { src: src.getClientRects().length === 1 && src.getBoundingClientRect().height < 26, name: name.height,
        boxes: boxes.length === 3 && boxes.every((x) => x.top === boxes[0].top && x.width >= 60),
        text: n?.textContent ?? null, in: !b || (b.left >= a.left - 1 && b.right <= a.right + 1) };
    })`);
    ok(rows.length === 4 && rows[0].text === WANT[lang].admin[0] && rows[1].text === WANT[lang].admin[1],
      `${what}: bảng giá có giá yêu cầu dài của Haiku 5.5 và Grok 4.7`, rows);
    ok(rows[2]?.text === null && rows[3]?.text === null,
      `${what}: model một giá và giá tự đặt không có dòng này`, rows);
    ok(rows.every((r) => r.in) && (await wide()) <= 0, `${what}: bảng giá không tràn ngang`, rows);
    ok(rows.every((r) => r.src && r.name < 30 && r.boxes),
      `${what}: tên model và nhãn nguồn giá nằm gọn một dòng, ba ô giá thẳng hàng`, rows);
    await t.shot(`price-admin-${w}-${lang}`);
    await open("mine", ".us-li");
    await sleep(300);
    const li = await t.ev(`[...document.querySelectorAll(".us-li")].map((x) => x.textContent)`);
    ok(li.filter((x) => x.includes(WANT[lang].mine)).length === 1 && (await wide()) <= 0,
      `${what}: trang Mức dùng ghi giá yêu cầu dài đúng ở Haiku 5.5`, li);
    await t.ev(`document.querySelector(".us-li").scrollIntoView({ block: "center" }); 1`);
    await t.shot(`price-mine-${w}-${lang}`);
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
