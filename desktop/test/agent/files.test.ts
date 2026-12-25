// Khung Tệp trên tệp thật: ranh giới thư mục, lưu không đè bản người khác vừa sửa, tạo / đổi tên / bỏ; rồi chính khung
// đó trong Chrome ẩn. FILES_SHOTS=<thư mục>: giữ ảnh các trạng thái ở hai ngôn ngữ, hai giao diện, ba bề ngang.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium, type Page } from "playwright-core";
import { FilePanel, registerFilePanel } from "../../src/agent/fs/filepanel";
import { CHROME, noChrome, PanelRig } from "../panelrig";
import { grant, type TestCore, testCore, tmpDir } from "./helpers";

const CHAT = "code-1733300000021";
const trashOf = (t: TestCore) => async (p: string) => {
  const d = path.join(t.dir, "Trash");
  fs.mkdirSync(d, { recursive: true });
  fs.renameSync(p, path.join(d, path.basename(p)));
  t.trashed.push(p);
};
const panel = (t: TestCore) => new FilePanel({ backups: t.core.backups, deny: t.core.deny, trash: trashOf(t),
  roots: (c) => [...t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })),
    { root: t.core.draftDir(c || null), mode: "rw" }] });

test("lưu: chỉ ghi khi tệp vẫn là bản đã đọc, giữ quyền chạy và dấu đầu tệp", async () => {
  const t = testCore();
  try {
    const dir = fs.realpathSync(tmpDir("sua"));
    await grant(t.core, dir, "rw", CHAT);
    const f = panel(t);
    const at = path.join(dir, "chay.sh");
    fs.writeFileSync(at, "\uFEFFecho một\r\n", { mode: 0o755 });
    const a = await f.read(CHAT, at);
    assert.equal(a.text, "\uFEFFecho một\r\n", "đọc nguyên từng ký tự");
    const b = await f.save(CHAT, at, "\uFEFFecho hai\r\n", a.rev);
    assert.ok("rev" in b);
    assert.equal(fs.readFileSync(at, "utf8"), "\uFEFFecho hai\r\n");
    assert.equal(fs.statSync(at).mode & 0o777, 0o755, "vẫn chạy được");
    assert.equal(t.core.backups.list().length, 1, "bản cũ có bản sao");
    const c = await f.save(CHAT, at, "ba\n", b.rev);
    assert.ok("rev" in c);
    assert.equal(t.core.backups.list().length, 1, "lưu tiếp lên bản của chính mình không chép thêm");
    fs.writeFileSync(at, "người khác\n");
    assert.deepEqual(await f.save(CHAT, at, "bốn\n", c.rev), { changed: true });
    assert.equal(fs.readFileSync(at, "utf8"), "người khác\n", "không đè bản người khác vừa sửa");
    fs.rmSync(at);
    assert.deepEqual(await f.save(CHAT, at, "năm\n", c.rev), { changed: true });
    assert.ok("rev" in await f.save(CHAT, at, "năm\n", null), "tệp đã mất: người dùng chọn lưu lại thì tạo lại");
  } finally {
    await t.close();
  }
});

test("khung Tệp không ra ngoài thư mục đã cấp, không ghi vào thư mục chỉ đọc", async () => {
  const t = testCore();
  try {
    const dir = fs.realpathSync(tmpDir("doc"));
    const other = fs.realpathSync(tmpDir("ngoai"));
    fs.writeFileSync(path.join(other, "kin.txt"), "kín");
    fs.writeFileSync(path.join(dir, "a.txt"), "a");
    fs.mkdirSync(path.join(dir, ".git"));
    fs.writeFileSync(path.join(dir, ".env.example"), "A=1");
    fs.symlinkSync(path.join(other, "kin.txt"), path.join(dir, "lien-ket"));
    fs.writeFileSync(path.join(dir, "anh.bin"), Buffer.from([1, 0, 2]));
    fs.writeFileSync(path.join(dir, "to.txt"), "x".repeat(2 * 1024 * 1024 + 1));
    await grant(t.core, dir, "ro", CHAT);
    const f = panel(t);
    const names = (await f.list(CHAT, dir)).list.map((x) => x.name);
    assert.deepEqual(names, [".env.example", "a.txt", "anh.bin", "lien-ket", "to.txt"], "hiện tệp chấm, trừ .git");
    const no = /không có quyền/;
    await assert.rejects(f.read(CHAT, path.join(other, "kin.txt")), no);
    await assert.rejects(f.read(CHAT, path.join(dir, "lien-ket")), no, "liên kết trỏ ra ngoài");
    await assert.rejects(f.read("chat-khac", path.join(dir, "a.txt")), no);
    await assert.rejects(f.read(CHAT, path.join(dir, "anh.bin")), /không phải văn bản/);
    await assert.rejects(f.read(CHAT, path.join(dir, "to.txt")), /lớn hơn 2 MB/);
    const a = await f.read(CHAT, path.join(dir, "a.txt"));
    assert.equal(a.writable, false);
    const ro = /chỉ được đọc/;
    await assert.rejects(f.save(CHAT, a.path, "b", a.rev), ro);
    await assert.rejects(f.create(CHAT, dir, "moi.txt"), ro);
    await assert.rejects(f.trash(CHAT, a.path), ro);
    await assert.rejects(f.rename(CHAT, a.path, "b.txt"), ro);
    assert.equal(fs.readFileSync(a.path, "utf8"), "a");
  } finally {
    await t.close();
  }
});

test("tạo, đổi tên, bỏ vào Thùng rác", async () => {
  const t = testCore();
  try {
    const dir = fs.realpathSync(tmpDir("ten"));
    await grant(t.core, dir, "rw", CHAT);
    const f = panel(t);
    const a = await f.create(CHAT, dir, " a.txt ");
    assert.equal(a, path.join(dir, "a.txt"));
    await assert.rejects(f.create(CHAT, dir, "a.txt"), /trùng tên/);
    await assert.rejects(f.create(CHAT, dir, "../b.txt"), /Tên không hợp lệ/);
    fs.writeFileSync(path.join(dir, "b.txt"), "b");
    await assert.rejects(f.rename(CHAT, a, "b.txt"), /trùng tên/);
    assert.equal(await f.rename(CHAT, a, "A.txt"), path.join(dir, "A.txt"));
    assert.ok(fs.readdirSync(dir).includes("A.txt"), "chỉ đổi chữ hoa cũng được");
    await f.trash(CHAT, path.join(dir, "b.txt"));
    assert.deepEqual([t.trashed.length, fs.existsSync(path.join(dir, "b.txt"))], [1, false]);
    await assert.rejects(f.trash(CHAT, dir), /không có quyền/, "không bỏ chính thư mục đã cấp");
  } finally {
    await t.close();
  }
});

test("khung Tệp: mở, sửa, lưu, bị sửa ở chỗ khác, tìm, đổi tên, chỉ đọc", { skip: noChrome }, async () => {
  const t = testCore();
  const dir = path.join(fs.realpathSync(tmpDir("khung")), "cua-hang");
  const ro = path.join(path.dirname(dir), "tai-lieu");
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.mkdirSync(ro);
  const at = path.join(dir, "src", "gia.ts");
  fs.writeFileSync(at, "// Tính tiền\nexport const gia = 1200;\nexport const thue = gia * 0.1;\n");
  fs.writeFileSync(path.join(dir, "goi.json"), '{\n  "ten": "cua-hang",\n  "so": 3\n}\n');
  fs.writeFileSync(path.join(dir, "anh.png"), Buffer.from([137, 80, 0, 1]));
  fs.writeFileSync(path.join(ro, "huong-dan.md"), "# Hướng dẫn\n");
  await grant(t.core, dir, "rw", CHAT);
  await grant(t.core, ro, "ro", CHAT);
  const rig = new PanelRig("files", CHAT);
  const opened: string[] = [];
  registerFilePanel(rig.ipc(), panel(t), { open: async (p) => {
    opened.push(p);
    return "";
  }, reveal: (p) => void opened.push(`finder:${p}`) });
  rig.handlers.set("files:roots", () => ({ grants: t.core.grants.views(CHAT), draft: t.core.draftDir(CHAT) }));
  rig.handlers.set("files:backups", () => t.core.backups.list(100));
  rig.handlers.set("files:restore", (p) => t.core.backups.restore(String((p as { id: string }).id)));
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const shots = process.env.FILES_SHOTS;
  const shot = async (p: Page, name: string) => {
    if (!shots) return;
    await p.waitForTimeout(250);
    await p.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  const code = (p: Page) => p.evaluate(() => (document.querySelector(".view-lines") as HTMLElement | null)?.innerText
    .replace(/\u00a0/g, " ") ?? "");
  const shows = (p: Page, s: string) => p.waitForFunction((x) => (document.querySelector(".view-lines") as
    HTMLElement | null)?.innerText.replace(/\u00a0/g, " ").includes(x), s, { timeout: 10_000 });
  const name = (p: Page, s: string) => p.locator(".fp-name", { hasText: s });
  try {
    const p = await rig.open(chrome, "vi", "light", 860);
    rig.pages.push(p);
    const noise: string[] = [];
    p.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") noise.push(`${m.text()} ${m.location().url}`);
    });
    await name(p, "src").click();
    await name(p, "gia.ts").click();
    await shows(p, "export const gia = 1200;");
    // Bộ tô màu của từng ngôn ngữ nạp sau: đợi tới khi mã có hơn hai màu.
    await p.waitForFunction(() => new Set([...document.querySelectorAll(".view-lines span[class*=mtk]")]
      .map((x) => getComputedStyle(x).color)).size > 2);
    const save = p.getByRole("button", { name: "Lưu", exact: true });
    assert.ok(await save.isDisabled(), "chưa sửa thì chưa có gì để lưu");
    await p.keyboard.press("Meta+ArrowDown");
    await p.keyboard.type("export const them = 1;");
    assert.equal(await p.getByRole("img", { name: "Chưa lưu" }).count(), 1);
    await shot(p, "sua-vi-light-860");
    await p.keyboard.press("Meta+s");
    await p.waitForFunction(() => !document.querySelector(".fp-title .fp-dot"));
    assert.match(fs.readFileSync(at, "utf8"), /thue = gia \* 0\.1;\nexport const them = 1;$/);
    await p.getByText("Bản sao để hoàn tác").waitFor();

    // Chưa sửa gì mà tệp đổi trên đĩa: tự hiện bản mới. Đang sửa dở: hỏi, và Giữ bản này thì lần lưu tới ghi đè.
    fs.writeFileSync(at, "export const gia = 999;\n");
    await shows(p, "gia = 999;");
    await p.locator(".view-lines").click();
    await p.keyboard.press("Meta+ArrowDown");
    await p.keyboard.type("// của tôi");
    fs.writeFileSync(at, "export const gia = 555;\n");
    await p.getByText("Tệp vừa đổi ở chỗ khác.").waitFor();
    assert.match(await code(p), /của tôi/);
    await shot(p, "doi-vi-light-860");
    await p.keyboard.press("Meta+s");
    await p.waitForTimeout(300);
    assert.equal(fs.readFileSync(at, "utf8"), "export const gia = 555;\n", "chưa chọn thì không ghi đè");
    // Chữ chưa lưu còn nguyên khi trang tải lại (đổi ngôn ngữ, thoát app).
    await Promise.all([p.waitForURL(/lang=en/), p.evaluate(() =>
      (window as unknown as { __push(c: string, v: string): void }).__push("shell:look", "en"))]);
    await shows(p, "của tôi");
    await p.getByText("This file was just changed elsewhere.").waitFor();
    await p.getByRole("button", { name: "Keep mine" }).click();
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await p.waitForFunction(() => !document.querySelector(".fp-title .fp-dot"));
    assert.equal(fs.readFileSync(at, "utf8"), "export const gia = 999;\n// của tôi");
    assert.deepEqual(noise.filter((x) => !x.endsWith("/favicon.ico")), [], "không lỗi hay cảnh báo trong trang");

    // Tệp mất trên đĩa.
    fs.rmSync(at);
    await p.getByText("The file is no longer on disk.").waitFor();
    await p.getByRole("button", { name: "Save again" }).click();
    await p.waitForFunction(() => !document.querySelector(".fp-note")!.childElementCount);
    assert.ok(fs.existsSync(at));

    // Tìm, tệp không phải văn bản, menu của một dòng, đổi tên.
    await p.locator(".view-lines").click();
    await p.keyboard.press("Meta+f");
    await p.keyboard.type("a");
    await p.waitForFunction(() => /^1\/\d+$/.test(document.querySelector(".fp-n")!.textContent!)
      || /^\d+\/\d+$/.test(document.querySelector(".fp-n")!.textContent!));
    await p.keyboard.press("Enter");
    await shot(p, "tim-en-light-860");
    await p.keyboard.press("Escape");
    assert.equal(await p.locator(".fp-find").isVisible(), false);
    const list = p.locator(".fp-name[aria-expanded]", { hasText: "src" });
    if (await list.getAttribute("aria-expanded") === "false") await list.click();
    await name(p, "anh.png").click();
    await p.getByText("This file isn't text.").waitFor();
    await p.getByRole("button", { name: "Open in app" }).click();
    await p.waitForTimeout(100);
    assert.deepEqual(opened, [path.join(dir, "anh.png")]);
    await name(p, "goi.json").focus();
    await p.keyboard.press("ArrowUp");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Enter");
    await shows(p, '"so": 3');
    await p.getByRole("button", { name: "Options for goi.json" }).click();
    await shot(p, "menu-en-light-860");
    await p.keyboard.press("Escape");
    assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Options for goi.json");
    await p.keyboard.press("Enter");
    await p.getByRole("menuitem", { name: "Rename" }).click();
    await p.keyboard.press("Meta+a");
    await p.keyboard.type("package.json");
    await p.keyboard.press("Enter");
    await name(p, "package.json").waitFor();
    fs.writeFileSync(at, "export const gia = 999;\n");
    await name(p, "gia.ts").click();
    await p.waitForFunction(() => !document.querySelector(".view-lines")!.textContent!.includes("của"));
    assert.ok(fs.existsSync(path.join(dir, "package.json")) && !fs.existsSync(path.join(dir, "goi.json")));
    await p.getByRole("button", { name: "New file in cua-hang" }).click();
    await p.keyboard.type("ghi-chu.md");
    await p.keyboard.press("Enter");
    await p.locator(".fp-title", { hasText: "ghi-chu.md" }).waitFor();

    // Thư mục chỉ đọc: xem được, không gõ được, không có nút Lưu.
    await name(p, "huong-dan.md").click();
    await shows(p, "# Hướng dẫn");
    assert.equal(await p.getByRole("button", { name: "Save", exact: true }).count(), 0);
    await p.keyboard.type("x");
    assert.equal((await code(p)).trim(), "# Hướng dẫn");

    for (const [lang, theme, w] of [["vi", "light", 390], ["en", "dark", 320], ["vi", "dark", 860]] as const) {
      const q = await rig.open(chrome, lang, theme, w);
      await name(q, "src").click();
      await name(q, "gia.ts").waitFor();
      const fits = () => q.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      assert.ok(await fits(), `${lang} ${w}: cây nằm trong khung`);
      await shot(q, `cay-${lang}-${theme}-${w}`);
      await name(q, "gia.ts").click();
      await shows(q, "gia = 999");
      assert.ok(await fits(), `${lang} ${w}: ô sửa nằm trong khung`);
      await shot(q, `ma-${lang}-${theme}-${w}`);
      const back = q.locator(".fp-back");
      assert.equal(await back.isVisible(), w < 640, "khung hẹp: mỗi lúc một bên, có nút về danh sách");
      if (w < 640) {
        await back.click();
        assert.ok(await name(q, "gia.ts").isVisible());
      }
      await q.context().close();
    }
  } finally {
    await chrome.close();
    rig.close();
    await t.close();
  }
});
