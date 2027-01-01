"use client";
import "./styles/settings.css";
// - UsageSettings: trang Cài đặt → Mức dùng: thẻ hạn mức của từng hãng đã kết nối (usagecard.tsx).
// - UsageAdmin: quản trị viên đặt hạn mức (USD), hạn mức riêng từng người và bảng giá model.
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "./apierr";
import { locale, tf, tr, trc } from "./i18n";
import * as I from "./icons";
import { PageBar, usePage } from "./pager";
import { useFitPlaceholder } from "./phfit";
import { Dropdown } from "./listbox";
import { ModelLogo } from "./brands";
import { UsageCards, UsageError, UsageLoading, money } from "./usagecard";
import { refreshUsage, useUsage, type Limit } from "./usagering";
export * from "./usagering";

export function UsageSettings({ go }: { go?: (t: string) => void }) {
  const { st, err, busy, load } = useUsage("*");
  const reload = () => void load(true);
  if (!st) return <div className="us-page">{err ? <UsageError retry={reload} /> : <UsageLoading n={2} />}</div>;
  const live = (st.vendors ?? []).filter((v) => v.mode !== "none");
  const providers = go && (() => go("Providers"));
  if (!live.length) return (
    <div className="us-page us-none"><p>{tr("Chưa kết nối hãng AI nào.")}</p>
      {providers && <button className="btn" onClick={providers}>{tr("Kết nối hãng")}</button>}</div>
  );
  return (
    <div className="us-page">
      <UsageCards st={st} busy={busy} reload={reload} providers={providers} />
      <div className="us-foot">
        {providers && <button onClick={providers}>{tr("Kết nối thêm hãng")}</button>}
        {st.admin && go && live.some((v) => v.mode === "api")
          && <button onClick={() => go("Shared models and keys")}>{tr("Hạn mức chi tiêu và bảng giá")}</button>}
        <button onClick={reload} disabled={busy}>{busy ? trc("Đang đọc…", "hạn mức") : tr("Làm mới")}</button>
        {err && !busy && <span role="alert">{tr("Chưa làm mới được, đang hiện số cũ.")}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Model và khóa chung → Hạn mức sử dụng
// Giá của yêu cầu dài (server/usage.ts Price.long). Mốc "trên 100.000" của hãng lưu là 100.001 nên làm tròn khi hiện.
type Long = { from: number; in: number; out: number; cache: number };
const longFrom = (l: Long) => (Math.floor(l.from / 1000) * 1000).toLocaleString(locale());
// "anthropic/claude-sonnet-5-5" → "Claude Sonnet 5.5", "openai/gpt-6-astra" → "GPT-6 Astra", "google/gemini-3.8-flash" → "Gemini 3.8 Flash",
// "xai/grok-4.7" → "Grok 4.7", "deepseek/deepseek-v4-pro" → "DeepSeek V4 Pro".
const modelName = (k: string) => {
  const id = k.split("/").slice(1).join("/");
  if (id.startsWith("gpt-")) return "GPT-" + id.slice(4).split("-").map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
  return id.replace(/-(\d+)-(\d+)$/, " $1.$2").split("-").map((w) => (w === "deepseek" ? "DeepSeek" : /^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ");
};
type Tier = "fast" | "balanced" | "strong";
type Override = { session?: number | null; weekly?: number | null; daily?: number | null; shared?: boolean; top?: Tier };
type AdminData = { apiKeys?: boolean; owner?: boolean;
  total?: { used: number; limit: number | null; pct: number; resetAt: number };
  config: { session: number | null; weekly: number | null; daily?: number | null; total?: number | null; admins: boolean; sharedKey?: boolean; sharedTop?: Tier; prices: Record<string, { in: number; out: number; cache: number }> };
  users: { id: string; email: string; name: string; admin: boolean; override: Override; limits: Limit[]; month: { cost: number; input: number; output: number };
    effective: { session: number | null; weekly: number | null; daily?: number | null }; shared?: { shared: boolean; top: Tier } | null }[];
  prices: { model: string; in: number; out: number; cache: number; long?: Long;
    src: "official" | "estimate" | "custom" }[];
};
async function adm(method: string, body?: unknown): Promise<AdminData> {
  const r = await apiFetch("/api/admin/usage", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

// Ô nhập hạn mức USD; để trống = không giới hạn.
function Money({ value, onSave, placeholder = "No limit", label, disabled }: { value: number | null | undefined; onSave: (v: number | null) => void; placeholder?: string; label: string; disabled?: boolean }) {
  const [v, setV] = useState(value === null || value === undefined ? "" : String(value));
  const box = useRef<HTMLInputElement>(null);
  const ph = useFitPlaceholder(box, [placeholder, "—"]);
  useEffect(() => { setV(value === null || value === undefined ? "" : String(value)); }, [value]);
  const save = () => { const n = v.trim() === "" ? null : Number(v.replace(",", ".")); if (n === null || (isFinite(n) && n >= 0)) { if (n !== (value ?? null)) onSave(n); } else setV(value == null ? "" : String(value)); };
  return <span className={`us-money ${disabled ? "off" : ""}`}><i>$</i><input ref={box} inputMode="decimal" aria-label={label} disabled={disabled} value={v} placeholder={ph}
    onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></span>;
}

// Hạng model cao nhất tài khoản thường được chạy trên khóa API chung (server/auth/sharedkey.ts). Mặc định tới hạng cân bằng: không Opus.
// Chữ trong hộp chọn ngắn để màn hình điện thoại không cắt đúng phần quan trọng (cho dùng hay chặn, tới hạng nào); tên trường đứng riêng ở nhãn nhỏ
// phía trên, ví dụ model của từng hạng nằm ở phần mô tả.
const TIER_LABEL: Record<Tier, string> = { fast: "Fast models only", balanced: "Up to balanced (no Opus)", strong: "All, including Opus" };
const TOP_DEFAULT: Record<Tier, string> = { fast: "Default (fast only)", balanced: "Default (up to balanced)", strong: "Default (all)" };
const TOP_OPT: Record<Tier, string> = { fast: "Fast only", balanced: "Up to balanced", strong: "All models" };
/** Bỏ một khóa khỏi hạn mức riêng (chọn lại "mặc định"). */
const without = (o: Override, k: keyof Override): Override => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) as Override;

export function UsageAdmin({ say, Toggle }: { say: (m: string) => void; Toggle: (p: { on: boolean; set: (v: boolean) => void; label?: string; disabled?: boolean }) => React.ReactElement }) {
  const [d, setD] = useState<AdminData | null>(null);
  const [showPrices, setShowPrices] = useState(false);
  const [pq, setPq] = useState("");
  const pql = pq.trim().toLowerCase();
  const people = (d?.users ?? []).filter((u) => !pql || `${u.name} ${u.email}`.toLowerCase().includes(pql));
  const pgP = usePage(people, 10, pql);
  const pgPr = usePage(d?.prices ?? [], 12);
  useEffect(() => { adm("GET").then(setD).catch((e) => say(e.message)); }, [say]);
  const patch = (body: unknown, ok: string) => adm("PATCH", body).then((x) => { setD(x); say(ok); refreshUsage(); }).catch((e) => say(e.message));
  if (!d) return <div className="muted" style={{ fontSize: "var(--fs-1)" }}>Loading…</div>;
  // Mọi người chạy bằng gói của chính họ: hạn mức đô la không áp vào đâu, hiện ra chỉ làm quản trị viên tưởng đã giới hạn được.
  if (d.apiKeys === false) return <div className="adm-card"><div className="adm-card-h"><b>Limits come from each person&apos;s AI plan</b><span className="d">Everyone here runs models through the plan they signed in with, so each vendor&apos;s plan limits apply and Synchro has no cost to cap. Spending limits appear here if you add a shared API key in Settings → Providers. To stop someone using a model, change their access in Administrator.</span></div></div>;
  const c = d.config;
  // Bảng giá, "áp cho quản trị viên" và hạn mức riêng của quản trị viên: chỉ chủ sở hữu (Owner) đổi được (máy chủ cũng tự chặn).
  const owner = d.owner !== false;
  return (
    <div className="adm-card">
      {!owner && <p className="api-own top"><I.Lock size={13} /><span>{c.admins ? "Limits apply to administrators, including the Owner, so only the Owner can change the default limits. Only the Owner can also change model prices, whether limits apply to administrators, and limits on administrator accounts." : "Only the Owner can change model prices, whether limits apply to administrators, and limits on administrator accounts."}</span></p>}
      <div className="adm-card-h"><b>Default limits</b><span className="d">API cost each person can use. Leave empty for no limit. When a limit is reached, chats pause until it resets.</span></div>
      <div className="adm-perm-row"><div><div className="t">Per session (5 hours)</div><div className="d">Starts with a person&apos;s first message.</div></div><Money label="Per session (5 hours)" disabled={!owner && c.admins} value={c.session} onSave={(v) => patch({ config: { session: v } }, "Session limit saved")} /></div>
      <div className="adm-perm-row"><div><div className="t">Per week</div><div className="d">Resets at the same time every week.</div></div><Money label="Per week" disabled={!owner && c.admins} value={c.weekly} onSave={(v) => patch({ config: { weekly: v } }, "Weekly limit saved")} /></div>
      <div className="adm-perm-row"><div><div className="t">Per day</div><div className="d">Resets at 00:00 UTC. Caps how much one person can spend in a day.</div></div><Money label="Per day" disabled={!owner && c.admins} value={c.daily ?? null} onSave={(v) => patch({ config: { daily: v } }, "Daily limit saved")} /></div>
      <div className="adm-perm-row">
        <div>
          <div className="t">{tr("Tổng mỗi ngày của khóa chung")}</div>
          <div className="d">{tr("Cộng mọi tài khoản thường. Chạm mức này thì khóa API chung nghỉ tới 0 giờ UTC, gói riêng của từng người vẫn chạy.")}
            {d.total && <> {tf("Hôm nay đã dùng {n}.", { n: money(d.total.used) })}</>}</div>
        </div>
        <Money label={tr("Tổng mỗi ngày của khóa chung")} disabled={!owner && c.admins} value={c.total ?? null}
          onSave={(v) => patch({ config: { total: v } }, tr("Đã lưu tổng mỗi ngày"))} />
      </div>
      <div className="adm-perm-row"><div><div className="t">Apply to administrators</div><div className="d">Off: administrators have no limit unless you set one for them below.</div></div><Toggle on={c.admins} disabled={!owner} label="Apply to administrators" set={(v) => owner && patch({ config: { admins: v } }, v ? "Limits now apply to administrators" : "Administrators have no limit")} /></div>

      <div className="adm-card-h" style={{ marginTop: 14 }}><b>Shared API key for regular accounts</b><span className="d">Regular accounts can run models on the server&apos;s API key when they have no plan of their own, or when Auto picks it. Every run counts toward the limits above. Models from a plan a person signs in to are never limited here. Administrators can use every model.</span></div>
      <div className="adm-perm-row"><div><div className="t">Allow the shared key</div><div className="d">Off: regular accounts use only the plans they sign in to, unless you allow someone below.</div></div><Toggle on={c.sharedKey !== false} label="Allow the shared key" set={(v) => patch({ config: { sharedKey: v } }, v ? "Regular accounts can use the shared key" : "Regular accounts can't use the shared key")} /></div>
      <div className="adm-perm-row us-top"><div><div className="t">Highest model on the shared key</div><div className="d">Fast: Haiku, Luna, Flash. Balanced: Sonnet, Sol, Pro. Top models such as Opus cost far more per message; a person can still use them through their own plan.</div></div>
        <Dropdown<Tier> label="Highest model on the shared key" className="us-sel" align="end" minWidth={220} value={c.sharedTop ?? "balanced"} onChange={(v) => patch({ config: { sharedTop: v } }, "Shared key models saved")}
          options={(["fast", "balanced", "strong"] as const).map((t) => [t, TIER_LABEL[t]] as const)} /></div>

      <div className="adm-card-h" style={{ marginTop: 14 }}><b>People</b><span className="d">Cost in the last 30 days and limits for each account. A custom limit replaces the default.</span></div>
      {d.users.length > 10 && <div className="s-search us-ppl-s"><I.Search size={14} /><input placeholder="Search by name or email" value={pq} onChange={(e) => setPq(e.target.value)} /></div>}
      <div className="us-ppl">
        {!people.length && <div className="d" style={{ padding: "10px 4px" }}>No users match.</div>}
        {pgP.items.map((u) => {
          const s = u.limits.find((l) => l.key === "session")!, w = u.limits.find((l) => l.key === "weekly")!;
          return (
            <div key={u.id} className="us-p">
              <div className="us-p-t"><b data-notr>{u.name || u.email}</b><span data-notr>{u.email}{u.admin ? " · admin" : ""}</span></div>
              <div className="us-p-m"><span>{money(u.month.cost)}</span><small>30 days</small></div>
              <div className="us-p-l"><small>Session {u.effective.session === null ? "∞" : `${Math.round(s.pct)}%`}</small><Money label="Session" disabled={u.admin && !owner} value={"session" in u.override ? u.override.session : undefined} placeholder={u.effective.session === null ? "Default: none" : `${u.effective.session} (default)`} onSave={(v) => patch({ user: u.id, override: { ...u.override, session: v } }, "Limit saved")} /></div>
              <div className="us-p-l"><small>Week {u.effective.weekly === null ? "∞" : `${Math.round(w.pct)}%`}</small><Money label="Week" disabled={u.admin && !owner} value={"weekly" in u.override ? u.override.weekly : undefined} placeholder={u.effective.weekly === null ? "Default: none" : `${u.effective.weekly} (default)`} onSave={(v) => patch({ user: u.id, override: { ...u.override, weekly: v } }, "Limit saved")} /></div>
              {Object.keys(u.override).length > 0 && (owner || !u.admin) && <button className="icon-btn" aria-label="Use default limits" data-tip="Use default limits" onClick={() => patch({ user: u.id, override: null }, "Using default limits")}><I.Retry size={14} /></button>}
              <div className="us-p-x">
                <div className="us-p-l"><small>Day {u.effective.daily == null ? "∞" : `${Math.round(u.limits.find((l) => l.key === "daily")?.pct ?? 0)}%`}</small><Money label="Day" disabled={u.admin && !owner} value={"daily" in u.override ? u.override.daily : undefined} placeholder={u.effective.daily == null ? "Default: none" : `${u.effective.daily} (default)`} onSave={(v) => patch({ user: u.id, override: { ...u.override, daily: v } }, "Limit saved")} /></div>
                {!u.admin && u.shared && <>
                  <div className="us-p-l us-p-sel"><small>Shared key</small><Dropdown<"" | "on" | "off"> label="Shared key for this person" className="us-sel" minWidth={200} value={"shared" in u.override ? (u.override.shared ? "on" : "off") : ""}
                    onChange={(v) => patch({ user: u.id, override: v ? { ...u.override, shared: v === "on" } : without(u.override, "shared") }, "Shared key access saved")}
                    options={[["", c.sharedKey !== false ? "Default (allowed)" : "Default (blocked)"], ["on", "Allowed"], ["off", "Blocked"]]} /></div>
                  <div className="us-p-l us-p-sel"><small>Highest model</small><Dropdown<"" | Tier> label="Highest shared-key model for this person" className="us-sel" minWidth={200} value={u.override.top ?? ""}
                    onChange={(v) => patch({ user: u.id, override: v ? { ...u.override, top: v } : without(u.override, "top") }, "Shared key models saved")}
                    options={[["", TOP_DEFAULT[c.sharedTop ?? "balanced"]], ...(["fast", "balanced", "strong"] as const).map((t) => [t, TOP_OPT[t]] as const)]} /></div>
                </>}
              </div>
            </div>
          );
        })}
      </div>
      <PageBar pg={pgP} />

      <div className="adm-card-h" style={{ marginTop: 14, cursor: "pointer" }} onClick={() => setShowPrices(!showPrices)}><b className="us-fold">Model prices<I.M icon={showPrices ? "Chevron" : "ChevronR"} size={14} /></b><span className="d">USD per 1 million tokens, used to turn tokens into cost. Claude prices are official; others are estimates you should check against each provider&apos;s pricing page.</span></div>
      {showPrices && (
        <div className="us-prices">
          <div className="us-pr h"><span>Model</span><span>Input</span><span>Output</span><span>Cache read</span><span /></div>
          {pgPr.items.map((p) => (
            <div key={p.model} className="us-pr">
              <span data-notr><ModelLogo k={p.model} size={14} className="us-ml" />{modelName(p.model)} <i className={`us-src ${p.src}`}>{tr(p.src === "official" ? "Official" : p.src === "custom" ? "Custom" : "Estimate")}</i></span>
              {(["in", "out", "cache"] as const).map((k) => <Money key={k} disabled={!owner} label={{ in: "Input", out: "Output", cache: "Cache read" }[k]} value={p[k]} placeholder="" onSave={(v) => v !== null && patch({ config: { prices: { [p.model]: { in: p.in, out: p.out, cache: p.cache, [k]: v } } } }, "Price saved")} />)}
              {p.src === "custom" && owner ? <button className="icon-btn" aria-label="Reset price" data-tip="Reset price" onClick={() => patch({ config: { prices: { [p.model]: null } } }, "Price reset")}><I.Retry size={14} /></button> : <span />}
              {p.long && <span className="us-long" data-notr>
                {tf("Prompts from {from} tokens: ${in} input, ${out} output, ${cache} cache read", {
                  from: longFrom(p.long), in: p.long.in, out: p.long.out, cache: p.long.cache })}
              </span>}
            </div>
          ))}
        </div>
      )}
      {showPrices && <PageBar pg={pgPr} />}
      <p className="d" style={{ marginTop: 10 }}>{tr("Synchro tính chi phí từ số token thật mà nhà cung cấp trả về sau mỗi lần gọi model.")}</p>
    </div>
  );
}
