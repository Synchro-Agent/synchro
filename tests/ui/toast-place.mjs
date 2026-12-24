// Vị trí thông báo trên app thật (Chrome ẩn, npm run dev:mock): thông báo hiện ở trên, dưới thanh trên, không che vòng
// mức dùng, khối soạn tin, nút của thanh trên, dải nhắc xác minh email hay đầu bảng artifact, ở mọi bề rộng, thanh bên
// mở / đóng, bảng artifact mở / đóng, nền sáng / tối. Thông báo có nút: bấm được đúng nút đó. Trang Tải ứng dụng vẫn để
// thông báo ở đáy.
// Chạy tay: node tests/ui/toast-place.mjs   (BASE=http://localhost:3200, CDP_PORT=…, SHOTS=<thư mục>: giữ ảnh)
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? "http://localhost:3200";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const u = await tempUser(B, "toast");
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9338), name: `toast-${process.pid}`,
  shots: process.env.SHOTS });
const must = async (expr, ms, what) => {
  if (!(await t.until(expr, ms))) throw new Error("chờ mãi không thấy: " + what);
};
const click = async (expr, what) => {
  await must(`!!(${expr})`, 8000, what);
  const [x, y] = await t.ev(`(() => { const b = (${expr}).getBoundingClientRect();
    return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y);
};
// Thông báo thật của trang: bấm Sao chép dưới câu trả lời. Đo khi hiệu ứng hiện ra đã xong.
const toast = async () => {
  await must(`!document.querySelector(".toast")`, 12000, "thông báo trước tắt");
  await t.ev(`[...document.querySelectorAll('.main [aria-label="Sao chép"]')].at(-1).click(); 1`);
  await must(`!!document.querySelector(".toast:not(.out)")`, 3000, "thông báo");
  await sleep(450);
};
const HIT = `(() => {
  const box = (e) => {
    const b = e.getBoundingClientRect();
    return [b.left, b.top, b.right, b.bottom].map(Math.round);
  };
  const m = box(document.querySelector(".toast:not(.out)")), over = [];
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  for (const s of [".verify-banner", ".sync-warn",
    ".us-ring", ".dock .composer", ".topbar button", ".topbar a", ".art-head", ".art-head button",
    ".sidebar:not(.closed) .side-mark", ".sidebar:not(.closed) .side-search"])
    for (const e of document.querySelectorAll(s)) {
      const b = box(e);
      if (!seen(e) || b[2] <= b[0] || b[2] <= 0) continue;
      if (m[0] < b[2] && b[0] < m[2] && m[1] < b[3] && b[1] < m[3]) over.push([s, b]);
    }
  return { m, over, note: !!document.querySelector(".verify-banner"), ring: !!document.querySelector(".us-ring"),
    fits: m[0] >= 8 && m[2] <= innerWidth - 8 && m[1] >= 0 && m[3] <= innerHeight };
})()`;
try {
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: B + "/" });
  await must(`!!document.querySelector(".composer textarea")`, 60000, "ô soạn tin");
  await sleep(1200);
  await click(`document.querySelector(".composer textarea")`, "ô soạn tin");
  await t.type("Làm trang web cho quán cà phê");
  await t.key("Enter", "Enter", 13);
  await must(`document.querySelectorAll(".art-card:not(.busy)").length > 0 && !document.querySelector(".thinking")`,
    60000, "câu trả lời");
  await sleep(1500);

  // Câu dài nhất có thể gặp (lời giải thích lỗi kết nối): khung rộng hết cỡ, dễ chạm vào chỗ khác nhất.
  const LONG = "Không kết nối được tới dịch vụ này vì máy chủ của họ trả lời chậm. Hãy thử lại sau vài phút, "
    + "hoặc mở Cài đặt để kiểm tra lại tài khoản đã liên kết.";
  const shown = (s) => t.ev(`(() => { const e = document.querySelector(${JSON.stringify(s)});
    return !!e && e.checkVisibility() && e.getBoundingClientRect().width > 40; })()`);
  const check = async (what, file) => {
    await toast();
    const r = await t.ev(HIT);
    await t.shot(`toast-${file}`);
    await t.ev(`document.querySelector(".toast:not(.out) span").textContent = ${JSON.stringify(LONG)}; 1`);
    const long = await t.ev(HIT);
    await t.shot(`toast-${file}-dai`);
    // Ở khoảng 900px, câu dài nhất chạm mép ô tìm của thanh bên vài giây: thông báo không chặn cú bấm nên chấp nhận được.
    long.over = long.over.filter(([sel]) => !sel.includes(".side-search"));
    const clear = [r, long].every((x) => x.note && x.ring && x.fits && !x.over.length);
    ok(clear, `${what}: câu ngắn, câu dài đều không che gì`, { r, long });
  };
  const closeArt = `document.querySelector('.art-panel [aria-label="Đóng"]')`;
  for (const art of [true, false]) {
    if (!art) { await click(closeArt, "nút đóng bảng artifact"); await sleep(600); }
    for (const w of [1280, 900, 1440, 1920, 390]) {
      await t.size(w, w === 390 ? 844 : 900);
      await sleep(500);
      if ((await shown(".art-panel")) !== art) throw new Error(`${w}px: bảng artifact không ở trạng thái cần đo`);
      for (const side of w === 390 ? [false] : [true, false]) {
        if ((await shown(".app>aside.sidebar:not(.closed)")) !== side && w !== 390) {
          await click(`document.querySelector("${side ? ".side-toggle" : ".side-mark"}")`, "nút thu / mở thanh bên");
          await sleep(700);
          if ((await shown(".app>aside.sidebar:not(.closed)")) !== side) throw new Error(`${w}px: thanh bên không đổi`);
        }
        for (const theme of ["light", "dark"]) {
          await t.theme(theme);
          const name = `${w}-${theme}-${art ? "art" : "chat"}-${side ? "mo" : "thu"}`;
          await check(`${w}px, ${theme}, bảng artifact ${art ? "mở" : "đóng"}, thanh bên ${side ? "mở" : "thu"}`, name);
        }
      }
    }
  }
  await t.theme("light");

  // Thông báo có nút dùng cùng khung: đặt nút vào thông báo thật rồi bấm ở đúng chỗ người dùng thấy nút.
  await must(`!document.querySelector(".toast")`, 12000, "thông báo trước tắt");
  await t.ev(`(() => { const e = document.createElement("div"); e.className = "toast act"; e.id = "act";
    e.innerHTML = '<span>Autopilot đã xong việc có tên khá dài để xem chữ và nút xếp ra sao</span>'
      + '<button class="btn">Mở đoạn chat</button>';
    e.querySelector("button").onclick = () => { window.__hit = 1; }; document.body.append(e); })()`);
  for (const w of [1280, 390]) {
    await t.size(w, 844);
    await sleep(400);
    await t.ev("window.__hit = 0");
    await click(`document.querySelector("#act .btn")`, "nút trong thông báo");
    const a = await t.ev(HIT);
    ok((await t.ev("window.__hit")) === 1 && a.fits && !a.over.length, `${w}px: thông báo có nút, bấm được nút`, a);
    await t.shot(`toast-act-${w}`);
  }
  await t.ev(`document.querySelector("#act").remove()`);

  // Menu mở đúng chỗ của thông báo (menu Tải về của bảng artifact ở máy tính bảng): thông báo đợi menu đóng mới hiện.
  await t.size(768, 1024);
  await sleep(500);
  await must(`!document.querySelector(".toast")`, 12000, "thông báo trước tắt");
  await t.ev(`(() => { const m = document.createElement("div"); m.className = "menu"; m.id = "mn";
    m.style.cssText = "position:fixed;left:380px;top:70px;width:240px;height:200px"; document.body.append(m);
    [...document.querySelectorAll('.main [aria-label="Sao chép"]')].at(-1).click(); })()`);
  await must(`!!document.querySelector(".toast")`, 3000, "thông báo");
  const vis = () => t.ev(`(() => { const e = document.querySelector(".toast:not(.out)");
    return !!e && e.checkVisibility({ visibilityProperty: true }); })()`);
  await sleep(3500);
  ok(!(await vis()), "menu đang mở ngay chỗ đó: thông báo không phủ lên menu");
  await t.ev(`document.querySelector("#mn").remove()`);
  await sleep(300);
  ok(await vis(), "menu đóng: thông báo hiện ra, còn nguyên thời gian đọc");

  // Trang Tải ứng dụng: không có khối soạn tin, thông báo ở đáy như cũ.
  await t.size(1280, 900);
  await t.P("Page.navigate", { url: B + "/download" });
  await must(`!!document.querySelector(".dl-top")`, 60000, "trang Tải ứng dụng");
  await t.ev(`(() => { const e = document.createElement("div"); e.className = "toast dl-toast";
    e.innerHTML = "<span>Đang tải</span>"; document.querySelector(".dl-top").parentElement.append(e); })()`);
  await sleep(500);
  const d = await t.ev(`(() => { const b = document.querySelector(".dl-toast").getBoundingClientRect();
    return { gap: innerHeight - b.bottom, mid: (b.left + b.right) / 2, h: b.height }; })()`);
  ok(Math.round(d.gap) === 28 && Math.abs(d.mid - 640) <= 8 && d.h < 60, "trang Tải ứng dụng: ở đáy, giữa trang", d);
} catch (e) {
  fail++;
  console.log("  ✗", e.message);
  await t.shot("toast-loi").catch((x) => console.log("  (không chụp được ảnh lỗi)", x.message));
} finally {
  t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
