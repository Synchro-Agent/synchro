// Thay đổi của phiên Levitate trên repo và thư mục thật (git của máy): Giữ / Bỏ từng đoạn, từng tệp, hoàn tác, thư mục
// không phải repo, model tự commit giữa chừng, tệp nhị phân, tên tệp lạ, đoạn đã cũ thì không áp nhầm.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Changes } from "../../src/code/changes";
import { Git } from "../../src/code/git";
import { tmpDir } from "../agent/helpers";

const env = async () => ({ PATH: process.env.PATH ?? "", HOME: tmpDir("home") });
const lines = (n: number) => Array.from({ length: n }, (_v, i) => `dòng ${i + 1}`).join("\n") + "\n";
function setup() {
  const root = tmpDir("proj");
  const bin = tmpDir("trash");
  const trashed: string[] = [];
  const c = new Changes(tmpDir("shadow"), new Git(env), async (p) => {
    trashed.push(p);
    fs.renameSync(p, path.join(bin, `${trashed.length}-${path.basename(p)}`));
  });
  const put = (p: string, s: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), s);
  };
  const get = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
  return { c, t: { chat: "code-1", root }, root, put, get, trashed };
}

test("giữ và bỏ từng đoạn, hoàn tác lần bỏ", async () => {
  const { c, t, put, get } = setup();
  put("a.txt", lines(30));
  assert.deepEqual(await c.list(t), []);
  put("a.txt", lines(30).replace("dòng 2\n", "HAI\n").replace("dòng 28\n", "HAI TÁM\n"));
  assert.deepEqual(await c.list(t), [{ path: "a.txt", state: "edit", add: 2, del: 2, binary: false }]);
  const p = await c.patch(t, "a.txt");
  assert.equal(p.hunks.length, 2);
  await c.keep(t, "a.txt", p.hunks[0].id);
  assert.match(get("a.txt"), /HAI\n/, "giữ không đụng tới đĩa");
  const left = await c.patch(t, "a.txt");
  assert.equal(left.hunks.length, 1);
  await c.drop(t, "a.txt", left.hunks[0].id);
  assert.equal(get("a.txt"), lines(30).replace("dòng 2\n", "HAI\n"));
  assert.deepEqual(await c.list(t), []);
  const [last] = await c.points(t);
  await c.restore(t, last.id);
  assert.match(get("a.txt"), /HAI TÁM/);
});

test("tệp mới vào Thùng rác, tệp xóa quay lại, thư mục trống do model tạo cũng đi", async () => {
  const { c, t, put, get, root, trashed } = setup();
  put("giữ lại.txt", "nguyên\n");
  await c.list(t);
  put("mới/x y.txt", "một\n");
  fs.rmSync(path.join(root, "giữ lại.txt"));
  assert.deepEqual((await c.list(t)).map((f) => f.state).sort(), ["gone", "new"]);
  await c.drop(t);
  assert.equal(get("giữ lại.txt"), "nguyên\n");
  assert.ok(!fs.existsSync(path.join(root, "mới")));
  assert.equal(trashed.length, 1);
  assert.deepEqual(await c.list(t), []);
});

test("bỏ đoạn duy nhất của tệp mới đi qua Thùng rác", async () => {
  const { c, t, put, root, trashed } = setup();
  put("a.txt", "a\n");
  await c.list(t);
  put("b.txt", "b\n");
  const p = await c.patch(t, "b.txt");
  await c.drop(t, "b.txt", p.hunks[0].id);
  assert.ok(!fs.existsSync(path.join(root, "b.txt")));
  assert.equal(trashed.length, 1);
});

test("đoạn đã cũ: báo, không đổi gì", async () => {
  const { c, t, put, get } = setup();
  put("a.txt", "một\nhai\n");
  await c.list(t);
  put("a.txt", "một\nHAI\n");
  const p = await c.patch(t, "a.txt");
  put("a.txt", "một\nHAI HAI\n");
  await assert.rejects(c.drop(t, "a.txt", p.hunks[0].id), /vừa thay đổi/);
  await assert.rejects(c.keep(t, "a.txt", p.hunks[0].id), /vừa thay đổi/);
  assert.equal(get("a.txt"), "một\nHAI HAI\n");
});

test("repo thật: model commit rồi vẫn còn phần cần xem, repo không có dấu vết", async () => {
  const { c, t, put, get, root } = setup();
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: root });
  git("init", "-q");
  put(".gitignore", "bí mật.txt\n");
  put(".gitattributes", "*.txt filter=la text eol=crlf\n");
  put("a.txt", "a\r\nb\n");
  put("bí mật.txt", "x");
  put("node_modules/p/i.js", "1");
  git("add", ".gitignore");
  git("commit", "-qm", "đầu");
  const before = git("status", "--porcelain").toString();
  await c.list(t);
  assert.equal(git("status", "--porcelain").toString(), before);
  put("a.txt", "a\r\nB\n");
  put("node_modules/p/i.js", "2");
  git("add", "a.txt");
  git("commit", "-qm", "model tự commit");
  assert.deepEqual((await c.list(t)).map((f) => f.path), ["a.txt"]);
  await c.drop(t, "a.txt");
  assert.equal(get("a.txt"), "a\r\nb\n", "đúng từng byte");
});

test("nhị phân, tên có ký tự đại diện, giữ cả tệp", async () => {
  const { c, t, put, root } = setup();
  put("ảnh.bin", Buffer.from([0, 1, 2, 0]));
  put("[id].ts", "1\n");
  put("i.ts", "1\n");
  await c.list(t);
  put("ảnh.bin", Buffer.from([0, 9, 9, 0]));
  put("[id].ts", "2\n");
  put("i.ts", "2\n");
  const l = await c.list(t);
  assert.equal(l.find((f) => f.path.normalize("NFC") === "ảnh.bin")?.binary, true);
  await c.keep(t, "[id].ts");
  assert.deepEqual((await c.list(t)).map((f) => f.path.normalize("NFC")).sort(), ["i.ts", "ảnh.bin"]);
  await c.drop(t);
  assert.deepEqual([...fs.readFileSync(path.join(root, "ảnh.bin"))], [0, 1, 2, 0]);
  assert.equal(fs.readFileSync(path.join(root, "[id].ts"), "utf8"), "2\n");
});

test("điểm khôi phục: không thêm điểm trùng, quay lại cả lượt", async () => {
  const { c, t, put, get } = setup();
  put("a.txt", "1\n");
  await c.mark(t, "Trước lượt 1");
  await c.mark(t, "Trước lượt 1 lần nữa");
  assert.equal((await c.points(t)).length, 1);
  put("a.txt", "2\n");
  put("b.txt", "b\n");
  const [p] = await c.points(t);
  assert.equal(p.label, "Trước lượt 1");
  await c.restore(t, p.id);
  assert.equal(get("a.txt"), "1\n");
  assert.deepEqual(await c.list(t), []);
  await assert.rejects(c.restore(t, "khong-co"), /không còn/);
});

test("hai việc cùng lúc trên một thư mục không giẫm nhau", async () => {
  const { c, t, put } = setup();
  for (let i = 0; i < 6; i++) put(`f${i}.txt`, "1\n");
  await c.list(t);
  for (let i = 0; i < 6; i++) put(`f${i}.txt`, "2\n");
  await Promise.all(Array.from({ length: 6 }, (_v, i) => c.keep(t, `f${i}.txt`)));
  assert.deepEqual(await c.list(t), []);
});

test("bỏ dòng giấu trong .gitignore: tệp sẵn có của người dùng không thành tệp mới, không vào Thùng rác", async () => {
  const { c, t, put, get, trashed } = setup();
  put(".gitignore", "data/\n*.local\n/con/tạm\n");
  put("con/.gitignore", "*.mật\n");
  put("data/user.db", "khách hàng\n");
  put("cfg.local", "của tôi\n");
  put("con/tạm", "nháp\n");
  put("con/a.mật", "a\n");
  put(":(top)lạ*.local", "tên lạ\n");
  put("a.txt", "một\n");
  assert.deepEqual(await c.list(t), []);
  await c.mark(t, "Trước lượt");
  put(".gitignore", "node_modules/\n");
  put("con/.gitignore", "\n");
  put("mới.txt", "model viết\n");
  const list = async () => (await c.list(t)).map((f) => f.path).sort();
  assert.deepEqual(await list(), [".gitignore", "con/.gitignore", "mới.txt"]);
  // Tệp do app của người dùng sinh thêm trong thư mục từng bị giấu cũng không phải việc của model.
  put("data/user.db-wal", "đang ghi\n");
  put("data/user.db", "khách hàng, thêm một\n");
  assert.deepEqual(await list(), [".gitignore", "con/.gitignore", "mới.txt"]);
  // Giữ .gitignore mới rồi mới Bỏ hết: luật cũ không còn trong bản gốc mà tệp vẫn yên.
  await c.keep(t, ".gitignore");
  await c.drop(t);
  assert.deepEqual(trashed.map((p) => path.basename(p)), ["mới.txt"]);
  const first = (await c.points(t)).at(-1)!;
  assert.equal(first.label, "Trước lượt");
  put(".gitignore", "node_modules/\n");
  await c.restore(t, first.id);
  assert.equal(get(".gitignore"), "data/\n*.local\n/con/tạm\n");
  assert.equal(trashed.length, 1);
  assert.deepEqual([get("data/user.db"), get("data/user.db-wal"), get("cfg.local"), get("con/tạm"), get("con/a.mật")],
    ["khách hàng, thêm một\n", "đang ghi\n", "của tôi\n", "nháp\n", "a\n"]);
});

test("đổi .gitignore không che tệp model tạo ở chỗ chưa từng bị giấu", async () => {
  const { c, t, put } = setup();
  put(".gitignore", "*.log\n");
  put("a.txt", "một\n");
  await c.list(t);
  put(".gitignore", "*.log\ndist/\n");
  put("src/b.ts", "b\n");
  assert.deepEqual((await c.list(t)).map((f) => f.path).sort(), [".gitignore", "src/b.ts"]);
});
