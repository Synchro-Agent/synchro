// Trên giao diện, bằng Chrome ẩn trên npm run dev:mock: phần của Synchro Desktop trong Cài đặt và Connectors.
// 1. Trình duyệt thường (không có window.synchroDesktop): không có mục "This Mac", #s=This%20Mac về General,
//    Connectors không có "Nâng cao → Trên máy này": web vẫn như cũ ở chỗ không đổi.
// 2. Trang chạy trong app (giả window.synchroDesktop như preload của app): mục "Máy Mac này" có trạng thái máy,
//    "Hỏi trước khi thao tác" tắt sẵn (chế độ Tự động), thư mục, hoạt động, cập nhật; không có mục cấp quyền nào;
//    bật Hỏi gửi đúng một thay đổi; Connectors có "Nâng cao" thu gọn sẵn, mở ra thấy "Trên máy này".
// Ảnh: SHOTS (mặc định <tmp>/synchro-ui/desktop-settings). Chạy: node tests/ui/desktop-settings.mjs.
import { tmpdir } from "node:os";
import path from "node:path";
import { login, openChrome } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "desktop-settings");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
  return c;
};

// Bản giả của API preload (tests/lib/deskfake.mjs): đủ cho mục This Mac và Connectors, ghi lại lời gọi.
const FAKE = deskFake();

const NAV = `[...document.querySelectorAll(".s-item .s-lbl")].map((x) => x.textContent.trim())`;
const { cookie } = await login(B);
let t = null;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9381), name: "desktop-settings", shots: SHOTS });
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.size(1280, 860);
  await t.ev(`localStorage.setItem("p:uilang", JSON.stringify("vi"))`).catch(() => {});

  console.log("━━ Trình duyệt thường: không có phần của máy");
  await t.P("Page.navigate", { url: `${B}/#s=This%20Mac` });
  ok(await t.until(`!!document.querySelector(".s-item")`, 120_000), "Cài đặt mở");
  ok(await t.until(`location.hash === "#s=General"`, 15_000), "#s=This%20Mac về General", await t.ev("location.hash"));
  const nav = await t.ev(NAV);
  ok(!nav.includes("Máy Mac này") && !nav.includes("This Mac"), "không có mục Máy Mac này", nav);
  await t.P("Page.navigate", { url: `${B}/#s=Connectors` });
  ok(await t.until(`!!document.querySelector(".cn-bar, .cn-empty, .cn-list")`, 60_000), "Connectors mở");
  await new Promise((r) => setTimeout(r, 800));
  ok(await t.ev(`!document.querySelector(".lm-adv")`), "không có Nâng cao → Trên máy này");

  console.log("━━ Trong Synchro Desktop (preload giả): mục Máy Mac này, Connectors → Nâng cao");
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
  // Đổi riêng phần # thì trang không nạp lại và preload giả không chạy: rời trang trước để có một lần nạp mới.
  await t.P("Page.navigate", { url: "about:blank" });
  await t.P("Page.navigate", { url: `${B}/#s=This%20Mac` });
  ok(await t.until(`!!document.querySelector(".s-body .dk-dev")`, 120_000), "mục Máy Mac này có thẻ thiết bị");
  const nav2 = await t.ev(NAV);
  ok(nav2.includes("Máy Mac này"), "thanh bên có Máy Mac này", nav2);
  const banned = ["Quyền", "Tiện ích & MCP", "Ứng dụng & computer use"];
  ok(!nav2.some((x) => banned.includes(x)), "không mục cấp quyền", nav2);
  const askRow = `[...document.querySelectorAll(".s-body .row")]
    .find((r) => r.textContent.includes("Hỏi trước khi thao tác"))`;
  ok(await t.until(`!!${askRow}`, 15_000), "có Hỏi trước khi thao tác");
  ok(await t.ev(`${askRow}.querySelector("[role=switch]").getAttribute("aria-checked") === "false"`), "tắt sẵn");
  const body = await t.ev(`document.querySelector(".s-body").innerText`);
  for (const s of ["Thư mục", "Báo cáo quý 3", "Hoạt động", "Cập nhật", "Phiên bản 0.1.0"]) ok(body.includes(s), s);
  await t.shot("this-mac-vi-light");
  await t.ev(`${askRow}.querySelector("[role=switch]").click()`);
  ok(await t.until(`window.__deskCalls.some((c) => c[0] === "setSettings" && c[1][0].ask === true)`, 5000),
    "bật Hỏi gửi { ask: true }");
  await t.P("Page.navigate", { url: `${B}/#s=Connectors` });
  ok(await t.until(`!!document.querySelector(".lm-adv .dk-more")`, 60_000), "Connectors có Nâng cao");
  ok(await t.ev(`document.querySelector(".lm-adv .dk-more").getAttribute("aria-expanded") === "false"
    && !document.querySelector(".lm-body")`), "thu gọn sẵn");
  await t.ev(`document.querySelector(".lm-adv .dk-more").click()`);
  ok(await t.until(`document.querySelector(".lm-adv")?.innerText.includes("Trên máy này")`, 5000), "Trên máy này");
  await t.ev(`document.querySelector(".lm-adv").scrollIntoView()`);
  await t.shot("connectors-local-vi-light");
} finally {
  t?.close();
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
