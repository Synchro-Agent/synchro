// Lịch sử gửi Claude bằng khóa API khi model vừa tìm web vừa gọi công cụ: nhắn thêm giữa chừng, câu trả lời chạm trần
// hay rỗng không còn làm hãng trả 400. Hãng giả lập áp đúng luật thật cho lần tìm web chưa có kết quả và tin nhắn rỗng.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-claudehist-"));
process.env.DATA_KEY = "claude-history-test";
const mods = await loadTs(["chat/tools", "runs", "authstore", "llmcall", "ai/claudehistory"]);
const { "chat/tools": T, runs: R, authstore: A, "ai/claudehistory": H } = mods;

/** Luật của hãng: lần tìm web dở dang chỉ được theo sau bởi tool_result; không tin nhắn rỗng, không kết thúc bằng nghĩ. */
function rule(b) {
  const ms = b.messages, results = new Set();
  for (const [i, m] of ms.entries()) {
    const c = m.content, last = i === ms.length - 1;
    if (!c?.length && !last) return `messages.${i}: all messages must have non-empty content`;
    if (!Array.isArray(c)) continue;
    if (c.some((x) => x.type === "text" && !x.text.trim())) return "messages: text content blocks must be non-empty";
    if (m.role !== "assistant") continue;
    if (!last && c.at(-1).type === "thinking") {
      return `messages.${i}: The final block in an assistant message cannot be \`thinking\`.`;
    }
    const later = ms.slice(i).flatMap((v) => (Array.isArray(v.content) ? v.content : []));
    for (const x of later) if (/^web.*_tool_result$/.test(x.type)) results.add(x.tool_use_id);
    const open = c.find((x) => x.type === "server_tool_use" && !results.has(x.id)), next = ms[i + 1];
    if (open && next && !(Array.isArray(next.content) && next.content.every((x) => x.type === "tool_result"))) {
      return `messages.${i}: \`web_search\` tool use with id \`${open.id}\` was found without a corresponding`
        + " `web_search_tool_result` block";
    }
  }
  return null;
}
const seen = [];
let plan = [], extra = () => null, refused = 0;
const srv = http.createServer(async (q, a) => {
  let raw = "";
  for await (const c of q) raw += c;
  const b = JSON.parse(raw || "{}"), bad = rule(b) ?? extra(b);
  seen.push(b);
  if (bad) {
    refused++;
    a.writeHead(400, { "content-type": "application/json" });
    return a.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: bad } }));
  }
  const s = plan.shift() ?? { blocks: [{ type: "text", text: "Đây là câu trả lời đầy đủ." }], stop: "end_turn" };
  a.writeHead(200, { "content-type": "text/event-stream" });
  const e = (type, d) => a.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  e("message_start", { message: { id: "m", role: "assistant", content: [], usage: { input_tokens: 5 } } });
  s.blocks.forEach((v, index) => {
    const tool = /tool_use$/.test(v.type), start = v.type === "text" ? { type: "text", text: "" } : v;
    e("content_block_start", { index, content_block: tool ? { ...v, input: {} } : start });
    if (v.type === "text") e("content_block_delta", { index, delta: { type: "text_delta", text: v.text } });
    if (tool) {
      e("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(v.input) } });
    }
    e("content_block_stop", { index });
  });
  e("message_delta", { delta: { stop_reason: s.stop }, usage: { output_tokens: 5 } });
  e("message_stop", {});
  a.end();
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));

const me = A.createUser({ email: "a@synchro.test", name: "A", verified: true });
const t = {
  kind: "anthropic", provider: "anthropic", base: `http://127.0.0.1:${srv.address().port}`, key: "k",
  model: "claude-opus-5-6",
};
const PLAN = { name: "update_plan", description: "p", input_schema: { type: "object" } };
let body;
R.registerExec("hist", async () => ({ http: 200, json: await body() }));
async function run(steps, typed) {
  seen.length = 0;
  refused = 0;
  plan = steps;
  let err = null;
  const x = { list: [], scripts: false, sess: null, uid: me.id, code: false, net: false, outs: [], trace: [] };
  body = async () => {
    try {
      const ad = T.anthropicAdapter(t, "s", "k", 1000, [PLAN]);
      return await T.toolLoop(ad, [{ role: "user", content: "việc" }], x, [], me.id, "anthropic/claude-opus-5-6");
    } catch (e) {
      err = e;
      return { error: e.message };
    }
  };
  const id = R.startRun(me, "hist", {}, null);
  if (typed) R.pushInbox(id, me.id, typed);
  for (let i = 0; i < 400 && R.getRun(id, me.id).status === "running"; i++) await new Promise((r) => setTimeout(r, 25));
  return { err, text: R.getRun(id, me.id).result?.text ?? "" };
}
const use = { type: "tool_use", id: "tu1", name: "update_plan", input: { items: [{ content: "A", status: "completed" }] } };
const web = { type: "server_tool_use", id: "srv1", name: "web_search", input: { query: "giá vàng" } };
const found = { type: "web_search_tool_result", tool_use_id: "srv1", content: [] };
const says = (text) => ({ blocks: [{ type: "text", text }], stop: "end_turn" });
const sent = () => JSON.stringify(seen.map((b) => b.messages));

console.log("nhắn thêm khi lần tìm web còn chờ");
{
  const r = await run([
    { blocks: [web, use], stop: "tool_use" },
    { blocks: [found, { type: "text", text: "Giá vàng hôm nay đã có." }], stop: "end_turn" },
  ], "thêm bảng so sánh");
  ok(!r.err && refused === 0, "không lần nào bị 400", r.err?.message ?? sent());
  ok(sent().includes("thêm bảng so sánh"), "tin nhắn thêm vẫn tới model", sent());
  ok(JSON.stringify(seen[1]?.messages).includes("srv1"), "lần tìm web được giữ để lấy kết quả", sent());
  ok(r.text.length > 0, "có câu trả lời", r);
}
console.log("câu trả lời dừng giữa lúc tìm");
{
  const cut = await run([{ blocks: [{ type: "text", text: "Để tìm." }, web], stop: "max_tokens" }, says("Xong phần tiếp.")]);
  ok(!cut.err && refused === 0, "chạm trần khi đang tìm: viết tiếp được", cut.err?.message ?? sent());
  const only = await run([{ blocks: [web], stop: "max_tokens" }]);
  ok(!only.err && refused === 0, "chỉ có lần tìm dở dang: tiếp tục được", only.err?.message ?? sent());
  const none = await run([{ blocks: [], stop: "max_tokens" }]);
  ok(!none.err && refused === 0, "câu trả lời rỗng không được gửi lại", none.err?.message ?? sent());
  const thought = await run([{ blocks: [{ type: "thinking", thinking: "abc", signature: "s" }], stop: "max_tokens" }]);
  ok(!thought.err && refused === 0, "mới chỉ nghĩ thì hết trần: tiếp tục được", thought.err?.message ?? sent());
}
console.log("hãng vẫn chê lịch sử");
{
  extra = (b) => (b.messages.length > 1 && JSON.stringify(b.messages).includes("srv1")
    ? "messages.1: `web_search` tool use with id `srv1` was found without a corresponding result" : null);
  const r = await run([{ blocks: [web, use], stop: "tool_use" }]);
  ok(!r.err && refused === 1, "gửi lại đúng một lần, không kèm lần tìm dở dang", { refused, err: r.err?.message });
  extra = () => null;
}
console.log("bản gửi");
{
  const asst = { role: "assistant", content: [{ type: "text", text: "a" }, web, use] };
  const res = { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "ok" }] };
  const fine = { messages: [{ role: "user", content: "q" }, asst, res] };
  ok(H.tidyHistory(fine) === fine, "lịch sử đúng luật giữ nguyên từng khối");
  const shot = { ...res, content: [...res.content, { type: "image", source: {} }] };
  const out = H.tidyHistory({ messages: [fine.messages[0], asst, shot] }).messages;
  ok(!JSON.stringify(out[1]).includes("srv1") && JSON.stringify(out[1]).includes("tu1"), "có ảnh kèm: bỏ lần tìm, giữ công cụ", out);
  const doneMs = { messages: [fine.messages[0], { role: "assistant", content: [web, found, { type: "text", text: "x" }] },
    { role: "user", content: "tiếp" }] };
  ok(H.tidyHistory(doneMs) === doneMs, "lần tìm đã có kết quả thì giữ");
}
srv.close();
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
