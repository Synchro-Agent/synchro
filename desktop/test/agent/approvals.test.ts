// R8: trả lời thẻ duyệt chỉ nhận khi mang đúng vé của thẻ (vé chỉ gửi tới view cục bộ app://local/approval/).
// Thẻ gộp lời gọi song song của cùng lượt, giới hạn số thẻ chờ, hết hạn trả timeout.
import assert from "node:assert/strict";
import test from "node:test";
import { Approvals, AskError, type CardView, isLocalSender } from "../../src/agent/approvals";
import type { PermSpec } from "../../src/contracts";
import { env } from "./helpers";

const s = (title: string, more: Partial<PermSpec> = {}): PermSpec => ({
  cls: "exec",
  key: title,
  target: { kind: "command", id: title, label: title },
  title,
  detail: title,
  session: true,
  always: true,
  ...more,
});
function mk(max = 20, waitMs = 60_000) {
  const shown: CardView[] = [];
  const a = new Approvals({
    show: (c) => shown.push(structuredClone(c)),
    hide: () => {},
    changed: () => {},
    max,
    waitMs,
  });
  return { a, shown };
}

test("sai vé, thiếu vé, vé của thẻ khác: không có tác dụng; đúng vé thì xong", async () => {
  const { a, shown } = mk();
  const sig = new AbortController().signal;
  const p1 = a.ask(env({ tool: "shell_run", turn: "A" }), "shell_run", [s("npm test")], "", sig);
  const p2 = a.ask(env({ tool: "shell_run", turn: "B" }), "shell_run", [s("npm i")], "", sig);
  const [c1, c2] = a.pending();
  assert.equal(a.answer({ id: c1.id, ticket: "", choice: "session" }), false);
  assert.equal(a.answer({ id: c1.id, ticket: c2.ticket, choice: "session" }), false);
  assert.equal(a.answer({ id: c1.id, ticket: c1.ticket.replace(/.$/, "x"), choice: "session" }), false);
  assert.equal(a.answer({ id: c1.id, ticket: c1.ticket, choice: "bogus" as "once" }), false);
  assert.equal(a.count(), 2);
  assert.ok(a.answer({ id: c1.id, ticket: c1.ticket, choice: "session", rev: c1.rev }));
  assert.deepEqual(await p1, { choice: "session", note: undefined });
  assert.ok(a.answer({ id: c2.id, ticket: c2.ticket, choice: "deny", note: "đừng", items: c2.items.map((i) => i.id) }));
  assert.deepEqual(await p2, { choice: "deny", note: "đừng" });
  assert.ok(shown.length >= 2);
});

test("lời gọi song song của cùng lượt gộp vào một thẻ; 'Luôn' hạ xuống mức thẻ cho phép", async () => {
  const { a } = mk();
  const sig = new AbortController().signal;
  const ps = [
    a.ask(env({ tool: "shell_run", turn: "T" }), "shell_run", [s("a")], "", sig),
    a.ask(env({ tool: "shell_run", turn: "T" }), "shell_run", [s("b", { always: false })], "", sig),
    a.ask(env({ tool: "shell_run", turn: "T" }), "shell_run", [s("c", { always: false, session: false })], "", sig),
  ];
  const cards = a.pending();
  assert.equal(cards.length, 1);
  assert.equal(cards[0].items.length, 3);
  assert.ok(a.answer({ id: cards[0].id, ticket: cards[0].ticket, choice: "always", rev: cards[0].rev }));
  assert.deepEqual(
    (await Promise.all(ps)).map((x) => x.choice),
    ["always", "session", "once"],
  );
});

test("mục đến sau lúc view vẽ không được duyệt theo; trả lời cả thẻ với rev cũ bị từ chối", async () => {
  const { a } = mk();
  const sig = new AbortController().signal;
  const p1 = a.ask(env({ tool: "shell_run", turn: "T" }), "shell_run", [s("npm test")], "", sig);
  const seen = structuredClone(a.pending()[0]);
  // Cùng lượt, đến sau khi view đã vẽ thẻ: một lệnh nguy hiểm mà người dùng chưa thấy.
  let late = "chờ";
  const danger = [s("rm -rf ~", { cls: "exec-danger" })];
  const p2 = a.ask(env({ tool: "shell_run", turn: "T" }), "shell_run", danger, "", sig);
  void p2.then((x) => (late = x.choice));
  assert.equal(a.answer({ id: seen.id, ticket: seen.ticket, choice: "once", rev: seen.rev }), false);
  assert.equal(a.answer({ id: seen.id, ticket: seen.ticket, choice: "once" }), false);
  assert.ok(a.answer({ id: seen.id, ticket: seen.ticket, choice: "once", items: seen.items.map((i) => i.id) }));
  assert.deepEqual(await p1, { choice: "once", note: undefined });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(late, "chờ");
  const now = a.pending()[0];
  assert.equal(now.items.length, 1);
  assert.ok(a.answer({ id: now.id, ticket: now.ticket, choice: "deny", rev: now.rev }));
  assert.equal((await p2).choice, "deny");
});

test("quá số thẻ chờ trả busy; hết hạn trả timeout; tạm dừng hủy thẻ", async () => {
  const { a } = mk(1, 50);
  const sig = new AbortController().signal;
  const p = a.ask(env({ tool: "x", turn: "1" }), "x", [s("a")], "", sig);
  await assert.rejects(
    a.ask(env({ tool: "x", turn: "2" }), "x", [s("b")], "", sig),
    (e: AskError) => e.code === "busy",
  );
  await assert.rejects(p, (e: AskError) => e.code === "timeout");
  const { a: b } = mk();
  const ac = new AbortController();
  const q = b.ask(env({ tool: "x" }), "x", [s("a")], "", ac.signal);
  ac.abort();
  await assert.rejects(q, (e: AskError) => e.code === "paused");
  assert.equal(b.count(), 0);
});

test("chỉ view app://local/ là nơi gửi hợp lệ", () => {
  assert.ok(isLocalSender("app://local/approval/index.html"));
  for (const u of ["https://synchro.net.nz/", "app://localhost/", "http://app://local/", "", null])
    assert.ok(!isLocalSender(u), String(u));
});
