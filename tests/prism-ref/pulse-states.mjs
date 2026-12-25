// Trạng thái chụp thanh đo của Prism (Ch13: inline-fallback.js, pulse-vial-bridge.js, telemetry-speed-card.js) dùng
// chung cho replica gốc và /code của Levitate. Thanh đo gắn dưới ô soạn của một hội thoại đang mở và hiện số mà
// MetricsStore của daemon upstream dựng từ dịch vụ hội thoại của trang (renderer-rpc-adapter.mjs).
// Hai bên đọc cùng bản ghi: /code mở một phiên Levitate có lượt đã đo thời gian; replica mở hội thoại mặc định của nó
// với dịch vụ hội thoại từ bản chụp câu trả lời của /api/code/prism/ls cho đúng phiên đó (cùng hình dạng
// home-fixture.mjs dựng), mã hội thoại của replica trỏ tới quỹ đạo của phiên.
// Cấu hình đổi qua binding cài đặt của Prism (patch-batch, như thẻ Cài đặt và Dock lưu) và được trả lại sau khi chụp.
import { execFileSync } from "node:child_process";
import { sleep } from "./lib.mjs";
import { lsCall } from "./home-fixture.mjs";

/** Hội thoại mặc định của replica (workbench/replica.js, ?prism=1). */
export const REPLICA_CID = "11111111-2222-4333-8444-555555555551";
/** Mã hội thoại của một phiên Levitate (shared/prismid.ts). */
export const cascadeOf = (sid) => `1e5a7e00-0000-4000-8000-${Number(sid).toString(16).padStart(12, "0")}`;

const HOST = `document.getElementById('ag-prism-pulse-bar')`;
const SR = `${HOST}?.shadowRoot`;
const cidNow = `document.querySelector('[data-testid="conversation-view"][data-cascade-id]')
  ?.getAttribute('data-cascade-id')`;

/** Số liệu thanh đo đang hiện và các toàn cục của Ch13 mà upstream đặt. */
export const PULSE_BRIEF = `(() => {
  const h = ${HOST}, sr = ${SR}, cid = ${cidNow};
  const e = cid && window.__agPrismMetricsLast?.get?.(cid), s = e?.snap, sp = s?.speed;
  const shown = (x) => !!x && !x.hidden && x.getClientRects().length > 0;
  const card = (id) => shown(sr?.getElementById(id));
  return {
    cid, bar: shown(h), host: h?.parentElement?.getAttribute('data-testid') ?? null,
    inflight: window.__agPrismMetricsInflight?.constructor?.name ?? null,
    remoteAuthority: typeof window.__agPrismRemoteAuthority,
    chips: [...(sr?.querySelectorAll('button.chip') ?? [])].filter(shown)
      .map((c) => c.getAttribute('data-card') + ': ' + (c.innerText || '').replace(/\\s+/g, ' ').trim()),
    popover: card('context-card'), speedCard: card('speed-card'),
    // Thứ tự khối trên màn hình (telemetryCardOrder đổi thứ tự hiển thị, không đổi thứ tự trong DOM).
    blocks: [...(sr?.querySelectorAll('#context-card [data-pvl-blk]') ?? [])].filter(shown)
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((b) => b.getAttribute('data-pvl-blk')),
    last: s ? { connection: s.connection, counts: sp?.counts ?? null, requests: sp?.requests ?? null,
      measuredRequests: sp?.measuredRequests ?? null, missingTiming: sp?.missingTiming ?? null,
      tps: sp?.tps ?? null, context: sp?.context ? { used: sp.context.usedTokens, max: sp.context.maxTokens } : null,
      quota: (s.groups ?? []).map((g) => [g.name, g.windows?.['5h']?.remaining ?? null,
        g.windows?.weekly?.remaining ?? null]) } : null,
  };
})()`;

/** Đợi thanh đo có số sống cho hội thoại đang mở. */
export async function pulseReady(tab, ms = 90000) {
  const ok = await tab.until(`(() => { const cid = ${cidNow}; const e = cid && window.__agPrismMetricsLast?.get?.(cid);
    return !!${SR}?.querySelector('button.chip') && e?.snap?.connection === 'live'; })()`, ms);
  await sleep(2500);
  return Boolean(ok);
}

// Mở thẻ bằng bàn phím (Tab tới ô, Space), không bằng chuột: style.css của Prism đặt pointer-events:none cho thanh công
// cụ dưới ô soạn ([data-testid="input-box-bottom-toolbar"]) và chỉ trả lại cho nút nằm trong cây DOM thường; các ô của
// thanh đo nằm trong shadow root nên thừa hưởng none, chuột đi xuyên qua chúng trên cả replica gốc lẫn /code. Bộ chụp
// đặt tiêu điểm thẳng vào ô (như sau các lần Tab) rồi nhấn Space như người dùng.
/** Mở thẻ của một ô thanh đo; trả có mở được không. */
async function openCard(tab, card, id) {
  const focused = await tab.ev(`(() => { const c = ${SR}?.querySelector('button.chip[data-card="${card}"]');
    if (!c) return false; c.focus(); return ${SR}.activeElement === c; })()`);
  if (!focused) throw new Error("không đặt được tiêu điểm vào ô thanh đo: " + card);
  await tab.key(" ", "Space", 32);
  const open = await tab.until(`(() => { const x = ${SR}?.getElementById('${id}'); return !!x && !x.hidden; })()`,
    8000);
  await sleep(1200);
  return Boolean(open);
}

/**
 * Các trạng thái: theme (nền chủ nhà), cfg (khóa cấu hình đổi trước khi chụp), open (ô bấm mở thẻ), low (hạn mức gần
 * hết: dịch vụ hội thoại trả bản chụp lúc hạn mức tuần của tài khoản còn khoảng một phần mười).
 */
export const PULSE_STEPS = {
  "pulse-bar": {},
  "pulse-vial-popover": { open: ["context", "context-card"] },
  "pulse-bar-mode": { cfg: { telemetryQuotaMode: "both" } },
  "pulse-quota-low": { low: true },
  "pulse-light": { theme: "light" },
  "telemetry-speed-card": { cfg: { telemetrySpeedCard: true }, open: ["speed", "speed-card"] },
  "telemetry-card-order": { cfg: { telemetryCardOrder: "quota,perf,ctx" }, open: ["context", "context-card"] },
};

/** Đổi cấu hình qua binding cài đặt của Prism và đợi trang nhận. */
export async function patchCfg(tab, entries, api) {
  await tab.ev(`window.__agPrismSetting(${JSON.stringify(JSON.stringify({ action: "patch-batch", entries }))})`);
  const ok = await tab.until(`(() => { const c = ${api}?.getState?.()?.cfg || {};
    return Object.entries(${JSON.stringify(entries)})
      .every(([k, v]) => JSON.stringify(c[k]) === JSON.stringify(v)); })()`,
  20000);
  await sleep(2000);
  return Boolean(ok);
}

/** Bước trên thanh đo đã có số: đổi cấu hình, mở thẻ; trả số liệu thanh đo. */
export async function pulseStep(tab, step, api) {
  const r = {};
  if (step.cfg) r.cfgApplied = await patchCfg(tab, step.cfg, api);
  if (step.open) { r.opened = await openCard(tab, ...step.open); r.via = "bàn phím (Space)"; }
  return { ...r, pulse: await tab.ev(PULSE_BRIEF) };
}

// ── Dữ liệu cho hai bên ───────────────────────────────────────────────────────────────────────────────────────────
const sql = (db, q) => JSON.parse(execFileSync("sqlite3", ["-json", db, q], { encoding: "utf8" }) || "[]");

/** Phiên chính mới nhất của tài khoản có mọi lời gọi đã đo thời gian (PRISM_PULSE_SID chọn phiên khác). */
export function pulseSession(db, uid) {
  if (process.env.PRISM_PULSE_SID) return Number(process.env.PRISM_PULSE_SID);
  const r = sql(db, `SELECT sid FROM code_usage WHERE user_id = '${uid}' AND sub = '' GROUP BY sid
    HAVING SUM(ms IS NULL) = 0 ORDER BY MAX(id) DESC LIMIT 1`);
  if (!r.length) throw new Error("chưa có phiên /code nào đã đo thời gian: chạy một lượt /code mới trên làn 2");
  return r[0].sid;
}

/** Bản chụp dịch vụ hội thoại cho replica: quỹ đạo của phiên dưới cả mã của nó và mã hội thoại của replica. */
export async function pulseSnapshot(base, cookie, sid) {
  const id = cascadeOf(sid);
  const all = await lsCall(base, cookie, "getAllCascadeTrajectories");
  const traj = await lsCall(base, cookie, "getCascadeTrajectory", { cascadeId: id });
  const sum = all.trajectorySummaries?.[id];
  return {
    getUserStatus: await lsCall(base, cookie, "getUserStatus"),
    getAllCascadeTrajectories: { ...all, trajectorySummaries: { ...all.trajectorySummaries,
      ...(sum ? { [REPLICA_CID]: sum } : {}) } },
    retrieveUserQuotaSummary: await lsCall(base, cookie, "retrieveUserQuotaSummary"),
    traj: { [id]: traj, [REPLICA_CID]: traj },
  };
}

/**
 * Hạn mức tuần gần hết cho tài khoản quản trị giả lập: hạn mức riêng của tài khoản (Quản trị → Mức dùng) đặt sao cho
 * phần đã dùng trong tuần là khoảng 90%. Trả hàm trả lại hạn mức cũ.
 */
export async function lowQuota(base, cookie, db, uid) {
  const [u] = sql(db, `SELECT override, week_anchor FROM usage_users WHERE user_id = '${uid}'`);
  const WEEK = 7 * 86400000, now = Date.now();
  const start = u.week_anchor + Math.floor((now - u.week_anchor) / WEEK) * WEEK;
  const [{ c }] = sql(db, `SELECT COALESCE(SUM(cost), 0) AS c FROM usage_events WHERE user_id = '${uid}'
    AND at >= ${start}`);
  if (c < 0.1) throw new Error("tài khoản quản trị giả lập chưa dùng đủ trong tuần để có hạn mức gần hết");
  const before = u.override ? JSON.parse(u.override) : null;
  const set = (override) => fetch(base + "/api/admin/usage", { method: "PATCH",
    headers: { "content-type": "application/json", origin: base, cookie: `synchro_session=${cookie}` },
    body: JSON.stringify({ user: uid, override }) }).then((r) => {
    if (!r.ok) throw new Error("không đặt được hạn mức riêng: " + r.status);
  });
  await set({ ...(before ?? {}), weekly: Math.ceil((c / 0.9) * 100) / 100 });
  return { spent: c, restore: () => set(before) };
}
