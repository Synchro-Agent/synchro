// Orchestra là cách trả lời mặc định ở mọi đường có câu trả lời (đoạn chat thường, dự án, ẩn danh, studio, cuộc gọi
// giọng nói, Synchro Code, Autopilot, chọn tay model): luật chọn đường, câu đơn giản không thêm lời gọi nào, việc nhiều
// nhánh được chia, và ở Synchro Code thành viên chỉ nộp bản vá (không ai ngoài trưởng nhóm ghi workspace), bản vá được
// kiểm bằng git apply --check thật theo thứ tự, xung đột hiện trên thẻ. Không cần máy chủ: cơ sở dữ liệu tạm, git cục
// bộ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const J = (x) => JSON.stringify(x);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-orchpaths-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "orch-paths-key" });
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const M = await loadTs([
  "server/orchestra/decide", "server/orchestra/engine", "server/orchestra/patches", "router", "authstore",
  "orchestra/index", "agentteam", "agentturn", "server/orchestra/assign", "server/orchestra/flows",
]);
const AS = M["server/orchestra/assign"], FL = M["server/orchestra/flows"];
const AG = M.agentturn;
const D = M["server/orchestra/decide"], E = M["server/orchestra/engine"], PA = M["server/orchestra/patches"];
const R = M.router, AU = M.authstore, O = M["orchestra/index"], AT = M.agentteam;
const q = (text, o = {}) => ({ ...R.inputOfChat([{ role: "user", content: text }]), ...o });
const SIMPLE = "2+2 bằng mấy";
const MULTI = "Tìm hiểu thị trường xe điện ở Việt Nam năm 2025 (doanh số, các hãng chính, chính sách ưu đãi) rồi viết"
  + " báo cáo 2 trang có bảng so sánh và khuyến nghị cho nhà đầu tư";

console.log("1. Mọi đường có câu trả lời đều qua Orchestra");
const bodies = {
  "đoạn chat thường": { model: "auto", skills: true, feature: "chat" },
  "đoạn chat dự án": { model: "auto", skills: true, project: 3, system: "Luật dự án" },
  "đoạn chat ẩn danh": { model: "auto", skills: true, incognito: true },
  "studio thiết kế": { model: "auto", skills: true, studio: "design" },
  "cuộc gọi giọng nói": { model: "auto", effort: "low", system: "Bạn là trợ lý gọi điện" },
  "Synchro Code không workspace": { model: "auto", skills: true, feature: "code" },
  "chọn tay model": { model: "sub-claude/sonnet", skills: true },
  "Autopilot": { model: "auto", skills: true, task: { id: "t1" } },
};
for (const [k, b] of Object.entries(bodies)) ok(D.orchOk(b), `${k}: Orchestra áp dụng`);
ok(!D.orchOk({ feature: "artifact" }), "AI bên trong artifact: không phải câu trả lời của Synchro, không chia");
ok(!D.orchOk({ model: "auto", skills: true, estimate: true }), "bàn trộn ngữ cảnh chỉ ước lượng: không chia");

console.log("2. Có chia hay không: câu đơn giản một model, việc nhiều nhánh chia (cả studio)");
for (const o of [{}, { studio: true }, { turns: 6 }]) {
  ok(!D.shouldSplit(q(SIMPLE, o), { pool: 5 }).split, `câu đơn giản không chia ${J(o)}`);
  ok(D.shouldSplit(q(MULTI, o), { pool: 5 }).split, `việc nhiều nhánh được chia ${J(o)}`);
}
for (const t of ["Thiết kế logo cho quán cà phê của mình", "Làm slide giới thiệu công ty 5 trang"]) {
  ok(!D.shouldSplit(q(t, { studio: true }), { pool: 5 }).split, `studio, việc một nhánh không chia: "${t}"`);
}
ok(D.shouldSplit(q(MULTI, { images: 1, attachments: 1 }), { pool: 5 }).split,
  "có ảnh, việc nhiều nhánh: vẫn chia (trưởng nhóm đọc ảnh, thành viên làm phần không cần ảnh)");

console.log("3. Câu đơn giản: không thêm lời gọi, không chờ");
const user = AU.createUser({ email: `orchp${Date.now()}@synchro.test`, name: "orchp", verified: true });
const pool = ["sub-claude/opus", "sub-claude/haiku", "sub-codex/gpt-6-sol", "openai/gpt-6-luna"];
let calls = 0;
const spy = { emit: () => { calls++; }, status: () => { calls++; } };
let t0 = performance.now();
for (const lineup of ["chat", "code"]) {
  const r = await O.orchestraTurn({
    user, q: q(SIMPLE), messages: [{ role: "user", content: SIMPLE }], pool, name: (k) => k, routed: pool[0], lineup,
    ...spy,
  });
  ok(r === null, `orchestraTurn (${lineup}) trả null: chạy một model như trước`, r);
}
const locked = await O.orchestraTurn({
  user, q: q(SIMPLE), messages: [], pool, name: (k) => k, routed: "sub-claude/haiku", lock: true, ...spy,
});
ok(locked === null, "chọn tay model, câu đơn giản: không chia");
const code = await AT.codeTeam({
  user, read: AT.cloudReader(user.id, "s1"), model: pool[0], q: q("Sửa lỗi chính tả trong README"), messages: [], rules: "",
  emit: () => { calls++; }, signal: new AbortController().signal,
});
ok(code === null, "Synchro Code, việc một nhánh: không chia, không đọc workspace", code);
ok(calls === 0 && performance.now() - t0 < 500, "không báo sơ đồ, không tốn thời gian chờ",
  { calls, ms: performance.now() - t0 });

console.log("3b. Ảnh ở Synchro Code, chọn tay model, chỉ gói");
const SHOT = "Đọc ảnh chụp màn hình lỗi đính kèm, tìm nguyên nhân trong src/api.ts rồi sửa lỗi, viết kiểm thử cho cả"
  + " hai phần và kiểm tra lại toàn bộ";
const files0 = [{ id: "u1", name: "loi.png" }, { id: "u2", name: "log.txt" }, { id: "u3", name: "src", folder: true }];
ok(J(AG.mediaOf(files0)) === J({ images: 1, files: 2 }), "đếm ảnh và tệp khác người dùng gửi kèm", AG.mediaOf(files0));
const shotAsk = AG.agentAsk([{ role: "user", content: SHOT }], 1, AG.mediaOf([files0[0]]));
ok(shotAsk.images === 1 && D.shouldSplit(shotAsk, { pool: 5 }).split,
  "lượt Code có ảnh: luật chia biết có ảnh (chữ của yêu cầu vẫn có nhiều nhánh)", shotAsk);
calls = 0;
const codex = "openai/gpt-6-codex";
const shotTeam = await O.orchestraTurn({
  user, q: shotAsk, messages: [], pool: [codex, ...pool], name: (k) => k, routed: codex, lock: true, surface: "code",
  ...spy,
});
ok(shotTeam === null && calls === 0,
  "lượt Code có ảnh mà model của lượt không đọc được ảnh: không chia, thành viên không phải sửa mù", shotTeam);
const notIn = await O.orchestraTurn({
  user, q: q(MULTI), messages: [], pool, name: (k) => k, routed: "sub-grok/grok-5", lock: true, ...spy,
});
ok(notIn === null && calls === 0, "model chọn tay không có trong đội hình: chạy đúng model đó, không chia", notIn);
const plansOnly = await O.orchestraTurn({
  user, q: q(MULTI), messages: [], pool: ["sub-claude/opus", "openai/gpt-6-luna", "google/gemini-3.8-flash"],
  name: (k) => k, routed: "sub-claude/opus", lock: true, plansOnly: true, ...spy,
});
ok(plansOnly === null && calls === 0, "chọn model của gói: thành viên chỉ là gói (một gói thì không chia)", plansOnly);
// Code không workspace, Tự động, đã hết hạn mức chi phí API: đội hình code (gồm codex của khóa API) cũng chỉ còn gói.
const codeSet = ["sub-claude/opus", "openai/gpt-6-codex", "openai/gpt-6-codex-mini"];
const codePlans = await O.orchestraTurn({
  user, q: q(MULTI), messages: [], lineup: "code", code: { allowed: codeSet, usable: codeSet },
  name: (k) => k, routed: "sub-claude/opus", plansOnly: true, ...spy,
});
ok(codePlans === null && calls === 0, "hết hạn mức API ở Code: model khóa API không vào nhóm (một gói thì không chia)",
  codePlans);
ok(AT.readOnlyMode("plan") && AT.readOnlyMode("debug") && !AT.readOnlyMode("code") && !AT.readOnlyMode("auto")
  && !AT.readOnlyMode(undefined), "chế độ Architect/Plan và Debug: thành viên chỉ phân tích");

console.log("3c. Đội hình code toàn model chỉ viết code");
const C0 = (await loadTs(["server/orchestra/profile"]))["server/orchestra/profile"];
const cm = (key, level) => ({
  key, vendor: key.split("/")[0], cli: null, caps: C0.baseCaps(key), level, usdPer1k: 0.002, low: false,
  credit: false, codeOnly: true, steady: true,
});
const coders = [cm("openai/gpt-6-codex", 2), cm("openai/gpt-6-codex-mini", 0), cm("xai/grok-build-1", 1)];
const codeLead = AS.pickTeam(coders, "openai/gpt-6-codex", true, { surface: "code" });
ok(codeLead?.boss === "openai/gpt-6-codex" && codeLead.manager !== codeLead.boss,
  "Synchro Code, đội hình toàn model chỉ viết code: vẫn có trưởng nhóm và quản lý", codeLead);
ok(AS.pickTeam(coders, "openai/gpt-6-codex", true) === null, "khung chat: model chỉ viết code không làm trưởng nhóm");
const tk = (id, needs) => ({ id, title: id, role: "intern", needs, size: "s", do: "x", out: "", deps: [] });
const codePick = AS.assign([tk("r", ["reason"]), tk("w", ["write_vi"])], [["r", "w"]], coders, codeLead, "code");
ok(codePick.r && codePick.w, "Synchro Code: model chỉ viết code nhận cả nhánh đọc / phân tích", codePick);

console.log("4. Synchro Code: tệp được nhắc trong yêu cầu");
const files = ["src/app.ts", "src/util/date.ts", "README.md", "tests/app.test.ts"];
ok(J(AT.namedFiles("Sửa src/app.ts và date.ts, thêm test cho app", files)) === J(["src/app.ts", "src/util/date.ts"]),
  "lấy đúng tệp có trong repo (đường dẫn đủ hay tên tệp)", AT.namedFiles("Sửa src/app.ts và date.ts", files));
ok(AT.namedFiles("viết lại toàn bộ", files).length === 0, "không nhắc tệp nào: không đọc tệp");

console.log("5. Bản vá: git apply --check thật, theo thứ tự, không ghi gì");
const repo = path.join(tmp, "repo");
fs.mkdirSync(repo);
const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8" });
git("init", "-q");
fs.writeFileSync(path.join(repo, "a.txt"), "dòng 1\ndòng 2\ndòng 3\ndòng 4\n");
fs.writeFileSync(path.join(repo, "b.txt"), "x\ny\n");
git("add", "."); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
const before = fs.readFileSync(path.join(repo, "a.txt"), "utf8");
const diffOf = (file, edit) => {
  const p = path.join(repo, file), old = fs.readFileSync(p, "utf8");
  fs.writeFileSync(p, edit(old));
  const d = git("diff", "--", file);
  fs.writeFileSync(p, old);
  return d;
};
const p1 = diffOf("a.txt", (s) => s.replace("dòng 2", "dòng hai"));
const p2 = diffOf("a.txt", (s) => s.replace("dòng 2", "dòng II"));
const p3 = diffOf("b.txt", (s) => s.replace("y", "z"));
const p4 = p1.replace(/dòng 1/g, "không có dòng này");
const apply = (patch) => new Promise((res) => {
  const c = spawn("git", ["apply", "--check", "--recount", "-"], { cwd: repo });
  let err = "";
  c.stderr.on("data", (x) => { err += x; });
  c.on("close", (code) => res({ ok: code === 0, err }));
  c.stdin.end(patch);
});
const checks = await PA.checkPatches(
  [{ id: "t1", diff: p1 }, { id: "t2", diff: p2 }, { id: "t3", diff: p3 }, { id: "t4", diff: p4 }], apply,
);
const by = Object.fromEntries(checks.map((c) => [c.id, c]));
ok(by.t1.ok && by.t3.ok, "bản vá khớp và không đụng nhau: áp được", checks);
ok(!by.t2.ok && by.t2.with === "t1" && by.t2.file === "a.txt", "hai nhánh sửa cùng chỗ: nhánh sau báo xung đột với t1",
  by.t2);
ok(!by.t4.ok && !by.t4.with, "bản vá không khớp tệp hiện tại: báo không khớp, không đổ cho nhánh khác", by.t4);
ok(fs.readFileSync(path.join(repo, "a.txt"), "utf8") === before && git("status", "--porcelain") === "",
  "kiểm xong workspace không đổi gì (không ghi tệp, không ghi index)", git("status", "--porcelain"));
ok(PA.patchOf(`Đây là bản vá:\n\`\`\`diff\n${p3}\`\`\`\nXong.`) === p3, "lấy bản vá trong khối ```diff");
ok(PA.patchOf(`Bản vá:\n${p3}`) === p3, "lấy bản vá không bọc khối");
ok(PA.patchOf("Chỉ phân tích, không đổi code.") === "", "nhánh chỉ phân tích: không có bản vá");

console.log("6. Bộ chạy ở Synchro Code: thành viên nộp bản vá, trưởng nhóm là người duy nhất áp");
const PLAN = J({ split: true, title: "Sửa a.txt và b.txt", tasks: [
  { id: "t1", title: "Sửa dòng 2", role: "staff", needs: ["code"], size: "m", do: "đổi dòng 2", deps: [] },
  { id: "t2", title: "Sửa dòng 2 kiểu khác", role: "staff", needs: ["code"], size: "m", do: "đổi dòng 2", deps: [] },
  { id: "t3", title: "Sửa b.txt", role: "intern", needs: ["code"], size: "s", do: "đổi y", deps: [] },
  { id: "t4", title: "Rà soát", role: "intern", needs: ["reason"], size: "s", do: "đọc và nhận xét", deps: [] },
] });
const PATCH = { t1: p1, t2: p2, t3: p3 };
const C = await loadTs(["server/orchestra/profile"]);
const caps = C["server/orchestra/profile"].baseCaps;
const mem = (key, o = {}) => ({
  key, vendor: key.includes("claude") ? "anthropic" : "openai", cli: /^sub-(\w+)/.exec(key)?.[1] ?? null,
  caps: caps(key), level: /haiku|luna/.test(key) ? 0 : /sol|sonnet/.test(key) ? 1 : 2, usdPer1k: 0, low: false,
  credit: false, codeOnly: false, steady: true, ...o,
});
const team = { boss: "sub-claude/opus", manager: "sub-codex/gpt-6-sol" };
const members = [mem("sub-claude/opus"), mem("sub-claude/sonnet"), mem("sub-codex/gpt-6-sol"), mem("sub-claude/haiku")];
const log = [], states = [], seen = [];
const out = await E.orchestrate({
  ask: "Sửa a.txt và b.txt", pool: members, team, surface: "code", src: "--- a.txt ---\ndòng 1\ndòng 2\n",
  rules: "Luật dự án: không đổi tên tệp", budget: { maxUsd: 1, maxCalls: 20, deadlineMs: 60_000, parallel: 3 },
}, {
  call: async (c) => {
    log.push(c);
    if (c.job === "orchestra-plan") return { text: PLAN, tokens: 10, usd: 0 };
    if (c.job === "orchestra-review") return { text: '{"reviews":[]}', tokens: 5, usd: 0 };
    const id = /<phan_viec id="(\w+)"/.exec(c.prompt)[1];
    return { text: PATCH[id] ? `Bản vá:\n\`\`\`diff\n${PATCH[id]}\`\`\`` : "Nhận xét: ổn.", tokens: 20, usd: 0 };
  },
  emit: (s) => states.push(s), name: (k) => k.split("/").pop(), aborted: () => false,
  checkPatches: (items) => { seen.push(items.map((x) => x.id)); return PA.checkPatches(items, apply); },
});
const work = log.filter((c) => c.job === "orchestra");
ok(out.ok && work.length === 4, "bốn nhánh chạy, việc thành công", out.why);
ok(work.every((c) => /không có công cụ và không sửa được tệp/.test(c.system) && /```diff/.test(c.system)),
  "thành viên được dặn: không công cụ, không sửa tệp, nộp bản vá", work[0]?.system);
ok(work.every((c) => c.prompt.includes("<ma_nguon>") && c.prompt.includes("dòng 2")),
  "thành viên nhận mã nguồn chỉ đọc");
ok(work.every((c) => c.system.includes("không đổi tên tệp")) && log[0].system.includes("không đổi tên tệp"),
  "luật dự án tới cả trưởng nhóm lúc chia việc lẫn từng thành viên");
ok(log[0].prompt.includes("Levitate") && /không sửa được tệp/.test(log[0].prompt),
  "trưởng nhóm được dặn chia sao cho thành viên chỉ nộp bản vá");
ok(J(seen) === J([["t1", "t2", "t3"]]), "kiểm đúng các nhánh có bản vá, theo thứ tự kế hoạch", seen);
const last = states.at(-1);
const t2 = last.tasks.find((t) => t.id === "t2");
ok(t2.conflict && /Xung đột với nhánh t1: a\.txt/.test(t2.note), "xung đột hiện thẳng trên nhánh", t2);
ok(last.log.some((l) => l.k === "conflict" && l.t === "t2"), "nhật ký của nhóm ghi xung đột", last.log);
ok(last.title === "Sửa a.txt và b.txt" && last.surface === "code", "tên việc do trưởng nhóm đặt", last.title);
const block = E.teamBlock(out.plan, out.results, true);
ok(block.includes('xung_dot="Xung đột với nhánh t1: a.txt"') && /người duy nhất/.test(block)
  && block.indexOf('id="t1"') < block.indexOf('id="t2"'),
  "khối cho trưởng nhóm: bản vá theo thứ tự, ghi rõ xung đột, chỉ trưởng nhóm sửa workspace", block.slice(0, 900));
ok(fs.readFileSync(path.join(repo, "a.txt"), "utf8") === before, "cả lượt nhóm không ghi workspace");
ok(work.every((c) => /"files"/.test(log[0].prompt)), "trưởng nhóm được dặn ghi các tệp mỗi nhánh cần xem");

console.log("6b. Tệp kế hoạch ghi cho từng nhánh, bản vá không kiểm được, chế độ chỉ phân tích");
const PLANF = J({ split: true, tasks: [
  { id: "t1", title: "Sửa a", role: "staff", needs: ["code"], size: "m", do: "đổi dòng 2", deps: [],
    files: ["a.txt", "../ngoai.txt", "/etc/passwd"] },
  { id: "t2", title: "Sửa b", role: "intern", needs: ["code"], size: "s", do: "đổi y", deps: [], files: ["b.txt"] },
] });
const fcall = (plan, got) => async (c) => {
  got.push(c);
  if (c.job === "orchestra-plan") return { text: plan, tokens: 10, usd: 0 };
  if (c.job === "orchestra-review") return { text: '{"reviews":[]}', tokens: 5, usd: 0 };
  const id = /<phan_viec id="(\w+)"/.exec(c.prompt)[1];
  return { text: `\`\`\`diff\n${id === "t1" ? p1 : p3}\`\`\``, tokens: 20, usd: 0 };
};
const got = [], asked = [];
const outF = await E.orchestrate({
  ask: "Sửa a.txt và b.txt", pool: members, team, surface: "code", src: "Tệp trong repo:\na.txt\nb.txt",
  budget: { maxUsd: 1, maxCalls: 20, deadlineMs: 60_000, parallel: 3 },
}, {
  call: fcall(PLANF, got), emit: () => {}, name: (k) => k, aborted: () => false,
  readFiles: async (paths) => { asked.push(...paths); return paths.map((p) => ({ path: p, text: `NỘI DUNG ${p}` })); },
  checkPatches: async () => { throw new Error("workspace tạm lỗi"); },
});
const w1 = got.find((c) => c.job === "orchestra" && c.prompt.includes('id="t1"'));
const w2 = got.find((c) => c.job === "orchestra" && c.prompt.includes('id="t2"'));
ok(J(asked.sort()) === J(["a.txt", "b.txt"]), "chỉ đọc tệp trong repo mà kế hoạch ghi (bỏ đường dẫn ra ngoài)", asked);
ok(w1.prompt.includes("NỘI DUNG a.txt") && !w1.prompt.includes("NỘI DUNG b.txt")
  && w2.prompt.includes("NỘI DUNG b.txt"),
  "mỗi thành viên thấy đúng nội dung các tệp của nhánh mình", w1.prompt.slice(0, 400));
ok(outF.ok && outF.results.every((r) => r.unchecked) && outF.state.log.some((l) => l.k === "nocheck")
  && outF.state.tasks.every((t) => /chưa kiểm được/.test(t.note ?? "")),
  "không kiểm được bản vá: thẻ ghi rõ chưa kiểm, không giả là không có xung đột", outF.state);
const blockF = E.teamBlock(outF.plan, outF.results, true);
ok(/chua_kiem="1"/.test(blockF) && /chưa kiểm được/.test(blockF), "trưởng nhóm được báo bản vá chưa kiểm", blockF);
const gotR = [];
let checked = 0;
const outR = await E.orchestrate({
  ask: "Phân tích kiến trúc a.txt và b.txt", pool: members, team, surface: "code", patches: false,
  budget: { maxUsd: 1, maxCalls: 20, deadlineMs: 60_000, parallel: 3 },
}, {
  call: fcall(PLANF, gotR), emit: () => {}, name: (k) => k, aborted: () => false,
  checkPatches: async () => { checked++; return []; },
});
const readWork = gotR.filter((c) => c.job === "orchestra");
ok(outR.ok && readWork.every((c) => /KHÔNG viết bản vá/.test(c.system) && !/unified diff/.test(c.system))
  && /chỉ phân tích/.test(gotR[0].prompt) && !/"files"/.test(gotR[0].prompt) && checked === 0,
  "chế độ Architect/Plan: không đòi bản vá, không kiểm bản vá", readWork[0]?.system);
const blockR = E.teamBlock(outR.plan, outR.results, false);
ok(!/áp các bản vá/.test(blockR) && !/người duy nhất/.test(blockR),
  "chế độ chỉ phân tích: trưởng nhóm không được dặn áp bản vá vào workspace", blockR.slice(0, 600));

console.log("6c. Sau khi trưởng nhóm áp: bản vá nào chưa vào workspace");
const back = (patch) => new Promise((res) => {
  const c = spawn("git", ["apply", "--check", "-R", "--recount", "-"], { cwd: repo });
  c.on("close", (code) => res(code === 0));
  c.stdin.end(patch);
});
fs.writeFileSync(path.join(repo, "a.txt"), before.replace("dòng 2", "dòng hai"));
let miss = await PA.missingAfter([{ id: "t1", diff: p1 }, { id: "t3", diff: p3 }], back);
ok(J(miss) === J(["t3"]), "trưởng nhóm áp t1, bỏ sót t3: thẻ ghi t3 chưa vào workspace", miss);
fs.writeFileSync(path.join(repo, "b.txt"), "x\nz\n");
miss = await PA.missingAfter([{ id: "t1", diff: p1 }, { id: "t3", diff: p3 }], back);
ok(J(miss) === J([]), "áp đủ: không nhánh nào bị ghi thiếu", miss);
miss = await PA.missingAfter([{ id: "t1", diff: p1 }], async () => { throw new Error("hỏng"); });
ok(miss === null, "không kiểm lại được: không đoán, giữ thẻ như cũ");
git("checkout", "--", ".");

console.log("7. Bộ chạy ở khung chat: studio, tên việc, nhật ký");
const log2 = [], st2 = [];
const PLAN2 = J({ split: true, tasks: [
  { id: "a", title: "Số liệu", role: "intern", needs: ["reason"], size: "s", do: "x", deps: [] },
  { id: "b", title: "Dàn ý", role: "intern", needs: ["write_vi"], size: "s", do: "y", deps: [] },
] });
const out2 = await E.orchestrate({
  ask: "Làm slide giới thiệu sản phẩm mới cho buổi họp quý của công ty", pool: members, team, studio: true,
  budget: { maxUsd: 1, maxCalls: 20, deadlineMs: 60_000, parallel: 3 },
}, {
  call: async (c) => {
    log2.push(c);
    if (c.job === "orchestra-plan") return { text: PLAN2, tokens: 10, usd: 0 };
    if (c.job === "orchestra-review") return { text: '{"reviews":[{"id":"a","ok":false,"fix":"thiếu năm"}]}',
      tokens: 5, usd: 0 };
    return { text: "phần việc", tokens: 20, usd: 0 };
  },
  emit: (s) => st2.push(s), name: (k) => k, aborted: () => false,
});
ok(out2.ok && /KHÔNG nhánh nào tạo artifact/.test(log2[0].prompt), "studio: chỉ trưởng nhóm tạo sản phẩm");
ok(log2.filter((c) => c.job === "orchestra").every((c) => !/```diff/.test(c.system)), "khung chat: không đòi bản vá");
const fin = st2.at(-1);
ok(fin.title === "Làm slide giới thiệu sản phẩm mới cho buổi họp…", "trưởng nhóm không đặt tên: lấy các chữ đầu",
  fin.title);
const kinds = new Set(fin.log.map((l) => l.k));
ok(["assign", "start", "done", "redo", "review", "final"].every((k) => kinds.has(k))
  && fin.log.every((l) => l.at >= fin.started), "nhật ký: giao việc, bắt đầu, xong, trả lại, duyệt, viết câu trả lời",
fin.log);
ok(fin.log.at(-1).k === "final", "dòng cuối: trưởng nhóm viết câu trả lời", fin.log.at(-1));
ok(J(fin).length < 12_000, "bản chụp vừa sự kiện của lượt chạy (12 KB)", J(fin).length);

console.log("8. Synchro Code: thành viên chỉ nhận luật dự án, không nhận cách agent làm việc");
const sys = ["Chế độ Gỡ lỗi: mở đầu câu trả lời bằng <!-- mode:debug -->.", "Luật dự án: dùng TypeScript strict.",
  "Các giá trị dạng <REDACTED_KEY_N> là bí mật đã được che."].join("\n\n");
ok(AG.projectRules(sys) === "Luật dự án: dùng TypeScript strict.", "chỉ giữ đoạn luật dự án", AG.projectRules(sys));
ok(AG.projectRules("Chế độ Hỏi: chỉ trả lời.") === "", "không có luật dự án: thành viên không nhận gì thêm");

console.log("9. Bản chụp lúc dừng, chờ duyệt, danh sách việc ở máy chủ");
const base = { v: 1, phase: "work", members: [{ role: "boss", model: "m", name: "M", status: "idle", tokens: 0 },
  { role: "staff", model: "s", name: "S", status: "working", tokens: 0 }], tasks: [
  { id: "a", title: "A", role: "staff", model: "s", name: "S", status: "run", deps: [], tokens: 0 },
  { id: "b", title: "B", role: "staff", model: "s", name: "S", status: "done", deps: [], tokens: 0 },
  { id: "c", title: "C", role: "staff", model: "s", name: "S", status: "wait", deps: [], tokens: 0 }],
  tokens: 0, usd: 0, started: 1000, id: "g1", title: "Việc", log: [] };
const st = O.stopState(base, 5000);
ok(st.phase === "stopped" && st.ended === 5000 && J(st.tasks.map((t) => t.status)) === J(["skip", "done", "skip"])
  && st.members.every((m) => m.status !== "working"), "dừng: nhánh chưa xong thành bỏ qua, đồng hồ dừng", st);
const ps = O.pauseState({ ...base, phase: "final" }, 4000);
ok(ps.phase === "approval" && ps.paused === 4000 && !ps.ended, "chờ duyệt: đồng hồ dừng ở lúc chờ", ps);
const rs = O.resumeState(ps);
ok(rs.phase === "final" && rs.paused === undefined, "duyệt xong: trưởng nhóm viết tiếp", rs);
ok(O.finishState(ps, true, "x").paused === undefined, "xong sau khi chờ duyệt: bỏ mốc chờ");
FL.noteServerFlow("u1", "chat-7", { ...base, phase: "plan", tasks: [] }, 1000);
FL.noteServerFlow("u1", "code:3", { ...base, id: "g2", started: 2000 }, 2000);
let list = FL.listServerFlows("u1", 3000);
ok(list.length === 2 && list[0].id === "g2" && list[1].chat === "chat-7", "danh sách việc ở máy chủ", list);
FL.noteServerFlow("u1", "chat-7", { ...base, off: true }, 3000);
ok(FL.listServerFlows("u1", 3000).map((f) => f.id).join() === "g2", "nhóm không chia thì bỏ khỏi danh sách");
list = FL.listServerFlows("u1", 2000 + 31 * 60_000);
ok(list[0].phase === "stopped", "nhóm lâu không có tin mà chưa xong: ghi đã dừng", list);
ok(FL.listServerFlows("u2").length === 0, "danh sách riêng từng tài khoản");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
