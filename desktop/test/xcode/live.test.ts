// Máy giả lập thật qua đường sống: dựng app mẫu, xem hình chạy, chạm, cuộn, gõ, xoay, quay, helper chết, máy tắt rồi
// bật lại. Chỉ chạy khi SIM_LIVE=<mã máy> và chỉ dùng đúng máy đó (máy tạo riêng cho bài thử, không phải máy đang có
// người dùng). In số đo từng phần. SIM_LIVE_APP=<bundle id>: dùng app mẫu đã cài sẵn, khỏi dựng lại.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { Hands } from "../../src/xcode/hands";
import { Live } from "../../src/xcode/live";
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { Sims } from "../../src/xcode/sim";
import { type FromSim, Stream } from "../../src/xcode/stream";
import { codecOf, frameHead, HEAD } from "../../src/xcode/wire";
import { grant, SCRIPTS, testCore, tmpDir } from "../agent/helpers";
import { CHROME } from "../panelrig";
import { FIX } from "./fake";

const CHAT = "code-1733300000014";
const ID = process.env.SIM_LIVE ?? "";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mid = (l: number[], q = 0.5) => [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) * q)] ?? NaN;
/** Giây CPU đã dùng và bộ nhớ (MB) của một tiến trình. */
const usage = (pid: number) => {
  const [cpu, rss] = execFileSync("/bin/ps", ["-o", "cputime=,rss=", "-p", String(pid)], { encoding: "utf8" }).trim()
    .split(/\s+/);
  return { cpu: cpu.split(":").reduce((a, v) => a * 60 + Number(v), 0), mb: Math.round(Number(rss) / 1024) };
};

test("máy giả lập thật: đường sống từ đầu tới cuối", { skip: ID ? false : "đặt SIM_LIVE=<mã máy riêng>" }, async () => {
  const t = testCore({ mode: "auto" });
  const dir = tmpDir("mau");
  fs.cpSync(path.join(FIX, "sample-Mau"), dir, { recursive: true });
  await grant(t.core, dir, "rw", CHAT);
  const cache = process.env.SIM_LIVE_CACHE ?? path.join(t.dir, "cache");
  const x: Xcode = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache, halt: () => t.core.pause.signal(),
    releaseSim: (id) => s.release(id) });
  const live = new Live({ bin: path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "native/sim/build/synchro-sim"),
    xcode: () => x.now() });
  const hands = new Hands();
  let shut = () => {};
  const s: Sims = new Sims({ x, run, live, env: () => t.core.env(), xcode: () => x.now(), cache,
    source: path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "src/xcode/simdriver") });
  const step = async <T>(name: string, f: () => Promise<T>): Promise<T> => {
    const at = Date.now();
    const v = await f();
    console.log(`  ${name}: ${((Date.now() - at) / 1000).toFixed(1)} giây`);
    return v;
  };
  const until = async (f: () => boolean, what: string, ms = 60_000) => {
    for (const end = Date.now() + ms; !f(); await pause(5))
      if (Date.now() > end) throw new Error(`chờ quá lâu: ${what}`);
  };
  try {
    await x.env();
    await step("bật máy", () => s.boot(ID));
    const d = (await s.list()).find((q) => q.udid === ID)!;

    // ---- Hình chạy và độ trễ, đo trên một danh sách dài
    await s.launch(d, { bundle: "com.apple.Preferences" });
    await pause(5000);
    const frames: { at: number; key: boolean; bytes: Uint8Array }[] = [];
    const said: FromSim[] = [];
    const st: Stream = new Stream(live, s, hands, d, (m) => {
      if (!(m instanceof Uint8Array)) return void said.push(m);
      frames.push({ at: performance.now(), key: frameHead(m).key, bytes: m });
      st.hear({ t: "ack", seq: frameHead(m).seq });
    });
    shut = () => st.close();
    st.hear({ t: "size", max: 2622 });
    await step("có hình đầu tiên", () => until(() => frames.length > 0, "hình đầu"));
    const mode = said.findLast((m) => m.t === "mode");
    assert.deepEqual(mode, { t: "mode", mode: "live", why: "" });
    const { pid } = await live.ask<{ pid: number }>(ID, { op: "ping" });
    // Lần chạy trước hỏng giữa chừng có thể để máy nằm ngang.
    await live.ask(ID, { op: "rotate", to: 1 });
    await s.settle(d);
    await pause(3000);
    const [n0, u0] = [frames.length, usage(pid)];
    await pause(6000);
    const u1 = usage(pid);
    console.log(`  đứng yên: ${frames.length - n0} hình trong 6 giây, helper `
      + `${((u1.cpu - u0.cpu) / 6 * 100).toFixed(1)}% `
      + `CPU, ${u1.mb} MB`);
    const drag = async (y0: number, y1: number, ms: number) => {
      const from = frames.length;
      const at = performance.now();
      st.hear({ t: "touch", phase: "down", p: [0.5, y0] });
      for (let k = 1; k * 16 < ms; k++) {
        await pause(Math.max(0, at + k * 16 - performance.now()));
        st.hear({ t: "touch", phase: "move", p: [0.5, y0 + ((y1 - y0) * k * 16) / ms] });
      }
      st.hear({ t: "touch", phase: "up", p: [0.5, y1] });
      await until(() => frames.length > from, "hình sau khi kéo");
      const mine = frames.slice(from).filter((f) => f.at - at < ms + 100);
      // Máy Mac quá tải có thể không vẽ kịp hình nào trong lúc kéo: ghi là 0, không bỏ khỏi trung vị.
      const fps = mine.length > 1 ? ((mine.length - 1) / (mine.at(-1)!.at - mine[0].at)) * 1000 : 0;
      return { first: frames[from].at - at, fps };
    };
    const runs = [];
    const c0 = usage(pid).cpu;
    const w0 = performance.now();
    for (let i = 0; i < 6; i++) {
      runs.push(await drag(i % 2 ? 0.4 : 0.7, i % 2 ? 0.7 : 0.4, 900));
      await pause(400);
    }
    const busy = (usage(pid).cpu - c0) / ((performance.now() - w0) / 1000) * 100;
    console.log(`  tải của máy Mac lúc đo: ${os.loadavg()[0].toFixed(0)} trên ${os.cpus().length} lõi`);
    console.log(`  từng lần kéo: ${runs.map((r) => `${r.first.toFixed(0)} ms/${r.fps.toFixed(0)} hình`).join(", ")}`);
    console.log(`  kéo: từ chạm tới hình ${mid(runs.map((r) => r.first)).toFixed(0)} ms (tệ nhất `
      + `${Math.max(...runs.map((r) => r.first)).toFixed(0)}), ${mid(runs.map((r) => r.fps)).toFixed(0)} hình/giây, `
      + `helper ${busy.toFixed(0)}% CPU`);

    // ---- Hình giải nén được bằng bộ giải nén của trang
    const k = frames.findLastIndex((f) => f.key);
    const some = frames.slice(k, k + 60);
    const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await chrome.newPage();
    // Bộ giải nén của trình duyệt chỉ có trên trang an toàn, như app://local của app.
    await page.route("https://may.test/", (q) => q.fulfill({ body: "<p>", contentType: "text/html" }));
    await page.goto("https://may.test/");
    const seen = await page.evaluate(async ({ list, codec, head }) => {
      const at: number[] = [];
      let lit = 0;
      let size = "";
      const dec = new VideoDecoder({ error: (e) => { throw e; }, output: (f) => {
        at.push(performance.now() - f.timestamp / 1000);
        size = `${f.displayWidth}x${f.displayHeight}`;
        const c = new OffscreenCanvas(40, 80).getContext("2d")!;
        c.drawImage(f, 0, 0, 40, 80);
        lit = new Set(c.getImageData(0, 0, 40, 80).data).size;
        f.close();
      } });
      dec.configure({ codec, optimizeForLatency: true });
      for (const [i, b] of list.entries()) {
        const data = Uint8Array.from(atob(b), (q) => q.charCodeAt(0)).slice(head);
        dec.decode(new EncodedVideoChunk({ type: i ? "delta" : "key", timestamp: performance.now() * 1000, data }));
        await new Promise((ok) => setTimeout(ok, 16));
      }
      // Chưa flush: hình nào còn nằm trong bộ giải nén lúc này là hình người dùng không thấy khi màn hình dừng.
      // Máy bận thì bộ giải nén chậm chứ không giữ hình: chờ nó, nhưng không gọi flush.
      for (let k = 0; k < 150 && at.length < list.length; k++) await new Promise((ok) => setTimeout(ok, 100));
      const out = at.length;
      await dec.flush();
      return { ms: at, lit, size, out };
    }, { list: some.map((f) => Buffer.from(f.bytes).toString("base64")), codec: codecOf(some[0].bytes)!, head: HEAD })
      .finally(() => chrome.close());
    assert.equal(seen.ms.length, some.length, "mọi hình đều giải nén được");
    assert.equal(seen.out, some.length, "bộ giải nén không giữ lại hình nào");
    assert.equal(seen.size, "1206x2622");
    assert.ok(seen.lit > 10, "hình không trống");
    // Mấy hình đầu còn phải chờ bộ giải nén mở xong: tách riêng để số đo không lẫn vào nhau.
    console.log(`  giải nén trong trang (${some.length} hình): hình đầu ${seen.ms[0].toFixed(0)} ms, `
      + `một phần ba cuối ${mid(seen.ms.slice(-Math.ceil(some.length / 3))).toFixed(1)} ms, chưa tính lúc vẽ`);

    // ---- Chạm, gõ, xoay như model làm
    let bundle = process.env.SIM_LIVE_APP ?? "";
    let project = "";
    if (bundle) await s.launch(d, { bundle });
    else await step("dựng, cài, mở app", async () => {
      const r = await x.start(CHAT, "run", { dest: ID }, "user");
      const now = () => x.job(r.job.project)!;
      while (["building", "booting", "installing"].includes(now().state)) await pause(200);
      assert.equal(now().state, "running", now().note);
      bundle = now().app!.bundle;
      ({ project } = now());
    });
    s.note(ID, bundle);
    const find = async (label: string) => {
      // Máy Mac bận thì app trả lời cây giao diện trống trong lúc còn đang vẽ lại.
      let { list } = await s.tree(d);
      const seen = () => list.find((q) => q.l === label || q.i === label);
      for (const end = Date.now() + 20_000; !seen() && Date.now() < end; ({ list } = await s.tree(d))) await pause(300);
      const e = seen();
      assert.ok(e, `không thấy "${label}": ${JSON.stringify(list.map((q) => q.l || q.i))}`);
      return { ...e, at: { x: e.f[0] + e.f[2] / 2, y: e.f[1] + e.f[3] / 2 } };
    };
    const count = async (n: number) => {
      await s.settle(d);
      await find(`Số đếm: ${n}`);
    };
    // App báo đã chạy trước khi vẽ xong màn hình đầu; máy bận thì lâu.
    for (const end = Date.now() + 90_000; !(await s.tree(d)).list.some((q) => q.i === "up"); await pause(500))
      assert.ok(Date.now() < end, "app mẫu chưa hiện");
    const was = Number((await s.tree(d)).list.map((q) => /^Số đếm: (\d+)$/.exec(q.l)?.[1]).find(Boolean));
    const up = await step("đọc cây giao diện", () => find("up"));
    await step("chạm rồi chờ đứng yên", async () => {
      await s.tap(d, up.at);
      await s.settle(d);
    });
    await count(was + 1);
    await s.tap(d, up.at, { count: 2 });
    await count(was + 3);
    await s.tap(d, (await find("name")).at);
    await s.settle(d);
    const had = (await find("name")).v;
    await step("gõ tiếng Việt", () => s.type(d, "Xin chào Tú, ươ 🙂"));
    await s.settle(d);
    assert.equal((await find("name")).v, `${had === "Tên" ? "" : had}Xin chào Tú, ươ 🙂`);
    await s.type(d, "", { secure: true, erase: 2 });
    await s.type(d, " abc123!");
    await s.settle(d);
    assert.ok((await find("name")).v.endsWith("Xin chào Tú, ươ abc123!"), (await find("name")).v);
    assert.equal((await s.focus(d))!.kind, "field");

    await step("xoay", () => s.button(d, "rotate_left"));
    await s.settle(d);
    await pause(1000);
    const wide = await s.picture(d);
    assert.ok(wide.size.w > wide.size.h, "máy đã nằm ngang");
    // Máy bận thì app xếp lại chỗ muộn hơn hình: chờ nút đứng yên rồi mới chạm.
    let up2 = await find("up");
    for (let q = up2; await pause(700), q = await find("up"), q.f.join() !== up2.f.join();) up2 = q;
    console.log(`  nút khi nằm ngang: ${up2.f.map(Math.round)} trong ${wide.size.w}x${wide.size.h}`);
    await s.tap(d, up2.at);
    await count(was + 4);
    await s.button(d, "rotate_right");
    await s.settle(d);

    await s.setLook(ID, { appearance: "dark" });
    assert.equal((await s.look(ID)).appearance, "dark");
    await s.setLook(ID, { appearance: "light" });
    await s.record(ID, t.dir);
    await s.swipe(d, { x: 200, y: 700 }, { x: 200, y: 300 }, 300);
    await pause(4000);
    const film = (await s.stopRec(ID))!;
    assert.ok(fs.statSync(film.file).size > 10_000);
    await s.button(d, "home");
    await pause(2500);
    assert.notEqual((await s.tree(d)).app, "Mau", "đã về màn hình chính");
    await s.openUrl(d, "maps://?q=Hanoi");

    // ---- Vòng đời: helper chết thì tự lên lại, máy tắt rồi bật từ bên ngoài thì khung theo kịp
    const n1 = frames.length;
    process.kill(pid, "SIGKILL");
    await step("helper bị giết, có hình lại", () => until(() => frames.slice(n1).some((f) => f.key), "hình lại"));
    if (process.env.SIM_LIVE_REBOOT) {
      execFileSync("/usr/bin/xcrun", ["simctl", "shutdown", ID]);
      await until(() => said.findLast((m) => m.t === "mode")?.mode === "off", "khung biết máy đã tắt");
      const n2 = frames.length;
      await step("bật lại, có hình lại", async () => {
        execFileSync("/usr/bin/xcrun", ["simctl", "boot", ID]);
        await until(() => frames.length > n2, "hình sau khi bật lại", 240_000);
      });
    }
    const now = (await live.ask<{ pid: number }>(ID, { op: "ping" })).pid;
    st.close();
    await s.stopAll({ drivers: true });
    await pause(500);
    assert.throws(() => process.kill(now, 0), /ESRCH/, "đóng app thì không còn tiến trình nào");
    const ps = execFileSync("/bin/ps", ["-axo", "command="], { encoding: "utf8" });
    assert.ok(!ps.split("\n").some((l) => l.includes("test-without-building") && l.includes(ID)),
      "không phải dựng trình điều khiển");
    if (project) await x.stop(project);
  } finally {
    shut();
    await s.stopAll({ drivers: true });
    await t.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
