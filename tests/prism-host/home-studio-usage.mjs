// SPDX-License-Identifier: GPL-3.0-only (kiểm thử phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Home Studio của Prism đọc đúng bản ghi lượt chạy của Synchro. Kiểm thử hành vi trên Synchro giả lập làn 2 đang chạy
// (http://localhost:3300, dữ liệu data-mock/):
//   1. bản ghi code_usage của tài khoản quản trị → dịch vụ hội thoại của Levitate (/api/code/prism/ls) → usage-core.js
//      nguyên văn của upstream (analyzeTrajectoryForUsage, aggregateUsageRollup) cho đúng số phiên, lời gọi, token,
//      phần agent con, tỉ lệ cache, ngày hoạt động và token theo model như cộng thẳng từ cơ sở dữ liệu;
//   2. hạn mức: mỗi bucket qua chuẩn hóa nguyên văn của Prism (normalizeRendererQuotaSummary rồi quotaMetrics của
//      pulse-dashboard) giữ đúng phần còn lại và giờ đặt lại;
//   3. tài khoản khác không thấy gì của tài khoản này (danh sách rỗng, quỹ đạo theo mã của người khác rỗng);
//   4. lần chụp mới nhất của tests/prism-ref (run.json, nếu có): ô số trên replica gốc và trên /code trùng nhau và
//      trùng số tính ở (1); tài khoản trống hiện 0. Chụp lại sau mỗi lần đổi giao diện:
//        PRISM_TREE=vendor/obsidian-prism PRISM_CODE=transport node tests/prism-ref/run.mjs
//      Bộ chụp ghi vào <PRISM_RUN>/inventory; bài này đọc đúng chỗ đó, nên không chấm nhầm một lần chụp cũ.
// Chạy: node --test tests/prism-host/home-studio-usage.mjs   (SYNCHRO_URL, SYNCHRO_DB, PRISM_RUN tùy chọn;
//   PRISM_HOME_RUN=<run.json>: chấm một lần chụp cụ thể)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { lsCall, lsSnapshot } from "../prism-ref/home-fixture.mjs";
import { quotaMetrics } from "../../vendor/obsidian-prism/vendor/pulse-dashboard/sidecars/panel/metrics.mjs";
import { normalizeRendererQuotaSummary }
  from "../../vendor/obsidian-prism/vendor/pulse-dashboard/sidecars/panel/renderer-rpc-normalizers.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const DB = process.env.SYNCHRO_DB ?? path.join(ROOT, "data-mock/synchro.db");
const RUN_JSON = process.env.PRISM_HOME_RUN
  ?? path.join(process.env.PRISM_RUN ?? path.join(ROOT, "../../refs-run"), "inventory/run.json");
const usageCore = createRequire(import.meta.url)(path.join(ROOT, "vendor/obsidian-prism/usage-core.js"));

// Mã số model như dịch vụ hội thoại của Levitate cấp (server/prismls.ts): 1000 + sha1(khóa) mod 1e6.
const modelEnum = (key) => 1000 + (createHash("sha1").update(key).digest().readUInt32BE(0) % 1_000_000);
const sql = (q, ...args) => JSON.parse(execFileSync("sqlite3", ["-json", DB,
  q.replace(/\?/g, () => `'${String(args.shift()).replace(/'/g, "''")}'`)], { encoding: "utf8" }) || "[]");

async function login(email, password, signup = false) {
  const H = { "content-type": "application/json", origin: BASE };
  if (signup) {
    await fetch(BASE + "/api/auth/signup", { method: "POST", headers: H,
      body: JSON.stringify({ email, password, profile: { fullName: "Home Studio Trống", birthDate: "2000-01-01" } }) });
  }
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: H,
    body: JSON.stringify({ email, password }) });
  const c = (r.headers.getSetCookie?.() ?? []).find((x) => x.startsWith("synchro_session="));
  assert.ok(c, `đăng nhập ${email} (${r.status})`);
  return c.split(";")[0].slice("synchro_session=".length);
}

const up = await fetch(BASE + "/api/models")
  .then(() => true, (e) => { console.warn("[home-studio] máy giả lập không trả lời:", e.message); return false; });
const skip = !up ? `Synchro giả lập làn 2 chưa chạy ở ${BASE}` : !existsSync(DB) ? `không có ${DB}` : false;

/** Số cộng thẳng từ code_usage của tài khoản quản trị (đúng định nghĩa của Prism: total = vào + cache + ra). Phiên đã
 *  xóa không còn trong danh sách hội thoại, nên cũng không tính ở đây. */
function fromDb(uid, nameOf) {
  const rows = sql(`SELECT sid, sub, at, model, input, output, cache_read, cache_write FROM code_usage u
    WHERE user_id = ? AND EXISTS (SELECT 1 FROM code_sessions s
      WHERE s.user_id = u.user_id AND s.id = u.sid AND s.deleted = 0)`, uid);
  const tot = (r) => r.input + r.output + r.cache_read + r.cache_write;
  const sum = (rs, f) => rs.reduce((a, r) => a + f(r), 0);
  const byModel = {};
  // Prism gộp theo tên hiển thị: gói đăng nhập và API của cùng một model là một hàng.
  for (const r of rows) byModel[nameOf(r.model)] = (byModel[nameOf(r.model)] ?? 0) + tot(r);
  return {
    rows, sessions: new Set(rows.map((r) => r.sid)).size, calls: rows.length, tokens: sum(rows, tot),
    subagentTokens: sum(rows.filter((r) => r.sub), tot),
    cacheHitRate: sum(rows, (r) => r.cache_read) / sum(rows, (r) => r.input + r.cache_read + r.cache_write),
    activeDays: new Set(rows.map((r) => usageCore.homeDayKey(new Date(r.at)))).size,
    modelTokens: Object.values(byModel).sort((a, b) => b - a),
  };
}

let ctx = null;
const setup = async () => {
  if (ctx) return ctx;
  const cookie = await login("admin@synchro.test", "synchro-mock-123");
  const uid = sql("SELECT id FROM users WHERE email = ?", "admin@synchro.test")[0].id;
  const snap = await lsSnapshot(BASE, cookie);
  const sums = snap.getAllCascadeTrajectories.trajectorySummaries;
  const recs = Object.entries(sums).map(([id, s]) => usageCore.analyzeTrajectoryForUsage(snap.traj[id], s, id));
  const agg = usageCore.aggregateUsageRollup(recs, "all", 0, false, new Date());
  // Tên hiển thị của từng model: danh sách model của tài khoản (getUserStatus); model không còn trong danh sách thì
  // lấy tên quỹ đạo ghi cho mã model đó.
  const names = new Map(snap.getUserStatus.userStatus.cascadeModelConfigData.clientModelConfigs
    .map((c) => [c.modelId, c.label]));
  const byEnum = new Map();
  for (const t of Object.values(snap.traj)) {
    for (const g of t.trajectory.generatorMetadata) byEnum.set(g.chatModel.model, g.chatModel.modelDisplayName);
  }
  const nameOf = (key) => names.get(key) ?? byEnum.get(modelEnum(key)) ?? key;
  return (ctx = { cookie, uid, snap, sums, recs, agg, db: fromDb(uid, nameOf) });
};

test("bản ghi lượt chạy của Synchro qua usage-core của Prism ra đúng số cộng từ cơ sở dữ liệu", { skip }, async () => {
  const { agg, db, sums } = await setup();
  assert.ok(db.calls > 0, "tài khoản quản trị giả lập phải có ít nhất một lượt có token (chạy một lượt /code trước)");
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/;
  for (const id of Object.keys(sums)) assert.match(id, GUID, "mã hội thoại là GUID (Prism bỏ qua mã khác)");
  assert.equal(agg.sessions, db.sessions, "số phiên (không tính agent con)");
  assert.equal(agg.calls, db.calls, "số lời gọi model");
  assert.equal(agg.tokens, db.tokens, "tổng token");
  assert.equal(agg.subagentTokens, db.subagentTokens, "token của agent con (Swarm)");
  assert.equal(agg.mainTokens, db.tokens - db.subagentTokens, "token của phiên chính");
  assert.ok(Math.abs(agg.cacheHitRate - db.cacheHitRate) < 1e-9, "tỉ lệ cache");
  assert.equal(agg.activeDays, db.activeDays, "ngày hoạt động");
  assert.deepEqual(agg.models.map((m) => m.tokens).sort((a, b) => b - a), db.modelTokens, "token theo model");
  assert.ok(agg.model, "model dùng nhiều nhất có tên hiển thị");
});

test("agent con của Orchestra là hội thoại con có cha là phiên, không tính thành phiên", { skip }, async () => {
  const { sums, recs, db } = await setup();
  const subs = Object.entries(sums).filter(([, s]) => s.trajectoryMetadata?.isSubagent);
  const subRows = db.rows.filter((r) => r.sub);
  assert.equal(subs.length, new Set(subRows.map((r) => `${r.sid}|${r.sub}`)).size, "mỗi agent con một hội thoại");
  for (const [id, s] of subs) {
    assert.ok(sums[s.parentConversationId], "cha của agent con có trong danh sách");
    assert.equal(recs.find((r) => r.cascadeId === id)?.subagent, true, `${id} được usage-core coi là agent con`);
  }
});

test("hạn mức của gói đăng nhập và của Synchro qua chuẩn hóa của Prism giữ đúng phần còn lại", { skip }, async () => {
  const { snap } = await setup();
  const raw = snap.retrieveUserQuotaSummary?.response?.groups ?? [];
  const groups = quotaMetrics(normalizeRendererQuotaSummary(snap.retrieveUserQuotaSummary));
  assert.equal(groups.length, raw.length, "mỗi nhóm của Synchro là một nhóm hạn mức của Prism");
  for (const [i, g] of groups.entries()) {
    assert.equal(g.name, raw[i].displayName);
    for (const w of ["5h", "weekly"]) {
      const b = raw[i].buckets.find((x) => x.window === w);
      if (!b) { assert.equal(g.windows[w].available, false); continue; }
      assert.equal(g.windows[w].available, true, `${g.name} ${w} có mặt`);
      assert.equal(g.windows[w].remaining, b.remaining.value, `${g.name} ${w}: phần còn lại`);
      assert.equal(g.windows[w].resetAt, b.resetTime ? new Date(b.resetTime).toISOString() : null, "giờ đặt lại");
    }
  }
});

test("tài khoản khác không thấy phiên hay quỹ đạo của tài khoản quản trị", { skip }, async () => {
  const { sums } = await setup();
  const other = await login("s11-empty@synchro.test", "Member-pass-123", true);
  const all = await lsCall(BASE, other, "getAllCascadeTrajectories");
  assert.deepEqual(all.trajectorySummaries, {});
  const someone = Object.keys(sums)[0];
  const t = await lsCall(BASE, other, "getCascadeTrajectory", { cascadeId: someone });
  assert.equal(t.trajectory.steps.length, 0);
  assert.equal(t.trajectory.generatorMetadata.length, 0);
  const bad = await fetch(BASE + "/api/code/prism/ls", { method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example", cookie: `synchro_session=${other}` },
    body: JSON.stringify({ method: "getAllCascadeTrajectories", body: {} }) });
  assert.ok(bad.status >= 400, "yêu cầu khác nguồn bị từ chối");
});

const SNAP_JSON = path.join(path.dirname(RUN_JSON), "home-snapshot.json");
const run = existsSync(RUN_JSON) ? JSON.parse(readFileSync(RUN_JSON, "utf8")) : null;
const shots = run?.states ?? null;
const shotSkip = !shots?.["home-studio-overview"] || !existsSync(SNAP_JSON)
  ? `chưa có lần chụp Home Studio (${RUN_JSON})` : false;

test("ảnh chụp: replica gốc và /code hiện cùng số, đúng số tính từ bản ghi", { skip: shotSkip }, async () => {
  // Số mong đợi tính bằng usage-core từ đúng câu trả lời của dịch vụ hội thoại lúc chụp (bản ghi có thể đã thêm sau).
  const snap = JSON.parse(readFileSync(SNAP_JSON, "utf8"));
  const sums = snap.getAllCascadeTrajectories.trajectorySummaries;
  const agg = usageCore.aggregateUsageRollup(Object.entries(sums)
    .map(([id, s]) => usageCore.analyzeTrajectoryForUsage(snap.traj[id], s, id)), "all", 0, false, new Date());
  // Ô đếm dùng đúng bộ định dạng của Prism (formatHomeCount: 1,539 có dấu phân cách hàng nghìn).
  const count = usageCore.formatHomeCount;
  const want = { sessions: count(agg.sessions), calls: count(agg.calls),
    tokens: usageCore.formatCompactTokens(agg.tokens), days: count(agg.activeDays),
    cache: `${(agg.cacheHitRate * 100).toFixed(1)}%`, model: agg.model };
  for (const side of ["goc", "levitate"]) {
    const home = shots["home-studio-overview"][side]?.step?.home;
    assert.ok(home, `${side}: có số liệu Home Studio`);
    assert.equal(home.skeleton, false, `${side}: hết khung chờ`);
    for (const [k, v] of Object.entries(want)) assert.equal(home.stats[k]?.value, v, `${side}: ô ${k}`);
  }
  // Chỉ so con số: dòng chú thích dưới số theo ngôn ngữ của từng bên (cây upstream không có gói tiếng Việt).
  const values = (side) => Object.fromEntries(Object.entries(shots["home-studio-overview"][side].step.home.stats)
    .map(([k, v]) => [k, v.value]));
  assert.deepEqual(values("levitate"), values("goc"), "mọi ô số hai bên trùng nhau");
  const empty = shots["home-studio-empty"];
  for (const side of ["goc", "levitate"]) {
    assert.equal(empty?.[side]?.step?.home?.stats?.sessions?.value, "0", `${side}: tài khoản trống có 0 phiên`);
  }
  assert.equal(shots["home-studio-expanded"]?.levitate?.step?.home?.expanded, "true", "chế độ mở rộng bật");
  const { titleReachable } = shots["home-studio-expanded"].levitate.step;
  // Lần chụp có trước khi bộ chụp biết đo tiêu đề thì không nói được gì: báo phải chụp lại, đừng báo giao diện hỏng.
  assert.notEqual(titleReachable, undefined, `lần chụp ${run.at} chưa đo tiêu đề, cần chụp lại (${RUN_JSON})`);
  assert.equal(titleReachable, true, "mở rộng rồi vẫn cuộn tới tiêu đề");
  assert.equal(shots["home-studio-quotas"]?.levitate?.step?.home?.tab, "quotas", "thẻ Quotas đang chọn");
  assert.equal(shots["home-studio-models"]?.levitate?.step?.home?.tab, "models", "thẻ Models đang chọn");
});
