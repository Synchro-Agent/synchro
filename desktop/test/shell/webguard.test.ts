// Bộ lọc điều hướng và quyền trình duyệt của view web (webguard.ts).
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { navDecision, permDecision, webLinkAllowed } from "../../src/main/webguard";

const O = "https://synchro.net.nz";

test("navDecision: cùng nguồn cho, https/mailto ra trình duyệt, synchro:// về app, còn lại chặn", () => {
  assert.equal(navDecision(O + "/#c=12", O), "allow");
  assert.equal(navDecision("https://accounts.google.com/o/oauth2", O), "external");
  assert.equal(navDecision("mailto:a@b.c", O), "external");
  assert.equal(navDecision("synchro://settings/extensions", O), "link");
  assert.equal(navDecision("http://synchro.net.nz/", O), "deny");
  assert.equal(navDecision("file:///etc/passwd", O), "deny");
  assert.equal(navDecision("javascript:alert(1)", O), "deny");
  assert.equal(navDecision("app://local/dock/index.html", O), "deny");
  assert.equal(navDecision("data:text/html,x", O), "deny");
  assert.equal(navDecision("::", O), "deny");
});

test("webLinkAllowed: trang web chỉ mở được Cài đặt, đoạn chat, nhập nhanh", () => {
  assert.ok(webLinkAllowed("synchro://settings/extensions"));
  assert.ok(webLinkAllowed("synchro://chat/123"));
  assert.ok(!webLinkAllowed("synchro://signin?h=a&code=b"));
  assert.ok(!webLinkAllowed("synchro://mcpb?url=https://x.y/a.mcpb"));
  assert.ok(!webLinkAllowed("https://synchro.net.nz/"));
});

test("permDecision: chỉ nguồn Synchro; thông báo, micro, ghi bộ nhớ tạm", () => {
  assert.ok(permDecision({ permission: "notifications", requestingOrigin: O }, O));
  assert.ok(permDecision({ permission: "clipboard-sanitized-write", requestingOrigin: O }, O));
  assert.ok(permDecision({ permission: "media", requestingOrigin: O, mediaTypes: ["audio"] }, O));
  assert.ok(!permDecision({ permission: "media", requestingOrigin: O, mediaTypes: ["audio", "video"] }, O));
  assert.ok(!permDecision({ permission: "media", requestingOrigin: O, mediaTypes: [] }, O));
  assert.ok(!permDecision({ permission: "geolocation", requestingOrigin: O }, O));
  assert.ok(!permDecision({ permission: "clipboard-read", requestingOrigin: O }, O));
  assert.ok(!permDecision({ permission: "notifications", requestingOrigin: "https://evil.example" }, O));
});
