// Khung Dữ liệu thật trong Chrome, nối với tiến trình đọc thật qua đúng các kênh app đăng ký: xem bảng, lọc, câu lệnh,
// tải CSV, hỏi Levitate, và hẹp như cột bên của cửa sổ nhỏ.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { registerDataChannels } from "../../src/ship";
import { CHROME, noChrome, PanelRig } from "../panelrig";
import { CHAT, dataRig, noElectron, sqlite } from "./datarig";

const SHOTS = process.env.SHOTS;
test("khung Dữ liệu", { skip: noChrome || noElectron, timeout: 180_000 }, async () => {
  const r = dataRig(), rig = new PanelRig("data", CHAT), saved: string[] = [], asked: unknown[] = [];
  fs.writeFileSync(path.join(r.root, ".env"), "DATABASE_URL=postgres://app:mat-khau-x@db.vi.du/kho\n");
  sqlite(path.join(r.root, "shop.db"), `WITH RECURSIVE x(i) AS (SELECT 10 UNION ALL SELECT i+1 FROM x WHERE i<5000)
    INSERT INTO users SELECT i,'Khách '||i,'h'||i,i*7,NULL FROM x;`);
  registerDataChannels({ ipc: rig.ipc(), compose: (m) => void asked.push(m) }, r.data,
    async (name, text) => { saved.push(name, text); return true; });
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    for (const [lang, theme, width] of [["vi", "light", 860], ["en", "dark", 860], ["vi", "dark", 390]] as const) {
      const p = await rig.open(chrome, lang, theme, width, 700), id = (x: string) => p.getByTestId(x);
      const shot = async (n: string) => {
        if (!SHOTS) return;
        await p.waitForTimeout(250);
        await p.screenshot({ path: path.join(SHOTS, `mac-data-${n}-${lang}-${theme}-${width}.png`) });
      };
      await id("dg-table").first().waitFor();
      await shot("bang");
      await id("dg-table").filter({ hasText: "users" }).click();
      await p.locator(".dg-r").nth(3).waitFor();
      assert.match((await id("dg-count").textContent())!, lang === "vi" ? /4\.994/ : /4,994/);
      // Cột mật khẩu che sẵn, bấm mới thấy.
      assert.ok(!(await id("dg-grid").textContent())!.includes("h1"));
      await shot("luoi");
      await p.locator(".dg-r").first().locator(".dg-c").nth(1).click();
      await p.keyboard.press("Enter");
      await id("dg-row").waitFor();
      await shot("dong");
      await p.keyboard.press("Escape");
      await id("dg-csv").click();
      await p.waitForFunction(() => !!document.querySelector(".da-say"));
      assert.equal(saved[0], "users.csv");
      assert.ok(saved[1].startsWith("\ufeffid,name,password,big,pic\r\n1,An,"));
      saved.length = 0;
      await id("dg-about").click();
      const m = asked.pop() as { text: string; send: boolean; chat: string };
      assert.ok(m.text.includes("users") && !m.send && m.chat === CHAT);
      // Khung hẹp chỉ hiện một nửa: quay về danh sách bảng rồi mới tới câu lệnh.
      if (width < 560) await id("dg-back").click();
      await id("dg-open-sql").first().click();
      await id("dg-sql").fill("DELETE FROM users");
      await id("dg-run").click();
      await p.getByText(lang === "vi" ? /chỉ đọc|chỉ xem/i : /read/i).first().waitFor();
      await id("dg-sql").fill("SELECT name, big FROM users ORDER BY id LIMIT 3");
      await id("dg-run").click();
      await p.locator(".dg-r").nth(2).waitFor();
      await shot("cau");
      if (lang === "en") {
        const text = await p.evaluate(() => document.body.innerText);
        const vi = text.match(/[ạảãầấậẩẫăằắặẳẵẹẻẽềếệểễỉĩịọỏồốộổỗơờớợởỡụủũưừứựửữỳỵỷỹđ]\S*/gi);
        assert.deepEqual((vi ?? []).filter((w) => !/^(ách|ình)/.test(w)), [], "còn chữ tiếng Việt");
      }
      await p.context().close();
    }
  } finally {
    await chrome.close();
    rig.close();
    r.close();
  }
});
