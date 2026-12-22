// Đội hình Orchestra ở Synchro Code (server/orchestra/lineup.ts lineupFor(user, "code")): thành viên lấy từ đội hình
// code của từng tài khoản (server/codemodels.ts), không phải đội hình chat. Agent viết code của gói (Claude Code) và
// model riêng cho code của khóa API (codex) đứng trước; tài khoản có gói không gồm Claude Code thì model thường cùng
// hãng của khóa API thay chỗ, tài khoản khác vẫn chạy trong Claude Code. Thành viên bị gói từ chối giữa lượt chạy lại
// bằng model thường của hãng như trưởng nhóm. Cơ sở dữ liệu tạm, CLI giả lập, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-orchcode-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, {
  DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, SYNCHRO_ENGINE_USER: "", DATA_KEY: "orch-code",
});
delete process.env.SYNCHRO_ENGINE_BWRAP; delete process.env.LLM_PROVIDER; delete process.env.LLM_API_KEY;
fs.mkdirSync(BIN, { recursive: true }); fs.mkdirSync(path.join(DATA, "engine-tokens"), { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f)); fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9" }));

const M = await loadTs(["server/orchestra/lineup", "orchestra/index", "server/orchestra/assign",
  "server/orchestra/engine", "ai/subs", "ai/cli_auth", "authstore", "server/codemodels",
  "agentturn"]);
const LU = M["server/orchestra/lineup"], O = M["orchestra/index"], AS = M["server/orchestra/assign"];
const E = M["server/orchestra/engine"], S = M["ai/subs"], A = M["ai/cli_auth"], AU = M.authstore;
const CM = M["server/codemodels"], AT = M.agentturn;
const J = (x) => JSON.stringify(x);

// Khóa API của máy chủ: Claude (chỉ model thường) và OpenAI (có model riêng cho code).
const now = Date.now();
const addApi = (id, kind, ids) => AU.db().prepare(`INSERT INTO api_providers (id, kind, name, base_url, workspace_id,
  enc_key, key_hint, models, status, error, info, checked_at, created_at, updated_at)
  VALUES (?, ?, ?, '', NULL, 'x', '', ?, 'ok', NULL, NULL, ?, ?, ?)`)
  .run(id, kind, id, J(ids.map((m) => ({ id: m, name: m }))), now, now, now);
addApi("anthropic", "anthropic", ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
addApi("openai", "openai", ["gpt-7-sol", "gpt-7-luna", "gpt-7-codex", "gpt-7-codex-mini"]);

// Hai tài khoản cùng đăng nhập gói Claude (CLI giả lập); B đã bị hãng từ chối Claude Code (như gói Free).
const mk = (n) => AU.createUser({ email: `orchcode-${n}-${now}@synchro.test`, name: n, verified: true });
const ua = mk("a"), ub = mk("b");
for (const u of [ua, ub]) {
  const env = A.engineEnv("claude", u.id);
  const cdir = env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME, ".claude");
  fs.mkdirSync(cdir, { recursive: true }); fs.writeFileSync(path.join(cdir, ".mock-login"), "1");
  fs.writeFileSync(path.join(DATA, "engine-tokens", `claude-${A.safeScope(u.id)}.login`), "1");
}
await S.noteNoAgent("claude", ub.id, null);

const isCoding = (k) => k.startsWith("sub-claude/") || /codex/.test(k);
console.log("1. Đội hình code theo từng tài khoản");
const la = await LU.lineupFor(ua, "code");
ok(la.some((k) => k.startsWith("sub-claude/")), "tài khoản A: thành viên chạy trong Claude Code của gói", la);
ok(la.length > 0 && la.every(isCoding), "tài khoản A: chỉ agent / model viết code (không model thường)", la);
ok(la.includes("openai/gpt-7-codex") && !la.includes("openai/gpt-7-sol"),
  "OpenAI: model riêng cho code của khóa API, không model thường", la);
const lb = await LU.lineupFor(ub, "code");
ok(lb.length > 0 && !lb.some((k) => k.startsWith("sub-claude/")) && lb.every(isCoding),
  "tài khoản B (gói không có Claude Code): không gọi Claude Code, còn model viết code khác (codex) thì dùng chúng", lb);
const chat = await LU.lineupFor(ua, "chat");
ok(!chat.some((k) => /codex/.test(k)) && chat.includes("openai/gpt-7-sol"),
  "khung chat vẫn đội hình chat: không model chỉ Code thấy", chat);
const led = await LU.lineupFor(ua, "code", undefined, "openai/gpt-7-sol");
ok(led[0] === "openai/gpt-7-sol" && la.every((k) => led.includes(k)),
  "model của lượt (chọn tay, không phải model viết code) vẫn ở đội hình để làm trưởng nhóm", led);
// Code không workspace, chọn tay model thường (bộ chọn của Code vẫn liệt kê): vẫn dẫn được nhóm như lượt agent.
const setA = await CM.codeModels(ua);
ok(LU.pickable("openai/gpt-7-sol", chat, setA) && !setA.allowed.includes("openai/gpt-7-sol"),
  "Code, chọn tay model thường ngoài đội hình code: vẫn dẫn nhóm (có trong danh sách chat)", setA.allowed);
ok(LU.pickable("openai/gpt-7-codex", chat, setA) && !chat.includes("openai/gpt-7-codex"),
  "Code, chọn tay model chỉ Code có: dẫn nhóm (có trong đội hình code)");
ok(!LU.pickable("x/none", chat, setA) && !LU.pickable("openai/gpt-7-codex", chat),
  "model không có ở danh sách nào (hay model chỉ Code có ở khung chat): không dẫn nhóm");
const given = await LU.lineupFor(ua, "code", undefined, undefined, { allowed: ["x/a", "x/b"], usable: ["x/b"] });
ok(J(given) === J(["x/b"]), "đội hình code nơi gọi đã đọc được dùng thẳng, không dựng lại", given);
const names = (await CM.codeModels(ua)).names;
ok(names.get("openai/gpt-7-codex") === "gpt-7-codex", "tên model chỉ Code thấy có trong danh sách tên của Code",
  [...names.keys()]);

console.log("2. Nhóm ở Code chọn trong đội hình code");
const teamOf = (u, list, lead) => {
  const members = list.map((k) => O.memberOf(u, k));
  return { members, team: AS.pickTeam(members, lead, true, { surface: "code" }) };
};
const ta = teamOf(ua, la, "sub-claude/opus");
ok(ta.team?.boss === "sub-claude/opus" && isCoding(ta.team.manager), "A: trưởng nhóm và quản lý là model viết code",
  ta.team);
const tk = (id, needs, role = "staff") => ({ id, title: id, role, needs, size: "m", do: "x", out: "", deps: [] });
const tasks = [tk("api", ["code"]), tk("test", ["code", "reason"]), tk("doc", ["write_vi"], "intern")];
const pa = AS.assign(tasks, [["api", "test", "doc"]], ta.members, ta.team, "code");
ok(Object.values(pa).every((p) => isCoding(p.model) && p.alt.every(isCoding)),
  "A: mọi nhánh (cả dự phòng) giao cho agent / model viết code", pa);

console.log("2a. Tự động chọn model nhỏ rồi chia nhóm: trưởng nhóm đủ sức dẫn và chạy lượt");
{
  const msgs = [{ role: "user", content: "sửa lỗi chính tả trong README" }];
  const auto = await AT.pickAgentModel(ua, "auto", msgs, "auto", 0, { code: true });
  const hand = await AT.pickAgentModel(ua, "sub-claude/haiku", msgs, "auto", 0, { code: true });
  ok(auto.auto === true && !hand.auto && hand.model === "sub-claude/haiku", "biết lượt nào do Tự động chọn model",
    { auto, hand });
  const members = la.map((k) => O.memberOf(ua, k)), at = (lock) => AS.pickTeam(members, hand.model, lock,
    { surface: "code", level: 2 }).boss;
  const boss = at(false);
  ok(at(true) === hand.model && boss === "sub-claude/opus", "chọn tay thì giữ model đó, Tự động thì Opus dẫn", boss);
  const led2 = await AT.leadPick(ua, { ...hand, auto: true }, boss);
  ok(led2.model === boss && led2.plan && led2.auto && led2.effort === hand.effort, "lượt chạy bằng trưởng nhóm", led2);
  const warn = console.warn, notes = [];
  console.warn = (...a) => { notes.push(a.join(" ")); };
  const kept = await AT.leadPick(ua, hand, "gone/model-x");
  console.warn = warn;
  ok(kept === hand && notes.length === 1, "trưởng nhóm không còn dùng được: giữ model cũ, có ghi nhật ký", notes);
}

console.log("2b. Máy chủ không có model riêng cho code: B dùng model thường của Claude, A vẫn Claude Code");
AU.db().prepare("DELETE FROM api_providers WHERE id = 'openai'").run();
const la2 = await LU.lineupFor(ua, "code"), lb2 = await LU.lineupFor(ub, "code");
ok(la2.length > 0 && la2.every((k) => k.startsWith("sub-claude/")), "A: chỉ Claude Code của gói", la2);
ok(lb2.length > 0 && lb2.every((k) => k.startsWith("anthropic/")),
  "B: model thường của Claude (khóa API) thay Claude Code, đúng như Tự động của Code chọn cho B", lb2);
// Model của lượt B: pickAgentModel đã đổi sang model thường (sự kiện swap) trước khi nhóm chạy.
const leadB = await CM.codeFallback(ub, "sub-claude/opus");
const tb = teamOf(ub, await LU.lineupFor(ub, "code", undefined, leadB), leadB);
const pb = AS.assign(tasks, [["api", "test", "doc"]], tb.members, tb.team, "code");
ok(!!leadB && tb.team?.boss === leadB
  && Object.values(pb).every((p) => [p.model, ...p.alt].every((k) => lb2.includes(k) || k === leadB)),
  "B: trưởng nhóm là model thay, nhánh chỉ giao cho model B dùng được ở Code", { leadB, team: tb.team, pb });

console.log("3. Thành viên bị gói từ chối giữa lượt: chạy lại bằng model thường cùng hãng");
const c0 = { model: "sub-claude/opus", system: "s", prompt: "p", effort: "medium", web: false, maxTokens: 100,
  timeoutMs: 1000, job: "orchestra" };
const seen = [];
const refuse = async (c) => {
  seen.push(c.model);
  if (c.model.startsWith("sub-")) throw new O.NotInPlan("Claude Code is not available on the Free plan.");
  return { text: `ok ${c.model}`, tokens: 10, usd: 0.001 };
};
const r = await O.withCodeFallback(ua, c0, refuse);
// Model thay theo quyền của chính tài khoản (khóa dùng chung có thể không cho model đắt nhất).
const altA = await CM.codeFallback(ua, "sub-claude/opus");
ok(altA?.startsWith("anthropic/") && r.via === altA && J(seen) === J(["sub-claude/opus", altA]),
  "Opus của gói bị từ chối: chạy lại ngay bằng model thường của Claude tài khoản dùng được, ghi model đã chạy",
  { r, seen, altA });
let err = null;
try { await O.withCodeFallback(ua, c0, refuse, true); } catch (e) { err = e; }
ok(err instanceof O.NotInPlan,
  "lượt chỉ dùng gói (tự sửa PR): không đổi sang khóa API, nhánh thử dự phòng như lỗi khác", err?.message);
// Ngân sách của nhóm đã giữ theo giá của gói (0): model khóa API thay phải giữ thêm theo giá của nó trước khi gọi.
err = null; seen.length = 0;
const asked = [];
try {
  await O.withCodeFallback(ua, { ...c0, reserve: (usd) => { asked.push(usd); return false; } }, refuse);
} catch (e) { err = e; }
ok(err instanceof O.NotInPlan && J(seen) === J(["sub-claude/opus"]) && asked.length === 1 && asked[0] > 0,
  "model thay vượt trần chi phí của nhóm: không gọi khóa API, nhánh thử dự phòng", { asked, seen, e: err?.message });
seen.length = 0;
const ok2 = await O.withCodeFallback(ua, { ...c0, reserve: () => true }, refuse);
ok(ok2.via === altA && seen.length === 2, "còn ngân sách: giữ thêm rồi chạy bằng model thay", { ok2, seen });
err = null;
try {
  await O.withCodeFallback(ua, c0, async () => { throw new Error("Gói trả lỗi 500."); });
} catch (e) { err = e; }
ok(err?.message === "Gói trả lỗi 500.", "lỗi khác (không phải gói thiếu agent): không đổi model", err?.message);
// Lời từ chối đã ghi (B, hay lời gọi trước của cùng lượt): không mở CLI của gói chỉ để bị từ chối lần nữa.
seen.length = 0;
const rb = await O.withCodeFallback(ub, c0, refuse);
const altB = await CM.codeFallback(ub, "sub-claude/opus");
ok(!!altB && rb.via === altB && J(seen) === J([altB]),
  "gói đã từ chối agent: chạy thẳng bằng model thay, không gọi gói lần nữa", { rb, seen, altB });
seen.length = 0; err = null;
try { await O.withCodeFallback(ub, c0, refuse, true); } catch (e) { err = e; }
ok(err instanceof O.NotInPlan && seen.length === 0,
  "gói đã từ chối, lượt chỉ dùng gói: không gọi gì, nhánh thử dự phòng", { seen, e: err?.message });

console.log("4. Thẻ của nhóm ghi nhánh chạy bằng model thay");
const pool = ["sub-claude/opus", "sub-claude/sonnet", "openai/gpt-7-codex"].map((k) => O.memberOf(ua, k));
const plan = J({ split: true, title: "Sửa API", tasks: [
  { id: "a", title: "Sửa API", role: "staff", needs: ["code"], size: "m", do: "sửa", deps: [] },
  { id: "b", title: "Viết test", role: "staff", needs: ["code"], size: "m", do: "test", deps: [] }] });
const viaOf = (k) => (k.startsWith("sub-claude/") ? `anthropic/claude-${k.split("/")[1]}-5-5` : undefined);
const learnt = [];
const out = await E.orchestrate({
  ask: "Sửa API rồi viết test", pool, team: { boss: "sub-claude/opus", manager: "openai/gpt-7-codex" },
  budget: { maxUsd: 1, maxCalls: 20, deadlineMs: 60_000, parallel: 2 }, surface: "code", patches: false,
}, {
  call: async (c) => {
    if (c.job === "orchestra-plan") return { text: plan, tokens: 5, usd: 0 };
    if (c.job === "orchestra-review") return { text: '{"reviews":[]}', tokens: 5, usd: 0 };
    // Mọi nhánh chạy trên gói Claude đều bị từ chối và chạy bằng model thường cùng hãng (withCodeFallback).
    return { text: "Nhận xét: ổn.", tokens: 5, usd: 0, ...(viaOf(c.model) ? { via: viaOf(c.model) } : {}) };
  },
  emit: () => {}, name: (k) => k, aborted: () => false,
  learn: (k) => { learnt.push(k); },
});
const onPlan = out.state.tasks.filter((t) => t.model.startsWith("sub-claude/"));
ok(out.ok && out.state.tasks.length === 2, "nhóm chạy xong hai nhánh", out.why);
ok(onPlan.every((t) => t.via === viaOf(t.model)), "nhánh giao cho gói Claude ghi model đã thật sự chạy (via)",
  out.state.tasks.map((t) => [t.id, t.model, t.via]));
ok(out.state.tasks.filter((t) => !t.model.startsWith("sub-claude/")).every((t) => !t.via),
  "nhánh không bị đổi model thì không ghi via", out.state.tasks);
ok(onPlan.every((t) => out.state.log?.some((l) => l.k === "alt" && l.t === t.id && l.m === t.via)),
  "nhật ký ghi lần đổi sang model thay của từng nhánh", out.state.log);
ok(learnt.length === 2 && !learnt.some((k) => k.startsWith("sub-claude/"))
  && onPlan.every((t) => learnt.includes(t.via)),
  "hồ sơ năng lực ghi cho model đã thật sự làm, không cho model gói bị từ chối", learnt);
ok(onPlan.every((t) => out.state.log?.some((l) => l.k === "done" && l.t === t.id && l.m === t.via)),
  "dòng xong việc ghi model đã thật sự làm", out.state.log);

console.log("5. Model thay trả chữ trống: không ghi via, nhánh chuyển sang dự phòng");
const tried = new Set(), learnt2 = [];
const empty = await E.orchestrate({
  ask: "Sửa API rồi viết test", pool, team: { boss: "sub-claude/opus", manager: "openai/gpt-7-codex" },
  budget: { maxUsd: 1, maxCalls: 20, deadlineMs: 60_000, parallel: 2 }, surface: "code", patches: false,
}, {
  call: async (c) => {
    if (c.job === "orchestra-plan") return { text: plan, tokens: 5, usd: 0 };
    if (c.job === "orchestra-review") return { text: '{"reviews":[]}', tokens: 5, usd: 0 };
    // Lần đầu mỗi nhánh: gói từ chối, model thay trả chữ trống; lần dự phòng chạy thẳng trên model được giao.
    const first = !tried.has(c.prompt);
    tried.add(c.prompt);
    return first
      ? { text: " ", tokens: 1, usd: 0, via: "anthropic/claude-sonnet-5-5" }
      : { text: "ổn", tokens: 5, usd: 0 };
  },
  emit: () => {}, name: (k) => k, aborted: () => false, learn: (k, _n, good) => { learnt2.push([k, good]); },
});
ok(empty.ok && empty.state.tasks.every((t) => t.status === "done" && !t.via),
  "nhánh làm xong trên model dự phòng, thẻ không còn ghi model thay cũ", empty.state.tasks);
ok(learnt2.filter(([, good]) => !good).every(([k]) => k === "anthropic/claude-sonnet-5-5")
  && learnt2.some(([, good]) => !good), "chữ trống được ghi cho model thay đã trả nó", learnt2);

console.log("6. Nhóm trưởng là gói, gói từ chối giữa lượt: lời gọi chạy lại theo trần tiền thấp của khóa API");
const held = [];
await E.orchestrate({
  ask: "Sửa API rồi viết test", pool, team: { boss: "sub-claude/opus", manager: "openai/gpt-7-codex" },
  budget: { maxUsd: 0.4, maxCalls: 20, deadlineMs: 60_000, parallel: 1, fallbackUsd: 0.15 }, surface: "code",
  patches: false,
}, {
  call: async (c) => {
    if (c.job === "orchestra-plan") return { text: plan, tokens: 5, usd: 0 };
    if (c.job !== "orchestra-review" && c.reserve) held.push(c.reserve(0.2), c.reserve(0.01));
    return { text: c.job === "orchestra-review" ? '{"reviews":[]}' : "ổn", tokens: 5, usd: 0 };
  },
  emit: () => {}, name: (k) => k, aborted: () => false,
});
ok(held.length >= 2 && held.every((v, i) => v === (i % 2 === 1)),
  "giữ thêm vượt trần của khóa API (0,15) bị từ chối dù trần của nhóm là 0,4; phần nhỏ thì được", held);

S.removeUserSubs(ua.id); S.removeUserSubs(ub.id);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
