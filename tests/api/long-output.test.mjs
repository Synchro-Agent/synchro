// Việc dài trên đường khóa API (Anthropic): lời gọi công cụ bị cắt vì chạm trần đầu ra không được chạy (model được dặn
// chia phần), bước chỉ có suy nghĩ rồi chạm trần được nhắc viết tiếp chứ không thành câu "Xong" rỗng, bộ lọc an toàn từ
// chối thì báo lỗi thật, lượt trình duyệt không sửa lịch sử (hãng tự lược kết quả cũ), lịch sử lệch chữ ký suy nghĩ thì
// gửi lại một lần với drop_block. Hãng giả lập chạy ngay trong bài thử, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { loadTs } from "../lib/ts.mjs";
import { startMockWs } from "../../tools/mock-workspace.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-longout-"));
// Bài 6 cần một công cụ chạy lâu thật: run_code đi qua workspace giả lập (tools/mock-workspace.mjs, chạy python3 bằng
// tiến trình thường), không qua CODE_RUN=local vì sandbox-exec chỉ có trên macOS, máy CI Linux sẽ báo lỗi ngay.
const WS_SECRET = "long-output-test-workspace-secret-0123456789";
// Bài này không dùng trình duyệt: không tìm Chrome của máy.
process.env.MOCK_BROWSER = "fake";
const wsSrv = await startMockWs(0, path.join(tmp, "ws"), WS_SECRET);
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), DATA_KEY: "long-output-test", CODE_RUN: "workspace",
  WS_AGENT_URL: `http://127.0.0.1:${wsSrv.address().port}`, WS_AGENT_SECRET: WS_SECRET,
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const mods = await loadTs(["chat/tools", "runs", "authstore", "usage"]);
const { "chat/tools": T, runs: RN, authstore: AS, usage: US } = mods;

// ---- Hãng giả lập: mỗi bài đặt kịch bản (hàm nhận thân yêu cầu, trả thông điệp), ghi lại yêu cầu đã nhận. Trả SSE như
// API thật; tool_use.raw là chuỗi JSON đúng như model đã viết (có thể dở dang khi chạm trần).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let script = () => ({ content: [{ type: "text", text: "?" }], stop_reason: "end_turn" });
let oscript = () => ({ choices: [{ message: { role: "assistant", content: "?" }, finish_reason: "stop" }] });
const seen = [];
const sse = (a, msg) => {
  a.writeHead(200, { "content-type": "text/event-stream" });
  const ev = (type, d) => a.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  const usage = { input_tokens: 9 };
  ev("message_start", { message: { id: "msg_t", type: "message", role: "assistant", model: "m", content: [], usage } });
  msg.content.forEach((b, index) => {
    const start = b.type === "text" ? { type: "text", text: "" } : b.type === "tool_use" ? { ...b, input: {} } : b;
    delete start.raw;
    ev("content_block_start", { index, content_block: start });
    if (b.type === "text") ev("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
    if (b.type === "tool_use") {
      const partial_json = b.raw ?? JSON.stringify(b.input);
      ev("content_block_delta", { index, delta: { type: "input_json_delta", partial_json } });
    }
    ev("content_block_stop", { index });
  });
  const delta = { stop_reason: msg.stop_reason, stop_details: msg.stop_details ?? null };
  ev("message_delta", { delta, usage: { output_tokens: msg.out ?? 20 } });
  ev("message_stop", {});
  a.end();
};
const srv = http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  seen.push({ body, beta: q.headers["anthropic-beta"] ?? "" });
  // Chat Completions (hãng tương thích OpenAI): trả JSON một cục (lượt không có ai theo dõi luồng).
  if (q.url.endsWith("/chat/completions")) {
    a.writeHead(200, { "content-type": "application/json" });
    return a.end(JSON.stringify(oscript(body)));
  }
  const msg = script(body);
  if (!msg.status) return sse(a, msg);
  a.writeHead(msg.status, { "content-type": "application/json" });
  a.end(JSON.stringify(msg.json));
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const target = (model = "claude-opus-5-5") => ({ kind: "anthropic", provider: "anthropic", base, key: "k", model });
const exec = (more = {}) => ({
  list: [], scripts: false, sess: null, uid: "u_long", code: true, net: false, outs: [], trace: [], ...more,
});
const PLAN = { name: "update_plan", description: "plan", input_schema: { type: "object" } };
const RUN = { name: "run_code", description: "run", input_schema: { type: "object" } };
const OPUS = "claude-opus-5-5";
const run = (ad, text, x = exec()) => T.toolLoop(ad, [{ role: "user", content: text }], x, [], "u_long", OPUS);
const resultsOf = (b) => {
  const last = b.messages[b.messages.length - 1];
  return Array.isArray(last?.content) ? last.content.filter((x) => x.type === "tool_result") : [];
};

try {
  console.log("1. Lời gọi run_code bị cắt vì chạm trần đầu ra: không chạy, dặn model chia phần");
  {
    seen.length = 0;
    script = (b) => {
      const r = resultsOf(b);
      if (!r.length) {
        const use = { type: "tool_use", id: "toolu_cut", name: "run_code", raw: '{"language":"python","code":"open(' };
        return { content: [{ type: "text", text: "Mình dựng PDF." }, use], stop_reason: "max_tokens", out: 64000 };
      }
      const said = `Đã chia phần. [${r[0].is_error}|${String(r[0].content).slice(0, 60)}]`;
      return { content: [{ type: "text", text: said }], stop_reason: "end_turn" };
    };
    const x = exec();
    const out = await run(T.anthropicAdapter(target(), "sys", "skills", 1500, [RUN]), "Làm báo cáo PDF dài", x);
    const res = resultsOf(seen[1]?.body ?? { messages: [] })[0];
    ok(res?.is_error === true && /KHÔNG được chạy/.test(res.content) && /40 KB/.test(res.content),
      "kết quả gửi model: lỗi, công cụ không chạy, chia mỗi lần dưới 40 KB", res);
    ok(!x.outs.length && x.trace.every((t) => t.status === "error") && !(x.effects ?? []).length,
      "code không chạy (không có tệp, dấu vết là lỗi, không tính là việc có tác dụng)",
      { outs: x.outs, trace: x.trace, effects: x.effects });
    ok(/Đã chia phần/.test(out.text) && seen.length === 2, "lượt làm tiếp tới khi model trả lời", out.text);
    ok(seen.every((s) => s.body.stream === true), "luôn truyền luồng (trần đầu ra lớn không chờ một cục)");
  }

  console.log("2. Chỉ suy nghĩ rồi chạm trần: nhắc viết tiếp, không giao câu trả lời rỗng");
  {
    seen.length = 0;
    script = (b) => {
      const again = JSON.stringify(b.messages).includes("bị cắt vì chạm giới hạn độ dài");
      return again
        ? { content: [{ type: "text", text: "Phần trả lời thật." }], stop_reason: "end_turn" }
        : { content: [{ type: "thinking", thinking: "", signature: "sig" }], stop_reason: "max_tokens", out: 64000 };
    };
    const out = await run(T.anthropicAdapter(target(), "sys", "skills", 1500, [PLAN]), "Tra cứu");
    ok(out.text === "Phần trả lời thật." && seen.length === 2, "lần hai có câu trả lời thật",
      { text: out.text, n: seen.length });
    // Hãng từ chối (400) tin nhắn của model kết thúc bằng khối nghĩ: bước chỉ có nghĩ thì không gửi lại.
    const sent = seen[1].body.messages, ends = sent.filter((m) => m.role === "assistant").map((m) => m.content.at(-1));
    ok(!ends.some((b) => /thinking$/.test(b.type)) && JSON.stringify(sent[0]).includes("Tra cứu"),
      "gửi lại đủ câu hỏi, không tin nhắn nào của model kết thúc bằng khối nghĩ", sent);
  }

  console.log("3. Bộ lọc an toàn của hãng từ chối: lỗi thật (Tự động chuyển model), không \"Xong\" rỗng");
  {
    const stop_details = { type: "refusal", category: "cyber", explanation: "x" };
    script = () => ({ content: [], stop_reason: "refusal", stop_details });
    let err = null;
    try { await run(T.anthropicAdapter(target(), "sys", "skills", 1500, [PLAN]), "a"); }
    catch (e) { err = e; }
    ok(err && err.status === 502 && /từ chối/.test(err.message) && /cyber/.test(err.message),
      "HttpErr 502 nêu lý do", err?.message ?? "không lỗi");
  }

  console.log("4. Lượt trình duyệt với Claude: không sửa lịch sử, hãng tự lược kết quả cũ");
  {
    const loop = async (model) => {
      seen.length = 0;
      let n = 0;
      script = () => {
        if (++n > 4) return { content: [{ type: "text", text: "Xong việc trên trang." }], stop_reason: "end_turn" };
        const input = { items: [{ content: `b${n}`, status: "pending" }] };
        const think = { type: "thinking", thinking: "", signature: `s${n}` };
        const use = { type: "tool_use", id: `toolu_${n}`, name: "update_plan", input };
        return { content: [think, use], stop_reason: "tool_use" };
      };
      // heavy: kết quả "nặng" (ảnh chụp) cũ mà cách cũ thay bằng một dòng ngắn khi lượt dài ra.
      const x = exec({ browse: true });
      x.heavy = [];
      const ad = T.anthropicAdapter(target(model), "sys", "skills", 1500, [PLAN], undefined, -1, undefined,
        { browse: true });
      const orig = ad.results;
      ad.results = (calls, res) => { x.heavy.push(...calls.map((c) => c.id)); return orig(calls, res); };
      await T.toolLoop(ad, [{ role: "user", content: "làm trên trang" }], x, [], "u_long", model);
      // Thân yêu cầu sau mỗi bước phải bắt đầu đúng bằng toàn bộ tin nhắn của yêu cầu trước (chỉ nối thêm). Dấu
      // cache_control được dời theo tin cuối: hãng không tính là sửa lịch sử, nên bỏ ra trước khi so. Chuỗi và mảng
      // một khối chữ là cùng một nội dung với hãng (dấu bộ đệm đổi chuỗi thành mảng ở tin cuối).
      const norm = (m) => (typeof m.content === "string" ? { ...m, content: [{ type: "text", text: m.content }] } : m);
      const flat = (ms) => ms.map((m) => JSON.stringify(norm(m), (k, v) => (k === "cache_control" ? undefined : v)));
      const prefixKept = seen.length > 2 && seen.slice(1).every((s, k) => {
        const before = flat(seen[k].body.messages);
        return flat(s.body.messages).slice(0, before.length).join("\n") === before.join("\n");
      });
      return { prefixKept, bodies: seen.map((s) => s.body), betas: seen.map((s) => s.beta) };
    };
    const c = await loop(OPUS);
    ok(c.prefixKept, "tin nhắn trước giữ nguyên từng byte qua các bước (chữ ký suy nghĩ còn khớp)");
    ok(c.bodies.every((b) => b.context_management?.edits?.[0]?.type === "clear_tool_uses_20250919")
      && c.betas.every((x) => x.includes("context-management-2025-06-27")), "gửi context_management kèm beta",
    { cm: c.bodies[0].context_management, beta: c.betas[0] });
    const o = await loop("kimi-k2");
    const pruned = JSON.stringify(o.bodies.at(-1).messages).includes("Đã lược kết quả cũ");
    ok(!o.bodies.some((b) => b.context_management) && pruned,
      "hãng khác dùng định dạng Anthropic: vẫn lược ở phía Synchro như cũ, không gửi tham số lạ");
  }

  console.log("5. Lịch sử lệch chữ ký suy nghĩ: gửi lại một lần với drop_block");
  {
    seen.length = 0;
    const message = "messages.3.content.0: Invalid `signature` in `thinking` block. The block is bound to a different"
      + " conversation.";
    script = (b) => (b.thinking?.block_binding
      ? { content: [{ type: "text", text: "Vẫn trả lời được." }], stop_reason: "end_turn" }
      : { status: 400, json: { type: "error", error: { type: "invalid_request_error", message } } });
    const out = await run(T.anthropicAdapter(target(), "sys", "skills", 1500, [PLAN], "high"), "a");
    ok(out.text === "Vẫn trả lời được." && seen.length === 2, "lượt không hỏng", out.text);
    ok(seen[1].body.thinking?.block_binding?.prefix_mismatch_behavior === "drop_block"
      && seen[1].beta.includes("thinking-binding-controls-2026-08-01"), "lần gửi lại có drop_block và beta",
    { thinking: seen[1].body.thinking, beta: seen[1].beta });
  }
  console.log("6. Nhắn thêm khi công cụ đang chạy lâu: báo ngay là đã nhận, model đọc tin ngay sau công cụ");
  {
    seen.length = 0;
    script = (b) => {
      if (!resultsOf(b).length) {
        const code = "import time\ntime.sleep(2)\nprint('xong')";
        const use = { type: "tool_use", id: "toolu_slow", name: "run_code", input: { language: "python", code } };
        return { content: [use], stop_reason: "tool_use" };
      }
      return { content: [{ type: "text", text: "Đã thêm phần so sánh." }], stop_reason: "end_turn" };
    };
    const u = AS.createUser({ email: `lo${Date.now()}@synchro.test`, name: "LO", verified: true });
    RN.registerExec("longtool", async () => {
      const out = await run(T.anthropicAdapter(target(), "sys", "skills", 1500, [RUN]), "Làm báo cáo");
      return { http: 200, json: { text: out.text } };
    });
    const id = RN.startRun(u, "longtool", {}, "c-long");
    await sleep(700);
    const pushed = RN.pushInbox(id, u.id, "Thêm phần so sánh giá");
    for (let i = 0; i < 100 && RN.getRun(id, u.id).status === "running"; i++) await sleep(100);
    const r = RN.getRun(id, u.id);
    const evs = JSON.stringify(r.events ?? r);
    ok(pushed && evs.includes(T.STEER_WAIT_NOTE), "nhật ký báo ngay: tin đã tới, model đọc khi công cụ xong", evs);
    const sent = JSON.stringify(seen[1]?.body.messages.at(-1) ?? {});
    // Kết quả công cụ phải là lần chạy thành công (in "xong"), không phải lỗi của nơi chạy code.
    ok(sent.includes("<user_followup>") && sent.includes("Thêm phần so sánh giá") && /xong/.test(sent)
      && !sent.includes('"is_error":true'),
      "bước kế tiếp gửi model kết quả công cụ kèm tin nhắn thêm (công cụ không bị ngắt)", sent);
  }

  console.log("7. Chat Completions chạm trần (finish_reason length): nhắc viết tiếp như max_tokens của Anthropic");
  {
    seen.length = 0;
    oscript = (b) => {
      const again = JSON.stringify(b.messages).includes("bị cắt vì chạm giới hạn độ dài");
      const content = again ? "phần sau." : "Báo cáo phần đầu,";
      return { choices: [{ message: { role: "assistant", content }, finish_reason: again ? "stop" : "length" }] };
    };
    const ot = { kind: "openai", provider: "deepseek", base, key: "k", model: "deepseek-chat" };
    const out = await T.toolLoop(T.openaiAdapter(ot, "sys", 1500, [PLAN]), [{ role: "user", content: "Viết dài" }],
      exec(), [], "u_long", "deepseek-chat");
    ok(out.text === "Báo cáo phần đầu, phần sau." && seen.length === 2, "lần hai viết tiếp, câu trả lời có cả hai phần",
      { text: out.text, n: seen.length });
  }

  console.log("8. Hết hạn mức chi phí API giữa lượt dài: dừng ở bước kế tiếp, không chạy tới hết số bước");
  {
    seen.length = 0;
    let n = 0;
    script = () => {
      n++;
      const use = { type: "tool_use", id: `toolu_p${n}`, name: "update_plan", input: { items: [] } };
      return { content: [use], stop_reason: "tool_use", out: 5000 };
    };
    const u = AS.createUser({ email: `cap${Date.now()}@synchro.test`, name: "CAP", verified: true });
    US.setOverride(u.id, { session: 0.000001, weekly: null });
    const ad = T.anthropicAdapter(target(), "sys", "skills", 1500, [PLAN]);
    const out = await US.withUsage(u.id, "chat", () =>
      T.toolLoop(ad, [{ role: "user", content: "tra cứu dài" }], exec({ uid: u.id }), [], u.id, OPUS));
    ok(seen.length === 1 && /dừng việc này giữa chừng/.test(out.text) && /giới hạn/.test(out.text),
      "chỉ một bước được gọi, lời báo nêu hạn mức", { n: seen.length, text: out.text });
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
} finally { srv.close(); wsSrv.close(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
