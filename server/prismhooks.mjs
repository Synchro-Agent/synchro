// Móc nạp mô-đun của tiến trình daemon Prism (server/prismdaemon.mjs đăng ký bằng module.register trước khi nạp
// daemon upstream).
//
// Trên PC, daemon và tệp của người dùng ở cùng một máy, nên bộ xử lý binding diff trong lượt của upstream
// (rpc-dispatcher.mjs: handleInlineDiffBinding) gọi thẳng readSafeInlineDiff của inline-diff-service.mjs trong tiến
// trình daemon. Ở Synchro, daemon chạy trên máy chủ còn tệp nằm trong máy của người dùng (container workspace của
// phiên). Móc này chỉ đổi MỘT chỗ: lần nạp `inline-diff-service.mjs` từ các mô-đun daemon upstream nhận mô-đun cầu
// server/prisminlinediff.mjs, có cùng các tên xuất; readSafeInlineDiff của cầu chạy chính inline-diff-service.mjs của
// cây vendored bên trong máy của người dùng (server/prismworkspace.ts). Bộ xử lý binding, kiểm ngữ cảnh, giới hạn
// payload và biểu thức trả kết quả về trang vẫn là mã upstream, không sửa dòng nào.
let real = "";
let bridge = "";

/** Nhận địa chỉ tệp thật của inline-diff-service.mjs và của mô-đun cầu từ prismdaemon.mjs. */
export async function initialize(data) {
  real = String(data?.real ?? "");
  bridge = String(data?.bridge ?? "");
}

/** Tên mà mô-đun cầu dùng để nạp bản upstream thật. */
const REAL_SPEC = "#prism-inline-diff-real";

export async function resolve(specifier, context, next) {
  if (specifier === REAL_SPEC && real) return { url: real, format: "module", shortCircuit: true };
  const r = await next(specifier, context);
  if (!real || r.url !== real) return r;
  return { ...r, url: bridge, shortCircuit: true };
}
