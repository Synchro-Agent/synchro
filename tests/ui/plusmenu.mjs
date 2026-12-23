// Menu + ở ô soạn tin và lời chào, trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next.
// - Trang chủ, đoạn chat, cửa sổ thấp, ba bề rộng: menu và menu con không đè lên ô nhập, nằm trọn trong màn hình.
// - Điện thoại, cả khi nằm ngang: tấm phủ ở đáy, mỗi dòng cao ít nhất 44px, menu con thay nội dung tấm và có nút quay
//   lại; đi bằng bàn phím thì tiêu điểm vào menu con rồi về đúng mục đã mở nó.
// - Esc và bấm ra ngoài đóng menu, tiêu điểm về nút +; bấm lớp che không đưa tiêu điểm vào ô nhập (bàn phím ảo).
// - Lời chào mảnh (≤ 300) và cùng độ đậm với màn chờ.
// Chạy: node tests/ui/plusmenu.mjs   (SHOTS=<thư mục> để lưu ảnh)
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const H = await openHome({ name: "plusmenu" });
const { S } = H;
const d = await H.device(), t = await d.tab();
const size = (w, h) => t.P("Emulation.setDeviceMetricsOverride",
  { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
// Enter kèm ký tự như phím thật: không có thì trình duyệt không bấm nút đang có tiêu điểm.
const enter = async () => {
  const k = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await t.P("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...k });
  await t.P("Input.dispatchKeyEvent", { type: "keyUp", ...k });
};
const PLUS = `document.querySelector('.composer button[aria-label="Thêm"]')`;
const HUB = `[...document.querySelectorAll(".plus-menu > .menu-item")].pop()`;
// Khung của menu, menu con so với ô nhập; dòng thấp nhất.
const BOX = `(() => {
  const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
  const ta = r(document.querySelector(".composer textarea"));
  const boxes = [...document.querySelectorAll(".plus-menu, .plus-menu .cm-fly")].map(r);
  const hit = (a) => a[0] < ta[2] && a[2] > ta[0] && a[1] < ta[3] && a[3] > ta[1];
  const rows = [...document.querySelectorAll(".plus-menu .menu-item")].map((e) => e.getBoundingClientRect().height)
    .filter((h) => h > 0);
  return { ta, boxes, hits: boxes.filter(hit).length, low: Math.min(...rows),
    inside: boxes.every((b) => b[0] >= 0 && b[1] >= 0 && b[2] <= innerWidth && b[3] <= innerHeight) };
})()`;

async function look(tag, w, h) {
  const sheet = w <= 640 || h <= 480;
  ok(await t.click(PLUS), `${tag}: mở menu +`);
  await sleep(500);
  const a = await t.ev(BOX);
  await t.shot(`${tag}-menu`.replace(/\s+/g, "-"));
  ok(sheet || a.hits === 0, `${tag}: menu không đè lên ô nhập`, a);
  ok(a.inside, `${tag}: menu nằm trọn trong màn hình`, a);
  await t.click(HUB);
  await sleep(500);
  const b = await t.ev(BOX);
  await t.shot(`${tag}-menu-con`.replace(/\s+/g, "-"));
  ok(sheet || b.hits === 0, `${tag}: menu con không đè lên ô nhập`, b);
  ok(b.inside, `${tag}: menu con nằm trọn trong màn hình`, b);
  if (sheet) {
    const H0 = await t.ev("innerHeight");
    ok(a.boxes[0][3] >= H0 - 12 && b.boxes[0][3] >= H0 - 12, `${tag}: tấm phủ nằm ở đáy màn hình`, [a, b]);
    ok(a.low >= 44 && b.low >= 44, `${tag}: mỗi dòng cao ít nhất 44px`, [a.low, b.low]);
    const main = `[...document.querySelectorAll(".plus-menu > .menu-item")].filter((e) => e.offsetParent).length`;
    ok((await t.ev(main)) === 0, `${tag}: menu con thay cả nội dung tấm`);
    await t.click(`document.querySelector(".cm-back")`);
    ok((await t.ev(main)) > 0, `${tag}: nút quay lại đưa về menu chính`);
    const at = (q) => t.until(`document.activeElement === ${q}`, 1500);
    ok(await at(HUB), `${tag}: tiêu điểm về mục đã mở menu con`);
    await enter();
    ok(await at(`document.querySelector(".cm-back")`), `${tag}: Enter mở menu con, tiêu điểm vào dòng quay lại`);
    await t.key("ArrowDown", 40);
    ok(await t.ev(`!!document.activeElement.closest(".cm-fly") && !document.activeElement.matches(".cm-back")`),
      `${tag}: mũi tên xuống đi tiếp trong menu con`);
    await t.key("Escape", 27);
    ok(await at(HUB), `${tag}: Esc trong menu con về đúng mục đó`);
  } else await t.key("Escape", 27);
  await sleep(200);
  await t.key("Escape", 27);
  ok(await t.until(`!document.querySelector(".plus-menu, .plus-scrim")`, 2000), `${tag}: Esc đóng menu`);
  ok(await t.ev(`document.activeElement === ${PLUS}`), `${tag}: tiêu điểm về nút +`);
}

try {
  for (const [w, h] of [[1440, 900], [768, 1024], [390, 844], [844, 390], [1280, 620]]) {
    await size(w, h);
    await t.load();
    await t.type("Chữ đang gõ không được bị menu che mất");
    await sleep(700);
    await look(`trang chủ ${w}x${h}`, w, h);
  }
  await size(390, 844);
  await t.click(PLUS);
  await sleep(300);
  await t.P("Input.dispatchMouseEvent", { type: "mousePressed", x: 200, y: 120, button: "left", clickCount: 1 });
  await t.P("Input.dispatchMouseEvent", { type: "mouseReleased", x: 200, y: 120, button: "left", clickCount: 1 });
  ok(await t.until(`!document.querySelector(".plus-menu, .plus-scrim")`, 2000), "chạm lớp che thì tấm phủ đóng");
  ok(await t.ev(`document.activeElement?.tagName !== "TEXTAREA"`), "chạm lớp che không mở bàn phím ảo");

  const w1 = await t.ev(`(() => { const e = document.createElement("div"); e.className = "boot-greet";
    document.body.append(e); const b = getComputedStyle(e).fontWeight; e.remove();
    return [getComputedStyle(document.querySelector(".greeting")).fontWeight, b]; })()`);
  ok(w1[0] === w1[1] && Number(w1[0]) <= 300, "lời chào mảnh, cùng độ đậm với màn chờ", w1);

  await size(1440, 900);
  await t.load();
  await t.send("Xin chào");
  await t.until(`!!document.querySelector(".dock .composer")`);
  for (let i = 0; i < 40 && !S.runs.length; i++) await sleep(100);
  S.runs.at(-1).write("Chào bạn, mình giúp được gì?");
  S.runs.at(-1).done();
  await t.busy(false);
  await t.type("Chữ đang gõ\nhai dòng\nba dòng");
  for (const [w, h] of [[1440, 900], [768, 1024], [390, 844], [844, 390]]) {
    await size(w, h);
    await sleep(500);
    await look(`đoạn chat ${w}x${h}`, w, h);
  }
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
}
ok(!H.errors.length, "trang không có lỗi script", H.errors.slice(0, 3));
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
