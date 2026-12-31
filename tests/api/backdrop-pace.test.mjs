// Nhịp vẽ phông nền tự chỉnh theo máy (ui/backdrop/pace.ts), chạy với đồng hồ và khung hình giả: máy khoẻ giữ đủ nhịp,
// máy yếu xuống từng bậc tới đứng yên, bận chốc lát hay mở trang nặng không bị coi là yếu, thử lên lại có chừng mực,
// bậc nhớ theo máy.
import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../lib/ts.mjs";

const { makePace, TIERS } = (await loadTs(["ui/backdrop/pace"]))["ui/backdrop/pace"];
const mem = (init) => { const m = new Map(init); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

// Chạy khung hình cách nhau gap(i) ms trong total ms; trả số lần đổi bậc.
function rig(store = mem()) {
  const c = { wall: 1_000_000, t: 1000 };
  const pace = makePace(() => c.wall, store);
  const run = (gap, total) => {
    let n = 0;
    for (let i = 0, end = c.t + total; c.t < end; i++) {
      const g = typeof gap === "function" ? gap(i) : gap;
      c.t += g; c.wall += g;
      if (pace.frame(c.t)) n++;
    }
    return n;
  };
  return { c, pace, run, store };
}

test("màn 60Hz, 120Hz chạy đủ và 120Hz chỉ đạt 60: giữ bậc đầy đủ", () => {
  for (const gap of [16.7, 8.3, (i) => (i % 9 ? 8.3 : 16.7), 16.7]) {
    const r = rig();
    assert.equal(r.run(gap, 60_000), 0);
    assert.equal(r.pace.tier, 0);
  }
});

test("lẻ tẻ khung hình trễ hay một lần khựng dài không xuống bậc", () => {
  const r = rig();
  r.run((i) => (i % 6 ? 16.7 : 50), 30_000);
  assert.equal(r.pace.tier, 0);
  r.run(60, 1200); r.run(16.7, 5000); r.run(900, 3600); r.run(16.7, 5000);
  assert.equal(r.pace.tier, 0);
});

test("trang đang mở nặng: phần được bỏ qua không tính", () => {
  const r = rig();
  r.pace.skip(r.c.t, 4000);
  r.run(80, 3900);
  assert.equal(r.pace.tier, 0);
});

test("máy yếu: xuống lần lượt từng bậc tới đứng yên, mỗi bậc trong vài giây", () => {
  const r = rig();
  let t0 = r.c.t;
  for (let tier = 1; tier < TIERS.length; tier++) {
    while (r.pace.tier < tier) { r.run(50, 100); assert.ok(r.c.t - t0 < 5000, `bậc ${tier} quá lâu`); }
    t0 = r.c.t;
  }
  assert.equal(r.pace.now.fps, 0);
  assert.equal(r.pace.gpuSlow(), false);
});

test("chế độ tiết kiệm pin khóa 30 khung mỗi giây: dừng ở bậc nửa nhịp, phông không đứng yên", () => {
  const r = rig();
  r.run((i) => 33.3 + (i % 3 - 1), 120_000);
  assert.deepEqual(r.pace.now, { px: 0.5, fps: 30 });
  // Cùng trung bình đó nhưng lúc nhanh lúc chậm là máy hụt hơi: vẫn xuống tới đứng yên.
  r.run((i) => (i % 2 ? 17 : 50), 6000);
  assert.equal(r.pace.now.fps, 0);
});

test("bậc nhớ theo máy, mở lại vẫn ở bậc đó; dữ liệu hỏng thì về bậc đầy đủ", () => {
  const r = rig();
  r.run(50, 4000);
  assert.equal(r.pace.tier, 1);
  assert.equal(makePace(() => r.c.wall, r.store).tier, 1);
  for (const bad of ["{", '{"tier":9,"wait":1,"at":1}', '"x"', "null"]) {
    assert.equal(makePace(() => 5, mem([["sy:bd-pace", bad]])).tier, 0);
  }
  assert.equal(makePace(() => 5, null).tier, 0);
});

test("thử lên lại sau ba phút; trễ lại thì lần sau đợi gấp đôi, chạy ổn thì ở lại", () => {
  const r = rig();
  r.run(50, 4000);
  assert.equal(r.pace.retry(), false);
  r.c.wall += 3 * 60_000;
  assert.equal(r.pace.retry(), true);
  assert.equal(r.pace.tier, 0);
  r.run(50, 4000);
  assert.equal(r.pace.tier, 1);
  r.c.wall += 3 * 60_000 + 1000;
  assert.equal(r.pace.retry(), false);
  r.c.wall += 3 * 60_000;
  assert.equal(r.pace.retry(), true);
  r.run(16.7, 120_000);
  assert.equal(r.pace.tier, 0);
});
