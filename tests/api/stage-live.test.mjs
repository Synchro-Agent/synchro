// Lúc model chưa viết chữ nào, người dùng phải thấy ngay lượt đang ở đâu: chuẩn bị, khởi động CLI, hãng đã nhận yêu
// cầu, model đang nghĩ (kèm số token hãng báo). Bản cũ im lặng tới giây thứ 8. Chạy lượt thật qua RunService và luồng
// SSE với Claude giả lập, và ba kiểu API với máy chủ hãng giả chờ thật; chỉ so thứ tự, không so mili giây. Tự chạy
// được.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (JSON.stringify(x) ?? "").slice(0, 900));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-stage-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "stage-test",
  SYNCHRO_MOCK_OFFLINE: "1" });
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of ["claude", "codex", "mock-cli-common.cjs"]) {
  fs.copyFileSync(path.join(process.cwd(), "tools", "mock-cli", f), path.join(BIN, f));
}
for (const f of ["claude", "codex"]) fs.chmodSync(path.join(BIN, f), 0o755);
// Trang đăng nhập của Codex giả lập: mã nào cũng đã được duyệt.
const gate = http.createServer((_q, s) => { s.setHeader("content-type", "application/json"); s.end('{"approved":true}'); });
await new Promise((y) => gate.listen(0, "127.0.0.1", y));
fs.writeFileSync(path.join(BIN, "mock-cli.json"),
  JSON.stringify({ base: `http://127.0.0.1:${gate.address().port}`, startMs: 900 }));

const { runs: Rn, "runs/service": SV, authstore: AU, "ai/subs": SUBS, "ai/cli_auth": A, "ai/cli_pool": PO,
  llmcall: L, "app/api/runs/[id]/route": RT } = await loadTs(
  ["runs", "runs/service", "authstore", "ai/subs", "ai/cli_auth", "ai/cli_pool", "llmcall",
    "app/api/runs/[id]/route"]);
const user = AU.createUser({ email: "stage@synchro.test", name: "S", verified: true });

/** Đọc luồng của lượt như trình duyệt: mọi khung, theo đúng thứ tự tới. */
async function watch(id, frames = [], stopAt = "done") {
  const u = `http://x/api/runs/${id}`;
  const res = SV.RunService.stream(id, new Request(u));
  const rd = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let buf = ""; ;) {
    const { value, done } = await rd.read();
    if (done) return frames;
    buf += value;
    for (let i; (i = buf.indexOf("\n\n")) >= 0;) {
      const f = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const e = /^event: (.*)$/m.exec(f)?.[1], d = /^data: (.*)$/m.exec(f)?.[1];
      if (e) frames.push({ e, at: Date.now(), d: d ? JSON.parse(d) : null });
      if (e === stopAt) { await rd.cancel(); return frames; }
    }
  }
}
const phases = (fr) => fr.filter((f) => f.e === "stage").map((f) => f.d.p).filter((p, i, a) => p !== a[i - 1]);
const textAt = (fr) => fr.findIndex((f) => /^(delta|snapshot)$/.test(f.e) && (f.d.t || f.d.text));

const lines = [], log = console.log, warn = console.warn;
console.log = (...a) => { const s = a.join(" "); if (/^\[(timing|otel)\]/.test(s)) lines.push(s); else log(...a); };
// Loại lượt "chat" được bài kiểm đóng vai (registerExec): dòng báo không nạp được chatengine thật là đúng.
console.warn = console.error = (...a) => { if (!/chatengine/.test(String(a[1] ?? a[0]))) warn(...a); };

try {
  await A.startLogin("claude", user.id, "oauth");
  await A.submitCode("claude", user.id, "MOCK-CLAUDE-OK");
  await A.status("claude", user.id, { fresh: true });

  console.log("1. Gói Claude: từng giai đoạn tới trước chữ đầu tiên");
  let wrote = 0, res = null;
  Rn.registerExec("chat", async () => {
    await sleep(800);
    const r = await SUBS.subTurn({ user, model: "sub-claude/haiku", system: "x", effort: "low",
      messages: [{ role: "user", content: "[mock:think] chào" }], onStage: Rn.stage,
      onDelta: (t) => { wrote ||= Date.now(); Rn.delta(t); } });
    res = r;
    return { http: r.status, json: { text: r.text ?? "" } };
  });
  const id = Rn.startRun(user, "chat", { messages: ["x"] }, null);
  const t0 = Date.now(), fr = await watch(id);
  const st = fr.filter((f) => f.e === "stage"), tx = textAt(fr);
  ok(phases(fr).join() === "prep,start,sent,think", "chuẩn bị, khởi động, đã nhận yêu cầu, đang nghĩ", phases(fr));
  ok(st.length > 0 && st.every((f) => fr.indexOf(f) < tx), "mọi giai đoạn tới trước chữ đầu, không tới sau",
    fr.map((f) => f.e));
  ok(tx > 0 && fr[tx].at - st[0]?.at > 1000, "người dùng biết lượt đang chạy từ lâu trước khi có chữ",
    { first: st[0]?.at - t0, text: fr[tx]?.at - t0 });
  const ns = st.filter((f) => f.d.p === "think").map((f) => f.d.n ?? 0);
  ok(ns.at(-1) >= 90 && ns.every((n, i) => !i || n >= ns[i - 1]), "số token suy nghĩ của hãng tăng dần", ns);
  ok(st.slice(1).every((f, i) => f.at - st[i].at >= 400), "các khung thưa, không dội", st.map((f) => f.at - t0));
  ok(!JSON.stringify(st).includes("chào") && st.every((f) => Object.keys(f.d).every((k) => /^(p|who|n)$/.test(k))),
    "khung chỉ có tên giai đoạn, tên hãng và con số", st.map((f) => f.d));
  ok(!Rn.getRun(id).events.length, "không giai đoạn nào bị lưu vào nhật ký lượt", Rn.getRun(id).events);
  const tok = Number(/first_token=(\d+)ms/.exec(lines.find((l) => l.startsWith("[timing] chat")) ?? "")?.[1]);
  ok(Math.abs(tok - (wrote - t0)) < 300, "mốc chữ đầu tiên vẫn là lúc có chữ thật, không phải lúc báo giai đoạn",
    { tok, wrote: wrote - t0 });
  ok(res.status === 200, "lượt xong bình thường", res);

  console.log("1b. Gói ChatGPT: app-server báo lượt đã bắt đầu thì đổi dòng trạng thái");
  await A.startLogin("codex", user.id);
  for (let i = 0; i < 40 && !(await A.status("codex", user.id, { fresh: true })).loggedIn; i++) await sleep(200);
  // Nghĩ 2 giây rồi mới viết: chữ tới cùng lúc với "đã nhận" thì dòng trạng thái không còn gì để báo.
  Rn.registerExec("chat", async () => {
    const r = await SUBS.subTurn({ user, model: "sub-codex/gpt-6-luna", system: "x", effort: "low", onStage: Rn.stage,
      messages: [{ role: "user", content: "[mock:slowcodex] chào" }], onDelta: Rn.delta });
    return { http: r.status, json: { text: r.text ?? "" } };
  });
  const fx = await watch(Rn.startRun(user, "chat", { messages: ["x"] }, null));
  ok(phases(fx).includes("sent") && fx.some((f) => f.d?.who === "ChatGPT") && fx.at(-1).d.http === 200,
    "ChatGPT đã nhận yêu cầu", fx);

  console.log("2. Mở lại trang giữa lúc chờ: thấy ngay giai đoạn hiện tại; đã có chữ thì không");
  Rn.registerExec("chat", async () => {
    Rn.stage({ p: "think", who: "Claude", n: 12 });
    await sleep(700);
    Rn.delta("Xin");
    await sleep(500);
    return { http: 200, json: { text: "Xin" } };
  });
  const id2 = Rn.startRun(user, "chat", { messages: ["x"] }, null);
  await sleep(300);
  ok(Rn.liveStage(id2)?.n === 12, "hỏi định kỳ cũng lấy được giai đoạn", Rn.liveStage(id2));
  const again = await watch(id2, [], "stage");
  ok(again.at(-1)?.d?.p === "think" && again.at(-1)?.d?.n === 12, "khung giai đoạn có ngay khi nối", again);
  await sleep(600);
  ok(!(await watch(id2)).some((f) => f.e === "stage"), "đã có chữ: không quay lại nói đang nghĩ");
  ok(Rn.liveStage(id2) === undefined, "lượt xong thì thôi");

  // Bộ slide đã viết xong được ghim trên màn hình suốt lượt: vẫn phải thấy model đang nghĩ tiếp.
  Rn.registerExec("chat", async () => {
    Rn.delta("Bộ slide");
    Rn.pinLive("Bộ slide");
    Rn.deltaStep();
    Rn.stage({ p: "think", who: "Claude", n: 40 });
    await sleep(800);
    return { http: 200, json: { text: "Bộ slide" } };
  });
  const id2b = Rn.startRun(user, "chat", { messages: ["x"] }, null);
  await sleep(300);
  const pinned = await watch(id2b, [], "stage");
  ok(pinned.some((f) => f.e === "snapshot" && f.d.text.includes("Bộ slide")) && pinned.at(-1)?.d?.n === 40,
    "phần đã ghim còn trên màn hình: mở lại trang vẫn thấy đang nghĩ", pinned);
  await watch(id2b);

  console.log("3. Công cụ đang chạy: không bị giai đoạn cũ đè lên");
  Rn.registerExec("chat", async () => {
    Rn.stage({ p: "start", who: "Claude" });
    Rn.progress("tool", "Đang tìm trên web");
    Rn.stage({ p: "sent", who: "Claude" });
    await sleep(500);
    Rn.stage({ p: "think", who: "Claude" });
    await sleep(100);
    return { http: 200, json: { text: "xong" } };
  });
  const f3 = await watch(Rn.startRun(user, "chat", { messages: ["x"] }, null));
  ok(phases(f3).filter((p) => p !== "prep").join() === "think", "tên công cụ giữ nguyên tới khi model nghĩ tiếp", phases(f3));

  console.log("4. Khóa API: ba kiểu luồng báo đã nhận yêu cầu và đang nghĩ trước chữ đầu");
  const say = (o) => `data: ${JSON.stringify(o)}\n\n`;
  const PLAN = {
    "/v1/messages": [
      { type: "message_start", message: { id: "m", role: "assistant", content: [], usage: {} } },
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "BÍ MẬT" } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Chào" } },
      { type: "content_block_stop", index: 1 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: {} }, { type: "message_stop" }],
    "/responses": [
      { type: "response.output_item.added", output_index: 0, item: { type: "reasoning", id: "r" } },
      { type: "response.output_text.delta", delta: "Chào" },
      { type: "response.completed", response: { status: "completed", output: [{ type: "message",
        content: [{ type: "output_text", text: "Chào" }] }], usage: {} } }],
    "/chat/completions": [
      { choices: [{ index: 0, delta: { reasoning_content: "BÍ MẬT" } }] },
      { choices: [{ index: 0, delta: { content: "Chào" } }] },
      { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }],
  };
  const srv = http.createServer(async (q, s) => {
    q.resume();
    s.writeHead(200, { "content-type": "text/event-stream" });
    s.flushHeaders();
    for (const o of PLAN[q.url]) {
      // Chờ thật trước khi nghĩ và trước khi viết, như hãng.
      if (/thinking"|reasoning|text_delta|output_text\.delta|"content":"/.test(JSON.stringify(o))) await sleep(600);
      s.write(say(o));
    }
    s.end("data: [DONE]\n\n");
  });
  await new Promise((y) => srv.listen(0, "127.0.0.1", y));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const msgs = [{ role: "user", content: "chào" }];
  const api = {
    anthropic: () => L.anthropicCall({ base, key: "k", model: "claude-sonnet-5-5", kind: "anthropic" },
      { max_tokens: 100, messages: msgs }, undefined, Rn.delta),
    responses: () => L.responsesCall({ base, key: "k", model: "gpt-6-luna" }, { input: msgs }, undefined, Rn.delta),
    chat: () => L.openaiCall({ base, key: "k", model: "deepseek-chat", kind: "deepseek" }, { messages: msgs },
      undefined, Rn.delta),
  };
  for (const [name, call] of Object.entries(api)) {
    Rn.registerExec("chat", async () => { await call(); return { http: 200, json: { text: "Chào" } }; });
    const f = await watch(Rn.startRun(user, "chat", { messages: ["x"] }, null));
    // Máy bận thì phần chuẩn bị có thể kéo dài đủ để cũng được nói ra.
    ok(phases(f).filter((p) => p !== "prep").join() === "sent,think" && f.findLastIndex((x) => x.e === "stage") < textAt(f),
      `${name}: đã gửi, đang nghĩ, rồi mới tới chữ`, f);
    ok(!JSON.stringify(f).includes("BÍ MẬT"), `${name}: không lộ nội dung suy nghĩ`);
  }
  srv.close();

  console.log("5. Route: chỉ gửi bước mới, nhận số đo của trình duyệt đúng chủ lượt");
  const ck = (u) => AU.createSession(u, new Request("http://x/"), "test").split(";")[0];
  const mine = ck(user), other = ck(AU.createUser({ email: "o@synchro.test", name: "O", verified: true }));
  const hit = (id, cookie, q = "", body) => RT[body ? "POST" : "GET"](new Request(`http://x/api/runs/${id}${q}`, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin: "http://x", host: "x", "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ id }) });
  Rn.registerExec("chat", async () => {
    for (const t of ["a", "b", "c"]) Rn.progress("tool", t);
    Rn.stage({ p: "think", who: "Claude" });
    await sleep(400);
    return { http: 200, json: { text: "xong" } };
  });
  const id5 = Rn.startRun(user, "chat", { messages: ["x"] }, null);
  await sleep(100);
  const all = await (await hit(id5, mine, "?json=1")).json();
  const some = await (await hit(id5, mine, "?json=1&after=2")).json();
  ok(all.run.events.length === 3 && some.run.events.map((e) => e.text).join() === "c", "after: chỉ bước chưa có",
    [all.run.events.length, some.run.events]);
  ok(some.live?.stage?.p === "think", "hỏi định kỳ kèm giai đoạn", some.live);
  const seen = { post: 12, paint: 900, note: "BÍ MẬT", text: "BÍ MẬT" };
  const r5 = await hit(id5, mine, "", { seen }), no = await hit(id5, other, "", { seen });
  const scr = lines.filter((l) => l.startsWith("[timing] screen"));
  ok(r5.status === 204 && no.status === 404 && scr.length === 1, "chủ lượt gửi được, người khác thì không",
    [r5.status, no.status, scr]);
  ok(/^\[timing\] screen turn=\S+ post=12 paint=900$/.test(scr[0] ?? ""), "một dòng, chỉ có mốc đã biết và số", scr);
  await watch(id5);
  await sleep(50);
  const turn = /turn=\S+/.exec(scr[0] ?? "")?.[0];
  ok(lines.some((l) => l.startsWith("[timing] chat") && l.includes(turn)), "ghép được với dòng của máy chủ", turn);

  console.log(`\n${pass} đạt, ${fail} lỗi`);
} finally {
  PO.dropAll();
  await sleep(100);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
