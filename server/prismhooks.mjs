// SPDX-License-Identifier: GPL-3.0-only
// Móc nạp mô-đun của tiến trình daemon Prism (server/prismdaemon.mjs đăng ký bằng module.register trước khi nạp
// daemon upstream).
//
// Trên PC, daemon và tệp của người dùng ở cùng một máy, nên mã upstream mở tệp ngay trong tiến trình daemon. Ở Synchro,
// daemon chạy trên máy chủ còn tệp nằm trong máy của người dùng (container workspace của phiên). Móc này chỉ đổi BA
// chỗ nạp, mọi dòng mã upstream giữ nguyên:
//   - `inline-diff-service.mjs` nạp từ các mô-đun daemon nhận mô-đun cầu server/prisminlinediff.mjs, cùng các tên
//     xuất; readSafeInlineDiff của cầu chạy chính inline-diff-service.mjs của cây vendored bên trong máy của người dùng
//     (server/prismworkspace.ts). Bộ xử lý binding, kiểm ngữ cảnh, giới hạn payload và biểu thức trả kết quả về trang
//     vẫn là mã upstream;
//   - `omni-server.mjs` nạp từ các mô-đun daemon nhận server/prismomni.mjs: cùng các tên xuất, lớp OmniServer kế thừa
//     lớp upstream và chỉ báo địa chỉ công khai (cùng origin với trang) thay địa chỉ loopback;
//   - `node:fs` mà chính omni-server.mjs nạp nhận server/prismomnifs.mjs: cùng các hàm nó gọi, đọc tệp trong workspace
//     của phiên thay ổ đĩa của máy chủ. Mọi kiểm tra đường dẫn, tệp nhạy cảm, token, sandbox vẫn của upstream.
let real = "", bridge = "", omni = "", omniBridge = "", omniFs = "";

/** Nhận địa chỉ các tệp upstream thật và của các mô-đun cầu từ prismdaemon.mjs. */
export async function initialize(data) {
  const s = (k) => String(data?.[k] ?? "");
  real = s("real"); bridge = s("bridge");
  omni = s("omni"); omniBridge = s("omniBridge"); omniFs = s("omniFs");
}

/** Tên mà các mô-đun cầu dùng để nạp bản upstream thật. */
const REAL_SPEC = "#prism-inline-diff-real", OMNI_SPEC = "#prism-omni-real";

export async function resolve(specifier, context, next) {
  if (specifier === REAL_SPEC && real) return { url: real, format: "module", shortCircuit: true };
  if (specifier === OMNI_SPEC && omni) return { url: omni, format: "module", shortCircuit: true };
  if (omni && context.parentURL === omni && (specifier === "node:fs" || specifier === "fs")) {
    return { url: omniFs, format: "module", shortCircuit: true };
  }
  const r = await next(specifier, context);
  if (real && r.url === real) return { ...r, url: bridge, shortCircuit: true };
  if (omni && r.url === omni) return { ...r, url: omniBridge, shortCircuit: true };
  return r;
}
