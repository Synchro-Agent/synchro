// Máy giả lập: chọn máy, đổi tọa độ khi xoay, trình điều khiển (dựng một lần, mã riêng, mở lại khi chết), quay phim, và
// các công cụ sim_* qua lõi thật. Xcode, simctl và gói điều khiển là bản giả cùng giao thức; không bật máy nào.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { parsePhones } from "../../src/xcode/device";
import { Driver, DriverKit } from "../../src/xcode/driver";
import { Hands } from "../../src/xcode/hands";
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { jpegSize, nextOrient, parseApps, Sims, toNative } from "../../src/xcode/sim";
import { Show } from "../../src/xcode/show";
import { simTools } from "../../src/xcode/simtools";
import { answer, env, grant, noop, SCRIPTS, testCore, tmpDir } from "../agent/helpers";
import { FIX, fakeXcode, fixture, sampleProject } from "./fake";

const CHAT = "code-1733300000012";
const ID = "31C01942-5E44-4B9E-BB6D-40DFBF4BDA96";
const SOURCE = path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "src/xcode/simdriver");

async function rig(o: { idb?: string; mode?: "ask" | "auto"; startMs?: number } = {}) {
  const t = testCore({ mode: o.mode ?? "auto" });
  const f = fakeXcode();
  const dir = sampleProject();
  await grant(t.core, dir, "rw", CHAT);
  const cache = path.join(t.dir, "cache");
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache, halt: () => t.core.pause.signal(),
    xcode: { places: [f.dev], select: f.select }, releaseSim: () => {} });
  await x.env();
  const s = new Sims({ x, run, env: () => t.core.env(), xcode: () => x.now(), cache, source: SOURCE,
    idb: async () => o.idb ?? null, startMs: o.startMs });
  const hands = new Hands();
  for (const q of simTools(x, s, (c) => t.core.grants.list(c).length > 0, hands,
    new Show({ viewed: () => null, open: () => {}, choose: () => {} }))) t.core.registry.register(q);
  const call = (tool: string, input: Record<string, unknown> = {}) =>
    t.core.invoke(env({ tool, conv: CHAT, input }), new AbortController().signal, noop);
  const close = async () => {
    await s.stopAll({ drivers: true });
    await t.close();
  };
  const phone = async () => (await s.list()).find((d) => d.udid === ID)!;
  return { t, f, x, s, hands, call, close, phone, cache };
}

test("tọa độ: điểm trên màn hình đang hiện về điểm của màn hình gốc, ở mọi hướng cầm", () => {
  const s = { w: 402, h: 874 };
  assert.deepEqual(toNative({ x: 10, y: 20 }, s, 0), { x: 10, y: 20 });
  // Góc trên bên trái của ảnh đã xoay là một góc của màn hình gốc.
  assert.deepEqual(toNative({ x: 0, y: 0 }, s, 90), { x: 0, y: 874 });
  assert.deepEqual(toNative({ x: 0, y: 0 }, s, 270), { x: 402, y: 0 });
  assert.deepEqual(toNative({ x: 0, y: 0 }, s, 180), { x: 402, y: 874 });
  assert.equal(nextOrient("portrait", "left", false), "landscapeLeft");
  assert.equal(nextOrient("landscapeLeft", "left", false), "landscapeRight", "iPhone không có tư thế lộn ngược");
  assert.equal(nextOrient("landscapeLeft", "left", true), "portraitUpsideDown");
  assert.deepEqual(jpegSize(fs.readFileSync(path.join(FIX, "man-hinh.jpg"))), { w: 1206, h: 2622 });
  assert.throws(() => jpegSize(Buffer.from("không phải ảnh")), /bị hỏng/);
  assert.deepEqual(parseApps("{\n    \"a.b\" =     {\n        ApplicationType = User;\n    };\n    \"c.d\" =     {\n"
    + "        ApplicationType = System;\n    };\n}"), ["a.b"]);
});

test("góc xoay khớp với sips: điểm đã đánh dấu nằm đúng chỗ sau khi xoay ảnh", () => {
  const dir = tmpDir("xoay");
  // Ảnh 4×8 trắng, một điểm đen ở (1, 2): BMP không nén nên đọc lại được từng điểm.
  const bmp = (w: number, h: number, dark: [number, number]) => {
    const row = Math.ceil((w * 3) / 4) * 4;
    const b = Buffer.alloc(54 + row * h, 255);
    b.fill(0, 0, 54);
    b.write("BM");
    b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18);
    b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
    b.fill(0, 54 + (h - 1 - dark[1]) * row + dark[0] * 3, 54 + (h - 1 - dark[1]) * row + dark[0] * 3 + 3);
    return b;
  };
  const find = (f: string): [number, number] => {
    const b = fs.readFileSync(f);
    const [w, h, at, bits] = [b.readInt32LE(18), b.readInt32LE(22), b.readUInt32LE(10), b.readUInt16LE(28) / 8];
    const row = Math.ceil((w * bits) / 4) * 4;
    for (let y = 0; y < Math.abs(h); y++) for (let x = 0; x < w; x++)
      if (b[at + (h > 0 ? h - 1 - y : y) * row + x * bits] < 128) return [x, y];
    throw new Error("không thấy điểm đen");
  };
  fs.writeFileSync(path.join(dir, "a.bmp"), bmp(4, 8, [1, 2]));
  for (const turn of [90, 180, 270]) {
    const out = path.join(dir, `${turn}.bmp`);
    execFileSync("/usr/bin/sips", ["-r", String(turn), path.join(dir, "a.bmp"), "--out", out], { stdio: "ignore" });
    const [x, y] = find(out);
    // Tâm điểm ảnh: cộng nửa điểm để đổi trục không lệch một ô.
    const p = toNative({ x: x + 0.5, y: y + 0.5 }, { w: 4, h: 8 }, turn);
    assert.deepEqual([p.x, p.y], [1.5, 2.5], `xoay ${turn} độ`);
  }
});

test("máy thật: đọc tình trạng, nói rõ việc còn thiếu", () => {
  const l = parsePhones(fixture("devices.json"));
  assert.deepEqual(l.map((p) => [p.name, p.ready]),
    [["iPhone của Lan", false], ["Máy thử", true], ["iPad ở nhà", false]]);
  assert.match(l[0].todo, /Cắm cáp/);
  assert.match(l[2].todo, /Chế độ nhà phát triển/);
});

test("chạm qua trình điều khiển: khung vẫn thấy chấm của model, không có chấm khi chính người dùng chạm", async () => {
  const r = await rig();
  try {
    const d = await r.phone();
    const tips: string[] = [];
    r.s.onTip((_u, q) => void tips.push(`${q.phase} ${q.p.map((v) => Math.round(v * 100))}`));
    await r.s.tap(d, { x: 10, y: 10 });
    assert.deepEqual(tips, []);
    assert.ok((await r.call("sim_tap", { x: 201, y: 437, look: false })).ok);
    assert.deepEqual(tips.splice(0), ["down 50,50", "up 50,50"]);
    await r.call("sim_swipe", { x1: 201, y1: 700, x2: 201, y2: 175, look: false });
    assert.deepEqual(tips, ["down 50,80", "move 50,20", "up 50,20"]);
  } finally {
    await r.close();
  }
});

test("chạm, vuốt, gõ: dựng gói một lần, đúng tọa độ khi máy nằm ngang, lỗi nói rõ", async () => {
  const r = await rig();
  try {
    const d = await r.phone();
    const seen: string[] = [];
    r.s.onChange(() => seen.push(r.s.states.get(ID) ?? ""));
    await r.s.tap(d, { x: 200, y: 800 });
    assert.deepEqual(seen.filter((v, i) => v !== seen[i - 1]), ["starting", "building", "starting", "ready"]);
    assert.deepEqual(r.f.ops()[0], { op: "tap", x: 200, y: 800, nx: 200, ny: 800, wide: false, hold: 0, count: 1 });
    await r.s.button(d, "rotate_left");
    assert.equal(fs.readFileSync(path.join(r.f.state, "orient"), "utf8"), "landscapeLeft");
    await r.s.tap(d, { x: 100, y: 50 }, { hold: 0.8 });
    assert.deepEqual(r.f.ops()[1], { op: "tap", x: 100, y: 50, nx: 352, ny: 100, wide: true, hold: 0.8, count: 1 });
    await assert.rejects(r.s.tap(d, { x: 100, y: 500 }), /nằm ngoài màn hình 874×402/);
    r.f.set("norotate", "1");
    await r.s.button(d, "rotate_right");
    assert.deepEqual(r.f.ops().at(-1), { op: "rotate", to: 1 }, "devicectl không xoay được thì nhờ trình điều khiển");
    await r.s.swipe(d, { x: 200, y: 700 }, { x: 200, y: 200 }, 250);
    assert.equal(r.f.ops().at(-1)!.speed, 2000);
    await r.s.type(d, "Xin chào", { submit: true });
    const typed = r.f.ops().at(-1)!;
    assert.deepEqual([typed.text, typed.secure, (typed.apps as string[])[0]], ["Xin chào\n", false, "vn.mau.App"]);
    r.f.set("op-error", "secure");
    await assert.rejects(r.s.type(d, "x"), /ô mật khẩu/);
    r.f.set("op-error", "no_focus");
    await assert.rejects(r.s.type(d, "x"), /Chạm vào ô cần gõ/);
    const built = () => r.f.calls().filter((c) => c.startsWith("xcodebuild build-for-testing")).length;
    assert.equal(built(), 1);
    // Trình điều khiển chết giữa chừng: tự mở lại đúng một lần, không dựng lại.
    r.f.set("die", "1");
    await r.s.tap(d, { x: 1, y: 2 });
    assert.deepEqual([r.f.ops().at(-1)!.x, built()], [1, 1]);
    const kit = fs.readdirSync(r.cache).find((n) => n.startsWith("driver-27C47-"))!;
    assert.deepEqual(fs.readdirSync(path.join(r.cache, kit)).sort(), [".ok", "Build"], "không giữ mã nguồn và bộ đệm");
  } finally {
    await r.close();
  }
});

test("mở lại khi xcodebuild cũ còn đang thoát: mỗi lần chạy một thư mục, không xóa của nhau", async () => {
  const r = await rig();
  const d = new Driver(new DriverKit({ run, env: () => r.t.core.env(), xcode: () => r.x.now(), cache: r.cache,
    source: SOURCE }), ID, () => {});
  const runs = () => fs.readdirSync(r.cache).filter((n) => n.startsWith("driver-run-"));
  try {
    fs.mkdirSync(path.join(r.cache, `driver-run-${ID}-cu`), { recursive: true });
    // Lâu hơn hẳn một lần mở lại: máy đang bận mở lại mất hơn một giây thì tiến trình cũ vẫn chưa kịp thoát.
    r.f.set("linger", "4000");
    await d.ready();
    assert.equal(runs().length, 1, "bản sót của lần mở app trước được dọn");
    d.drop();
    await d.ready();
    assert.equal(runs().length, 2, "bản cũ chưa thoát hẳn");
    const end = Date.now() + 10_000;
    while (runs().length > 1 && Date.now() < end) await new Promise((f) => setTimeout(f, 30));
    assert.deepEqual(runs().map((n) => fs.readdirSync(path.join(r.cache, n))), [["run.xcresult"]]);
    assert.equal(d.state, "ready");
    await d.call({ op: "tap", x: 1, y: 1 });
  } finally {
    d.drop();
    await r.close();
  }
});

test("trình điều khiển không lên được: nói lý do; có idb thì đi đường idb, trừ việc gõ của model", async () => {
  const dir = tmpDir("idb");
  const idb = path.join(dir, "idb");
  fs.writeFileSync(idb, `#!/bin/bash\necho "$*" >> "${dir}/calls"\n`, { mode: 0o755 });
  const [a, b] = [await rig(), await rig({ idb })];
  try {
    a.f.set("kit", "error: SDK hỏng");
    await assert.rejects(a.s.tap(await a.phone(), { x: 1, y: 1 }), /Không dựng được phần điều khiển.*SDK hỏng/);
    a.f.set("kit", "");
    a.f.set("nodriver", "error: Testing failed: máy bận");
    await assert.rejects(a.s.tap(await a.phone(), { x: 1, y: 1 }), /không mở được phần điều khiển.*máy bận/);
    assert.equal(a.s.states.get(ID), "off");
    await assert.rejects(a.s.button(await a.phone(), "lock"), /Xcode không có lệnh khóa/);
    b.f.set("nodriver", "error: hỏng");
    await b.s.tap(await b.phone(), { x: 10, y: 20 });
    await b.s.button(await b.phone(), "lock");
    await assert.rejects(b.s.type(await b.phone(), "bí mật"), /không mở được/);
    await b.s.type(await b.phone(), "chính tôi gõ", { secure: true });
    assert.deepEqual(fs.readFileSync(path.join(dir, "calls"), "utf8").trim().split("\n"), [`ui tap --udid ${ID} 10 20`,
      `ui button --udid ${ID} LOCK`, `ui text --udid ${ID} chính tôi gõ`]);
  } finally {
    await a.close();
    await b.close();
  }
});

test("công cụ sim_*: ảnh đúng cỡ điểm, chạm xong có ảnh mới, quay phim, nhật ký, mở liên kết phải hỏi", async () => {
  const r = await rig();
  const text = (o: Awaited<ReturnType<typeof r.call>>) => (o.ok ? o.content : o.message);
  try {
    const names = r.t.core.registry.listFor(CHAT).map((d) => d.name).filter((n) => n.startsWith("sim_"));
    assert.equal(names.length, 12);
    assert.ok(!r.t.core.registry.listFor("99").some((d) => d.name.startsWith("sim_")), "không có thư mục");
    assert.match(text(await r.call("sim_devices")), /iPhone 18 Pro \(27\.3\) · đang bật[\s\S]*Máy thử · iPhone 17/);
    const shot = await r.call("sim_screenshot", { elements: true });
    assert.ok(shot.ok && shot.images?.length === 1 && shot.taint, text(shot));
    const jpg = Buffer.from(shot.images![0].data, "base64");
    assert.deepEqual(jpegSize(jpg), { w: 402, h: 874 });
    assert.ok(jpg.length < 120_000);
    assert.match(shot.content, /App: Mau\n- nút "Thanh toán" #pay @ 201,787/);
    const tap = await r.call("sim_tap", { x: 201, y: 787 });
    assert.ok(tap.ok && tap.images?.length === 1, text(tap));
    assert.ok((await r.call("sim_type", { text: "a", look: false })).ok);
    assert.match(text(await r.call("sim_tap", { x: 201 })), /Thiếu tọa độ y/);
    assert.match(text(await r.call("sim_tap", { x: 1, y: 1, device: "iPhone 3G" })),
      /Không có máy giả lập "iPhone 3G"/);
    assert.ok((await r.call("sim_appearance", { appearance: "dark", look: false })).ok);
    assert.equal(fs.readFileSync(path.join(r.f.state, "ui-appearance"), "utf8"), "dark");
    assert.match(text(await r.call("sim_appearance", { text_size: "to" })), /Không có cỡ chữ/);
    assert.match(text(await r.call("sim_log", { bundle_id: "vn.mau.App", lines: 2 })), /^dòng 2\ndòng 3$/);
    assert.match(text(await r.call("sim_log", { bundle_id: "a;rm -rf" })), /hợp lệ/);

    assert.match(text(await r.call("sim_record", { action: "start" })), /Đang quay/);
    assert.match(text(await r.call("sim_record", { action: "start" })), /đang được quay/);
    const file = /: (\/.+\.mp4)$/.exec(text(await r.call("sim_record", { action: "stop" })))![1];
    assert.equal(path.dirname(file), r.t.core.draftDir(CHAT));
    assert.equal(fs.readFileSync(file, "utf8"), "phim\n");

    // Vừa đọc màn hình (nội dung lạ): mở liên kết phải hỏi, từ chối thì không mở.
    const url = r.call("sim_openurl", { url: "mau://a" });
    assert.ok(await answer(r.t, "deny"));
    assert.ok(!(await url).ok);
    assert.ok(!r.f.calls().some((c) => c.includes("openurl")));
    await r.s.openUrl(await r.phone(), "mau://a");
    await assert.rejects(r.s.openUrl(await r.phone(), "file:///etc/passwd"), /không hợp lệ/);
    await assert.rejects(r.s.openUrl(await r.phone(), "hong://x"), /Không mở được liên kết/);

    // Máy người dùng bật từ trước: tắt thì phải hỏi, không cho thì máy vẫn bật.
    const off = r.call("sim_boot", { device: ID, off: true });
    assert.ok(await answer(r.t, "deny"));
    assert.ok(!(await off).ok);
    assert.ok(!r.f.calls().some((c) => c.includes("shutdown")));
    const yes = r.call("sim_boot", { device: ID, off: true });
    assert.ok(await answer(r.t, "once"));
    assert.ok((await yes).ok);
    assert.match(text(await r.call("sim_screenshot")), /Chưa có máy giả lập nào đang bật|Đang có|nêu rõ/);
  } finally {
    await r.close();
  }
});

test("chế độ hỏi: mỗi máy giả lập hỏi một lần rồi nhớ trong phiên", async () => {
  const r = await rig({ mode: "ask" });
  try {
    const first = r.call("sim_tap", { x: 1, y: 1, look: false });
    assert.ok(await answer(r.t, "session"));
    assert.ok((await first).ok);
    assert.ok((await r.call("sim_swipe", { x1: 1, y1: 1, x2: 1, y2: 90, look: false })).ok);
  } finally {
    await r.close();
  }
});
