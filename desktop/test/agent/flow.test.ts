// Kịch bản "Xong khi" của nhóm bridge, chạy trên lõi thật (công cụ tệp, shell thật trong PTY, chính sách, thẻ duyệt):
// gắn thư mục → fs_list → fs_read .xlsx → fs_write vào nháp → shell_run "git status" không hỏi → shell_run "npm test"
// hỏi, chọn "Trong phiên này", lần sau không hỏi → tạm dừng thì lời gọi trả paused.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { localGesture } from "../../src/agent/brands";
import { answer, env, grant, testCore, tmpDir } from "./helpers";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const XLSX = require("xlsx") as typeof import("xlsx");
const run = (t: ReturnType<typeof testCore>, tool: string, input: Record<string, unknown>) =>
  t.core.invoke(env({ tool, input }), new AbortController().signal, () => {});

test("kịch bản đầy đủ của nhóm bridge", async () => {
  const t = testCore();
  try {
    const proj = tmpDir("proj");
    execFileSync("git", ["init", "-q"], { cwd: proj });
    fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify({ name: "p", scripts: { test: "echo TEST-OK" } }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["Tháng", "Doanh thu"],
        ["1", 120],
        ["2", 150],
      ]),
      "Q1",
    );
    XLSX.writeFile(wb, path.join(proj, "báo cáo.xlsx"));

    const chip = await grant(t.core, proj);
    assert.equal(chip.path, proj);

    const l = await run(t, "fs_list", { path: proj });
    assert.ok(l.ok && l.content.includes("báo cáo.xlsx") && l.content.includes("package.json"), JSON.stringify(l));

    const x = await run(t, "fs_read", { path: path.join(proj, "báo cáo.xlsx") });
    assert.ok(x.ok && /Sheet "Q1" · 3 dòng × 2 cột/.test(x.content) && x.content.includes("2,150"), JSON.stringify(x));

    const w = await run(t, "fs_write", {
      path: path.join(t.core.draftDir("chat1"), "tóm tắt.md"),
      content: "# Tóm tắt",
    });
    assert.ok(w.ok && !w.isError, JSON.stringify(w));
    assert.equal(t.cards.length, 0, "ghi vào nháp không hỏi");

    const g = await run(t, "shell_run", { command: "git status", why: "xem trạng thái", cwd: proj });
    assert.ok(g.ok && /No commits yet|On branch|Chưa có/.test(g.content), JSON.stringify(g));
    assert.equal(t.cards.length, 0, "git status trong thư mục đã cấp không hỏi");

    const p1 = run(t, "shell_run", { command: "npm test", why: "chạy kiểm thử", cwd: proj });
    assert.ok(await answer(t, "session"));
    const r1 = await p1;
    assert.ok(r1.ok && r1.content.includes("TEST-OK"), JSON.stringify(r1));
    const r2 = await run(t, "shell_run", { command: "npm test", why: "chạy lại", cwd: proj });
    assert.ok(r2.ok && r2.content.includes("TEST-OK"));
    assert.equal(t.cards.length, 0, "lần sau trong phiên không hỏi");

    t.core.doPause("tray");
    const pz = await run(t, "fs_list", { path: proj });
    assert.equal(!pz.ok && pz.code, "paused");
    t.core.pause.resume(localGesture());
    assert.ok((await run(t, "fs_list", { path: proj })).ok);
  } finally {
    await t.close();
  }
});

test("ghi đè và Thùng rác có bản sao, hoàn tác được; sửa tệp trả diff; đổi tên hàng loạt một thẻ", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("fs");
    fs.writeFileSync(path.join(dir, "a.txt"), "dòng 1\ndòng 2\n");
    fs.writeFileSync(path.join(dir, "b.txt"), "b");
    fs.writeFileSync(path.join(dir, "c.txt"), "c");
    await grant(t.core, dir);

    const p = run(t, "fs_write", { path: path.join(dir, "a.txt"), content: "mới" });
    assert.ok(await answer(t, "session"));
    assert.ok((await p).ok);
    assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "mới");
    const bak = t.core.backups.list()[0];
    assert.equal(bak.orig, path.join(dir, "a.txt"));
    await t.core.backups.restore(bak.id);
    assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "dòng 1\ndòng 2\n");

    const e = await run(t, "fs_edit", { path: path.join(dir, "a.txt"), old: "dòng 2", new: "dòng hai" });
    assert.ok(e.ok && e.content.includes("- dòng 2") && e.content.includes("+ dòng hai"), JSON.stringify(e));
    assert.match(e.ok ? e.content.split("\n")[0] : "", / · \+1 −1 dòng/);
    const w = await run(t, "fs_write", { path: path.join(dir, "moi.txt"), content: "một\nhai\n" });
    assert.match(w.ok ? w.content.split("\n")[0] : JSON.stringify(w), / · \+2 −0 dòng/, "đếm dòng như git");
    // Khớp nhiều chỗ: chỉ thay hết khi model nói rõ all=true.
    const many = { path: path.join(dir, "a.txt"), old: "dòng ", new: "hàng $& " };
    const no = await run(t, "fs_edit", many);
    assert.ok(no.ok && no.isError && no.content.includes("khớp 2 chỗ"), JSON.stringify(no));
    assert.ok((await run(t, "fs_edit", { ...many, all: true })).ok);
    assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "hàng $& 1\nhàng $& hai\n");

    const m = run(t, "fs_move", {
      moves: [
        { from: path.join(dir, "b.txt"), to: path.join(dir, "1-b.txt") },
        { from: path.join(dir, "c.txt"), to: path.join(dir, "2-c.txt") },
      ],
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(t.cards.length, 0, "đổi tên không đè: fs-write, không hỏi");
    assert.ok((await m).ok && fs.existsSync(path.join(dir, "1-b.txt")));

    const d = run(t, "fs_delete", { paths: [path.join(dir, "1-b.txt")] });
    const end = Date.now() + 3000;
    while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.match(t.cards[0].items[0].title, /Chuyển 1 tệp vào Thùng rác/);
    assert.ok(await answer(t, "once"));
    assert.ok((await d).ok);
    assert.deepEqual(t.trashed, [path.join(dir, "1-b.txt")]);
    assert.ok(t.core.backups.list().some((b) => b.op === "trash"));

    const out = await run(t, "fs_read", { path: "/etc/hosts" });
    assert.equal(!out.ok && out.code, "bad_input");
    const conv = await run(t, "fs_convert", { path: path.join(dir, "a.txt"), to: "html" });
    assert.ok(conv.ok && conv.content.includes(t.core.draftDir("chat1")), JSON.stringify(conv));
  } finally {
    await t.close();
  }
});

test("tệp bí mật trong thư mục đã cấp: hỏi mỗi lần, không có 'trong phiên'", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("sec");
    fs.writeFileSync(path.join(dir, ".env"), "API_KEY=abc");
    await grant(t.core, dir);
    const p = run(t, "fs_read", { path: path.join(dir, ".env") });
    const end = Date.now() + 3000;
    while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.equal(t.cards[0].items[0].cls, "fs-secret");
    assert.equal(t.cards[0].items[0].session, false);
    assert.ok(await answer(t, "always"));
    assert.ok((await p).ok);
    const p2 = run(t, "fs_read", { path: path.join(dir, ".env") });
    assert.ok(await answer(t, "deny"), "lần sau vẫn hỏi");
    assert.equal(!(await p2).ok, true);
  } finally {
    await t.close();
  }
});
