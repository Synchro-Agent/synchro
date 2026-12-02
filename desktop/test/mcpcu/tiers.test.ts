import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFileSync, writeFileSync } from "node:fs";
import { captureFilter, hiddenBundles, isHidden, refusal, sanitizeOverrides, tierOf } from "../../src/mcpcu/cu/tiers";
import { TierStore } from "../../src/mcpcu/cu/tierstore";
import { SIGNER, tmp } from "./util";

const none = { unblocked: [], blocked: [] };

test("app của Synchro và hộp xác thực của macOS là hard", () => {
  for (const app of [
    { bundleId: "nz.net.synchro.desktop", name: "Synchro" },
    { bundleId: "nz.net.synchro.desktop.helper" },
    { bundleId: "com.github.Electron" },
    { bundleId: "com.apple.SecurityAgent" },
    { bundleId: "com.apple.LocalAuthentication.UIAgent" },
    { name: "loginwindow" },
  ]) {
    assert.equal(tierOf(app, none).tier, "hard", JSON.stringify(app));
  }
});

test("quản lý mật khẩu, Cài đặt hệ thống, ngân hàng, ví bị chặn mặc định", () => {
  for (const app of [
    { bundleId: "com.apple.keychainaccess", name: "Keychain Access" },
    { bundleId: "com.1password.1password", name: "1Password" },
    { bundleId: "com.apple.systempreferences", name: "System Settings" },
    { bundleId: "vn.com.vietcombank.digibank", name: "Vietcombank" },
    { bundleId: "com.example.x", name: "ACB One" },
    { bundleId: "com.example.y", name: "Ví MoMo" },
    { bundleId: "com.ledger.live", name: "Ledger Live" },
  ]) {
    assert.equal(tierOf(app, none).tier, "blocked", JSON.stringify(app));
  }
});

test("không chặn nhầm vì một đoạn chữ nằm giữa từ", () => {
  assert.equal(tierOf({ bundleId: "com.example.mac", name: "MacBook Tools" }, none).tier, "full");
  assert.equal(tierOf({ bundleId: "com.example.cobank", name: "Cobanker" }, none).tier, "full");
});

test("terminal và trình duyệt chỉ xem, app chạy được mã ở mức code, app thường đủ quyền", () => {
  assert.equal(tierOf({ bundleId: "com.apple.Terminal", name: "Terminal" }, none).tier, "terminal");
  assert.equal(tierOf({ bundleId: "com.googlecode.iterm2", name: "iTerm2" }, none).tier, "terminal");
  for (const app of [
    { bundleId: "com.apple.ScriptEditor2", name: "Script Editor" },
    { bundleId: "com.apple.Automator", name: "Automator" },
    { bundleId: "com.apple.shortcuts", name: "Shortcuts" },
    { bundleId: "com.microsoft.VSCode", name: "Visual Studio Code" },
    { bundleId: "com.todesktop.230313mzl4w4u92", name: "Cursor" },
    { bundleId: "com.jetbrains.pycharm", name: "PyCharm" },
    { bundleId: "com.raycast.macos", name: "Raycast" },
    { name: "Alfred 5" },
    { bundleId: "com.apple.ActivityMonitor", name: "Activity Monitor" },
    { bundleId: "com.apple.dt.Xcode", name: "Xcode" },
  ]) {
    assert.equal(tierOf(app, none).tier, "code", JSON.stringify(app));
  }
  assert.equal(tierOf({ bundleId: "com.google.Chrome", name: "Google Chrome" }, none).tier, "view");
  assert.equal(tierOf({ bundleId: "com.apple.TextEdit", name: "TextEdit" }, none).tier, "full");
  assert.equal(tierOf({ bundleId: "com.apple.Numbers", name: "Numbers" }, none).tier, "full");
});

test("refusal theo mức và loại thao tác", () => {
  const term = tierOf({ bundleId: "com.apple.Terminal", name: "Terminal" }, none);
  assert.equal(refusal(term, "see", "Terminal"), null);
  // Một cú click trong Terminal (Shell › Lệnh mới…, Sửa › Dán) cũng chạy được lệnh: chỉ xem.
  for (const need of ["pointer", "rich", "keys"] as const) {
    assert.match(refusal(term, need, "Terminal") ?? "", /shell_run/, need);
  }
  const code = tierOf({ bundleId: "com.microsoft.VSCode" }, none);
  for (const need of ["see", "pointer", "rich", "keys"] as const) assert.equal(refusal(code, need, "VS Code"), null);
  const chrome = tierOf({ bundleId: "com.google.Chrome" }, none);
  assert.equal(refusal(chrome, "see", "Chrome"), null);
  assert.match(refusal(chrome, "pointer", "Chrome") ?? "", /browser_/);
  const kc = tierOf({ bundleId: "com.apple.keychainaccess" }, none);
  assert.match(refusal(kc, "see", "Keychain Access") ?? "", /bị chặn/);
  const self = tierOf({ bundleId: "nz.net.synchro.desktop" }, none);
  assert.match(refusal(self, "see", "Synchro") ?? "", /không bao giờ/);
});

test("mở khóa chỉ gỡ được mức blocked; app hard không mở khóa được kể cả khi sửa tệp", () => {
  const o = { unblocked: ["com.apple.keychainaccess"], blocked: [] };
  const kc = tierOf({ bundleId: "com.apple.keychainaccess" }, o);
  assert.equal(kc.tier, "full");
  assert.equal(kc.unblocked, true);
  const forged = sanitizeOverrides({ unblocked: ["nz.net.synchro.desktop", "com.apple.SecurityAgent"] });
  assert.deepEqual(forged.unblocked, []);
  assert.equal(tierOf({ bundleId: "nz.net.synchro.desktop" }, forged).tier, "hard");
});

test("TierStore lưu lựa chọn, không cho mở khóa app hard, app tự chặn thắng mọi mức", () => {
  const file = path.join(tmp(), "apps.json");
  const st = new TierStore(file, () => undefined, SIGNER);
  assert.equal(st.unblock({ bundleId: "nz.net.synchro.desktop" }), false);
  assert.equal(st.unblock({ bundleId: "com.apple.TextEdit", name: "TextEdit" }), false);
  assert.equal(st.unblock({ bundleId: "com.1password.1password" }), true);
  st.block({ name: "Numbers" });
  const again = new TierStore(file, () => undefined, SIGNER);
  assert.equal(again.info({ bundleId: "com.1password.1password" }).tier, "full");
  assert.equal(again.info({ bundleId: "com.apple.Numbers", name: "Numbers" }).tier, "blocked");
  again.unblockUser({ name: "numbers" });
  assert.equal(again.info({ bundleId: "com.apple.Numbers", name: "Numbers" }).tier, "full");
  again.reblock("com.1password.1password");
  assert.equal(again.info({ bundleId: "com.1password.1password" }).tier, "blocked");
});

test("ảnh chụp màn hình bỏ app hard và blocked, trừ app đã mở khóa", () => {
  const ids = hiddenBundles({ unblocked: ["com.1password.1password"], blocked: [{ bundleId: "com.Example.Secret" }] });
  assert.ok(ids.includes("nz.net.synchro.desktop"));
  assert.ok(ids.includes("com.apple.keychainaccess"));
  assert.ok(!ids.includes("com.1password.1password"));
  assert.ok(ids.includes("com.example.secret"));
});

test("app bị chặn theo tên (ngân hàng có bundle id lạ) mở khóa được khi biết tên, lưu theo bundle id", () => {
  const st = new TierStore(path.join(tmp(), "apps.json"), () => undefined, SIGNER);
  const vcb = { bundleId: "com.vcb.mobile", name: "Vietcombank" };
  assert.equal(st.info(vcb).tier, "blocked");
  assert.equal(st.unblock({ bundleId: "com.vcb.mobile" }), false, "thiếu tên thì không biết app này bị chặn");
  assert.equal(st.unblock(vcb), true);
  assert.equal(st.info(vcb).tier, "full");
  assert.equal(st.info(vcb).unblocked, true);
  assert.deepEqual(st.get().unblocked, ["com.vcb.mobile"]);
});

test("apps.json bị sửa ngoài Synchro: bỏ danh sách mở khóa, giữ danh sách tự chặn, báo tampered", () => {
  const file = path.join(tmp(), "apps.json");
  const st = new TierStore(file, () => undefined, SIGNER);
  st.block({ name: "Numbers" });
  assert.equal(new TierStore(file, () => undefined, SIGNER).tampered, false);
  // Một lệnh shell đã duyệt hay một máy chủ MCP sửa tệp để tự mở khóa Keychain Access.
  const raw = JSON.parse(readFileSync(file, "utf8")) as { body: string; sig: string };
  const body = JSON.parse(raw.body) as { unblocked: string[] };
  body.unblocked.push("com.apple.keychainaccess");
  writeFileSync(file, JSON.stringify({ body: JSON.stringify(body), sig: raw.sig }));
  const logs: string[] = [];
  const forged = new TierStore(file, (m) => logs.push(m), SIGNER);
  assert.equal(forged.tampered, true);
  assert.equal(forged.info({ bundleId: "com.apple.keychainaccess" }).tier, "blocked");
  assert.equal(forged.info({ bundleId: "com.apple.Numbers", name: "Numbers" }).tier, "blocked");
  assert.match(logs.join("\n"), /chữ ký sai/);
  // Tệp dạng cũ không ký cũng không được tin.
  writeFileSync(file, JSON.stringify({ unblocked: ["com.apple.keychainaccess"], blocked: [] }));
  const old = new TierStore(file, () => undefined, SIGNER);
  assert.equal(old.info({ bundleId: "com.apple.keychainaccess" }).tier, "blocked");
});

test("ảnh chụp và danh sách cửa sổ giấu cả app bị chặn theo tên và app người dùng chặn theo tên", () => {
  const o = { unblocked: ["com.vcb.mobile"], blocked: [{ name: "Sổ Lương" }] };
  const f = captureFilter(o);
  assert.deepEqual(f.excludeNames, ["sổ lương"]);
  assert.deepEqual(f.keepBundles, ["com.vcb.mobile"]);
  const re = new RegExp(f.excludeNamePattern, "iu");
  assert.ok(re.test("techcombank"));
  assert.ok(re.test("ví momo"));
  assert.ok(!re.test("macbook tools"));
  assert.equal(isHidden({ bundleId: "com.x.bank", name: "Momo" }, o), true);
  assert.equal(isHidden({ bundleId: "com.vcb.mobile", name: "Vietcombank" }, o), false, "đã mở khóa thì hiện");
  assert.equal(isHidden({ bundleId: "com.y", name: "Sổ Lương" }, o), true);
  assert.equal(isHidden({ bundleId: "com.apple.TextEdit", name: "TextEdit" }, o), false);
});
