// SPDX-License-Identifier: GPL-3.0-only (kiểm thử phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thanh đo của Prism (Ch13: pulse bar, lọ ngữ cảnh, thẻ tốc độ) đọc đúng bản ghi lượt chạy của Synchro:
//   1. cổng làm mới hạn mức của máy chủ (server/quotaforce.ts) giữ đúng nhịp của daemon upstream: một lần mỗi phút cho
//      một tài khoản, tài khoản khác không chờ nhau;
//   2. trên Synchro giả lập làn 2 đang chạy (http://localhost:3300, dữ liệu data-mock/): mỗi phiên của tài khoản quản
//      trị qua dịch vụ hội thoại của Levitate (/api/code/prism/ls) → trajectoryMetrics nguyên văn của upstream ra đúng
//      token vào / ra / cache như cộng thẳng từ code_usage, đúng số lời gọi không đo được thời gian và đúng tổng giây
//      model đã đo; cỡ ngữ cảnh chỉ có khi sổ model của Synchro biết;
//   3. yêu cầu làm mới hạn mức (forceRefresh) trả đúng hình dạng như yêu cầu thường, tài khoản khác không đọc được;
//   4. ảnh chụp của tests/prism-ref (run.json của lần chụp S12, nếu có): thanh đo có mặt ở cả replica gốc và /code,
//      __agPrismMetricsInflight / __agPrismMetricsLast như upstream, không có __agPrismRemoteAuthority, và số trên
//      thanh đo của hai bên trùng nhau.
// Chạy: node --test tests/prism-host/pulse-metrics.mjs   (SYNCHRO_URL, SYNCHRO_DB, PRISM_PULSE_RUN tùy chọn)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { lsCall } from "../prism-ref/home-fixture.mjs";
import { loadTs } from "../lib/ts.mjs";
import { trajectoryMetrics } from "../../vendor/obsidian-prism/vendor/pulse-dashboard/sidecars/panel/metrics.mjs";
import { MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS } from "../../vendor/obsidian-prism/src/daemon/quota-guard.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const DB = process.env.SYNCHRO_DB ?? path.join(ROOT, "data-mock/synchro.db");
const RUN_JSON = process.env.PRISM_PULSE_RUN ?? path.join(ROOT, "../../s12/refs-run/inventory/run.json");
const sql = (q, ...args) => JSON.parse(execFileSync("sqlite3", ["-json", DB,
  q.replace(/\?/g, () => `'${String(args.shift()).replace(/'/g, "''")}'`)], { encoding: "utf8" }) || "[]");
// Mã hội thoại của một phiên Levitate (shared/prismid.ts): GUID cố định, 12 chữ số hex cuối là mã phiên.
const cascadeOf = (sid) => `1e5a7e00-0000-4000-8000-${Number(sid).toString(16).padStart(12, "0")}`;

test("cổng làm mới hạn mức: một lần mỗi phút cho một tài khoản, như daemon upstream", async () => {
  const { "server/quotaforce": Q } = await loadTs(["server/quotaforce"]);
  assert.equal(Q.FORCE_GAP_MS, MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS, "cùng khoảng với QuotaForceRefreshGuard");
  const take = Q.forceGate();
  assert.equal(take("a", false, 0), false, "yêu cầu thường không đọc lại");
  assert.equal(take("a", true, 1000), true, "lần làm mới đầu tiên đọc lại");
  assert.equal(take("a", true, 1000 + Q.FORCE_GAP_MS - 1), false, "chưa đủ một phút: dùng số đã đọc");
  assert.equal(take("b", true, 1500), true, "tài khoản khác không chờ tài khoản này");
  assert.equal(take("a", true, 1000 + Q.FORCE_GAP_MS), true, "đủ một phút: đọc lại");
  assert.equal(take("a", false, 1000 + 3 * Q.FORCE_GAP_MS), false, "không xin làm mới thì không bao giờ đọc lại");
});

async function login(email, password, signup = false) {
  const H = { "content-type": "application/json", origin: BASE };
  if (signup) {
    await fetch(BASE + "/api/auth/signup", { method: "POST", headers: H,
      body: JSON.stringify({ email, password, profile: { fullName: "Thanh Đo Trống", birthDate: "2000-01-01" } }) });
  }
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: H,
    body: JSON.stringify({ email, password }) });
  const c = (r.headers.getSetCookie?.() ?? []).find((x) => x.startsWith("synchro_session="));
  assert.ok(c, `đăng nhập ${email} (${r.status})`);
  return c.split(";")[0].slice("synchro_session=".length);
}

const up = await fetch(BASE + "/api/models")
  .then(() => true, (e) => { console.warn("[pulse-metrics] máy giả lập không trả lời:", e.message); return false; });
const skip = !up ? `Synchro giả lập làn 2 chưa chạy ở ${BASE}` : !existsSync(DB) ? `không có ${DB}` : false;

test("mỗi phiên qua trajectoryMetrics của Prism ra đúng token, thời gian, cỡ ngữ cảnh", { skip }, async () => {
  const cookie = await login("admin@synchro.test", "synchro-mock-123");
  const uid = sql("SELECT id FROM users WHERE email = ?", "admin@synchro.test")[0].id;
  const rows = sql(`SELECT sid, model, input, output, cache_read, cache_write, think, ms, ttft FROM code_usage u
    WHERE user_id = ? AND sub = '' AND EXISTS (SELECT 1 FROM code_sessions s
      WHERE s.user_id = u.user_id AND s.id = u.sid AND s.deleted = 0) ORDER BY id`, uid);
  const sids = [...new Set(rows.map((r) => r.sid))];
  assert.ok(sids.length, "tài khoản quản trị giả lập phải có ít nhất một lượt /code");
  assert.ok(rows.some((r) => r.ms !== null), "có ít nhất một lời gọi đã đo thời gian (chạy một lượt /code mới)");
  const ctxOf = new Map(sql(`SELECT provider || '/' || model_id AS k, ctx FROM model_registry`)
    .map((r) => [r.k, r.ctx]));
  for (const sid of sids) {
    const own = rows.filter((r) => r.sid === sid);
    const sum = (f) => own.reduce((a, r) => a + f(r), 0);
    const res = await lsCall(BASE, cookie, "getCascadeTrajectory", { cascadeId: cascadeOf(sid) });
    const m = trajectoryMetrics(res);
    const at = `phiên ${sid}`;
    assert.equal(m.counts.input, sum((r) => r.input), `${at}: token vào chưa cache`);
    assert.equal(m.counts.output, sum((r) => r.output), `${at}: token ra`);
    assert.equal(m.counts.cacheRead, sum((r) => r.cache_read), `${at}: token đọc cache`);
    assert.equal(m.counts.cacheWrite, sum((r) => r.cache_write), `${at}: token ghi cache`);
    const timed = own.filter((r) => r.ms !== null);
    assert.equal(m.missingTiming, own.filter((r) => r.ms === null && r.input + r.output > 0).length,
      `${at}: lời gọi không đo được thời gian`);
    // Mỗi lời gọi: tới chữ đầu tiên + thời gian sinh = cả lời gọi (làm tròn mili giây ở mỗi lời gọi).
    assert.ok(Math.abs(m.modelSeconds - sum((r) => r.ms ?? 0) / 1000) < 1e-6 * (timed.length + 1),
      `${at}: tổng giây model ${m.modelSeconds}`);
    // Prism bỏ lời gọi nhanh tới mức không đáng tin (model giả lập trả lời trong vài mili giây) và đếm riêng số đó.
    if (timed.length && own.every((r) => r.ms !== null)) {
      assert.ok(m.tps > 0 || (m.excludedTiming > 0 && m.excludedTiming === m.requests), `${at}: có token/giây`);
    }
    const ttft = own.filter((r) => r.ttft !== null);
    if (ttft.length) assert.ok(m.ttftSeconds > 0, `${at}: có thời gian tới chữ đầu tiên`);
    else assert.equal(m.ttftSeconds, null, `${at}: không lời gọi nào chảy dần thì không có thời gian tới chữ đầu tiên`);
    // Cỡ ngữ cảnh của lời gọi cuối: từ sổ model khi nhà cung cấp báo; không biết thì Synchro không gửi con số nào.
    const last = res.trajectory.generatorMetadata.at(-1).chatModel;
    const known = ctxOf.get(own.at(-1).model) ?? null;
    assert.equal(last.chatStartMetadata.contextWindowMetadata?.maxContextTokens ?? null, known,
      `${at}: cỡ ngữ cảnh ${own.at(-1).model}`);
    assert.equal(m.context.usedTokens > 0, true, `${at}: ngữ cảnh đã dùng`);
  }
});

test("làm mới hạn mức theo yêu cầu: cùng hình dạng, chỉ cho đúng tài khoản", { skip }, async () => {
  const cookie = await login("admin@synchro.test", "synchro-mock-123");
  const plain = await lsCall(BASE, cookie, "retrieveUserQuotaSummary");
  const forced = await lsCall(BASE, cookie, "retrieveUserQuotaSummary", { forceRefresh: true });
  const again = await lsCall(BASE, cookie, "retrieveUserQuotaSummary", { forceRefresh: true });
  const shape = (r) => r.response.groups.map((g) => [g.displayName, g.buckets.map((b) => b.bucketId)]);
  assert.deepEqual(shape(forced), shape(plain), "cùng các nhóm và bucket");
  assert.deepEqual(shape(again), shape(plain), "lần làm mới thứ hai trong một phút: số đã đọc");
  const bad = await fetch(BASE + "/api/code/prism/ls", { method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ method: "retrieveUserQuotaSummary", body: { forceRefresh: true } }) });
  assert.ok(bad.status >= 400, "chưa đăng nhập thì không làm mới được");
  const other = await login("s11-empty@synchro.test", "Member-pass-123", true);
  const sid = sql(`SELECT sid FROM code_usage WHERE sub = '' ORDER BY id DESC LIMIT 1`)[0].sid;
  const t = await lsCall(BASE, other, "getCascadeTrajectory", { cascadeId: cascadeOf(sid) });
  assert.equal(t.trajectory.generatorMetadata.length, 0, "tài khoản khác không đọc được số đo của phiên này");
});

const shots = existsSync(RUN_JSON) ? JSON.parse(readFileSync(RUN_JSON, "utf8")).states ?? {} : null;
const shotSkip = !shots?.["pulse-bar"] ? `chưa có lần chụp thanh đo (${RUN_JSON})` : false;

test("ảnh chụp: thanh đo hai bên có mặt, cùng số, toàn cục như upstream", { skip: shotSkip }, () => {
  for (const name of ["pulse-bar", "pulse-vial-popover", "pulse-bar-mode", "telemetry-speed-card",
    "telemetry-card-order", "pulse-light"]) {
    for (const side of ["goc", "levitate"]) {
      const p = shots[name]?.[side]?.step?.pulse;
      assert.ok(p, `${name} ${side}: có số liệu thanh đo`);
      assert.equal(p.bar, true, `${name} ${side}: thanh đo đã gắn`);
      assert.equal(p.inflight, "Map", `${name} ${side}: __agPrismMetricsInflight là Map`);
      assert.equal(p.remoteAuthority, "undefined", `${name} ${side}: không đặt __agPrismRemoteAuthority`);
      assert.equal(p.last?.connection, "live", `${name} ${side}: số đo đang sống`);
    }
    const g = shots[name].goc.step.pulse.last, l = shots[name].levitate.step.pulse.last;
    assert.deepEqual(l.counts, g.counts, `${name}: cùng token`);
    assert.equal(l.requests, g.requests, `${name}: cùng số lời gọi`);
    assert.equal(l.measuredRequests, g.measuredRequests, `${name}: cùng số lời gọi đo được`);
  }
  for (const side of ["goc", "levitate"]) {
    assert.equal(shots["pulse-vial-popover"][side].step.pulse.popover, true, `${side}: thẻ của lọ ngữ cảnh mở`);
    assert.equal(shots["telemetry-speed-card"][side].step.pulse.speedCard, true, `${side}: thẻ tốc độ có mặt`);
    assert.deepEqual(shots["pulse-vial-popover"][side].step.pulse.blocks, ["ctx", "perf", "quota"],
      `${side}: thứ tự khối mặc định`);
    assert.deepEqual(shots["telemetry-card-order"][side].step.pulse.blocks, ["quota", "perf", "ctx"],
      `${side}: thứ tự khối theo telemetryCardOrder`);
    assert.deepEqual(shots["pulse-bar-mode"][side].step.pulse.chips.slice(0, 2).map((c) => c.split(":")[0]),
      ["five", "week"], `${side}: chế độ hạn mức "both" hiện cả 5 giờ và tuần`);
    // Hạn mức riêng làm tròn lên tới xu nên phần còn lại là 10% cộng phần lẻ; Prism làm tròn lên thành 11%.
    const low = /^week: .* (\d+)%$/.exec(shots["pulse-quota-low"][side].step.pulse.chips[0]);
    assert.ok(low && Number(low[1]) <= 11, `${side}: hạn mức tuần gần hết`);
  }
  assert.equal(shots["pulse-quota-low"].levitate.step.pulse.chips[0], shots["pulse-quota-low"].goc.step.pulse.chips[0],
    "hai bên cùng phần trăm hạn mức tuần");
});
