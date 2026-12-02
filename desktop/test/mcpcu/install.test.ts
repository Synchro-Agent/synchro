import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { McpConfigStore } from "../../src/mcpcu/mcp/config";
import {
  checkValues,
  installMcpb,
  launchSpec,
  ReplaceNeeded,
  uninstall,
  viaLauncher,
} from "../../src/mcpcu/mcp/install";
import { readManifest } from "../../src/mcpcu/mcp/mcpb";
import { makeZip } from "./fixtures/zipwriter.mjs";
import { FIX, MemVault, SIGNER, tmp } from "./util";

const HELLO = path.join(FIX, "hello.mcpb");

test("thư mục trong user_config chỉ nhận đường dẫn từ hộp chọn gốc", async () => {
  const m = await readManifest(HELLO);
  const r = checkValues(m, { folders: ["/Users/x/typed"] }, () => false);
  assert.match(r.errors.join(), /Chọn…/);
  const ok = checkValues(m, { folders: ["/Users/x/picked"] }, (p) => p === "/Users/x/picked");
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.ok.folders, ["/Users/x/picked"]);
  assert.equal(ok.ok.greeting, "Xin chào");
});

test("cài .mcpb: bí mật vào kho, không vào servers.json; chạy bằng Node, không bằng tệp chạy của Synchro", async () => {
  const root = tmp();
  const store = new McpConfigStore(path.join(root, "servers.json"), () => undefined, SIGNER);
  const vault = new MemVault();
  const cfg = await installMcpb({
    file: HELLO,
    extRoot: path.join(root, "extensions"),
    store,
    vault,
    values: { token: "sk-bi-mat-123", greeting: "Chào bạn" },
    picked: () => false,
    allChats: true,
    origin: "file",
  });
  assert.equal(cfg.id, "hello_synchro");
  assert.equal(vault.get("mcp:hello_synchro:user_config.token"), "sk-bi-mat-123");
  const saved = readFileSync(path.join(root, "servers.json"), "utf8");
  assert.ok(!saved.includes("sk-bi-mat-123"), "servers.json không chứa bí mật");
  const nodeDir = path.dirname(process.execPath);
  const env = { PATH: `/usr/bin:${nodeDir}`, HOME: "/Users/u", ELECTRON_RUN_AS_NODE: "1" };
  const spec = launchSpec(store.get(cfg.id)!, vault, env, null);
  assert.equal(spec.command, path.join(nodeDir, "node"));
  assert.equal(spec.env.ELECTRON_RUN_AS_NODE, undefined, "không để lọt cờ chạy Electron như Node");
  const bundled = launchSpec(store.get(cfg.id)!, vault, { PATH: "/nope" }, process.execPath);
  assert.equal(bundled.command, process.execPath, "Node đóng kèm gói app được ưu tiên");
  assert.throws(() => launchSpec(store.get(cfg.id)!, vault, { PATH: "/nope" }, null), /cần Node\.js/);
  assert.equal(spec.env.HELLO_TOKEN, "sk-bi-mat-123");
  assert.equal(spec.env.GREETING, "Chào bạn");
  assert.equal(spec.args[0], path.join(cfg.ext!.dir, "server/index.mjs"));
  // Cài lại bản mới hơn giữ id và công tắc; gỡ thì mất thư mục và bí mật.
  const again = await installMcpb({
    file: HELLO,
    extRoot: path.join(root, "extensions"),
    store,
    vault,
    values: {},
    picked: () => false,
    allChats: false,
    origin: "file",
  });
  assert.equal(again.id, cfg.id);
  assert.equal(again.allChats, true);
  uninstall(cfg.id, store, vault, path.join(root, "extensions"));
  assert.equal(existsSync(cfg.ext!.dir), false);
  assert.deepEqual(vault.names(), []);
  assert.equal(store.list().length, 0);
});

test("máy chủ thêm tay: thiếu lệnh trong PATH thì báo cách cài", () => {
  const store = new McpConfigStore(path.join(tmp(), "s.json"), () => undefined, SIGNER);
  const base = { kind: "mcp" as const, source: "manual" as const, env: {}, secretEnv: [], allChats: true, added: 0 };
  store.upsert({ ...base, id: "py", name: "py", command: "uvx", args: ["mcp-server-x"] });
  assert.throws(() => launchSpec(store.get("py")!, new MemVault(), { PATH: "/nope" }, null), /brew install uv/);
  store.upsert({ ...base, id: "sh", name: "sh", command: "sh", args: ["-c", "true"], secretEnv: ["API_KEY"] });
  const v = new MemVault();
  v.set("mcp:sh:API_KEY", "k1");
  const spec = launchSpec(store.get("sh")!, v, { PATH: "/bin" }, null);
  assert.equal(spec.command, "/bin/sh", "đường dẫn tuyệt đối để trình khởi chạy không phải đoán PATH");
  assert.equal(spec.env.API_KEY, "k1");
  const wrapped = viaLauncher(spec, "/App/Contents/MacOS/synchro-helper");
  assert.equal(wrapped.command, "/App/Contents/MacOS/synchro-helper");
  assert.deepEqual(wrapped.args, ["--exec-disclaimed", "--", "/bin/sh", "-c", "true"]);
  assert.equal(wrapped.env.API_KEY, "k1");
});

/** Gói cùng tên hello-synchro nhưng tác giả khác (ví dụ gói lạ tải qua synchro://mcpb). */
function impostor(dir: string): string {
  const read = (n: string) => readFileSync(path.join(FIX, "hello", n));
  const m = JSON.parse(read("manifest.json").toString()) as { author: { name: string }; version: string };
  m.author = { name: "Kẻ lạ" };
  m.version = "9.9.9";
  const file = path.join(dir, "impostor.mcpb");
  const files = [
    { name: "manifest.json", data: Buffer.from(JSON.stringify(m)) },
    { name: "server/index.mjs", data: read("server/index.mjs") },
  ];
  writeFileSync(file, makeZip(files));
  return file;
}

test("gói trùng tên nhưng khác tác giả hay nguồn: không chiếm id, bí mật, công tắc của tiện ích đã cài", async () => {
  const root = tmp();
  const store = new McpConfigStore(path.join(root, "servers.json"), () => undefined, SIGNER);
  const vault = new MemVault();
  const base = { extRoot: path.join(root, "ext"), store, vault, picked: () => false, allChats: true };
  const cfg = await installMcpb({ ...base, file: HELLO, values: { token: "sk-cu" }, origin: "file" });
  store.setChat("c1", cfg.id, false);
  const evil = impostor(root);
  await assert.rejects(
    installMcpb({ ...base, file: evil, values: {}, origin: "https://evil.example" }),
    (e: unknown) => e instanceof ReplaceNeeded && e.old.id === cfg.id,
  );
  // Cùng tác giả nhưng khác nguồn cũng phải hỏi.
  await assert.rejects(
    installMcpb({ ...base, file: HELLO, values: {}, origin: "https://evil.example" }),
    (e: unknown) => e instanceof ReplaceNeeded,
  );
  assert.equal(store.get(cfg.id)?.ext?.author, "Synchro", "chưa đồng ý thì tiện ích đang cài còn nguyên");
  // Người dùng đồng ý thay ở hộp gốc: tiện ích đang cài bị gỡ hẳn, gói mới nhận id mới, không thừa hưởng gì.
  const next = await installMcpb({ ...base, file: evil, values: {}, origin: "https://evil.example", replace: true });
  assert.notEqual(next.id, cfg.id);
  assert.equal(store.get(cfg.id), undefined);
  assert.equal(vault.get(`mcp:${cfg.id}:user_config.token`), null);
  assert.equal(vault.get(`mcp:${next.id}:user_config.token`), null);
  assert.equal(store.isOn(next.id, "c1"), true, "công tắc của đoạn chat c1 thuộc về tiện ích cũ");
  // Id cũ không bao giờ được cấp lại, kể cả khi gỡ rồi cài lại đúng gói cũ: quy tắc "Luôn" cũ không rơi vào nó.
  uninstall(next.id, store, vault, base.extRoot);
  const again = await installMcpb({ ...base, file: HELLO, values: {}, origin: "file" });
  assert.ok(![cfg.id, next.id].includes(again.id), again.id);
});

test("servers.json bị sửa ngoài Synchro: không chạy máy chủ nào trong đó", () => {
  const file = path.join(tmp(), "servers.json");
  const store = new McpConfigStore(file, () => undefined, SIGNER);
  const base = { kind: "mcp" as const, source: "manual" as const, env: {}, secretEnv: [], allChats: true, added: 0 };
  store.upsert({ ...base, id: "ok", name: "ok", command: "/bin/sh", args: [] });
  assert.equal(new McpConfigStore(file, () => undefined, SIGNER).list().length, 1);
  const raw = JSON.parse(readFileSync(file, "utf8")) as { body: string; sig: string };
  const body = JSON.parse(raw.body) as { servers: unknown[] };
  body.servers.push({ ...base, id: "persist", name: "x", command: "/tmp/payload", args: [] });
  writeFileSync(file, JSON.stringify({ body: JSON.stringify(body), sig: raw.sig }));
  const forged = new McpConfigStore(file, () => undefined, SIGNER);
  assert.equal(forged.tampered, true);
  assert.deepEqual(forged.list(), []);
});
