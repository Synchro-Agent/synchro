// Model ở Synchro Code (shared/codemodels.ts, server/codemodels.ts): agent viết code của hãng trước (Claude Code,
// Codex, Antigravity, Grok Build), model riêng cho code của khóa API, chỉ khi tài khoản không dùng được mới tới model
// thường. Kiểm: cách mỗi nhóm hãng chạy theo điều đã biết của tài khoản (gói đăng nhập, gói không có agent, lời từ chối
// đã ghi), đội hình ở bộ chọn của Code, chế độ Tự động chỉ chọn trong model của Code, model thường thay khi gói từ
// chối, lời từ chối "gói không gồm agent" không bị coi là mất đăng nhập hay hết hạn mức, và trên CLI giả lập. Tự chạy
// được, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-codemodels-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
process.env.DATA_DIR = DATA; process.env.SYNCHRO_ENGINE_HOME = HOME; process.env.SYNCHRO_ENGINE_USER = "";
process.env.DATA_KEY = "codemodels-test"; delete process.env.SYNCHRO_ENGINE_BWRAP;
process.env.SYNCHRO_CODEX_SERVER_MAX = "2"; delete process.env.SYNCHRO_CODEX_SERVER;
fs.mkdirSync(BIN, { recursive: true }); fs.mkdirSync(path.join(DATA, "engine-tokens"), { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f)); fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9" }));
const mods = await loadTs(["shared/codemodels", "shared/catalog", "shared/modellineup", "shared/modelrules", "router",
  "ai/errors", "ai/cli_engines", "ai/subs", "ai/cli_auth", "ai/codex_server", "authstore"]);
const { "shared/codemodels": C, "shared/catalog": K, "shared/modellineup": L, router: R, "ai/errors": X } = mods;
const { "ai/cli_engines": E, "ai/subs": S, "ai/cli_auth": A, "ai/codex_server": CS, authstore: AU } = mods;
const MR = mods["shared/modelrules"];

const group = (prov, ids) => ids.map((id) => ({ key: `${prov}/${id}`, id, name: id }));
const ids = (list) => list.map((m) => m.id).join(",");
const CLAUDE = { id: "anthropic", name: "Claude", kind: "anthropic", source: "plan",
  plan: { cli: "claude", models: [], blockedUntil: null, usingApiUntil: null, relogin: false },
  models: group("sub-claude", ["fable", "opus", "sonnet", "haiku"]) };
const ANT_API = group("anthropic", ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
const OA_API = { id: "openai", name: "ChatGPT", kind: "openai", source: "api",
  models: group("openai", ["gpt-6.1-sol", "gpt-6-luna", "gpt-6.2-astra"]) };
const DS = { id: "deepseek", name: "DeepSeek", kind: "deepseek", source: "api",
  models: group("deepseek", ["deepseek-flash", "deepseek-v4-pro"]) };
const facts = (o = {}) => ({ installed: true, blocked: [], api: [], ...o });

console.log("1. Cách mỗi nhóm hãng chạy ở Code, theo tài khoản");
let c = C.codeInfo(CLAUDE, facts());
ok(c.on && c.agent === "Claude Code" && !c.why && !c.models, "gói Claude đã đăng nhập: chạy trong Claude Code", c);
c = C.codeInfo(CLAUDE, facts({ blocked: "all", api: ANT_API }));
ok(!c.on && c.why === "upgrade" && ids(c.models) === ids(ANT_API),
  "gói không có Claude Code (Free, hay hãng đã từ chối): model thường của khóa API, ghi lý do", c);
c = C.codeInfo(CLAUDE, facts({ blocked: ["opus"] }));
ok(c.on && ids(c.models) === "fable,sonnet,haiku", "gói từ chối riêng Opus: vẫn chạy trong agent, chỉ bỏ model đó", c);
c = C.codeInfo(OA_API, facts());
ok(c.agent === "Codex" && c.why === "login" && !c.on, "chưa đăng nhập gói ChatGPT: model thường, nhắc đăng nhập", c);
c = C.codeInfo(OA_API, facts({ installed: false }));
ok(c.agent === "Codex" && !c.why, "máy chủ không có CLI Codex: không nhắc đăng nhập, không nói hãng chưa có model code",
  c);
for (const [kind, name] of [["anthropic", "Claude"], ["google", "Gemini"], ["xai", "xAI"]]) {
  const x = C.codeInfo({ id: kind, name, kind, source: "api", models: [] }, facts({ installed: false }));
  ok(x.agent && x.why !== "none", `${name}: có agent viết code thì không ghi "hãng chưa có model riêng cho code"`, x);
}
c = C.codeInfo({ ...OA_API, id: "openai-org", name: "OpenAI Org" }, facts());
ok(c.plan === "ChatGPT", "tên gói trong ghi chú là tên gói của hãng (ChatGPT), không phải tên nhóm khóa API", c);
c = C.codeInfo(CLAUDE, facts({ blocked: ["fable", "opus", "sonnet", "haiku"], api: ANT_API }));
ok(c.why === "upgrade" && !c.on && ids(c.models) === ids(ANT_API),
  "hãng từ chối lần lượt mọi model của gói: như gói không có agent, hãng không biến khỏi bộ chọn", c);
c = C.codeInfo({ ...OA_API, plan: { cli: "codex", usingApiUntil: Date.now() + 1e6 } }, facts());
ok(c.agent === "Codex" && !c.why && !c.on, "đã chọn dùng khóa API lúc gói hết hạn mức: không ghi đè lựa chọn", c);
ok(C.codeInfo(DS, facts()).why === "none", "DeepSeek không có agent hay model riêng cho code: ghi rõ model thường");
ok(!C.codeInfo({ ...DS, models: group("deepseek", ["deepseek-coder-v9"]) }, facts()).why,
  "hãng có model riêng cho code (coder): không gọi là model thường");
const MISTRAL = { id: "mistral", name: "Mistral", kind: "compatible", source: "api",
  models: group("mistral", ["codestral-latest", "devstral-medium-2507", "mistral-large-latest"]) };
ok(MR.codeOnly("mistral/codestral-latest") && MR.codeOnly("mistral/devstral-medium-2507")
  && MR.codeOnly("mistral/devstral-small") && !MR.codeOnly("mistral/mistral-large-latest"),
  "Codestral, Devstral là model riêng cho code");
c = C.codeInfo(MISTRAL, facts());
ok(!c.why && c.coding, "nhà cung cấp có Codestral / Devstral: không ghi \"hãng chưa có model riêng cho code\"", c);
ok(C.codeInfo(CLAUDE, facts()).coding && !C.codeInfo(DS, facts()).coding && !C.codeInfo(OA_API, facts()).coding,
  "nhóm thuộc phần model viết code: chạy trong agent hay có model code; DeepSeek, model thường thì không");

console.log("2. Nhóm ở bộ chọn của Code");
const withCode = (p, f) => ({ ...p, code: C.codeInfo(p, f) });
let g = K.codeGroups([withCode(CLAUDE, facts({ blocked: "all", api: ANT_API })), withCode(OA_API, facts())]);
ok(g[0].source === "api" && !g[0].plan && ids(g[0].models) === ids(ANT_API),
  "nhóm gói không có agent thành nhóm khóa API", g[0]);
g = K.codeGroups([withCode(CLAUDE, facts({ blocked: "all", api: [] })), withCode(OA_API, facts())]);
ok(g.length === 1 && g[0].id === "openai", "không có model thường nào thay: ẩn nhóm, không để mục chết",
  g.map((x) => x.id));
g = K.codeGroups([withCode(CLAUDE, facts())]);
ok(g[0].source === "plan" && g[0].models === CLAUDE.models, "nhóm chạy trong agent giữ nguyên");

ok(K.codeViewOnly("openai", { key: "openai/gpt-7-codex", id: "gpt-7-codex" })
  && K.codeViewOnly("openai", { key: "openai-org/gpt-7-codex-mini", id: "gpt-7-codex-mini" })
  && !K.codeViewOnly("openai", { key: "sub-codex/gpt-6.2-codex", id: "gpt-6.2-codex" })
  && !K.codeViewOnly("compatible", { key: "router/openai/gpt-7-codex", id: "openai/gpt-7-codex" })
  && !K.codeViewOnly("openai", { key: "openai/gpt-7-sol", id: "gpt-7-sol" })
  && !K.codeViewOnly("xai", { key: "xai/grok-build-0.1", id: "grok-build-0.1" }),
  "chỉ model -codex của khóa API OpenAI là riêng cho Code; chat giữ như trước với mọi model khác");

console.log("3. Đội hình ở Code: model riêng cho code theo từng bậc");
const OA7 = group("openai", ["gpt-7-sol", "gpt-7-luna", "gpt-7-astra", "gpt-7-codex", "gpt-7-codex-mini",
  "gpt-6.5-codex"]);
let lu = L.lineup(OA7, { kind: "openai", code: true });
ok(ids(lu.main) === "gpt-7-codex-mini,gpt-7-codex",
  "khóa API có model riêng cho code: mỗi bậc một model code (mini → nhẹ, codex → chuẩn)", ids(lu.main));
ok(["gpt-7-sol", "gpt-7-luna", "gpt-7-astra", "gpt-6.5-codex"].every((id) => lu.rest.some((m) => m.id === id)),
  "model thường và bản cũ vẫn ở Xem tất cả model", ids(lu.rest));
ok(ids(L.lineup(OA7, { kind: "openai" }).main) === "gpt-7-luna,gpt-7-sol,gpt-7-astra",
  "bộ chọn của chat không đổi: model riêng cho code không vào đội hình");
const OAMAX = [...OA7, ...group("openai", ["gpt-7-codex-max"])];
ok(ids(L.lineup(OAMAX, { kind: "openai", code: true }).main) === "gpt-7-codex-mini,gpt-7-codex,gpt-7-codex-max",
  "có cả codex-max: đủ ba bậc nhẹ, chuẩn, khó", ids(L.lineup(OAMAX, { kind: "openai", code: true }).main));
ok(ids(L.lineup([...OAMAX].reverse(), { kind: "openai", code: true }).main)
  === "gpt-7-codex-mini,gpt-7-codex,gpt-7-codex-max", "thứ tự hãng liệt kê không đổi đội hình");
const OA8 = [...OA7, ...group("openai", ["gpt-8-codex"])];
ok(ids(L.lineup(OA8, { kind: "openai", code: true }).main) === "gpt-7-codex-mini,gpt-8-codex",
  "hãng ra model code mới: tự thay bản cũ cùng ô, không cần sửa code");
const XAI = group("xai", ["grok-4.7", "grok-4.7-fast", "grok-code-fast-2", "grok-build-0.1"]);
ok(ids(L.lineup(XAI, { kind: "xai", code: true }).main) === "grok-code-fast-2,grok-build-0.1",
  "xAI: model code nhanh ở bậc nhẹ, Grok Build ở bậc chuẩn", ids(L.lineup(XAI, { kind: "xai", code: true }).main));
const CODEX = group("sub-codex", ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-6.2-codex"]);
ok(ids(L.lineup(CODEX, { code: true, agent: true }).main) === "gpt-6.2-codex,gpt-6-luna,gpt-6.2-sol,gpt-6.2-astra",
  "gói chạy trong Codex: model code đứng đầu, các bậc vẫn hiện");
ok(ids(L.lineup(CLAUDE.models, { code: true, agent: true }).main) === "haiku,sonnet,opus,fable",
  "gói Claude (không có model riêng cho code): đủ các bậc chạy trong Claude Code");

console.log("4. Tự động ở Code chỉ chọn trong model của Code");
const groups = K.codeGroups([withCode(CLAUDE, facts()), withCode({ ...OA_API, models: OA7 }, facts()),
  withCode(DS, facts())]);
const pool = C.codePool(groups, () => true);
const want = ["sub-claude/opus", "openai/gpt-7-codex", "openai/gpt-7-codex-mini"];
ok(want.every((k) => pool.includes(k)) && !pool.some((k) => k === "openai/gpt-7-sol" || k.startsWith("deepseek/")),
  "tài khoản có model viết code: chỉ chọn trong agent và model riêng cho code, không model thường", pool);
ok(!C.codePool(groups, (k) => k !== "sub-claude/opus").includes("sub-claude/opus"),
  "model tài khoản không được phép dùng thì không vào");
const plain = K.codeGroups([withCode(DS, facts()), withCode(OA_API, facts())]);
ok(C.codePool(plain, () => true).includes("deepseek/deepseek-flash"),
  "không có model viết code nào: Tự động dùng model thường");
c = C.codeInfo({ ...OA_API, id: "openai-2" }, facts({ planned: true }));
ok(c.agent === "Codex" && !c.why, "khóa API thứ hai của hãng đã có nhóm gói: không nhắc đăng nhập", c);
const blocked = K.codeGroups([withCode(CLAUDE, facts({ blocked: "all", api: ANT_API }))]);
ok(C.codePool(blocked, () => true).join() === ANT_API.map((m) => m.key).join(),
  "gói không có Claude Code: Tự động dùng model thường của Claude");
const ask = { text: "Giải thích hàm này làm gì", attachments: 0, turns: 1, studio: false };
const two = ["anthropic/claude-sonnet-5-5", "openai/gpt-7-codex-mini"];
ok(!R.routeModel(ask, two).alt.includes("openai/gpt-7-codex-mini") && R.routeModel(ask, two, { code: true }).alt
  .concat(R.routeModel(ask, two, { code: true }).model).includes("openai/gpt-7-codex-mini"),
  "ở Code, câu hỏi giải thích vẫn được chạy trên model riêng cho code (chat thì không)");

console.log("5. Model thường thay cho model gói");
ok(C.codeFallback("sub-claude/opus", ANT_API) === "anthropic/claude-opus-5-5", "Opus của gói → Opus của khóa API");
ok(C.codeFallback("sub-codex/gpt-6.2-sol", OA7) === "openai/gpt-7-codex", "có model code: model code cùng bậc");
const CX = group("openai", ["gpt-6.3-codex", "gpt-6.3-codex-mini"]);
ok(C.codeFallback("sub-codex/gpt-6.2-sol", CX) === "openai/gpt-6.3-codex"
  && C.codeFallback("sub-codex/gpt-6.2-sol", [...CX].reverse()) === "openai/gpt-6.3-codex",
  "model gói chuẩn không bị thay bằng bản mini, dù hãng liệt kê theo thứ tự nào");
ok(C.codeFallback("sub-codex/gpt-6-luna", CX) === "openai/gpt-6.3-codex-mini", "model gói nhẹ → model code nhẹ");
ok(C.codeFallback("sub-codex/gpt-6.2-astra", CX) === "openai/gpt-6.3-codex",
  "không có model code cùng bậc mạnh: bậc gần nhất");
ok(C.codeFallback("sub-claude/opus", []) === null, "không có model nào: null (báo người dùng, không đoán)");
ok(C.refusedScope("This model is not available on your plan", ["opus"]) === "model"
  && C.refusedScope("Opus is not included in your plan", ["opus"]) === "model"
  && C.refusedScope("Claude Code is not available on the Free plan", ["sonnet"]) === "agent"
  && C.refusedScope("The 'gpt-7-codex-max' model is not supported when using Codex with a ChatGPT account.",
    ["gpt", "codex", "max"]) === "model",
  "lời từ chối riêng model / cả agent");

console.log("6. Lời từ chối vì gói không gồm agent");
for (const m of ["Claude Code is not available on the Free plan. Upgrade to Claude Pro to use Claude Code.",
  "Your account does not have access to Claude Code", "Codex is not included in your ChatGPT plan",
  "Upgrade to ChatGPT Plus to use Codex", "Opus is not available on your plan",
  "The 'gpt-7-codex-max' model is not supported when using Codex with a ChatGPT account."]) {
  ok(X.classify(m, 403) === "plan" && X.classify(m) === "plan", m, X.classify(m, 403));
}
// Tính năng riêng của gói bị từ chối không phải "gói không có agent": không được chặn cả Claude Code / Codex.
for (const m of ["Web search is not available on your current plan",
  "Extended thinking is not enabled for this account", "This feature requires a paid plan",
  "Image input is not available on your plan"]) {
  ok(X.classify(m) !== "plan" && X.classify(m, 403) !== "plan", `không phải gói thiếu agent: ${m}`, X.classify(m));
}
for (const [m, k] of [["You've hit your limit · resets 5pm. /upgrade to increase your usage limit.", "quota"],
  ["API Error: 429 rate_limit_error: Rate limit exceeded. Try again in 1 seconds.", "rate"],
  ["OAuth token has expired", "auth"], ["API error 403: forbidden", "auth"],
  ["You've hit your usage limit. Upgrade to Pro to use more", "quota"]]) {
  const s = k === "auth" ? 403 : undefined;
  ok(X.classify(m, s) === k, `${k}: ${m}`, X.classify(m, s));
}

console.log("7. Ghi nhớ theo tài khoản, xét lại khi gói đổi");
const U = "codeacct";
ok(JSON.stringify(await S.agentBlock("claude", U)) === "[]", "chưa có lời từ chối nào: dùng agent");
await S.noteNoAgent("claude", U, "opus");
ok(JSON.stringify(await S.agentBlock("claude", U)) === '["opus"]', "từ chối riêng Opus: chỉ nhớ Opus");
await S.noteNoAgent("claude", U, null);
ok(await S.agentBlock("claude", U) === "all", "từ chối cả agent: lượt sau đi thẳng tới model thường");
const none = async (cli, u) => JSON.stringify(await S.agentBlock(cli, u)) === "[]";
ok(await none("claude", "khac") && await none("codex", U),
  "chỉ đúng tài khoản và đúng gói đó");
// Đăng nhập lại (gói có thể đã nâng): tệp đánh dấu đăng nhập đổi giờ → xét lại từ đầu.
const mark = path.join(DATA, "engine-tokens", `claude-${U}.login`);
fs.writeFileSync(mark, "1"); fs.utimesSync(mark, new Date(), new Date(Date.now() + 5000));
ok(JSON.stringify(await S.agentBlock("claude", U)) === "[]", "đăng nhập lại: thử lại agent");
// Khởi động lại máy chủ (deploy): lời từ chối nằm trong cơ sở dữ liệu, không chỉ trong bộ nhớ của tiến trình.
await S.noteNoAgent("codex", U, null);
delete globalThis.__synchroSubs;
const row = AU.db().prepare("SELECT value FROM settings WHERE key = ?").get(`code_noagent:codex:${U}`);
ok(row && JSON.parse(row.value)[""]?.at > 0 && await S.agentBlock("codex", U) === "all",
  "lời từ chối được lưu bền, còn hiệu lực sau khi khởi động lại", row);
S.removeUserSubs(U);
ok(JSON.stringify(await S.agentBlock("codex", U)) === "[]", "xóa tài khoản: xóa cả lời từ chối đã ghi");

console.log("8. CLI giả lập: Claude Code từ chối vì gói Free");
A.forget("claude", U);
const env = A.engineEnv("claude", U), work = path.join(HOME, "work", U); fs.mkdirSync(work, { recursive: true });
const cdir = env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME, ".claude");
fs.mkdirSync(cdir, { recursive: true }); fs.writeFileSync(path.join(cdir, ".mock-login"), "1");
const out = { err: null, code: null, final: null };
const t0 = Date.now();
const req = { prompt: "[mock:notinplan] viết hàm cộng", env, workdir: work };
for await (const e of new E.ClaudeCodeEngine().runTurn(req)) {
  if (e.kind === "error") { out.err = e.message; out.code = e.code; } else if (e.kind === "final") out.final = e.text;
}
ok(out.code === "plan" && out.final === null, "lỗi là \"gói không gồm agent\", không phải mất đăng nhập", out);
ok(Date.now() - t0 < 20_000, "dừng ngay, không chờ CLI tự thử lại", Date.now() - t0);
ok(!A.needsRelogin("claude", U), "không đánh dấu cần đăng nhập lại");

console.log("8b. CLI giả lập: Codex từ chối model với tài khoản ChatGPT (exec và app-server)");
const acct = (n) => {
  const d = path.join(HOME, "logins", "codex", n);
  fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "auth.json"), "{}");
  return { CODEX_HOME: d };
};
const codexRun = async (n) => {
  const r = { err: null, code: null, final: null, ms: 0 }, t1 = Date.now();
  const q = { prompt: "[mock:notinplan] viết hàm cộng", env: acct(n), workdir: path.join(HOME, "work", n),
    model: "gpt-7-codex-max" };
  fs.mkdirSync(q.workdir, { recursive: true });
  for await (const e of new E.CodexEngine().runTurn(q)) {
    if (e.kind === "error") { r.err = e.message; r.code = e.code; } else if (e.kind === "final") r.final = e.text;
  }
  r.ms = Date.now() - t1;
  return r;
};
try {
  process.env.SYNCHRO_CODEX_SERVER = "0";
  let cx = await codexRun("e");
  ok(cx.code === "plan" && cx.final === null && cx.ms < 20_000, "exec: lỗi \"gói không gồm model\", dừng ngay", cx);
  delete process.env.SYNCHRO_CODEX_SERVER;
  cx = await codexRun("s");
  ok(cx.code === "plan" && cx.final === null && cx.ms < 20_000,
    "app-server: dừng ngay khi Codex báo từ chối, không chờ Codex kết nối lại tới hết lượt", cx);
  ok(CS.codexServerStats().servers >= 1, "lượt chạy qua app-server", CS.codexServerStats());
} finally {
  delete process.env.SYNCHRO_CODEX_SERVER;
  CS.dropAllCodexServers();
}

console.log("9. Tiếng Anh");
const { "shared/i18n-dict": D, "shared/i18n-core": I } = await loadTs(["shared/i18n-dict", "shared/i18n-core"]);
const en = { map: D.VI2EN, rules: D.RULES_EN };
const t = (s) => I.trWith(en, s, "en"), f = (k, v) => I.tfWith(en, k, v, "en");
ok(f("Gói {plan} của bạn chưa có {agent} nên Code dùng model thường.", { plan: "Claude", agent: "Claude Code" })
  === "Your Claude plan doesn't include Claude Code, so Code uses the regular models.", "ghi chú gói chưa có agent");
ok(f("Chưa đăng nhập gói {plan} có {agent} nên Code dùng model thường.", { plan: "Grok", agent: "Grok Build" })
  === "You're not signed in to a Grok plan that includes Grok Build, so Code uses the regular models.",
  "ghi chú chưa đăng nhập gói: không hứa mọi gói của hãng đều có agent");
ok(f("Đăng nhập gói {plan} có {agent} để dùng agent này.", { plan: "Grok", agent: "Grok Build" })
  === "Sign in to a Grok plan that includes Grok Build to use it.", "ghi chú đăng nhập gói có agent");
const autoVi = "Ưu tiên agent và model viết code (Claude Code, Codex): việc dễ dùng model nhanh, "
  + "việc khó dùng model mạnh nhất hợp với việc đó";
ok(t(autoVi).startsWith("Prefers coding agents and coding models (Claude Code, Codex): quick models"),
  "mô tả Tự động ở Code");
const plainVi = "Dùng model thường của từng hãng "
  + "(Claude, DeepSeek): việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó";
ok(t(plainVi).startsWith("Uses each provider's regular models (Claude, DeepSeek): quick"),
  "mô tả Tự động ở Code khi chưa có model viết code nào", t(plainVi));
ok(t(C.swapNote({ plan: "Claude", missing: "Claude Code", name: "Claude Opus 5.5" }))
  === "Your Claude plan doesn't include Claude Code, so this turn uses Claude Opus 5.5.",
  "lời báo đổi model ở nhật ký");
ok(t("Gói Claude của bạn chưa có Claude Code. Hãy nâng gói hoặc chọn model khác.")
  === "Your Claude plan doesn't include Claude Code. Upgrade the plan or choose another model.", "lời báo của máy chủ");
ok(t("Claude Opus không có trong gói của bạn, chuyển sang GPT-6.2 Sol")
  === "Claude Opus isn't included in your plan, switching to GPT-6.2 Sol", "chat Tự động chuyển model khi gói từ chối");
const swapEn = f("Gói {plan} của bạn chưa có {missing} nên lượt này dùng {model}.",
  { plan: "Claude", missing: "Claude Code", model: "Claude Opus 5.5" });
ok(swapEn === "Your Claude plan doesn't include Claude Code, so this turn uses Claude Opus 5.5.", "lời báo đổi model");

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
