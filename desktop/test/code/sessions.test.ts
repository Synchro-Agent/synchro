// Phiên Levitate trong lõi thật của app: điểm khôi phục trước lượt sửa tệp, bản làm việc riêng đổi đúng quyền thư mục,
// nhập về rồi ngắt kết nối không mất việc, quyền lưu trong grants.json không trỏ được ra ngoài nơi app tự tạo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Grants } from "../../src/agent/grants";
import { pickedPath } from "../../src/agent/brands";
import { env, grant, testCore, tmpDir } from "../agent/helpers";

const CHAT = "code-1733300000001";
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd }).toString();
function repo() {
  const dir = tmpDir("repo");
  git(dir, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(dir, "a.txt"), "1\n2\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "đầu");
  return dir;
}
const read = (...p: string[]) => fs.readFileSync(path.join(...p), "utf8");
type T = ReturnType<typeof testCore>;
const edit = (t: T, file: string, content: string, turn = "t1", chat = CHAT) =>
  t.core.invoke(env({ tool: "fs_write", conv: chat, turn, input: { path: file, content } }),
    new AbortController().signal, () => {});

test("lượt sửa tệp: chụp trước một lần, trạng thái đúng, quay lại được", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = repo();
    await grant(t.core, dir, "rw", CHAT);
    assert.deepEqual(await t.core.code.status("code-9"),
      { folder: null, git: false, branch: "", files: 0, add: 0, del: 0 });
    assert.ok((await edit(t, path.join(dir, "a.txt"), "1\nHAI\n")).ok);
    assert.ok((await edit(t, path.join(dir, "b.txt"), "b\n")).ok);
    const s = await t.core.code.status(CHAT);
    assert.deepEqual([s.git, s.branch, s.files, s.add, s.del], [true, "main", 2, 2, 1]);
    const pts = await t.core.code.points(CHAT);
    assert.equal(pts.length, 1, "hai lần ghi trong một lượt chỉ có một điểm");
    assert.ok((await edit(t, path.join(dir, "b.txt"), "b2\n", "t2")).ok);
    assert.equal((await t.core.code.points(CHAT)).length, 2);
    await t.core.code.restore(CHAT, pts[0].id);
    assert.equal(read(dir, "a.txt"), "1\n2\n");
    assert.ok(!fs.existsSync(path.join(dir, "b.txt")));
  } finally {
    await t.close();
  }
});

test("nhiều lần ghi cùng lúc đầu lượt: lần nào cũng chờ chụp xong", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = tmpDir("nhieu");
    for (let i = 0; i < 1500; i++) fs.writeFileSync(path.join(dir, `f${i}.txt`), "gốc\n");
    await grant(t.core, dir, "rw", CHAT);
    const done: string[] = [];
    const one = t.core.code.before(CHAT, "t1").then(() => done.push("một"));
    const two = t.core.code.before(CHAT, "t1").then(async () => {
      done.push("hai");
      for (let i = 0; i < 1500; i++) fs.writeFileSync(path.join(dir, `f${i}.txt`), "model\n");
    });
    await Promise.all([one, two]);
    assert.equal((await t.core.code.list(CHAT)).length, 1500, "phần vừa sửa không lọt vào bản gốc");
    const [p] = await t.core.code.points(CHAT);
    await t.core.code.restore(CHAT, p.id);
    assert.equal(read(dir, "f1499.txt"), "gốc\n");
  } finally {
    await t.close();
  }
});

test("chụp hỏng một lần thì lần sửa sau trong cùng lượt chụp lại", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = repo();
    await grant(t.core, dir, "rw", CHAT);
    const store = path.join(t.dir, "data", "code");
    fs.rmSync(store, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(store), { recursive: true });
    fs.writeFileSync(store, "chiếm chỗ");
    await t.core.code.before(CHAT, "t1");
    fs.rmSync(store);
    await t.core.code.before(CHAT, "t1");
    assert.equal((await t.core.code.points(CHAT)).length, 1);
  } finally {
    await t.close();
  }
});

test("đoạn chat thường không bị chụp thư mục", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = repo();
    await grant(t.core, dir, "rw", "12");
    assert.ok((await edit(t, path.join(dir, "a.txt"), "x\n", "t1", "12")).ok);
    assert.ok(!fs.existsSync(path.join(t.dir, "data", "code")));
  } finally {
    await t.close();
  }
});

test("bản làm việc riêng: quyền chuyển sang bản riêng, nhập về trả quyền lại", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = repo();
    const g = await grant(t.core, dir, "rw", CHAT);
    fs.writeFileSync(path.join(dir, "dở.txt"), "đang dở\n");
    await t.core.code.status(CHAT);
    const on = await t.core.code.tree(CHAT, "on");
    assert.deepEqual(on, { done: true, left: 1 });
    const [c] = t.core.grants.list(CHAT);
    assert.equal(c.id, g.id);
    assert.ok(c.path.startsWith(path.join(t.dir, ".synchro", "worktrees")) && c.tree?.from === dir, JSON.stringify(c));
    const no = await edit(t, path.join(dir, "a.txt"), "đè thư mục gốc\n");
    assert.ok(!no.ok, "thư mục gốc ngoài tầm với khi đang ở bản riêng");
    assert.ok((await edit(t, path.join(c.path, "a.txt"), "1\nHAI\n")).ok);
    assert.equal(read(dir, "a.txt"), "1\n2\n");
    assert.equal(await t.core.code.treeFiles(CHAT), 1);
    const m = await t.core.code.tree(CHAT, "merge");
    assert.deepEqual([m.done, m.files, m.kept], [true, 1, null]);
    assert.equal(read(dir, "a.txt"), "1\nHAI\n");
    assert.equal(t.core.grants.list(CHAT)[0].path, dir);
    assert.deepEqual(await t.core.code.list(CHAT), [], "phần vừa nhập về không phải xem lại lần nữa");
    const [p] = await t.core.code.points(CHAT);
    await t.core.code.restore(CHAT, p.id);
    assert.equal(read(dir, "a.txt"), "1\n2\n", "hoàn tác được cả lần nhập về");
    assert.equal(read(dir, "dở.txt"), "đang dở\n");
  } finally {
    await t.close();
  }
});

test("nhập về trên máy bận: phiên đang mở không báo lỗi giữa chừng, xong thì báo thư mục gốc", async () => {
  const t = testCore({ mode: "auto", trashMs: 1500 });
  try {
    const dir = repo();
    await grant(t.core, dir, "rw", CHAT);
    t.core.code.follow(CHAT);
    await t.core.code.tree(CHAT, "on");
    const root = t.core.grants.list(CHAT)[0].path;
    await new Promise((r) => setTimeout(r, 1500));
    const got: { path?: string; error?: string }[] = [];
    t.core.code.onChange((_c, s) => got.push({ path: s.folder?.path, error: s.error }));
    // Tệp vừa đổi ngay trước khi bấm: lần tính lại đã hẹn rơi đúng lúc bản riêng đang được dọn.
    assert.ok((await edit(t, path.join(root, "a.txt"), "1\nHAI\n")).ok);
    assert.equal((await t.core.code.tree(CHAT, "merge")).done, true);
    const end = Date.now() + 15_000;
    while (got.at(-1)?.path !== dir && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.equal(got.at(-1)?.path, dir, JSON.stringify(got));
    assert.deepEqual(got.filter((x) => x.error), []);
  } finally {
    await t.close();
  }
});

test("xung đột giữ nguyên bản riêng; ngắt kết nối giữ việc ở nhánh", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = repo();
    const g = await grant(t.core, dir, "rw", CHAT);
    await t.core.code.tree(CHAT, "on");
    const root = t.core.grants.list(CHAT)[0].path;
    const branch = t.core.grants.list(CHAT)[0].tree!.branch;
    assert.ok((await edit(t, path.join(root, "a.txt"), "1\nmodel\n")).ok);
    fs.writeFileSync(path.join(dir, "a.txt"), "1\nngười dùng\n");
    const m = await t.core.code.tree(CHAT, "merge");
    assert.deepEqual([m.done, m.clash], [false, ["a.txt"]]);
    assert.equal(t.core.grants.list(CHAT)[0].path, root);
    t.core.grants.remove(CHAT, g.id);
    const end = Date.now() + 10_000;
    while (fs.existsSync(root) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.equal(git(dir, "show", `${branch}:a.txt`), "1\nmodel\n");
    assert.equal(read(dir, "a.txt"), "1\nngười dùng\n");
  } finally {
    await t.close();
  }
});

test("quyền: bản riêng chỉ nằm ở nơi app tạo, còn sau khi mở lại app, không áp cho quyền dùng chung", async () => {
  const dir = repo();
  const trees = tmpDir("trees");
  const file = path.join(tmpDir("g"), "grants.json");
  const o = { key: () => "k", protect: [], trees };
  const g = new Grants(file, o);
  const c = await g.add(pickedPath(dir), CHAT, "rw", "chat");
  const inTrees = path.join(trees, "x");
  const tree = { repo: dir, top: dir, dir: inTrees, branch: "levitate/x", base: "abc" };
  assert.throws(() => g.setTree(CHAT, c.id, { root: "/etc", tree }), /không hợp lệ/);
  assert.throws(() => g.setTree(CHAT, c.id, { root: inTrees, tree: { ...tree, dir: "/etc" } }), /không hợp lệ/);
  assert.throws(() => g.setTree(CHAT, c.id, { root: inTrees, tree: { ...tree, repo: "/etc" } }), /không hợp lệ/);
  assert.equal(g.setTree(CHAT, c.id, { root: inTrees, tree }), true);
  const again = new Grants(file, o);
  assert.equal(again.list(CHAT)[0].tree?.branch, "levitate/x");
  assert.equal((await again.add(pickedPath(dir), CHAT, "rw", "chat")).id, c.id, "chọn lại thư mục gốc không tạo quyền thứ hai");
  assert.equal(new Grants(file, { ...o, trees: "/khac" }).list(CHAT).length, 0);
  assert.equal(again.setTree(CHAT, c.id, null), true);
  assert.equal(again.list(CHAT)[0].path, dir);
  const all = await again.add(pickedPath(repo()), "12", "rw", "all");
  assert.equal(again.setTree("12", all.id, { root: inTrees, tree }), false);
});

test("theo dõi thư mục của phiên đang mở: tệp đổi thì báo, phiên khác thì thôi", async () => {
  const t = testCore({ mode: "auto" });
  try {
    const dir = repo();
    await grant(t.core, dir, "rw", CHAT);
    await t.core.code.status(CHAT);
    const got: number[] = [];
    t.core.code.onChange((_c, s) => got.push(s.files));
    t.core.code.follow(CHAT);
    await new Promise((r) => setTimeout(r, 300));
    fs.writeFileSync(path.join(dir, "c.txt"), "c\n");
    const end = Date.now() + 15_000;
    while (!got.includes(1) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.ok(got.includes(1), JSON.stringify(got));
    t.core.code.follow(null);
    await new Promise((r) => setTimeout(r, 1500));
    got.length = 0;
    fs.writeFileSync(path.join(dir, "d.txt"), "d\n");
    await new Promise((r) => setTimeout(r, 2000));
    assert.deepEqual(got, []);
  } finally {
    t.core.code.follow(null);
    await t.close();
  }
});
