// Khung Thay đổi trong Chrome ẩn, nối với lõi thật qua đúng các kênh app đăng ký (registerCodeChannels): bấm Giữ, Bỏ,
// Hoàn tác, Quay lại trên trang thì tệp thật trong repo tạm đổi đúng. Chỉ phần vận chuyển IPC là do bài thử đóng vai.
// CODE_SHOTS=<thư mục>: giữ ảnh hai giao diện, hai ngôn ngữ, ba bề ngang.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium, type Page } from "playwright-core";
import { registerCodeChannels } from "../../src/code/channels";
import type { ShellHooks } from "../../src/contracts";
import { env, grant, testCore, tmpDir } from "../agent/helpers";
import { CHROME, noChrome, PanelRig } from "../panelrig";

const CHAT = "code-1733300000002";
const SHOTS = process.env.CODE_SHOTS;
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd }).toString();
const read = (...p: string[]) => fs.readFileSync(path.join(...p), "utf8");
const btn = (p: Page, name: string) => p.getByRole("button", { name, exact: true });

test("khung Thay đổi: giữ, bỏ, hoàn tác, quay lại", { skip: noChrome },
  async () => {
    const t = testCore({ mode: "auto" });
    const dir = tmpDir("repo");
    const lines = Array.from({ length: 40 }, (_, i) => `dòng ${i + 1}`);
    fs.mkdirSync(path.join(dir, "src/giao-dien/thanh-phan"), { recursive: true });
    const main = path.join(dir, "src/giao-dien/thanh-phan/chinh.ts");
    fs.writeFileSync(main, `${lines.join("\n")}\n`);
    fs.writeFileSync(path.join(dir, "cu.txt"), "cũ\n");
    git(dir, "init", "-q", "-b", "main");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "đầu");
    await grant(t.core, dir, "rw", CHAT);
    const rig = new PanelRig("diff", CHAT);
    const { handlers, pages } = rig;
    const push = rig.push.bind(rig);
    registerCodeChannels({ lang: () => "vi", mainWindow: () => null, web: () => null, ipc: rig.ipc() } as unknown as
      ShellHooks, t.core);
    await rig.serve();
    const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
    const open = rig.open.bind(rig, chrome);
    const write = async (file: string, content: string, turn: string) => {
      const r = await t.core.invoke(env({ tool: "fs_write", conv: CHAT, turn, input: { path: file, content } }),
        new AbortController().signal, () => {});
      assert.ok(r.ok, JSON.stringify(r));
    };
    try {
      const p = await open("vi", "light", 420);
      pages.push(p);
      await p.getByText("Không có thay đổi nào chờ xem").waitFor();
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "trong-vi-light.png") });

      const next = lines.slice();
      next[2] = "dòng 3 đã sửa, thêm một câu dài để thấy khung cuộn ngang được mà không vỡ bố cục của cả trang";
      next[30] = "dòng 31 đã sửa";
      await write(main, `${next.join("\n")}\n`, "t1");
      await write(path.join(dir, "moi.txt"), "mới\n", "t1");
      fs.rmSync(path.join(dir, "cu.txt"));
      await push("code:changed", { chat: CHAT });
      await p.getByText("3 tệp đã đổi").waitFor();
      await p.locator(".df-open", { hasText: "chinh.ts" }).click();
      await p.locator(".df-hunk").nth(1).waitFor();
      assert.equal(await p.locator(".df-hunk").count(), 2);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
        "dòng dài chỉ cuộn trong khối của nó");
      if (SHOTS) {
        for (const [l, th, w] of [["vi", "light", 420], ["vi", "dark", 420], ["en", "light", 320], ["en", "dark", 760]] as
          const) {
          const q = await open(l, th, w);
          await q.locator(".df-open", { hasText: "chinh.ts" }).click();
          await q.locator(".df-hunk").nth(1).waitFor();
          await q.screenshot({ path: path.join(SHOTS, `khung-${l}-${th}-${w}.png`) });
          await q.context().close();
        }
      }

      const color = (s: string) => p.locator(s).first().evaluate((e) => getComputedStyle(e).color);
      assert.equal(await color(".df-hh .btn:not(.quiet)"), await color(".df-row .btn:not(.quiet)"),
        "nút Giữ của đoạn không mờ như nút đã khóa");
      const q = await open("vi", "light", 420);
      pages.push(q);
      await q.getByText("3 tệp đã đổi").waitFor();
      await Promise.all([q.waitForURL(/lang=en/), q.evaluate(() =>
        (window as unknown as { __push(c: string, v: string): void }).__push("shell:look", "en"))]);
      await q.getByText("3 files changed").waitFor();
      pages.pop();
      await q.context().close();

      // Bỏ đoạn thứ nhất, giữ đoạn thứ hai.
      await p.locator(".df-hunk").nth(0).getByRole("button", { name: /^Bỏ/ }).click();
      await p.getByText("Đã bỏ một đoạn").waitFor();
      assert.ok(!read(main).includes("dòng 3 đã sửa") && read(main).includes("dòng 31 đã sửa"));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "hoan-tac-vi-light.png") });
      await btn(p, "Hoàn tác").click();
      await p.locator(".df-hunk").nth(1).waitFor();
      assert.ok(read(main).includes("dòng 3 đã sửa"));
      await p.locator(".df-hunk").nth(1).getByRole("button", { name: /^Giữ/ }).click();
      await p.waitForFunction(() => document.querySelectorAll(".df-hunk").length === 1);
      assert.ok(read(main).includes("dòng 31 đã sửa"), "giữ không đụng tới tệp");

      // Bỏ tệp đã xóa thì tệp trở lại; Bỏ hết thì tệp mới biến mất.
      await btn(p, "Bỏ cu.txt").click();
      await p.getByText("2 tệp đã đổi").waitFor();
      assert.equal(read(dir, "cu.txt"), "cũ\n");
      await btn(p, "Bỏ hết").click();
      await p.getByText("Không có thay đổi nào chờ xem").waitFor();
      assert.ok(!fs.existsSync(path.join(dir, "moi.txt")));
      assert.ok(read(main).includes("dòng 31 đã sửa") && !read(main).includes("dòng 3 đã sửa"), "phần đã giữ còn nguyên");

      // Lượt khác: tệp đổi sau lúc vẽ thì lời bấm cũ bị từ chối, trang tải lại chứ không bỏ nhầm đoạn khác.
      await write(path.join(dir, "cu.txt"), "một\n", "t2");
      await push("code:changed", { chat: CHAT });
      await p.locator(".df-open", { hasText: "cu.txt" }).click();
      await p.locator(".df-hunk").first().waitFor();
      fs.writeFileSync(path.join(dir, "cu.txt"), "hai\n");
      await p.locator(".df-hunk").first().getByRole("button", { name: /^Bỏ/ }).click();
      await p.getByText("Tệp vừa thay đổi. Xem lại rồi thử lần nữa.").waitFor();
      assert.equal(read(dir, "cu.txt"), "hai\n");

      await p.getByText("Quay lại trước đó").click();
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "diem-vi-light.png") });
      await p.locator(".df-points .row", { hasText: "Trước lượt làm việc" }).last()
        .getByRole("button", { name: "Quay lại" }).click();
      await p.getByText("Đã quay lại").waitFor();
      assert.equal(read(main), `${lines.join("\n")}\n`);

      // Tách bản riêng ngay sau khi bỏ: lời mời Hoàn tác của thư mục gốc không theo sang bản riêng.
      await write(path.join(dir, "cu.txt"), "ba\n", "t3");
      await push("code:changed", { chat: CHAT });
      await btn(p, "Bỏ cu.txt").click();
      await p.getByText("Đã bỏ thay đổi của một tệp").waitFor();
      assert.equal((await t.core.code.tree(CHAT, "on")).done, true);
      await push("code:changed", { chat: CHAT });
      await p.getByText("Bản làm việc riêng").waitFor();
      assert.equal(await btn(p, "Hoàn tác").count(), 0);

      // Trang mở đoạn chat thường: khung nói phải mở phiên, không giữ danh sách của phiên trước.
      await push("panel:view", { chat: "17" });
      await p.getByText("Chưa mở thư mục").waitFor();
      assert.throws(() => handlers.get("code:list")!({ chat: "17" }), /Phiên không hợp lệ/);
      assert.throws(() => handlers.get("code:drop")!({ chat: CHAT }), /Phần thay đổi không hợp lệ/);
    } finally {
      await chrome.close();
      rig.close();
      await t.close();
    }
  });
