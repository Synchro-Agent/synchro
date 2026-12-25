// Ảnh gốc của bảng tuần hoàn từ trang demo của upstream (workbench/periodic-demo.html): trang độc lập nạp bản bàn phím
// 3D (periodic-picker.js) với chủ nhà giả riêng (__agPeriodicMockHost), không cần bộ tiêm hay daemon. Chỉ đọc bản clone
// upstream qua file://, Chrome ẩn với HOME giả; trang demo không tải gì từ mạng.
// Ghi <trạng thái>[-390]-goc.png vào PRISM_SHOT_DIR cho periodic-2d-open, periodic-dock-push (đế bảng mở, đẩy ô soạn
// lên) và periodic-mini-keycap (nút chọn của demo sau khi chọn), cùng periodic-demo.json: phím tắt của bản 3D đo bằng
// phím thật của Chrome (F bật / tắt sân khấu, Ctrl+F thì không; R chỉ đặt lại khi khung đã xoay).
//
// Chạy: PRISM_SHOT_DIR=<thư mục> node tests/prism-host/periodic-demo-shots.mjs
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openChrome, sleep } from "../prism-ref/lib.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const UP = process.env.PRISM_UPSTREAM ?? path.resolve(ROOT, "../../refs/obsidian-prism");
const OUT = process.env.PRISM_SHOT_DIR;
if (!OUT) throw new Error("cần PRISM_SHOT_DIR");
mkdirSync(OUT, { recursive: true });

const CTRL = 2;
const STAGE = `(({ open, stageMode }) => (open ? stageMode : 'đóng'))(window.__agPrismPeriodicPicker.getStatus())`;
const home = mkdtempSync(path.join(os.tmpdir(), "s13-demo-"));
// Bàn phím 3D vẽ bằng WebGL: Chrome ẩn dùng bộ dựng phần mềm SwiftShader (không cần GPU).
const chrome = await openChrome({ home, profile: path.join(home, "prof"), log: path.join(home, "chrome.log"),
  extraArgs: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const out = {};
try {
  const t = await chrome.newTab();
  await t.P("Page.enable"); await t.P("Runtime.enable");
  await t.P("Page.bringToFront");
  const errors = [];
  const logs = [];
  t.on("Runtime.consoleAPICalled", (p) => logs.push(p.args?.map((a) => a.value ?? a.description).join(" ")));
  t.on("Runtime.exceptionThrown", (p) => errors.push(p.exceptionDetails?.exception?.description ?? "lỗi trang"));
  const click = async (id) => {
    const c = await t.ev(`(() => { const b = document.getElementById(${JSON.stringify(id)})?.getBoundingClientRect();
      return b && b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
    if (!c) throw new Error("không thấy nút demo " + id);
    await t.click(c[0], c[1]);
    await sleep(1500);
  };
  const both = async (name) => {
    for (const [suffix, w, h, mobile] of [["", 1440, 900, false], ["-390", 390, 844, true]]) {
      await t.size(w, h, mobile);
      await sleep(1800);
      await t.shot(path.join(OUT, `${name}${suffix}-goc.png`));
    }
    await t.size(1440, 900, false);
    await sleep(1200);
  };
  await t.size(1440, 900, false);
  await t.navigate(pathToFileURL(path.join(UP, "workbench/periodic-demo.html")).href);
  await sleep(4000);
  // Mở đế bằng nút "呼出/收起底坞" của chính demo (demo gọi picker.open với nút chọn của nó). Lúc vừa nạp, bộ chọn 3D
  // còn giải nén vân bề mặt nên lần bấm đầu có thể chưa mở: bấm lại tối đa ba lần.
  const ensureOpen = async () => {
    for (let i = 0; i < 3 && !(await t.ev("window.__agPrismPeriodicPicker.isOpen()")); i++) {
      await click("btn-open-picker");
      await t.until("window.__agPrismPeriodicPicker.isOpen()", 6000);
    }
    await t.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 450 });
    await sleep(2500);
  };
  await ensureOpen();
  out.open = await t.ev(`({ mock: !!window.__agPeriodicMockHost, picker: !!window.__agPrismPeriodicPicker,
    webgl: !!document.createElement('canvas').getContext('webgl2'),
    root: !!document.getElementById('ag-prism-periodic-picker-root'),
    status: window.__agPrismPeriodicPicker?.getStatus?.() ?? null })`);
  await both("periodic-2d-open");
  await both("periodic-dock-push");

  // Phím tắt của bản 3D: đo bằng phím thật khi tiêu điểm không ở ô nhập.
  await t.ev("document.activeElement?.blur?.()");
  await ensureOpen();
  const keys = { start: await t.ev(STAGE) };
  await t.key("f", "KeyF", 70, CTRL); await sleep(1200);
  keys.afterCtrlF = await t.ev(STAGE);
  await t.key("f", "KeyF", 70); await sleep(1800);
  keys.afterF = await t.ev(STAGE);
  await t.key("f", "KeyF", 70); await sleep(1800);
  keys.afterFAgain = await t.ev(STAGE);
  keys.fToggles = keys.afterF !== keys.start && keys.afterFAgain === keys.start;
  keys.ctrlFIgnored = keys.afterCtrlF === keys.start;
  out.keys = keys;

  // Chọn một model không thuộc bảng (nút "Opus 会话" của demo) để nút chọn của demo mang huy hiệu phím nhỏ.
  await click("btn-mock-non-element");
  out.keycap = await t.ev(`[...document.querySelectorAll('.ag-pp-mini-keycap')].map((k) => k.textContent.trim())`);
  await both("periodic-mini-keycap");
  out.errors = errors.slice(0, 10);
  out.logs = logs.slice(-15);
} finally {
  await chrome.close?.();
  writeFileSync(path.join(OUT, "periodic-demo.json"), JSON.stringify(out, null, 2));
  rmSync(home, { recursive: true, force: true });
}
console.log(JSON.stringify(out));
process.exit(0);
