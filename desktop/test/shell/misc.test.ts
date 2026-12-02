// Giao thức app://local, máy chủ, cập nhật, menu hai ngôn ngữ, cổng tạo PickedPath / LocalGesture, nội dung nhập nhanh.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { lang, pickLang, setLang, t } from "../../src/i18n";
import { isGesture, mintGesture } from "../../src/main/gesture";
import { localPath } from "../../src/main/localproto";
import {
  appMenuTemplate, phaseLabel, trayTemplate, trayTitle, type MenuActions, type MenuState,
} from "../../src/main/menu";
import { isPanelId, validPanelSpec } from "../../src/main/panels";
import { isPicked } from "../../src/main/pickers";
import { validCompose } from "../../src/main/quickentry";
import { chooseServer, DEFAULT_SERVER, normalizeServer } from "../../src/main/server";
import { newer, ymlVersion } from "../../src/main/updater";

test("localPath: chỉ phục vụ trong thư mục giao diện", () => {
  const root = "/app/dist/ui";
  assert.equal(localPath("app://local/dock/index.html", root), "/app/dist/ui/dock/index.html");
  assert.equal(localPath("app://local/dock/", root), "/app/dist/ui/dock/index.html");
  assert.equal(localPath("app://local/../../etc/passwd", root), "/app/dist/ui/etc/passwd");
  // %2e%2e là ".." đã mã hóa: trình phân tích URL coi như đoạn chấm, kết quả vẫn bị giữ trong thư mục giao diện.
  assert.equal(localPath("app://local/%2e%2e/%2e%2e/etc/passwd", root), "/app/dist/ui/etc/passwd");
  for (const raw of ["app://local/a/%2e%2e%2f%2e%2e%2f%2e%2e%2fetc", "app://local/x/..%2f..%2f..%2fetc"]) {
    const p = localPath(raw, root);
    assert.ok(p === null || p.startsWith(root + "/"), raw);
  }
  assert.equal(localPath("app://local/a%00b", root), null);
  assert.equal(localPath("app://local/a%5c..%5cb", root), null);
  assert.equal(localPath("app://evil/dock/index.html", root), null);
  assert.equal(localPath("https://local/x", root), null);
});

test("normalizeServer / chooseServer", () => {
  assert.equal(normalizeServer("https://synchro.net.nz/abc"), DEFAULT_SERVER);
  assert.equal(normalizeServer("http://localhost:3200/"), "http://localhost:3200");
  assert.equal(normalizeServer("http://example.com"), null);
  assert.equal(normalizeServer("https://u:p@example.com"), null);
  assert.equal(normalizeServer("javascript:alert(1)"), null);
  assert.deepEqual(chooseServer(undefined, null), { origin: DEFAULT_SERVER, isDefault: true, source: "default" });
  assert.deepEqual(chooseServer("http://localhost:3200", null), { origin: "http://localhost:3200", isDefault: false,
    source: "env" });
  assert.equal(chooseServer("ftp://x", "https://staging.synchro.net.nz").origin, "https://staging.synchro.net.nz");
});

test("newer / ymlVersion", () => {
  assert.ok(newer("0.2.0", "0.1.9"));
  assert.ok(newer("1.0.0", "0.9.99"));
  assert.ok(!newer("0.1.0", "0.1.0"));
  assert.ok(!newer("0.1.0-beta.1", "0.1.0"));
  assert.equal(ymlVersion("version: 0.3.1\nfiles:\n  - url: a.zip\n"), "0.3.1");
  assert.equal(ymlVersion("files: []"), null);
});

const noop = () => undefined;
const acts: MenuActions = {
  about: noop, settings: noop, checkUpdates: noop, newChat: noop, quickEntry: noop, addFiles: noop, addFolder: noop,
  reload: noop,
  togglePanel: noop, pauseToggle: noop, openMain: noop, approvals: noop, activity: noop, quit: noop, devtools: noop,
};
const st = (o: Partial<MenuState>): MenuState => ({
  lang: "vi", phase: "online", pending: 0, paused: false, quickKey: "Alt+Space", pauseKey: "Alt+Command+P",
  devtools: false,
  panels: ["terminal"], testServer: null, ...o,
});
const labels = (items: { label?: string; submenu?: unknown }[]): string[] =>
  items.flatMap((i) => [i.label ?? "", ...(Array.isArray(i.submenu) ? labels(i.submenu) : [])]).filter(Boolean);

test("menu gốc và menu khay có đủ hai ngôn ngữ", () => {
  const vi = labels(appMenuTemplate(st({}), acts));
  const en = labels(appMenuTemplate(st({ lang: "en" }), acts));
  assert.ok(vi.includes("Thoát Synchro") && en.includes("Quit Synchro"));
  assert.ok(vi.includes("Terminal") && en.includes("Terminal"));
  assert.equal(vi.length, en.length);
  // Mọi nhãn tiếng Việt có dấu đều đã được dịch.
  const viOnly = en.filter((l) => /[àáảãạăâđèéẻẽẹêìíỉĩịòóỏõọôơùúủũụưỳýỷỹỵ]/i.test(l));
  assert.deepEqual(viOnly, []);
  assert.ok(!vi.includes("Công cụ nhà phát triển"));
  assert.ok(labels(appMenuTemplate(st({ devtools: true }), acts)).includes("Công cụ nhà phát triển"));
  const tray = labels(trayTemplate(st({ lang: "en", pending: 3, paused: true }), acts));
  assert.ok(tray.includes("Pending Approvals (3)"));
  assert.ok(tray.includes("Resume Synchro on This Mac"));
  const trayEnAll = labels(trayTemplate(st({ lang: "en", phase: "offline" }), acts));
  assert.deepEqual(trayEnAll.filter((l) => /[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/i.test(l)), []);
  assert.equal(phaseLabel("paused", "en"), "Paused");
});

test("khay luôn cho thấy trạng thái thật: tạm dừng, máy khóa, mất kết nối, máy chủ thử nghiệm", () => {
  assert.equal(trayTitle({ phase: "online", pending: 0 }), "", "chạy bình thường: biểu tượng sạch");
  assert.equal(trayTitle({ phase: "online", pending: 2 }), "2");
  assert.equal(trayTitle({ phase: "paused", pending: 0 }), "\u23F8\uFE0E");
  assert.equal(trayTitle({ phase: "locked", pending: 1 }), "\u23F8\uFE0E 1");
  assert.equal(trayTitle({ phase: "offline", pending: 0 }), "!");
  const official = labels(trayTemplate(st({}), acts));
  assert.ok(!official.some((l) => l.includes("thử nghiệm")), "bản chính thức không có dòng máy chủ thử nghiệm");
  const test = labels(trayTemplate(st({ testServer: "https://dev.example.test" }), acts));
  assert.ok(test.includes("Máy chủ thử nghiệm: https://dev.example.test"), test.join("|"));
  const testEn = labels(trayTemplate(st({ lang: "en", testServer: "https://dev.example.test" }), acts));
  assert.ok(testEn.includes("Test server: https://dev.example.test"), testEn.join("|"));
});

test("i18n: chọn ngôn ngữ theo hệ thống, thay biến, giữ tiếng Việt khi chưa có bản dịch", () => {
  assert.equal(pickLang(["vi-VN", "en-US"]), "vi");
  assert.equal(pickLang(["fr-FR", "en-GB"]), "en");
  assert.equal(pickLang(["ja-JP"]), "en");
  const prev = lang();
  setLang("en");
  assert.equal(t("Việc chờ duyệt ({n})", { n: 2 }), "Pending Approvals (2)");
  assert.equal(t("Chuỗi chưa dịch {x}", { x: 1 }), "Chuỗi chưa dịch 1");
  setLang("vi");
  assert.equal(t("Việc chờ duyệt ({n})", { n: 2 }), "Việc chờ duyệt (2)");
  setLang(prev);
});

test("PickedPath và LocalGesture không giả được bằng đối tượng tự dựng", () => {
  assert.ok(!isPicked({ path: "/etc", brand: "picked" }));
  assert.ok(!isPicked(null));
  assert.ok(!isGesture({ brand: "gesture", at: Date.now() }));
  const g = mintGesture("tray");
  assert.ok(isGesture(g));
  assert.ok(Object.isFrozen(g));
  assert.ok(!isGesture(g, Date.now() + 11_000));
});

test("khung chỉ trỏ vào trang cục bộ", () => {
  assert.ok(isPanelId("terminal") && isPanelId("simulator") && !isPanelId("shell"));
  assert.ok(validPanelSpec({ id: "terminal", title: "Terminal", icon: "Terminal", url: "app://local/panels/terminal/",
    order: 1 }));
  assert.ok(!validPanelSpec({ id: "terminal", title: "Terminal", icon: "x", url: "https://synchro.net.nz/",
    order: 1 }));
  assert.ok(!validPanelSpec({ id: "files", title: "Tệp", icon: "x", url: "app://local/../x", order: 1 }));
});

test("validCompose", () => {
  assert.ok(validCompose({ text: "hi", files: [], folder: null, send: true }));
  assert.ok(!validCompose({ text: 1, files: [], folder: null, send: true }));
  assert.ok(!validCompose({ text: "x".repeat(100_001), files: [], folder: null, send: true }));
  assert.ok(!validCompose({ text: "", files: new Array(21).fill({}), folder: null, send: true }));
  assert.ok(!validCompose(null));
});
