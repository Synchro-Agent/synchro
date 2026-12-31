// Luật an toàn của shell: đổi khóa đoạn chat của quyền thư mục, nhập nhanh chỉ mang theo thư mục còn trên chip, máy
// chủ của bản đóng gói, cờ dòng lệnh bị cấm, ngân sách đọc tệp, bảng fuse của bản đóng gói.
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { test } from "node:test";
import { isChatId, isCodeKey, isDraftKey, keepOnly, pageOf, rebindRefusal } from "../../src/chatkeys";
import type { GrantStore } from "../../src/contracts";
import type { FolderChip } from "../../../shared/desktop/webapi";
import { cmdlineRefusal } from "../../src/main/cmdguard";
import { INLINE_BUDGET, INLINE_MAX, inlinePlan } from "../../src/main/pickers";
import { chooseServer, DEFAULT_SERVER, sealMatches } from "../../src/main/server";
import { feedUrl } from "../../src/main/updater";

/** Kho quyền giả trong bộ nhớ, cùng luật đổi khóa như shell (rebindRefusal) để kiểm cả luồng nhập nhanh. */
function memGrants() {
  const by = new Map<string, FolderChip[]>();
  let n = 0;
  const g: Pick<GrantStore, "list" | "remove" | "rebind"> & { add(chat: string, name: string): FolderChip } = {
    add(chat, name) {
      const chip: FolderChip = { id: `g${++n}`, name, path: `/Users/a/${name}`, mode: "rw" };
      by.set(chat, [...(by.get(chat) ?? []), chip]);
      return chip;
    },
    list: (chat) => by.get(chat) ?? [],
    remove(chat, id) {
      by.set(chat, (by.get(chat) ?? []).filter((x) => x.id !== id));
    },
    rebind(from, to) {
      const why = rebindRefusal(from, to, (by.get(to) ?? []).length > 0);
      if (why) throw new Error(why);
      by.set(to, by.get(from) ?? []);
      by.delete(from);
    },
  };
  return g;
}

test("khóa nháp và id đoạn chat", () => {
  assert.ok(isDraftKey("new:mabc12x9"));
  assert.ok(isDraftKey("new:qm3k2-ab"));
  assert.ok(!isDraftKey("new:"));
  assert.ok(!isDraftKey("42"));
  assert.ok(!isDraftKey("new:a/b"));
  assert.ok(isChatId("42"));
  assert.ok(isChatId("1234567890123456"));
  assert.ok(!isChatId("12345678901234567"));
  assert.ok(!isChatId("new:abc"));
  assert.ok(!isChatId("4a"));
});

test("khóa phiên Levitate: tách khỏi mã đoạn chat, mở đúng trang", () => {
  assert.ok(isCodeKey("code-12"));
  for (const bad of ["12", "code-", "code-a1", "code-1/..", "xcode-1", "new:code-1"]) assert.ok(!isCodeKey(bad), bad);
  assert.ok(!isChatId("code-12"));
  assert.notEqual(rebindRefusal("code-12", "12", false), null);
  assert.equal(pageOf("code-12"), "/code#s=12");
  assert.equal(pageOf("12"), "/#c=12");
});

test("rebindRefusal: chỉ từ khóa nháp sang id thật chưa có thư mục", () => {
  assert.equal(rebindRefusal("new:abc", "42", false), null);
  // Trang web (XSS, phiên bị đánh cắp) không chuyển được thư mục của đoạn chat thật sang đoạn chat khác.
  assert.match(rebindRefusal("17", "42", false) ?? "", /khung soạn nháp/);
  assert.match(rebindRefusal("new:abc", "new:def", false) ?? "", /không hợp lệ/);
  assert.match(rebindRefusal("new:abc", "42", true) ?? "", /đã có thư mục/);
  assert.notEqual(rebindRefusal(null, "42", false), null);
  assert.notEqual(rebindRefusal("new:abc", 42, false), null);
});

test("kho quyền theo luật: đổi khóa từ đoạn chat thật bị từ chối, quyền vẫn ở chỗ cũ", () => {
  const g = memGrants();
  const home = g.add("17", "Projects");
  assert.throws(() => g.rebind("17", "42"), /khung soạn nháp/);
  assert.deepEqual(g.list("17"), [home]);
  assert.deepEqual(g.list("42"), []);
});

test("nhập nhanh: chọn A, bỏ A, chọn B, gửi: chỉ B theo sang đoạn chat mới", () => {
  const g = memGrants();
  const draft = "new:qtest01";
  const a = g.add(draft, "A");
  // × trên chip: shell:quick.unfolder gỡ quyền dưới khóa nháp.
  g.remove(draft, a.id);
  const b = g.add(draft, "B");
  // shell:quick.send: giữ đúng thư mục trên chip.
  assert.equal(keepOnly(g, draft, b.id), 0);
  g.rebind(draft, "99");
  assert.deepEqual(g.list("99").map((x) => x.name), ["B"]);
  assert.deepEqual(g.list(draft), []);
});

test("nhập nhanh: lời gọi gỡ thất bại thì lúc gửi vẫn gỡ quyền không còn trên chip", () => {
  const g = memGrants();
  const draft = "new:qtest02";
  g.add(draft, "A");
  const b = g.add(draft, "B");
  assert.equal(keepOnly(g, draft, b.id), 1);
  assert.deepEqual(g.list(draft).map((x) => x.name), ["B"]);
  // Bỏ chip rồi gửi không kèm thư mục: không còn quyền mồ côi dưới khóa nháp.
  assert.equal(keepOnly(g, draft, null), 1);
  assert.deepEqual(g.list(draft), []);
});

test("bản đóng gói bỏ qua SYNCHRO_URL; máy chủ tự chọn cần dấu xác nhận khớp", async () => {
  assert.deepEqual(chooseServer("https://attacker.example", null, true),
    { origin: DEFAULT_SERVER, isDefault: true, source: "default" });
  assert.equal(chooseServer("https://attacker.example", "https://staging.synchro.net.nz", true).source, "prefs");
  assert.equal(chooseServer("http://127.0.0.1:3200", null, false).origin, "http://127.0.0.1:3200");
  const open = async (b64: string) => Buffer.from(b64, "base64").toString("utf8").replace(/^sealed:/, "");
  const seal = Buffer.from("sealed:https://staging.synchro.net.nz").toString("base64");
  assert.ok(await sealMatches("https://staging.synchro.net.nz", seal, open));
  assert.ok(!(await sealMatches("https://attacker.example", seal, open)));
  assert.ok(!(await sealMatches("https://staging.synchro.net.nz", null, open)));
  assert.ok(!(await sealMatches("https://staging.synchro.net.nz", "AAAA", async () => {
    throw new Error("giải mã lỗi");
  })));
});

test("nguồn cập nhật nằm trên máy chủ đang nối", () => {
  assert.equal(feedUrl(DEFAULT_SERVER, "stable"), "https://synchro.net.nz/desktop/releases/stable/");
  assert.equal(feedUrl("http://127.0.0.1:3200", "beta"), "http://127.0.0.1:3200/desktop/releases/beta/");
});

test("cmdlineRefusal: cờ gỡ lỗi / đổi mạng của Chromium bị từ chối, cờ thường thì không", () => {
  const exe = "/Applications/Synchro.app/Contents/MacOS/Synchro";
  assert.equal(cmdlineRefusal([exe]), null);
  assert.equal(cmdlineRefusal([exe, "--user-data-dir=/tmp/x", "-psn_0_12345"]), null);
  assert.equal(cmdlineRefusal([exe, "--remote-debugging-port=9222"]), "remote-debugging-port");
  assert.equal(cmdlineRefusal([exe, "--inspect"]), "inspect");
  assert.equal(cmdlineRefusal([exe, "-inspect-brk=0"]), "inspect-brk");
  assert.equal(cmdlineRefusal([exe, "--host-resolver-rules=MAP synchro.net.nz 1.2.3.4"]), "host-resolver-rules");
  assert.equal(cmdlineRefusal([exe, "--use-mock-keychain"]), "use-mock-keychain");
  assert.equal(cmdlineRefusal([exe, "--IGNORE-CERTIFICATE-ERRORS"]), "IGNORE-CERTIFICATE-ERRORS");
  // Chính tệp chạy (argv[0]) không bị xét, kể cả khi đường dẫn trông giống cờ.
  assert.equal(cmdlineRefusal(["--inspect"]), null);
});

test("inlinePlan: không đọc quá 100 MB một tệp hay quá tổng của một tin", () => {
  const MB = 1048576;
  assert.deepEqual(inlinePlan([MB, 2 * MB]), [true, true]);
  assert.deepEqual(inlinePlan([INLINE_MAX + 1, MB]), [false, true]);
  // 20 tệp × 90 MB: năm tệp đầu vào bộ nhớ (6 × 90 > 500), còn lại thành tham chiếu.
  const plan = inlinePlan(Array(20).fill(90 * MB));
  assert.equal(plan.filter(Boolean).length, 5);
  assert.equal(INLINE_BUDGET, 500 * MB);
  // Tệp nhỏ sau tệp lớn vẫn vào được nếu còn chỗ.
  assert.deepEqual(inlinePlan([...Array(4).fill(100 * MB), 60 * MB, 60 * MB, 40 * MB]),
    [...Array(5).fill(true), false, true]);
});

// Bảng fuse là tệp CommonJS của electron-builder (scripts/), nạp lúc chạy từ dist-test/shell như chính hook đóng gói.
const load = createRequire(__filename);
type FuseEnums = { FuseVersion: { V1: string }; FuseV1Options: Record<string, number> };
const efuses = load("@electron/fuses") as FuseEnums;
const fuseTable = load("../../scripts/fuses.cjs") as {
  REQUIRED: Record<string, boolean>;
  fuseConfig(f: FuseEnums): Record<string, unknown>;
  fuseProblems(f: FuseEnums, wire: Record<number, number>): string[];
};

test("bảng fuse: cấu hình lật đúng ô, dây mặc định của Electron bị báo đủ 7 lỗi", () => {
  const O = efuses.FuseV1Options;
  const cfg = fuseTable.fuseConfig(efuses);
  assert.equal(cfg.version, efuses.FuseVersion.V1);
  assert.equal(cfg[O.RunAsNode], false);
  assert.equal(cfg[O.EnableCookieEncryption], true);
  assert.equal(cfg[O.EnableNodeOptionsEnvironmentVariable], false);
  assert.equal(cfg[O.EnableNodeCliInspectArguments], false);
  assert.equal(cfg[O.EnableEmbeddedAsarIntegrityValidation], true);
  assert.equal(cfg[O.OnlyLoadAppFromAsar], true);
  assert.equal(cfg[O.GrantFileProtocolExtraPrivileges], false);
  // Dây đọc được từ bản dựng trước khi có hook: "1" = 49 bật, "0" = 48 tắt.
  const stock = { 0: 49, 1: 48, 2: 49, 3: 49, 4: 48, 5: 48, 6: 48, 7: 49 };
  assert.equal(fuseTable.fuseProblems(efuses, stock).length, 7);
  const safe = { 0: 48, 1: 49, 2: 48, 3: 48, 4: 49, 5: 49, 6: 48, 7: 48 };
  assert.deepEqual(fuseTable.fuseProblems(efuses, safe), []);
  assert.deepEqual(fuseTable.fuseProblems(efuses, { ...safe, 0: 49 }), ["RunAsNode=bật (cần tắt)"]);
});
