// Hook afterSign của electron-builder. build-dmg.sh --sign / --notarize: electron-builder đã ký Developer ID, hook này
// không làm gì; công chứng là bước riêng sau đó (scripts/notarize.sh).
// Không có chứng chỉ: ký ad-hoc (codesign --sign -) để app chạy được trên Apple Silicon, vì sửa Info.plist làm mất chữ
// ký gốc của Electron. Bản ad-hoc: macOS gắn quyền Screen Recording / Accessibility theo mã băm của bản dựng, dựng lại
// phải cấp lại.
const { execFileSync } = require("node:child_process");
const { join } = require("node:path");

exports.default = async function afterSign(ctx) {
  if (ctx.electronPlatformName !== "darwin") return;
  if (process.env.SYNCHRO_SIGNED === "1") return;
  const app = join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  const ent = join(__dirname, "..", "build", "entitlements.mac.plist");
  console.log(`  • ký ad-hoc ${app}`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", "--options", "runtime", "--entitlements", ent, app],
    { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
};
