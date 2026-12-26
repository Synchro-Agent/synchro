// Không còn cửa sổ Cài đặt riêng: menu, khay, liên kết synchro://settings/<trang> mở đúng mục trong Cài đặt của trang
// Synchro (hash #s=… mà trang đọc): máy chủ MCP sang Connectors, còn lại mục "This Mac".
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DESK_TAB, settingsHash, tabFor, WebSettings } from "../../src/main/websettings";

test("trang cũ của app → mục Cài đặt của trang Synchro", () => {
  assert.equal(DESK_TAB, "This Mac");
  for (const p of [undefined, null, "general", "updates", "activity", "folders", "permissions", "apps", "about"]) {
    assert.equal(tabFor(p), "This Mac", String(p));
  }
  assert.equal(tabFor("extensions"), "Connectors");
  assert.equal(tabFor("extension"), "Extension");
  assert.equal(settingsHash("updates"), "#s=This%20Mac");
  assert.equal(settingsHash("extensions"), "#s=Connectors");
});

test("WebSettings.open chỉ đổi hash của trang, không mở cửa sổ nào khác", () => {
  const seen: string[] = [];
  const w = new WebSettings((h) => seen.push(h));
  w.open("activity");
  w.open("extensions");
  w.open();
  assert.deepEqual(seen, ["#s=This%20Mac", "#s=Connectors", "#s=This%20Mac"]);
});
