// Đổi bản (xanh/lam) khi Speech đang tạo âm thanh lâu hơn hạn chờ lượt chat. Tiến trình con đóng vai bản cũ: chạy route
// Speech thật với hãng giả, nhận SIGTERM thật. Bài kiểm đóng vai trình duyệt và bản mới. Không cần máy chủ Next.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const old = process.argv[2] === "old-process";
if (!old) {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-spdrain-"));
  Object.assign(process.env, { DATA_KEY: "spdrain-key", SYNCHRO_RELAX_LIMITS: "1", ELEVENLABS_API_KEY: "khoa-gia" });
  for (const k of ["BASE", "KEY", "ID", "LABEL", "HEADER"]) delete process.env[`SPEECH_FALLBACK_${k}`];
}
const lock = path.join(process.env.DATA_DIR, ".primary.pid"), live = path.join(process.env.DATA_DIR, "live-color");
const acts = path.join(process.env.DATA_DIR, "acts.log");
const count = (what) => fs.readFileSync(acts, "utf8").split("\n").filter((x) => x === what).length;

if (old) {
  // Hãng giả: bài 1,5 giây; bài không bao giờ xong; bài đã nhận tiền (có trả lời) mà âm thanh không tới.
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)), json = (o, s = 200) => Response.json(o, { status: s });
    if (u.pathname === "/v1/user/subscription") {
      return json({ tier: "creator", status: "active", character_count: 0, character_limit: 100_000 });
    }
    if (u.pathname === "/v1/models") return json([]);
    const b = typeof init.body === "string" ? JSON.parse(init.body) : {};
    if (u.pathname !== "/v1/sound-generation" || !b.text) return json({ detail: { status: "invalid" } }, 422);
    fs.appendFileSync(acts, `gọi ${b.text}\n`);
    const head = { headers: { "content-type": "audio/mpeg", "character-cost": "40" } };
    if (b.text === "treo") await new Promise(() => {});
    // Hãng trả lời đúng lúc việc vừa bị cắt, trước khi tiến trình thoát.
    if (b.text === "sát giờ") {
      while (D.longJobs()) await sleep(5);
      return new Response(Buffer.alloc(16_000), head);
    }
    if (b.text === "treo âm thanh") return new Response(new ReadableStream({}), head);
    await sleep(1500);
    return new Response(Buffer.alloc(16_000), head);
  };
  const { "api/speech/[...op]/route": R, drain: D, role: L, "runs/service": S, "runs/store-sqlite": Q, "runs/live": V,
    authstore: AU } = await loadTs(
    ["api/speech/[...op]/route", "drain", "role", "runs/service", "runs/store-sqlite", "runs/live", "authstore"],
  );
  // Như instrumentation-node.ts, chỉ rút ngắn các mốc giờ.
  L.startRole(() => {}, { env: { SYNCHRO_PRIMARY_LOCK: lock } });
  D.installShutdown({
    busy: S.RunService.busy, timeoutMs: 300, pollMs: 20, graceMs: 800, jobsMs: Number(process.env.JOBS_MS),
    takenOver: () => L.takenOver({ SYNCHRO_ROLE: "primary", SYNCHRO_COLOR: "blue", SYNCHRO_LIVE_FILE: live }),
    stop: async () => { try { await S.RunService.handOver(); } finally { L.releasePrimary(); } },
  }, { NEXT_MANUAL_SIG_HANDLE: "1" });
  // Lượt chat còn dở: mỗi 50 ms làm một bước cho tới khi bị dừng.
  Q.registerExec("dai", async () => {
    V.delta("Nửa đầu");
    const stop = V.runSignal();
    while (!stop.aborted) { fs.appendFileSync(acts, "cũ làm\n"); await sleep(50); }
    Q.progress("note", "bản cũ ghi sau khi đã nhường");
    return { http: 200, json: { text: "bản cũ" } };
  });
  const run = Q.startRun(AU.getUser(process.argv[3]), "dai", {}, "c1");
  http.createServer(async (q, w) => {
    const parts = [];
    for await (const c of q) parts.push(c);
    const url = `http://localhost${q.url}`;
    const r = q.method === "GET" ? S.RunService.stream(run, new Request(url))
      : await R.POST(new Request(url, { method: "POST", headers: q.headers, body: Buffer.concat(parts) }),
        { params: Promise.resolve({ op: q.url.split("/").slice(3) }) });
    w.writeHead(r.status, Object.fromEntries(r.headers));
    for await (const c of r.body) w.write(c);
    w.end();
  }).listen(0, "127.0.0.1", function ready() { console.log(`cổng ${this.address().port} ${run}`); });
} else {
  let pass = 0, fail = 0;
  const ok = (c, n, x = "") => {
    if (c) pass++;
    else fail++;
    console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 700));
  };
  const { authstore: AS, speechapi: S, "runs/store-sqlite": Q } = await loadTs(
    ["authstore", "speechapi", "runs/store-sqlite"],
  );
  const u = AS.createUser({ email: "sp@drain.test", name: "U", verified: true });
  const cookie = AS.createSession(u, new Request("http://localhost/", { headers: { host: "localhost" } }), "password")
    .split(";")[0];
  // Tiến trình con luôn là màu blue; color: màu đang nhận người dùng lúc nó bị dừng.
  const boot = async (jobsMs, color = "green") => {
    fs.writeFileSync(acts, "");
    fs.writeFileSync(live, `${color} 3002 /var/www/synchro\n`);
    const env = { ...process.env, JOBS_MS: String(jobsMs) };
    const p = spawn(process.execPath, [process.argv[1], "old-process", u.id], { env });
    const gone = new Promise((r) => { p.once("exit", (code, sig) => r({ code, sig, at: Date.now() })); });
    let out = "";
    p.stderr.on("data", (d) => { out += d; });
    p.stdout.on("data", (d) => { out += d; });
    for (let i = 0; i < 1200 && !/cổng \d+/.test(out); i++) await sleep(100);
    const [, port, run] = /cổng (\d+) (\S+)/.exec(out) ?? [];
    if (!port) throw new Error(`bản cũ không chạy được: ${out.slice(-600)}`);
    const make = (text) => fetch(`http://127.0.0.1:${port}/api/speech/sfx`, {
      method: "POST", body: JSON.stringify({ text }),
      headers: { "content-type": "application/json", cookie, origin: `http://127.0.0.1:${port}` },
    }).then(async (r) => ({ s: r.status, after: r.headers.get("retry-after"), j: await r.json(), at: Date.now() }),
      (e) => ({ s: 0, j: { error: `đứt kết nối: ${e.cause?.code ?? e.message}` }, at: Date.now() }));
    const called = async (t) => { for (let i = 0; i < 200 && !count(`gọi ${t}`); i++) await sleep(20); };
    return { p, gone, port, run, make, called, log: () => out };
  };
  const row = (id) => AS.db().prepare("SELECT status, partial, result FROM runs WHERE id = ?").get(id);

  console.log("1. Việc Speech dài hơn hạn chờ lượt chat");
  let o = await boot(20_000);
  const seen = fetch(`http://127.0.0.1:${o.port}/runs`).then((r) => r.text()).then((t) => ({ t, at: Date.now() }),
    () => ({ t: "", at: Date.now() }));
  const long = o.make("mưa rào");
  await o.called("mưa rào");
  o.p.kill("SIGTERM");
  const late = await o.make("tới muộn");
  ok(late.s === 503 && late.after === "5" && !count("gọi tới muộn"), "việc mới: 503 + Retry-After, chưa gọi hãng", late);
  let freed = 0;
  for (let i = 0; i < 300 && !freed; i++) { if (!fs.existsSync(lock)) freed = Date.now(); else await sleep(10); }
  const mid = row(o.run), did = count("cũ làm");
  const r = await long;
  ok(r.s === 200 && r.j.item?.meta?.cost === 40, "việc đang chạy làm xong và trả về sản phẩm", r);
  ok(freed && freed < r.at - 500, "bản mới nhận vai primary ngay, không phải chờ việc Speech", { freed, xong: r.at });
  ok(mid.status === "running" && mid.partial === "Nửa đầu", "lượt chat dở được nhường cho bản mới, giữ chữ đã viết", mid);
  ok((await seen).at < r.at - 500, "luồng của lượt đó đóng ngay để trình duyệt nối sang bản mới", (await seen).at - r.at);
  const end = await o.gone;
  ok(end.code === 0 && end.at - r.at < 2500, "việc xong thì bản cũ thoát, không chờ hết hạn", { end, log: o.log() });
  const fin = row(o.run);
  ok(count("cũ làm") === did && fin.status === "running" && !fin.result
    && !Q.getRun(o.run).events.some((e) => e.text.includes("đã nhường")),
  "sau khi nhường, bản cũ không làm và không ghi gì thêm vào lượt", { did, now: count("cũ làm"), fin });
  ok(S.listItems(u, ["sfx"], 10).length === 1 && S.spentToday(u.id) === 40, "sản phẩm nằm trong lịch sử, trừ một lần",
    S.spentToday(u.id));

  console.log("2. Quá hạn chờ");
  o = await boot(1200);
  const stuck = o.make("treo"), paid = o.make("treo âm thanh");
  await o.called("treo");
  await o.called("treo âm thanh");
  for (let i = 0; i < 100 && S.spentToday(u.id) !== 80; i++) await sleep(20);
  ok(S.spentToday(u.id) === 80, "hãng đã nhận việc thứ hai: tạm trừ 40", S.spentToday(u.id));
  o.p.kill("SIGTERM");
  for (const [name, x] of [["hãng chưa trả lời", await stuck], ["âm thanh đang tải dở", await paid]]) {
    ok(x.s === 503 && /vừa cập nhật.*không bị trừ hạn mức/.test(x.j.error) && !x.after,
      `${name}: nói rõ vì sao dừng, không tự gửi lại`, x);
  }
  ok((await o.gone).code === 0, "bản cũ thoát", o.log());
  ok(S.spentToday(u.id) === 40, "phần đã trừ được hoàn: thử lại không mất thêm", S.spentToday(u.id));

  console.log("3. Khởi động lại chính màu đang nhận người dùng");
  o = await boot(60_000, "blue");
  const hung = o.make("treo"), edge = o.make("sát giờ");
  await o.called("treo");
  await o.called("sát giờ");
  const t0 = Date.now();
  o.p.kill("SIGTERM");
  const [h, g, bye] = [await hung, await edge, await o.gone];
  ok(bye.code === 0 && bye.at - t0 < 10_000, "không màu nào thay: chỉ chờ bằng lượt chat rồi thoát, không giữ 5 phút",
    { ms: bye.at - t0, log: o.log() });
  ok([h, g].every((x) => x.s === 503 && /không bị trừ hạn mức/.test(x.j.error)), "việc dài nhận lời báo rõ", [h, g]);
  ok(S.listItems(u, ["sfx"], 10).length === 2 && S.spentToday(u.id) === 40,
    "hãng trả lời sát lúc bị cắt: phần vừa trừ cũng được hoàn",
    { items: S.listItems(u, ["sfx"], 10).length, spent: S.spentToday(u.id) });

  console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
