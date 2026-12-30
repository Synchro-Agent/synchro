// Cài đặt → Providers: Google đòi xác minh tài khoản sau khi dán mã đăng nhập Gemini. Thẻ phải đưa link của Google, giữ
// nguyên khi tải lại trang, cho kiểm tra lại (chưa xác minh thì có link mới) và xong là đăng nhập được ngay.
// Chạy tay (npm run dev:mock đang chạy, ở thư mục chứa data-mock của nó): node tests/ui/gemini-verify.mjs
// REC=<tệp .mp4> và RECORDER=<mô-đun quay>: quay lại cả lượt.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openChrome, sleep, waitFor } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const LANG = process.env.UI_LANG ?? "vi", WIDTH = Number(process.env.WIDTH ?? 1280), HEIGHT = WIDTH < 700 ? 844 : 860;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
  return c;
};
const cfg = path.join(process.cwd(), "data-mock", "engine", ".local", "bin", "mock-cli.json");
const was = readFileSync(cfg, "utf8");
const u = await tempUser(B, "gm-verify");
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9398), name: "gm-verify",
  shots: process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "gemini-verify") });
const CARD = `document.querySelector('.pv-vendor[data-vendor="google"]')`;
const at = async (expr) => {
  await t.until(`!!(${expr})`, 30_000);
  const p = await t.ev(`(() => { const e = ${expr}; e.scrollIntoView({ block: "center" });
    const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await t.hover(p[0], p[1]);
  await sleep(300);
  await t.click(p[0], p[1]);
  await sleep(500);
};
const btn = (re) => `[...${CARD}.querySelectorAll("button")].find((b) => ${re}.test(b.innerText.trim()))`;
const text = (s) => t.ev(`${CARD}?.querySelector(${JSON.stringify(s)})?.innerText.trim() ?? ""`);
const link = () => t.ev(`${CARD}?.querySelector(".pv-verify a")?.href ?? ""`);
const providers = async () => {
  await t.until(`!!document.querySelector("textarea")`, 180_000);
  await t.ev(`location.hash = "#s=Providers"`);
  await t.until(`!!${CARD}`, 60_000);
  await sleep(1200);
};
const VERIFIED = "/^(I've verified it|Tôi đã xác minh)$/", SIGN_IN = "/^(Sign in|Đăng nhập)$/";
try {
  writeFileSync(cfg, JSON.stringify({ ...JSON.parse(was), agyVerify: { times: 2 } }));
  await t.P("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2,
    mobile: WIDTH < 700 });
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("p:uilang", JSON.stringify("${LANG}"));
    localStorage.setItem("theme", "${process.env.THEME ?? "light"}")` });
  await t.P("Page.navigate", { url: `${B}/` });
  await providers();
  const rec = process.env.REC ? await (await import(process.env.RECORDER)).recorder(t, { maxWidth: WIDTH * 2,
    maxHeight: HEIGHT * 2, quality: 92, crf: 17 }) : null;
  await rec?.start();
  await at(`${CARD}.querySelector(".pv-vendor-h")`);
  await at(`${CARD}.querySelector(".pv-opt")`);
  await at(btn(SIGN_IN));
  await at(`${CARD}.querySelector(".pv-paste input")`);
  await t.type("MOCK-AGY-OK");
  await sleep(700);
  await at(`${CARD}.querySelector(".pv-paste button")`);
  await t.until(`!!${CARD}.querySelector(".pv-verify")`, 60_000);
  const first = await link();
  ok(/\/mock-verify\/agy\?n=0/.test(first) && await text(".api-err") === "", "đưa link xác minh, không báo lỗi", first);
  ok(await text(".pv-still") === "", "chưa kiểm tra lại: chưa nói là chưa xác minh");
  await sleep(1500);
  await t.shot("1-verify");
  if (!rec) {
    await t.P("Page.reload", {});
    await providers();
    ok(await waitFor(async () => await link() === first, 20_000, { every: 200 }), "tải lại trang: đúng link đó");
  }
  await at(btn(VERIFIED));
  ok(await t.ev(`${CARD}.querySelector(".pv-verify button").disabled`), "đang hỏi lại Google: nút khóa");
  await t.until(`!!${CARD}.querySelector(".pv-still")`, 60_000);
  ok(/n=1/.test(await link()), "Google chưa xác nhận: có link mới và nói rõ", await link());
  await sleep(1500);
  await t.shot("2-still");
  ok(await t.ev(`${CARD}.scrollWidth <= ${CARD}.clientWidth + 1`), "không tràn ngang");
  await at(btn(VERIFIED));
  const done = await waitFor(async () => /^(Signed in|Đã đăng nhập)$/.test(await text(".api-badge")), 60_000,
    { every: 300 });
  ok(done && (await u.api("GET", "/api/engines/agy/status?fresh=1")).j.loggedIn, "xác minh xong: đã đăng nhập",
    await text(".api-badge"));
  await sleep(2500);
  await t.shot("3-signed-in");
  if (rec) console.log("video", await rec.stop(process.env.REC));
} finally {
  writeFileSync(cfg, was);
  t.close();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
