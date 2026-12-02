import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { readManifest, safeExtract, safeRelative, substitute, validateManifest } from "../../src/mcpcu/mcp/mcpb";
import { makeZip } from "./fixtures/zipwriter.mjs";
import { FIX, tmp } from "./util";

const good = () => JSON.parse(readFileSync(path.join(FIX, "hello", "manifest.json"), "utf8"));

test("manifest mẫu hợp lệ; thiếu trường hay sai nền tảng thì báo rõ", () => {
  const ok = validateManifest(good());
  assert.equal(ok.ok, true);
  const bad = good();
  delete bad.author;
  bad.version = "1";
  bad.server.entry_point = "../x.js";
  bad.compatibility.platforms = ["win32"];
  const r = validateManifest(bad);
  assert.equal(r.ok, false);
  const errs = r.ok ? [] : r.errors.join("\n");
  assert.match(String(errs), /author/);
  assert.match(String(errs), /version/);
  assert.match(String(errs), /entry_point/);
  assert.match(String(errs), /macOS/);
  const dxt = good();
  delete dxt.manifest_version;
  dxt.dxt_version = "0.1";
  assert.equal(validateManifest(dxt).ok, true);
});

test("thay biến của MCPB, nở tham số nhiều giá trị, từ chối biến lạ", () => {
  const out = substitute(
    ["${__dirname}/s.js", "${user_config.dirs}", "--k=${user_config.k}", "${HOME}${/}x", "${DOCUMENTS}"],
    { dirname: "/ext/a", userConfig: { dirs: ["/a", "/b"], k: 3 }, home: "/Users/u" },
  );
  assert.deepEqual(out, ["/ext/a/s.js", "/a", "/b", "--k=3", "/Users/u/x", "/Users/u/Documents"]);
  assert.throws(() => substitute(["${PATH}"], { dirname: "", userConfig: {} }), /Biến lạ/);
});

test("đường dẫn trong gói phải tương đối và không có ..", () => {
  assert.equal(safeRelative("server/index.mjs"), true);
  for (const p of ["/etc/passwd", "../x", "a/../../x", "C:/x", "a\\b", ""]) assert.equal(safeRelative(p), false, p);
});

test("đọc manifest của hello.mcpb và giải nén đúng", async () => {
  const m = await readManifest(path.join(FIX, "hello.mcpb"));
  assert.equal(m.name, "hello-synchro");
  assert.equal(m.server.type, "node");
  const dest = path.join(tmp(), "hello@1.0.0");
  const r = await safeExtract(path.join(FIX, "hello.mcpb"), dest);
  assert.equal(r.files, 2);
  assert.ok(existsSync(path.join(dest, "server", "index.mjs")));
});

async function expectBlocked(entries: { name: string; data?: string; mode?: number }[], re: RegExp, limits?: object) {
  const dir = tmp();
  const zip = path.join(dir, "bad.mcpb");
  writeFileSync(zip, makeZip(entries));
  const dest = path.join(dir, "out", "bad@1.0.0");
  await assert.rejects(safeExtract(zip, dest, limits as never), re);
  assert.equal(existsSync(dest), false, "không để lại thư mục cài");
  const partial = readdirSync(path.dirname(dest)).filter((n) => n.includes("partial"));
  assert.deepEqual(partial, [], "không để lại thư mục tạm");
  assert.equal(existsSync(path.join(dir, "evil.txt")), false, "không ghi ra ngoài");
}

test("giải nén chặn .., đường dẫn tuyệt đối, symlink, quá số tệp, quá dung lượng", async () => {
  const dots = [{ name: "manifest.json", data: "{}" }, { name: "../evil.txt", data: "x" }];
  await expectBlocked(dots, /relative path|không an toàn/);
  await expectBlocked([{ name: "/tmp/evil.txt", data: "x" }], /absolute path|không an toàn/);
  await expectBlocked([{ name: "link", data: "/etc/passwd", mode: 0o120777 }], /symlink/);
  const many = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.txt`, data: "x" }));
  await expectBlocked(many, /hơn 5 tệp/, { files: 5, bytes: 1e6, manifest: 1e6 });
  const big = [{ name: "big.bin", data: "x".repeat(5000) }];
  await expectBlocked(big, /lớn hơn/, { files: 10, bytes: 1000, manifest: 1e6 });
});
