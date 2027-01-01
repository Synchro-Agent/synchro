// Lượt chat dừng chờ người dùng duyệt công cụ rồi chạy tiếp (khóa API), chạy thật chatExec với hãng và connector giả lập.
// Yêu cầu chạy tiếp không mang câu hỏi theo, nên từng mất ba việc làm sau lượt: artifact không vào trang Artifacts,
// bộ não không ghi nhận đoạn chat, bộ nhớ không học. Chat ẩn danh thì vẫn không giữ lại gì.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { loadTs } from "../lib/ts.mjs";
import { flakyVendor } from "../lib/flakyvendor.mjs";
import { startMock } from "../../tools/mock-providers.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 900));
};
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-resume-")));
// Dải cổng này không chứa cổng nào fetch từ chối gọi (6000: "bad port").
const PORT = 5800 + Math.floor(Math.random() * 190);
await startMock(PORT);
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "resume-test",
  SYNCHRO_MODEL_CHECK: "0", MCP_ALLOW_PRIVATE: "1", SYNCHRO_CLAUDE_POOL_MAX: "0",
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

// Connector tối thiểu, không cần đăng nhập: một công cụ ghi, mặc định hỏi trước khi chạy.
const made = [];
const TOOL = { name: "create_note", description: "Tạo ghi chú",
  inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } };
const mcp = http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const m = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
  if (q.method !== "POST") { a.writeHead(405); return a.end(); }
  if (m.id === undefined) { a.writeHead(202); return a.end(); }
  if (m.method === "tools/call") made.push(m.params.arguments.title);
  const result = m.method === "initialize"
    ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "Notes", version: "1" } }
    : m.method === "tools/list" ? { tools: [TOOL] } : { content: [{ type: "text", text: "Đã tạo ghi chú" }] };
  a.writeHead(200, { "content-type": "application/json" });
  a.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
});
await new Promise((y) => mcp.listen(0, "127.0.0.1", y));

const { runs: RN, authstore: AU, providers: PV, connectors: CN, artifactstore: ST, memory: MEM } =
  await loadTs(["runs", "authstore", "providers", "connectors", "artifactstore", "memory", "chatengine"]);
const V = await flakyVendor(`http://127.0.0.1:${PORT}`);
await PV.saveProvider({ id: "openai", key: "sk-mock-0123456789", baseUrl: `${V.base}/openai/v1` });
const u = AU.createUser({ email: "resume@synchro.test", name: "Re", verified: true });
const req = new Request("http://localhost:3200/api/connectors", { method: "POST" });
const cn = await CN.addConnector(req, u.id, { name: "Notes", url: `http://127.0.0.1:${mcp.address().port}/mcp` });
ok(cn.connector?.status === "ok", "connector giả lập đã nối", cn);

const db = new Database(path.join(process.env.DATA_DIR, "synchro.db"));
const queued = (conv) => db.prepare("SELECT snapshot FROM brain_queue WHERE conv = ?").get(conv)?.snapshot ?? "";
const PAGE = "<!doctype html><html><body><h1>Thực đơn</h1></body></html>";
const art = (id) => `Xong.\n\n<artifact identifier="${id}" type="html" title="Thực đơn">\n${PAGE}\n</artifact>`;
/** Model xin gọi công cụ ghi asks lần rồi trả lời kèm artifact; lời gọi rút bộ nhớ chạy nền được trả lời riêng. */
const script = (asks, id) => {
  V.reset();
  let n = 0;
  V.plan.side = (b) => {
    const all = JSON.stringify(b);
    return /trích xuất bộ nhớ/.test(all) && /quán chay/.test(all) ? { text: '["Mở quán chay"]' } : { text: "[]" };
  };
  V.plan.openai = Array.from({ length: 40 }, () => (b) => {
    if (n++ >= asks) return { text: art(id) };
    const name = (b.tools ?? []).map((t) => t.name ?? t.function?.name).find((x) => /create_note$/.test(x ?? ""));
    return name ? { tool: { name, input: { title: `${id}-${n}` } } } : { text: "không thấy công cụ" };
  });
};
const run = async (body) => {
  const id = RN.startRun(u, "chat", body, body.conv);
  for (let i = 0; i < 600 && RN.getRun(id, u.id).status === "running"; i++) await new Promise((y) => setTimeout(y, 50));
  const x = RN.getRun(id, u.id);
  return { http: x.http ?? (x.status === "done" ? 200 : 500), json: x.result ?? {} };
};
/** Gửi câu hỏi rồi cho phép mọi lần hỏi, yêu cầu chạy tiếp chỉ gồm những gì trình duyệt gửi. */
const turn = async (conv, more = {}) => {
  const base = { conv, async: true, ...more };
  let r = await run({ ...base, skills: true, feature: "chat", model: "openai/gpt-6.1-sol", noFast: true,
    messages: [{ role: "user", content: "Mình mở quán chay, làm thực đơn rồi ghi lại giúp" }] }), asks = 0;
  for (; r.json?.approval && asks < 5; asks++) {
    const decisions = Object.fromEntries(r.json.approval.calls.map((c) => [c.id, "allow"]));
    r = await run({ ...base, resume: r.json.approval.id, decisions });
  }
  return { ...r, asks };
};
const until = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); return f(); };
const remembers = () => MEM.listMemory(u.id).some((m) => /quán chay/.test(m.content));

try {
  console.log("1. Chat ẩn danh: duyệt xong không giữ lại gì");
  script(1, "kin");
  let r = await turn("71", { incognito: true });
  await new Promise((y) => setTimeout(y, 800));
  ok(r.asks === 1 && r.http === 200 && made.includes("kin-1"), "công cụ chạy sau khi duyệt", r);
  ok(!ST.getArtifactByIdent(u.id, "71", "kin") && !queued("71") && !remembers(), "không artifact, bộ não, bộ nhớ nào");
  console.log("2. Đoạn chat thường, một lần duyệt");
  script(1, "mot");
  r = await turn("72");
  ok(r.asks === 1 && r.http === 200 && made.includes("mot-1"), "công cụ chạy sau khi duyệt", r);
  ok(ST.getArtifactByIdent(u.id, "72", "mot")?.versions[0].content === PAGE, "artifact có ở trang Artifacts");
  ok(/quán chay/.test(queued("72")), "bộ não ghi nhận đoạn chat kèm câu hỏi", queued("72"));
  ok(await until(remembers), "bộ nhớ học từ câu hỏi", MEM.listMemory(u.id));
  console.log("3. Hai lần duyệt trong một lượt");
  script(2, "hai");
  r = await turn("73");
  ok(r.asks === 2 && r.http === 200 && made.includes("hai-2"), "cả hai lần đều chạy", r);
  ok(!!ST.getArtifactByIdent(u.id, "73", "hai") && /quán chay/.test(queued("73")), "artifact và bộ não vẫn đủ", queued("73"));
} catch (e) { ok(false, "lỗi bất ngờ", e.stack); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
