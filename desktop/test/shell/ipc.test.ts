// Kiểm senderFrame theo vùng (ipc.ts): trang web chỉ gọi được kênh desk:*, view cục bộ chỉ gọi kênh có tên view của nó.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { callAllowed, Ipc, viewMatches, zoneOf } from "../../src/main/ipc";

const WEB = "https://synchro.net.nz";

test("zoneOf: nguồn máy chủ là web, app://local là view theo thư mục", () => {
  assert.deepEqual(zoneOf("https://synchro.net.nz/#c=1", WEB), { zone: "web" });
  assert.deepEqual(zoneOf("app://local/dock/index.html", WEB), { zone: "local", view: "dock" });
  assert.deepEqual(zoneOf("app://local/panels/terminal/index.html?x=1", WEB), { zone: "local",
    view: "panels/terminal" });
  assert.deepEqual(zoneOf("app://local/panels/files/list.html", WEB), { zone: "local", view: "panels/files" });
  assert.equal(zoneOf("https://evil.example/", WEB), null);
  assert.equal(zoneOf("https://synchro.net.nz.evil.example/", WEB), null);
  assert.equal(zoneOf("http://synchro.net.nz/", WEB), null);
  assert.equal(zoneOf("app://other/dock/", WEB), null);
  assert.equal(zoneOf("app://local/", WEB), null);
  assert.equal(zoneOf("not a url", WEB), null);
});

test("viewMatches: tên đầy đủ, view con, tên ngắn của khung", () => {
  assert.ok(viewMatches("panels/terminal", ["terminal"]));
  assert.ok(viewMatches("panels/files", ["panels"]));
  // Không còn trang cài đặt cục bộ: tên ngắn không khớp một view settings/… lạ.
  assert.ok(!viewMatches("settings/account", ["account"]));
  assert.ok(viewMatches("approval", ["approval"]));
  assert.ok(!viewMatches("panels/files", ["terminal"]));
  assert.ok(!viewMatches("dockbar", ["dock"]));
  assert.ok(!viewMatches("welcome", []));
});

test("callAllowed: web không gọi được kênh cục bộ, kể cả khi liệt kê nhầm", () => {
  const web = zoneOf(WEB + "/", WEB);
  assert.ok(callAllowed("desk:status", ["web"], web));
  assert.ok(!callAllowed("desk:status", ["dock"], web));
  assert.ok(!callAllowed("shell:panel", ["web", "dock"], web));
  assert.ok(!callAllowed("agent:approve", ["web"], web));
  const dock = zoneOf("app://local/dock/index.html", WEB);
  assert.ok(callAllowed("shell:panel", ["dock"], dock));
  assert.ok(!callAllowed("shell:panel", ["welcome"], dock));
  assert.ok(callAllowed("desk:status", ["web", "dock"], dock));
  assert.ok(!callAllowed("bad channel!", ["dock"], dock));
  assert.ok(!callAllowed("desk:status", ["web"], null));
});

test("Ipc.allows: chỉ webContents đã đăng ký, chỉ khung chính, URL phải khớp view đã gắn", () => {
  const ipc = new Ipc(() => WEB);
  const fake = (id: number) => ({ id, once: () => undefined });
  const webWc = fake(1);
  const dockWc = fake(2);
  ipc.register(webWc as never, "web");
  ipc.register(dockWc as never, "dock");
  assert.ok(ipc.allows("desk:status", ["web"], { wc: webWc, frameUrl: WEB + "/", isMain: true }));
  // iframe (artifact) trong trang web: không có quyền gọi gì.
  assert.ok(!ipc.allows("desk:status", ["web"], { wc: webWc, frameUrl: WEB + "/x", isMain: false }));
  // webContents lạ (cửa sổ trang tự mở…): bị từ chối dù URL là nguồn Synchro.
  assert.ok(!ipc.allows("desk:status", ["web"], { wc: fake(9), frameUrl: WEB + "/", isMain: true }));
  // View web bị điều hướng sang app://local (không thể bằng phân vùng, nhưng vẫn chặn ở đây): không thành view cục bộ.
  assert.ok(!ipc.allows("shell:panel", ["dock"], { wc: webWc, frameUrl: "app://local/dock/index.html",
    isMain: true }));
  assert.ok(ipc.allows("shell:panel", ["dock"], { wc: dockWc, frameUrl: "app://local/dock/index.html",
    isMain: true }));
  // Khay khung bị điều hướng sang trang khác: mất quyền của khay khung.
  assert.ok(!ipc.allows("shell:panel", ["dock"], { wc: dockWc, frameUrl: "app://local/welcome/index.html",
    isMain: true }));
  assert.ok(!ipc.allows("shell:panel", ["dock"], { wc: dockWc, frameUrl: WEB + "/", isMain: true }));
});
