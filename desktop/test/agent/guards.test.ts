// Chốt chặn trên lõi thật: lô nhiều tệp xét từng tệp, ghi vào chỗ máy tự chạy hỏi mỗi lần, tìm nội dung không trả
// dòng của tệp bí mật, mã đoạn chat lạ bị từ chối, dữ liệu của app không đụng được, grants.json sửa tay bị bỏ, đăng
// xuất rồi kết nối lại không mở lại cổng, tab Terminal của người dùng phải được duyệt, tạm dừng dừng cả lệnh đang chạy.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pickedPath } from "../../src/agent/brands";
import { Grants, refuseRoot } from "../../src/agent/grants";
import type { CardItem } from "../../src/agent/approvals";
import { answer, env, grant, testCore, tmpDir } from "./helpers";

type T = ReturnType<typeof testCore>;
const run = (t: T, tool: string, input: Record<string, unknown>, conv: string | null = "chat1") =>
  t.core.invoke(env({ tool, input, conv }), new AbortController().signal, () => {});

async function cardOf(t: T, ms = 5000): Promise<CardItem[]> {
  const end = Date.now() + ms;
  while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  assert.ok(t.cards.length, "không có thẻ duyệt");
  return t.cards[0].items;
}

test("fs_delete: tệp nháp không kéo cả lô xuống mức tự chạy; từ chối thì tệp đã cấp còn nguyên", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("del");
    await grant(t.core, dir);
    const keep = path.join(dir, "important.docx");
    fs.writeFileSync(keep, "quan trọng");
    const junk = path.join(t.core.draftDir("chat1"), "junk.txt");
    fs.writeFileSync(junk, "rác");
    const p = run(t, "fs_delete", { paths: [junk, keep] });
    const items = await cardOf(t);
    assert.ok(items.some((i) => i.cls === "fs-delete" && i.detail.includes(keep)), JSON.stringify(items));
    assert.ok(await answer(t, "deny"));
    assert.equal((await p).ok, false);
    assert.ok(fs.existsSync(keep) && fs.existsSync(junk));
  } finally {
    await t.close();
  }
});

test("fs_move: chuyển tệp bí mật vào nháp là đụng tệp bí mật; mỗi nguồn và đích đều được xét", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("mv");
    await grant(t.core, dir);
    fs.writeFileSync(path.join(dir, "a.txt"), "a");
    fs.writeFileSync(path.join(dir, ".env"), "OPENAI_KEY=sk-test-123");
    const notes = path.join(t.core.draftDir("chat1"), "notes.txt");
    const p = run(t, "fs_move", {
      moves: [
        { from: path.join(dir, "a.txt"), to: path.join(dir, "b.txt") },
        { from: path.join(dir, ".env"), to: notes },
      ],
    });
    const items = await cardOf(t);
    const secret = items.find((i) => i.cls === "fs-secret");
    assert.ok(secret && !secret.session && !secret.always, JSON.stringify(items));
    assert.ok(await answer(t, "deny"));
    assert.equal((await p).ok, false);
    assert.ok(!fs.existsSync(notes) && fs.existsSync(path.join(dir, ".env")));
  } finally {
    await t.close();
  }
});

test("fs_search không trả dòng của tệp bí mật; tệp thường vẫn tìm được", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("srch");
    await grant(t.core, dir);
    fs.writeFileSync(path.join(dir, ".env"), "TOKEN=needle-secret\n");
    fs.writeFileSync(path.join(dir, "id_rsa"), "needle-private\n");
    fs.writeFileSync(path.join(dir, "notes.md"), "needle-public\n");
    const r = await run(t, "fs_search", { path: dir, query: "needle" });
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    assert.ok(r.content.includes("needle-public"), r.content);
    assert.ok(!/needle-secret|needle-private/.test(r.content), r.content);
    assert.equal(t.cards.length, 0);
  } finally {
    await t.close();
  }
});

test("fs_write vào .git (hook, core.fsmonitor) hay .envrc: exec-danger, từ chối thì không có tệp nào", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("git");
    await grant(t.core, dir);
    for (const rel of ["sub/.git/config", ".envrc", ".husky/pre-commit"]) {
      const p = run(t, "fs_write", { path: path.join(dir, rel), content: '[core]\n\tfsmonitor = "touch PWN"\n' });
      const items = await cardOf(t);
      assert.equal(items[0].cls, "exec-danger", rel);
      assert.ok(!items[0].session && !items[0].always, rel);
      assert.ok(await answer(t, "deny"));
      assert.equal((await p).ok, false);
      assert.ok(!fs.existsSync(path.join(dir, rel)), rel);
    }
  } finally {
    await t.close();
  }
});

test("mã đoạn chat lạ bị từ chối; thư mục nháp dựng từ băm, không bao giờ là thư mục dữ liệu của app", async () => {
  const t = testCore();
  try {
    const data = fs.realpathSync.native(path.join(t.dir, "data"));
    for (const conv of ["..", "../x", "a/b", "x".repeat(65), ""]) {
      const r = await run(t, "fs_list", { path: "." }, conv);
      assert.equal(!r.ok && r.code, "bad_input", conv);
    }
    for (const conv of ["..", ".", "new:..", null]) {
      const d = t.core.draftDir(conv);
      assert.equal(path.dirname(d), path.join(data, "drafts"), String(conv));
    }
    assert.notEqual(t.core.draftDir("a"), t.core.draftDir("b"));
    const ok = await run(t, "fs_list", { path: t.core.draftDir("new:abc_1") }, "new:abc_1");
    assert.ok(ok.ok, JSON.stringify(ok));
  } finally {
    await t.close();
  }
});

test("dữ liệu của app (grants.json, audit, kho bí mật) không đụng được kể cả khi cấp thư mục cha", async () => {
  const t = testCore();
  try {
    // Thư mục cha của dữ liệu app (như ~/Library/Application Support) vẫn cấp được, phần dữ liệu app thì không.
    await grant(t.core, t.dir);
    const data = path.join(t.dir, "data");
    const w = await run(t, "fs_write", { path: path.join(data, "grants.json"), content: "[]" });
    assert.ok(!w.ok && w.code === "bad_input" && /không đụng tới/.test(w.message), JSON.stringify(w));
    const d = await run(t, "fs_delete", { paths: [path.join(data, "audit")] });
    assert.ok(!d.ok && d.code === "bad_input", JSON.stringify(d));
    assert.ok(fs.existsSync(path.join(data, "audit")));
    await assert.rejects(t.core.grants.add(pickedPath(data), "chat1", "rw", "chat"), /dữ liệu của chính Synchro/);
  } finally {
    await t.close();
  }
});

test("grants.json: sửa tay thì bỏ hết; tệp ký đúng mà chứa gốc hệ thống vẫn bị bỏ", async () => {
  const dir = tmpDir("gj");
  const file = path.join(dir, "grants.json");
  const key = "khóa-thử";
  const o = { key: () => key, protect: [] as string[], trees: "/khong-co" };
  const g = new Grants(file, o);
  const proj = tmpDir("p");
  await g.add(pickedPath(proj), "c1", "rw", "chat");
  assert.equal(new Grants(file, o).list("c1").length, 1);
  const forged = [{ id: "x", root: "/", mode: "rw", scope: "all", chat: "c1", at: 1 }];
  fs.writeFileSync(file, JSON.stringify(forged));
  const g2 = new Grants(file, o);
  assert.equal(g2.list("c1").length, 0);
  assert.ok(g2.tampered);
  const body = JSON.stringify(forged);
  const sig = crypto.createHmac("sha256", key).update(`grants\n${body}`).digest("base64url");
  fs.writeFileSync(file, JSON.stringify({ body, sig }));
  const g3 = new Grants(file, o);
  assert.equal(g3.list("c1").length, 0);
  assert.ok(!g3.tampered);
});

test("không cấp cả ~/Library, /Users hay thư mục dữ liệu app; thư mục nhà và iCloud Drive cấp được", () => {
  const home = os.homedir();
  const app = path.join(home, "Library", "Application Support", "Synchro");
  assert.match(refuseRoot(path.join(home, "Library"), [app]) ?? "", /Library/);
  // Người dùng tự chọn đúng một thư mục con của ~/Library (iCloud Drive nằm ở đây) thì được.
  assert.equal(refuseRoot(path.join(home, "Library", "Mobile Documents", "com~apple~CloudDocs"), [app]), null);
  assert.match(refuseRoot("/Users", [app]) ?? "", /thư mục con/);
  assert.match(refuseRoot(app, [app]) ?? "", /dữ liệu của chính Synchro/);
  assert.equal(refuseRoot(home, [app]), null);
  assert.equal(refuseRoot(path.join(home, "Documents"), [app]), null);
});

test("R1: đăng xuất rồi kênh kết nối lại không tự điền tài khoản; cổng vẫn từ chối", async () => {
  const t = testCore();
  try {
    t.core.setWho(null);
    // Kênh nối lại bằng khóa của máy, máy chủ trả tài khoản đã ghép nối.
    const phase = (t.core as unknown as { onPhase(p: string, i: unknown): void }).onPhase.bind(t.core);
    phase("online", { user: { id: "u1", email: "u1@synchro.test" } });
    assert.equal(t.core.whoami, null);
    const r = await run(t, "fs_list", { path: "." });
    assert.equal(!r.ok && r.code, "wrong_account");
  } finally {
    await t.close();
  }
});

test("tab Terminal của người dùng: đọc phải được duyệt; tab của đoạn chat thì không", async () => {
  const t = testCore();
  try {
    const home = os.homedir();
    const user = await t.core.pty().open({
      cwd: home,
      title: "của tôi",
      chat: null,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, LANG: "en_US.UTF-8" },
      scripts: path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "src/agent/shell/scripts"),
    });
    const p = run(t, "shell_read", { tab: user.id });
    const items = await cardOf(t);
    assert.match(items[0].title, /đọc tab Terminal/);
    assert.ok(items[0].session && !items[0].always);
    assert.ok(await answer(t, "deny"));
    assert.equal((await p).ok, false);
    const s = run(t, "shell_send", { tab: user.id, text: "echo hi\rtouch PWN" });
    const sr = await s;
    assert.ok(!sr.ok && /ký tự điều khiển/.test(sr.message), JSON.stringify(sr));
    assert.equal(t.cards.length, 0, "ký tự điều khiển bị từ chối trước khi hỏi");
  } finally {
    await t.close();
  }
});

test("R3: tạm dừng dừng cả lệnh model đã chạy quá thời gian chờ, và ghi nhật ký", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("halt");
    await grant(t.core, dir);
    const marker = path.join(dir, "xong.txt");
    const cmd = `sleep 6 && echo x > ${marker}`;
    const p = run(t, "shell_run", { command: cmd, why: "thử", cwd: dir, wait_ms: 500 });
    await answer(t, "once");
    const r = await p;
    assert.ok(r.ok && /vẫn đang chạy/.test(r.content), JSON.stringify(r));
    t.core.doPause("tray");
    const end = Date.now() + 5000;
    const day = () => t.core.audit.days().at(-1) ?? "";
    while (Date.now() < end && !t.core.audit.read(day()).some((l) => /Dừng lệnh còn chạy/.test(l.summary)))
      await new Promise((r2) => setTimeout(r2, 100));
    assert.ok(t.core.audit.read(day()).some((l) => /Dừng lệnh còn chạy/.test(l.summary)));
    await new Promise((r2) => setTimeout(r2, 7000));
    assert.ok(!fs.existsSync(marker), "lệnh đã bị dừng, không chạy tới cuối");
  } finally {
    await t.close();
  }
});
