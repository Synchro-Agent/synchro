"use client";
import "./styles/settings.css";

// Mục "Model và khóa chung" của nhóm Quản trị: những thứ cả máy chủ dùng chung (model hiện ra, hạn mức, khóa API ngoài
// các hãng chat, model mới, bản CLI, thử model). Gói của riêng mình ở Providers, người dùng và quyền ở Administrator.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "./store";
import { tf, tr, locale } from "./i18n";
import * as I from "./icons";
import { Dropdown } from "./listbox";
import { UsageAdmin, UsageIcon } from "./usageui";
import { allowsModel } from "../shared/catalog";
import { ProviderCard, TestBox, type ApiState } from "./apiui";
import { ModelRegistry } from "./modelregui";
import { CliUpdates } from "./cliupdateui";
import { refreshModels } from "./models";
import { call, ModelChips, type Data, type ToggleT } from "./adminui";
import { VENDORS } from "./providersui";
import { SettingsSkeleton } from "./skeleton";

/** Khóa hai dịch vụ này không có số dư trả trước để hiện. */
const NO_CREDIT = ["elevenlabs", "replicate"];

export function ModelsPanel({ Toggle }: { Toggle: ToggleT }) {
  const app = useApp();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [api, setApi] = useState<ApiState | null>(null);
  const [apiErr, setApiErr] = useState("");
  const [showLimits, setShowLimits] = useState(false);
  const load = useCallback(() => call<Data>("GET", "/api/admin").then((x) => { setD(x); setErr(""); })
    .catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  const loadApi = useCallback(() => call<ApiState>("GET", "/api/admin/apikeys")
    .then((x) => { setApi(x); setApiErr(""); })
    .catch((e) => setApiErr(e.message)), []);
  useEffect(() => { void loadApi(); }, [loadApi]);
  const saveMain = (main: string[]) => { if (!api) return; setApi({ ...api, main }); call<ApiState>("POST", "/api/admin/apikeys", { action: "main", main }).then((s) => { setApi(s); refreshModels(); }).catch((e) => app.say(e.message)); };
  const saveDefault = (model: string) => { if (!api) return; call<ApiState>("POST", "/api/admin/apikeys", { action: "default", model }).then((s) => { setApi(s); refreshModels(); app.say("Default model saved"); }).catch((e) => app.say(e.message)); };
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); app.say(ok); await load(); } catch (e) { app.say((e as Error).message); }
  };
  if (err) return <div className="empty" style={{ marginTop: 80 }}><I.Alert size={24} /><span>{err}</span>
    <button className="btn" onClick={() => void load()}>Try again</button></div>;
  if (!d) return <SettingsSkeleton />;
  const owner = (d.role ?? app.me?.role) === "owner";
  const others = api?.providers.filter((p) => !VENDORS.some((v) => v.id === p.id)) ?? [];
  const sharedHint = tf("Leave empty to use one tenth of the plan's credit, never more than a third of what is left. Limit today: {n}.",
    { n: (d.settings.speechShared ?? 0).toLocaleString(locale()) });

  return (
    <>
      <div className="adm-head">
        <div className="adm-badge"><I.Key size={22} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="s-title">Shared models and keys</div>
          <div className="d">What everyone on this Synchro shares: the models people can pick, spending limits and API keys.</div>
        </div>
      </div>
      {apiErr && <div className="api-err" role="alert" style={{ alignItems: "center" }}>
        <I.Alert size={16} /><span>{apiErr}</span>
        <button className="btn sm" onClick={() => void loadApi()}>Try again</button></div>}

      {/* Chưa đọc được danh sách model: lời báo ở trên đã đủ, không bày thẻ rỗng hay câu đoán về khóa. */}
      {(api || !apiErr) && <>
      <h3 className="sec">Model picker</h3>
      <p className="d adm-privacy"><I.Sparkle size={16} />Choose which models appear in the model picker on the main screen, and which model new chats start with.</p>
      <div className="adm-card">
        <div className="adm-card-h"><b>Models on the main screen</b><span className="d">Hidden models can&apos;t be picked by anyone. Per-person access still applies.</span></div>
        {!api ? <div className="muted" style={{ fontSize: "var(--fs-1)" }}>Loading…</div> : (
          <>
            <ModelChips catalog={api.catalog} value={api.main} onChange={saveMain} allLabel="Show every model" allHint="New models appear automatically when a provider adds them." Toggle={Toggle} />
            {api.catalog.length > 0 && (() => {
              const shown = api.catalog.map((p) => ({ ...p, models: p.models.filter((m) => allowsModel(api.main, m.key)) })).filter((p) => p.models.length);
              return (
                <div className="adm-perm-row">
                  <div><div className="t">Default model</div><div className="d">Used for new chats and when someone&apos;s chosen model is no longer available.</div></div>
                  <Dropdown label="Default model" className="adm-def" align="end" minWidth={240} notr value={api.default ?? ""} onChange={saveDefault}
                    options={[{ value: "", label: `${tr("Automatic")}${api.effectiveDefault ? ` (${api.catalog.flatMap((p) => p.models).find((m) => m.key === api.effectiveDefault)?.name ?? ""})` : ""}` }, ...shown.flatMap((p) => p.models.map((m) => ({ value: m.key, label: m.name, group: p.name })))]} />
                </div>
              );
            })()}
          </>
        )}
      </div>
      </>}

      <h3 className="sec">Usage limits</h3>
      {/* Hạn mức ở đây chỉ tính chi phí khóa API dùng chung; model chạy bằng gói của từng người theo hạn mức của gói (chatengine, /api/llm bỏ qua overLimit). */}
      {api && <p className="d adm-privacy"><UsageIcon size={14} />{api.catalog.some((p) => p.models.length) ? "These limits cover models reached through a shared API key, where usage is the real API cost of each call. Models a person signs in to with their own plan follow that plan's limits instead." : "No shared API key is linked, so these limits have no effect right now. Everyone uses their own AI plan, and that plan's limits apply."}</p>}
      {/* Không có khóa dùng chung: ô đô la không chặn được gì, gập lại để quản trị viên không tưởng đã giới hạn được ai. Vẫn mở được để đặt sẵn. */}
      {!api || api.catalog.some((p) => p.models.length) || showLimits ? <UsageAdmin say={app.say} Toggle={Toggle} /> : <button className="btn sm" onClick={() => setShowLimits(true)}>Set limits for later</button>}

      {d.settings.speechBudget && (
        <div className="adm-card">
          <div className="adm-card-h"><b>AI voice credit per day</b><span className="d">The ElevenLabs key is shared, so these caps stop one account from using all of it. Past a cap, people get the browser&apos;s voice until the next day (UTC). Used today: <span data-notr>{(d.settings.speechToday ?? 0).toLocaleString(locale())}</span>.</span></div>
          {!owner && <p className="api-own top"><I.Lock size={14} /><span>Only the Owner can change these caps, since the credit is paid by the Owner.</span></p>}
          {([["user", "Verified account", "Credit each account with a verified email can use."], ["unverified", "Unverified account", "Credit each account without a verified email can use."], ["global", "Whole server", sharedHint]] as const).map(([k, t, hint]) => {
            const cur = d.settings.speechBudget![k];
            return <div key={k} className="adm-perm-row"><div><div className="t">{t}</div><div className="d">{hint}</div></div><input key={String(cur)} className="field adm-num" inputMode="numeric" aria-label={t} disabled={!owner} defaultValue={cur ?? ""} onBlur={(e) => { const raw = e.target.value.trim(), n = raw === "" ? null : Number(raw); if ((n === null && k === "global") || (n !== null && Number.isFinite(n) && n >= 0)) { if (n !== cur) act(() => call("PATCH", "/api/admin/settings", { speechBudget: { [k]: n } }), "AI voice credit saved"); } else e.target.value = String(cur ?? ""); }} /></div>;
          })}
        </div>
      )}

      {d.settings.replicateBudget && (
        <div className="adm-card" style={{ marginTop: 12 }}>
          <div className="adm-card-h"><b>Replicate images per day</b><span className="d">{d.settings.replicateKey
            ? <>Images made with the shared Replicate key are billed to its account, about $0.06 each. Past a cap, people make images with their own plan until the next day (UTC). Made today: <span data-notr>{`${(d.settings.replicateToday?.images ?? 0).toLocaleString(locale())} (≈ $${(d.settings.replicateToday?.usd ?? 0).toFixed(2)})`}</span>.</>
            : <>Waiting for a Replicate key below. Until then images use each person&apos;s own plan and these caps have no effect.</>}</span></div>
          {!owner && <p className="api-own top"><I.Lock size={14} /><span>Only the Owner can change these caps, since the images are paid by the Owner.</span></p>}
          {([["user", "Verified account", "Images each account with a verified email can make per day."], ["unverified", "Unverified account", "Images each account without a verified email can make per day."], ["global", "Whole server", "Images all accounts together can make per day. Administrators count toward this cap only."]] as const).map(([k, t, hint]) => {
            const cur = d.settings.replicateBudget![k];
            return <div key={k} className="adm-perm-row"><div><div className="t">{t}</div><div className="d">{hint}</div></div><input key={String(cur)} className="field adm-num" inputMode="numeric" aria-label={`${t} · Replicate`} disabled={!owner} defaultValue={cur} onBlur={(e) => { const n = Number(e.target.value.trim()); if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= 0) { if (n !== cur) act(() => call("PATCH", "/api/admin/settings", { replicateBudget: { [k]: Math.floor(n) } }), "Image limits saved"); } else e.target.value = String(cur); }} /></div>;
          })}
        </div>
      )}

      {api && (
        <>
          {others.length > 0 && <>
            <h3 className="sec">Other shared API keys</h3>
            <p className="d pv-shared-d">Speech (ElevenLabs) and paid image generation (Replicate) work with an API key only.
              Keys for Claude, ChatGPT and the other chat models are in each row of Providers.</p>
            {!api.owner && <p className="api-own top"><I.Lock size={14} /><span>Only the Owner can add, change or remove shared API keys and prepaid balances. As an administrator you can refresh model lists and send test messages.</span></p>}
            <div className="api-list">{others.map((p) => <ProviderCard key={p.id} p={p}
              onChange={(s) => { setApi(s); refreshModels(); }}
              credit={NO_CREDIT.includes(p.id) ? undefined : api.credits?.find((c) => c.provider === p.id) ?? null} />)}</div>
          </>}
          <h3 className="sec">New models</h3>
          <ModelRegistry />
          <h3 className="sec">CLI updates</h3>
          <CliUpdates />
          <h3 className="sec">Test a model</h3>
          <TestBox catalog={api.catalog} />
        </>
      )}
    </>
  );
}
