"use client";
// Mức dùng, phần luôn có trên trang chủ: vòng tròn cạnh bộ chọn model (UsageRing), bấm vào hiện thẻ mức dùng của nguồn
// đang dùng (usagecard.tsx); dữ liệu dùng chung (useUsage), biểu tượng Mức dùng. Trang Cài đặt → Mức dùng và phần quản
// trị nằm ở usageui.tsx, chỉ tải khi mở Cài đặt.
import { useCallback, useEffect, useRef, useState } from "react";
import { AGY_GROUPS, apiPct, planPct, type NextSource } from "../shared/usagenext";
import { inFloating } from "./clickaway";
import { getLang, tf, tr, trc } from "./i18n";
import * as I from "./icons";
import { useModels } from "./models";
import { resetAt } from "./resetfmt";
import { useApp } from "./store";
import { Menu } from "./ui";
import {
  SourceCard, UsageCards, UsageError, UsageLoading, groupName, level, money, pctText, windowTitle,
} from "./usagecard";

/** turn: phần chi phí của lượt người dùng (chat, code…) trong cửa sổ, không gồm việc nền (server/usage.ts). */
export type Limit = {
  key: "session" | "weekly" | "daily"; used: number; turn?: number; limit: number | null; pct: number;
  resetAt: number | null; active: boolean;
};
export type Credit = {
  provider: string; amount: number; since: number; spent: number; remaining: number; pct: number;
};
/** Một cửa sổ hạn mức của gói do hãng báo về (server/ai/subs.ts). group: nhóm model có hạn mức riêng. */
export type PlanWindow = {
  window: string; usedPct?: number; resetsAt?: number; status?: string; label: string;
  kind: "session" | "weekly" | "other"; group?: string; idle?: boolean;
};
/**
 * at: lúc hãng trả các số này. reading: máy chủ đang đọc số mới. ranAt: lần gần nhất gói chạy được. relogin: hãng từ
 * chối phiên đăng nhập của gói. step: việc CLI đang chờ người dùng làm (server/ai/planstore.ts).
 */
export type SubUsage = {
  cli: "claude" | "codex" | "agy" | "grok"; name: string; plan: string | null; windows: PlanWindow[];
  at: number | null; setup?: boolean; relogin?: boolean; ranAt?: number | null;
  reading?: boolean; step?: "first-run" | "trust" | "signin" | "question" | "none";
};
/**
 * Một hãng: chạy bằng gói đã đăng nhập (plan), khóa API (api) hay chưa kết nối (none). vendor là tên hãng, hoặc mã của
 * khóa khi khóa không thuộc hãng nào có gói. cost: chi phí khóa API tháng này (USD).
 */
export type VendorUsage = {
  vendor: string; cli: SubUsage["cli"] | null; name: string; logo?: string; models: number;
  mode: "plan" | "api" | "none"; provider: string | null; sub?: SubUsage; cost?: number; credit?: Credit | null;
};
// next: nguồn chế độ Tự động sẽ dùng cho lượt kế tiếp (null: hết mọi nguồn; không có: máy chủ không tính được).
export type UsageState = {
  limits: Limit[]; admin: boolean; credit?: Credit | null; sub?: SubUsage; cost?: number;
  vendors?: VendorUsage[]; next?: NextSource | null;
};
const PROVIDER: Record<string, string> = {
  anthropic: "Anthropic", openai: "OpenAI", google: "Google", xai: "xAI", deepseek: "DeepSeek",
};

// ---------------------------------------------------------------- dữ liệu dùng chung
let cache: { key: string; v: UsageState } | null = null;
// Gọi sau mỗi lượt chat / Synchro Code để vòng tròn cập nhật ngay; fresh: đọc lại hạn mức của gói từ hãng ngay (nút Làm
// mới).
export const refreshUsage = (fresh = false) => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("synchro:usage", { detail: { fresh } }));
};

/** provider: hãng / gói của model đang chọn; "*" = mọi hãng (chế độ Tự động, Cài đặt → Mức dùng). */
export function useUsage(provider?: string) {
  const key = provider ?? "";
  const [got, setGot] = useState<{ key: string; v: UsageState } | null>(cache);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const want = useRef(key);
  useEffect(() => { want.current = key; }, [key]);
  // idle: lượt hỏi định kỳ, không ai vừa yêu cầu số mới: máy chủ trả số đã có, không mở CLI (codex, agy) chỉ để đọc hạn
  // mức.
  const load = useCallback(async (fresh = false, idle = false) => {
    const q = new URLSearchParams({ tz: String(new Date().getTimezoneOffset()) });
    if (provider === "*") q.set("all", "1"); else if (provider) q.set("provider", provider);
    if (fresh) q.set("fresh", "1"); else if (idle) q.set("idle", "1");
    if (fresh) setBusy(true);
    try {
      const r = await fetch(`/api/usage?${q}`, { cache: "no-store" });
      const j = r.ok ? await r.json() : null;
      if (!j?.limits) throw new Error(`/api/usage: ${r.status}`);
      // Đổi model trong lúc câu trả lời chậm hơn của lựa chọn trước còn trên đường: bỏ, không để nó đè số vừa có.
      if (want.current !== key) return;
      cache = { key, v: j };
      setGot(cache); setErr(false);
    } catch (e) {
      // Lượt hỏi định kỳ hỏng thì số cũ vẫn đứng đó; người dùng thấy lỗi khi chưa có số nào hoặc khi tự bấm đọc lại.
      console.warn("[usage]", e);
      if (!idle && want.current === key) setErr(true);
    } finally { if (fresh) setBusy(false); }
  }, [provider, key]);
  useEffect(() => {
    void load();
    const on = (e: Event) => void load(!!(e as CustomEvent).detail?.fresh);
    const vis = () => { if (!document.hidden) void load(); };
    window.addEventListener("synchro:usage", on);
    document.addEventListener("visibilitychange", vis);
    // Tab đang ẩn thì không hỏi; quay lại tab thì vis() đọc lại ngay.
    const t = setInterval(() => { if (!document.hidden) void load(false, true); }, 60_000);
    return () => {
      window.removeEventListener("synchro:usage", on);
      document.removeEventListener("visibilitychange", vis);
      clearInterval(t);
    };
  }, [load]);
  // Một gói còn đang đọc số mới ở máy chủ: hỏi lại cho tới khi xong, không bắt cả trang chờ gói đó.
  const reading = got?.key === key && (got.v.sub?.reading || got.v.vendors?.some((v) => v.sub?.reading));
  useEffect(() => {
    if (!reading) return;
    const t = setTimeout(() => void load(false, true), 1500);
    return () => clearTimeout(t);
  }, [reading, got, load]);
  // Vừa đổi model thì số của hãng cũ không được đứng dưới tên hãng mới.
  return { st: got?.key === key ? got.v : null, err, busy, load };
}

// Biểu tượng mức dùng: giọt nước trong vòng tròn.
export function UsageIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden>
      <circle cx="10" cy="10" r="7.6" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 5.6c1.9 2.3 2.9 4 2.9 5.3a2.9 2.9 0 01-5.8 0c0-1.3 1-3 2.9-5.3z" fill="currentColor" />
    </svg>
  );
}

// Báo một lần cho mỗi ngưỡng: số dư API còn 20%, 5%, hết; gói chạm giới hạn của một cửa sổ (theo từng mốc đặt lại).
function useLimitAlerts(st: UsageState | null) {
  const say = useApp().say;
  useEffect(() => {
    const on = (e: Event) => say(String((e as CustomEvent).detail ?? ""));
    window.addEventListener("synchro:notice", on);
    return () => window.removeEventListener("synchro:notice", on);
  }, [say]);
  useEffect(() => {
    if (!st) return;
    const once = (k: string, msg: string) => {
      try { if (localStorage.getItem(k)) return; localStorage.setItem(k, "1"); } catch { /* bộ nhớ trình duyệt bị chặn: vẫn báo */ }
      say(msg);
    };
    const c = st.credit;
    if (c && c.amount > 0) {
      const left = 100 - c.pct, name = PROVIDER[c.provider] ?? c.provider;
      const lv = left <= 0.01 ? 0 : left <= 5 ? 5 : left <= 20 ? 20 : null;
      if (lv !== null) once(`credit:${c.provider}:${c.since}:${lv}`, lv === 0
        ? tf("Số dư API {name} đã hết. Nạp thêm cho khóa rồi cập nhật số dư ở Cài đặt → Providers.", { name })
        : tf("Số dư API {name} sắp hết: còn {left} ({pct}%).", { name, left: money(c.remaining), pct: Math.round(left) }));
    }
    for (const w of st.sub?.windows ?? []) if (w.status === "rejected" && w.resetsAt)
      once(`plan:${st.sub!.cli}:${w.window}:${w.resetsAt}`, tf("Gói {name} đã chạm giới hạn ({win}). {reset}.",
        { name: st.sub!.name, win: windowTitle(w), reset: resetAt(w.resetsAt, getLang()) }));
  }, [st, say]);
}

// ---------------------------------------------------------------- vòng tròn cạnh bộ chọn model
/** Giờ đặt lại dạng tuyệt đối cho các hàng số liệu trong menu của Levitate; cửa sổ chưa mở thì nói lúc nào
 *  nó bắt đầu. */
export const resetText = (t: number | null, active = true) =>
  t && active ? resetAt(t, getLang()) : trc("Bắt đầu khi bạn gửi tin nhắn", "giờ đặt lại");
/** Mức đã dùng của một hãng: cửa sổ gần chạm nhất của gói; với khóa API là số dư. Menu mức dùng của
 *  Levitate dùng số này. */
export const vendorPct = (v: VendorUsage) => v.mode === "plan"
  ? Math.max(0, ...(v.sub?.windows ?? []).map((w) => (w.status === "rejected" ? 100 : w.usedPct ?? 0)))
  : v.mode === "api" ? Math.max(0, v.credit?.pct ?? 0) : 0;

/** Tên nguồn chạy lượt kế tiếp: "khóa API Claude", "gói Gemini · model Claude và GPT". */
function sourceName(n: NextSource, v?: VendorUsage) {
  const name = v?.name ?? PROVIDER[n.vendor] ?? n.vendor;
  if (n.mode === "api") return tf("khóa API {name}", { name });
  return `${tf("gói {name}", { name })}${n.group ? ` · ${groupName(n.group)}` : ""}`;
}
// Gói Google chia hạn mức theo nhóm model: tính nhóm của model đang chọn, không biết model thì nhóm gần chạm nhất.
function subPct(sub: SubUsage, model?: string) {
  if (sub.relogin) return 0;
  if (sub.cli !== "agy") return planPct(sub.windows, undefined, model);
  if (model) return planPct(sub.windows, /gemini/i.test(model) ? AGY_GROUPS.gemini : AGY_GROUPS.other);
  return Math.max(planPct(sub.windows, AGY_GROUPS.gemini), planPct(sub.windows, AGY_GROUPS.other));
}

const R = 6.4, C = 2 * Math.PI * R, RI = 3.4, CI = 2 * Math.PI * RI;
/** Vòng ngoài: phần đã dùng của nguồn. Vòng trong (inner > 0): phần hạn mức chi phí khóa API đã dùng. */
function RingIcon({ pct, inner }: { pct: number; inner: number }) {
  const arc = { fill: "none", transform: "rotate(-90 8 8)", strokeLinecap: "round" as const };
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r={R} fill="none" strokeWidth="1.8" className="bg" />
      <circle cx="8" cy="8" r={R} strokeWidth="1.8" className="fg" {...arc}
        strokeDasharray={`${(C * Math.min(100, Math.max(pct, 0.01))) / 100} ${C}`} />
      {inner > 0 && <circle cx="8" cy="8" r={RI} strokeWidth="1.6" className={`api ${level(inner)}`} {...arc}
        strokeDasharray={`${(CI * Math.min(100, Math.max(inner, 4))) / 100} ${CI}`} />}
    </svg>
  );
}

export function UsageRing({ model, extra, onDetails, up = true }: {
  model?: string; extra?: React.ReactNode; onDetails?: () => void; up?: boolean;
}) {
  // Chế độ Tự động (hoặc chưa chọn model): Synchro có thể chạy bằng bất kỳ hãng nào nên hiện mọi hãng đã kết nối.
  const auto = !model?.includes("/");
  const provider = auto ? "*" : model!.split("/")[0];
  const { st, err, busy, load } = useUsage(provider);
  const { providers } = useModels();
  const app = useApp();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.(".us-wrap") && !inFloating(e.target)) setOpen(false);
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  useLimitAlerts(st);
  const limits = st?.limits ?? [];
  const live = st?.vendors?.filter((v) => v.mode !== "none") ?? [];
  const hasKey = live.some((v) => v.mode === "api");
  // Gói: vòng tròn theo cửa sổ đang gần chạm nhất của gói. Khóa API: hạn mức chi phí của Synchro và số dư đã nạp.
  // Tự động: nguồn sẽ chạy lượt kế tiếp (máy chủ chọn bằng đúng cách chọn model của lượt chat), không phải hãng gần
  // chạm nhất: gói Gemini đã hết mà khóa API chung còn chạy thì vòng tròn hiện phần của khóa API, không "100%" đỏ. Chỉ
  // đỏ khi không còn nguồn nào. Máy chủ không tính được nguồn kế tiếp (next vắng mặt): hãng gần chạm giới hạn nhất.
  const next = auto ? st?.next : undefined;
  const empty = auto && st?.next === null && live.length > 0;
  const nextV = next ? live.find((v) => v.vendor === next.vendor) : undefined;
  const pct = next ? next.pct : empty ? 100
    : auto ? Math.max(0, hasKey ? apiPct(limits) : 0,
      ...live.map((v) => (v.mode === "plan" && v.sub ? subPct(v.sub) : v.credit?.pct ?? 0)))
    : st?.sub ? subPct(st.sub, model) : apiPct(limits, st?.credit);
  // Tự động có gói và một lượt chat / code của người dùng đã chạy bằng khóa API chung trong phiên / tuần / ngày đang
  // tính: vòng trong nhỏ cho phần hạn mức chi phí API đã dùng, để người đang nhìn % của gói vẫn thấy lượt vừa tiêu hạn
  // mức API. Chỉ có việc nền trên khóa API (embedding, rút bộ nhớ) thì không hiện, và phần trăm làm tròn còn 0 cũng
  // không hiện ("khóa API chung 0%" chỉ gây hiểu lầm). Lượt kế tiếp chạy bằng khóa API thì vòng ngoài đã là phần của
  // khóa API: không thêm vòng trong.
  const twoRings = hasKey && live.some((v) => v.mode === "plan") && next?.mode !== "api";
  const keyPct = twoRings ? apiPct(limits.filter((l) => l.active && (l.turn ?? 0) > 0)) : 0;
  const inner = Math.round(keyPct) >= 1 ? keyPct : 0;
  // Chưa đọc được số nào (gói chưa chạy lần nào, Grok, khóa API không hạn mức) thì vòng để trống, không ghi "0%".
  const capped = limits.some((l) => l.limit !== null);
  const read = (v: { sub?: SubUsage; credit?: Credit | null }) =>
    (v.sub ? !v.sub.relogin && v.sub.windows.length > 0 : capped || !!v.credit);
  const known = !!st && (empty || (next ? !nextV || read(next.mode === "api" ? { credit: nextV.credit } : nextV)
    : auto ? live.some(read) : read(st)));
  const parts = [known ? pctText(pct) : "", next ? sourceName(next, nextV) : "",
    inner ? tf("khóa API chung {pct}%", { pct: Math.round(inner) }) : ""];
  const label = !st ? tr("Mức dùng") : `${tr("Mức dùng")}: ${empty ? tr("hết mọi nguồn")
    : parts.filter(Boolean).join(" · ") || tr("chưa có số")}`;
  // Tự động có nguồn kế tiếp: đỏ chỉ khi hết mọi nguồn, nguồn kế tiếp gần chạm thì màu cảnh báo.
  const tone = auto && st?.next !== undefined ? (empty ? "hot" : pct >= 80 ? "warn" : "") : level(pct);
  const leave = (to: () => void) => () => { setOpen(false); to(); };
  const act = { busy, reload: () => void load(true), providers: leave(() => app.openSettings?.("Providers")) };
  const prov = providers.find((p) => p.id === provider);
  return (
    <div className="us-wrap">
      <button className={`us-ring ${tone} ${open ? "on" : ""}`} onClick={() => setOpen(!open)}
        aria-label={label} data-tip={label} aria-expanded={open}>
        <RingIcon pct={pct} inner={inner} />{known && <span className="us-ring-n">{pctText(pct)}</span>}
      </button>
      <Menu open={open} role="dialog" className={`us-pop ${up ? "up" : "down"}`}>
        <div className="menu-scroll gl-scroll">
          {!st ? (err ? <UsageError retry={act.reload} /> : <UsageLoading />) : <>
            {empty && <p className="us-hint">{tr("Mọi gói và khóa API đều đã chạm giới hạn.")}</p>}
            {!auto ? <SourceCard st={st} row={{ vendor: provider, name: prov?.name ?? PROVIDER[provider] ?? provider,
              logo: prov?.logo }} {...act} />
              : live.length ? <UsageCards st={st} first={next?.vendor} {...act} />
              : <div className="us-none"><p>{tr("Chưa kết nối hãng AI nào.")}</p>
                <button className="btn" onClick={act.providers}>{tr("Kết nối hãng")}</button></div>}
          </>}
          {extra}
        </div>
        {onDetails && <button className="us-more" onClick={leave(onDetails)}>
          {tr("Xem chi tiết mức dùng")}<I.ChevronR size={14} /></button>}
      </Menu>
    </div>
  );
}
