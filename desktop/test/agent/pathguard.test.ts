// R4: công cụ tệp chỉ chạm thư mục đã cấp: chặn "..", symlink trỏ ra ngoài (kể cả symlink tạo giữa lúc kiểm và lúc mở),
// đổi hoa thường trên ổ không phân biệt hoa thường, ghi vào thư mục chỉ đọc.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { guard, isSecretPath, openNoFollow, PathError, readNoFollow, writeAtomic } from "../../src/agent/fs/pathguard";
import { tmpDir } from "./helpers";

test("đường dẫn trong gốc được nhận, '..' ra ngoài bị chặn", () => {
  const root = tmpDir("pg");
  fs.writeFileSync(path.join(root, "a.txt"), "x");
  const roots = [{ root, mode: "rw" as const }];
  assert.equal(guard("a.txt", roots, "ro"), path.join(root, "a.txt"));
  assert.equal(guard(path.join(root, "sub/new.txt"), roots, "rw"), path.join(root, "sub/new.txt"));
  assert.throws(() => guard("../outside.txt", roots, "ro"), PathError);
  assert.throws(() => guard(`${root}/sub/../../x`, roots, "ro"), PathError);
  assert.throws(() => guard("/etc/passwd", roots, "ro"), PathError);
});

test("symlink trỏ ra ngoài bị chặn, symlink trong gốc được phân giải", () => {
  const root = tmpDir("pg");
  const out = tmpDir("pg-out");
  fs.writeFileSync(path.join(out, "secret.txt"), "s");
  fs.symlinkSync(out, path.join(root, "link-out"));
  fs.symlinkSync(path.join(out, "secret.txt"), path.join(root, "file-out"));
  fs.mkdirSync(path.join(root, "real"));
  fs.symlinkSync(path.join(root, "real"), path.join(root, "link-in"));
  const roots = [{ root, mode: "rw" as const }];
  assert.throws(() => guard("link-out/secret.txt", roots, "ro"), PathError);
  assert.throws(() => guard("link-out/new.txt", roots, "rw"), PathError);
  assert.throws(() => guard("file-out", roots, "ro"), PathError);
  assert.equal(guard("link-in/x.txt", roots, "rw"), path.join(root, "real/x.txt"));
});

test("symlink tạo chen vào sau khi kiểm: không đọc hay ghi qua symlink, tệp ngoài không bị đụng", async () => {
  const root = tmpDir("pg");
  const out = tmpDir("pg-out");
  const victim = path.join(out, "victim.txt");
  fs.writeFileSync(victim, "nguyên vẹn");
  const p = guard("race.txt", [{ root, mode: "rw" }], "rw");
  // Sau khi guard() đã duyệt đường dẫn, kẻ tấn công đặt symlink đúng chỗ đó.
  fs.symlinkSync(victim, p);
  await assert.rejects(readNoFollow(p, 100), (e: NodeJS.ErrnoException) => e.code === "ELOOP");
  await assert.rejects(openNoFollow(p, fs.constants.O_WRONLY), (e: NodeJS.ErrnoException) => e.code === "ELOOP");
  await writeAtomic(p, "đè");
  assert.equal(fs.readFileSync(victim, "utf8"), "nguyên vẹn");
  assert.ok(fs.lstatSync(p).isFile(), "tệp tạm đổi tên thay chỗ symlink, không ghi xuyên qua nó");
});

test("ổ không phân biệt hoa thường: đổi hoa thường vẫn nhận ra cùng gốc", (t) => {
  const root = tmpDir("pg");
  const upper = root.toUpperCase();
  if (!fs.existsSync(upper)) return t.skip("ổ phân biệt hoa thường");
  const roots = [{ root, mode: "rw" as const }];
  assert.equal(guard(path.join(upper, "f.txt"), roots, "rw").toLowerCase(), path.join(root, "f.txt").toLowerCase());
  const sib = `${root}-other`;
  fs.mkdirSync(sib);
  assert.throws(() => guard(path.join(sib.toUpperCase(), "x"), roots, "ro"), PathError);
});

test("gốc chỉ đọc không ghi được; gốc ghi lồng trong gốc đọc thì ghi được", () => {
  const root = tmpDir("pg");
  fs.mkdirSync(path.join(root, "w"));
  assert.throws(() => guard("a.txt", [{ root, mode: "ro" }], "rw"), /chỉ được đọc/);
  const roots = [
    { root, mode: "ro" as const },
    { root: path.join(root, "w"), mode: "rw" as const },
  ];
  assert.equal(guard(path.join(root, "w/x"), roots, "rw"), path.join(root, "w/x"));
});

test("nhận ra đường dẫn bí mật", () => {
  for (const p of [
    "~/.ssh/id_rsa",
    "~/.aws/credentials",
    "/x/.env",
    "/x/.env.local",
    "/x/server.pem",
    "/x/k.key",
    "~/Library/Keychains/login.keychain-db",
    "~/.git-credentials",
    "~/.config/gh/hosts.yml",
    "~/.azure/accessTokens.json",
    "~/.terraform.d/credentials.tfrc.json",
    "~/.cargo/credentials.toml",
    "~/Library/Application Support/Google/Chrome/Default/Login Data",
    "~/Library/Application Support/Google/Chrome/Default/Cookies",
    "~/Library/Application Support/Google/Chrome/Default/Web Data",
    "~/Library/Cookies/Cookies.binarycookies",
    "~/Library/Messages/chat.db",
    "~/.zsh_history",
    "~/.bash_history",
    "~/Library/Application Support/Synchro/mcpcu/mcp.json",
    "~/Library/Application Support/Synchro/vault.bin",
  ]) {
    assert.ok(isSecretPath(p), p);
  }
  for (const p of [
    "/x/readme.md",
    "/x/env.ts",
    "/x/keys.txt",
    "~/Library/Application Support/Synchro/drafts/abc/report.md",
  ])
    assert.ok(!isSecretPath(p), p);
});
