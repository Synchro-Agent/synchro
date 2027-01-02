// Đường sống tới máy giả lập: gói tin, nhiều khung cùng xem, helper chết hay thiếu thì tự đi đường ảnh chụp, người
// dùng và model dùng chung một máy. synchro-sim, Xcode và simctl là bản giả cùng giao thức.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { readBody } from "../../src/xcode/body";
import { type Hand, Hands } from "../../src/xcode/hands";
import { Live, LiveOff } from "../../src/xcode/live";
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { Sims } from "../../src/xcode/sim";
import { Show } from "../../src/xcode/show";
import { byLabel, simTools } from "../../src/xcode/simtools";
import { type FromSim, Stream } from "../../src/xcode/stream";
import { codecOf, frameHead, HEAD, jpegPacket, type Packet, toRaw, toSeen, Unpacker } from "../../src/xcode/wire";
import { env, grant, noop, SCRIPTS, testCore } from "../agent/helpers";
import { FIX, fakeXcode, sampleProject } from "./fake";

const CHAT = "code-1733300000013";
const ID = "31C01942-5E44-4B9E-BB6D-40DFBF4BDA96";
const HIDDEN = new Show({ viewed: () => null, open: () => {}, choose: () => {} });
const ROOT = process.env.SYNCHRO_DESKTOP_ROOT!;
const until = async (f: () => boolean, what: string, ms = 8000) => {
  for (const end = Date.now() + ms; !f(); await new Promise((r) => setTimeout(r, 10)))
    if (Date.now() > end) throw new Error(`chờ quá lâu: ${what}`);
};

async function rig(sim: string, o: { idleMs?: number; opMs?: number } = {}) {
  const t = testCore({ mode: "auto" });
  const f = fakeXcode();
  f.set("sim", sim);
  await grant(t.core, sampleProject(), "rw", CHAT);
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache: path.join(t.dir, "cache"), halt: () => t.core.pause.signal(),
    xcode: { places: [f.dev], select: f.select }, releaseSim: () => {} });
  await x.env();
  const bin = path.join(t.dir, "synchro-sim");
  fs.writeFileSync(bin, `#!/bin/bash\nexec "${process.execPath}" "${ROOT}/test/xcode/fakesim.mjs" "${f.state}"\n`,
    { mode: 0o755 });
  const live = new Live({ bin: sim === "missing" ? "" : bin, xcode: () => x.now(), ...o });
  const hands = new Hands();
  const s = new Sims({ x, run, live, env: () => t.core.env(), xcode: () => x.now(), cache: path.join(t.dir, "cache"),
    source: path.join(ROOT, "src/xcode/simdriver"), idb: async () => null });
  for (const q of simTools(x, s, (c) => t.core.grants.list(c).length > 0, hands, HIDDEN))
    t.core.registry.register(q);
  const call = (tool: string, input: Record<string, unknown> = {}, signal = new AbortController().signal) =>
    t.core.invoke(env({ tool, conv: CHAT, input }), signal, noop);
  const d = (await s.list()).find((q) => q.udid === ID)!;
  const pids = () => (fs.existsSync(path.join(f.state, "sim-pid"))
    ? fs.readFileSync(path.join(f.state, "sim-pid"), "utf8").trim().split("\n").map(Number) : []);
  const watch = () => {
    const frames: Uint8Array[] = [];
    const said: FromSim[] = [];
    const st: Stream = new Stream(live, s, hands, d, (m) => {
      if (!(m instanceof Uint8Array)) return void said.push(m);
      frames.push(m);
      setImmediate(() => st.hear({ t: "ack", seq: frameHead(m).seq }));
    });
    st.hear({ t: "size", max: 1200 });
    return { st, frames, said, mode: () => said.findLast((m) => m.t === "mode") };
  };
  const close = async () => {
    await s.stopAll({ drivers: true });
    await t.close();
  };
  return { t, f, x, s, d, live, hands, call, watch, pids, close };
}
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false; // không còn tiến trình ấy: đúng điều kiểm thử cần biết
  }
};

test("gói tin: ghép đúng dù đến từng mẩu, gói lệch thì báo lỗi, tên codec đọc từ khung khóa", () => {
  const got: Packet[] = [];
  const u = new Unpacker((p) => got.push(p));
  const pack = (kind: number, b: Buffer) => {
    const h = Buffer.alloc(5);
    h.writeUInt32BE(b.length + 1);
    h[4] = kind;
    return Buffer.concat([h, b]);
  };
  const shot = Buffer.concat([Buffer.from([0, 0, 0, 7]), Buffer.from("ảnh")]);
  const all = Buffer.concat([pack(1, Buffer.from(JSON.stringify({ ev: "chữ Việt" }))), pack(3, shot),
    pack(2, Buffer.alloc(HEAD + 9, 1))]);
  for (let i = 0; i < all.length; i += 3) u.push(all.subarray(i, i + 3));
  assert.deepEqual(got.map((p) => p.kind), ["json", "bytes", "frame"]);
  assert.deepEqual(got[0], { kind: "json", body: { ev: "chữ Việt" } });
  assert.equal(got[1].kind === "bytes" && got[1].id === 7 && got[1].bytes.toString(), "ảnh");
  assert.throws(() => new Unpacker(() => {}).push(Buffer.from("Hello world, not a packet")), /bị lệch/);
  assert.throws(() => new Unpacker(() => {}).push(pack(9, Buffer.from("x"))), /lạ/);

  const j = jpegPacket({ turn: 270, seq: 70000, at: 12.5, w: 1206, h: 2622 }, Buffer.from("jpg"));
  assert.deepEqual(frameHead(j), { key: true, codec: "jpeg", turn: 270, seq: 70000, at: 12.5, w: 1206, h: 2622 });
  const sps = Buffer.concat([Buffer.alloc(HEAD), Buffer.from([0, 0, 0, 1, 0x67, 0x64, 0, 0x33, 9])]);
  assert.equal(codecOf(sps), "avc1.640033");
  assert.equal(codecOf(Buffer.alloc(HEAD + 20)), null);
  for (const turn of [0, 90, 180, 270]) {
    const p = toRaw(toSeen({ x: 0.2, y: 0.7 }, turn), turn);
    assert.ok(Math.abs(p.x - 0.2) < 1e-9 && Math.abs(p.y - 0.7) < 1e-9, `đổi đi đổi lại ở góc ${turn}`);
  }
  assert.deepEqual(toRaw({ x: 0, y: 0 }, 90), { x: 0, y: 1 }, "khớp với toNative");
});

test("hai khung cùng xem một máy: một tiến trình, khung vào sau có hình trọn vẹn, đóng hết thì nghỉ", async () => {
  const r = await rig("ready", { idleMs: 80 });
  const a = r.watch();
  await until(() => a.frames.length > 5, "hình của khung đầu");
  assert.equal(a.mode()?.mode, "live");
  const b = r.watch();
  await until(() => b.frames.length > 3, "hình của khung sau");
  assert.equal(frameHead(b.frames[0]).key, true);
  assert.equal(r.pids().length, 1);
  a.st.close();
  const n = b.frames.length;
  await until(() => b.frames.length > n + 5, "khung còn lại vẫn chạy");
  // Khung bị che: thôi gửi hình; hiện lại thì có hình trọn vẹn.
  b.st.hear({ t: "size", max: 0 });
  await until(() => r.f.ops().some((o) => o.op === "view" && o.on === false), "dừng gửi");
  await new Promise((ok) => setTimeout(ok, 60));
  const m = b.frames.length;
  b.st.hear({ t: "size", max: 800 });
  await until(() => b.frames.length > m, "hình khi hiện lại");
  assert.equal(frameHead(b.frames[m]).key, true);
  b.st.close();
  await until(() => !alive(r.pids()[0]), "tiến trình tự đóng khi không ai xem");
  await r.close();
});

test("chạm, cuộn, phím, chữ, nút của người dùng tới thẳng máy theo thứ tự; điểm sai bị bỏ", async () => {
  const r = await rig("ready");
  const a = r.watch();
  await until(() => a.mode()?.mode === "live", "đường sống");
  for (const m of [{ t: "touch", phase: "down", p: [0.5, 0.5] }, { t: "touch", phase: "move", p: [0.5, 0.4, 0.6, 0.4] },
    { t: "touch", phase: "up", p: [0.5, 0.4] }, { t: "touch", phase: "down", p: [1.5, 0.4] }, { t: "touch", p: "x" },
    { t: "scroll", at: [0.5, 0.5], by: [0, -0.1] }, { t: "key", usage: 0x2a, down: true }, { t: "key", usage: 999 },
    { t: "text", text: "xin chào ươ" }, { t: "button", page: 12, usage: 0xe9, down: true }, null, { t: "lạ" }])
    a.st.hear(m);
  const want = ["touch", "touch", "touch", "scroll", "key", "text", "button"];
  const ops = () => r.f.ops().filter((o) => want.includes(o.op as string));
  await until(() => ops().length === want.length, "đủ lệnh");
  await new Promise((ok) => setTimeout(ok, 30));
  assert.deepEqual(ops().map((o) => o.op).sort(), [...want].sort());
  assert.deepEqual(ops().filter((o) => o.op === "touch").map((o) => o.phase), ["down", "move", "up"]);
  assert.equal(ops().find((o) => o.op === "text")!.text, "xin chào ươ");
  // Nút Màn hình chính: một lệnh trọn vẹn, helper tự giữ nhịp.
  a.st.hear({ t: "button", page: 12, usage: 0x40, tap: true });
  await until(() => ops().at(-1)?.usage === 0x40, "bấm Màn hình chính");
  assert.deepEqual([ops().at(-1)!.ms, ops().filter((o) => o.usage === 0x40).length], [80, 1]);
  // Khung đóng giữa một cú kéo: chỉ thứ khung này đang giữ được nhả, không hủy việc của ai khác.
  a.st.hear({ t: "touch", phase: "down", p: [0.3, 0.3] });
  a.st.close();
  await until(() => ops().at(-1)?.phase === "up" || ops().at(-2)?.phase === "up"
    || ops().at(-3)?.phase === "up", "nhấc ngón");
  await until(() => ops().filter((o) => o.op === "key" && !o.down).length === 2
    || ops().some((o) => o.op === "button" && !o.down), "nhả nút");
  assert.ok(!r.f.ops().some((o) => o.op === "cancel"));
  await r.close();
});

test("chưa có ô chữ nào: chữ có dấu không bị nuốt lặng lẽ, phím sau chữ không chen lên trước", async () => {
  const r = await rig("ready");
  const a = r.watch();
  await until(() => a.mode()?.mode === "live", "đường sống");
  const sent = () => r.f.ops().filter((o) => ["text", "key"].includes(o.op as string));
  r.f.set("sim-nofocus", "");
  a.st.hear({ t: "text", text: "chào" });
  await until(() => a.said.some((m) => m.t === "error" && /Chưa có ô chữ nào/.test(m.text)), "nói rõ");
  assert.equal(sent().length, 0);
  // Ô hiện ra muộn sau cú chạm: chữ chờ ô, và Return theo sau chữ.
  a.st.hear({ t: "touch", phase: "down", p: [0.5, 0.5] });
  a.st.hear({ t: "touch", phase: "up", p: [0.5, 0.5] });
  a.st.hear({ t: "text", text: "xin chào" });
  a.st.hear({ t: "key", usage: 0x28, down: true });
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(sent().length, 0, "còn đang chờ ô");
  fs.rmSync(path.join(r.f.state, "sim-nofocus"));
  await until(() => sent().length === 2, "chữ rồi Return");
  assert.deepEqual(sent().map((o) => o.op), ["text", "key"]);
  a.st.close();
  await r.close();
});

test("người dùng chạm lúc model còn đang tìm nút hay đang làm dở: model không chạm đè lên", async () => {
  const r = await rig("ready");
  const a = r.watch();
  await until(() => a.mode()?.mode === "live", "đường sống");
  const did = () => r.f.ops().filter((o) => o.op === "gesture").length;
  // Đang đọc cây giao diện để tìm nút: người dùng chạm vào thì cú chạm của model không được gửi.
  r.f.set("sim-lag", "");
  const one = r.call("sim_tap", { label: "Tăng" });
  await until(() => r.f.ops().some((o) => o.op === "tree"), "đang tìm nút");
  a.st.hear({ t: "touch", phase: "down", p: [0.5, 0.5] });
  a.st.hear({ t: "touch", phase: "up", p: [0.5, 0.5] });
  await until(() => r.hands.view(ID).waiting, "model nhường máy");
  assert.equal(did(), 0);
  fs.rmSync(path.join(r.f.state, "sim-lag"));
  a.st.hear({ t: "back" });
  assert.ok((await one).ok);
  // Đang vuốt dở: thao tác bị cắt, model được báo là mới làm một phần.
  r.f.set("sim-slow", "4000");
  const n = did();
  const two = r.call("sim_swipe", { x1: 200, y1: 700, x2: 200, y2: 200 });
  await until(() => did() > n, "model đang vuốt");
  a.st.hear({ t: "touch", phase: "down", p: [0.5, 0.5] });
  await until(() => r.hands.view(ID).waiting, "nhường máy giữa chừng");
  a.st.hear({ t: "touch", phase: "up", p: [0.5, 0.5] });
  a.st.hear({ t: "back" });
  const cut = await two;
  assert.ok(cut.ok && /một phần|giữa chừng|dở/.test(cut.content), JSON.stringify(cut).slice(0, 300));
  assert.equal(did(), n + 1, "không vuốt lại lần nữa");
  // Đóng khung lúc model đang làm: việc của model chạy tới cùng.
  r.f.set("sim-slow", "300");
  const three = r.call("sim_tap", { x: 9, y: 9 });
  await until(() => did() > n + 1, "model đang chạm");
  a.st.close();
  assert.ok((await three).ok);
  assert.ok(!r.f.ops().some((o) => o.op === "cancel"));
  await r.close();
});

test("lời báo lỗi trích chữ trên màn hình: đoạn chat bị đánh dấu có nội dung lạ", async () => {
  const r = await rig("ready");
  await r.call("sim_boot");
  const bad = await r.call("sim_tap", { label: "không có" });
  assert.ok(bad.ok && bad.isError && bad.taint, JSON.stringify(bad).slice(0, 200));
  await r.close();
});

test("tắt máy: máy đang bật sẵn thì hỏi lại dù đã cho dùng, máy do chính đoạn chat bật thì dọn được", async () => {
  const r = await rig("ready");
  const boot = simTools(r.x, r.s, () => true, r.hands, HIDDEN).find((q) => q.def.name === "sim_boot")!;
  const ask = async () => (await boot.classify({ off: true },
    { env: env({ tool: "sim_boot", conv: CHAT, input: {} }), signal: new AbortController().signal } as never))[0];
  const q = await ask();
  assert.deepEqual([q.irreversible, q.session, q.always], [true, false, false]);
  await r.s.shutdown(ID);
  await r.s.boot(ID, new AbortController().signal, CHAT);
  assert.equal((await ask()).irreversible, undefined);
  await r.close();
});

test("đóng app: chờ tới khi helper đứng im thật sự tắt", async () => {
  const r = await rig("ready");
  await r.live.open(ID);
  const [pid] = r.pids();
  process.kill(pid, "SIGSTOP");
  await r.live.stopAll();
  assert.ok(!alive(pid), "tiến trình đứng im bị tắt trước khi app thoát");
  await r.close();
});

test("helper không dùng được: khung chuyển sang ảnh chụp và nói rõ, chạm vẫn tới máy, thử lại được", async () => {
  for (const sim of ["missing", "nokit", "crash"]) {
    const r = await rig(sim);
    const a = r.watch();
    await until(() => a.mode()?.mode === "shots" && a.frames.length > 0, `ảnh chụp khi ${sim}`);
    const mode = a.mode()!;
    assert.match(mode.t === "mode" ? mode.why : "", /ảnh chụp và chậm hơn/);
    const h = frameHead(a.frames[0]);
    assert.deepEqual([h.codec, h.w, h.h], ["jpeg", 1206, 2622]);
    assert.equal(r.pids().length, sim === "missing" ? 0 : sim === "nokit" ? 1 : 3, `số lần mở khi ${sim}`);
    await assert.rejects(r.live.open(ID), LiveOff);
    a.st.hear({ t: "touch", phase: "down", p: [0.5, 0.5] });
    a.st.hear({ t: "touch", phase: "up", p: [0.5, 0.5] });
    await until(() => r.f.ops().some((o) => o.op === "tap" && o.x === 201), "chạm qua trình điều khiển");
    if (sim === "nokit") {
      r.f.set("sim", "ready");
      a.st.hear({ t: "retry" });
      await until(() => a.mode()?.mode === "live", "thử lại");
    }
    a.st.close();
    await r.close();
  }
});

test("máy tắt rồi bật từ bên ngoài: khung nói máy tắt, tự có hình lại; đóng app không để lại tiến trình", async () => {
  const r = await rig("ready");
  const a = r.watch();
  await until(() => a.frames.length > 0, "hình");
  process.kill(r.pids()[0], "SIGUSR2");
  await until(() => a.mode()?.mode === "off", "máy tắt");
  const n = a.frames.length;
  process.kill(r.pids()[0], "SIGHUP");
  await until(() => a.mode()?.mode === "live" && a.frames.length > n, "máy bật lại");
  assert.equal(frameHead(a.frames[n]).key, true);
  await r.s.stopAll({ drivers: true });
  await until(() => !alive(r.pids()[0]), "không còn tiến trình");
  a.st.close();
  await r.close();
});

test("đổi Xcode: mở lại helper theo bản mới", async () => {
  const r = await rig("ready");
  await r.live.open(ID);
  const other = new Live({ bin: "", xcode: () => ({ dev: "" }) as never });
  await assert.rejects(other.open(ID), LiveOff);
  let dev = "/a";
  const bin = path.join(r.t.dir, "synchro-sim");
  const two = new Live({ bin, xcode: () => ({ dev }) as never });
  await two.open(ID);
  const n = r.pids().length;
  dev = "/b";
  await two.open(ID);
  assert.equal(r.pids().length, n + 1);
  await until(() => !alive(r.pids()[n - 1]), "helper của bản cũ");
  await two.stopAll();
  await r.close();
});

test("model: chạm theo nhãn, gõ rồi đọc lại ô, từ chối ô mật khẩu, không chạm hai lần khi máy im", async () => {
  const r = await rig("ready", { opMs: 1500 });
  const text = async (tool: string, input: Record<string, unknown> = {}) => {
    const q = await r.call(tool, input);
    return q.ok ? `${q.isError ? "LỖI " : ""}${q.content}` : `LỖI ${q.message}`;
  };
  assert.match(await text("sim_tap", { label: "tăng" }), /Đã chạm "tăng" ở \(130, 220\)/);
  const g = r.f.ops().find((o) => o.op === "gesture")!.steps as number[][];
  assert.ok(Math.abs(g[0][1] - 130 / 402) < 1e-6 && Math.abs(g[0][2] - 220 / 874) < 1e-6);
  assert.match(await text("sim_tap", { label: "Xóa" }), /LỖI .*2 chỗ tên "Xóa"/s);
  assert.match(await text("sim_tap", { label: "không có" }), /LỖI .*Không thấy/s);
  assert.match(await text("sim_type", { text: "Hà Nội" }), /Trong ô đang là: "Hà Nội"/);
  // App không nhận chữ: model phải biết, không được tưởng đã gõ xong.
  r.f.set("sim-refuse", "");
  assert.match(await text("sim_type", { text: "món mới", submit: true }), /LỖI .*Chữ chưa vào ô/);
  fs.rmSync(path.join(r.f.state, "sim-refuse"));
  assert.match(await text("sim_screenshot", { elements: true }), /nút "Tăng" @ 130,220/);
  // Xoay bằng nút rồi chạm: điểm trong ảnh nằm ngang về đúng điểm gốc.
  await r.call("sim_button", { button: "rotate_left" });
  await r.call("sim_tap", { x: 0, y: 0 });
  assert.deepEqual((r.f.ops().filter((o) => o.op === "gesture").at(-1)!.steps as number[][])[0], [0, 1, 0]);
  r.f.set("sim-secure", "");
  assert.match(await text("sim_type", { text: "bí mật" }), /LỖI .*ô mật khẩu/);
  assert.ok(!r.f.ops().some((o) => o.text === "bí mật"));
  // Lệnh đã tới máy mà không có trả lời: báo lỗi, không làm lại bằng đường khác.
  r.f.set("sim-hang", "");
  assert.match(await text("sim_tap", { x: 5, y: 5 }), /LỖI .*không phản hồi/);
  assert.ok(!r.f.calls().some((c) => c.startsWith("xcodebuild test-without-building")), "không dựng trình điều khiển");
  await r.close();
});

test("app vừa mở chưa khai phần tử nào: chờ thêm rồi mới trả lời; chờ mãi không có thì nói rõ", async () => {
  for (const [bare, want] of [["2", /"Tăng"/], ["99", /chưa khai nút hay chữ nào/]] as const) {
    const r = await rig("ready");
    r.f.set("sim-bare", bare);
    const see = await r.call("sim_screenshot", { elements: true });
    assert.ok(see.ok && see.images?.length === 1);
    assert.match(see.content, want);
    await r.close();
  }
});

test("app mới khai một phần: chờ nút cần chạm hiện ra rồi chạm, không báo thiếu ngay", async () => {
  const r = await rig("ready");
  r.f.set("sim-bare", "2");
  r.f.set("sim-half", "1");
  const hit = await r.call("sim_tap", { label: "Tăng", look: false });
  assert.ok(hit.ok);
  assert.equal(r.f.ops().filter((o) => o.op === "tree").length, 3);
  await r.close();
});

test("người dùng chạm giữa lúc model làm: model chờ tới khi được trả máy, Dừng thì thôi chờ", async () => {
  const r = await rig("ready");
  const a = r.watch();
  await until(() => a.mode()?.mode === "live", "đường sống");
  await r.call("sim_tap", { x: 10, y: 10 });
  const taps = () => r.f.ops().filter((o) => o.op === "gesture").length;
  assert.equal(taps(), 1);
  assert.ok(a.said.some((m) => m.t === "touch" && m.phase === "down"), "khung thấy chấm chạm của model");
  assert.ok(a.said.some((m) => m.t === "hand" && m.step?.state === "done"));
  a.st.hear({ t: "touch", phase: "down", p: [0.5, 0.5] });
  const next = r.call("sim_tap", { x: 20, y: 20 });
  await until(() => a.said.some((m) => m.t === "hand" && m.waiting), "model chờ");
  assert.equal(taps(), 1);
  r.hands.back(ID);
  const late = await next;
  assert.ok(late.ok && /CHƯA làm/.test(late.content) && late.images?.length === 1, "màn hình đã khác: xem lại đã");
  assert.equal(taps(), 1, "không chạm theo chỗ của màn hình cũ");
  assert.ok((await r.call("sim_tap", { label: "Tăng" })).ok);
  assert.equal(taps(), 2);
  assert.equal(r.hands.view(ID).step?.text, "Chạm Tăng");
  await r.call("sim_type", { text: "Một câu dài hơn hai mươi bốn chữ cái", look: false });
  assert.equal(r.hands.view(ID).step?.text, 'Gõ "Một câu dài hơn hai mươ…"');
  a.st.hear({ t: "touch", phase: "down", p: [0.5, 0.5] });
  const stop = new AbortController();
  const third = r.call("sim_tap", { x: 30, y: 30 }, stop.signal);
  await until(() => r.hands.view(ID).waiting, "model chờ lần nữa");
  stop.abort();
  await third.catch(() => undefined);
  assert.equal(taps(), 2);
  assert.equal(r.hands.view(ID).held, false, "lượt đã dừng thì không còn gì để trả lại");
  assert.ok(!r.f.ops().some((o) => o.op === "cancel"), "Dừng lúc đang chờ không nhấc ngón tay của người dùng");
  a.st.close();
  await r.close();
});

test("quyền cầm máy: chỉ giành khi model đang làm, cầm rồi bỏ đi lâu thì model làm tiếp", async () => {
  let now = 1000;
  const h = new Hands(() => now);
  const seen: Hand[] = [];
  h.on((v) => seen.push(v));
  const o = { signal: new AbortController().signal, onWait: () => {} };
  h.touch("u");
  assert.equal(h.view("u").held, false, "model chưa làm gì");
  now += 10_000;
  await h.step("u", CHAT, "Chạm", o, async () => 1);
  h.touch("u");
  assert.equal(h.view("u").held, true);
  now += 6 * 60_000;
  assert.equal(await h.step("u", CHAT, "Chạm", o, async () => 2), 2);
  now += 100_000;
  h.touch("u");
  assert.equal(h.view("u").held, false, "model đã xong từ lâu");
  // Không ai làm gì nữa: khung tự về lúc bình thường, không đòi trả máy mãi.
  const q = new Hands(Date.now, 60);
  await q.step("u", CHAT, "Chạm", o, async () => 1);
  assert.equal(q.view("u").busy, true, "giữa hai bước vẫn nói model đang dùng");
  q.touch("u");
  assert.equal(q.view("u").held, true);
  await until(() => !q.view("u").held && !q.view("u").busy, "tự nhả");
  now += 10_000;
  await assert.rejects(h.step("u", CHAT, "Chạm", o, async () => { throw new Error("hỏng"); }), /hỏng/);
  assert.equal(seen.at(-1)!.step!.state, "error");
});

test("Dừng: bước đang chạy và bước xếp hàng thôi ngay, bước mới chỉ vào khi việc cũ đã xong hẳn", async () => {
  const h = new Hands();
  const ac = new AbortController();
  const o = { signal: ac.signal, onWait: () => {} };
  let done = () => {};
  const ran: string[] = [];
  const a = h.step("u", CHAT, "Vuốt", o, () => new Promise<void>((r) => { done = r; }));
  const b = h.step("u", CHAT, "Chạm", o, async () => void ran.push("b"));
  await until(() => h.view("u").step?.state === "doing", "bước đầu chạy");
  ac.abort();
  await assert.rejects(a, /Đã dừng/);
  await assert.rejects(b, /Đã dừng/);
  assert.equal(h.view("u").step?.state, "error");
  const c = h.step("u", CHAT, "Chạm", { ...o, signal: new AbortController().signal }, async () => void ran.push("c"));
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(ran, [], "việc cũ còn đang chạy nốt");
  done();
  await c;
  assert.deepEqual(ran, ["c"]);
});

test("người dùng vừa chạm hay đang đóng khung: model chờ, và không chờ một nút không ai thấy", async () => {
  let now = 1000;
  let seen = true;
  const h = new Hands(() => now);
  h.visible = () => seen;
  const o = { signal: new AbortController().signal, onWait: () => {} };
  h.touch("u");
  now += 1000;
  let was = "";
  const a = h.step("u", CHAT, "Chạm", o, async (waited) => { was = waited; });
  await until(() => h.view("u").waiting, "chờ người đang dùng dở");
  seen = false;
  await a;
  assert.equal(was, "waited", "biết là đã phải chờ");
  assert.equal(h.view("u").held, false);
  seen = true;
  h.touch("u");
  const b = h.step("u", CHAT, "Chạm", o, async () => 2);
  await until(() => h.view("u").waiting, "người dùng cầm lại");
  now += 6 * 60_000;
  assert.equal(await b, 2, "cầm rồi bỏ đi trong lúc model đang chờ");
});

test("khung tự hiện một lần mỗi lượt, đóng rồi thì thôi; đổi máy thì theo máy mới", () => {
  let viewed: string | null = "a";
  const log: string[] = [];
  const s = new Show({ viewed: () => viewed, open: (u) => void log.push(`mở ${u}`),
    choose: (c, u) => void log.push(`${c} xem ${u}`) });
  s.step("a", "t1", "m1");
  s.step("a", "t1", "m1");
  assert.deepEqual(log.splice(0), ["a xem m1", "mở m1"]);
  s.step("a", "t1", "m2");
  assert.deepEqual(log.splice(0), ["a xem m2"], "cùng lượt: không bật lại khung");
  s.step("a", "t2", "m2");
  assert.deepEqual(log.splice(0), ["a xem m2", "mở m2"], "lượt mới");
  viewed = "b";
  s.step("a", "t3", "m2");
  assert.deepEqual(log.splice(0), [], "đang ở đoạn chat khác");
  viewed = "a";
  s.step("a", "t3", "m2");
  assert.deepEqual(log.splice(0), ["a xem m2", "mở m2"], "quay lại giữa lượt");
});

test("hình dáng máy đọc từ hồ sơ của Xcode; thiếu số đo viền vẫn có cỡ màn hình", async () => {
  const b = (await readBody(run, path.join(FIX, "devicetypes/iPhone-18-Pro"), "/khong/co"))!;
  assert.deepEqual([b.w, b.h, b.scale], [402, 874, 3]);
  assert.ok(b.corners.length === 4 && b.outer.every((r, i) => r > b.corners[i]), "góc thân máy ôm ngoài góc màn hình");
  assert.equal(b.keys.length, 0);
  assert.equal(await readBody(run, "/khong/co"), null);
  const list = [{ t: 9, l: "Lưu", i: "", v: "", on: true, f: [0, 0, 1, 1] as [number, number, number, number] }];
  assert.equal(byLabel(list, " lưu ").t, 9);
});
