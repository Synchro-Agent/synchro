// Hãng giả lập có kịch bản cho từng lời gọi model: trả lời, gọi công cụ, rớt kết nối trước hoặc giữa luồng chữ, trả mã
// lỗi, trả lời rỗng. Danh sách model đi thẳng tới tools/mock-providers.mjs. Dùng cho bài thử chạy trong tiến trình.
import http from "node:http";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const body = async (q) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  return Buffer.concat(chunks);
};
/** Viết một bước theo SSE của từng kiểu API. cut: đứt kết nối sau khi đã gửi chữ (và nửa tham số công cụ). */
async function stream(a, kind, s) {
  a.writeHead(200, { "content-type": "text/event-stream" });
  const ev = (d, name) => a.write(`${name ? `event: ${name}\n` : ""}data: ${JSON.stringify(d)}\n\n`);
  const id = `id_${Math.random().toString(36).slice(2, 10)}`, t = s.tool;
  const args = t ? JSON.stringify(t.input ?? {}) : "";
  const die = async () => { await sleep(60); a.destroy(); };
  if (kind === "messages") {
    const e = (type, d) => ev({ type, ...d }, type);
    e("message_start", { message: { id, role: "assistant", content: [], usage: { input_tokens: 5 } } });
    let index = 0;
    if (s.text) {
      e("content_block_start", { index, content_block: { type: "text", text: "" } });
      e("content_block_delta", { index, delta: { type: "text_delta", text: s.text } });
      if (s.cut && !t) return die();
      e("content_block_stop", { index: index++ });
    }
    if (t) {
      e("content_block_start", { index, content_block: { type: "tool_use", id, name: t.name, input: {} } });
      const partial_json = s.cut ? args.slice(0, 8) : args;
      e("content_block_delta", { index, delta: { type: "input_json_delta", partial_json } });
      if (s.cut) return die();
      e("content_block_stop", { index });
    }
    const stop_reason = s.refuse ? "refusal" : t ? "tool_use" : "end_turn";
    const stop_details = s.refuse ? { category: "cyber", explanation: "blocked" } : null;
    e("message_delta", { delta: { stop_reason, stop_details }, usage: { output_tokens: 5 } });
    e("message_stop", {});
  } else if (kind === "responses") {
    if (s.text) ev({ type: "response.output_text.delta", delta: s.text });
    if (s.cut) return die();
    const output = [
      ...(s.text ? [{ type: "message", role: "assistant", content: [{ type: "output_text", text: s.text }] }] : []),
      ...(s.refuse ? [{ type: "message", role: "assistant", content: [{ type: "refusal", refusal: "blocked" }] }] : []),
      ...(t ? [{ type: "function_call", call_id: id, name: t.name, arguments: args }] : []),
    ];
    ev({ type: "response.completed", response: { id, status: "completed", output, usage: {} } });
  } else {
    const c = (delta, finish_reason = null) => ev({ id, choices: [{ index: 0, delta, finish_reason }] });
    if (s.text) c({ content: s.text });
    if (s.cut) return die();
    if (t) c({ tool_calls: [{ index: 0, id, type: "function", function: { name: t.name, arguments: args } }] });
    c({}, s.refuse ? "content_filter" : t ? "tool_calls" : "stop");
    a.write("data: [DONE]\n\n");
  }
  a.end();
}
/**
 * plan: { anthropic: [...], openai: [...], google: [...] } — mỗi phần tử là một bước ({ text, tool, drop, cut, wait,
 * status, json, refuse }) hay hàm (thân yêu cầu) → bước; hết danh sách thì trả { text: "Xong." }.
 * plan.side: hàm (thân yêu cầu) → bước cho việc nền sau lượt; không có thì việc nền nhận "Xong.".
 * seen: yêu cầu đã nhận.
 */
export async function flakyVendor(upstream) {
  const plan = {}, seen = [];
  const srv = http.createServer(async (q, a) => {
    const raw = await body(q), vendor = q.url.split("/")[1];
    const kind = /\/messages$/.test(q.url) ? "messages" : /\/responses$/.test(q.url) ? "responses"
      : /\/chat\/completions$/.test(q.url) ? "chat" : null;
    if (!kind) {
      const headers = { ...q.headers };
      for (const k of ["host", "content-length", "connection"]) delete headers[k];
      const r = await fetch(`${upstream}${q.url}`, { method: q.method, body: raw.length ? raw : undefined, headers });
      a.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" });
      return a.end(await r.text());
    }
    const b = JSON.parse(raw.toString("utf8"));
    // Việc nền sau lượt (rút bộ nhớ, bộ não) cũng gọi model nhưng không kèm công cụ: không được ăn mất bước
    // của kịch bản.
    const main = !!b.tools?.length;
    if (main) seen.push({ vendor, body: b });
    const next = (main ? (plan[vendor] ??= []).shift() : plan.side?.(b)) ?? { text: "Xong." };
    const s = typeof next === "function" ? await next(b) : next;
    if (s.wait) await sleep(s.wait);
    if (s.drop) return q.socket.destroy();
    if (s.status) {
      a.writeHead(s.status, { "content-type": "application/json" });
      return a.end(JSON.stringify(s.json ?? { error: { message: "overloaded" } }));
    }
    if (b.stream) return stream(a, kind, s);
    a.writeHead(200, { "content-type": "application/json" });
    // Synchro Code gọi Claude không qua luồng SSE.
    if (main && kind === "messages") {
      const { name, input = {} } = s.tool ?? {}, id = `id_${seen.length}`;
      const use = name && { type: "tool_use", id, name, input };
      const content = [...(s.text ? [{ type: "text", text: s.text }] : []), ...(use ? [use] : [])];
      return a.end(JSON.stringify({ type: "message", role: "assistant", content, usage: {},
        stop_reason: use ? "tool_use" : "end_turn" }));
    }
    if (kind === "responses") {
      const content = [{ type: "output_text", text: s.text ?? "" }];
      return a.end(JSON.stringify({ status: "completed", output: [{ type: "message", role: "assistant", content }] }));
    }
    const message = { role: "assistant", content: s.text ?? "" };
    a.end(JSON.stringify({ choices: [{ message, finish_reason: "stop" }] }));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  srv.unref();
  return { base: `http://127.0.0.1:${srv.address().port}`, plan, seen, reset: () => {
    for (const k of Object.keys(plan)) delete plan[k];
    seen.length = 0;
  } };
}
