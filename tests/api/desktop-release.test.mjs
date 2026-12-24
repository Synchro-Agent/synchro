// Bản phát hành Synchro Desktop trên máy chủ, không cần máy chủ Next: gọi thẳng route thật với thư mục dữ liệu tạm.
// - Chưa có bản nào: trang tải không có bản, đường tải trả 404.
// - Tệp mô tả do đúng script của máy dựng viết ra (desktop/scripts/release-files.mjs) thì đọc được và tải được.
// - Chép dở, bản mô tả hỏng, tên lạ, đường dẫn thoát ra ngoài, liên kết mềm: không bao giờ được phục vụ.
// - Tải tiếp (Range, If-Range), ETag, HEAD đúng như trình duyệt và electron-updater cần.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeReleaseFiles } from "../../desktop/scripts/release-files.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const data = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-rel-"));
process.env.DATA_DIR = data;
const { loadTs } = await import("../lib/ts.mjs");
const ROUTE = "app/desktop/releases/[channel]/[file]/route";
const mods = await loadTs(["server/releases", ROUTE]);
const { desktopRelease, releaseFile } = mods["server/releases"];
const { GET, HEAD } = mods[ROUTE];
const call = (file, { channel = "stable", headers = {}, head = false } = {}) => (head ? HEAD : GET)(
  new Request(`https://x.test/desktop/releases/${channel}/${file}`, { headers }),
  { params: Promise.resolve({ channel, file }) },
);
// Các ca hỏng cố ý làm máy chủ ghi cảnh báo: gom lại để kiểm có ghi, không trộn vào kết quả.
const warned = [];
console.warn = (...a) => warned.push(a.join(" "));

try {
  console.log("1. Chưa phát hành");
  ok(desktopRelease() === null && warned.length === 0, "không có bản, không ghi cảnh báo", warned);
  let r = await call("latest-mac.yml");
  ok(r.status === 404 && r.headers.get("cache-control") === "no-store", "latest-mac.yml: 404, không lưu đệm", r.status);

  console.log("2. Đã phát hành");
  const dir = path.join(data, "desktop-releases", "stable");
  fs.mkdirSync(dir, { recursive: true });
  const DMG = "Synchro-0.3.0-arm64.dmg", ZIP = "Synchro-0.3.0-arm64-mac.zip";
  const bytes = randomBytes(300_000);
  for (const n of [DMG, "Synchro-0.3.0-x64.dmg", "Synchro-0.3.0-arm64-mac.zip", "Synchro-0.3.0-x64-mac.zip"]) {
    // Zip dài 5 MB: bỏ tải ở mục 2b phải rơi vào lúc đoạn kế tiếp còn đang đọc.
    fs.writeFileSync(path.join(dir, n), n === DMG ? bytes : randomBytes(n === ZIP ? 5_000_000 : 1000));
  }
  await writeReleaseFiles(dir, "0.3.0", { minMacos: "12.3" });
  const rel = desktopRelease();
  ok(rel?.version === "0.3.0" && rel.minMacos === "12.3" && rel.dmg.map((d) => d.arch).join() === "arm64,x64",
    "trang tải có bản 0.3.0 cho hai loại chip", rel);
  ok(rel.dmg[0].url === `/desktop/releases/stable/${DMG}` && rel.dmg[0].size === bytes.length, "đường tải và cỡ", rel);
  ok(desktopRelease("beta") === null, "kênh thử nghiệm vẫn chưa có bản");

  r = await call(DMG);
  const got = Buffer.from(await r.arrayBuffer());
  ok(r.status === 200 && got.equals(bytes), "tải trọn dmg, đúng từng byte", [r.status, got.length]);
  ok(r.headers.get("content-length") === String(bytes.length)
    && r.headers.get("content-disposition") === `attachment; filename="${DMG}"`, "cỡ và tên tệp trong header");
  const etag = r.headers.get("etag");
  r = await call(DMG, { headers: { range: "bytes=299990-" } });
  ok(r.status === 206 && r.headers.get("content-range") === "bytes 299990-299999/300000"
    && Buffer.from(await r.arrayBuffer()).equals(bytes.subarray(299_990)), "tải tiếp phần còn lại", r.status);
  r = await call(DMG, { headers: { range: "bytes=-5" } });
  ok(r.status === 206 && Buffer.from(await r.arrayBuffer()).equals(bytes.subarray(-5)), "năm byte cuối", r.status);
  r = await call(DMG, { headers: { range: "bytes=300000-" } });
  ok(r.status === 416, "quá cỡ: 416", r.status);
  r = await call(DMG, { headers: { range: "bytes=10-19", "if-range": etag } });
  ok(r.status === 206 && (await r.arrayBuffer()).byteLength === 10, "If-Range khớp: tải tiếp", r.status);
  r = await call(DMG, { headers: { range: "bytes=10-19", "if-range": '"ban-cu"' } });
  ok(r.status === 200 && (await r.arrayBuffer()).byteLength === bytes.length, "tệp đã đổi: tải lại từ đầu", r.status);
  r = await call(DMG, { headers: { "if-none-match": etag } });
  ok(r.status === 304, "ETag khớp: 304", r.status);
  r = await call(DMG, { head: true });
  ok(r.status === 200 && r.headers.get("content-length") === "300000" && r.body === null, "HEAD không kèm nội dung");
  r = await call("latest-mac.yml");
  const yml = await r.text();
  const zipBytes = fs.readFileSync(path.join(dir, "Synchro-0.3.0-arm64-mac.zip"));
  const zip = createHash("sha512").update(zipBytes).digest("base64");
  ok(r.headers.get("cache-control") === "no-cache" && yml.includes("version: 0.3.0") && yml.includes(zip),
    "latest-mac.yml luôn hỏi lại máy chủ, có mã băm của zip", yml);

  console.log("2b. Người dùng bỏ tải giữa chừng: không lỗi nào rơi ra ngoài tiến trình");
  const loose = [];
  const note = (e) => loose.push(String(e?.message ?? e));
  process.on("uncaughtException", note);
  process.on("unhandledRejection", note);
  for (let i = 0; i < 60; i++) {
    const rd = (await call(ZIP)).body.getReader();
    await rd.read();
    await new Promise((ok2) => setTimeout(ok2, 4));
    const rest = [rd.read(), rd.read()];
    rd.cancel().catch(note);
    await Promise.allSettled(rest);
  }
  await new Promise((ok2) => setTimeout(ok2, 150));
  process.off("uncaughtException", note);
  process.off("unhandledRejection", note);
  ok(loose.length === 0, "60 lần bỏ tải", loose.slice(0, 2));

  console.log("3. Không phục vụ thứ khác");
  fs.writeFileSync(path.join(data, "secret.key"), "bí mật");
  fs.writeFileSync(path.join(dir, "ghi-chu.txt"), "x");
  fs.symlinkSync(path.join(data, "secret.key"), path.join(dir, "Synchro-9.9.9-arm64.dmg"));
  for (const f of ["../../secret.key", "..%2f..%2fsecret.key", "ghi-chu.txt", "Synchro-9.9.9-arm64.dmg",
    "Synchro-0.3.0-arm64.dmg/../../../secret.key", "Synchro-0.3.1-arm64.dmg", ""]) {
    r = await call(f);
    ok(r.status === 404, `404: ${f || "(trống)"}`, r.status);
  }
  for (const c of ["..", "nightly", "stable/../beta"]) {
    ok(releaseFile(c, "release.json") === null, `kênh lạ bị từ chối: ${c}`);
  }

  console.log("4. Bản không trọn vẹn thì không hiện nút tải");
  const manifest = path.join(dir, "release.json");
  const good = fs.readFileSync(manifest, "utf8");
  const cases = {
    "không phải JSON": "{",
    "tên dmg trỏ ra ngoài": good.replace(DMG, "../../../secret.key"),
    "không có dmg nào": JSON.stringify({ ...JSON.parse(good), dmg: [] }),
    "thiếu phiên bản": JSON.stringify({ ...JSON.parse(good), version: undefined }),
  };
  for (const [name, text] of Object.entries(cases)) {
    fs.writeFileSync(manifest, text);
    warned.length = 0;
    ok(desktopRelease() === null && warned.length === 1, `${name}: không có bản, có ghi lý do`, warned);
  }
  fs.writeFileSync(manifest, good);
  fs.truncateSync(path.join(dir, DMG), 1000);
  ok(desktopRelease() === null, "dmg chép dở: không có bản");
  fs.writeFileSync(path.join(dir, DMG), bytes);
  ok(desktopRelease()?.version === "0.3.0", "chép đủ thì có lại ngay, không cần khởi động lại");
} finally {
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
