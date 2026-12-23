// Bản phát hành: tệp mô tả viết ra được chính electron-updater đọc và chọn đúng zip cho từng loại máy; kênh chưa có bản
// nào không phải là lỗi; chỉ đề nghị chuyển vào Applications khi app chạy từ dmg hay bản chép tạm của macOS.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { onDiskImage } from "../../src/main/moveapp";
import { newer, noRelease, ymlVersion } from "../../src/main/updater";

const ROOT = process.env.SYNCHRO_DESKTOP_ROOT ?? process.cwd();
const require = createRequire(join(ROOT, "package.json"));

type Manifest = { date: string; dmg: { arch: string; name: string; size: number; sha256: string }[] };
type Options = { minMacos: string; date?: Date };
let writeReleaseFiles: (dir: string, version: string, o: Options) => Promise<Manifest>;
let dmgName: (version: string, arch: string) => string;
let zipName: typeof dmgName;

before(async () => {
  // Nạp chính script mà build-dmg.sh gọi (mô-đun ESM, không gộp vào bản dựng của bài thử).
  ({ writeReleaseFiles, dmgName, zipName } = await import(
    pathToFileURL(join(ROOT, "scripts", "release-files.mjs")).href));
});

/** Thư mục phát hành có bốn tệp giả với nội dung khác nhau. */
function fakeRelease(version: string) {
  const dir = mkdtempSync(join(tmpdir(), "synchro-release-"));
  const names = ["arm64", "x64"].flatMap((a) => [dmgName(version, a), zipName(version, a)]);
  for (const n of names) writeFileSync(join(dir, n), `nội dung ${n}`);
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("latest-mac.yml: electron-updater đọc được, mỗi loại máy nhận đúng zip và đúng mã băm", async () => {
  const { dir, done } = fakeRelease("0.4.2");
  try {
    await writeReleaseFiles(dir, "0.4.2", { minMacos: "12.3" });
    const yml = readFileSync(join(dir, "latest-mac.yml"), "utf8");
    assert.equal(ymlVersion(yml), "0.4.2");
    assert.ok(newer("0.4.2", "0.4.1"));
    const base = new URL("https://may-chu.test/desktop/releases/stable/");
    const { parseUpdateInfo, resolveFiles, findFile } = require("electron-updater/out/providers/Provider");
    const info = parseUpdateInfo(yml, "latest-mac.yml", base);
    assert.equal(info.version, "0.4.2");
    const files = resolveFiles(info, base);
    for (const [arch, arm] of [["arm64", true], ["x64", false]] as const) {
      // Cùng luật lọc của MacUpdater (mô-đun đó cần Electron nên không nạp được ở đây).
      const mine = files.filter((f: { url: URL }) => f.url.pathname.includes("arm64") === arm);
      const zip = findFile(mine, "zip", ["pkg", "dmg"]);
      assert.equal(zip.url.href, `${base.href}${zipName("0.4.2", arch)}`);
      const bytes = readFileSync(join(dir, zipName("0.4.2", arch)));
      assert.equal(zip.info.sha512, createHash("sha512").update(bytes).digest("base64"));
      assert.equal(zip.info.size, bytes.length);
    }
  } finally {
    done();
  }
});

test("release.json: đủ hai dmg, cỡ và sha256 đúng với tệp; thiếu tệp hay phiên bản lạ thì dừng", async () => {
  const { dir, done } = fakeRelease("1.0.0");
  try {
    const m = await writeReleaseFiles(dir, "1.0.0", { minMacos: "12.3", date: new Date(0) });
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "release.json"), "utf8")), m);
    assert.equal(m.date, "1970-01-01T00:00:00.000Z");
    assert.deepEqual(m.dmg.map((d) => d.arch), ["arm64", "x64"]);
    for (const d of m.dmg) {
      const bytes = readFileSync(join(dir, d.name));
      assert.equal(d.size, bytes.length);
      assert.equal(d.sha256, createHash("sha256").update(bytes).digest("hex"));
    }
    await assert.rejects(writeReleaseFiles(dir, "1.0.1", { minMacos: "12.3" }), /ENOENT/);
    await assert.rejects(writeReleaseFiles(dir, "../1", { minMacos: "12.3" }), /không hợp lệ/);
  } finally {
    done();
  }
});

test("kênh chưa có bản nào: electron-updater nhận 404 và app coi là không có bản mới", async () => {
  const srv = http.createServer((q, r) => {
    r.writeHead(q.url?.includes("hong") ? 500 : 404);
    r.end();
  });
  await new Promise<void>((y) => srv.listen(0, "127.0.0.1", y));
  try {
    const { GenericProvider } = require("electron-updater/out/providers/GenericProvider");
    const { HttpError } = require("builder-util-runtime");
    const executor = { request: async (o: http.RequestOptions) => {
      const status = await new Promise<number>((y) => http.get(o, (r) => { r.resume(); y(r.statusCode ?? 0); }));
      throw new HttpError(status, "lỗi");
    } };
    const ask = async (path: string) => {
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/${path}/`;
      const p = new GenericProvider({ provider: "generic", url }, {}, { executor, platform: "darwin" });
      return p.getLatestVersion().then(() => null, (e: unknown) => e);
    };
    assert.equal(noRelease(await ask("beta")), true);
    assert.equal(noRelease(await ask("hong")), false);
    assert.equal(noRelease(null), false);
  } finally {
    srv.close();
  }
});

test("đề nghị chuyển vào Applications chỉ khi chạy từ dmg hay bản chép tạm", () => {
  const exe = "Synchro.app/Contents/MacOS/Synchro";
  assert.ok(onDiskImage(`/Volumes/Synchro 0.1.0/${exe}`));
  assert.ok(onDiskImage(`/private/var/folders/ab/T/AppTranslocation/7F-1/d/${exe}`));
  assert.ok(!onDiskImage(`/Applications/${exe}`));
  assert.ok(!onDiskImage(`/Users/a/Applications/${exe}`));
});
