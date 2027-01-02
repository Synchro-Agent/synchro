// Lượt Levitate thật với đủ công cụ ngoài việc sửa mã: route /api/agent và /api/approve thật, khóa API giả và gói Claude
// chạy bằng CLI giả qua cầu nối MCP thật, một máy chủ connector nhỏ ghi lại lời gọi đã nhận. Bài thử nhìn đúng những gì
// trang nhìn (các dòng sự kiện) và những gì connector thật sự nhận.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { MOCK_KEYS } from "../../tools/mock-providers.mjs";
import { openServer, until } from "./codelab.mjs";
import { serveBridge } from "./fastcli.mjs";

export const API = "anthropic/claude-fable-5-1", PLAN = "sub-claude/sonnet";
const T = (name, description, props, hints) => ({ name, title: name.replace(/_/g, " "), description,
  inputSchema: { type: "object", properties: Object.fromEntries(props.map((p) => [p, { type: "string" }])),
    required: props.slice(0, 1) }, annotations: hints });
const TOOLS = [
  T("search_notes", "Tìm ghi chú.", ["query"], { readOnlyHint: true }),
  T("create_note", "Tạo ghi chú mới.", ["title", "body"], { readOnlyHint: false, destructiveHint: false }),
  T("send_note", "Gửi ghi chú cho người khác.", ["to", "body"], { readOnlyHint: false, destructiveHint: false }),
  T("delete_note", "Xóa ghi chú.", ["id"], { readOnlyHint: false, destructiveHint: true }),
];

/** Máy chủ connector: got là các lời gọi đã thật sự chạy. */
export async function noteServer() {
  const got = [];
  const srv = http.createServer(async (q, s) => {
    let b = "";
    for await (const c of q) b += c;
    const m = q.method === "POST" ? JSON.parse(b || "{}") : null;
    if (!m) { s.writeHead(405); return s.end(); }
    if (m.id === undefined) { s.writeHead(202); return s.end(); }
    const out = m.method === "initialize" ? { protocolVersion: "2025-11-25", capabilities: { tools: {} },
      serverInfo: { name: "notes", version: "1" } } : m.method === "tools/list" ? { tools: TOOLS } : null;
    if (m.method === "tools/call") got.push({ name: m.params.name, args: m.params.arguments });
    s.writeHead(200, { "content-type": "application/json" });
    s.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: out ?? { content: [{ type: "text",
      text: `KQ ${m.params?.name} ${JSON.stringify(m.params?.arguments ?? {})}` }] } }));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  srv.unref();
  return { url: `http://127.0.0.1:${srv.address().port}/mcp`, got };
}

/** Một câu trả lời kiểu Anthropic, nguyên khối hay chảy từng đoạn tùy yêu cầu. */
function speak(s, q, text) {
  const usage = { input_tokens: 10, output_tokens: 10 }, head = { id: "msg_lab", type: "message", role: "assistant",
    model: q.model, stop_reason: null, stop_sequence: null, usage };
  if (!q.stream) {
    s.writeHead(200, { "content-type": "application/json" });
    return s.end(JSON.stringify({ ...head, stop_reason: "end_turn", content: [{ type: "text", text }] }));
  }
  s.writeHead(200, { "content-type": "text/event-stream" });
  for (const e of [{ type: "message_start", message: { ...head, content: [] } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage },
    { type: "message_stop" }]) s.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  return s.end();
}

/** plan: false thì tài khoản chỉ có khóa API, không đăng nhập gói nào. shell: lệnh workspace chạy thật trong tmp. */
export async function openPowers({ more = [], relay, plan = true, shell = false } = {}) {
  process.env.MCP_ALLOW_PRIVATE = "1";
  const S = await openServer({ relay, real: shell, more: ["server/connectors", "server/mcpbridge",
    "server/convtrust", "server/brain", "ai/cli_auth", ...more] });
  const HOME = process.env.SYNCHRO_ENGINE_HOME, BIN = path.join(HOME, ".local", "bin");
  fs.mkdirSync(BIN, { recursive: true });
  for (const f of fs.readdirSync("tools/mock-cli")) {
    fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
    fs.chmodSync(path.join(BIN, f), 0o755);
  }
  fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: `http://127.0.0.1:${S.mock.address().port}` }));
  // Đứng giữa Synchro và hãng giả để bài thử đọc được đúng những gì model nhận (hướng dẫn, tin nhắn, công cụ).
  // say(yêu cầu): trả lời thay hãng giả bằng đúng chữ này (kế hoạch, bản vá của nhóm); không trả gì thì hãng giả đáp.
  const sent = [], lab = { say: null }, real = `http://127.0.0.1:${S.mock.address().port}`;
  const tap = http.createServer(async (q, s) => {
    let b = "";
    for await (const c of q) b += c;
    let body = null;
    try { sent.push(body = JSON.parse(b)); } catch { /* yêu cầu không có thân */ }
    const said = body?.messages && lab.say?.(body);
    if (typeof said === "string") return speak(s, body, said);
    const { host, connection, "content-length": len, ...h } = q.headers;
    const r = await fetch(real + q.url, { method: q.method, headers: h, body: b || undefined });
    s.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" });
    for await (const c of r.body ?? []) s.write(c);
    s.end();
  });
  await new Promise((r) => tap.listen(0, "127.0.0.1", r));
  tap.unref();
  await S.m["server/providers"].saveProvider({ id: "anthropic", key: MOCK_KEYS.anthropic,
    baseUrl: `http://127.0.0.1:${tap.address().port}/anthropic` });
  const A = S.m["ai/cli_auth"], env = A.engineEnv("claude", S.user.id);
  const cdir = env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME, ".claude"), tok = path.join(process.env.DATA_DIR, "engine-tokens");
  fs.mkdirSync(cdir, { recursive: true });
  fs.mkdirSync(tok, { recursive: true });
  if (plan) fs.writeFileSync(path.join(cdir, ".mock-login"), "1");
  if (plan) fs.writeFileSync(path.join(tok, `claude-${A.safeScope(S.user.id)}.login`), "1");
  const port = 5900 + Math.floor(Math.random() * 90);
  process.env.SYNCHRO_INTERNAL_URL = `http://127.0.0.1:${port}`;
  serveBridge(S.m["server/mcpbridge"], port);
  let n = 100;
  /** Chạy một lượt. from: "desktop" là gửi từ app Mac. on(e): trả lời thẻ ngay khi nó hiện (hàm nhận sự kiện, trả thân của /api/approve hoặc null). */
  const turn = async (o) => {
    const sid = o.sid ?? String(++n), evs = [], answers = [];
    const ctl = new AbortController();
    const res = await S.call("POST", "/api/agent", { system: "", perm: { mode: "ask", allow: [] }, node: { id: n, user: o.text },
      messages: [...(o.before ?? []), { role: "user", content: o.text }], model: o.model ?? API, ...o.body, sid }, ctl.signal,
      o.from);
    if (!res.ok) throw new Error(`POST /api/agent ${res.status}: ${await res.text()}`);
    const dec = new TextDecoder();
    // Lượt treo thì bài thử phải nói được đang kẹt ở đâu, không đứng im.
    const stuck = setTimeout(() => {
      console.log("  ! lượt chưa xong sau 45 giây, sự kiện cuối:", JSON.stringify(evs.at(-1)).slice(0, 300), answers);
      void S.call("DELETE", `/api/agent?sid=${sid}`);
    }, 45_000);
    let buf = "";
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const l of lines) {
        const raw = l.startsWith("data:") ? l.slice(5).trim() : l.trim();
        if (!raw.startsWith("{")) continue;
        const e = JSON.parse(raw);
        evs.push(e);
        const a = await o.on?.(e, sid);
        if (a) answers.push(await S.call("POST", "/api/approve", { id: e.id, ...a }).then(async (r) => ({ status: r.status, ...(await r.json()) })));
      }
    }
    clearTimeout(stuck);
    const of = (t) => evs.filter((e) => e.t === t);
    return { sid, evs, of, answers, text: of("text").map((e) => e.text).join(""),
      results: of("result"), stop: () => S.call("DELETE", `/api/agent?sid=${sid}`) };
  };
  const connect = async (srv, name = "Ghi chú") => {
    const r = await S.m["server/connectors"].addConnector(new Request("http://localhost/"), S.user.id, { name, url: srv.url });
    return r.connector;
  };
  return { ...S, turn, connect, sent, lab, until, conv: (sid) => `code-${sid}` };
}
/** "#tool" ép model giả (khóa API lẫn CLI) gọi đúng một công cụ. */
export const tool = (name, args = {}) => `Làm việc này #tool=${name} #args=${JSON.stringify(args)}`;
export function counter() {
  const n = { pass: 0, fail: 0 };
  const ok = (c, name, x = "") => {
    c ? n.pass++ : n.fail++;
    console.log(c ? "  ✓" : "  ✗", name, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1200));
  };
  return { ok, end: () => { console.log(`${n.pass} đạt, ${n.fail} lỗi`); process.exit(n.fail ? 1 : 0); } };
}
