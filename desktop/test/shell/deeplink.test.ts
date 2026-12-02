// Khớp liên kết sâu synchro:// (deeplink.ts): danh sách cho phép, giới hạn độ dài, không đoán.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { LinkRouter, linkFromArgv, parseLink } from "../../src/main/deeplink";

test("parseLink nhận đúng các đường cho phép", () => {
  assert.equal(parseLink("synchro://chat/1732000000000")?.arg, "1732000000000");
  assert.equal(parseLink("synchro://new")?.route, "new");
  assert.equal(parseLink("synchro://new?text=xin%20chao")?.url.searchParams.get("text"), "xin chao");
  assert.equal(parseLink("synchro://settings")?.arg, null);
  assert.equal(parseLink("synchro://settings/permissions")?.arg, "permissions");
  assert.equal(parseLink("synchro://signin?h=abc_123&code=Zx-9")?.route, "signin");
  assert.equal(parseLink("synchro://mcpb?url=https%3A%2F%2Fexample.com%2Fa.mcpb")?.route, "mcpb");
});

test("parseLink từ chối liên kết lạ hay quá giới hạn", () => {
  const bad = [
    "https://synchro.net.nz/chat/1",
    "synchro://run?cmd=rm",
    "synchro://chat/",
    "synchro://chat/1/2",
    "synchro://chat/" + "a".repeat(65),
    "synchro://chat/..%2F..",
    "synchro://settings/Permissions",
    "synchro://settings/a/b",
    "synchro://signin?h=abc",
    "synchro://signin?h=a b&code=c",
    "synchro://signin?h=a&code=b&extra=1",
    "synchro://mcpb?url=http://example.com/a.mcpb",
    "synchro://mcpb?url=file:///tmp/a.mcpb",
    "synchro://new?text=" + "x".repeat(501),
    "synchro://new/extra",
    "synchro://user:pw@chat/1",
    "synchro://chat:99/1",
    "synchro://" + "x".repeat(3000),
  ];
  for (const b of bad) assert.equal(parseLink(b), null, b);
});

test("linkFromArgv tìm liên kết trong dòng lệnh", () => {
  assert.equal(linkFromArgv(["/Applications/Synchro.app/Contents/MacOS/Synchro", "synchro://chat/5"]),
    "synchro://chat/5");
  assert.equal(linkFromArgv(["Synchro", "--flag"]), null);
});

test("LinkRouter giữ liên kết đến trước khi sẵn sàng, gọi đúng xử lý, bỏ liên kết hỏng", async () => {
  const r = new LinkRouter();
  const got: string[] = [];
  r.on("chat", (u) => {
    got.push(u.pathname);
  });
  assert.equal(await r.dispatch("synchro://chat/7"), false);
  assert.deepEqual(got, []);
  r.markReady();
  await new Promise((ok) => setTimeout(ok, 0));
  assert.deepEqual(got, ["/7"]);
  assert.equal(await r.dispatch("synchro://chat/8"), true);
  assert.equal(await r.dispatch("synchro://evil"), false);
  assert.equal(await r.dispatch("synchro://new"), false);
  assert.deepEqual(got, ["/7", "/8"]);
});
