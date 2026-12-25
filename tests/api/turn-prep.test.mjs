// Phần chuẩn bị trước khi model chạy: các bước không cần nhau (máy Mac, bộ nhớ) chạy chồng lên nhau, và chỉ chạy một
// lần cho cả lượt dù model đầu hỏng phải đổi model; model sau nhận đúng lời nhắc như khi nó được gọi ngay từ đầu. Chạy
// thật chatPost với hãng giả lập; mỗi bước bị làm chậm vài trăm ms để thấy thứ tự. Không cần máy chủ.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { flakyVendor } from "../lib/flakyvendor.mjs";
import { startMock } from "../../tools/mock-providers.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1200));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = await startMock(0), base = `http://127.0.0.1:${srv.address().port}`;
// Mạng chậm: hỏi máy Mac của người dùng và embedding của bộ nhớ đều mất 1 giây (đủ dài để máy chạy bài thử đang bận
// vẫn thấy rõ thứ tự). Ghi lại từng khoảng.
const wait = { mac: 1000, embed: 1000 };
const spans = [], fetch0 = globalThis.fetch;
const slow = async (name, f) => {
  const s = { name, from: Date.now(), to: Infinity };
  spans.push(s);
  try { await sleep(wait[name]); return await f(); } finally { s.to = Date.now(); }
};
const ws = http.createServer((q, a) => {
  const send = () => a.end(JSON.stringify({ devices: [] }));
  if (q.url === "/desktop") void slow("mac", send);
  else send();
});
await new Promise((r) => { ws.listen(0, "127.0.0.1", r).unref(); });
Object.assign(process.env, {
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "synchro-prep-")), DATA_KEY: "prep-test", SYNCHRO_MODEL_CHECK: "0",
  WS_AGENT_URL: `http://127.0.0.1:${ws.address().port}`, SYNCHRO_LLM_RERANK: "0",
  WS_AGENT_SECRET: "turn-prep-test-workspace-secret-0123456789",
  DESKTOP_SECRET: "turn-prep-test-desktop-secret-0123456789",
  SYNCHRO_RECALL_BUDGET_MS: "6000", SYNCHRO_MOCK_OFFLINE: "1",
});
globalThis.fetch = (u, o) => {
  const url = String(u?.url ?? u);
  if (url.endsWith("/embeddings")) return slow("embed", () => fetch0(u, o));
  return fetch0(u, o);
};
const M = await loadTs(["chatengine", "authstore", "providers", "runs", "brain", "vecstore"]);
const { chatengine: CE, authstore: AU, providers: PV, runs: RN, brain: B, vecstore: V } = M;
const vendor = await flakyVendor(base);
const PATHS = { anthropic: "/anthropic", openai: "/openai/v1", google: "/google/v1beta/openai" };
for (const [id, p] of Object.entries(PATHS)) {
  await PV.saveProvider({ id, key: "sk-mock-0123456789", baseUrl: vendor.base + p });
}
const lines = [], log0 = console.log;
console.log = (...a) => {
  const s = a.join(" ");
  if (/^\[(timing|design)\]/.test(s)) lines.push(s);
  else log0(...a);
};
const u = AU.createUser({ email: "prep@synchro.test", name: "Prep", verified: true });
B.saveNote(u, "Mua xe", { body: "Đang tính mua một chiếc ô tô điện cho cả nhà, ưu tiên đi được xa." });
B.warmRecall(u.id);
await V.drainEmbedQueue();
void CE;
const run = async (o) => {
  spans.length = lines.length = 0;
  const body = { skills: true, messages: [{ role: "user", content: o.text }], ...o, text: undefined };
  const id = RN.startRun(u, "chat", body, null);
  for (let i = 0; i < 900 && RN.getRun(id, u.id).status === "running"; i++) await sleep(50);
  const r = RN.getRun(id, u.id);
  return { status: r.status, j: r.result ?? {}, ev: r.events };
};
const of = (n) => spans.filter((s) => s.name === n);
// Giờ hiện tại đổi theo phút, mã khối đổi theo lượt: không phải phần cần so.
const seen = (b) => JSON.stringify({ system: b.system, tools: b.tools, input: b.input ?? b.messages })
  .replace(/\d{1,2}:\d{2}(:\d{2})?/g, "GIỜ");
const drops = { status: 500, json: { error: { type: "api_error", message: "internal" } } };

try {
  console.log("1. Hỏi máy Mac và nhớ lại chạy cùng lúc");
  const ASK = "Lập bảng so sánh automobile purchase cho gia đình rồi viết báo cáo chi tiết";
  // Lượt đầu nạp mã, danh sách model, kho skill: không đo.
  await run({ model: "auto", text: "Phân tích ưu nhược điểm của làm việc từ xa rồi viết báo cáo chi tiết" });
  vendor.reset();
  let r = await run({ model: "auto", text: ASK });
  const [mac] = of("mac"), [em] = of("embed");
  ok(r.status === "done" && !!mac && !!em, "lượt xong, đã hỏi máy Mac và embedding", { r: r.j, spans });
  ok(!!mac && !!em && mac.from < em.to && em.from < mac.to, "hai việc chồng lên nhau", spans);
  const got = seen(vendor.seen[0].body);
  ok(/Đang tính mua một chiếc ô tô điện/.test(got), "ghi chú nhớ lại vẫn tới model", lines);
  const line = lines.find((l) => /chat prep=/.test(l)) ?? "";
  ok(/ skills=\d+ms/.test(line) && / recall=\d+ms/.test(line) && / desk=\d+ms/.test(line),
    "dòng [timing] có thời gian từng bước", lines);

  console.log("2. Model đầu hỏng: model sau không làm lại phần chuẩn bị");
  const DECK = "Làm slide thuyết trình 6 trang giới thiệu automobile purchase cho khách hàng";
  vendor.reset();
  let first = null;
  for (const v of Object.keys(PATHS)) {
    vendor.plan[v] = Array.from({ length: 9 }, () => () => {
      first ??= v;
      return v === first ? drops : { text: "Đã xong." };
    });
  }
  r = await run({ model: "auto", text: DECK });
  const models = [...new Set(vendor.seen.map((x) => x.vendor))];
  ok(r.status === "done" && models.length === 2, "đã đổi sang hãng thứ hai", { j: r.j, models });
  ok(of("mac").length === 1, "chỉ hỏi máy Mac một lần", spans);
  ok(lines.filter((l) => /^\[timing\] chat prep=/.test(l)).length === 2, "mỗi model một dòng đo", lines);
  const second = vendor.seen.at(-1);
  vendor.reset();
  await run({ model: r.j.model, text: DECK });
  const alone = vendor.seen[0];
  ok(alone && JSON.stringify(alone.body.tools) === JSON.stringify(second.body.tools), "bộ công cụ như khi gọi thẳng");
  ok(alone && seen({ system: alone.body.system }) === seen({ system: second.body.system }),
    "hướng dẫn như khi gọi thẳng");

  console.log("3. Model trước đã dùng công cụ: thư mục trên máy Mac được đọc lại cho model sau");
  vendor.reset();
  first = null;
  let n = 0;
  const tool = { text: "Tính thử.", tool: { name: "run_code", input: { language: "python", code: "print(1)" } } };
  for (const v of Object.keys(PATHS)) {
    vendor.plan[v] = Array.from({ length: 9 }, () => () => {
      first ??= v;
      return v !== first ? { text: "Đã xong." } : n++ ? drops : tool;
    });
  }
  r = await run({ model: "auto", text: ASK });
  ok(r.status === "done" && of("mac").length === 2, "đọc lại đúng một lần", { j: r.j, spans });

  console.log("4. Vector về quá hạn của bộ nhớ nhưng lượt vẫn đang chờ máy Mac: ghi chú không bị bỏ");
  vendor.reset();
  process.env.SYNCHRO_RECALL_BUDGET_MS = "600";
  wait.mac = 5000;
  r = await run({ model: "auto", text: "Lập kế hoạch chi tiết cho việc automobile purchase trong ba tháng tới" });
  const [m4] = of("mac"), e4 = of("embed").at(-1);
  ok(r.status === "done" && e4.to - e4.from > 520 && e4.to < m4.to, "đúng cảnh: vector quá hạn, máy Mac xong sau",
    spans);
  ok(/Đang tính mua một chiếc ô tô điện/.test(seen(vendor.seen[0].body)), "ghi chú vẫn tới model", lines);
} catch (e) { ok(false, "bài thử chạy hết", e.stack); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
