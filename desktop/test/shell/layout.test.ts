// Bố cục cửa sổ chính (layout.ts) ở nhiều cỡ.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { APPROVAL_MAX_W, computeLayout, fitPanel, WEB_MIN } from "../../src/main/layout";

const base = { panel: { open: false, width: 440 }, approval: { open: false, height: 300 } };

test("không mở khung: web tràn viền, chiếm cả cửa sổ từ mép trên", () => {
  const L = computeLayout({ ...base, width: 1280, height: 820 });
  assert.ok(!("titlebar" in L));
  assert.deepEqual(L.web, { x: 0, y: 0, width: 1280, height: 820 });
  assert.deepEqual(L.overlay, L.web);
  assert.equal(L.dock, null);
  assert.equal(L.panel, null);
  assert.equal(L.approval, null);
});

test("mở khung: khay bên phải, nội dung khung trong khay, không chồng lên web", () => {
  const L = computeLayout({ ...base, width: 1280, height: 820, panel: { open: true, width: 500 } });
  assert.equal(L.web.width + (L.dock?.width ?? 0), 1280);
  assert.equal(L.dock?.x, L.web.width);
  assert.ok(L.panel && L.dock && L.panel.x > L.dock.x && L.panel.y > L.dock.y);
  assert.ok(L.panel && L.dock && L.panel.x + L.panel.width === L.dock.x + L.dock.width);
  assert.equal(L.dock?.y, 0);
  assert.equal(L.dock?.height, 820);
});

test("fitPanel: giữ 320–900 px và luôn chừa cho web", () => {
  assert.equal(fitPanel(100, 1600), 320);
  assert.equal(fitPanel(2000, 2400), 900);
  assert.equal(fitPanel(800, 1000), 1000 - WEB_MIN);
  assert.equal(fitPanel(500, 700), 700 - WEB_MIN);
  for (const w of [760, 900, 1280, 1920]) {
    const L = computeLayout({ ...base, width: w, height: 800, panel: { open: true, width: 900 } });
    assert.ok(L.web.width >= WEB_MIN, `web ${L.web.width} ở cửa sổ ${w}`);
  }
});

test("tấm duyệt nằm giữa vùng web, phía trên ô soạn tin, không rộng quá 720", () => {
  const L = computeLayout({ ...base, width: 1600, height: 900, approval: { open: true, height: 280 } });
  const a = L.approval!;
  assert.equal(a.width, APPROVAL_MAX_W);
  assert.equal(a.x + a.width / 2, L.web.x + L.web.width / 2);
  assert.ok(a.y + a.height <= L.web.y + L.web.height - 100);
  // Levitate: ô soạn cùng hàng nơi làm việc dưới nó cao khoảng 155 px, tấm duyệt không che chữ đang gõ.
  const lev = computeLayout({ ...base, width: 1280, height: 820, levitate: true, approval: { open: true, height: 340 } });
  assert.ok(lev.approval!.y + lev.approval!.height <= 820 - 160);
  const small = computeLayout({ ...base, width: 800, height: 400, approval: { open: true, height: 600 } }).approval!;
  assert.ok(small.y >= 8 && small.height >= 0 && small.width <= 800 - 32);
});
