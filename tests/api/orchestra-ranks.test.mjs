// Thứ bậc trong nhóm Orchestra theo sức thật của model, thử trên đội hình thật của nhiều kiểu tài khoản: không ai mạnh
// hơn trưởng nhóm (trừ khi trưởng nhóm là model chọn tay), việc nhỏ và vừa không tốn hạng mạnh nhất, phần lớn không về
// model yếu, hai đời của một dòng không cùng là thành viên, nhánh nào cũng có dự phòng, và vai trên sơ đồ khớp sức.
// Hồ sơ thành viên dựng bằng đúng hàm của máy chủ (memberOf), cơ sở dữ liệu tạm, không gọi model nào.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const J = (x) => JSON.stringify(x);
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : J(x)).slice(0, 900));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-orchranks-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "orch-ranks-key" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const M = await loadTs(["server/orchestra/assign", "server/orchestra/profile", "server/orchestra/plan",
  "server/orchestra/decide", "server/orchestra/engine", "orchestra/index", "router", "authstore"]);
const A = M["server/orchestra/assign"], C = M["server/orchestra/profile"], P = M["server/orchestra/plan"];
const D = M["server/orchestra/decide"], E = M["server/orchestra/engine"], O = M["orchestra/index"];
const R = M.router, AU = M.authstore;
const user = AU.createUser({ email: `ranks-${Date.now()}@synchro.test`, name: "r", verified: true });
const mem = (key, o = {}) => ({ ...O.memberOf(user, key, {}), low: false, ...o });
const team = (keys, o = {}) => keys.map((k) => mem(k, o));
const RANK = { intern: 0, staff: 1, manager: 2, boss: 3 };

const tk = (id, role, needs, size, deps = []) => ({ id, title: id, role, needs, size, do: "x", out: "", deps });
// Một kế hoạch đủ cỡ và vai: tra cứu, định dạng, soạn từng phần, phân tích khó.
const TASKS = [
  tk("find", "intern", ["search"], "s"), tk("list", "staff", ["write_vi"], "s"), tk("fmt", "intern", ["cost"], "m"),
  tk("part", "staff", ["write_vi"], "m"), tk("think", "staff", ["reason"], "m"), tk("code", "staff", ["code"], "l"),
  tk("deep", "manager", ["reason"], "l", ["find"]),
];
const LARGE = ["code", "deep"], SMALL = TASKS.map((t) => t.id).filter((id) => !LARGE.includes(id));

// Model điều phối của gói Gemini: có trong danh sách của tài khoản nhưng không bao giờ nhận việc.
const ORCH = ["sub-agy/gemini-pro-orchestrator", "sub-agy/gemini-pro-orchestrator-neon"];
/** Chọn đội, giao việc, trả về mọi thứ cần để so. */
const run = (pool, o = {}) => {
  const t = A.pickTeam(pool, o.routed, o.lock, { surface: o.surface, images: o.images, level: o.level });
  const picks = A.assign(TASKS, P.layers(TASKS), pool, t, o.surface);
  const used = Object.values(picks).map((p) => p.model);
  const manager = A.reviewerFor(pool, t, used, o.surface);
  const at = A.seats(pool, { ...t, manager }, TASKS.map((x) => ({ model: picks[x.id].model, role: x.role })));
  return { ...t, manager, picks, used, at };
};
const lv = (k) => C.levelOf(k);
/** Các luật đúng với mọi đội hình; trả danh sách luật bị vi phạm. */
const broken = (pool, r) => {
  const bad = [];
  const say = (c, x) => { if (!c) bad.push(x); };
  const crew = [...new Set([r.boss, r.manager, ...r.used])];
  if (!r.locked) say(crew.every((k) => lv(k) <= lv(r.boss)), "có người mạnh hơn trưởng nhóm");
  say(r.manager === r.boss || lv(r.manager) >= 1, "quản lý hạng nhanh");
  const others = r.used.filter((k) => k !== r.boss);
  say(r.manager === r.boss || lv(r.manager) >= Math.max(...others.map(lv), 0) - 1, "quản lý kém người nộp bài");
  for (const [k, role] of r.at) {
    for (const [k2, role2] of r.at) {
      if (r.locked && (k === r.boss || k2 === r.boss)) continue;
      say(!(lv(k) > lv(k2) && RANK[role] < RANK[role2]), `${k} (${role}) dưới ${k2} (${role2})`);
    }
  }
  const plans = pool.filter((m) => m.cli && !m.low && !m.credit && !ORCH.includes(m.key));
  const most = Math.max(...plans.map((m) => m.level));
  if (!r.locked && plans.length && most >= 2) {
    say(LARGE.every((id) => lv(r.picks[id].model) >= 2), "phần lớn về model yếu");
  }
  if (plans.some((m) => m.level === 1 || m.level === 2)) {
    say(SMALL.every((id) => lv(r.picks[id].model) < 3), "việc nhỏ về hạng mạnh nhất");
  }
  if (plans.length > 1) {
    say(Object.values(r.picks).every((p) => p.alt.length && !p.alt.includes(p.model)), "nhánh không có dự phòng");
  }
  return bad;
};
const check = (name, pool, o) => {
  const r = run(pool, o), bad = broken(pool, r);
  ok(!bad.length, `${name}: đúng mọi luật thứ bậc`, { bad, ...r, at: [...r.at] });
  return r;
};

console.log("1. Hạng và hồ sơ theo dòng model, đời sau tự nhận");
const LEVELS = {
  "sub-codex/gpt-6.3-astra": 3, "sub-codex/gpt-6.3-sol": 1, "sub-codex/gpt-6.2-luna": 0, "sub-grok/grok-4.7": 2,
  "anthropic/claude-opus-5-6": 2, "anthropic/claude-sonnet-5-6": 1, "sub-claude/haiku": 0, "sub-claude/fable": 3,
  "sub-agy/gemini-4-helium": 0, "sub-agy/gemini-4-hydrogen": 0, "sub-agy/gemini-4-neon": 1,
  "sub-agy/gemini-4-carbon": 2,
};
for (const [k, want] of Object.entries(LEVELS)) ok(lv(k) === want, `hạng của ${k}: ${want}`, lv(k));
for (const [a, b] of [["sub-codex/gpt-6.3-astra", "sub-codex/gpt-9-astra"],
  ["anthropic/claude-opus-5-6", "anthropic/claude-opus-8"], ["sub-agy/gemini-4-carbon", "sub-agy/gemini-6-carbon"]]) {
  ok(J(C.baseCaps(a)) === J(C.baseCaps(b)), `${b} nhận đúng hồ sơ của dòng`);
}
const cost = ["luna", "sol", "astra"].map((x) => C.baseCaps(`sub-codex/gpt-6.3-${x}`).cost);
ok(cost[0] > cost[1] && cost[1] > cost[2] + 2, "chi phí hạn mức của gói tăng rõ theo hạng", cost);

console.log("2. Hai đội hình thật từng bị xếp ngược");
const PROD1 = ["sub-codex/gpt-6.2-sol", "sub-codex/gpt-6.3-astra", "sub-codex/gpt-6.2-luna", "sub-grok/grok-4.7"];
const PROD2 = [...PROD1, "sub-codex/gpt-6.2-astra", "sub-codex/gpt-6.1-terra"];
let r = check("việc khó", team(PROD1), { routed: "sub-codex/gpt-6.2-sol", level: 3 });
ok(r.boss === "sub-codex/gpt-6.3-astra" && r.manager === "sub-grok/grok-4.7",
  "việc khó: Astra 6.3 dẫn nhóm, Grok (hãng khác) duyệt", r);
ok(r.picks.think.model === "sub-codex/gpt-6.2-sol", "việc vừa về Sol, quản lý không tự duyệt bài của mình", r);
ok(r.picks.deep.model === "sub-codex/gpt-6.3-astra", "phần suy luận khó nhất về model mạnh nhất, không về Grok", r);
r = check("việc vừa", team(PROD1), { routed: "sub-codex/gpt-6.2-sol", level: 2 });
ok(r.boss === "sub-grok/grok-4.7" && !r.used.includes("sub-codex/gpt-6.3-astra"),
  "việc vừa: hạng mạnh dẫn nhóm, không ai tốn hạn mức của Astra", r);
for (const level of [2, 3]) {
  r = check(`có hai đời Astra, mức ${level}`, team(PROD2), { routed: "sub-codex/gpt-6.2-sol", level });
  ok(!r.used.includes("sub-codex/gpt-6.2-astra") && r.boss !== "sub-codex/gpt-6.2-astra",
    "Astra đời cũ không phải thành viên khi có đời mới", r);
}
const alone = [mem("sub-codex/gpt-6.3-astra"), mem("sub-codex/gpt-6.2-astra")];
r = A.assign([TASKS[5]], [["code"]], alone, { boss: "sub-codex/gpt-6.3-astra", manager: "sub-codex/gpt-6.3-astra" });
ok(r.code.model === "sub-codex/gpt-6.3-astra" && r.code.alt[0] === "sub-codex/gpt-6.2-astra",
  "đời cũ chỉ là dự phòng", r);

console.log("3. Các kiểu tài khoản khác");
const CLAUDE = ["sub-claude/fable", "sub-claude/opus", "sub-claude/sonnet", "sub-claude/haiku"];
r = check("chỉ gói Claude", team(CLAUDE), { routed: "sub-claude/sonnet", level: 3 });
ok(r.boss === "sub-claude/opus" && ![r.manager, ...r.used].includes("sub-claude/fable"),
  "gói Claude: Opus dẫn nhóm, Fable (tính tiền ngoài gói) không tự nhận việc", r);
const GEMINI = ["sub-agy/gemini-4-carbon", "sub-agy/gemini-4-neon", "sub-agy/gemini-4-helium", ...ORCH];
r = check("chỉ gói Gemini", team(GEMINI), { routed: "sub-agy/gemini-4-neon", level: 3 });
ok(r.boss === "sub-agy/gemini-4-carbon" && r.picks.find.model === "sub-agy/gemini-4-helium",
  "gói Gemini: Carbon dẫn nhóm, tra cứu nhỏ về Helium", r);
for (const level of [2, 3]) {
  r = run(team(GEMINI), { routed: "sub-agy/gemini-4-neon", level });
  ok(![r.boss, r.manager, ...r.used, ...Object.values(r.picks).flatMap((p) => p.alt)].some((k) => ORCH.includes(k)),
    `model điều phối của gói Gemini không nhận việc (mức ${level})`, r);
  r = run(team([...GEMINI, "sub-agy/gemini-4-argon"]), { routed: "sub-agy/gemini-4-neon", level });
  ok(r.boss === "sub-agy/gemini-4-carbon" && !r.used.includes("sub-agy/gemini-4-argon"),
    `Argon (Neon đã thay) không dẫn nhóm, không nhận việc (mức ${level})`, r);
}
const autoPick = R.routeModel(R.inputOfChat([{ role: "user", content: "Viết báo cáo phân tích thị trường xe điện" }]),
  [...ORCH, "sub-agy/gemini-4-carbon", "sub-agy/gemini-4-neon"]);
ok(autoPick && ![autoPick.model, ...autoPick.alt].some((k) => ORCH.includes(k))
  && !ORCH.includes(R.sideModel([...ORCH, "sub-agy/gemini-4-carbon"])), "Tự động, việc phụ cũng không chọn", autoPick);
r = check("một model yếu của gói, một của khóa API", [mem("sub-claude/haiku"), mem("google/gemini-3.8-flash")],
  { routed: "sub-claude/haiku" });
ok(r.boss === "sub-claude/haiku", "tài khoản chỉ có model nhỏ: model đó dẫn nhóm", r);
r = check("khóa API, không gói nào", team(["google/gemini-3.8-flash", "openai/gpt-6-luna"]),
  { routed: "openai/gpt-6-luna" });
ok(Object.values(r.picks).every((p) => p.alt.length === 1), "hai model nhỏ của khóa API vẫn dự phòng cho nhau", r);
const MIXED = team(["sub-claude/opus", "sub-claude/sonnet", "sub-claude/haiku", "openai/gpt-6.3-astra",
  "google/gemini-3.8-flash"]);
r = check("gói và khóa API", MIXED, { routed: "sub-claude/sonnet", level: 3 });
ok([r.boss, r.manager, ...r.used].every((k) => k.startsWith("sub-")),
  "gói trước khóa API: không ai chạy khóa chung dù ở đó có hạng mạnh nhất", r);
// Gói chỉ có model lớn: "rẻ", "nhanh" không phải lý do gọi khóa API chung cho việc nhỏ.
const KEYS = ["openai/gpt-6-luna", "google/gemini-helium", "anthropic/claude-haiku-5-5", "openai/gpt-6.3-sol"];
for (const plan of ["sub-grok/grok-4.7", "sub-claude/opus", "sub-codex/gpt-6.3-astra"]) {
  const pool = team([plan, ...KEYS]), lead = { boss: plan, manager: plan };
  const jobs = [tk("a", "staff", ["cost"], "s"), tk("b", "staff", ["cost", "speed"], "s"),
    tk("c", "staff", ["write_vi", "cost"], "m"), tk("d", "intern", ["cost"], "s")];
  const got = A.assign(jobs, P.layers(jobs), pool, lead);
  ok(Object.values(got).every((p) => [p.model, ...p.alt].every((k) => k === plan)),
    `chỉ có ${plan}: việc nhỏ cần rẻ, nhanh vẫn về gói`, got);
}
r = A.assign([TASKS[5]], [["code"]], team(["sub-claude/haiku", "openai/gpt-6.3-astra"]),
  { boss: "openai/gpt-6.3-astra", manager: "openai/gpt-6.3-astra" });
ok(r.code.model === "openai/gpt-6.3-astra", "gói không đủ sức cho phần khó: khóa API vẫn được nhận", r);
const strained = team(PROD1).map((m) => (m.cli === "codex" ? { ...m, low: true } : m));
r = check("gói Codex sắp hết hạn mức", [...strained, ...team(["sub-claude/sonnet", "sub-claude/haiku"])],
  { routed: "sub-claude/sonnet", level: 3 });
ok(r.boss === "sub-grok/grok-4.7" && !r.used.some((k) => k.startsWith("sub-codex/")),
  "gói sắp hết hạn mức không dẫn nhóm, không nhận việc", r);
r = A.pickTeam([mem("sub-claude/opus", { sees: false }), mem("sub-claude/sonnet", { sees: true })],
  "sub-claude/sonnet", false, { images: true, level: 3 });
ok(r.boss === "sub-claude/sonnet", "lượt có ảnh: trưởng nhóm phải đọc được ảnh, dù có model mạnh hơn", r);
const CODERS = team(["sub-claude/opus", "sub-claude/sonnet", "sub-grok/grok-build-0.1", "openai/gpt-7-codex"]);
r = check("Synchro Code", CODERS, { routed: "sub-claude/opus", lock: true, surface: "code" });
ok(r.boss === "sub-claude/opus" && lv(r.picks.code.model) === 2, "Synchro Code: phần code lớn về model mạnh", r);

console.log("4. Model chọn tay");
r = check("chọn tay Sol", team(PROD1), { routed: "sub-codex/gpt-6.2-sol", lock: true });
ok(r.boss === "sub-codex/gpt-6.2-sol" && SMALL.every((id) => lv(r.picks[id].model) <= 1)
  && LARGE.every((id) => lv(r.picks[id].model) >= 2), "model mạnh hơn chỉ nhận phần lớn, khó", r);
ok(A.outranked(team(PROD1), r, r.used) && !A.outranked(team(PROD1), r, ["sub-codex/gpt-6.2-luna"]),
  "nhóm biết có thành viên mạnh hơn trưởng nhóm để nêu lý do");
r = check("chọn tay Astra đời cũ", team(PROD2), { routed: "sub-codex/gpt-6.2-astra", lock: true });
ok(![r.manager, ...r.used].includes("sub-codex/gpt-6.3-astra"), "đời mới cùng dòng không thành thành viên thứ hai", r);

console.log("5. Kết quả học được không dồn việc nhỏ lên hạng mạnh nhất");
const now = Date.now();
let L = {};
for (let i = 0; i < 30; i++) L = C.noteStat(L, "sub-codex/gpt-6.2-sol", ["write_vi"], i % 3 === 0, 30_000, now);
const hurt = (at) => {
  const caps = C.capsOf("sub-codex/gpt-6.2-sol", L, at);
  return [mem("sub-codex/gpt-6.3-astra"), mem("sub-codex/gpt-6.2-sol", { caps })];
};
const pair = { boss: "sub-codex/gpt-6.3-astra", manager: "sub-codex/gpt-6.2-sol" };
ok(hurt(now)[1].caps.write_vi < 7 && A.assign([TASKS[3]], [["part"]], hurt(now), pair).part.model.endsWith("-sol"),
  "Sol hay hỏng việc viết: việc vừa vẫn không về Astra", hurt(now)[1].caps);
const base = C.baseCaps("sub-codex/gpt-6.2-sol").write_vi;
ok(base - hurt(now + 90 * 86_400_000)[1].caps.write_vi < 0.2, "kết quả cũ phai dần, model được tin lại",
  [base, hurt(now + 90 * 86_400_000)[1].caps.write_vi]);
ok(C.capsOf("x/a", { "x/a": { code: { n: 10, ok: 0, ms: 0 } } }).code === C.baseCaps("x/a").code - 1,
  "bảng học lưu trước khi có mốc giờ: tính một nửa");

console.log("6. Hạng trưởng nhóm theo độ khó của việc");
const q = (text) => R.inputOfChat([{ role: "user", content: text }]);
const HARD = "Tìm hiểu thị trường xe điện ở Việt Nam năm 2025 (doanh số, các hãng chính, chính sách ưu đãi) rồi viết"
  + " báo cáo 2 trang có bảng so sánh và khuyến nghị cho nhà đầu tư";
const MID = "Research the top 5 project management tools, compare pricing and features, then write a recommendation"
  + " report for a 20-person startup";
ok(D.leadLevel(q(HARD)) === 3 && D.leadLevel(q(MID)) === 2, "việc khó: hạng mạnh nhất; việc vừa: hạng mạnh",
  [R.difficulty(q(HARD)), R.difficulty(q(MID))]);
ok(D.leadLevel(q(HARD), true) === 2, "việc chạy theo lịch: không lấy hạn mức của hạng mạnh nhất");

console.log("7. Mọi tổ hợp đội hình");
// Tổ hợp ngẫu nhiên có hạt cố định: chạy lại ra đúng các đội hình cũ.
let seed = 20261222;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const ALL = [...PROD2, ...CLAUDE, ...GEMINI, "openai/gpt-6.3-astra", "openai/gpt-6-luna", "anthropic/claude-opus-5-6",
  "anthropic/claude-sonnet-5-6", "google/gemini-3.8-flash", "xai/grok-4.7", "deepseek/deepseek-v4-pro"];
const seen = [];
for (let i = 0; i < 1500; i++) {
  const tired = ["codex", "claude", "grok", "agy"].filter(() => rnd() < 0.15);
  const pool = ALL.filter(() => rnd() < 0.4).map((k) => mem(k)).map((m) => ({ ...m, low: tired.includes(m.cli) }));
  const free = pool.filter((m) => !m.credit);
  if (free.length < 2) continue;
  const o = { routed: free[Math.floor(rnd() * free.length)].key, lock: rnd() < 0.3, level: rnd() < 0.5 ? 2 : 3 };
  const bad = broken(pool, run(pool, o));
  if (bad.length) seen.push({ bad, pool: pool.map((m) => (m.low ? `${m.key}!` : m.key)), o });
}
ok(!seen.length, "1.500 đội hình ngẫu nhiên: không đội nào phạm luật", { n: seen.length, first: seen[0] });

console.log("8. Sơ đồ trong lúc nhóm chạy");
const PLAN = J({ split: true, tasks: TASKS.map((t) => ({ ...t, do: `việc ${t.id}` })) });
const chart = async (pool, t, broke) => {
  const states = [];
  const out = await E.orchestrate({ ask: "việc lớn", pool, team: t,
    budget: { maxUsd: 1, maxCalls: 40, deadlineMs: 60_000, parallel: 3 } }, {
    call: async (c) => {
      if (c.job === "orchestra-plan") return { text: PLAN, tokens: 1, usd: 0 };
      if (c.job === "orchestra-review") return { text: '{"reviews":[]}', tokens: 1, usd: 0 };
      if (broke === c.model) throw new Error("lỗi giả");
      return { text: "xong", tokens: 1, usd: 0 };
    },
    emit: (s) => states.push(s), name: (k) => k.split("/").pop(), aborted: () => false,
  });
  return { out, states, last: states.at(-1) };
};
const inverted = (s, skipBoss) => s.members.some((a) => s.members.some((b) =>
  !(skipBoss && [a.role, b.role].includes("boss")) && lv(a.model) > lv(b.model) && RANK[a.role] < RANK[b.role]));
const p2 = team(PROD2);
const t2 = A.pickTeam(p2, "sub-codex/gpt-6.2-sol", false, { level: 3 });
let c = await chart(p2, t2);
ok(c.out.ok && c.states.every((s) => !inverted(s)) && !c.last.picked, "không bản chụp nào có vai ngược sức",
  c.last.members);
ok(new Set(c.last.members.map((m) => m.model)).size === c.last.members.length, "mỗi model một ô trên sơ đồ",
  c.last.members);
ok(c.last.tasks.every((t) => t.role === c.last.members.find((m) => m.model === t.model).role),
  "vai ở danh sách việc khớp vai trên sơ đồ", c.last.tasks);
c = await chart(p2, t2, "sub-codex/gpt-6.2-luna");
ok(c.out.ok && c.out.results.length === TASKS.length && c.states.every((s) => !inverted(s)),
  "một model hỏng: dự phòng làm thay, sơ đồ vẫn đúng thứ bậc", c.last.members);
c = await chart(p2, A.pickTeam(p2, "sub-codex/gpt-6.2-sol", true));
ok(c.last.picked === true && c.last.members[0].model === "sub-codex/gpt-6.2-sol" && !inverted(c.last, true),
  "trưởng nhóm chọn tay yếu hơn thành viên: sơ đồ nêu lý do", c.last);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
