// Bản làm việc riêng của phiên Levitate trên repo thật: tách, nhập về chưa commit, xung đột thì không đụng gì, bỏ bản
// riêng mà không mất việc, hook của repo không chạy, thư mục con của repo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Git } from "../../src/code/git";
import { Worktrees } from "../../src/code/worktree";
import { tmpDir } from "../agent/helpers";

function setup() {
  const repo = tmpDir("repo");
  const home = tmpDir("home");
  const bin = tmpDir("trash");
  const trashed: string[] = [];
  const git = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd }).toString();
  const w = new Worktrees(path.join(home, "worktrees"), new Git(async () => ({ PATH: process.env.PATH ?? "", HOME: home })),
    async (p) => {
      trashed.push(path.join(bin, String(trashed.length)));
      fs.renameSync(p, trashed[trashed.length - 1]);
    });
  const first = () => {
    git(repo, "init", "-q", "-b", "main");
    fs.mkdirSync(path.join(repo, "app"));
    fs.writeFileSync(path.join(repo, "a.txt"), "1\n2\n3\n");
    fs.writeFileSync(path.join(repo, "app", "b.txt"), "b\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "đầu");
  };
  return { repo, home, w, git, first, trashed };
}
const read = (...p: string[]) => fs.readFileSync(path.join(...p), "utf8");

test("tách, sửa, nhập về: thay đổi vào thư mục gốc và chưa commit", async () => {
  const { repo, w, git, first, trashed } = setup();
  first();
  fs.writeFileSync(path.join(repo, "nháp.txt"), "đang dở\n");
  fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), "#!/bin/sh\ntouch ../hook-da-chay\n", { mode: 0o755 });
  const { tree, root, left } = await w.create(repo, "1733300000001");
  assert.equal(left, 1, "đếm tệp chưa commit không có trong bản riêng");
  assert.ok(!fs.existsSync(path.join(path.dirname(root), "hook-da-chay")), "hook của repo không chạy");
  assert.match(tree.branch, /^levitate\//);
  fs.writeFileSync(path.join(root, "a.txt"), "1\nHAI\n3\n");
  fs.writeFileSync(path.join(root, "mới.txt"), "mới\n");
  assert.equal(read(repo, "a.txt"), "1\n2\n3\n", "thư mục gốc chưa đổi");
  const r = await w.merge(tree);
  assert.deepEqual({ ...r, files: r.files.length }, { files: 2, clash: [], kept: null });
  assert.equal(read(repo, "a.txt"), "1\nHAI\n3\n");
  assert.equal(read(repo, "mới.txt"), "mới\n");
  assert.equal(read(repo, "nháp.txt"), "đang dở\n");
  assert.equal(git(repo, "rev-list", "--count", "HEAD").trim(), "1", "chưa commit gì thay người dùng");
  assert.ok(!git(repo, "branch").includes("levitate/"));
  assert.ok(!fs.existsSync(tree.dir) && trashed.length === 1);
});

test("người dùng đã sửa cùng chỗ: liệt kê, không đụng gì", async () => {
  const { repo, w, first } = setup();
  first();
  const { tree, root } = await w.create(repo, "2");
  fs.writeFileSync(path.join(root, "a.txt"), "1\nmodel\n3\n");
  fs.writeFileSync(path.join(root, "app", "b.txt"), "B\n");
  fs.writeFileSync(path.join(repo, "a.txt"), "1\nngười dùng\n3\n");
  const r = await w.merge(tree);
  assert.deepEqual(r.clash, ["a.txt"]);
  assert.equal(read(repo, "app", "b.txt"), "b\n", "không nhập một nửa");
  assert.ok(fs.existsSync(tree.dir));
});

test("model đã commit trong bản riêng: nhánh được giữ", async () => {
  const { repo, w, git, first } = setup();
  first();
  const { tree, root } = await w.create(repo, "3");
  fs.writeFileSync(path.join(root, "a.txt"), "x\n");
  git(root, "commit", "-qam", "model commit");
  const r = await w.merge(tree);
  assert.equal(r.kept, tree.branch);
  assert.equal(read(repo, "a.txt"), "x\n");
  assert.ok(git(repo, "branch").includes(tree.branch));
});

test("ngắt kết nối giữ nhánh có cả phần chưa commit; bỏ hẳn thì xóa nhánh", async () => {
  const { repo, w, git, first } = setup();
  first();
  const a = await w.create(repo, "4");
  fs.writeFileSync(path.join(a.root, "a.txt"), "chưa commit\n");
  await w.remove(a.tree, false);
  assert.equal(git(repo, "show", `${a.tree.branch}:a.txt`), "chưa commit\n");
  const b = await w.create(repo, "5");
  await w.remove(b.tree, true);
  assert.ok(!git(repo, "branch").includes(b.tree.branch));
  assert.equal(git(repo, "worktree", "list").trim().split("\n").length, 1);
});

test("thư mục con của repo, thư mục không tách được", async () => {
  const { repo, w, git, first } = setup();
  assert.equal(await w.info(repo), null);
  await assert.rejects(w.create(repo, "6"), /chưa phải repo git/);
  git(repo, "init", "-q");
  await assert.rejects(w.create(repo, "6"), /chưa có commit/);
  first();
  const { tree, root } = await w.create(path.join(repo, "app"), "6");
  assert.equal(path.basename(root), "app");
  fs.writeFileSync(path.join(root, "b.txt"), "B\n");
  await w.merge(tree);
  assert.equal(read(repo, "app", "b.txt"), "B\n");
  fs.mkdirSync(path.join(repo, "chưa commit"));
  await assert.rejects(w.create(path.join(repo, "chưa commit"), "7"), /chưa được commit/);
  assert.equal(git(repo, "worktree", "list").trim().split("\n").length, 1, "lần lỗi không để lại bản riêng");
});

test("cấu hình diff riêng của người dùng không làm tệp nhập về sai chỗ", async () => {
  for (const conf of ["[diff]\n\tnoprefix = true\n", "[color]\n\tui = always\n\tdiff = always\n",
    "[diff]\n\tmnemonicPrefix = true\n\tcontext = 0\n\trelative = true\n\tsrcPrefix = x/\n\tdstPrefix = y/\n"]) {
    const { repo, home, w, first } = setup();
    first();
    fs.writeFileSync(path.join(home, ".gitconfig"), conf);
    const { tree, root } = await w.create(repo, "8");
    fs.writeFileSync(path.join(root, "app", "b.txt"), "B\n");
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "src", "mới.ts"), "mới\n");
    const r = await w.merge(tree);
    assert.deepEqual([r.files.length, r.clash, r.kept], [2, [], null], conf);
    assert.equal(read(repo, "app", "b.txt"), "B\n");
    assert.equal(read(repo, "src", "mới.ts"), "mới\n");
    assert.deepEqual(fs.readdirSync(repo).sort(), [".git", "a.txt", "app", "src"], conf);
  }
});
