// Phòng thử "hãng thay model" dùng chung (tests/api/model-replaced, model-moves): nạp thẳng mã máy chủ, hãng và CLI giả
// lập ở cổng riêng, một quản trị viên dùng được mọi model. Không cần máy chủ Next.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { loadTs } from "../lib/ts.mjs";
import { startMock } from "../../tools/mock-providers.mjs";

let pass = 0, fail = 0;
export const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-replaced-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "replaced-key",
  CODE_RUN: "local", SYNCHRO_MODEL_CHECK: "0", SYNCHRO_ORCHESTRA: "0", SYNCHRO_FAST_CHAT: "0",
  ADMIN_EMAILS: "rp@synchro.test", WS_AGENT_SECRET: "x".repeat(40) });
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
// Dải cổng này không chứa cổng nào fetch từ chối gọi (6566, 6665 tới 6669, 6679, 6697: "bad port").
const PORT = 7100 + Math.floor(Math.random() * 490);
export const V = `http://127.0.0.1:${PORT}`;
await startMock(PORT);
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
export const lists = (models) => fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: V, models }));
export const OLD = ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-6.1-sol"];
export const NEW = ["gpt-7-sol", "gpt-7-astra", "gpt-7-luna"];
lists({ codex: OLD });
process.env.WS_AGENT_URL = `http://127.0.0.1:${PORT + 2}`;
process.env.SYNCHRO_INTERNAL_URL = `http://127.0.0.1:${PORT + 1}`;
export const L = await loadTs(["chatengine", "authstore", "ai/cli_auth", "ai/subs", "skillstudio", "mcpbridge",
  "providers", "modelreg", "modelslist", "tasks", "ai/anymodel", "agentturn", "ui/models", "runs", "server/ai/errors",
  "ai/cliupdate"], { lazy: true });
const { chatengine: CE, authstore: AU, "ai/cli_auth": A, modelreg: G } = L;
const T = L.tasks, AT = L.agentturn;
http.createServer(async (q, a) => {
  const parts = [];
  for await (const c of q) parts.push(c);
  const init = { method: q.method, headers: { "content-type": "application/json" } };
  const body = parts.length ? Buffer.concat(parts) : undefined;
  const r = await L.mcpbridge.bridgeRoute(new Request(`http://x${q.url}`, { ...init, body }), q.url.split("/").pop());
  a.writeHead(r.status, { "content-type": "application/json" });
  a.end(await r.text());
}).listen(PORT + 1, "127.0.0.1").unref();
// Workspace của Synchro Code: lệnh nào cũng xong, không có gì (đủ để lượt agent chạy tới model).
http.createServer((q, a) => {
  q.resume();
  a.writeHead(200, { "content-type": "application/json" });
  a.end(JSON.stringify({ code: 0, out: "", err: "", entries: [] }));
}).listen(PORT + 2, "127.0.0.1").unref();
L.skillstudio.getTag("x");

export const dbg = (p, body) => fetch(`${V}/_debug/${p}`, { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
export const user = AU.createUser({ email: "rp@synchro.test", name: "RP", verified: true });
AU.db().prepare("UPDATE users SET perms = ? WHERE id = ?").run(JSON.stringify({ models: ["*"] }), user.id);
export const me = () => AU.getUser(user.id);
export const post = async ({ who = me(), ...o }) => {
  const body = { skills: true, messages: [{ role: "user", content: o.text ?? "Xin chào bạn" }], ...o, text: undefined };
  const res = await CE.chatPost(body, { user: who }, { feature: "chat" });
  return { s: res.status, j: await res.json() };
};
AU.setSetting("cli_update", JSON.stringify({ on: true, lastRun: Date.now() - 86_400_000,
  nextAt: Date.now() + 6 * 86_400_000 }));
export const row = (k) => G.listRegistry().find((m) => m.key === k);
export const picker = async () => ({ ...(await L.modelslist.modelsFor(me())), loaded: true });
// Một lượt Synchro Code thật: model đã chọn, sự kiện đổi model, câu trả lời.
export const codeTurn = async (model, sid) => {
  const messages = [{ role: "user", content: "Đọc README rồi tóm tắt" }], events = [];
  const pick = await AT.pickAgentModel(me(), model, messages, "auto", 0, { code: true });
  if (pick.error) return { error: pick.error };
  try {
    const out = await AT.runAgentTurn({ user: me(), sid, pick, system: "", messages, emit: (e) => events.push(e),
      signal: new AbortController().signal, perm: { mode: "auto", allow: [] }, quiet: true });
    return { model: out.model, text: out.text, swap: events.find((e) => e.t === "swap") };
  } catch (e) { return { error: e.message }; }
};
export const runTask = async (model) => {
  const task = T.createTask(user.id, { title: "Tin sáng", prompt: "Tóm tắt tin", model,
    schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } });
  const { run } = await T.runNow(user.id, task.id);
  for (let i = 0; i < 200 && L.runs.getRun(run, user.id).status === "running"; i++) await sleep(100);
  return L.runs.getRun(run, user.id);
};
export const keysOf = (md) => md.providers.flatMap((p) => p.models.map((m) => m.key));
/** Đăng nhập gói của quản trị viên ở CLI giả lập. */
export async function signIn(cli) {
  const from = Date.now() - 1000;
  const x = await A.startLogin(cli, user.id, ...(cli === "claude" ? ["oauth"] : []));
  if (cli === "claude") await A.submitCode("claude", user.id, "MOCK-CLAUDE-OK");
  else await fetch(`${V}/mock-login/${cli}/approve?code=${x.userCode}`);
  // Tệp đăng nhập có trước, giờ đăng nhập chỉ ghi khi CLI thoát. Đọc danh sách model giữa hai lúc đó thì nó bị coi là
  // của lần đăng nhập trước và bị bỏ: máy chậm mới gặp. Phải chờ cả hai.
  const done = async () => (await A.status(cli, user.id, { fresh: true })).loggedIn && A.loginTime(cli, user.id) >= from;
  for (let i = 0; i < 100 && !(await done()); i++) await sleep(300);
}
/** Dọn thư mục tạm, in kết quả rồi thoát. */
export async function finish() {
  await dbg("reset-models");
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
