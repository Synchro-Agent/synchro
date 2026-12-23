// Tệp mô tả một bản phát hành, tính từ chính các tệp sẽ đưa lên máy chủ:
// - latest-mac.yml: electron-updater đọc để biết có bản mới và tải zip đúng kiến trúc (src/main/updater.ts).
// - release.json: trang /download và đường /desktop/releases của web đọc để hiện nút tải (server/releases.ts).
// Dùng: node scripts/release-files.mjs <thư mục có dmg và zip> <phiên bản>
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ARCHS = ["arm64", "x64"];
export const dmgName = (version, arch) => `Synchro-${version}-${arch}.dmg`;
export const zipName = (version, arch) => `Synchro-${version}-${arch}-mac.zip`;

/** Cỡ, sha512 (base64, kiểu electron-updater) và sha256 (hex, để người dùng đối chiếu) của một tệp. */
async function measure(file) {
  const a = createHash("sha512");
  const b = createHash("sha256");
  for await (const chunk of createReadStream(file)) {
    a.update(chunk);
    b.update(chunk);
  }
  return { size: statSync(file).size, sha512: a.digest("base64"), sha256: b.digest("hex") };
}

export async function writeReleaseFiles(dir, version, { archs = ARCHS, minMacos, date = new Date() }) {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Error(`Phiên bản không hợp lệ: ${version}`);
  const zips = [];
  const dmgs = [];
  for (const arch of archs) {
    const zip = zipName(version, arch);
    const dmg = dmgName(version, arch);
    zips.push({ url: zip, ...(await measure(join(dir, zip))) });
    const { size, sha256 } = await measure(join(dir, dmg));
    dmgs.push({ arch, name: dmg, size, sha256 });
  }
  const yml = [
    `version: ${version}`,
    "files:",
    ...zips.flatMap((z) => [`  - url: ${z.url}`, `    sha512: ${z.sha512}`, `    size: ${z.size}`]),
    `path: ${zips[0].url}`,
    `sha512: ${zips[0].sha512}`,
    `releaseDate: '${date.toISOString()}'`,
    "",
  ].join("\n");
  writeFileSync(join(dir, "latest-mac.yml"), yml);
  const manifest = { version, date: date.toISOString(), minMacos, dmg: dmgs };
  writeFileSync(join(dir, "release.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, version, ...archs] = process.argv.slice(2);
  if (!dir || !version) {
    console.error("Dùng: node scripts/release-files.mjs <thư mục> <phiên bản> [arm64] [x64]");
    process.exit(2);
  }
  // Mức macOS thấp nhất chỉ khai một chỗ: electron-builder.yml.
  const yml = readFileSync(fileURLToPath(new URL("../electron-builder.yml", import.meta.url)), "utf8");
  const minMacos = /minimumSystemVersion:\s*"([\d.]+)"/.exec(yml)?.[1];
  if (!minMacos) throw new Error("Không đọc được minimumSystemVersion trong electron-builder.yml");
  const m = await writeReleaseFiles(dir, version, { minMacos, ...(archs.length ? { archs } : {}) });
  console.log(`✓ ${dir}: latest-mac.yml, release.json cho bản ${m.version} (${m.dmg.map((d) => d.arch).join(", ")})`);
}
