// Khung Màn hình trong Chrome ẩn: nằm trong trang Levitate thì mang màu và phông của trang, không lặp lại tên khung;
// trang đổi bảng màu thì đổi theo ngay. Ở cạnh trang chat thì vẫn có tiêu đề và màu của nó.
import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { type Browser, chromium, type Page } from "playwright-core";
import { CHROME, noChrome, PanelRig } from "../panelrig";

const WARM = { bg: "#14110f", card: "#1d1916", text: "#eadfce", border: "#33291f", accent: "#d99a5b" };
let chrome: Browser;
before(async () => {
  if (!noChrome) chrome = await chromium.launch({ executablePath: CHROME, headless: true });
});
after(async () => {
  await chrome?.close();
});

async function open(chat: string, palette: unknown) {
  const rig = new PanelRig("computer", chat);
  rig.handlers.set("panel:palette", () => palette);
  rig.handlers.set("mcpcu:cu.state", () => ({ state: { active: true, stopped: null },
    perms: { screen: true, ax: true, asked: [] } }));
  await rig.serve();
  return { rig, page: await rig.open(chrome, "vi", "light", 560, 600) };
}
const look = (page: Page) => page.evaluate(() => {
  const of = (q: string) => getComputedStyle(document.querySelector(q)!);
  return { bg: of("body").backgroundColor, ink: of("body").color, font: of("body").fontFamily.split(",")[0],
    title: of(".k-title").visibility, stop: document.querySelector<HTMLElement>(".k-btn.danger")!.offsetWidth > 0 };
});

test("trong Levitate: màu, phông của trang, không có tiêu đề thứ hai", { skip: noChrome }, async () => {
  const { rig, page } = await open("code-5", WARM);
  await page.waitForFunction(() => document.querySelector(".k-btn.danger")
    && getComputedStyle(document.body).backgroundColor === "rgb(20, 17, 15)");
  assert.deepEqual(await look(page), { bg: "rgb(20, 17, 15)", ink: "rgb(234, 223, 206)", font: '"Google Sans Flex"',
    title: "hidden", stop: true });
  await page.evaluate((v) => (window as unknown as { __push(c: string, v: unknown): void }).__push("panel:palette", v),
    { ...WARM, bg: "#ffffff", text: "#111111" });
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === "rgb(255, 255, 255)");
  rig.close();
});

test("cạnh trang chat: giữ tiêu đề và màu của khung", { skip: noChrome }, async () => {
  const { rig, page } = await open("7", null);
  await page.locator(".k-btn.danger").waitFor();
  assert.equal((await look(page)).title, "visible");
  rig.close();
});
