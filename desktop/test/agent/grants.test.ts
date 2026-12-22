// R5: quyền thư mục chỉ sinh từ hộp chọn gốc. Đối tượng giả có đúng trường (như payload IPC) bị từ chối.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { pickedPath, trustMinters } from "../../src/agent/brands";
import type { PickedPath } from "../../src/contracts";
import { Grants } from "../../src/agent/grants";
import { tmpDir } from "./helpers";

const OPTS = { key: () => "khóa-thử", protect: [] as string[], trees: "/khong-co" };

test("PickedPath giả (đúng trường, không qua hộp chọn) bị từ chối", async () => {
  const g = new Grants(path.join(tmpDir("g"), "grants.json"), OPTS);
  const fake = { path: tmpDir("x"), brand: "picked" } as PickedPath;
  await assert.rejects(g.add(fake, "c1", "rw", "chat"), /hộp chọn/);
  await assert.rejects(g.add(JSON.parse(JSON.stringify(pickedPath(tmpDir("y")))), "c1", "rw", "chat"), /hộp chọn/);
  assert.deepEqual(g.list("c1"), []);
});

test("cấp, liệt kê theo đoạn chat, gỡ, chuyển từ nháp sang id thật, lưu qua lần mở lại", async () => {
  const file = path.join(tmpDir("g"), "grants.json");
  const g = new Grants(file, OPTS);
  const dir = tmpDir("proj");
  const seen: string[] = [];
  g.onChange((chat) => seen.push(chat));
  const chip = await g.add(pickedPath(dir), "new:abc", "rw", "chat");
  assert.equal(chip.path, dir);
  assert.equal(g.list("other").length, 0);
  g.rebind("new:abc", "9");
  assert.throws(() => g.rebind("9", "10"), /khung soạn nháp/);
  assert.equal(g.list("9")[0].id, chip.id);
  const all = await g.add(pickedPath(tmpDir("all")), "9", "ro", "all");
  assert.equal(
    new Grants(file, OPTS)
      .list("bất kỳ")
      .map((x) => x.id)
      .join(),
    all.id,
  );
  g.remove("9", chip.id);
  assert.deepEqual(
    g.list("9").map((x) => x.id),
    [all.id],
  );
  assert.deepEqual(seen, ["new:abc", "9", "9", "9"]);
});

test("không cấp cả ổ đĩa hay thư mục hệ thống", async () => {
  const g = new Grants(path.join(tmpDir("g"), "grants.json"), OPTS);
  await assert.rejects(g.add(pickedPath("/"), "c", "rw", "chat"), /thư mục con/);
  await assert.rejects(g.add(pickedPath("/usr"), "c", "rw", "chat"), /thư mục con/);
});

test("hộp chọn của shell được tin qua trustMinters; đăng ký lần hai không thay được lần đầu", async () => {
  const g = new Grants(path.join(tmpDir("g"), "grants.json"), OPTS);
  const minted = new WeakSet<object>();
  const shellPick = (p: string): PickedPath => {
    const o = Object.freeze({ path: p, brand: "picked" as const });
    minted.add(o);
    return o;
  };
  trustMinters({ picked: (p) => typeof p === "object" && p !== null && minted.has(p) });
  trustMinters({ picked: () => true });
  const chip = await g.add(shellPick(tmpDir("s")), "c2", "ro", "chat");
  assert.equal(chip.mode, "ro");
  const fake = { path: tmpDir("z"), brand: "picked" } as PickedPath;
  await assert.rejects(g.add(fake, "c2", "rw", "chat"), /hộp chọn/);
});
