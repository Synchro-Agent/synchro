// Khung Terminal vẽ bằng canvas nên tự lấy màu: nằm trong trang Levitate thì nền là màu của trang, kể cả khi
// levitate.css của khung nạp xong sau bảng màu, và trang đổi bảng màu thì đổi theo ngay.
import { test } from "node:test";
import { chromium } from "playwright-core";
import { CHROME, noChrome, PanelRig } from "../panelrig";

const COOL = { bg: "#f5f7fb", card: "#fdfeff", text: "#101828", border: "#d8dee8", accent: "#2f5fe0" };
const TAB = { id: "t1", title: "Levitate", cwd: "/tmp", chat: "code-5", busy: false };

test("terminal trong Levitate: nền theo bảng màu của trang", { skip: noChrome }, async () => {
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const rig = new PanelRig("terminal", "code-5");
  try {
    rig.handlers.set("panel:palette", () => COOL);
    rig.handlers.set("terminal:tabs", () => [TAB]);
    for (const c of ["terminal:scrollback", "terminal:resize", "terminal:input"]) rig.handlers.set(c, () => "");
    await rig.serve();
    const page = await rig.open(chrome, "vi", "light", 560, 600);
    await page.route("**/levitate.css", async (r) => {
      await new Promise((f) => setTimeout(f, 500));
      await r.continue();
    });
    await page.reload();
    const back = (rgb: string) => page.waitForFunction((want) => [...document.querySelectorAll("#term .xterm *")]
      .some((e) => (e as HTMLElement).style.backgroundColor === want), rgb, { timeout: 5000 });
    await back("rgb(245, 247, 251)");
    await page.evaluate((v) => (window as unknown as { __push(c: string, v: unknown): void }).__push("panel:palette", v),
      { ...COOL, bg: "#101418", text: "#e8edf5" });
    await back("rgb(16, 20, 24)");
  } finally {
    rig.close();
    await chrome.close();
  }
});
