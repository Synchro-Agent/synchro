// Hãng thay model cũ bằng model mới, nhìn từ phía người dùng: chạy thật hàm chatPost, bộ hẹn giờ của việc tự động và
// agent của Synchro Code với hãng giả lập và CLI giả lập, không cần máy chủ. Kiểm:
// - khóa API: model bị gỡ được hỏi thẳng hãng rồi mới cho ngừng; danh sách lỗi, rỗng, thiếu thì không model nào mất;
// - hãng báo "không có model này" ngay trong lượt thật (trước lần dò kế tiếp): lượt chạy tiếp bằng bản thay thế;
// - gói (CLI): như vậy với danh sách của chính tài khoản, kể cả khi hãng thay gần hết đội hình một lúc;
// - việc tự động và Synchro Code ghim model đã gỡ vẫn chạy.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { loadTs } from "../lib/ts.mjs";
import { startMock } from "../../tools/mock-providers.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-replaced-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "replaced-key",
  CODE_RUN: "local", SYNCHRO_MODEL_CHECK: "0", SYNCHRO_ORCHESTRA: "0", SYNCHRO_FAST_CHAT: "0",
  ADMIN_EMAILS: "rp@synchro.test", WS_AGENT_SECRET: "x".repeat(40) });
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
const PORT = 6300 + Math.floor(Math.random() * 500), V = `http://127.0.0.1:${PORT}`;
await startMock(PORT);
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
const lists = (models) => fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: V, models }));
const OLD = ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-6.1-sol"];
const NEW = ["gpt-7-sol", "gpt-7-astra", "gpt-7-luna"];
lists({ codex: OLD });
process.env.WS_AGENT_URL = `http://127.0.0.1:${PORT + 2}`;
process.env.SYNCHRO_INTERNAL_URL = `http://127.0.0.1:${PORT + 1}`;
const L = await loadTs(["chatengine", "authstore", "ai/cli_auth", "ai/subs", "skillstudio", "mcpbridge", "providers",
  "modelreg", "modelslist", "tasks", "ai/anymodel", "agentturn", "ui/models", "runs", "server/ai/errors",
  "ai/cliupdate"]);
const { chatengine: CE, authstore: AU, "ai/cli_auth": A, "ai/subs": SUBS, providers: PV, modelreg: G } = L;
const T = L.tasks, UM = L["ui/models"], AT = L.agentturn, ER = L["server/ai/errors"];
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

const dbg = (p, body) => fetch(`${V}/_debug/${p}`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const user = AU.createUser({ email: "rp@synchro.test", name: "RP", verified: true });
AU.db().prepare("UPDATE users SET perms = ? WHERE id = ?").run(JSON.stringify({ models: ["*"] }), user.id);
const me = () => AU.getUser(user.id);
const post = async ({ who = me(), ...o }) => {
  const body = { skills: true, messages: [{ role: "user", content: o.text ?? "Xin chào bạn" }], ...o, text: undefined };
  const res = await CE.chatPost(body, { user: who }, { feature: "chat" });
  return { s: res.status, j: await res.json() };
};
AU.setSetting("cli_update", JSON.stringify({ on: true, lastRun: Date.now() - 86_400_000,
  nextAt: Date.now() + 6 * 86_400_000 }));
const row = (k) => G.listRegistry().find((m) => m.key === k);
const picker = async () => ({ ...(await L.modelslist.modelsFor(me())), loaded: true });
// Một lượt Synchro Code thật: model đã chọn, sự kiện đổi model, câu trả lời.
const codeTurn = async (model, sid) => {
  const messages = [{ role: "user", content: "Đọc README rồi tóm tắt" }], events = [];
  const pick = await AT.pickAgentModel(me(), model, messages, "auto", 0, { code: true });
  if (pick.error) return { error: pick.error };
  try {
    const out = await AT.runAgentTurn({ user: me(), sid, pick, system: "", messages, emit: (e) => events.push(e),
      signal: new AbortController().signal, perm: { mode: "auto", allow: [] }, quiet: true });
    return { model: out.model, text: out.text, swap: events.find((e) => e.t === "swap") };
  } catch (e) { return { error: e.message }; }
};
const runTask = async (model) => {
  const task = T.createTask(user.id, { title: "Tin sáng", prompt: "Tóm tắt tin", model,
    schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } });
  const run = await T.runNow(user.id, task.id);
  for (let i = 0; i < 200 && L.runs.getRun(run, user.id).status === "running"; i++) await sleep(100);
  return L.runs.getRun(run, user.id);
};
const keysOf = (md) => md.providers.flatMap((p) => p.models.map((m) => m.key));

try {
  console.log("1. Khóa API: danh sách của hãng lỗi, rỗng, thiếu thì không model nào mất");
  await PV.saveProvider({ id: "anthropic", key: "sk-ant-mock-replaced-01", baseUrl: `${V}/anthropic` });
  await PV.saveProvider({ id: "xai", key: "xai-mock-replaced-0001", baseUrl: `${V}/xai/v1` });
  const before = keysOf(await picker()), OPUS = "anthropic/claude-opus-5-5";
  for (const mode of ["empty", "half", "blind", "down"]) {
    await dbg("list-fault", { provider: "xai", mode });
    await dbg("list-fault", { provider: "anthropic", mode });
    for (let i = 0; i < 4; i++) await PV.refreshAll();
    const md = await picker(), lost = before.filter((k) => !keysOf(md).includes(k));
    const gone = G.listRegistry().filter((m) => m.status === "retired").map((m) => m.key);
    ok(!lost.length && !gone.length, `danh sách ${mode}: bộ chọn còn đủ, sổ không cho ngừng model nào`, { lost, gone });
    ok(UM.fitModel(OPUS, md) === OPUS, `danh sách ${mode}: lựa chọn tay giữ nguyên`, UM.fitModel(OPUS, md));
  }
  await dbg("list-fault", { provider: "xai" });
  await dbg("list-fault", { provider: "anthropic" });

  console.log("2. Khóa API: một model được thay, lượt thật tới trước lần dò");
  await dbg("add-model", { provider: "anthropic", id: "claude-sonnet-6", name: "Claude Sonnet 6" });
  await dbg("remove-model", { provider: "anthropic", id: "claude-sonnet-5-5" });
  let r = await post({ model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && !!r.j.text && /^anthropic\/claude-sonnet/.test(r.j.model ?? ""),
    "model người dùng chọn vừa bị gỡ: vẫn có câu trả lời, từ một model cùng dòng", r);
  ok(/Claude Sonnet 5\.5/.test(r.j.switched ?? ""), "nói rõ đã đổi model và vì sao", r.j.switched ?? r.j);
  await PV.refreshAll();
  ok(row("anthropic/claude-sonnet-5-5")?.status === "retired", "sổ ghi hãng đã gỡ", row("anthropic/claude-sonnet-5-5"));
  r = await post({ model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && !!r.j.switched, "tab cũ vẫn gửi mã đã gỡ: máy chủ tự dùng bản thay thế", r);

  console.log("3. Khóa API: gỡ mà không có bản kế nhiệm");
  await dbg("remove-model", { provider: "anthropic", id: "claude-fable-5-1" });
  await dbg("remove-model", { provider: "anthropic", id: "claude-fable-5" });
  r = await post({ model: "anthropic/claude-fable-5-1" });
  ok(r.s === 200 && !!r.j.text && /Fable/.test(r.j.switched ?? ""), "vẫn có câu trả lời, nói rõ đã đổi", r);

  console.log("3a. Khóa API: Tự động, Synchro Code và việc tự động gặp model vừa bị gỡ trước lần dò");
  await dbg("reset-models");
  await PV.refreshAll();
  r = await post({ model: "auto", text: "Viết code Python đọc file CSV" });
  const picked = r.j.model;
  await dbg("remove-model", { provider: picked.split("/")[0], id: picked.split("/")[1] });
  r = await post({ model: "auto", text: "Viết code Python đọc file CSV" });
  ok(r.s === 200 && !!r.j.text && r.j.model !== picked && !!r.j.switched, `Tự động bỏ ${picked}, vẫn trả lời`, r);
  await dbg("reset-models");
  await PV.refreshAll();
  await dbg("remove-model", { provider: "anthropic", id: "claude-opus-5-5" });
  let c = await codeTurn("anthropic/claude-opus-5-5", "1001");
  ok(!!c.text && /^anthropic\/claude-opus/.test(c.model ?? "") && c.swap?.gone && /Opus 5\.5/.test(c.swap.missing),
    "Synchro Code: lượt chạy tiếp bằng model cùng dòng, có báo", c);
  await dbg("remove-model", { provider: "anthropic", id: "claude-haiku-5-5" });
  let done = await runTask("anthropic/claude-haiku-5-5");
  ok(done.status === "done" && /^anthropic\/claude/.test(done.result?.model) && !!done.result.switched,
    "việc tự động: có kết quả, ghi rõ đã đổi model", done);
  await dbg("list-fault", { provider: "xai", mode: "blind" });
  await PV.refreshAll();
  AU.db().prepare("UPDATE model_registry SET gone_at = gone_at - ? WHERE gone_at IS NOT NULL").run(47 * 3_600_000);
  await PV.refreshAll();
  ok(row("xai/grok-build-0.1").status === "active", "chưa hỏi được hãng, vắng 47 giờ: vẫn giữ",
    row("xai/grok-build-0.1"));
  AU.db().prepare("UPDATE model_registry SET gone_at = gone_at - ? WHERE gone_at IS NOT NULL").run(2 * 3_600_000);
  await PV.refreshAll();
  ok(row("xai/grok-build-0.1").status === "retired", "vắng liên tục quá 48 giờ: ngừng", row("xai/grok-build-0.1"));
  await dbg("list-fault", { provider: "xai" });
  await PV.refreshAll();
  ok(row("xai/grok-build-0.1").status === "active", "danh sách đủ trở lại: dùng lại ngay");

  console.log("3b. Thành viên thường dùng khóa chung");
  await dbg("reset-models");
  await PV.refreshAll();
  const member = AU.createUser({ email: "tv@synchro.test", name: "TV", verified: true });
  await dbg("remove-model", { provider: "anthropic", id: "claude-sonnet-5-5" });
  r = await post({ who: member, model: "anthropic/claude-sonnet-5-5" });
  ok(r.s === 200 && !!r.j.text && r.j.model.startsWith("anthropic/") && AU.canModel(member, r.j.model) && !!r.j.switched,
    "có câu trả lời, từ model mà thành viên này được dùng", r);

  console.log("3c. Quản trị viên chỉ cho hiện một model, model đó được thay");
  await dbg("reset-models");
  await PV.refreshAll();
  PV.setMainModels(["anthropic/claude-sonnet-5-5"]);
  PV.setDefaultModel("anthropic/claude-sonnet-5-5");
  await dbg("add-model", { provider: "anthropic", id: "claude-sonnet-6", name: "Claude Sonnet 6" });
  await dbg("remove-model", { provider: "anthropic", id: "claude-sonnet-5-5" });
  await PV.refreshAll();
  try { G.activate("anthropic/claude-sonnet-6"); } catch (e) { console.log(e.message); }
  const um = await L["ai/anymodel"].usableModels(me());
  ok(um.usable.includes("anthropic/claude-sonnet-6"), "Tự động và việc nền thấy bản thay thế như bộ chọn", um.usable);
  r = await post({ model: "" });
  ok(r.s === 200 && r.j.model === "anthropic/claude-sonnet-6", "model mặc định cũ: lượt dùng bản thay thế", r);
  PV.setMainModels(["*"]);
  PV.setDefaultModel("");

  console.log("4. Gói: hãng thay gần hết đội hình một lúc");
  const cx = await A.startLogin("codex", user.id);
  await fetch(`${V}/mock-login/codex/approve?code=${cx.userCode}`);
  for (let i = 0; i < 20 && !(await A.status("codex", user.id, { fresh: true })).loggedIn; i++) await sleep(300);
  let md = await picker();
  ok(OLD.every((id) => keysOf(md).includes(`sub-codex/${id}`)), "(chuẩn bị) bộ chọn có đội hình cũ", keysOf(md));
  lists({ codex: NEW });
  const t0 = Date.now();
  r = await post({ model: "sub-codex/gpt-6.2-astra" });
  ok(r.s === 200 && !!r.j.text && r.j.model === "sub-codex/gpt-7-astra",
    `lượt đang ghim GPT-6.2 Astra chuyển sang GPT-7 Astra trong ${Date.now() - t0} ms`, r);
  ok(!!r.j.switched, "nói rõ đã đổi model", r.j);
  md = await picker();
  ok(UM.fitModel("sub-codex/gpt-6.2-sol", md) === "sub-codex/gpt-7-sol", "bộ chọn chuyển Sol cũ sang Sol mới",
    md.replaced);

  console.log("5. Việc tự động và Synchro Code ghim model đã gỡ");
  done = await runTask("sub-codex/gpt-6.2-sol");
  ok(done.status === "done" && done.result?.model === "sub-codex/gpt-7-sol", "việc tự động chạy bằng model mới", done);
  const pick = await AT.pickAgentModel(me(), "sub-codex/gpt-6.2-sol", [{ role: "user", content: "Sửa lỗi" }], "auto", 0,
    { code: true });
  ok(pick.model === "sub-codex/gpt-7-sol", "Synchro Code chọn model mới trước khi chạy", pick);
  // Danh sách còn đang nhớ bản cũ: hãng từ chối ngay trong lượt.
  const NEXT = ["gpt-8-sol", "gpt-8-astra", "gpt-8-luna"];
  lists({ codex: NEXT });
  c = await codeTurn("sub-codex/gpt-7-sol", "1002");
  ok(!!c.text && c.model === "sub-codex/gpt-8-sol" && c.swap?.gone,
    "Synchro Code: hãng từ chối giữa lượt thì chạy lại trong gói bằng model mới", c);
  lists({ codex: NEW });
  done = await runTask("sub-codex/gpt-8-luna");
  ok(done.status === "done" && done.result?.model === "sub-codex/gpt-7-luna" && !!done.result.switched,
    "việc tự động: danh sách nhớ còn cũ, hãng từ chối, vẫn có kết quả", done);

  console.log("5a. Model mới cần bản CLI mới hơn bản đang cài");
  SUBS.forgetAllSubModels("codex");
  lists({ codex: [...NEW, "gpt-9-sol"], codexNewer: ["gpt-9-sol"] });
  r = await post({ model: "sub-codex/gpt-9-sol" });
  ok(r.s === 200 && r.j.model === "sub-codex/gpt-7-sol" && /bản CLI mới hơn/.test(r.j.switched ?? ""),
    "vẫn trả lời bằng bản cùng dòng chạy được, nói rõ cần CLI mới", r);
  ok(ER.notCliFault("The 'gpt-9-sol' model requires a newer version of Codex. Please upgrade."),
    "không trả bản CLI đang thử về bản cũ vì lỗi này");
  const next = (await L["ai/cliupdate"].cliUpdateView()).nextAt - Date.now();
  ok(next > 0 && next < 25 * 3_600_000,
    `cập nhật CLI dời từ 6 ngày nữa về đêm tới (${Math.round(next / 3_600_000)} giờ)`);

  console.log("6. Gói: CLI không đọc được danh sách thì giữ lựa chọn");
  lists({ codex: [] });
  SUBS.forgetAllSubModels("codex");
  md = await picker();
  ok(UM.fitModel("sub-codex/gpt-7-astra", md) === "sub-codex/gpt-7-astra", "không đổi lựa chọn tay sang mục mặc định",
    UM.fitModel("sub-codex/gpt-7-astra", md));

  console.log("7. Tên gọi tắt: model thật đứng sau bị gỡ, CLI cũ chưa biết bản mới");
  await A.startLogin("claude", user.id, "oauth");
  await A.submitCode("claude", user.id, "MOCK-CLAUDE-OK");
  await A.status("claude", user.id, { fresh: true });
  lists({ codex: NEW, claudeGone: ["opus"] });
  r = await post({ model: "sub-claude/opus" });
  ok(r.s === 200 && !!r.j.text && !!r.j.switched, "vẫn có câu trả lời từ model khác của gói", r);
  ok(ER.notCliFault("There's an issue with the selected model (claude-opus-5-5). It may not exist or you may not have"
    + " access to it."), "không tính là lỗi của bản CLI (không trả CLI về bản cũ)");
} finally {
  await dbg("reset-models");
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
