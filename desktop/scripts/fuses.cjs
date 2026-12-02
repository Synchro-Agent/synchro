// Hook afterPack của electron-builder: lật fuse của Electron trong bản đóng gói, trước khi ký (after-sign.cjs ký lại
// ad-hoc, hay electron-builder ký Developer ID). Mặc định của Electron để mở những đường mà tiến trình khác trên máy
// (kể cả lệnh shell do model bị tiêm chạy) dùng để mượn danh Synchro:
// - RunAsNode / NODE_OPTIONS / --inspect: chạy mã JS tùy ý bằng chính tệp Synchro, nên mang theo quyền TCC (Trợ năng,
//   Ghi màn hình, Apple Events, Tài liệu…) và qua được ACL Keychain của các mục của Synchro (khóa thiết bị) không hỏi.
// - Cookie không mã hóa: phiên đăng nhập desktop nằm trần trong Partitions/synchro/Cookies.
// - Không kiểm toàn vẹn app.asar, nạp app ngoài asar: thay mã của app mà chữ ký vẫn còn.
// - Đặc quyền file://: app không dùng file://, nên không cho.
// check-fuses.mjs đọc lại dây fuse của bản đã dựng theo đúng bảng này.
const { join } = require("node:path");

// Tên fuse (FuseV1Options của @electron/fuses) → giá trị bắt buộc.
const REQUIRED = {
  RunAsNode: false,
  EnableCookieEncryption: true,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
  GrantFileProtocolExtraPrivileges: false,
};

/** Cấu hình cho flipFuses, dựng từ REQUIRED theo enum của @electron/fuses. */
function fuseConfig(fuses) {
  const cfg = {
    version: fuses.FuseVersion.V1,
    // after-sign.cjs (hay electron-builder khi có chứng chỉ) ký lại cả gói ngay sau đó.
    resetAdHocDarwinSignature: false,
  };
  for (const [name, on] of Object.entries(REQUIRED)) cfg[fuses.FuseV1Options[name]] = on;
  return cfg;
}

// Giá trị một ô trong dây fuse (FuseState của @electron/fuses, gói không xuất enum này): ký tự "1" bật, "0" tắt.
const FUSE_ON = 49;
const FUSE_OFF = 48;

/** Fuse lệch so với REQUIRED trong dây đã đọc (getCurrentFuseWire): mảng "Tên=đang có (cần …)". */
function fuseProblems(fuses, wire) {
  const out = [];
  for (const [name, want] of Object.entries(REQUIRED)) {
    const st = wire[fuses.FuseV1Options[name]];
    const on = st === FUSE_ON;
    const off = st === FUSE_OFF;
    if ((want && on) || (!want && off)) continue;
    const now = st === undefined ? "thiếu" : on ? "bật" : "tắt";
    out.push(`${name}=${now} (cần ${want ? "bật" : "tắt"})`);
  }
  return out;
}

exports.REQUIRED = REQUIRED;
exports.fuseConfig = fuseConfig;
exports.fuseProblems = fuseProblems;

// Tệp mà flipFuses sửa: gói .app trên macOS, tệp .exe trên Windows (bản Windows dựng sau, cùng bảng fuse).
const EXT = { darwin: ".app", mas: ".app", win32: ".exe" };

exports.default = async function afterPack(ctx) {
  const ext = EXT[ctx.electronPlatformName];
  if (!ext) throw new Error(`Chưa có cách lật fuse cho ${ctx.electronPlatformName}`);
  const fuses = require("@electron/fuses");
  const app = join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}${ext}`);
  console.log(`  • lật fuse của Electron ${app}`);
  await fuses.flipFuses(app, fuseConfig(fuses));
  const bad = fuseProblems(fuses, await fuses.getCurrentFuseWire(app));
  if (bad.length) throw new Error(`Fuse chưa đúng sau khi lật: ${bad.join(", ")}`);
};
