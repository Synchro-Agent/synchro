// Nhà cung cấp AI giả (giao thức OpenAI) trên loopback cho các kiểm thử tính năng AI của Prism: trả danh sách model và
// câu trả lời cố định theo việc mà mã upstream nhờ (nhận ra từ lời hệ thống upstream soạn), ghi lại mọi lần bị gọi.
// Khóa đúng duy nhất là KEY; khóa khác nhận 401 như nhà cung cấp thật.
import http from "node:http";

export const KEY = "sk-fixture-0123456789abcdef";
export const MODELS = ["fixture-large", "fixture-small"];
export const SUGGESTION = "chạy lại toàn bộ kiểm thử";
export const THOUGHT_VI = "Tôi đọc lại yêu cầu trước khi sửa.\n\nTôi chọn cách thay đổi nhỏ nhất, rồi chạy kiểm thử "
  + "để chắc phần còn lại vẫn đúng.";
export const ENHANCED = "Sửa lỗi ở trang đăng nhập:\n\n1. Tìm nguyên nhân nút Gửi không phản hồi.\n"
  + "2. Sửa trong src/login.ts, giữ nguyên giao diện.\n3. Chạy npm test và báo kết quả.";

/** Việc được nhờ: suggest, enhance, thought, hay ping (thử kết nối). */
function kindOf(messages) {
  const all = messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  if (all.includes("SUGGESTION MODE")) return "suggest";
  if (all.includes("<raw_prompt>")) return "enhance";
  return all.includes("<thought_source>") ? "thought" : "ping";
}
const REPLY = { suggest: SUGGESTION, enhance: ENHANCED, thought: THOUGHT_VI, ping: "OK" };

/** Mở máy chủ giả ở cổng port (0: cổng trống). calls: {kind, model, auth, body} theo thứ tự. */
export async function fixtureLlm(port = 0) {
  const calls = [];
  const srv = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const json = (code, v) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(v));
    };
    const auth = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (auth !== KEY) { calls.push({ kind: "denied", auth }); return json(401, { error: { message: "bad key" } }); }
    if (req.url.endsWith("/models")) {
      calls.push({ kind: "models", auth });
      return json(200, { object: "list", data: MODELS.map((id) => ({ id, object: "model" })) });
    }
    if (!req.url.endsWith("/chat/completions")) return json(404, { error: { message: "no route" } });
    const body = JSON.parse(raw), kind = kindOf(body.messages ?? []), text = REPLY[kind];
    calls.push({ kind, model: body.model, auth, body });
    if (!body.stream) {
      return json(200, { id: "x", object: "chat.completion", model: body.model, choices: [{ index: 0,
        message: { role: "assistant", content: text }, finish_reason: "stop" }] });
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (delta, fin = null) => res.write(`data: ${JSON.stringify({ id: "x",
      object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta, finish_reason: fin }] })}\n\n`);
    for (const w of text.match(/\s*\S+/g)) chunk({ content: w });
    chunk({}, "stop");
    res.end("data: [DONE]\n\n");
  });
  await new Promise((ok, no) => { srv.once("error", no); srv.listen(port, "127.0.0.1", ok); });
  return { port: srv.address().port, calls, base: `http://127.0.0.1:${srv.address().port}/v1`,
    stop: () => new Promise((ok) => { srv.closeAllConnections(); srv.close(ok); }) };
}
