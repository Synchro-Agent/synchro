// Tùy chọn của app (prefs.ts): dữ liệu hỏng về mặc định, ghi rồi đọc lại.
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_PREFS, parsePrefs, PrefStore, validHotkey } from "../../src/main/prefs";

test("parsePrefs: rác hay sai kiểu thì về mặc định của từng trường", () => {
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs("x"), DEFAULT_PREFS);
  const p = parsePrefs({
    lang: "fr", theme: "neon", openAtLogin: "yes", panelWidth: 99999, hotkeys: { quick: "rm -rf /",
      pause: "Alt+Command+P" },
    recentFolders: ["/Users/a/x", "relative", 3], channel: "nightly", window: { width: 100, height: 100 },
  });
  assert.equal(p.lang, null);
  assert.equal(p.theme, "system");
  assert.equal(p.openAtLogin, false);
  assert.equal(p.panelWidth, 900);
  assert.equal(p.hotkeys.quick, DEFAULT_PREFS.hotkeys.quick);
  assert.deepEqual(p.recentFolders, ["/Users/a/x"]);
  assert.equal(p.channel, "stable");
  assert.deepEqual(p.window, { width: 760, height: 520, x: undefined, y: undefined });
});

test("bề ngang riêng của từng khung: giữ số hợp lệ, bỏ rác, kẹp trong giới hạn", () => {
  assert.deepEqual(parsePrefs({ panelWidths: { simulator: 620, files: 10, notes: "rộng" } }).panelWidths,
    { simulator: 620, files: 320 });
  assert.deepEqual(parsePrefs({ panelWidths: [1, 2] }).panelWidths, {});
});

test("validHotkey", () => {
  assert.ok(validHotkey("Alt+Space"));
  assert.ok(validHotkey("Alt+Command+P"));
  assert.ok(validHotkey("CommandOrControl+Shift+K"));
  assert.ok(!validHotkey("Alt+Space; rm"));
  assert.ok(!validHotkey(""));
  assert.ok(!validHotkey(42));
});

test("PrefStore ghi tệp, đọc lại, báo thay đổi; tệp hỏng không làm hỏng app", () => {
  const dir = mkdtempSync(join(tmpdir(), "synchro-prefs-"));
  const s = new PrefStore(dir);
  let seen = 0;
  s.onChange(() => seen++);
  s.set({ theme: "dark", panelWidth: 500 });
  assert.equal(seen, 1);
  assert.equal(JSON.parse(readFileSync(join(dir, "prefs.json"), "utf8")).theme, "dark");
  assert.equal(new PrefStore(dir).get().panelWidth, 500);
  writeFileSync(join(dir, "prefs.json"), "{hỏng");
  assert.deepEqual(new PrefStore(dir).get(), DEFAULT_PREFS);
});
