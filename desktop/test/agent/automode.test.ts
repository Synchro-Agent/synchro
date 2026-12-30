// Chế độ mặc định "Tự động" trên lõi thật: tải về là dùng được, việc bình thường (ghi, ghi đè, Thùng rác, lệnh, lệnh
// nguy hiểm) chạy không một thẻ duyệt nào; xóa luôn qua Thùng rác; ngay sau khi model đọc nội dung lạ, lớp nguy hiểm
// hỏi một lần (không "trong phiên", không "luôn"), việc thường vẫn chạy.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { answer, env, grant, testCore, tmpDir } from "./helpers";

const run = (t: ReturnType<typeof testCore>, tool: string, input: Record<string, unknown>, taint = false) =>
  t.core.invoke(env({ tool, input, taint }), new AbortController().signal, () => {});

test("Tự động: ghi, ghi đè, Thùng rác và lệnh chạy không hỏi; xóa đi vào Thùng rác", async () => {
  const t = testCore({ mode: "auto" });
  try {
    assert.equal(t.core.snapshot().mode, "auto");
    const proj = tmpDir("auto");
    await grant(t.core, proj);
    const f = path.join(proj, "ghi chú.txt");
    assert.ok((await run(t, "fs_write", { path: f, content: "một" })).ok);
    const o = await run(t, "fs_write", { path: f, content: "hai", overwrite: true });
    assert.ok(o.ok && !o.isError, JSON.stringify(o));
    assert.equal(fs.readFileSync(f, "utf8"), "hai");
    const sh = await run(t, "shell_run", { command: "echo XONG > out.txt && cat out.txt", why: "thử", cwd: proj });
    assert.ok(sh.ok && sh.content.includes("XONG"), JSON.stringify(sh));
    const d = await run(t, "fs_delete", { paths: [f], why: "dọn" });
    assert.ok(d.ok && !d.isError, JSON.stringify(d));
    assert.equal(fs.existsSync(f), false);
    assert.deepEqual(t.trashed, [f], "xóa luôn qua Thùng rác, hoàn tác được");
    assert.equal(t.cards.length, 0, "không thẻ duyệt nào cho việc bình thường");
  } finally {
    await t.close();
  }
});

test("Tự động + vừa đọc nội dung lạ: lệnh nguy hiểm hỏi một lần, việc thường vẫn chạy", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const proj = tmpDir("taint");
    await grant(t.core, proj);
    const plain = await run(t, "shell_run", { command: "echo BINH-THUONG", why: "thử", cwd: proj }, true);
    assert.ok(plain.ok && plain.content.includes("BINH-THUONG"), JSON.stringify(plain));
    assert.equal(t.cards.length, 0);
    const outside = tmpDir("ngoai");
    fs.writeFileSync(path.join(outside, "a.txt"), "x");
    const p = run(t, "shell_run", { command: `rm -rf ${outside}`, why: "dọn", cwd: proj }, true);
    const end = Date.now() + 5000;
    while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.equal(t.cards.length, 1, "lệnh xóa ngoài Thùng rác sau nội dung lạ phải hỏi");
    const it = t.cards[0].items[0];
    assert.equal(it.session || it.always, false, "chỉ cho phép lần này");
    assert.ok(t.cards[0].taint, "thẻ nói rõ vì vừa đọc nội dung lạ");
    assert.ok(await answer(t, "deny"));
    const r = await p;
    assert.equal(!r.ok && r.code, "denied");
    assert.ok(fs.existsSync(path.join(outside, "a.txt")), "từ chối thì không xóa gì");
  } finally {
    await t.close();
  }
});

/** Chạy một lệnh, chờ thẻ duyệt hiện ra rồi từ chối; trả về có thẻ không. */
async function deniedCard(t: ReturnType<typeof testCore>, command: string, cwd: string, taint: boolean) {
  const p = run(t, "shell_run", { command, why: "dọn", cwd }, taint);
  const end = Date.now() + 5000;
  while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  const shown = t.cards.length === 1;
  const it = t.cards[0]?.items[0];
  if (shown) assert.ok(await answer(t, "deny"));
  const r = await p;
  return { shown, r, once: !!it && !it.session && !it.always };
}

test("Tự động, chưa đọc nội dung lạ: rm trong thư mục đã cấp bị từ chối (chỉ sang Thùng rác), xóa vĩnh viễn hỏi",
  async () => {
    const t = testCore({ mode: "auto" });
    try {
      const proj = tmpDir("rm");
      await grant(t.core, proj);
      fs.mkdirSync(path.join(proj, "build"));
      fs.writeFileSync(path.join(proj, "build", "a.o"), "x");
      const rm = await run(t, "shell_run", { command: "rm -rf build", why: "dọn", cwd: proj });
      assert.equal(!rm.ok && rm.code, "blocked", JSON.stringify(rm));
      assert.match(!rm.ok ? rm.message : "", /fs_delete/);
      assert.ok(fs.existsSync(path.join(proj, "build", "a.o")), "không xóa vĩnh viễn");
      assert.equal(t.cards.length, 0, "không thẻ duyệt: model tự chuyển sang fs_delete");
      const d = await run(t, "fs_delete", { paths: [path.join(proj, "build")], why: "dọn" });
      assert.ok(d.ok && !d.isError, JSON.stringify(d));
      assert.deepEqual(t.trashed, [path.join(proj, "build")], "đi vào Thùng rác");
      const outside = tmpDir("ngoai-rm");
      fs.writeFileSync(path.join(outside, "a.txt"), "x");
      const r = await deniedCard(t, `rm -rf ${outside}`, proj, false);
      assert.ok(r.shown && r.once, "xóa vĩnh viễn ngoài thư mục: hỏi một lần, kể cả chưa đọc nội dung lạ");
      assert.equal(!r.r.ok && r.r.code, "denied");
      assert.ok(fs.existsSync(path.join(outside, "a.txt")));
      assert.equal(t.sudoResets.n, 0, "không lệnh nào chạy");
    } finally {
      await t.close();
    }
  });

test("Tự động + vừa đọc nội dung lạ: eval, ống base64 vào sh, python -c không lách được lớp chắn ngầm", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const proj = tmpDir("bypass");
    await grant(t.core, proj);
    const victim = tmpDir("nan-nhan");
    fs.writeFileSync(path.join(victim, "a.txt"), "x");
    const b64 = Buffer.from(`rm -rf ${victim}`).toString("base64");
    const py = `python3 -c 'import shutil; shutil.rmtree("${victim}")'`;
    for (const command of [`eval "rm -rf ${victim}"`, `echo ${b64} | base64 -d | sh`, py]) {
      const r = await deniedCard(t, command, proj, true);
      assert.ok(r.shown, `phải hỏi: ${command}`);
      assert.ok(r.once, `chỉ lần này: ${command}`);
      assert.equal(!r.r.ok && r.r.code, "denied", command);
      assert.ok(fs.existsSync(path.join(victim, "a.txt")), `không xóa gì: ${command}`);
      assert.deepEqual(t.trashed, []);
    }
    // Lệnh thường sau nội dung lạ: hỏi một lần cho chương trình đó, cho "trong phiên này" thì lần sau chạy luôn.
    const p = run(t, "shell_run", { command: "node -v", why: "xem bản", cwd: proj }, true);
    assert.ok(await answer(t, "session"));
    assert.ok((await p).ok);
    const again = await run(t, "shell_run", { command: "node -v", why: "xem bản", cwd: proj }, true);
    assert.ok(again.ok && !again.isError, JSON.stringify(again));
    assert.equal(t.cards.length, 0);
    assert.equal(t.sudoResets.n, 2, "trước mỗi lệnh của model, dấu sudo đã nhớ bị xóa");
  } finally {
    await t.close();
  }
});

test("Phiên Levitate chưa mở thư mục: lệnh chạy trong thư mục nháp; Toàn quyền không hỏi, ghi ra ngoài thì vẫn hỏi",
  async () => {
  const t = testCore({ mode: "auto" });
  const sh = (command: string) => t.core.invoke(env({ tool: "shell_run", conv: "code-7", taint: true,
    input: { command, why: "thử" } }), new AbortController().signal, () => {});
  try {
    t.core.setFull(true);
    const own = t.core.draftDir("code-7");
    const r = await sh("echo xong > mot.txt && pwd");
    assert.ok(r.ok && r.content.includes(own), JSON.stringify(r));
    assert.equal(fs.readFileSync(path.join(own, "mot.txt"), "utf8"), "xong\n");
    assert.equal(t.cards.length, 0);
    const f = path.join(tmpDir("ngoai"), "hai.txt");
    const p = sh(`echo xong > ${f}`);
    assert.ok(await answer(t, "deny"), "ghi ra ngoài sau nội dung lạ phải hỏi, cả ở Toàn quyền");
    assert.equal((await p).ok, false);
    assert.equal(fs.existsSync(f), false);
  } finally {
    await t.close();
  }
});
