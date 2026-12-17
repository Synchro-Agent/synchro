// Loader webpack của tests/lib/uibundle.mjs: dịch TypeScript / TSX bằng chính TypeScript của dự án; tệp CSS thành
// mô-đun rỗng (bài kiểm tự nạp CSS của ứng dụng bằng thẻ <style>).
const ts = require("typescript");
module.exports = function (src) {
  if (/\.css$/.test(this.resourcePath)) return "";
  return ts.transpileModule(src, { fileName: this.resourcePath, compilerOptions: {
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
};
