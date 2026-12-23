// Hình học của chiếc máy trong khung "Thiết bị": cỡ nào cũng thấy trọn máy, hình trùng điểm ảnh thật; chọn máy mới nhất.
import assert from "node:assert/strict";
import test from "node:test";
import type { Body } from "../../src/xcode/body";
import { newestPhone, type SimDevice } from "../../src/xcode/dest";
import { fit, KEY_OUT, keyRect, PLAIN, shell, smooth } from "../../ui/panels/simulator/phone";

const PAD: Body = { ...PLAIN, w: 1032, h: 1376, scale: 2, corners: [30, 30, 30, 30], outer: [72, 72, 72, 72],
  bezel: { left: 45, right: 45, top: 45, bottom: 45 }, sensor: { kind: "none", w: 0, h: 0 } };
// Máy gập: bản lề bên trái, viền hai bên không bằng nhau.
const FOLD: Body = { ...PLAIN, w: 600, h: 840, corners: [8, 59, 59, 8], outer: [16, 77, 77, 16],
  bezel: { left: 30, right: 14, top: 18, bottom: 18 } };

test("máy luôn nằm trọn trong khung, đúng tỉ lệ, góc màn hình trùng điểm ảnh thật", () => {
  for (const b of [PLAIN, PAD, FOLD]) for (const turn of [0, 90, 180, 270]) for (const dpr of [1, 2]) {
    for (const [w, h] of [[320, 560], [320, 300], [480, 760], [901, 333], [1400, 900]]) {
      const f = fit(b, turn, { w, h }, dpr);
      const why = JSON.stringify({ w, h, turn, dpr, f });
      const out = KEY_OUT * f.k;
      assert.ok(f.seen.x - out >= 0 && f.seen.y - out >= 0 && f.seen.x + f.seen.w + out <= w
        && f.seen.y + f.seen.h + out <= h, why);
      const s = f.screen;
      assert.ok(s.x > f.seen.x && s.y > f.seen.y && s.x + s.w < f.seen.x + f.seen.w
        && s.y + s.h < f.seen.y + f.seen.h, why);
      const long = Math.max(s.w, s.h) * dpr;
      assert.ok(Math.abs(long - Math.round(long)) < 1e-6 && Math.abs(s.x * dpr - Math.round(s.x * dpr)) < 1e-6
        && Math.abs(s.y * dpr - Math.round(s.y * dpr)) < 1e-6, why);
      assert.ok(Math.abs(Math.min(s.w, s.h) / Math.max(s.w, s.h) - b.w / b.h) < 1e-9, why);
      // Xoay quanh tâm thân máy thì ra đúng chỗ đang thấy.
      assert.ok(Math.abs(f.box.x + f.box.w / 2 - f.seen.x - f.seen.w / 2) < 1e-6, why);
    }
  }
  const up = fit(FOLD, 0, { w: 480, h: 760 }).screen;
  const down = fit(FOLD, 180, { w: 480, h: 760 }).screen;
  assert.ok(up.x > down.x, "viền dày đổi bên khi lật ngược máy");
});

test("góc cong dần: góc vuông khi không bo, không vượt quá nửa cạnh, luôn là số", () => {
  const box = { x: 0, y: 0, w: 100, h: 200 };
  assert.match(smooth(box, [0, 0, 0, 0]), /^M100\.000 0\.000C100\.000 0\.000/);
  for (const r of [10, 50, 500]) {
    const d = smooth(box, [r, r, r, r]);
    assert.ok(!d.includes("NaN") && d.endsWith("Z"));
    for (const n of d.match(/-?\d+\.\d+/g)!) assert.ok(Number(n) >= -0.01 && Number(n) <= 200.01, d);
  }
});

test("nút cứng nằm ở mép, số âm tính từ góc bên kia", () => {
  const { w, h } = shell(PLAIN);
  const k = { ...PLAIN.keys[0], along: -100, length: 40 };
  assert.deepEqual(keyRect(PLAIN, k), { x: -KEY_OUT, y: h - 140, w: KEY_OUT + 1, h: 40 });
  assert.equal(keyRect(PLAIN, { ...k, side: "right" }).x, w - 1);
  const home = keyRect(PLAIN, { ...k, side: "bottom" });
  assert.equal(home.x + home.w / 2, w / 2);
});

test("máy mặc định là iPhone đời mới nhất của iOS mới nhất, không phải bản Max hay iPad", () => {
  const d = (name: string, os: string): SimDevice => ({ udid: name + os, name, os, type: name, booted: false });
  const list = [d("iPhone 17", "27.3"), d("iPhone 18 Pro Max", "27.3"), d("iPhone 18 Pro", "27.3"),
    d("iPhone 18 Pro", "26.0"), d("iPad Pro 13-inch (M5)", "27.3"), d("iPhone Air", "27.3")];
  assert.equal(newestPhone(list)?.udid, "iPhone 18 Pro27.3");
  assert.equal(newestPhone([list[4]]), undefined);
});
