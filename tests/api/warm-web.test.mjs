// Lượt chat thật luôn bật tìm web, nên từng luôn mở một Claude Code mới: hồ tiến trình chỉ nhận lượt không có tìm web.
// Ở đây: lượt có công cụ + tìm web dùng tiến trình đợi sẵn, yêu cầu tới model giống hệt cách mở tiến trình riêng; câu đầu
// của đoạn chat mới nhận bản đợi sẵn; không bản nào sang tay người khác; mức bộ nhớ có trần và tụt theo RAM trống.
// Tự chạy được, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import v8 from "node:v8";
import vm from "node:vm";
import { loadTs } from "../lib/ts.mjs";
import { counter, engineHome, run, serveBridge, until } from "../lib/fastcli.mjs";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");
const { n, ok } = counter();
const H = engineHome("warmweb", { SYNCHRO_CLAUDE_POOL_MAX: "8" });
const START = 1200;
H.cfg({ startMs: START });
// Bắt nhịp dọn 30 giây của hồ để gọi tay, khỏi chờ thật.
const ticks = [], every = globalThis.setInterval;
globalThis.setInterval = (f, ms, ...r) => { if (ms === 30_000) ticks.push(f); return every(f, ms, ...r); };
const { "ai/cli_engines": CE, "ai/cli_pool": CP, mcpbridge: MB } = await loadTs(["ai/cli_engines", "ai/cli_pool", "mcpbridge"]);
serveBridge(MB, H.port);
const eng = new CE.ClaudeCodeEngine();
const T1 = [{ name: "dem", description: "đếm", input_schema: {} }], T2 = [...T1, { name: "them", description: "thêm", input_schema: {} }];
const seen = [];
const bridge = (uid, conv, tools = T1) => MB.openBridge({ uid, conv, tools,
  call: async (name) => { seen.push(`${conv}:${name}`); return { content: `ket qua ${conv}`, is_error: false }; } });
const SYS = "Bạn là trợ lý.\n\nTrả lời ngắn.";
async function turn(acct, uid, conv, o = {}) {
  const b = bridge(uid, conv, o.tools);
  try {
    return await run(eng, { prompt: "#tool=dem chào", system: SYS, model: "sonnet", effort: "high", web: true, pool: true,
      ...acct, mcp: { url: b.url, alive: b.alive, live: b.live }, ...o });
  } finally { b.close(); }
}
const starts = () => H.log().filter((x) => x.ev === "start" && x.a.includes("-p"));
/** Mọi thứ quyết định câu trả lời: bộ công cụ, quyền, model, nỗ lực, hướng dẫn. Bỏ tên tệp tạm và cách gửi tin. */
const asked = (x) => {
  const a = x.a.filter((v, i, all) => !["--mcp-config", "--system-prompt", "--system-prompt-file", "--input-format"].includes(v)
    && !["--mcp-config", "--system-prompt", "--system-prompt-file", "--input-format"].includes(all[i - 1]));
  return JSON.stringify({ a, sys: x.sys, server: Object.keys(JSON.parse(x.mcp || "{}").mcpServers ?? {}) });
};

try {
  console.log("1. Cùng một yêu cầu tới model, có hồ hay không");
  const A = H.account("claude", "u1");
  for (const [name, sys] of [["ngắn", SYS], ["dài hơn một tham số dòng lệnh", `${SYS}\n\n${"Quy tắc tiếng Việt. ".repeat(7000)}`]]) {
    const own = await turn(A, "u1", `own-${name}`, { pool: false, system: sys });
    const k = starts().length;
    const warm = await turn(A, "u1", `pool-${name}`, { system: sys });
    const s = starts();
    ok(own.final && warm.final && warm.state === "cold", `hướng dẫn ${name}: lượt có tìm web chạy bằng hồ`, warm);
    ok(asked(s[k - 1]) === asked(s[k]) && s[k].sys === sys, `hướng dẫn ${name}: công cụ, quyền, model, nỗ lực, hướng dẫn giống hệt`,
      { own: asked(s[k - 1]).slice(0, 300), pool: asked(s[k]).slice(0, 300) });
    CP.dropAll();
  }

  console.log("2. Câu thứ hai của đoạn chat có công cụ và tìm web");
  const c1 = await turn(A, "u1", "c1"), c2 = await turn(A, "u1", "c1", { sessionId: c1.session });
  ok(c2.state === "hit" && c2.session === c1.session, "dùng lại đúng tiến trình đang giữ phiên", c2);
  ok(c1.first > START && c2.first < c1.first - START / 2, `chữ đầu: ${c1.first} ms → ${c2.first} ms`, { c1: c1.first, c2: c2.first });
  const offWeb = await turn(A, "u1", "c1", { sessionId: c1.session, web: false });
  ok(offWeb.state === "cold", "tắt tìm web: không dùng tiến trình còn quyền tìm web", offWeb);
  ok(starts().at(-1).a.join(" ").includes("--tools  ") && !starts().at(-1).a.join(" ").includes("WebSearch"), "tiến trình mới không có tìm web", starts().at(-1).a);

  console.log("3. Câu đầu của đoạn chat mới");
  CP.dropAll();
  const f1 = await turn(A, "u1", "n1"), had = starts().length;
  ok(await until(() => CP.poolSpare?.(A.env.CLAUDE_CONFIG_DIR) && starts().length > had), "sau lượt có công cụ: có một bản đợi sẵn");
  const spareUrl = JSON.parse(starts().at(-1).mcp).mcpServers.synchro.url;
  const rpc = async (method, params = {}) => (await (await fetch(spareUrl, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
  const before = seen.length, list = await rpc("tools/list"), no = await rpc("tools/call", { name: "dem", arguments: {} });
  ok(list.tools.length === 1 && no.isError && seen.length === before, "bản đợi sẵn: thấy danh sách công cụ, không gọi được gì", no);
  await until(() => false, START + 200);
  const born = starts().length, f2 = await turn(A, "u1", "n2");
  ok(f2.state === "hit" && f2.session !== f1.session, "đoạn chat mới nhận bản đợi sẵn, phiên mới", { f2, s: f1.session });
  ok(/ket qua n2/.test(f2.final) && !/ket qua n1/.test(f2.final), "công cụ chạy trong đúng đoạn chat mới", f2.final);
  ok(f2.first < f1.first - START / 2, `chữ đầu của đoạn chat mới: ${f1.first} ms → ${f2.first} ms`);
  const again = bridge("u1", "n2");
  ok(again.live.url === spareUrl, "các câu sau của đoạn chat giữ nguyên địa chỉ đã nhận", again.live.url);
  again.close();
  const f3 = await turn(A, "u1", "n2", { sessionId: f2.session });
  ok(f3.state === "hit" && /ket qua n2/.test(f3.final), "câu thứ hai vẫn ấm", f3);
  ok(starts().slice(born).every((x) => !x.a.includes("--resume")), "không mở thêm tiến trình nối phiên");

  console.log("4. Không khớp thì không dùng");
  await until(() => CP.poolSpare?.(A.env.CLAUDE_CONFIG_DIR));
  const sys2 = await turn(A, "u1", "n3", { system: `${SYS}\n\nThêm một dòng.` });
  ok(sys2.state === "cold", "hướng dẫn khác một dòng: khởi động mới", sys2);
  await until(() => CP.poolSpare?.(A.env.CLAUDE_CONFIG_DIR), 1500);
  const tool2 = await turn(A, "u1", "n4", { tools: T2 });
  ok(tool2.state === "cold", "bộ công cụ khác: khởi động mới", tool2);
  const B = H.account("claude", "u2");
  const other = await turn(B, "u2", "n5");
  ok(other.state === "cold", "tài khoản khác: không bao giờ nhận bản của người này", other);
  const mine = bridge("u1", "m1"), theirs = bridge("u2", "m2");
  const kept = mine.live.reserve?.();
  ok(kept && theirs.live.adopt(kept.url) === false && mine.live.adopt(kept.url) === true && mine.live.adopt(kept.url) === false,
    "địa chỉ để dành: người khác không nhận được, chủ nhận đúng một lần", kept);
  mine.close(); theirs.close();

  console.log("5. Không để lại gì sau lượt");
  {
    CP.dropAll();
    await until(() => false, 300);
    const work = path.join(H.HOME, "work", "u1"), left = () => fs.readdirSync(work).filter((f) => f.startsWith(".synchro-live-"));
    const long = `${SYS}\n\n${"Ghi chú riêng của người dùng. ".repeat(7000)}`;
    await turn(A, "u1", "old", { system: long });
    await until(() => CP.poolSpare(A.env.CLAUDE_CONFIG_DIR));
    const old = new Date(Date.now() - 6 * 60_000);
    for (const f of left()) fs.utimesSync(path.join(work, f), old, old);
    const had = left().length;
    fs.writeFileSync(path.join(work, ".synchro-live-moi.json"), "{}");
    fs.writeFileSync(path.join(work, "cua-nguoi-dung.txt"), "x");
    CP.dropAll();
    ok(had >= 2 && await until(() => left().length === 1), "tiến trình thoát: hướng dẫn và địa chỉ cũ bị xóa khỏi đĩa", left());
    ok(left()[0] === ".synchro-live-moi.json" && fs.existsSync(path.join(work, "cua-nguoi-dung.txt")),
      "tệp vừa ghi (tiến trình khác đang mở) và tệp khác còn nguyên", fs.readdirSync(work));
    // Bản đợi sẵn sống hàng giờ: phần nó giữ không được kéo theo tin nhắn, lịch sử hay tệp đính kèm của lượt.
    let gone = 0;
    const reg = new FinalizationRegistry(() => { gone++; });
    await (async () => {
      const att = { n: 1, kind: "image", mime: "image/png", name: "a.png", data: Buffer.alloc(3000, 7).toString("base64") };
      reg.register(att, 1);
      await turn(A, "u1", "big", { attachments: [att] });
    })();
    await until(() => CP.poolSpare(A.env.CLAUDE_CONFIG_DIR));
    ok(await until(() => { gc(); return gone === 1; }), "bản đợi sẵn không giữ tệp đính kèm", gone);
  }

  console.log("6. Trần bộ nhớ theo RAM trống");
  {
    CP.dropAll();
    delete process.env.SYNCHRO_CLAUDE_POOL_MAX;
    const MB1 = 1048576, real = { free: os.freemem, total: os.totalmem, p: process.platform, read: fs.readFileSync };
    let free = 6000;
    os.freemem = () => free * MB1;
    os.totalmem = () => 8192 * MB1;
    // Trên Linux mã đọc RAM thật từ /proc/meminfo: máy kiểm tra 16 GB được mức cao hơn máy 8 GB đang giả ở đây.
    fs.readFileSync = (p, ...rest) => (String(p) === "/proc/meminfo"
      ? `MemTotal:       ${8192 * 1024} kB\n` : real.read(p, ...rest));
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      H.cfg({ startMs: 0 });
      for (const u of ["m1", "m2", "m3", "m4"]) await turn(H.account("claude", u), u, `mem-${u}`);
      const roomy = CP.poolToolIdle();
      ok(roomy >= 2 && roomy <= 4, `8 GB còn 6 GB trống: giữ ấm hơn một đoạn chat, không quá nửa trần (${roomy})`, roomy);
      free = 2000;
      for (const f of ticks) f();
      ok(CP.poolToolIdle() <= 2, `RAM vơi: về nửa mức cố định (${CP.poolToolIdle()})`, CP.poolToolIdle());
      free = 500;
      for (let i = 0; i < 4; i++) for (const f of ticks) f();
      ok(CP.poolToolIdle() === 0, "gần hết RAM: bỏ dần tới hết", CP.poolToolIdle());
    } finally {
      os.freemem = real.free; os.totalmem = real.total; fs.readFileSync = real.read;
      Object.defineProperty(process, "platform", { value: real.p });
    }
  }
} catch (e) { ok(false, "bài thử chạy tới cuối", e.stack); }
CP.dropAll();
await until(() => false, 300);
fs.rmSync(H.tmp, { recursive: true, force: true, maxRetries: 5 });
console.log(`\n${n.pass} đạt, ${n.fail} lỗi`);
process.exit(n.fail ? 1 : 0);
