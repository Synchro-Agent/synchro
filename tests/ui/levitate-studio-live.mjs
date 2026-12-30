// Khung Xem trước trong Levitate thật (có Prism, máy chủ và workspace thật): model tạo trang, người dùng mở khung, chỉ
// vào một phần, sửa chữ và màu, tệp trong workspace đổi đúng chỗ đó, hoàn tác về nguyên bản; hỏi về phần đang chọn thì
// thành một lượt của phiên. Cần dev:mock: SYNCHRO_URL=http://localhost:3600 CDP_PORT=9662 node
// tests/ui/levitate-studio-live.mjs. Ảnh vào LEVITATE_SHOTS.
import { openLive, seq, sleep } from "../lib/levlive.mjs";

const L = await openLive({ name: "levitate-studio-live", user: "lvstudio" });
const { t, ev, ok, must, tid, click, sid, ws, send, start, run } = L;
const PAGE = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>Tiệm trà</title>
<style>body{margin:0;padding:48px;font:18px system-ui}  .ten{color:#224433;font-size:40px}</style></head>
<body>
  <h1 class="ten">Tiệm trà Sớm</h1>
  <p   id='gio'>Mở cửa từ 7 giờ.</p>
</body></html>
`;
/** Bấm vào tiêu đề của trang. Khung chạy ở tiến trình riêng nên không với vào trong được: bấm theo vị trí, như người. */
const press = async () => {
  const [x, y] = await ev(`(() => { const b = document.querySelector(".pv-frame").getBoundingClientRect();
    return [b.x + 48 + 60, b.y + 48 + 26]; })()`);
  await t.click(x, y); await sleep(500);
};
const wait = async (f, what, ms = 20000) => {
  for (const at = Date.now(); Date.now() - at < ms; await sleep(150)) { const r = await f(); if (r) return r; }
  throw new Error("chờ mãi: " + what);
};
const theme = async (v) => {
  await ev(`localStorage.setItem("theme", "${v}"); dispatchEvent(new StorageEvent("storage", { key: "theme" }))`);
  await sleep(900);
};

await run(async () => {
  await start();
  await send(seq(["write_file", { path: "web/index.html", content: PAGE }]));
  const id = await sid(), text = async () => (await ws("read", id, { path: "web/index.html" })).j?.content;
  ok(await text() === PAGE, "model tạo trang trong workspace", await text());

  console.log("1. Mở và xem");
  await click(tid("cs-pane-preview"), "nút Xem trước");
  await must(`!!${tid("cs-st-what")}`, 20000, "khung Xem trước");
  if (!await ev(`${tid("cs-st-what")}.innerText.includes("index.html")`)) {
    await click(tid("cs-st-what"));
    await click(`[...document.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"],[role="option"]')]
      .find((e) => e.innerText.includes("index.html"))`, "trang trong danh sách");
  }
  await must(`!!document.querySelector(".pv-frame")`, 20000, "khung của trang");
  await sleep(1500);
  await t.shot("xem-1440");

  console.log("2. Chỉnh, ghi vào tệp, hoàn tác");
  await click(tid("cs-st-edit"));
  await must(`!!document.querySelector(".vx")`, 15000, "khung chỉnh");
  await sleep(500);
  const words = `document.querySelector(".vx-texts textarea")`;
  await wait(async () => {
    await press();
    return ev(`${words}?.value === "Tiệm trà Sớm"`);
  }, "chọn tiêu đề");
  await click(words);
  await ev(`${words}.select()`); await t.type("Tiệm trà Sương"); await t.key("Tab", "Tab", 9);
  const one = PAGE.replace("Tiệm trà Sớm", "Tiệm trà Sương");
  ok(await wait(async () => await text() === one, "chữ vào tệp").catch(() => false),
    "chữ vào đúng chỗ, mọi byte khác y nguyên", await text());
  await t.shot("chinh-1440");
  await click(tid("cs-st-undo"));
  ok(await wait(async () => await text() === PAGE, "hoàn tác").catch(() => false), "hoàn tác: đúng bản đầu",
    await text());

  console.log("3. Hỏi về phần đang chọn");
  await click(`document.querySelector(".vx-ask textarea, .vx-ask input")`, "ô hỏi");
  await t.type("Chữ này đủ to chưa?"); await t.key("Enter", "Enter", 13);
  ok(await t.until(`document.body.innerText.includes("Chữ này đủ to chưa?")
    && !!${tid("cs-editor")}`, 20000), "câu hỏi vào phiên đang mở");
  await must(`!${tid("input-cancel-button")}`, 90000, "lượt xong");

  console.log("4. Nền tối, màn hình hẹp");
  await theme("dark"); await t.shot("toi-1440");
  for (const w of [1024, 390]) {
    await t.size(w, w > 500 ? 768 : 844); await sleep(900);
    ok(await ev(`document.documentElement.scrollWidth <= innerWidth`), `rộng ${w}: không tràn ngang`);
    await t.shot(`toi-${w}`);
  }
});
