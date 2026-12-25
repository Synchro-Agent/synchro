// Mở và tải lại Levitate (/code): người dùng không thấy khung chưa được Prism tô màu rồi nhảy sang giao diện khác. Màn
// che giữ tới khi màu, nút đầu trang và thẻ thống kê đã vào chỗ, rồi ô soạn không còn dịch chỗ. Prism không tới được
// thì vẫn mở ra, có lời báo và dùng được. Chrome ẩn trên npm run dev:mock.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-open.mjs
import os from "node:os";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-open`;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
};
const u = await tempUser(B, "lvopen", { fullPerms: true, verified: true });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9765), name: "levitate-open",
  shots: SHOTS });
const must = async (expr, ms, what) => { if (!(await t.until(expr, ms))) throw new Error("chờ mãi: " + what); };
// Mỗi khung hình ghi lại điều người dùng thấy: có màn che không, Prism đã tô chưa, ô soạn nằm ở đâu.
await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
  if (!/^\\/code/.test(location.pathname)) return;
  const log = window.__open = [];
  const f = () => {
    const q = (s) => document.querySelector(s), root = q(".cs-root"), c = q(".cs-cover");
    if (root) {
      const e = q('[data-testid="cs-editor"]')?.getBoundingClientRect();
      const s = JSON.stringify({ cover: c ? (c.dataset.off ? "off" : "on") : "gone",
        style: document.documentElement.getAttribute("data-ag-cs-style") === "1",
        toggle: !!q("#ag-prism-theme-toggle"), y: e ? Math.round(e.y) : null });
      if (log.at(-1)?.s !== s) log.push({ t: Math.round(performance.now()), s });
    }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
})()` });
const DONE = `!!document.querySelector(".cs-root") && !document.querySelector(".cs-cover")`;
const seen = async () => (await t.ev("window.__open")).map((x) => ({ t: x.t, ...JSON.parse(x.s) }));

try {
  await t.P("Network.enable");
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: B + "/code" });
  await must(DONE, 60000, "màn che mở ra lần đầu");
  // Lần đầu daemon của tài khoản còn khởi động; các lần tải lại sau mới là cảnh người dùng gặp hằng ngày.
  await must(`!!document.querySelector("#ag-prism-theme-toggle")`, 180000, "Prism gắn vào trang");
  await sleep(4000);
  for (const [w, theme] of [[1440, "light"], [1440, "dark"], [390, "light"]]) {
    await t.size(w, w < 600 ? 844 : 900, w < 600); await t.theme(theme);
    await t.P("Page.reload", {});
    await sleep(500);
    await must(DONE, 60000, "màn che mở ra");
    await sleep(2500);
    // Trước khi khung có ô soạn chỉ là nền trống cùng màu với màn che.
    const l = (await seen()).filter((x) => x.y !== null), open = l.findIndex((x) => x.cover !== "on");
    ok(l[0].cover === "on", `${w} ${theme}: khung hiện ra là có màn che ngay`, l.slice(0, 4));
    ok(open > 0 && l[open].style && l[open].toggle, `${w} ${theme}: chỉ mở khi Prism đã tô xong`, l);
    const ys = l.slice(open).map((x) => x.y).filter((y) => y !== null);
    ok(Math.max(...ys) - Math.min(...ys) <= 2, `${w} ${theme}: mở rồi ô soạn đứng yên`, l.slice(open));
    console.log(`    che ${l[open]?.t - l[0].t} ms`);
    await t.shot(`mo-${w}-${theme}`);
  }

  console.log("Prism không tới được");
  await t.size(1440, 900); await t.theme("light");
  await t.P("Network.setBlockedURLs", { urls: ["*/api/code/prism*"] });
  await t.P("Page.reload", {});
  await sleep(500);
  await must(DONE, 20000, "màn che tự mở");
  const l = (await seen()).filter((x) => x.y !== null), open = l.find((x) => x.cover !== "on");
  ok(open.t - l[0].t <= 7500, "màn che không giữ quá lâu", open.t - l[0].t);
  const e = await t.ev(`(() => { const b = document.querySelector('[data-testid="cs-editor"]').getBoundingClientRect();
    return [b.x + 20, b.y + b.height / 2]; })()`);
  await t.click(e[0], e[1]); await t.type("vẫn gõ được");
  ok(/vẫn gõ được/.test(await t.ev(`document.querySelector('[data-testid="cs-editor"]').textContent`)),
    "ô soạn dùng được");
  await t.shot("khong-prism");
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await t.shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
