// Công cụ có sẵn cho app macOS: lớp rủi ro đúng việc (gửi thư là "send": không trong phiên, không luôn), tham số đi vào
// script dưới dạng hằng JSON (không ghép được mã), hộp cát chỉ một app đích, kết quả thư / tab trình duyệt mang dấu nội
// dung lạ, mã JXA của mọi việc biên dịch được (osacompile chỉ biên dịch, không chạy nên macOS không hỏi quyền), Finder
// đặt thẻ thật trên tệp tạm, Spotlight bỏ kết quả trong vùng cấm.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type { LocalTool, ToolCtx } from "../../src/contracts";
import { jxa, macAppTools, noteHtml } from "../../src/mcpcu/apps/macapps";
import { HelperError } from "../../src/mcpcu/cu/helper";
import { ctx, FakeHelper, tmp } from "./util";

type Sent = { source: string; allowEvents: string[]; lang: string };

function tools(route?: (m: string, p: Record<string, unknown>) => unknown, exec?: (c: string, a: string[]) => string) {
  const helper = new FakeHelper(route ?? (() => ({ result: "[]" })));
  const revealed: string[] = [];
  const opened: Record<string, unknown>[] = [];
  const open: LocalTool = {
    def: { name: "apps", family: "apps", readOnly: false, label: "", description: "", input_schema: {} },
    classify: async (i) => [{ cls: "app-launch", target: { kind: "path", id: String(i.file), label: "" }, key: "k",
      title: "Mở?", detail: "", session: true, always: true }],
    run: async (i) => {
      opened.push(i);
      return { content: "đã mở" };
    },
  };
  const list = macAppTools({
    helper,
    denyRead: ["/data"],
    finder: { reveal: (p) => revealed.push(p), open },
    deny: ["/data", "/Users/u/Library"],
    exec: exec ? async (c, a) => exec(c, a) : undefined,
  });
  const by = (n: string) => list.find((t) => t.def.name === n)!;
  return { helper, by, list, revealed, opened };
}

const P = (source: string) => JSON.parse(source.split("\n")[0].replace(/^const P = /, "").replace(/;$/, ""));

test("mọi công cụ app macOS có mặt, họ macapps, bật sẵn không cần cài", () => {
  const { list } = tools();
  assert.deepEqual(list.map((t) => t.def.name), [
    "mac_notes", "mac_calendar", "mac_reminders", "mac_mail", "mac_photos", "mac_music", "mac_browser",
    "mac_finder", "mac_spotlight",
  ]);
  for (const t of list) {
    assert.equal(t.def.family, "macapps");
    assert.ok(t.def.description.length > 40, t.def.name);
  }
  assert.equal(list.find((t) => t.def.name === "mac_spotlight")!.def.readOnly, true);
});

test("lớp rủi ro: việc trong app là automation theo app (cùng khóa với applescript_run); gửi thư là send", async () => {
  const { by } = tools();
  const c = ctx();
  const [n] = await by("mac_notes").classify({ action: "search", query: "họp" }, c);
  assert.equal(n.cls, "automation");
  // Đọc thêm sau nội dung lạ không đưa được gì ra ngoài: chế độ Tự động không hỏi lại; tạo ghi chú thì vẫn hỏi.
  assert.equal(n.readOnly, true);
  const [w] = await by("mac_notes").classify({ action: "create", title: "x" }, c);
  assert.equal(w.readOnly, undefined);
  assert.equal(n.key, "automation:com.apple.Notes");
  const [s] = await by("mac_mail").classify(
    { action: "send", to: ["lan@example.com"], subject: "Báo cáo", body: "x" },
    c,
  );
  assert.equal(s.cls, "send");
  assert.equal(s.session || s.always, false);
  assert.match(s.title, /Gửi thư "Báo cáo" tới lan@example.com/);
  const [d] = await by("mac_mail").classify({ action: "draft", to: "lan@example.com", subject: "Nháp" }, c);
  assert.equal(d.cls, "automation");
  const [b] = await by("mac_browser").classify({ action: "tabs", browser: "chrome" }, c);
  assert.equal(b.target.id, "com.google.Chrome");
  assert.equal(b.guard, undefined);
  // Mở liên kết trong trình duyệt thật của người dùng gửi được dữ liệu ra ngoài: guard (hỏi mỗi lần sau nội dung lạ).
  const [o] = await by("mac_browser").classify({ action: "open", url: "https://example.com/?q=1" }, c);
  assert.equal(o.guard, true);
});

test("tham số là hằng JSON, hộp cát một app; thư, ghi chú, lịch, tab trình duyệt là nội dung lạ", async () => {
  const { by, helper } = tools(() => ({ result: '[{"id":1}]' }));
  const evil = 'x"); Application("Terminal").doScript("rm -rf ~"); ("';
  const r = await by("mac_notes").run({ action: "search", query: evil }, ctx());
  // Ghi chú người khác chia sẻ, lời mời họp, danh sách Lời nhắc chung: chữ của người khác.
  assert.equal(r.taint, true);
  assert.equal((await by("mac_calendar").run({ action: "events" }, ctx())).taint, true);
  assert.equal((await by("mac_reminders").run({ action: "list" }, ctx())).taint, true);
  assert.equal((await by("mac_music").run({ action: "now_playing" }, ctx())).taint, undefined);
  helper.calls.length = 0;
  await by("mac_notes").run({ action: "search", query: evil }, ctx());
  const call = helper.calls[0];
  assert.equal(call.method, "script");
  const sent = call.params as unknown as Sent;
  assert.equal(sent.lang, "jxa");
  assert.deepEqual(sent.allowEvents, ["com.apple.Notes"]);
  assert.deepEqual(P(sent.source), { query: evil, limit: 20 });
  assert.equal(sent.source.split("\n").filter((l) => l.includes("doScript")).length, 1, "chỉ nằm trong hằng P");
  const m = await by("mac_mail").run({ action: "read", id: 42 }, ctx());
  assert.equal(m.taint, true);
  const t = await by("mac_browser").run({ action: "tabs" }, ctx());
  assert.equal(t.taint, true);
  assert.deepEqual((helper.calls.at(-1)!.params as unknown as Sent).allowEvents, ["com.apple.Safari"]);
});

test("tham số sai báo bằng lời: email, ngày giờ, liên kết không phải http", async () => {
  const { by } = tools();
  const c = ctx();
  await assert.rejects(by("mac_mail").classify({ action: "send", to: ["không-phải-email"], subject: "x" }, c), /Email/);
  await assert.rejects(by("mac_calendar").classify({ action: "create", title: "x", start: "mai" }, c), /ISO 8601/);
  await assert.rejects(by("mac_browser").classify({ action: "open", url: "file:///etc/passwd" }, c), /http/);
  await assert.rejects(by("mac_photos").classify({ action: "search" }, c), /query hoặc from/);
  await assert.rejects(by("mac_notes").classify({ action: "xoa" }, c), /action/);
});

test("Lịch: mặc định 7 ngày tới; sự kiện không có giờ kết thúc dài 1 giờ", async () => {
  const { by, helper } = tools(() => ({ result: "{}" }));
  await by("mac_calendar").run({ action: "events" }, ctx());
  const p = P((helper.calls[0].params as unknown as Sent).source);
  assert.equal(Date.parse(p.to) - Date.parse(p.from), 7 * 86_400_000);
  await by("mac_calendar").run({ action: "create", title: "Họp", start: "2026-11-24T09:00:00Z" }, ctx());
  const q = P((helper.calls[1].params as unknown as Sent).source);
  assert.equal(q.end, "2026-11-24T10:00:00.000Z");
});

test("Ghi chú: thân HTML thoát ký tự, dòng đầu là tiêu đề", () => {
  assert.equal(noteHtml("A <b>", "x & y\n"), "<div><h1>A &lt;b&gt;</h1></div><div>x &amp; y</div><div><br></div>");
});

test("Ảnh: xuất vào thư mục nháp của đoạn chat, trả đường dẫn tệp mới", async () => {
  const draft = tmp("photos-");
  const { by } = tools((m, p) => {
    const src = String(p.source);
    writeFileSync(path.join(P(src).dir, "IMG_1.jpeg"), "x");
    return { result: '{"exported":1}' };
  });
  const c: ToolCtx = { ...ctx(), draftDir: draft };
  const r = await by("mac_photos").run({ action: "export", ids: ["abc/L0/001"] }, c);
  assert.deepEqual(JSON.parse(r.content).exported, [path.join(draft, "IMG_1.jpeg")]);
});

test("thiếu app hay bị từ chối quyền Tự động hóa: lời rõ ràng, dòng Mở Cài đặt kèm tên app", async () => {
  const missing = tools(() => new HelperError("not_found", "x"));
  await assert.rejects(missing.by("mac_music").run({ action: "play" }, ctx()), /không có ứng dụng Music/);
  const denied = new HelperError("no_automation_permission", "chặn");
  denied.perm = { kind: "automation" };
  const no = tools(() => denied);
  await assert.rejects(no.by("mac_reminders").run({ action: "lists" }, ctx()), (e: HelperError) => {
    assert.deepEqual(e.perm, { kind: "automation", app: "Reminders" });
    return true;
  });
});

const noCompiler = !existsSync("/usr/bin/osacompile");
test("mã JXA của mọi việc biên dịch được (osacompile, không chạy)", { skip: noCompiler }, async () => {
  const { list, helper } = tools(() => ({ result: "{}" }));
  const inputs: Record<string, Record<string, unknown>[]> = {
    mac_notes: [{ action: "search", query: "a" }, { action: "read", id: "x" }, { action: "create", title: "t" },
      { action: "folders" }],
    mac_calendar: [{ action: "calendars" }, { action: "events" },
      { action: "create", title: "t", start: "2026-11-24T09:00:00Z" }],
    mac_reminders: [{ action: "lists" }, { action: "list" }, { action: "create", title: "t" },
      { action: "complete", id: "x" }],
    mac_mail: [{ action: "recent" }, { action: "search", query: "a" }, { action: "read", id: 1 },
      { action: "draft", to: ["a@b.co"], subject: "s" }, { action: "send", to: ["a@b.co"], subject: "s" }],
    mac_photos: [{ action: "search", query: "a" }, { action: "export", ids: ["x"] }],
    mac_music: [
      ...["play", "pause", "next", "previous", "now_playing"].map((a): Record<string, unknown> => ({ action: a })),
      { action: "search_play", query: "a" },
    ],
    mac_browser: ["safari", "chrome"].flatMap((b) => [{ action: "tabs", browser: b }, { action: "current", browser: b },
      { action: "open", browser: b, url: "https://synchro.net.nz" }]),
  };
  const dir = tmp("jxa-");
  mkdirSync(dir, { recursive: true });
  let n = 0;
  for (const t of list) {
    for (const input of inputs[t.def.name] ?? []) {
      await t.run(input, { ...ctx(), draftDir: dir });
      const src = String(helper.calls.at(-1)!.params.source);
      const f = path.join(dir, `s${n++}.js`);
      writeFileSync(f, src);
      execFileSync("/usr/bin/osacompile", ["-l", "JavaScript", "-o", f.replace(/\.js$/, ".scpt"), f]);
    }
  }
  assert.equal(n, 30);
  assert.match(jxa("1", { a: "</x>" }), /^const P = \{"a":"<\/x>"\};\n1$/);
});

test("Finder: hiện ngoài vùng cấm; đặt thẻ thật (plist nhị phân trong xattr); mở theo luật của apps", async () => {
  const { by, revealed, opened } = tools();
  const c = ctx();
  await by("mac_finder").run({ action: "reveal", path: "/Users/u/Documents/a.pdf" }, c);
  assert.deepEqual(revealed, ["/Users/u/Documents/a.pdf"]);
  // Ngoài thư mục đã cấp không còn là "đọc trong thư mục": hỏi khi bật Hỏi trước, hay sau nội dung lạ.
  const [out] = await by("mac_finder").classify({ action: "tags", path: "/Users/u/Documents/a.pdf" }, c);
  assert.equal(out.cls, "exec");
  assert.equal(out.always, false);
  const draft = tmp("draft-");
  const [inside] = await by("mac_finder").classify({ action: "reveal", path: path.join(draft, "a.txt") },
    { ...c, draftDir: draft });
  assert.equal(inside.cls, "fs-read");
  await assert.rejects(by("mac_finder").classify({ action: "reveal", path: "/Users/u/Library/Mail" }, c), /không đụng/);
  const [o] = await by("mac_finder").classify({ action: "open", path: "/x/a.pdf" }, c);
  assert.equal(o.cls, "app-launch");
  await by("mac_finder").run({ action: "open", path: "/x/a.pdf" }, c);
  assert.deepEqual(opened, [{ action: "open", file: "/x/a.pdf" }]);

  const dir = tmp("tags-");
  const f = path.join(dir, "báo cáo.txt");
  writeFileSync(f, "x");
  const real = tools(undefined, (cmd, args) => execFileSync(cmd, args).toString());
  const inGrant: ToolCtx = { ...ctx(), resolve: async (p) => p };
  const [spec] = await real.by("mac_finder").classify({ action: "set_tags", path: f, tags: ["Đỏ"] }, inGrant);
  assert.equal(spec.cls, "fs-overwrite");
  await real.by("mac_finder").run({ action: "set_tags", path: f, tags: ["Đỏ", "Quan trọng"] }, inGrant);
  const hex = execFileSync("/usr/bin/xattr", ["-px", "com.apple.metadata:_kMDItemUserTags", f]).toString();
  const bin = path.join(dir, "t.plist");
  writeFileSync(bin, Buffer.from(hex.replace(/\s+/g, ""), "hex"));
  const json = execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", bin]).toString();
  assert.deepEqual(JSON.parse(json), ["Đỏ", "Quan trọng"]);
  await real.by("mac_finder").run({ action: "set_tags", path: f, tags: [] }, inGrant);
  assert.throws(() => execFileSync("/usr/bin/xattr", ["-p", "com.apple.metadata:_kMDItemUserTags", f], {
    stdio: "ignore",
  }));
});

test("Spotlight: mdfind theo tên hoặc nội dung, bỏ kết quả trong dữ liệu của app và ~/Library", async () => {
  const seen: string[][] = [];
  const { by } = tools(undefined, (cmd, args) => {
    seen.push([cmd, ...args]);
    return ["/Users/u/Documents/a.pdf", "/data/vault.bin", "/Users/u/Library/Mail/x.emlx", "/Users/u/b.pdf", ""]
      .join("\0");
  });
  const r = await by("mac_spotlight").run({ query: "hợp đồng", name: true, folder: "/Users/u" }, ctx());
  assert.deepEqual(seen[0], ["/usr/bin/mdfind", "-0", "-onlyin", "/Users/u", "-name", "hợp đồng"]);
  assert.equal(r.content, "/Users/u/Documents/a.pdf\n/Users/u/b.pdf");
  const many = tools(undefined, () => Array.from({ length: 40 }, (_, i) => `/Users/u/f${i}`).join("\0"));
  const r2 = await many.by("mac_spotlight").run({ query: "f", limit: 5 }, ctx());
  assert.match(r2.content, /\/Users\/u\/f4\n\(còn 35 kết quả khác\)$/);
  assert.equal(r.taint, true, "tên tệp lấy từ khắp máy là chữ người khác đặt");
  // Tìm khắp máy hay trong thư mục chưa cấp: không còn là đọc trong thư mục (hỏi khi bật Hỏi trước, sau nội dung lạ).
  const [s] = await by("mac_spotlight").classify({ query: "x" }, ctx());
  assert.equal(s.cls, "exec");
  const [s2] = await by("mac_spotlight").classify({ query: "x", folder: "/Users/u" }, ctx());
  assert.equal(s2.cls, "exec");
  const draft = tmp("draft-");
  const [s3] = await by("mac_spotlight").classify({ query: "x", folder: draft }, { ...ctx(), draftDir: draft });
  assert.equal(s3.cls, "fs-read");
  // Tìm trong thư mục đã cấp: tên tệp của chính người dùng, không phải nội dung lạ.
  const own = await by("mac_spotlight").run({ query: "x", folder: draft }, { ...ctx(), draftDir: draft });
  assert.equal(own.taint, undefined);
  // Chữ bắt đầu bằng "-" là tùy chọn của mdfind (-live chờ mãi): bị từ chối trước khi chạy.
  await assert.rejects(by("mac_spotlight").classify({ query: "-live" }, ctx()), /dấu gạch ngang/);
  await assert.rejects(by("mac_spotlight").run({ query: " -live" }, ctx()), /dấu gạch ngang/);
});
