"use client";
// Thẻ mức dùng: một thẻ cho mỗi gói đã đăng nhập (chỉ những cửa sổ hãng báo về), một thẻ chung cho các khóa API. Bảng
// nhỏ của vòng tròn (usagering.tsx) và Cài đặt → Mức dùng (usageui.tsx) dùng chung nên hai nơi luôn cùng số, cùng chữ.
import { useEffect, useState } from "react";
import "./styles/usage.css";
import { BrandLogo, ProviderLogo } from "./brands";
import { getLang, tf, tr, trc, usd } from "./i18n";
import * as I from "./icons";
import { ageText, resetSentence } from "./resetfmt";
import type { Credit, Limit, PlanWindow, SubUsage, UsageState, VendorUsage } from "./usagering";

export const money = (v: number) => (v > 0 && v < 0.01 ? `<${usd(0.01)}` : usd(v, v >= 100 ? 0 : 2));
/** Màu chỉ đổi khi gần hết (từ 80%) và khi đã hết. */
export const level = (p: number) => (p >= 100 ? "hot" : p >= 80 ? "warn" : "");
/** Chưa dùng mới ghi 0%, đã hết mới ghi 100%: 0,3% không phải là chưa dùng, 99,7% vẫn còn gửi được. */
export const pctText = (p: number) => `${p >= 100 ? 100 : p > 0 ? Math.min(99, Math.max(1, Math.round(p))) : 0}%`;

const MODEL_WIN = /^(five_hour|seven_day)_(opus|sonnet|haiku|fable)$/;
// Nhóm hạn mức của gói Google: hãng trả tên bằng tiếng Anh. "model Gemini" ngắn, dễ trùng: dịch theo ngữ cảnh.
export const groupName = (g: string) => (g === "Gemini models" ? trc("model Gemini", "nhóm hạn mức")
  : g === "Claude and GPT models" ? tr("model Claude và GPT") : g);
function windowName(w: PlanWindow): string {
  if (w.window === "plan_limit") return tr("Hạn mức gói");
  if (w.window === "overage") return tr("Tín dụng sử dụng");
  if (w.window === "seven_day_overage_included") return tr("Hằng tuần · giới hạn theo model");
  const [, base, model] = MODEL_WIN.exec(w.window) ?? [];
  if (model) {
    const name = model[0].toUpperCase() + model.slice(1);
    return `${base === "five_hour" ? tr("Phiên 5 giờ") : tr("Hằng tuần")} · ${name}`;
  }
  if (/(^|:)month$/.test(w.window)) return trc("Hằng tháng", "hạn mức");
  return w.kind === "session" ? tr("Phiên 5 giờ") : w.kind === "weekly" ? tr("Hằng tuần") : w.label;
}
/** Tên đầy đủ của cửa sổ khi đứng một mình (thông báo chạm giới hạn): kèm nhóm model. */
export const windowTitle = (w: PlanWindow) => windowName(w) + (w.group ? ` · ${groupName(w.group)}` : "");

/** Giờ hiện tại, nhảy mỗi 30 giây khi tab đang mở để "Đặt lại sau 2 giờ 15 phút" không đứng yên. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(Date.now()); };
    const t = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return now;
}

type Meter = { name: string; pct?: number; out: boolean; idle: boolean; resetAt: number | null };

/** Một cửa sổ hạn mức: tên, phần trăm đã dùng, một thanh, một câu. */
function Win({ m, now }: { m: Meter; now: number }) {
  const pct = m.out ? 100 : m.pct;
  const when = m.resetAt && !m.idle ? resetSentence(m.resetAt, getLang(), now, m.out) : "";
  const text = m.out ? [tr("Đã chạm giới hạn"), when].filter(Boolean).join(". ")
    : m.idle ? trc("Bắt đầu khi bạn gửi tin nhắn", "giờ đặt lại") : when;
  return (
    <div className={`us-win ${level(pct ?? 0)}`}>
      <span className="us-win-n">{m.name}</span>
      <span className="us-win-p"><b>{pct === undefined ? "–" : pctText(pct)}</b>
        {pct !== undefined && <small>{trc("đã dùng", "mức dùng")}</small>}</span>
      <div className="us-bar" role="progressbar" aria-label={m.name} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(pct ?? 0)}><i style={{ width: `${pct ? Math.max(pct, 1.5) : 0}%` }} /></div>
      {text && <span className="us-win-r">{text}</span>}
    </div>
  );
}
const ofPlan = (w: PlanWindow): Meter => ({
  name: windowName(w), pct: w.usedPct, out: w.status === "rejected" || (w.usedPct ?? 0) >= 100,
  idle: !!w.idle || (w.kind === "session" && !w.resetsAt && !w.usedPct), resetAt: w.resetsAt ?? null,
});
const limitName = (k: Limit["key"]) => (k === "session" ? tr("Phiên 5 giờ") : k === "weekly" ? tr("Hằng tuần")
  : trc("Hằng ngày", "hạn mức"));
const ofLimit = (l: Limit): Meter => ({
  name: limitName(l.key), pct: l.pct, out: l.pct >= 100, idle: !l.active, resetAt: l.resetAt,
});

/** Các cửa sổ, chia theo nhóm model nếu hãng chia; phiên đứng trước tuần. */
function Windows({ sub, now }: { sub: SubUsage; now: number }) {
  const rank = { session: 0, weekly: 1, other: 2 };
  const groups = [...new Set(sub.windows.map((w) => w.group ?? ""))].sort((a, b) => Number(!!a) - Number(!!b));
  return groups.map((g) => (
    <div key={g} className="us-wins">
      {g && <h4>{groupName(g)}</h4>}
      {sub.windows.filter((w) => (w.group ?? "") === g).sort((a, b) => rank[a.kind] - rank[b.kind])
        .map((w) => <Win key={w.window} m={ofPlan(w)} now={now} />)}
    </div>
  ));
}

/** Việc Antigravity đang chờ chính người dùng làm: Synchro không trả lời thay. */
const askText = (step: SubUsage["step"]) => (step === "trust"
  ? tr("Cần bạn làm một bước: mở Antigravity CLI và trả lời câu hỏi tin cậy thư mục.")
  : step === "first-run" ? tr("Cần bạn làm một bước: mở Antigravity CLI và hoàn tất phần làm quen.")
  : step === "question" ? tr("Cần bạn làm một bước: mở Antigravity CLI và trả lời câu hỏi đang chờ.") : "");

/** Dòng nhỏ dưới các con số: đang đọc số mới, việc đang chờ người dùng, hay số đã cũ hơn một giờ. */
function Foot({ sub, now }: { sub: SubUsage; now: number }) {
  const text = sub.reading ? tr("Đang đọc hạn mức…")
    : askText(sub.step) || (sub.at ? ageText(sub.at, getLang(), now) : "");
  return text ? <p className="us-hint" role={sub.reading ? "status" : undefined}>{text}</p> : null;
}

/** Gói chưa có số nào để hiện: một câu nói vì sao, kèm việc làm được nếu có. */
function NoNumbers({ sub, busy, reload, providers }: { sub: SubUsage } & Actions) {
  const open = providers && <button className="btn" onClick={providers}>{trc("Mở Providers", "mức dùng")}</button>;
  if (sub.reading) return <p className="us-hint" role="status">{tr("Đang đọc hạn mức…")}</p>;
  const again = (
    <button className="btn" disabled={busy} onClick={reload}>{trc("Đọc lại", "hạn mức")}</button>
  );
  const [text, act] = sub.relogin || sub.step === "signin" ? [tr("Gói này cần đăng nhập lại."), open]
    : sub.setup && !sub.ranAt ? [tr("Cần hoàn tất bước làm quen của Gemini trong Providers."), open]
    : sub.cli === "grok" ? [tr("Grok không báo hạn mức còn lại."), null]
    : sub.cli === "claude" ? [tr("Gửi một tin nhắn để xem hạn mức."), null]
    : sub.step === "none" ? [tr("Gói này không báo hạn mức còn lại."), null]
    : [askText(sub.step) || tr("Chưa đọc được hạn mức."), again];
  return <div className="us-none"><p>{text}</p>{act}</div>;
}

export type Actions = { busy?: boolean; reload: () => void; providers?: () => void };
function PlanCard({ name, vendor, sub, viaKey, now, ...act }: Actions & {
  name: string; vendor: string; sub: SubUsage; viaKey?: boolean; now: number;
}) {
  return (
    <section className="us-card" aria-label={name}>
      <header><BrandLogo id={vendor} size={20} /><b data-notr>{name}</b>
        {sub.plan && <span>{tf("Gói {plan}", { plan: sub.plan })}</span>}</header>
      {sub.windows.length && !sub.relogin ? <><Windows sub={sub} now={now} /><Foot sub={sub} now={now} /></>
        : <NoNumbers sub={sub} {...act} />}
      {viaKey && <p className="us-hint">{tr("Đang tạm dùng khóa API.")}</p>}
    </section>
  );
}

const creditTone = (c: Credit) => (c.pct >= 100 ? "hot" : c.pct >= 80 ? "warn" : "");
type KeyRow = Pick<VendorUsage, "vendor" | "name" | "logo" | "cost" | "credit">;
/**
 * Các khóa API: không có phiên, mỗi khóa một dòng chi phí tháng này; bên dưới là hạn mức chi tiêu của tài khoản nếu có.
 */
function KeyCard({ rows, limits, now }: { rows: KeyRow[]; limits: Limit[]; now: number }) {
  const capped = limits.filter((l) => l.limit !== null);
  return (
    <section className="us-card" aria-label={trc("Khóa API", "mức dùng")}>
      <header><I.Key size={16} /><b>{trc("Khóa API", "mức dùng")}</b></header>
      {rows.map((r) => (
        <div key={r.vendor} className="us-key">
          <ProviderLogo p={{ id: r.vendor, kind: r.vendor, name: r.name, logo: r.logo }} size={16} />
          <b data-notr>{r.name}</b>
          <p><span>{tf("{cost} tháng này", { cost: money(r.cost ?? 0) })}</span>
            {r.credit && <small className={creditTone(r.credit)}>
              {tf("Còn {left}", { left: money(r.credit.remaining) })}</small>}</p>
        </div>
      ))}
      {capped.length > 0 && <div className="us-wins"><h4>{tr("Hạn mức chi tiêu của bạn")}</h4>
        {capped.map((l) => <Win key={l.key} m={ofLimit(l)} now={now} />)}</div>}
    </section>
  );
}

/** Mọi nguồn đã kết nối. first: hãng sẽ chạy lượt kế tiếp, đứng đầu trong bảng của vòng tròn. */
export function UsageCards({ st, first, ...act }: Actions & { st: UsageState; first?: string }) {
  const now = useNow();
  const live = (st.vendors ?? []).filter((v) => v.mode !== "none");
  const plans = live.filter((v) => v.sub).sort((a, b) => Number(b.vendor === first) - Number(a.vendor === first));
  const keys = live.filter((v) => v.mode === "api");
  const cards = plans.map((v) => <PlanCard key={v.vendor} name={v.name} vendor={v.vendor} sub={v.sub!}
    viaKey={v.mode === "api"} now={now} {...act} />);
  const keyCard = keys.length > 0 && <KeyCard key="keys" rows={keys} limits={st.limits} now={now} />;
  const keyFirst = keys.some((v) => v.vendor === first);
  return <div className="us-cards">{keyFirst && keyCard}{cards}{!keyFirst && keyCard}</div>;
}

const VENDOR: Record<SubUsage["cli"], string> = { claude: "anthropic", codex: "openai", agy: "google", grok: "xai" };
/** Một nguồn: model đang chọn chạy bằng gói (sub) hay bằng khóa API (key). */
export function SourceCard({ st, row, ...act }: Actions & { st: UsageState; row: KeyRow }) {
  const now = useNow();
  return (
    <div className="us-cards">
      {st.sub ? <PlanCard name={st.sub.name} vendor={VENDOR[st.sub.cli]} sub={st.sub} now={now} {...act} />
        : <KeyCard rows={[{ ...row, cost: st.cost, credit: st.credit }]} limits={st.limits} now={now} />}
    </div>
  );
}

/** Đang tải lần đầu: khung thẻ mờ, đúng chỗ các con số sẽ hiện. */
export function UsageLoading({ n = 1 }: { n?: number }) {
  return (
    <div className="us-cards" role="status" aria-label={tr("Đang tải…")}>
      {Array.from({ length: n }, (_, i) => <div key={i} className="us-card us-wait" aria-hidden><i /><i /><i /></div>)}
    </div>
  );
}
export function UsageError({ retry }: { retry: () => void }) {
  return (
    <div className="err-box sm" role="alert"><b>{tr("Chưa tải được mức dùng")}</b>
      <button className="btn" onClick={retry}>{tr("Thử lại")}</button></div>
  );
}
