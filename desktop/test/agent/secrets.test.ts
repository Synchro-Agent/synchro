// R10: bí mật không rời kho ở dạng rõ: tệp kho không chứa chữ rõ, kết quả công cụ và nhật ký được che.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { MASK, redactPatterns, SecretsUnavailable, Vault } from "../../src/agent/secrets";
import { env, fakeCipher, testCore, tmpDir } from "./helpers";

test("kho mã hóa trên đĩa, chỉ lộ tên", () => {
  const file = path.join(tmpDir("v"), "vault.bin");
  const c = fakeCipher();
  const v = new Vault(file, c);
  v.set("mcp.github.token", "ghp_supersecretvalue1234567890abcdefgh");
  assert.ok(!fs.readFileSync(file).toString("latin1").includes("supersecret"));
  assert.deepEqual(v.names(), ["mcp.github.token"]);
  assert.equal(new Vault(file, c).get("mcp.github.token"), "ghp_supersecretvalue1234567890abcdefgh");
});

test("Keychain không mở được: từ chối lưu", () => {
  const v = new Vault(path.join(tmpDir("v"), "vault.bin"), fakeCipher(false));
  assert.throws(() => v.set("a", "b"), SecretsUnavailable);
});

test("che giá trị trong kho và mẫu bí mật phổ biến", () => {
  const v = new Vault(path.join(tmpDir("v"), "vault.bin"), fakeCipher());
  v.set("db", "pa55word-of-the-db");
  const out = v.redact("conn=pa55word-of-the-db key=sk-ant-api03-abcdefghijklmnopqrstuv AKIAABCDEFGHIJKLMNOP");
  assert.ok(!out.includes("pa55word"));
  assert.ok(!out.includes("sk-ant"));
  assert.ok(!out.includes("AKIA"));
  assert.equal(redactPatterns("Authorization: Bearer abcdefghijklmnopqrstuvwxyz123"), `Authorization: Bearer ${MASK}`);
});

test("kết quả công cụ và nhật ký không chứa bí mật của kho", async () => {
  const t = testCore();
  try {
    t.core.vault.set("mcp.token", "tok-zzzz-very-secret-9999");
    const dir = tmpDir("sec");
    fs.writeFileSync(path.join(dir, "notes.txt"), "token là tok-zzzz-very-secret-9999 nhé");
    const { grant } = await import("./helpers");
    await grant(t.core, dir);
    const r = await t.core.invoke(
      env({ tool: "fs_read", input: { path: path.join(dir, "notes.txt") } }),
      new AbortController().signal,
      () => {},
    );
    assert.ok(r.ok && !r.content.includes("very-secret") && r.content.includes(MASK), JSON.stringify(r));
    const day = t.core.audit.days().at(-1)!;
    assert.ok(!JSON.stringify(t.core.audit.read(day)).includes("very-secret"));
  } finally {
    await t.close();
  }
});
