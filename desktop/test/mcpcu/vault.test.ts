import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fetchHttps } from "../../src/mcpcu/mcp/fetch";
import { FileVault, migrateVault } from "../../src/mcpcu/mcp/vault";
import { MemVault, tmp } from "./util";

// Mã hóa giả (đảo chuỗi) thay safeStorage; locked giả lập Keychain đang khóa.
const cipher = (locked = false) => ({
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from([...s].reverse().join("")),
  decryptString: (b: Buffer) => {
    if (locked) throw new Error("Keychain khóa");
    return [...b.toString()].reverse().join("");
  },
});

test("bí mật MCP ở kho riêng chuyển một lần sang kho chung rồi xóa tệp; kho chung thắng khi trùng tên", () => {
  const file = path.join(tmp(), "vault.bin");
  const own = new FileVault(file, cipher(), () => undefined);
  own.set("mcp:a:TOKEN", "cu");
  own.set("mcp:b:KEY", "rieng");
  const shared = new MemVault();
  shared.set("mcp:a:TOKEN", "moi");
  const logs: string[] = [];
  assert.equal(migrateVault(new FileVault(file, cipher(), () => undefined), shared, file, (m) => logs.push(m)), 1);
  assert.equal(shared.get("mcp:a:TOKEN"), "moi");
  assert.equal(shared.get("mcp:b:KEY"), "rieng");
  assert.equal(existsSync(file), false);
  assert.ok(logs.join().includes("1 bí mật"));
  assert.ok(!logs.join().includes("rieng"), "nhật ký không chứa giá trị");
  assert.equal(migrateVault(new FileVault(file, cipher(), () => undefined), shared, file, () => undefined), 0);
});

test("kho riêng chưa giải mã được (Keychain khóa): giữ tệp, chuyển ở lần sau", () => {
  const file = path.join(tmp(), "vault.bin");
  writeFileSync(file, "x");
  const shared = new MemVault();
  assert.equal(migrateVault(new FileVault(file, cipher(true), () => undefined), shared, file, () => undefined), 0);
  assert.equal(existsSync(file), true);
});

test("tải .mcpb: theo chuyển hướng https, từ chối bước nào rời https", async () => {
  const seen: string[] = [];
  const fake = (routes: Record<string, Response>) =>
    (async (u: URL | string) => {
      seen.push(String(u));
      return routes[String(u)] ?? new Response("không có", { status: 404 });
    }) as typeof fetch;
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
  const ok = await fetchHttps(
    new URL("https://a.example/x.mcpb"),
    fake({
      "https://a.example/x.mcpb": redirect("https://cdn.example/x.mcpb"),
      "https://cdn.example/x.mcpb": new Response("gói"),
    }),
  );
  assert.equal(await ok.text(), "gói");
  await assert.rejects(
    fetchHttps(new URL("https://a.example/y"), fake({ "https://a.example/y": redirect("http://a.example/y") })),
    /chỉ nhận https/,
  );
  const loop = fake({ "https://a.example/l": redirect("/l") });
  await assert.rejects(fetchHttps(new URL("https://a.example/l"), loop), /quá nhiều lần/);
});
