// Phần chờ do Synchro tự thêm quanh CLI của hãng: đợi CLI thoát sau khi đã có câu trả lời, nhả chữ chậm lại, chạy
// `grok mcp add` ở mọi lượt, tạo lại thư mục đã có, làm lần lượt những việc không phụ thuộc nhau, việc nền giành máy lúc
// người dùng đang chờ chữ đầu. Đo bằng thời gian thật của CLI giả; so thứ tự và phần chồng nhau. Tự chạy được.
import fs from "node:fs";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { counter, engineHome, run, serveBridge, sleep, until } from "../lib/fastcli.mjs";

const { n, ok } = counter();
const H = engineHome("fastcli", { SYNCHRO_CLAUDE_POOL_MAX: "0", SYNCHRO_BG_YIELD_MS: "8000" });
const EXIT = 1500;
const { "ai/cli_engines": CE, "ai/cli_runtime": R, "ai/subs": SUBS, "ai/cli_auth": A, turngate: G, mcpbridge: MB } = await loadTs(
  ["ai/cli_engines", "ai/cli_runtime", "ai/subs", "ai/cli_auth", "turngate", "mcpbridge"]);
serveBridge(MB, H.port);
const log = (cli, ev, f = () => true) => H.log().filter((x) => x.cli === cli && x.ev === ev && f(x.a));
const isTurn = (a) => a.includes("-p") || a.includes("--prompt-file");

try {
  console.log("1. Xong khi có kết quả, không đợi CLI thoát");
  for (const [cli, eng] of [["claude", new CE.ClaudeCodeEngine()], ["grok", new CE.GrokEngine()]]) {
    H.cfg({ exitMs: EXIT });
    const base = H.account(cli, `early-${cli}`), model = cli === "claude" ? "sonnet" : "grok-4.7";
    const slot = await G.acquire({ uid: "early", lane: "run", limit: 4, total: 4 });
    const r1 = await G.withSlot(slot, () => run(eng, { ...base, model, prompt: "chào", early: true }));
    const kept = G.acquire({ uid: "early", lane: "run", limit: 1, total: 1 });
    ok(r1.final && log(cli, "exit", isTurn).length === 0, `${cli}: lượt xong khi CLI còn đang thoát (${r1.ms} ms)`, r1);
    ok(await Promise.race([kept.then(() => false), sleep(300).then(() => true)]), `${cli}: CLI còn sống thì chỗ của lượt còn được giữ`);
    const r2 = await run(eng, { ...base, model, prompt: "tiếp", sessionId: r1.session, early: true });
    (await kept)();
    const out1 = log(cli, "exit", isTurn)[0], in2 = log(cli, "start", isTurn)[1];
    ok(r2.final && r2.session === r1.session && out1 && in2.at >= out1.at, `${cli}: câu kế tiếp cùng phiên chỉ mở CLI sau khi CLI cũ thoát`, { out1, in2: in2?.at });
    const t0 = Date.now();
    const r3 = await run(eng, { ...base, model, prompt: "ẩn danh" });
    const out3 = log(cli, "exit", isTurn).find((x) => x.at >= t0 + r3.first);
    ok(r3.final && out3 && r3.ms >= EXIT - 100, `${cli}: lượt phải xóa phiên ngay sau đó vẫn đợi CLI thoát hẳn (${r3.ms} ms)`, r3);
  }
  H.cfg();

  console.log("2. Antigravity: câu trả lời ra ngay khi CLI in");
  {
    const bin = path.join(H.BIN, "agy"), real = fs.readFileSync(bin), long = "Một câu trả lời dài. ".repeat(400);
    fs.writeFileSync(bin, `#!/usr/bin/env node\nconst fs = require("fs");
fs.writeFileSync(__dirname + "/agy-at", String(Date.now()));
console.log(JSON.stringify({ conversation_id: "c-agy-long-1", status: "SUCCESS", response: ${JSON.stringify(long)}, usage: {} }));\n`);
    const r = await run(new CE.AntigravityEngine(), { ...H.account("agy", "long"), prompt: "viết dài" });
    const lag = Date.now() - Number(fs.readFileSync(path.join(H.BIN, "agy-at"), "utf8"));
    ok(r.final === long && r.texts.join("") === long, "đủ từng chữ", { f: r.final?.length, t: r.texts.join("").length });
    ok(r.texts.length === 1 && lag < 1800, `8.400 chữ: hiện một lần, xong sau khi CLI in ${lag} ms (trước đây chia nhỏ 2 giây)`, { chunks: r.texts.length, lag });
    fs.writeFileSync(bin, real);
  }

  console.log("3. Grok: chỉ khởi động CLI một lần cho mỗi lượt");
  {
    const eng = new CE.GrokEngine(), base = H.account("grok", "tpl"), outs = [];
    // Lượt thứ ba là của tài khoản có cấu hình riêng: mẫu chỉ được nối thêm, không đụng phần của tài khoản.
    const styled = H.account("grok", "tpl-ui");
    fs.writeFileSync(path.join(styled.env.GROK_HOME, "config.toml"), "[ui]\ntheme = \"dark\"\n");
    const tools = [{ name: "dem", description: "", input_schema: {} }], from = H.log().length;
    for (const k of [1, 2, 3]) {
      const b = MB.openBridge({ uid: "g", tools, call: async () => ({ content: `ket qua ${k}`, is_error: false }) });
      outs.push(await run(eng, { ...(k === 3 ? styled : base), prompt: "#tool=dem", mcp: { url: b.url, alive: b.alive } }));
      b.close();
    }
    const mine = H.log().slice(from).filter((x) => x.cli === "grok" && x.ev === "start");
    const toml = mine.filter((x) => isTurn(x.a)).map((x) => x.toml.replace(/bridge\/[\w-]+/, "bridge/X").replace(/\s+/g, " ").trim());
    ok(outs.every((o, i) => o.final?.includes(`ket qua ${i + 1}`)), "ba lượt đều gọi được công cụ của đúng lượt", outs.map((o) => o.final ?? o.err));
    ok(mine.filter((x) => x.a[0] === "mcp").length === 1, "`grok mcp add` chỉ chạy ở lượt đầu", mine.map((x) => x.a.slice(0, 2)));
    ok(toml.length === 3 && toml[0] === toml[1] && toml[2] === `[ui] theme = "dark" ${toml[0]}`,
      "cấu hình của lượt giống hệt bản do CLI ghi", toml);
    fs.appendFileSync(path.join(H.BIN, "grok"), "\n// bản mới\n");
    const b = MB.openBridge({ uid: "g", tools, call: async () => ({ content: "ket qua 4", is_error: false }) });
    const r4 = await run(eng, { ...base, prompt: "#tool=dem", mcp: { url: b.url, alive: b.alive } });
    b.close();
    ok(/ket qua 4/.test(r4.final) && H.log().slice(from).filter((x) => x.ev === "start" && x.a[0] === "mcp").length === 2, "Grok đổi bản: học lại từ CLI", r4);
    ok(!/synchro/.test(fs.readFileSync(path.join(styled.env.GROK_HOME, "config.toml"), "utf8")), "cấu hình của tài khoản không giữ cầu nối nào");
  }

  console.log("4. Chụp danh sách phiên chạy cùng lúc với phần chuẩn bị, xong trước khi CLI mở");
  {
    const eng = new CE.GrokEngine(), base = H.account("grok", "ready");
    let doneAt = 0;
    const t0 = Date.now(), b = MB.openBridge({ uid: "g", tools: [], call: async () => ({ content: "", is_error: false }) });
    const from = H.log().length;
    fs.appendFileSync(path.join(H.BIN, "grok"), "// bản mới nữa: phải lắp cầu nối bằng lệnh\n");
    const added = () => H.log().slice(from).some((x) => x.ev === "start" && x.a[0] === "mcp");
    const r = await run(eng, { ...base, prompt: "chào", mcp: { url: b.url, alive: b.alive },
      ready: until(added, 6000).then(() => sleep(400)).then(() => { doneAt = Date.now(); }) });
    b.close();
    const s = H.log().slice(from).filter((x) => x.ev === "start"), add = s.find((x) => x.a[0] === "mcp"), go = s.find((x) => isTurn(x.a));
    ok(r.final && doneAt && go.at >= doneAt, "CLI của lượt đợi việc chuẩn bị xong", { doneAt: doneAt - t0, go: go?.at - t0 });
    ok(add && add.at < doneAt, "lắp cầu nối không đợi", { add: add?.at - t0, doneAt: doneAt - t0 });
    const dir = base.env.HOME;
    const w = R.watchSessionsNow?.(dir);
    ok(w && typeof w.sweep === "function" && w.ready instanceof Promise, "bắt đầu theo dõi ngay, không đợi quét xong", w);
    await w?.sweep();
  }

  console.log("5. Việc nền nhường lượt đang chờ chữ đầu");
  {
    const user = await G.acquire({ uid: "a", lane: "run", limit: 4, total: 8 });
    const bg = (uid) => G.acquire({ uid, lane: "quick", bg: true, limit: 2, total: 8 });
    let word;
    const turn = G.withSlot(user, async () => {
      const inner = await Promise.race([bg("a").then((s) => { s(); return true; }), sleep(400).then(() => false)]);
      await new Promise((r) => { word = () => { G.firstWord?.(); r(); }; });
      return inner;
    });
    await until(() => word);
    let went = 0;
    const waiting = bg("b").then((s) => { went = Date.now(); return s; });
    const side = await Promise.race([G.acquire({ uid: "b", lane: "quick", limit: 2, total: 8 }), sleep(300).then(() => null)]);
    ok(side, "việc phụ có người chờ thì chạy ngay");
    side?.();
    await sleep(200);
    ok(!went, "việc nền đứng đợi khi có lượt chưa ra chữ");
    const at = Date.now();
    word();
    (await waiting)();
    ok(went >= at && went - at < 500, "có chữ đầu là việc nền chạy ngay", went - at);
    ok(await turn, "việc nền do chính lượt đó gọi thì không đợi (lượt đang chờ kết quả của nó)");
    const stuck = await G.acquire({ uid: "a", lane: "run", limit: 4, total: 8 }), t0 = Date.now();
    const slow = await Promise.race([bg("b"), sleep(14_000).then(() => null)]);
    ok(slow && Date.now() - t0 >= 7800, `lượt mãi chưa có chữ: việc nền chỉ đợi có hạn (${Date.now() - t0} ms)`);
    slow?.();
    const brief = await G.acquire({ uid: "b", lane: "quick", bg: true, limit: 2, total: 8, maxWaitMs: 1600 });
    ok(typeof brief === "function", "việc chỉ chờ ngắn vẫn được chạy trước hạn của nó, không bị bỏ", brief);
    if (typeof brief === "function") brief();
    stuck();
  }

  console.log("6. CLI của việc nền chạy ở mức ưu tiên thấp");
  {
    const nice = async (low) => {
      const p = R.spawnCli("/bin/sh", ["-c", "ps -o nice= -p $$"], { cwd: H.HOME, low, stdin: "" });
      let out = "";
      for await (const l of p.lines) out += l;
      await p.done;
      return Number(out.trim());
    };
    const [hi, lo] = [await nice(false), await nice(true)];
    ok(lo > hi, `lượt của người dùng ${hi}, việc nền ${lo}`, { hi, lo });
  }

  console.log("7. Có user riêng của engine: thư mục đã tạo không tạo lại");
  {
    // sudo giả: ghi lại lệnh. Thư mục 0700 của user khác thì Synchro không nhìn thấy, nên không tạo gì để giống hệt cảnh đó.
    const bin = path.join(H.tmp, "sudo-bin"), calls = path.join(H.tmp, "sudo.log");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "sudo"), `#!/bin/sh\necho "$*" >> "${calls}"\nsleep 0.2\n`, { mode: 0o755 });
    const PATH0 = process.env.PATH;
    process.env.PATH = `${bin}:${PATH0}`;
    process.env.SYNCHRO_ENGINE_USER = "engine";
    try {
      const d = path.join(H.HOME, "work", "sudo-user"), count = () => fs.readFileSync(calls, "utf8").split("\n").filter((l) => l.includes("mkdir")).length;
      await Promise.all([R.makeDir(d), R.makeDir(d)]);
      await R.makeDir(d);
      ok(count() === 1, `ba lần cần thư mục: sudo mkdir chạy ${count()} lần`);
      await R.removeDir(d);
      await R.makeDir(d);
      ok(count() === 2, "đã xóa thì tạo lại", count());
    } finally { process.env.PATH = PATH0; delete process.env.SYNCHRO_ENGINE_USER; }
  }

  console.log("8. Cả lượt qua subTurn: việc nền đợi chữ đầu của người dùng, số đo đủ để kiểm trên máy chủ");
  {
    const U = "user_fast", me = { id: U, email: "fast@synchro.test", email_verified: 1, status: "active" };
    await A.startLogin("claude", U, "oauth");
    await A.submitCode("claude", U, "MOCK-CLAUDE-OK");
    H.cfg({ startMs: 700 });
    const lines = [], real = console.log;
    console.log = (...a) => { lines.push(a.join(" ")); };
    const from = H.log().length;
    let word = 0;
    try {
      const ask = (o) => SUBS.subTurn({ user: me, model: "sub-claude/sonnet", system: "Một.\n\nHai.", ...o });
      const slot = await G.acquire({ uid: U, lane: "run", limit: 4, total: 8 });
      const user = G.withSlot(slot, () => ask({ conv: "c1", messages: [{ role: "user", content: "chào" }],
        onDelta: () => { word ||= Date.now(); } }));
      const helper = ask({ bg: true, job: "memory", messages: [{ role: "user", content: "việc nền" }] });
      const [r1, r2] = await Promise.all([user, helper]);
      const msgs = [{ role: "user", content: "chào" }, { role: "assistant", content: r1.json.text }, { role: "user", content: "tiếp" }];
      const r3 = await ask({ conv: "c1", messages: msgs, system: "Một.\n\nHai.\n\nBa." });
      real("  ", [r1, r2, r3].map((r) => r.status).join(" "));
    } finally { console.log = real; }
    const [mine, bg] = H.log().slice(from).filter((x) => x.ev === "start" && isTurn(x.a));
    ok(word && bg.at >= word && mine.at < word, "CLI của việc nền chỉ mở sau chữ đầu của lượt người dùng", { word, mine: mine?.at, bg: bg?.at });
    ok(bg.nice > mine.nice, "việc nền nhường CPU", { mine: mine.nice, bg: bg.nice });
    const t = lines.filter((l) => l.startsWith("[timing] claude ") && l.includes("chunks="));
    ok(t.length === 3 && t.every((l) => /tokIn=\d+ tokRead=\d+ tokWrite=\d+/.test(l)), "[timing] có số token đọc lại từ bộ đệm", t);
    ok(/resume=1.* sysNew=1 sysAt=\d+$/.test(t[2]), "[timing] nói hướng dẫn đổi mấy đoạn so với lượt trước, không kèm nội dung", t[2]);
  }
} catch (e) { ok(false, "bài thử chạy tới cuối", e.stack); }
await sleep(300);
fs.rmSync(H.tmp, { recursive: true, force: true, maxRetries: 5 });
console.log(`\n${n.pass} đạt, ${n.fail} lỗi`);
process.exit(n.fail ? 1 : 0);
