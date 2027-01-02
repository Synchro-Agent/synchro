// Tấm duyệt thật (ui/approval) trong Chrome ẩn, khung nhìn cao đúng bằng số nó báo như cửa sổ của app đặt: mọi nút trả
// lời nằm trọn trong tầm mắt, kể cả thẻ dài có dòng cảnh báo và lúc mở ô nhắn lại.
import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { type Browser, chromium, type Page } from "playwright-core";
import { CHROME, noChrome, PanelRig } from "../panelrig";

const card = (n: number) => ({ id: "c1", chat: "code-5", turn: "t", taint: true, expires: Date.now() + 9 * 60_000,
  ticket: "v", rev: 1, items: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, cls: "exec-danger", always: false,
    session: false, title: "Chạy lệnh trong Terminal của bạn?", target: `echo xong > /tmp/mot/hai/ba/${i}.txt`,
    detail: `Lệnh ghi vào tệp ngoài thư mục đã cấp.\n\n${"echo xong > /tmp/mot/hai/ba/bon.txt && ".repeat(9)}`,
    why: "ghi kết quả ra tệp để bạn mở" })) });

let chrome: Browser;
const rig = new PanelRig("/approval", "code-5");
let height = 0, items = 1;
before(async () => {
  if (noChrome) return;
  chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  rig.handlers.set("approval:list", () => [card(items)]);
  rig.handlers.set("shell:state", () => ({ testServer: true, server: "http://localhost:3600" }));
  rig.handlers.set("shell:approval.size", (p) => void (height = (p as { height: number }).height));
  await rig.serve();
});
after(async () => {
  await chrome?.close();
  rig.close();
});

/** Đặt khung nhìn theo số vừa báo (main/windows.ts chặn trên ở 640), trả về đáy của hàng nút so với đáy khung. */
async function fit(page: Page, over: number) {
  await page.waitForFunction(() => document.querySelectorAll(".ap-foot button").length > 1);
  for (let i = 0; i < 40 && height <= over; i++) await page.waitForTimeout(50);
  const h = Math.min(640, height);
  await page.setViewportSize({ width: 720, height: h });
  await page.waitForTimeout(250);
  const gaps = await page.$$eval(".ap-foot button", (bs) => bs.map((b) => {
    const r = b.getBoundingClientRect();
    return { top: r.top, left: innerHeight - r.bottom };
  }));
  for (const g of gaps) assert.ok(g.top >= 0 && g.left >= 0, `nút bị cắt: ${JSON.stringify({ h, gaps })}`);
  return h;
}

test("thẻ dài có cảnh báo: nút nằm trọn, mở ô nhắn lại thì tấm cao thêm", { skip: noChrome }, async () => {
  const page = await rig.open(chrome, "vi", "light", 720, 300);
  const h = await fit(page, 0);
  assert.ok(h > 300, `thẻ này cao hơn chỗ mặc định: ${h}`);
  const was = height;
  await page.getByRole("button", { name: "Từ chối" }).click();
  await page.locator(".ap-note").waitFor();
  assert.ok(await fit(page, was) > h, "có thêm ô nhắn lại");
  await page.close();
});

test("thẻ gộp nhiều việc cao hơn cửa sổ: phần giữa cuộn, nút vẫn thấy", { skip: noChrome }, async () => {
  items = 6;
  height = 0;
  const page = await rig.open(chrome, "en", "dark", 720, 300);
  assert.equal(await fit(page, 640), 640);
  await page.close();
});
