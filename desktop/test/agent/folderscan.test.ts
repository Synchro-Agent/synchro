// Thư mục kết nối bền theo đoạn chat: bản quét (tệp mới, đổi, xóa thấy được qua diffIndex), không đi theo liên kết
// tượng trưng (kể cả thư mục con bị đổi thành liên kết giữa lúc quét), bỏ tệp bí mật trừ khi người dùng cho, bỏ thư
// mục phụ thuộc, giới hạn số tệp (bản lược không báo tệp đã xóa), băm chỉ ở lại trên máy; cờ tệp bí mật của quyền
// lưu qua lần mở lại và tệp quyền bị sửa tay thì cờ cũng mất; Core.scanFolders quét đúng thư mục của đoạn chat và báo
// thư mục đã biến mất.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { diffIndex, FOLDER_LIMITS } from "../../../shared/desktop/folderscan";
import { pickedPath } from "../../src/agent/brands";
import { FolderScanner } from "../../src/agent/fs/scan";
import { Grants } from "../../src/agent/grants";
import { grant, testCore, tmpDir } from "./helpers";

const OPTS = { key: () => "khóa-thử", protect: [] as string[], trees: "/khong-co" };
const write = (p: string, s: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s);
};
const names = (l: { p: string }[]) => l.map((e) => e.p).sort();

test("quét: tệp thường có, liên kết tượng trưng ra ngoài và thư mục phụ thuộc thì không", async () => {
  const root = tmpDir("scan");
  const outside = tmpDir("ngoai");
  write(path.join(root, "báo cáo.md"), "# quý 3");
  write(path.join(root, "số liệu/bảng.csv"), "a,b\n1,2");
  write(path.join(root, "node_modules/x/index.js"), "x");
  write(path.join(root, ".git/HEAD"), "ref");
  write(path.join(outside, "mật.txt"), "không được thấy");
  fs.symlinkSync(path.join(outside, "mật.txt"), path.join(root, "lối-tắt.txt"));
  fs.symlinkSync(outside, path.join(root, "thư-mục-ngoài"));
  const r = await new FolderScanner().scan(root, { secrets: false });
  assert.deepEqual(names(r.entries), ["báo cáo.md", "số liệu/bảng.csv"]);
  assert.equal(r.skipped, 2);
  assert.equal(r.truncated, false);
  const md = r.entries.find((e) => e.p === "báo cáo.md")!;
  assert.equal(md.s, Buffer.byteLength("# quý 3"));
  assert.deepEqual(Object.keys(md).sort(), ["m", "p", "s"], "bản quét gửi đi không có băm nội dung");
});

test("thư mục con bị đổi thành liên kết ra ngoài giữa lúc quét: không liệt kê gì ở ngoài", async () => {
  const root = tmpDir("scan");
  const outside = tmpDir("ngoai");
  write(path.join(root, "trong.md"), "x");
  write(path.join(root, "con/việc.md"), "x");
  write(path.join(outside, "id_bí_mật.txt"), "không được thấy");
  const real = fs.promises.readdir;
  let swapped = false;
  // Đổi đúng lúc sau khi gốc đã được liệt kê (Dirent nói "con" là thư mục), trước khi máy quét đi vào "con".
  const swap = (async (...a: Parameters<typeof real>) => {
    const out = await (real as (...x: unknown[]) => Promise<unknown>)(...a);
    if (!swapped && a[0] === fs.realpathSync(root)) {
      swapped = true;
      fs.renameSync(path.join(root, "con"), path.join(root, "con-cũ"));
      fs.symlinkSync(outside, path.join(root, "con"));
    }
    return out;
  }) as typeof real;
  fs.promises.readdir = swap;
  try {
    const r = await new FolderScanner().scan(root, { secrets: false });
    assert.ok(swapped, "đã đổi giữa lúc quét");
    assert.deepEqual(names(r.entries), ["trong.md"]);
    assert.ok(r.skipped >= 1);
  } finally {
    fs.promises.readdir = real;
  }
});

test("tệp bí mật: mặc định bỏ, người dùng cho phép thì có", async () => {
  const root = tmpDir("scan");
  write(path.join(root, ".env"), "KEY=1");
  write(path.join(root, ".env.local"), "KEY=2");
  write(path.join(root, "khóa/server.pem"), "-----BEGIN");
  write(path.join(root, ".ssh/id_ed25519"), "x");
  write(path.join(root, "ghi chú.txt"), "ok");
  const s = new FolderScanner();
  const off = await s.scan(root, { secrets: false });
  assert.deepEqual(names(off.entries), ["ghi chú.txt"]);
  assert.equal(off.skipped, 4);
  const on = await s.scan(root, { secrets: true });
  assert.deepEqual(names(on.entries), [".env", ".env.local", ".ssh/id_ed25519", "ghi chú.txt", "khóa/server.pem"]);
});

test("thêm, sửa, xóa tệp giữa hai lần quét: diffIndex thấy đúng; chỉ chạm mốc sửa thì không tính là sửa", async () => {
  const root = tmpDir("scan");
  write(path.join(root, "a.txt"), "một");
  write(path.join(root, "b.txt"), "hai");
  write(path.join(root, "c.txt"), "ba");
  const s = new FolderScanner();
  const first = await s.scan(root, { secrets: false });
  write(path.join(root, "mới/d.txt"), "bốn");
  write(path.join(root, "a.txt"), "MỘT"); // cùng cỡ byte, khác nội dung: băm khác
  fs.rmSync(path.join(root, "c.txt"));
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(root, "b.txt"), later, later); // chỉ chạm mốc sửa
  fs.utimesSync(path.join(root, "a.txt"), later, later);
  const second = await s.scan(root, { secrets: false });
  const d = diffIndex(first.entries, second.entries);
  assert.deepEqual(d, { added: ["mới/d.txt"], changed: ["a.txt"], removed: ["c.txt"] });
  const m = (l: { p: string; m: number }[], p: string) => l.find((e) => e.p === p)?.m;
  assert.equal(m(second.entries, "b.txt"), m(first.entries, "b.txt"), "chỉ chạm: giữ mốc sửa cũ");
  assert.notEqual(m(second.entries, "a.txt"), m(first.entries, "a.txt"));
});

test("thư mục quá nhiều tệp: quét phần đầu và báo đã lược", async () => {
  const root = tmpDir("scan");
  for (let i = 0; i < FOLDER_LIMITS.files + 5; i++) fs.writeFileSync(path.join(root, `t${i}.txt`), "");
  const r = await new FolderScanner().scan(root, { secrets: false });
  assert.equal(r.entries.length, FOLDER_LIMITS.files);
  assert.equal(r.truncated, true);
  // Thêm một tệp xếp trước: tệp cuối của phần quét bị đẩy ra ngoài, nhưng vẫn còn trên đĩa, không được báo là đã xóa.
  fs.writeFileSync(path.join(root, "a-đầu.txt"), "");
  const r2 = await new FolderScanner().scan(root, { secrets: false });
  const d = diffIndex(r.entries, r2.entries, r2.truncated);
  assert.deepEqual(d.removed, []);
  assert.deepEqual(d.added, ["a-đầu.txt"]);
  assert.equal(diffIndex(r.entries, r2.entries).removed.length, 1, "không có cờ lược thì đúng là sẽ báo nhầm");
});

test("vùng cấm (dữ liệu của app) trong thư mục đã cấp không được quét", async () => {
  const root = tmpDir("scan");
  write(path.join(root, "app-data/vault.bin"), "x");
  write(path.join(root, "việc.md"), "x");
  const r = await new FolderScanner().scan(root, { secrets: false, deny: [path.join(root, "app-data")] });
  assert.deepEqual(names(r.entries), ["việc.md"]);
});

test("cờ tệp bí mật của quyền: bật, tắt, lưu qua lần mở lại; tệp quyền bị sửa tay thì mất", async () => {
  const file = path.join(tmpDir("g"), "grants.json");
  const g = new Grants(file, OPTS);
  const chip = await g.add(pickedPath(tmpDir("proj")), "12", "rw", "chat");
  assert.equal(chip.secrets, undefined);
  const seen: boolean[] = [];
  g.onChange((_c, l) => seen.push(!!l[0]?.secrets));
  assert.equal(g.setSecrets("12", chip.id, true), true);
  assert.equal(g.setSecrets("99", chip.id, true), false, "đoạn chat khác không đổi được cờ");
  assert.equal(new Grants(file, OPTS).list("12")[0].secrets, true);
  g.setSecrets("12", chip.id, false);
  assert.equal(new Grants(file, OPTS).list("12")[0].secrets, undefined);
  assert.deepEqual(seen, [true, false]);
  g.setSecrets("12", chip.id, true);
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { body: string; sig: string };
  fs.writeFileSync(file, JSON.stringify({ ...raw, body: raw.body.replace('"secrets":true', '"secrets":false') }));
  const back = new Grants(file, OPTS);
  assert.equal(back.tampered, true);
  assert.deepEqual(back.list("12"), []);
});

test("Core.scanFolders: đúng thư mục của đoạn chat, thư mục biến mất thì báo lỗi thay vì ném", async () => {
  const t = testCore();
  try {
    const a = tmpDir("chat-a");
    const b = tmpDir("chat-b");
    write(path.join(a, "x.md"), "x");
    write(path.join(b, "y.md"), "y");
    await grant(t.core, a, "rw", "21");
    await grant(t.core, b, "rw", "22");
    const one = await t.core.scanFolders("21");
    assert.equal(one.length, 1);
    assert.deepEqual(names(one[0].entries), ["x.md"]);
    assert.equal(one[0].path, a);
    fs.rmSync(b, { recursive: true });
    const gone = await t.core.scanFolders("22");
    assert.equal(gone.length, 1);
    assert.ok(gone[0].error, "báo thư mục không còn");
    assert.deepEqual(gone[0].entries, []);
    assert.deepEqual(await t.core.scanFolders("23"), []);
  } finally {
    await t.close();
  }
});
