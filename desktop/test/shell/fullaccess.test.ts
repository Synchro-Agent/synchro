// Thẻ Toàn quyền (src/main/fullaccess.ts) đi qua kênh thật (Ipc) và kho quyền thật (Policy): chỉ người dùng bấm
// trên thẻ mới bật được; trang web, lượt chat, model và cú bấm tới sớm thì không.
import { strict as assert } from "node:assert";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { DeskMachine } from "../../../shared/desktop/webapi";
import type { LocalIpc } from "../../src/contracts";
import { FULL_ARM_MS, FULL_COOLDOWN_MS, FullAccess, FullAsk } from "../../src/main/fullaccess";
import { Policy } from "../../src/agent/policy";
import { env, testCore } from "../agent/helpers";

type Handler = { views: string[]; fn: (p: unknown) => unknown };

/** Cửa sổ giả: kênh giữ đúng danh sách view như Ipc.handle, lớp phủ và trang do bài thử đặt. */
function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const { core, dir, close } = testCore({ mode: "auto" });
  t.after(close);
  // Mở lại app: đọc policy.json đã ký từ đĩa bằng khóa trong kho.
  const reopen = () => new Policy(path.join(dir, "data", "policy.json"), () => core.vault.get("policy.key")!);
  const chans = new Map<string, Handler>();
  const sent: string[] = [];
  const w = { path: "/", phase: "online" as const, visible: true, front: true, shown: false };
  const ipc: LocalIpc = {
    handle: (c, views, fn) => void chans.set(c, { views, fn }),
    send: (v, c) => void sent.push(`${v} ${c}`),
    onPort: () => {},
  };
  const card = new FullAccess({
    ipc, policy: core.fullAccess(), path: () => w.path, phase: () => w.phase, visible: () => w.visible,
    front: () => w.front,
    showing: () => w.shown,
    overlay: (on) => {
      w.shown = on;
      return true;
    },
  });
  const call = (view: string, chan: string, p?: unknown): unknown => {
    const h = chans.get(chan);
    if (!h || !h.views.includes(view)) throw new Error("kênh không cho view này");
    return h.fn(p);
  };
  /** Trang của thẻ vừa vẽ xong rồi người dùng chờ ms trước khi bấm. */
  const press = (on: boolean, ms = FULL_ARM_MS, trusted = true) => {
    call("fullaccess", "policy:full.card");
    t.mock.timers.tick(ms);
    return call("fullaccess", "policy:full", { on, trusted });
  };
  return { core, reopen, w, sent, card, call, press, chans };
}

test("thẻ tự hiện một lần khi mở Levitate; một cú bấm là bật, mở lại app vẫn còn", (t) => {
  const r = rig(t);
  r.card.sync();
  assert.equal(r.w.shown, false, "đang ở trang chat thì chưa hỏi");
  r.w.path = "/code";
  r.card.sync();
  assert.equal(r.w.shown, true);
  assert.equal(r.press(true), "ok");
  assert.equal(r.w.shown, false);
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-5" }), true);
  r.card.sync();
  assert.equal(r.w.shown, false, "đã trả lời rồi thì không hiện lại");
  assert.equal(r.reopen().full, true);
});

test("Để sau: không bật, lần sau mở app cũng không tự hiện", (t) => {
  const r = rig(t);
  r.w.path = "/code/12";
  r.card.sync();
  assert.equal(r.press(false), "ok");
  r.card.sync();
  assert.equal(r.w.shown, false);
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-5" }), false);
  assert.equal(r.reopen().full, false);
});

test("bấm quá sớm, cửa sổ không ở trước, cú bấm do mã tạo: không bật, thẻ vẫn mở", (t) => {
  const r = rig(t);
  r.w.path = "/code";
  r.card.sync();
  assert.equal(r.press(true, FULL_ARM_MS - 1), "early");
  r.w.front = false;
  assert.equal(r.press(true), "behind");
  r.w.front = true;
  assert.equal(r.press(true, FULL_ARM_MS, false), "scripted");
  assert.equal(r.core.policy.full, null);
  assert.equal(r.w.shown, true);
  assert.equal(r.press(true), "ok");
});

test("trang web không có kênh nào để bật; chỉ đọc, hạ, và xin cho thẻ hiện", async (t) => {
  const r = rig(t);
  assert.throws(() => r.call("web", "policy:full", { on: true, trusted: true }));
  assert.throws(() => r.call("web", "policy:full.card"));
  // Gọi thẳng kênh của thẻ lúc thẻ không mở (view cục bộ khác cũng vậy).
  assert.equal(r.call("fullaccess", "policy:full", { on: true, trusted: true }), "closed");
  assert.throws(() => r.call("dock", "policy:full", { on: true, trusted: true }));
  for (const [chan, h] of r.chans) {
    if (!h.views.includes("web") || chan === "desk:machine.ask") continue;
    h.fn({ chat: "code-5", full: true, on: true, granted: true, mode: "full" });
  }
  assert.notEqual(r.core.policy.full, true);

  const asked = r.call("web", "desk:machine.ask", { chat: "code-5" }) as Promise<boolean>;
  assert.equal(r.w.shown, true);
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-5" }), false, "xin thôi thì chưa bật");
  r.press(false);
  assert.equal(await asked, false);
  // Vừa bấm Để sau: trang xin dồn thì chờ hết thời gian nghỉ.
  assert.equal(await r.call("web", "desk:machine.ask", { chat: "code-5" }), false);
  assert.equal(r.w.shown, false);
  t.mock.timers.tick(FULL_COOLDOWN_MS);
  const again = r.call("web", "desk:machine.ask", { chat: "code-5" }) as Promise<boolean>;
  r.press(true);
  assert.equal(await again, true);
});

test("cửa sổ đang ẩn thì trang không mở được thẻ", async (t) => {
  const r = rig(t);
  r.w.visible = false;
  assert.equal(await r.call("web", "desk:machine.ask", { chat: "code-5" }), false);
  assert.equal(r.w.shown, false);
});

test("hạ một phiên có hiệu lực ngay; đưa lại lên phải qua thẻ, giữ như cũ thì quyền của máy còn nguyên", async (t) => {
  const r = rig(t);
  r.core.setFull(true);
  r.card.sync();
  r.sent.length = 0;
  const st = r.call("web", "desk:machine.lower", { chat: "code-5" }) as DeskMachine;
  assert.deepEqual(r.sent, ["web desk:onMachine"], "trang phải được báo, không thì vẫn ghi Toàn quyền");
  assert.deepEqual(st, { full: false, granted: true, mode: "auto" });
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-5" }), false);
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-6" }), true, "phiên khác không bị ảnh hưởng");
  const back = r.call("web", "desk:machine.ask", { chat: "code-5" }) as Promise<boolean>;
  assert.deepEqual(r.call("fullaccess", "policy:full.card"), { short: true, asking: false });
  r.press(false);
  assert.equal(await back, false);
  assert.equal(r.core.policy.full, true);
  t.mock.timers.tick(FULL_COOLDOWN_MS);
  const yes = r.call("web", "desk:machine.ask", { chat: "code-5" }) as Promise<boolean>;
  r.press(true);
  assert.equal(await yes, true);
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-5" }), true);
});

test("Bỏ toàn quyền trên máy này: mọi phiên về Tự động, thẻ không tự hiện lại", (t) => {
  const r = rig(t);
  r.core.setFull(true);
  r.w.path = "/code";
  assert.equal((r.call("web", "desk:machine.off") as DeskMachine).granted, false);
  assert.equal(r.core.policy.fullFor({ origin: "desktop", conv: "code-5" }), false);
  r.card.sync();
  assert.equal(r.w.shown, false);
});

test("trong lúc thẻ mở, công cụ của model không chạy: không gì bấm thay người dùng được", async (t) => {
  const r = rig(t);
  r.core.fullAsking = () => r.card.asking();
  r.w.path = "/code";
  r.card.sync();
  const res = await r.core.invoke(env({ conv: "code-5", tool: "fs_write", input: { path: "/tmp/x", content: "a" } }),
    new AbortController().signal, () => {});
  assert.equal(res.ok, false);
  assert.equal(res.ok === false && res.code, "busy");
});

test("rời Levitate hay màn hình chào chen vào: thẻ rút, không thành câu trả lời, máy không bị khóa", async (t) => {
  const r = rig(t);
  r.w.path = "/code";
  r.card.sync();
  r.w.path = "/";
  r.card.sync();
  assert.equal(r.w.shown, false);
  assert.equal(r.card.asking(), false);
  assert.equal(r.core.policy.full, null);
  r.w.path = "/code";
  r.card.sync();
  assert.equal(r.w.shown, true, "về lại Levitate thì hỏi tiếp");
  r.press(false);
  t.mock.timers.tick(FULL_COOLDOWN_MS);
  const asked = r.call("web", "desk:machine.ask", { chat: null }) as Promise<boolean>;
  r.w.shown = false;
  r.card.sync();
  assert.equal(await asked, false);
});

test("máy đang để Hỏi trước khi thao tác: thẻ nói rõ, bật xong thì mục đó tắt", (t) => {
  const r = rig(t);
  r.core.setMode("ask");
  r.w.path = "/code";
  r.card.sync();
  assert.deepEqual(r.call("fullaccess", "policy:full.card"), { short: false, asking: true });
  r.press(true);
  assert.equal(r.core.policy.mode, "auto");
});

test("một thẻ một lúc, không hiện khi máy chưa nối", () => {
  const a = new FullAsk();
  assert.equal(a.due({ path: "/code", phase: "offline", full: null }), false);
  assert.equal(a.due({ path: "/codex", phase: "online", full: null }), false);
  assert.equal(a.due({ path: "/code", phase: "online", full: null }), true);
  a.begin({ short: false, chat: null });
  assert.equal(a.due({ path: "/code", phase: "online", full: null }), false);
  assert.equal(a.refusal(true), "asking");
});
