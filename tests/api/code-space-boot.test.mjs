// Đoạn mã khởi động viết dưới dạng chuỗi của /code phải giữ nguyên giá trị sau khi bộ nén của bản dựng production xử
// lý. Bộ nén nối nhầm nhiều chuỗi mẫu cùng chèn hằng (đánh rơi phần chữ ở giữa), lỗi chỉ lộ ở bản production: đoạn
// đặt màu sáng / tối từng thành mã hỏng mà bản phát triển vẫn chạy đúng.
// Cách kiểm: nén từng mô-đun bằng chính bộ nén của Next, chạy cả hai bản, so giá trị xuất ra; rồi chạy thử đoạn khởi
// động với từng lựa chọn màu.
// Chạy: node tests/api/code-space-boot.test.mjs (không cần Synchro giả lập).
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const req = createRequire(path.join(ROOT, "package.json"));
const ts = req("typescript");
const swc = req("next/dist/build/swc");
await swc.loadBindings();

const toJs = (file, module) => ts.transpileModule(fs.readFileSync(path.join(ROOT, file), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module } }).outputText;
/** Chạy mã CommonJS và trả các giá trị xuất ra. */
function run(code) {
  const m = { exports: {} };
  new Function("module", "exports", "require", code)(m, m.exports, req);
  return m.exports;
}
async function pair(file) {
  const { code } = await swc.minify(toJs(file, ts.ModuleKind.ESNext), { compress: true, mangle: true, module: true });
  const cjs = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS } }).outputText;
  return [run(toJs(file, ts.ModuleKind.CommonJS)), run(cjs)];
}

test("giá trị xuất ra không đổi sau khi nén", async () => {
  const [plain, packed] = await pair("ui/codespace/hostthemeboot.ts");
  assert.deepEqual(packed, plain);
});

test("đoạn khởi động đặt đúng màu cho từng lựa chọn, cả bản đã nén", async () => {
  const cases = [["dark", false, "dark"], ["dark", true, "dark"], ["light", true, "light"], [null, true, "light"],
    ["auto", true, "dark"], ["auto", false, "light"]];
  for (const { HOST_THEME_BOOT } of await pair("ui/codespace/hostthemeboot.ts")) {
    for (const [saved, systemDark, want] of cases) {
      const document = { documentElement: { dataset: {} } };
      vm.runInNewContext(HOST_THEME_BOOT, { document, console,
        localStorage: { getItem: (k) => k === "theme" ? saved : null }, matchMedia: () => ({ matches: systemDark }) });
      assert.equal(document.documentElement.dataset.theme, want, `${saved}, hệ thống ${systemDark ? "tối" : "sáng"}`);
      // Cờ này giữ kiểu nút, ô nhập của trang chat ở ngoài /code.
      assert.equal(document.documentElement.dataset.codeSpace, "");
    }
  }
});
