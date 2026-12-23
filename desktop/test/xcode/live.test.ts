// Máy giả lập thật: dựng app mẫu, mở, xem, chạm, gõ, xoay, quay. Chỉ chạy khi SIM_LIVE=<mã máy> và chỉ dùng đúng máy đó
// (máy tạo riêng cho bài thử, không phải máy đang có người dùng). In thời gian từng bước để biết có còn nhanh không.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { Sims } from "../../src/xcode/sim";
import { grant, SCRIPTS, testCore, tmpDir } from "../agent/helpers";
import { FIX } from "./fake";

const CHAT = "code-1733300000013";
const ID = process.env.SIM_LIVE ?? "";

test("máy giả lập thật: từ dựng tới quay phim", { skip: ID ? false : "đặt SIM_LIVE=<mã máy riêng>" }, async () => {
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
  const s: Sims = new Sims({ x, run, env: () => t.core.env(), xcode: () => x.now(), cache,
    source: path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "src/xcode/simdriver") });
  const step = async <T>(name: string, f: () => Promise<T>): Promise<T> => {
    const at = Date.now();
    const v = await f();
    console.log(`  ${name}: ${((Date.now() - at) / 1000).toFixed(1)} giây`);
    return v;
  };
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    await x.env();
    const d = (await s.list()).find((q) => q.udid === ID);
    assert.ok(d, "không có máy này");
    await step("bật máy", () => s.boot(ID));
    const { job } = await step("dựng, cài, mở app", async () => {
      const r = await x.start(CHAT, "run", { dest: ID }, "user");
      const now = () => x.job(r.job.project)!;
      while (["building", "booting", "installing"].includes(now().state)) await pause(200);
      assert.equal(now().state, "running", now().note);
      return { job: now() };
    });
    const bundle = job.app!.bundle;
    s.note(ID, bundle);
    await pause(2000);
    const n = 20;
    const at = Date.now();
    for (let i = 0; i < n; i++) await s.shot(ID);
    console.log(`  xem màn hình: ${(n / ((Date.now() - at) / 1000)).toFixed(1)} hình một giây`);
    const p = await s.picture((await s.list()).find((q) => q.udid === ID)!);
    console.log(`  màn hình ${p.size.w}×${p.size.h} điểm`);

    const find = async (label: string) => {
      const list = (await s.tree(d)).list ?? [];
      const e = list.find((q) => q.l === label || q.i === label);
      assert.ok(e, `không thấy "${label}": ${JSON.stringify(list.map((q) => q.l || q.i))}`);
      return { ...e, at: { x: e.f[0] + e.f[2] / 2, y: e.f[1] + e.f[3] / 2 } };
    };
    const up = await step("chuẩn bị chạm và đọc giao diện lần đầu", () => find("up"));
    await step("chạm", () => s.tap(d, up.at));
    await find("Số đếm: 1");
    await s.tap(d, (await find("name")).at);
    await pause(800);
    await step("gõ tiếng Việt", () => s.type(d, "Xin chào Tú"));
    assert.equal((await find("name")).v, "Xin chào Tú");

    await step("xoay", () => s.button(d, "rotate_left"));
    await pause(1500);
    const wide = await s.picture(d);
    assert.ok(wide.size.w > wide.size.h, "máy đã nằm ngang");
    await s.tap(d, (await find("up")).at);
    await find("Số đếm: 2");
    await s.button(d, "rotate_right");
    await pause(1500);

    await s.setLook(ID, { appearance: "dark" });
    assert.equal((await s.look(ID)).appearance, "dark");
    await s.record(ID, t.dir);
    await s.swipe(d, { x: 200, y: 700 }, { x: 200, y: 300 }, 300);
    await pause(5000);
    const film = (await s.stopRec(ID))!;
    const size = fs.statSync(film.file).size;
    console.log(`  đoạn quay ${film.seconds} giây, ${Math.round(size / 1024)} KB`);
    assert.ok(size > 10_000);
    console.log(`  nhật ký: ${(await s.log(d, bundle, { minutes: 2 })).split("\n").length} dòng`);

    await s.button(d, "home");
    await pause(1500);
    assert.notEqual((await s.tree(d)).app, "Mau", "đã về màn hình chính");
    await s.openUrl(d, "maps://?q=Hanoi");
    await pause(3000);
    const ps = execFileSync("/bin/ps", ["-axo", "rss=,command="], { encoding: "utf8" }).split("\n")
      .filter((l) => /SynchroDriver|test-without-building/.test(l)).map((l) => Number(l.trim().split(/\s+/)[0]));
    console.log(`  trình điều khiển dùng ${Math.round(ps.reduce((a, b) => a + b, 0) / 1024)} MB bộ nhớ`);
    s.release(ID);
    await pause(6000);
    const left = execFileSync("/bin/ps", ["-axo", "command="], { encoding: "utf8" }).split("\n")
      .filter((l) => l.includes("test-without-building") && l.includes(ID));
    assert.deepEqual(left, [], "tắt rồi thì không để lại tiến trình");
    await x.stop(job.project);
  } finally {
    await s.stopAll({ drivers: true });
    await t.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
