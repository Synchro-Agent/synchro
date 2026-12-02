// Biểu tượng của Synchro Desktop, vẽ từ hình học của bộ nhận diện v4 "Lệch pha" (cùng số đo với tools/brand-icons.mjs):
// hai nửa đĩa bán kính R lệch nhau R, mark cao 3R, khe R/6 (cỡ nhỏ R/4).
// - build/icon.icns: ô Carbon bo góc theo lưới biểu tượng macOS (824/1024, góc 185), mark Ivory cao 54% ô.
// - build/trayTemplate.png, trayTemplate@2x.png: mark đơn sắc trên nền trong suốt, ảnh template để macOS tự đổi màu
//   thanh menu.
// Dùng sharp của web (node_modules ở thư mục gốc repo) và iconutil của macOS. Chạy lại khi đổi logo: npm run icons
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const sharp = createRequire(join(ROOT, "..", "package.json"))("sharp");
const CARBON = "#111210";
const IVORY = "#EEECE5";

const halves = (cx, cy, r, g) =>
  `M${cx - g} ${cy - 1.5 * r}A${r} ${r} 0 0 0 ${cx - g} ${cy + 0.5 * r}Z`
  + `M${cx + g} ${cy - 0.5 * r}A${r} ${r} 0 0 1 ${cx + g} ${cy + 1.5 * r}Z`;

function appIconSvg(n) {
  const s = n / 1024;
  const pad = 100 * s;
  const side = 824 * s;
  const r = (side * 0.54) / 3;
  const g = n <= 64 ? r / 8 : r / 12;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 ${n} ${n}">`
    + `<rect x="${pad}" y="${pad}" width="${side}" height="${side}" rx="${185 * s}" fill="${CARBON}"/>`
    + `<path fill="${IVORY}" d="${halves(n / 2, n / 2, r, g)}"/></svg>`);
}

function traySvg(n) {
  const r = (n * 0.86) / 3;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 ${n} ${n}">`
    + `<path fill="#000" d="${halves(n / 2, n / 2, r, r / 8)}"/></svg>`);
}

const png = (svg, n) => sharp(svg, { density: 72 * 4 }).resize(n, n,
  { kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer();

const build = join(ROOT, "build");
const set = join(build, "icon.iconset");
rmSync(set, { recursive: true, force: true });
mkdirSync(set, { recursive: true });
for (const base of [16, 32, 128, 256, 512]) {
  writeFileSync(join(set, `icon_${base}x${base}.png`), await png(appIconSvg(base), base));
  writeFileSync(join(set, `icon_${base}x${base}@2x.png`), await png(appIconSvg(base * 2), base * 2));
}
execFileSync("iconutil", ["-c", "icns", set, "-o", join(build, "icon.icns")]);
writeFileSync(join(build, "icon.png"), await png(appIconSvg(1024), 1024));
rmSync(set, { recursive: true, force: true });
writeFileSync(join(build, "trayTemplate.png"), await png(traySvg(18), 18));
writeFileSync(join(build, "trayTemplate@2x.png"), await png(traySvg(36), 36));
console.log("Đã vẽ build/icon.icns, build/icon.png và biểu tượng khay");
