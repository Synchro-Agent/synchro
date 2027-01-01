"use client";
import "./styles/settings.css";
// Kho kỹ năng → Connectors: kết nối Synchro với ứng dụng khác qua MCP (giống Connectors của Claude).
// Phần chính là "Composio của bạn" (có sẵn cho mọi tài khoản: bấm Liên kết Composio để đăng nhập tài khoản Composio riêng, ứng dụng liên kết trên trang Composio);
// phần riêng cho người tự thêm connector bằng địa chỉ máy chủ MCP, đăng nhập OAuth trong cửa sổ bật lên,
// bật/tắt từng connector và đặt quyền từng công cụ (luôn cho phép / hỏi trước / chặn). Kèm thẻ duyệt công cụ dùng trong chat.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAway } from "./clickaway";
import { apiFetch, NO_SERVER } from "./apierr";
import * as I from "./icons";
import { Dropdown } from "./listbox";
import { useApp } from "./store";
import { Menu } from "./ui";
import { useBack } from "./useback";
import { ConnLogo } from "./connlogo";
import { ArgsEditor, useArgs } from "./argsedit";
import { CxDetails, cxHead } from "./cxcard";
export { ConnLogo };
import type { ApprovalCall, Decision } from "./llm";
import { BulkBar, BulkButton, BulkCheck, bulkRow, each, useBulk, type Bulk, type BulkAct } from "./bulk";
import { PageBar, usePage } from "./pager";
import { tr } from "./i18n";
import { CONN_CHANGED, loginClaims } from "./connwatch";
import { SettingsSkeleton } from "./skeleton";
import { desk, useDesk } from "./desktop/bridge";
import { lazyView } from "./lazy";
// Máy chủ MCP trên máy Mac: chỉ có trong Synchro Desktop, nên web thường không tải phần này.
const LocalMcp = lazyView(() => import("./desktop/localmcp").then((m) => m.LocalMcp), null);
import { Spinner } from "./spinner";
import { useCascade } from "./cascade";

type Perm = "allow" | "chat" | "ask" | "block";
// askOnly: chỉ đặt được Hỏi mỗi lần hoặc Chặn (bash / workbench của Composio). Gọi API đặt được mọi quyền nhưng quyền chỉ áp cho GET đọc.
type Tool = { name: string; title: string; description: string; readOnly: boolean; guessed?: boolean; destructive: boolean; perm: Perm; locked?: "setting" | "admin"; askOnly?: boolean };
/** Composio: quyền thao tác ghi của một ứng dụng (Gmail, Google Docs…). */
type AppPerm = { app: string; name: string; perm: Perm; logo?: string; icon?: string };
type Settings = { chat: boolean; projects: boolean; newTools: "auto" | "ask" | "block"; destructive: boolean; maxCalls: number };
export type Conn = {
  id: string; name: string; url: string; host: string; dir: string | null; logo?: string; color?: string; icon?: string; site?: string; enabled: boolean;
  status: "ok" | "needs_auth" | "forbidden" | "error"; error: string | null; serverName: string | null; auth: "none" | "oauth" | "token"; tools: Tool[]; checkedAt: number | null;
  settings: Settings; adminBlocked: boolean; lastError?: string | null; vendorBlocked?: { why: string; whyVi: string } | null; needsScope?: boolean; toolsTotal?: number | null; tokenHeader?: string; ownClient?: boolean;
  apps?: AppPerm[];
};
type Policy = { custom: boolean; allowed: string[]; destructive: boolean };
// Composio của bạn: linked (đã liên kết bằng đăng nhập hoặc khóa ck_), unlinked (chờ bấm Liên kết Composio), blocked (quản trị viên không cho tài khoản này).
// keyHint: khóa ck_ dạng che. manageUrl: trang Composio để liên kết / gỡ ứng dụng.
export type ComposioInfo = { state: "linked" | "unlinked" | "blocked"; via?: "oauth" | "key"; keyHint?: string; manageUrl: string; connector: Conn | null };
type Data = { connectors: Conn[]; composio?: ComposioInfo; policy: Policy };
/** Mọi connector của tài khoản, kể cả Composio của bạn (nằm riêng ở composio.connector). */
export const allConns = (d: { connectors: Conn[]; composio?: ComposioInfo | null }) => (d.composio?.connector ? [...d.connectors, d.composio.connector] : d.connectors);
type Res = { connectors: Conn[]; connector?: Conn; authorizeUrl?: string; error?: string };

async function api<T = Res>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await apiFetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j as { error?: string } | null)?.error || (r.status >= 500 ? NO_SERVER : `Lỗi ${r.status}`));
  if (j === null) throw new Error(NO_SERVER);
  return j as T;
}

const PERM_LABEL: Record<Perm, string> = { allow: "Always allow", chat: "Once per chat", ask: "Ask every time", block: "Blocked" };


// ---- đăng nhập trong cửa sổ bật lên ----
// Trang Synchro gửi COOP same-origin (WebContainer cần): cửa sổ đăng nhập vừa sang trang của hãng là bị tách khỏi trang này, window.opener mất và w.closed luôn báo true.
// Nên không theo dõi cửa sổ nữa: trang quay về báo kết quả qua BroadcastChannel; phòng khi trình duyệt không chuyển được tin, trang chính tự hỏi lại máy chủ mỗi 2 giây và khi
// người dùng quay lại tab. Chỉ mở cửa sổ khi đã có địa chỉ đăng nhập: connector bị từ chối hay không cần đăng nhập thì không có cửa sổ nào chớp lên.
const CHANNEL = "synchro-connector";
const FLOW_TTL = 15 * 60_000;
const STALE_AFTER = 10_000;
type LoginResult = { ok: boolean; id: string | null; message: string };
// Địa chỉ đăng nhập do máy chủ của connector khai báo: chỉ https. Nó được mở trong cửa sổ cùng nguồn với Synchro, địa chỉ javascript: sẽ chạy mã bằng phiên của người dùng.
const safeLogin = (raw: string) => { try { const u = new URL(raw); return u.protocol === "https:" || (u.protocol === "http:" && location.protocol === "http:"); } catch { return false; } };
// Trong Synchro Desktop window.open luôn trả null: app mở trang đăng nhập bằng trình duyệt của máy (desktop/src/main/
// webguard.ts). Coi như đã mở, nên không báo "bị chặn" và không rơi sang đăng nhập ngay trong view của app.
const openLogin = (url: string) => !!window.open(url, "synchro-connector", "popup,width=560,height=720") || !!desk();
const tag = (c: Conn) => ({ id: c.id, checked: c.checkedAt, lastErr: c.lastError ?? null, at: Date.now() });

/** any: nhận cả kết quả của luồng do thẻ khác mở (trang Connectors); mặc định chỉ nhận luồng của chính nó. */
function useLoginFlow(onDone: (m: LoginResult) => void, o: { any?: boolean; onList?: (d: Data) => void } = {}) {
  const flow = useRef<ReturnType<typeof tag> | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  // Trình duyệt chặn cửa sổ (đã quá lâu kể từ lúc bấm): cần người dùng bấm thêm một lần.
  const [blocked, setBlocked] = useState<{ id: string; url: string } | null>(null);
  // Địa chỉ đăng nhập của luồng đang chờ: bấm lại thì mở đúng địa chỉ này, không gọi máy chủ rồi mở cửa sổ sau một lần chờ nữa (trình duyệt sẽ lại chặn).
  const last = useRef<string | null>(null);
  // Người dùng đã quay lại trang mà chưa có kết quả: cửa sổ đăng nhập có thể đã đóng (COOP che mất w.closed nên không biết chắc), đừng nói mãi là "đang chờ".
  const [stale, setStale] = useState(false);
  const cb = useRef({ onDone, ...o });
  cb.current = { onDone, ...o };
  const finish = useCallback((m: LoginResult) => { flow.current = null; last.current = null; setPending(null); setBlocked(null); setStale(false); cb.current.onDone(m); }, []);
  useEffect(() => {
    const seen = new Set<string>();
    // Không biết kết quả của connector nào (id null: phiên đăng nhập hết hạn, sai tài khoản) thì luồng đang chờ cũng đã kết thúc.
    const mine = (id: string | null) => !!cb.current.any || (!!flow.current && (flow.current.id === id || id === null));
    loginClaims.add(mine);
    const take = (d: LoginResult & { type?: string; nonce?: string }) => {
      if (d?.type !== CHANNEL || (d.nonce && seen.has(d.nonce))) return;
      if (d.nonce) seen.add(d.nonce);
      if (mine(d.id)) finish({ ok: d.ok, id: d.id, message: d.message });
    };
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(CHANNEL);
      bc.onmessage = (e) => { if (e.data?.type === CHANNEL) { bc?.postMessage({ type: `${CHANNEL}-ack`, nonce: e.data.nonce }); take(e.data); } };
    } catch {}
    const onMsg = (e: MessageEvent) => { if (e.origin === location.origin) take(e.data); };
    window.addEventListener("message", onMsg);
    const check = async (back?: unknown) => {
      const f = flow.current;
      if (!f) return;
      if (Date.now() - f.at > FLOW_TTL) { flow.current = null; last.current = null; setPending(null); setStale(false); return; }
      const d = await api<Data>("GET", "/api/connectors").catch(() => null);
      if (!d || flow.current !== f) return;
      cb.current.onList?.(d);
      const c = allConns(d).find((x) => x.id === f.id);
      if (!c) { flow.current = null; last.current = null; setPending(null); setStale(false); return; }
      if (c.status === "ok" && c.checkedAt !== f.checked) finish({ ok: true, id: c.id, message: `Đã kết nối ${c.name}` });
      else if (c.status !== "ok" && c.error) finish({ ok: false, id: c.id, message: c.error });
      else if (c.status === "ok" && (c.lastError ?? null) !== f.lastErr && c.lastError) finish({ ok: false, id: c.id, message: c.lastError });
      else if (back && Date.now() - f.at > STALE_AFTER) setStale(true);
    };
    const onFocus = () => check(true);
    window.addEventListener("focus", onFocus);
    const t = window.setInterval(check, 2000);
    return () => { loginClaims.delete(mine); bc?.close(); window.removeEventListener("message", onMsg); window.removeEventListener("focus", onFocus); clearInterval(t); };
  }, [finish]);
  // Sau khi máy chủ trả về: có địa chỉ đăng nhập thì mở cửa sổ và bắt đầu chờ. true: đang chờ đăng nhập.
  const follow = useCallback((r: Res) => {
    if (!r.authorizeUrl || !r.connector) return false;
    if (!safeLogin(r.authorizeUrl)) throw new Error("Máy chủ của connector đưa địa chỉ đăng nhập không an toàn nên Synchro không mở.");
    flow.current = tag(r.connector);
    last.current = r.authorizeUrl;
    setPending(r.connector.id);
    setStale(false);
    if (openLogin(r.authorizeUrl)) setBlocked(null); else setBlocked({ id: r.connector.id, url: r.authorizeUrl });
    return true;
  }, []);
  // Bấm lại (bị chặn, hoặc lỡ đóng cửa sổ): mở ngay trong lúc bấm nên trình duyệt cho phép. Đã bấm mà vẫn bị chặn (chính sách trình duyệt) thì đăng nhập ngay trong tab này.
  const reopen = useCallback(() => {
    const url = blocked?.url ?? last.current;
    if (!url) return;
    if (flow.current) flow.current.at = Date.now();
    setStale(false);
    if (openLogin(url)) setBlocked(null);
    else if (blocked) location.href = url;
    else if (flow.current) setBlocked({ id: flow.current.id, url });
  }, [blocked]);
  return { follow, pending, blocked, reopen, stale };
}

const LoginBlocked = ({ onOpen }: { onOpen: () => void }) => (
  <div className="cn-pop"><I.External size={14} /><span>Your browser blocked the sign-in window.</span><button className="btn" onClick={onOpen}>Open sign-in window</button></div>
);
const ago = (t: number) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  return m < 1 ? "Checked just now" : m < 60 ? `Checked ${m} min ago` : m < 2880 ? `Checked ${Math.round(m / 60)} h ago` : `Checked ${Math.round(m / 1440)} d ago`;
};
// Lần kết nối tốt gần nhất (checkedAt chỉ cập nhật khi kiểm tra thành công): hiện trên thẻ connector đang lỗi để biết nó từng chạy khi nào.
const lastOk = (t: number) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  return m < 1 ? "Last connected just now" : m < 60 ? `Last connected ${m} min ago` : m < 2880 ? `Last connected ${Math.round(m / 60)} h ago` : `Last connected ${Math.round(m / 1440)} d ago`;
};

// Danh sách connector cho thẻ kết nối lại trong chat: nhiều thẻ cùng lúc chỉ hỏi máy chủ một lần.
let listCache: { at: number; p: Promise<Data | null> } | null = null;
const connList = () => {
  if (!listCache || Date.now() - listCache.at > 5000) listCache = { at: Date.now(), p: api<Data>("GET", "/api/connectors").catch(() => null) };
  return listCache.p;
};
// Connector cần kết nối lại, ngay trong khung chat (Synchro nói cần tới nó, hoặc nó vừa mất đăng nhập giữa lượt). Nằm trong .ai-msg nên chữ giao diện dịch bằng tr().
// done: câu trả lời đã xong: thẻ vẫn ở lại (model vừa bảo người dùng bấm nó), nhưng connector đã chạy lại rồi hay đã gỡ thì thôi không hiện.
// refused: máy chủ từ chối một công cụ (403) dù connector còn chạy: cần đi thẳng tới trang đăng nhập để đổi tài khoản hay quyền, thử lại danh sách công cụ không giải quyết được gì.
// link: Composio có sẵn mà người dùng chưa liên kết: nút "Liên kết Composio" (đăng nhập tài khoản Composio của họ trong cửa sổ bật lên).
export function ReconnectCard({ c, done }: { c: { id: string; name: string; logo?: string; color?: string; site?: string; auth?: string; refused?: boolean; link?: boolean }; done?: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "ok">("idle");
  const [err, setErr] = useState("");
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<Conn | null | undefined>(undefined);
  const f = useLoginFlow((m) => { setState(m.ok ? "ok" : "idle"); if (!m.ok) setErr(m.message); });
  const { openSettings } = useApp();
  useEffect(() => {
    let live = true;
    const load = () => { connList().then((d) => { if (live && d) setInfo(allConns(d).find((x) => x.id === c.id) ?? null); }); };
    const changed = () => { listCache = null; load(); };
    load();
    window.addEventListener(CONN_CHANGED, changed);
    return () => { live = false; window.removeEventListener(CONN_CHANGED, changed); };
  }, [c.id]);
  const isToken = !c.link && (info?.auth ?? c.auth) === "token";
  const refused = info?.status === "forbidden" || !!c.refused;
  const go = async () => {
    setState("busy"); setErr("");
    try {
      const body = isToken ? { token } : refused ? { force: true } : undefined;
      const r = c.link ? await api("POST", "/api/connectors/composio", {}) : await api("POST", `/api/connectors/${c.id}/connect`, body);
      listCache = null;
      if (f.follow(r)) { setState("idle"); return; }
      setState(r.connector?.status === "ok" ? "ok" : "idle");
    } catch (x) { setState("idle"); setErr((x as Error).message); }
  };
  if (done && state !== "ok" && !f.pending && (info === null || (info?.status === "ok" && !c.refused))) return null;
  const waiting = !!f.pending && state !== "ok";
  const line = c.link && state === "ok" ? "Đã liên kết Composio. Hãy gửi lại yêu cầu của bạn." : c.link && !waiting ? "Liên kết tài khoản Composio của bạn để Synchro dùng Gmail, Slack, Notion và các ứng dụng khác bạn liên kết trên Composio." : state === "ok" ? "Đã kết nối lại. Hãy gửi lại yêu cầu của bạn." : waiting ? (f.stale ? "Chưa đăng nhập xong? Hãy mở lại cửa sổ đăng nhập." : "Đang chờ bạn đăng nhập trong cửa sổ vừa mở…") : isToken ? "Máy chủ từ chối token của connector này. Hãy nhập token mới." : refused ? "Máy chủ từ chối quyền truy cập của tài khoản này. Hãy kết nối lại, hoặc kiểm tra quyền của tài khoản." : "Connector này cần kết nối lại để Synchro dùng được.";
  return (
    <div className="ag-ask cn-rc" role="group" aria-label={c.name}>
      <div className="ag-ask-h"><ConnLogo logo={c.logo ?? info?.logo} color={c.color ?? info?.color} icon={info?.icon} site={c.site ?? info?.site} name={c.name} size={28} />
        <div><b data-notr>{c.name}</b><span>{tr(line)}</span></div>
      </div>
      {err && <div className="api-err" role="alert"><I.Alert size={16} /><span data-notr>{tr(err)}</span></div>}
      {f.blocked && <div className="cn-pop"><I.External size={14} /><span>{tr("Trình duyệt đã chặn cửa sổ đăng nhập.")}</span><button className="btn" onClick={f.reopen}>{tr("Mở cửa sổ đăng nhập")}</button></div>}
      {state !== "ok" && isToken && !f.blocked && <form className="ag-ask-note" onSubmit={(e) => { e.preventDefault(); if (token.trim() && state !== "busy") go(); }}>
        <input type="password" autoComplete="off" spellCheck={false} aria-label={tr("Token mới")} placeholder={tr("Token mới")} value={token} onChange={(e) => setToken(e.target.value)} />
        <button type="submit" className="btn dark" disabled={state === "busy" || !token.trim()}>{state === "busy"
          ? <Spinner className="api-spin" /> : null}{tr("Lưu token")}</button>
      </form>}
      {state !== "ok" && !isToken && !f.blocked
        && <div className="ag-ask-a"><button className="btn dark" disabled={state === "busy"} onClick={waiting
        ? f.reopen : go}>{state === "busy" ? <Spinner className="api-spin" /> : null}{tr(waiting
        ? "Mở lại cửa sổ đăng nhập" : err ? "Thử lại" : c.link ? "Liên kết Composio" : "Kết nối lại")}</button>
        {/* Chưa liên kết Composio (thường gặp khi hỏi Google Docs, Gmail… mà chưa có connector): lối thẳng tới Kho kỹ năng → Connectors để xem và quản lý mọi connector. */}
        {c.link && !waiting && openSettings && <button type="button" className="btn" onClick={() => openSettings("Connectors")}>{tr("Mở trang Connectors")}</button>}</div>}
    </div>
  );
}
// Menu + ở ô chat: connector chưa dùng được thì thay nút bật / tắt bằng liên kết kết nối lại. Hãng chưa duyệt Synchro thì đưa tới Connectors để xem lý do.
export function ReconnectLink({ c, onDone, onManage, say }: { c: Conn; onDone: () => void; onManage: () => void; say: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const f = useLoginFlow((m) => { say(m.message); onDone(); });
  if (c.vendorBlocked || c.auth === "token") return <button className="cn-link cm-rec" onClick={onManage}>{c.vendorBlocked ? "Cần hãng duyệt" : "Nhập lại token"}</button>;
  const go = async () => {
    if (f.blocked || f.pending) return f.reopen();
    setBusy(true);
    try { const r = await api("POST", `/api/connectors/${c.id}/connect`); if (!f.follow(r)) { say(r.connector?.status === "ok" ? `Đã kết nối ${c.name}` : c.name); onDone(); } }
    catch (x) { say((x as Error).message); onDone(); }
    finally { setBusy(false); }
  };
  return <button className="cn-link cm-rec" disabled={busy} onClick={go}>{busy ? <Spinner className="api-spin" />
    : f.blocked ? "Mở cửa sổ đăng nhập" : f.pending ? "Đang chờ đăng nhập…" : "Kết nối lại"}</button>;
}

// only: các lựa chọn được phép (công cụ luôn hỏi: Hỏi mỗi lần / Chặn).
function PermSelect({ value, onChange, label, mixed, locked, only }: { value: Perm; onChange: (p: Perm) => void; label: string; mixed?: boolean; locked?: string; only?: Perm[] }) {
  if (locked) return <span className="cn-locked" title={locked}><I.Lock size={12} />Blocked</span>;
  return (
    <Dropdown<Perm | ""> size="sm" label={label} className={`cn-perm ${mixed ? "" : value}`} align="end" minWidth={170} value={mixed ? "" : value} onChange={(v) => v && onChange(v)}
      options={[...(mixed ? [{ value: "" as const, label: "Custom", disabled: true }] : []), ...(only ?? (["allow", "chat", "ask", "block"] as Perm[])).map((p) => ({ value: p, label: PERM_LABEL[p] }))]} />
  );
}

const LOCK_NOTE = { setting: "Turned off by this connector's setting for tools that delete data.", admin: "Your administrator doesn't allow tools that delete data." } as const;

// Cài đặt riêng của connector, hiện phía trên danh sách công cụ.
function ConnSettings({ c, policy, onSettings }: { c: Conn; policy: Policy; onSettings: (s: Partial<Settings>) => void }) {
  const st = c.settings;
  return (
    <div className="cn-set">
      <div className="cn-set-row">
        <div><b>Use in</b><div className="d">Where Synchro may use this connector.</div></div>
        <div className="cn-pills">
          <button className={st.chat ? "on" : ""} aria-pressed={st.chat} onClick={() => onSettings({ chat: !st.chat })}>{st.chat && <I.Check size={12} />}Chats</button>
          <button className={st.projects ? "on" : ""} aria-pressed={st.projects} onClick={() => onSettings({ projects: !st.projects })}>{st.projects && <I.Check size={12} />}Projects</button>
        </div>
      </div>
      <div className="cn-set-row">
        <div><b>New tools</b><div className="d">Permission for tools the server adds later. Automatic allows tools that only read and asks before the others.</div></div>
        <Dropdown<Settings["newTools"]> size="sm" label="Permission for new tools" className="cn-perm" align="end" minWidth={170} value={st.newTools} onChange={(newTools) => onSettings({ newTools })}
          options={[["auto", "Automatic"], ["ask", "Ask every time"], ["block", "Blocked"]]} />
      </div>
      <div className="cn-set-row">
        <div><b>Tools that delete data</b><div className="d">{policy.destructive ? "Let Synchro use tools the server marks as able to delete data." : LOCK_NOTE.admin}</div></div>
        <button className={`cn-switch ${st.destructive && policy.destructive ? "on" : ""}`} role="switch" aria-checked={st.destructive && policy.destructive} aria-label="Tools that delete data" disabled={!policy.destructive} onClick={() => onSettings({ destructive: !st.destructive })}><i /></button>
      </div>
      <div className="cn-set-row">
        <div><b>Calls per message</b><div className="d">Most times Synchro may call this connector while answering one message.</div></div>
        <Dropdown<number> size="sm" label="Calls per message" className="cn-perm" align="end" minWidth={150} value={st.maxCalls} onChange={(maxCalls) => onSettings({ maxCalls })}
          options={[0, 3, 5, 10, 20, 50].map((n) => (n === 0 ? [0, "No limit"] as const : { value: n, label: String(n), notr: true }))} />
      </div>
    </div>
  );
}

function ToolGroup({ title, hint, kind, tools, onPerm, onGroup }: { title: string; hint: string; kind: "read" | "write"; tools: Tool[]; onPerm: (t: Tool, p: Perm) => void; onGroup: (k: "read" | "write", p: Perm) => void }) {
  if (!tools.length) return null;
  const first = tools[0].perm;
  const mixed = tools.some((t) => t.perm !== first);
  return (
    <div className="cn-group">
      <div className="cn-group-h">
        <div><b>{title}</b><span className="d" data-notr>{` · ${tools.length}`}</span><div className="d">{hint}</div></div>
        <PermSelect label={`Permission for all: ${title}`} value={first} mixed={mixed} onChange={(p) => onGroup(kind, p)} />
      </div>
      {tools.map((t) => (
        <div key={t.name} className="cn-tool">
          <div className="cn-tool-m">
            <div className="cn-tool-n">
              {/* Tên dạng a_b_c xuống dòng ở gạch dưới, không giữa một từ. */}
              <span data-notr>{t.title.split("_").map((x, i) =>
                <Fragment key={i}>{i > 0 && <>_<wbr /></>}{x}</Fragment>)}</span>{t.title !== t.name && <span className="mono-s" data-notr>{t.name}</span>}{t.guessed && <span className="cn-tag" title="The server doesn't say whether this tool changes data. Synchro judged it read-only from its name. Set it to Ask every time if you prefer.">Unclassified</span>}</div>
            {t.description && <div className="cn-tool-d" data-notr>{t.description}</div>}
          </div>
          <PermSelect label={`Permission for ${t.title}`} value={t.perm} onChange={(p) => onPerm(t, p)} locked={t.locked ? LOCK_NOTE[t.locked] : undefined} only={t.askOnly ? ["ask", "block"] : undefined} />
        </div>
      ))}
    </div>
  );
}

// Composio: quyền thao tác thay đổi dữ liệu theo từng ứng dụng. Ứng dụng hiện ở đây sau lần đầu Synchro hỏi (hoặc bạn chọn trên thẻ duyệt).
function AppPerms({ apps, onPerm }: { apps: AppPerm[]; onPerm: (a: AppPerm, p: Perm) => void }) {
  return (
    <div className="cn-group">
      <div className="cn-group-h"><div><b>Changes in each app</b><div className="d">Creating, editing, sending or deleting in an app asks first unless you allow that app here or on the approval card.</div></div></div>
      {apps.length === 0 ? <div className="cn-tool d">No app permissions yet. Synchro asks before its first change in each app.</div> : apps.map((a) => (
        <div key={a.app} className="cn-tool">
          <div className="cn-tool-m"><div className="cn-tool-n"><ConnLogo logo={a.logo} icon={a.icon} name={a.name} size={18} /><span data-notr>{a.name}</span></div></div>
          <PermSelect label={`Permission for ${a.name}`} value={a.perm} onChange={(p) => onPerm(a, p)} />
        </div>
      ))}
    </div>
  );
}

function ConnectorCard({ c, policy, open, busy, waiting, stale, onDismissScope, onToggleOpen, onEnable, onConnect, onReauth, onCreds, onRefresh, onRemove, onPerm, onGroup, onSettings, bk }: {
  c: Conn; policy: Policy; open: boolean; busy: boolean; waiting: boolean; stale: boolean; onDismissScope: () => void; onToggleOpen: () => void; onEnable: (v: boolean) => void; onConnect: () => void; onReauth: () => void; onCreds: (mode: CredMode) => void; onRefresh: () => void; onRemove: () => void;
  onPerm: (t: Tool, p: Perm) => void; onGroup: (k: "read" | "write", p: Perm) => void; onSettings: (s: Partial<Settings>) => void; bk: Bulk<Conn>;
}) {
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState("");
  const mref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const f = (e: MouseEvent) => { if (isAway(mref.current, e.target)) setMenu(false); };
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [menu]);
  const ql = q.trim().toLowerCase();
  const shown = c.tools.filter((t) => !ql || t.title.toLowerCase().includes(ql) || t.name.toLowerCase().includes(ql) || t.description.toLowerCase().includes(ql));
  const toolCount = c.toolsTotal ? `${c.tools.length} of ${c.toolsTotal} tools` : `${c.tools.length} ${c.tools.length === 1 ? "tool" : "tools"}`;
  const status = c.adminBlocked ? "Turned off by your administrator" : c.status === "ok" ? (c.enabled ? toolCount : "Turned off") : c.vendorBlocked ? "Needs vendor approval" : waiting ? (stale ? "Sign-in not finished" : "Waiting for you to sign in…") : c.status === "forbidden" ? "Access refused" : c.auth === "token" && c.status === "needs_auth" ? "Token rejected" : c.status === "needs_auth" ? "Needs to be connected" : "Connection problem";
  return (
    <div className={`cn-card ${open && !bk.on ? "open" : ""} ${c.status !== "ok" || c.adminBlocked ? "attn" : ""}`} data-conn={c.id} {...bulkRow(bk, c)}>
      <div className="cn-card-h">
        <button className="cn-card-main" onClick={c.status === "ok" ? onToggleOpen : undefined} aria-expanded={c.status === "ok" ? open : undefined} disabled={c.status !== "ok" && !bk.on}>
          {bk.on && <BulkCheck on={bk.has(c)} />}
          <ConnLogo logo={c.logo} color={c.color} icon={c.icon} site={c.site} name={c.name} />
          <span className="cn-meta">
            <span className="cn-name"><b data-notr>{c.name}</b>{c.dir === null && <span className="cn-tag">Custom</span>}</span>
            <span className={`cn-sub ${c.adminBlocked ? "error" : c.status}`}><i /><span className="cn-st">{status}</span><span className="cn-host" data-notr><b className="cn-dot">·</b>{c.host}</span></span>
          </span>
          {c.status === "ok" && <span className="cn-chev"><I.ChevronR size={14} /></span>}
        </button>
        {!bk.on && <div className="cn-actions">
          {c.status === "ok" || c.adminBlocked
            ? <button className={`cn-switch ${c.enabled && !c.adminBlocked ? "on" : ""}`} role="switch" aria-checked={c.enabled && !c.adminBlocked} aria-label={c.enabled ? "Turn off connector" : "Turn on connector"} onClick={() => onEnable(!c.enabled)} disabled={busy || c.adminBlocked}><i /></button>
            : c.vendorBlocked ? <button className="btn cn-connect" onClick={onConnect} disabled={busy}>{busy
              ? <Spinner className="api-spin" /> : null}Try again</button>
            : c.auth === "token" && c.status === "needs_auth" ? <button className="btn dark cn-connect" onClick={() => onCreds("token")} disabled={busy}>Update token</button>
            : c.status === "error" && !waiting ? null
            : <button className="btn dark cn-connect" onClick={c.status === "forbidden" && !waiting ? onReauth
              : onConnect} disabled={busy}>{busy ? <Spinner className="api-spin" /> : null}{waiting
              ? "Open sign-in window" : c.status === "forbidden" || (c.status === "needs_auth" && c.checkedAt)
              ? "Reconnect" : "Connect"}</button>}
          <div className="cn-more" ref={mref}>
            <button className="icon-btn" aria-label="More options" aria-expanded={menu} onClick={() => setMenu(!menu)}
              disabled={busy}>{busy && c.status === "ok" ? <Spinner className="api-spin" /> : <I.Dots
              size={16} />}</button>
            {/* Menu dùng chung: Esc đóng menu rồi trả tiêu điểm về nút, không đóng luôn hộp Cài đặt bên dưới. */}
            <Menu open={menu} className="cn-menu">
                {c.status === "ok" && <button className="menu-item" onClick={() => { setMenu(false); onRefresh(); }}><I.Retry size={16} />Refresh tools</button>}
                {c.auth === "oauth" && c.status === "ok" && <button className="menu-item" onClick={() => { setMenu(false); onReauth(); }}><I.Key size={16} />Reconnect account</button>}
                {c.auth === "token" && <button className="menu-item" onClick={() => { setMenu(false); onCreds("token"); }}><I.Key size={16} />Update token</button>}
                {c.ownClient && <button className="menu-item" onClick={() => { setMenu(false); onCreds("client"); }}><I.Key size={16} />Update OAuth client</button>}
                <button className="menu-item del" onClick={() => { setMenu(false); onRemove(); }}><I.Trash size={16} />Disconnect</button>
            </Menu>
          </div>
        </div>}
      </div>
      {c.status !== "ok" && c.vendorBlocked && (
        <div className="cn-vendor">
          <p>{c.vendorBlocked.why}</p>
          <p className="d">You can try your own token or API key, though this vendor may not accept one. Synchro tests it first and saves it only if it works. If the vendor gave you an OAuth client, you can use that instead.</p>
          <div className="cn-vendor-a"><button className="cn-link" onClick={() => onCreds("token")}>Use a token instead</button><button className="cn-link" onClick={() => onCreds("client")}>Use my OAuth client</button></div>
        </div>
      )}
      {c.status !== "ok" && c.error && <div className="api-err in" role="alert"><I.Alert size={16} /><span>{c.error}</span>
        {c.status === "error" && <span className="api-err-recheck">{c.checkedAt
          ? <span className="cn-lastok">{lastOk(c.checkedAt)}</span>
          : null}<button className="btn cn-recheck" onClick={onRefresh} disabled={busy}>{busy
          ? <Spinner className="api-spin" /> : null}Check again</button></span>}
      </div>}
      {c.status === "ok" && c.needsScope && <div className="cn-pop in"><I.Key size={16} /><span>{c.auth === "token" ? "A tool needs more access than this token allows. Other tools keep working." : "A tool needs more access than this sign-in allows. Other tools keep working."}</span>{c.auth === "token" ? <button className="btn" disabled={busy} onClick={() => onCreds("token")}>Update token</button> : <button className="btn" disabled={busy} onClick={onReauth}>Grant more access</button>}<button className="icon-btn" aria-label="Dismiss" onClick={onDismissScope}><I.X size={13} /></button></div>}
      {c.status === "ok" && c.lastError && <div className="cn-warnline">
        <span className="cn-warnt"><I.Alert size={14} /><span>
          <span>Last check failed. Tools keep working with the list from the last good check. </span>
          <span>{c.lastError}</span></span></span>
        <span className="api-err-recheck">{c.checkedAt ? <span className="cn-lastok">{lastOk(c.checkedAt)}</span>
          : null}<button className="btn cn-recheck" onClick={onRefresh} disabled={busy}>{busy
          ? <Spinner className="api-spin" /> : null}Check again</button></span>
      </div>}
      {open && !bk.on && c.status === "ok" && (
        <div className="cn-body">
          <ConnSettings c={c} policy={policy} onSettings={onSettings} />
          {c.tools.length > 8 && <div className="s-search cn-search"><I.Search size={16} /><input placeholder="Search tools" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
          {c.tools.length === 0 ? <p className="d cn-empty-tools">This server doesn&apos;t offer any tools yet.</p> : <>
            <ToolGroup title="Read-only tools" hint="Look things up without changing anything." kind="read" tools={shown.filter((t) => t.readOnly)} onPerm={onPerm} onGroup={onGroup} />
            <ToolGroup title="Tools that can make changes" hint="May create, change or delete data, or the server doesn't say they're read-only." kind="write" tools={shown.filter((t) => !t.readOnly)} onPerm={onPerm} onGroup={onGroup} />
            {ql && !shown.length && <p className="d cn-empty-tools">No tools match your search.</p>}
          </>}
          <div className="cn-foot"><span data-notr>{c.serverName ? `${c.serverName} · ` : ""}{c.url}</span>{c.checkedAt ? <span> · {ago(c.checkedAt)}</span> : null}</div>
        </div>
      )}
    </div>
  );
}

// Cách đăng nhập khi thêm connector: tự động (không cần đăng nhập, hoặc OAuth), token / API key tự nhập, hay OAuth client riêng.
type CredMode = "auto" | "token" | "client";
type CustomInit = { name?: string; url?: string; mode?: CredMode; id?: string; locked?: boolean; header?: string };
type CustomValues = { name: string; url: string; clientId: string; clientSecret: string; token: string; header: string };
function Custom({ init, onClose, onAdd }: { init: CustomInit; onClose: () => void; onAdd: (v: CustomValues, done: (err?: string) => void) => void }) {
  const [name, setName] = useState(init.name ?? "");
  const [url, setUrl] = useState(init.url ?? "");
  const [mode, setMode] = useState<CredMode>(init.mode ?? "auto");
  const [cid, setCid] = useState("");
  const [sec, setSec] = useState("");
  const [token, setToken] = useState("");
  // Đổi token: hiện sẵn tên header đang dùng (không bí mật) để khỏi gửi nhầm chỗ.
  const [header, setHeader] = useState(init.header ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const urlOk = /^https?:\/\/[^\s/]+/i.test(url.trim());
  const can = !busy && name.trim().length > 0 && urlOk && (mode !== "token" || token.trim().length > 0) && (mode !== "client" || cid.trim().length > 0);
  const submit = () => {
    if (!can) return;
    setBusy(true); setErr("");
    onAdd({ name, url, clientId: mode === "client" ? cid : "", clientSecret: mode === "client" ? sec : "", token: mode === "token" ? token : "", header: mode === "token" ? header : "" }, (e) => { setBusy(false); if (e) setErr(e); });
  };
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal sm cn-custom" role="dialog" aria-label={init.locked ? "Connect" : "Add custom connector"} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="cn-custom-h"><h2>{init.locked ? <span data-notr>{name}</span> : "Add custom connector"}</h2>{!init.locked && <span className="cn-beta">Beta</span>}</div>
        <p className="d">{init.locked ? "Connect with your own credentials. They are encrypted on the server and never shown again." : "Connect Synchro to any remote MCP server. If the server needs you to sign in, a window opens so you can approve access."}</p>
        {!init.locked && <>
          <label className="api-lbl" htmlFor="cn-name">Name</label>
          <input id="cn-name" className="field" autoFocus maxLength={60} placeholder="e.g. Company wiki" value={name} onChange={(e) => setName(e.target.value)} />
          <label className="api-lbl" htmlFor="cn-url">Remote MCP server URL</label>
          <input id="cn-url" className="field" data-notr spellCheck={false} autoComplete="off" placeholder="https://example.com/mcp" value={url} onChange={(e) => setUrl(e.target.value)} />
        </>}
        <div className="api-lbl" id="cn-mode">How to sign in</div>
        <div className="cn-pills cn-modes" role="radiogroup" aria-labelledby="cn-mode">
          {!init.locked && <button type="button" role="radio" aria-checked={mode === "auto"} className={mode === "auto" ? "on" : ""} onClick={() => setMode("auto")}>Automatic</button>}
          <button type="button" role="radio" aria-checked={mode === "token"} className={mode === "token" ? "on" : ""} onClick={() => setMode("token")}>Token or API key</button>
          <button type="button" role="radio" aria-checked={mode === "client"} className={mode === "client" ? "on" : ""} onClick={() => setMode("client")}>My OAuth client</button>
        </div>
        {mode === "token" && <>
          <label className="api-lbl" htmlFor="cn-token">Token or API key</label>
          <input id="cn-token" className="field" data-notr type="password" spellCheck={false} autoComplete="off" autoFocus={init.locked} value={token} onChange={(e) => setToken(e.target.value)} />
          <label className="api-lbl" htmlFor="cn-header">Header name<span className="d"> · optional</span></label>
          <input id="cn-header" className="field" data-notr spellCheck={false} autoComplete="off" placeholder="Authorization" value={header} onChange={(e) => setHeader(e.target.value)} />
          <p className="cn-hint">Sent as Authorization: Bearer … unless you name another header, such as X-API-Key. Saved encrypted and never shown again.</p>
        </>}
        {mode === "client" && <>
          <label className="api-lbl" htmlFor="cn-cid">OAuth Client ID</label>
          <input id="cn-cid" className="field" data-notr spellCheck={false} autoComplete="off" value={cid} onChange={(e) => setCid(e.target.value)} />
          <label className="api-lbl" htmlFor="cn-sec">OAuth Client Secret<span className="d"> · optional</span></label>
          <input id="cn-sec" className="field" data-notr type="password" spellCheck={false} autoComplete="off" value={sec} onChange={(e) => setSec(e.target.value)} />
          <p className="cn-hint">Only needed when the server doesn&apos;t let apps register themselves. Use this callback URL in that app&apos;s settings: <span className="mono-s" data-notr>{`${location.origin}/api/connectors/oauth/callback`}</span></p>
        </>}
        {!init.locked && <div className="cn-warn"><I.Alert size={16} /><span>Only use connectors from developers you trust. Synchro doesn&apos;t review custom connectors, and a connector can read what you share with it and act in that service on your behalf.</span></div>}
        {err && <div className="api-err" role="alert"><I.Alert size={16} /><span>{err}</span></div>}
        <div className="api-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn dark" disabled={!can}>{busy
            ? <><Spinner className="api-spin" />Connecting…</> : init.locked ? "Connect" : "Add"}</button>
        </div>
      </form>
    </div>
  );
}

type Login = ReturnType<typeof useLoginFlow>;
// Thẻ "Composio của bạn": chưa liên kết thì một nút Liên kết Composio (đăng nhập Composio trong cửa sổ bật lên); đã liên kết thì trạng thái, bật / tắt,
// Ngắt liên kết và quyền công cụ. Không liệt kê ứng dụng: ứng dụng được liên kết / gỡ trên trang của Composio, Synchro dùng được ngay.
// Nâng cao: dán khóa người dùng ck_… thay cho đăng nhập (Synchro thử khóa với Composio trước khi lưu, lưu mã hóa, chỉ hiện dạng che).
function ComposioSection({ info, onInfo, login }: { info: ComposioInfo; onInfo: (i: ComposioInfo) => void; login: Login }) {
  const app = useApp();
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);
  const [adv, setAdv] = useState(false);
  const [key, setKey] = useState("");
  const [keyErr, setKeyErr] = useState("");
  const c = info.connector;
  type CxRes = Res & { composio: ComposioInfo };
  const waiting = !!c && login.pending === c.id;
  const link = async () => {
    if (waiting) return login.reopen();
    setBusy("link");
    try { const r = await api<CxRes>("POST", "/api/connectors/composio", {}); onInfo(r.composio); if (!login.follow(r) && r.composio.state === "linked") app.say("Linked Composio"); }
    catch (e) { app.say((e as Error).message); }
    finally { setBusy(""); }
  };
  const saveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy("key"); setKeyErr("");
    try { const r = await api<CxRes>("POST", "/api/connectors/composio", { key: key.trim() }); onInfo(r.composio); setKey(""); setAdv(false); app.say("Linked Composio"); }
    catch (x) { setKeyErr((x as Error).message); }
    finally { setBusy(""); }
  };
  const unlink = () => app.confirm("Unlink Composio?", "Synchro will forget your Composio sign-in. Your apps stay linked on Composio, and you can link again any time.", "Unlink", async () => {
    try { const r = await api<{ composio: ComposioInfo }>("DELETE", "/api/connectors/composio"); onInfo(r.composio); app.say("Unlinked Composio"); } catch (x) { app.say((x as Error).message); }
  });
  const patch = async (body: Record<string, unknown>) => {
    if (!c) return;
    try { const r = await api<Res>("PATCH", `/api/connectors/${c.id}`, body); if (r.connector) onInfo({ ...info, connector: r.connector }); }
    catch (e) { app.say((e as Error).message); }
  };
  const linked = info.state === "linked";
  const ok = linked && c?.status === "ok";
  const on = ok && !!c?.enabled;
  const status = info.state === "blocked" ? "Turned off by your administrator" : !linked ? (waiting ? "Waiting for you to sign in…" : "Not linked") : c?.status === "needs_auth" ? (info.via === "key" ? "Composio rejected the key" : "Sign-in expired") : c?.status !== "ok" ? "Connection problem" : !c.enabled ? "Turned off" : info.via === "key" ? "Linked with an API key" : "Linked";
  const tone = !linked ? "needs_auth" : ok ? (c?.enabled ? "ok" : "needs_auth") : c?.status === "needs_auth" ? "needs_auth" : "error";
  const manage = <a className="cpo-manage" href={info.manageUrl} target="_blank" rel="noopener noreferrer">Open Composio to link apps<I.External size={12} /></a>;
  return (
    <div className={`cn-card cpo-card ${open ? "open" : ""} ${linked && !ok ? "attn" : ""}`}>
      <div className="cn-card-h">
        <div className="cn-card-main cpo-main">
          <ConnLogo logo="composio" color="#5B4BDB" name="Composio" />
          <span className="cn-meta">
            <span className="cn-name"><b>Your Composio</b><span className="cn-tag">1000+ apps</span></span>
            <span className={`cn-sub ${tone}`}><i /><span className="cn-st">{status}</span></span>
          </span>
        </div>
        <div className="cn-actions">
          {ok && c && <button className={`cn-switch ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={on ? "Turn off Composio" : "Turn on Composio"} onClick={() => { onInfo({ ...info, connector: { ...c, enabled: !c.enabled } }); void patch({ enabled: !c.enabled }); }}><i /></button>}
          {info.state === "unlinked"
            && <button className="btn dark cn-connect" disabled={busy === "link"} onClick={link}>{busy === "link"
            ? <Spinner className="api-spin" /> : null}{waiting ? "Open sign-in window" : "Link Composio"}</button>}
          {linked && !ok && info.via !== "key"
            && <button className="btn dark cn-connect" disabled={busy === "link"} onClick={link}>{busy === "link"
            ? <Spinner className="api-spin" /> : null}{waiting ? "Open sign-in window"
            : "Sign in to Composio again"}</button>}
        </div>
      </div>
      {info.state === "blocked" ? <p className="cpo-note">Your administrator hasn&apos;t allowed Composio for your account.</p> : <>
        <p className="cpo-what">Link your own Composio account once. Then link apps such as Gmail, Slack, Notion and Google Drive on Composio&apos;s website: Synchro picks them up automatically and uses them in your chats.</p>
        {/* Cả khi chưa liên kết: người dùng từ chối ở trang Composio rồi tải lại trang thì đây là nơi duy nhất còn nói
            vì sao. Đang chờ đăng nhập lần mới thì lý do của lần trước không còn đúng. */}
        {!waiting && c?.status !== "ok" && c?.error
          && <div className="api-err in" role="alert"><I.Alert size={16} /><span>{tr(c.error)}</span></div>}
        {linked && c?.status === "ok" && c.lastError && <div className="cn-pop"><I.Alert size={16} /><span>{c.lastError}</span></div>}
        <div className="cpo-links">
          {manage}
          {linked && info.keyHint && <span className="cpo-key" data-notr>{info.keyHint}</span>}
          {linked && <button className="btn cpo-unlink" onClick={unlink}>Unlink</button>}
        </div>
        {c && login.blocked?.id === c.id && <LoginBlocked onOpen={login.reopen} />}
        {!linked && <>
          <button className="api-adv cpo-adv" aria-expanded={adv} onClick={() => setAdv(!adv)}><I.ChevronR size={13} />Advanced</button>
          {adv && <form className="cpo-keyform" onSubmit={saveKey}>
            <label htmlFor="cpo-key">Use a Composio API key instead of signing in</label>
            <div className="cpo-keyrow">
              <input id="cpo-key" className="field" type="password" autoComplete="off" spellCheck={false} placeholder="ck_…" value={key} onChange={(e) => setKey(e.target.value)} />
              <button type="submit" className="btn dark" disabled={!key.trim() || busy === "key"}>{busy === "key"
                ? <Spinner className="api-spin" /> : null}Save key</button>
            </div>
            <span className="d">Find it in Composio → Settings → Sessions &amp; API Key. Synchro checks the key with Composio, then stores it encrypted.</span>
            {keyErr && <div className="api-err in" role="alert"><I.Alert size={16} /><span>{tr(keyErr)}</span></div>}
          </form>}
        </>}
      </>}
      {ok && c && <>
        <button className="api-adv cpo-perm" aria-expanded={open} onClick={() => setOpen(!open)}><I.ChevronR size={13} />Tool permissions</button>
        {open && <div className="cn-body">
          <ToolGroup title="Read-only tools" hint="Find tools, check connections and run app actions that only read." kind="read" tools={c.tools.filter((t) => t.readOnly)} onPerm={(t, p) => { onInfo({ ...info, connector: { ...c, tools: c.tools.map((y) => (y.name === t.name ? { ...y, perm: p } : y)) } }); void patch({ perms: { [t.name]: p } }); }} onGroup={(k, p) => void patch({ group: { kind: k, perm: p } })} />
          <ToolGroup title="Tools that can make changes" hint="Run actions in your apps. Always allow here only covers actions that read; actions that change data follow each app's permission below. Remote commands and API calls always ask." kind="write" tools={c.tools.filter((t) => !t.readOnly)} onPerm={(t, p) => { onInfo({ ...info, connector: { ...c, tools: c.tools.map((y) => (y.name === t.name ? { ...y, perm: p } : y)) } }); void patch({ perms: { [t.name]: p } }); }} onGroup={(k, p) => void patch({ group: { kind: k, perm: p } })} />
          <AppPerms apps={c.apps ?? []} onPerm={(a, p) => { onInfo({ ...info, connector: { ...c, apps: (c.apps ?? []).map((y) => (y.app === a.app ? { ...y, perm: p } : y)) } }); void patch({ apps: { [a.app]: p } }); }} />
        </div>}
      </>}
    </div>
  );
}

/** Mã Zapier trong danh mục (shared/connectordir.ts). */
const ZAPIER = "zapier";
// Thẻ Zapier, cổng kết nối thứ hai dưới Composio. Khác Composio: hàng connector chỉ có sau khi bấm liên kết, ngắt liên kết
// là xóa hàng cùng token. Nâng cao: dán token lấy ở trang MCP của Zapier thay cho đăng nhập.
function ZapierSection({ c, setConns, login }: { c?: Conn; setConns: (l: Conn[]) => void; login: Login }) {
  const app = useApp();
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);
  const [adv, setAdv] = useState(false);
  const [key, setKey] = useState("");
  const [keyErr, setKeyErr] = useState("");
  const waiting = !!c && login.pending === c.id;
  const ok = c?.status === "ok" && !c.adminBlocked, on = ok && c.enabled;
  // Đã từng chạy (có công cụ) mà nay cần đăng nhập lại: khác với lần liên kết đầu chưa xong.
  const lapsed = !!c && !ok && (c.tools.length > 0 || c.auth === "token");
  const link = async () => {
    if (waiting) return login.reopen();
    setBusy("link");
    try {
      const r = c ? await api("POST", `/api/connectors/${c.id}/connect`)
        : await api("POST", "/api/connectors", { dir: ZAPIER });
      setConns(r.connectors);
      if (!login.follow(r) && r.connector?.status === "ok") app.say("Linked Zapier");
    } catch (e) { app.say((e as Error).message); }
    finally { setBusy(""); }
  };
  const saveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy("key"); setKeyErr("");
    try {
      const r = await api("POST", "/api/connectors", { dir: ZAPIER, token: key.trim() });
      setConns(r.connectors); setKey(""); setAdv(false); app.say("Linked Zapier");
    } catch (x) { setKeyErr((x as Error).message); }
    finally { setBusy(""); }
  };
  const drop = async () => {
    try {
      setConns((await api("DELETE", `/api/connectors/${c!.id}`)).connectors);
      setOpen(false);
      app.say("Unlinked Zapier");
    } catch (x) { app.say((x as Error).message); }
  };
  const unlink = () => app.confirm("Unlink Zapier?",
    "Synchro will forget your Zapier sign-in. Your apps stay on Zapier, and you can link again any time.",
    "Unlink", drop);
  const patch = async (body: Record<string, unknown>) => {
    try { setConns((await api("PATCH", `/api/connectors/${c!.id}`, body)).connectors); }
    catch (e) { app.say((e as Error).message); }
  };
  const onPerm = (t: Tool, p: Perm) => void patch({ perms: { [t.name]: p } });
  const onGroup = (kind: "read" | "write", perm: Perm) => void patch({ group: { kind, perm } });
  const status = c?.adminBlocked ? "Turned off by your administrator" : waiting ? "Waiting for you to sign in…"
    : ok ? (on ? "Linked" : "Turned off") : !lapsed ? "Not linked"
      : c.status === "needs_auth" ? "Sign-in expired" : "Connection problem";
  const spin = <Spinner className="api-spin" />;
  return (
    <div className={`cn-card cpo-card zap-card ${open ? "open" : ""} ${lapsed ? "attn" : ""}`}>
      <div className="cn-card-h">
        <div className="cn-card-main cpo-main">
          <ConnLogo logo={c?.logo} icon={c?.icon} site={c?.site} color="#FF4F00" name="Zapier" />
          <span className="cn-meta">
            <span className="cn-name"><b data-notr>Zapier</b></span>
            <span className={`cn-sub ${on ? "ok" : "needs_auth"}`}><i /><span className="cn-st">{status}</span></span>
          </span>
        </div>
        <div className="cn-actions">
          {ok && <button className={`cn-switch ${on ? "on" : ""}`} role="switch" aria-checked={on}
            aria-label={on ? "Turn off Zapier" : "Turn on Zapier"}
            onClick={() => void patch({ enabled: !c.enabled })}><i /></button>}
          {!ok && !c?.adminBlocked && <button className="btn dark cn-connect" disabled={busy === "link"} onClick={link}>
            {busy === "link" ? spin : null}
            {waiting ? "Open sign-in window" : lapsed ? "Sign in to Zapier again" : "Link Zapier"}</button>}
        </div>
      </div>
      <p className="cpo-what">A second way to reach your apps. Link it when an app you need isn&apos;t on Composio, or when
        your actions already live on Zapier.</p>
      {!waiting && c && !ok && c.error
        && <div className="api-err in" role="alert"><I.Alert size={14} /><span>{tr(c.error)}</span></div>}
      {ok && c.lastError && <div className="cn-pop"><I.Alert size={14} /><span>{tr(c.lastError)}</span></div>}
      <div className="cpo-links">
        <a className="cpo-manage" href="https://mcp.zapier.com" target="_blank" rel="noopener noreferrer">
          Open Zapier to choose apps<I.External size={12} /></a>
        {c && (ok || lapsed || c.adminBlocked) && <button className="btn cpo-unlink" onClick={unlink}>Unlink</button>}
      </div>
      {c && login.blocked?.id === c.id && <LoginBlocked onOpen={login.reopen} />}
      {!ok && !c?.adminBlocked && <>
        <button className="api-adv cpo-adv" aria-expanded={adv} onClick={() => setAdv(!adv)}>
          <I.ChevronR size={13} />Advanced</button>
        {adv && <form className="cpo-keyform" onSubmit={saveKey}>
          <label htmlFor="zap-key">Use a Zapier token instead of signing in</label>
          <div className="cpo-keyrow">
            <input id="zap-key" className="field" type="password" autoComplete="off" spellCheck={false}
              value={key} onChange={(e) => setKey(e.target.value)} />
            <button type="submit" className="btn dark" disabled={!key.trim() || busy === "key"}>
              {busy === "key" ? spin : null}Save token</button>
          </div>
          <span className="d">Create it on Zapier&apos;s MCP page. Synchro checks the token with Zapier, then stores it
            encrypted.</span>
          {keyErr && <div className="api-err in" role="alert"><I.Alert size={14} /><span>{tr(keyErr)}</span></div>}
        </form>}
      </>}
      {ok && <>
        <button className="api-adv cpo-perm" aria-expanded={open} onClick={() => setOpen(!open)}>
          <I.ChevronR size={13} />Tool permissions</button>
        {open && <div className="cn-body">
          <ToolGroup title="Read-only tools" hint="Find actions, check their settings and run actions that only read."
            kind="read" tools={c.tools.filter((t) => t.readOnly)}
            onPerm={onPerm} onGroup={onGroup} />
          <ToolGroup title="Tools that can make changes"
            hint="Change data, or change which apps Zapier may use. They ask every time, or you can block them."
            kind="write" tools={c.tools.filter((t) => !t.readOnly)}
            onPerm={onPerm} onGroup={onGroup} />
        </div>}
      </>}
    </div>
  );
}

export function ConnectorsPanel() {
  const app = useApp();
  const onDesk = !!useDesk();
  const [data, setData] = useState<Data | null>(null);
  const casc = useCascade(!!data?.connectors.length);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // Nhiều mục có thể đang kết nối cùng lúc: hãng đang treo không được khóa nút của các mục khác.
  const [busy, setBusySet] = useState<ReadonlySet<string>>(() => new Set());
  const mark = (id: string, on: boolean) => setBusySet((b) => { const n = new Set(b); if (on) n.add(id); else n.delete(id); return n; });
  const [custom, setCustom] = useState<CustomInit | null>(null);

  const load = useCallback(() => api<Data>("GET", "/api/connectors").then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useBack(load);
  const apply = (r: Res) => setData((d) => (d ? { ...d, connectors: r.connectors } : d));
  const setCx = (composio: ComposioInfo) => setData((d) => (d ? { ...d, composio } : d));

  // Kết quả đăng nhập: báo từ cửa sổ đăng nhập, hoặc tự thấy khi hỏi lại máy chủ (xem useLoginFlow).
  const login = useLoginFlow((m) => {
    app.say(m.message);
    load().then(() => { if (!m.id) return; if (m.ok) setOpen(m.id); setSeek(m.id); });
  }, { any: true, onList: (d) => setData(d) });
  const finished = (r: Res) => { apply(r); setSeek(r.connector?.id ?? null); if (r.connector?.status === "ok") { app.say(`Connected ${r.connector.name}`); setOpen(r.connector.id); } };

  const addCustom = async (init: CustomInit, v: CustomValues, done: (err?: string) => void) => {
    // Connector đã có (thẻ Canva chờ kết nối…): dùng thông tin mới cho chính nó, giữ quyền đã đặt.
    try { const r = init.id ? await api("POST", `/api/connectors/${init.id}/connect`, { token: v.token, header: v.header, clientId: v.clientId, clientSecret: v.clientSecret }) : await api("POST", "/api/connectors", v); done(); setCustom(null); apply(r); setSeek(r.connector?.id ?? null); if (!login.follow(r)) finished(r); }
    catch (x) { done((x as Error).message); load(); }
  };
  const reconnect = async (c: Conn, force = false) => {
    // Đang chờ đăng nhập: mở lại đúng địa chỉ đã có.
    if (login.pending === c.id) return login.reopen();
    mark(c.id, true);
    try { const r = await api("POST", `/api/connectors/${c.id}/connect`, force ? { force: true } : undefined); apply(r); if (!login.follow(r)) finished(r); }
    catch (x) { app.say((x as Error).message); load(); }
    finally { mark(c.id, false); }
  };
  const refresh = async (c: Conn) => {
    mark(c.id, true);
    try { apply(await api("POST", `/api/connectors/${c.id}/refresh`)); app.say("Tools refreshed"); }
    catch (x) { app.say((x as Error).message); load(); }
    finally { mark(c.id, false); }
  };
  const patch = async (c: Conn, body: Record<string, unknown>, optimistic: (c: Conn) => Conn) => {
    setData((d) => (d ? { ...d, connectors: d.connectors.map((x) => (x.id === c.id ? optimistic(x) : x)) } : d));
    try { apply(await api("PATCH", `/api/connectors/${c.id}`, body)); }
    catch (x) {
      // Mất mạng thì đọc lại cũng hỏng: trả thẻ về trạng thái trước khi bấm, danh sách vẫn ở đó.
      setData((d) => (d ? { ...d, connectors: d.connectors.map((y) => (y.id === c.id ? c : y)) } : d));
      app.say((x as Error).message); load();
    }
  };
  const remove = (c: Conn) => app.confirm(`Disconnect ${c.name}?`, "Synchro will stop using this connector and forget its sign-in. You can connect it again later.", "Disconnect", async () => {
    try { apply(await api("DELETE", `/api/connectors/${c.id}`)); app.say(`Disconnected ${c.name}`); } catch (x) { app.say((x as Error).message); }
  });

  // Zapier có thẻ riêng ở trên; quản trị viên tắt mà người dùng chưa liên kết thì không hiện thẻ.
  const zap = data?.connectors.find((c) => c.dir === ZAPIER);
  const zapOn = !!zap || !!data && (data.policy.allowed.includes("*") || data.policy.allowed.includes(ZAPIER));
  const conns = (data?.connectors ?? []).filter((c) => c !== zap);
  // Chọn hàng loạt: bật / tắt, làm mới công cụ, ngắt kết nối nhiều connector cùng lúc.
  const bk = useBulk(conns, (c) => c.id);
  const pgC = usePage(conns, 10);
  // Thẻ vừa thêm hay vừa đăng nhập xong thường nằm dưới phần đang thấy (hoặc ở trang khác): đưa nó vào tầm nhìn.
  const [seek, setSeek] = useState<string | null>(null);
  const seekAt = seek === null ? -1 : conns.findIndex((c) => c.id === seek);
  const { page: pageNow, setPage } = pgC;
  useEffect(() => {
    if (seekAt < 0) return;
    const page = Math.floor(seekAt / 10) + 1;
    if (page !== pageNow) { setPage(page); return; }
    document.querySelector(`[data-conn="${CSS.escape(seek!)}"]`)?.scrollIntoView({ block: "start" });
    setSeek(null);
  }, [seek, seekAt, pageNow, setPage]);
  const ok = (c: Conn) => c.status === "ok" && !c.adminBlocked;
  const acts: BulkAct<Conn>[] = [
    { id: "on", label: "Bật", icon: <I.Power size={16} />, when: (l) => l.some((c) => ok(c) && !c.enabled), run: (l) => each(l.filter((c) => ok(c) && !c.enabled), (c) => patch(c, { enabled: true }, (x) => ({ ...x, enabled: true }))) },
    { id: "off", label: "Tắt", icon: <I.M icon="Pause" size={16} />, when: (l) => l.some((c) => ok(c) && c.enabled), run: (l) => each(l.filter((c) => ok(c) && c.enabled), (c) => patch(c, { enabled: false }, (x) => ({ ...x, enabled: false }))) },
    { id: "refresh", label: "Làm mới công cụ", icon: <I.Retry size={16} />, when: (l) => l.some(ok), run: async (l) => { await each(l.filter(ok), async (c) => apply(await api("POST", `/api/connectors/${c.id}/refresh`))); app.say("Tools refreshed"); } },
    { id: "del", label: "Ngắt kết nối", icon: <I.Trash size={16} />, danger: true,
      confirm: (l) => ({ title: `Ngắt kết nối ${l.length} connector?`, text: "Synchro sẽ thôi dùng các connector này và quên đăng nhập của chúng. Bạn có thể kết nối lại sau.", ok: "Ngắt kết nối" }),
      run: async (l) => { await each(l, async (c) => apply(await api("DELETE", `/api/connectors/${c.id}`))); app.say(`Đã ngắt kết nối ${l.length} connector`); } },
  ];
  const head = (
    <div className="adm-head">
      <div className="adm-badge"><I.Connectors size={22} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="s-title">Connectors</div>
        <div className="d">Let Synchro use your other apps and services for more context, and take actions in them for you.</div>
      </div>
    </div>
  );
  if (err && !data) return <>{head}<div className="empty" style={{ marginTop: 40 }}><I.Alert size={24} /><span>{err}</span><button className="btn" onClick={load}>Try again</button></div></>;
  if (!data) return <>{head}<SettingsSkeleton /></>;
  return (
    <>
      {head}
      {data.composio && <ComposioSection info={data.composio} onInfo={setCx} login={login} />}
      {zapOn && <ZapierSection c={zap} login={login}
        setConns={(connectors) => setData((d) => (d ? { ...d, connectors } : d))} />}
      <h3 className="sec cpo-sec">Your own connectors</h3>
      <p className="d cpo-sec-d">For people who run their own MCP server or want to connect a service themselves, with its URL and OAuth sign-in, a token or their own OAuth client.</p>
      <div className="cn-bar">
        {data.policy.custom && <button className="btn" onClick={() => setCustom({})}><I.Plus size={16} />Add custom connector</button>}
        {conns.length > 0 && <><span style={{ flex: 1 }} /><BulkButton b={bk} /></>}
      </div>
      {login.blocked && ![data.composio?.connector?.id, zap?.id].includes(login.blocked.id)
        && <LoginBlocked onOpen={login.reopen} />}
      {conns.length === 0 ? (
        <div className="cn-empty">
          <b>No connectors of your own</b>
          <span className="d">{!data.policy.custom ? "Your administrator hasn't allowed custom connectors for your account." : data.composio?.state === "linked" ? "Add any remote MCP server by its URL. Most people don't need this: Composio above already covers popular apps." : "Add any remote MCP server by its URL, with OAuth sign-in, a token or your own OAuth client."}</span>
        </div>
      ) : (
        <div className={`cn-list${casc}`}>
          {pgC.items.map((c) => (
            <ConnectorCard key={c.id} c={c} policy={data.policy} open={open === c.id} busy={busy.has(c.id)} waiting={login.pending === c.id} stale={login.stale} onDismissScope={() => patch(c, { dismissScope: true }, (x) => ({ ...x, needsScope: false }))} onToggleOpen={() => setOpen(open === c.id ? null : c.id)}
              onEnable={(v) => patch(c, { enabled: v }, (x) => ({ ...x, enabled: v }))}
              onConnect={() => reconnect(c)} onReauth={() => reconnect(c, true)} onCreds={(mode) => setCustom({ name: c.name, url: c.url, mode, id: c.id, locked: true, header: c.tokenHeader })} onRefresh={() => refresh(c)} onRemove={() => remove(c)}
              onPerm={(t, p) => patch(c, { perms: { [t.name]: p } }, (x) => ({ ...x, tools: x.tools.map((y) => (y.name === t.name ? { ...y, perm: p } : y)) }))}
              onGroup={(k, p) => patch(c, { group: { kind: k, perm: p } }, (x) => ({ ...x, tools: x.tools.map((y) => (y.readOnly === (k === "read") ? { ...y, perm: p } : y)) }))}
              onSettings={(st) => patch(c, { settings: st }, (x) => ({ ...x, settings: { ...x.settings, ...st } }))} bk={bk} />
          ))}
          <PageBar pg={pgC} />
          <BulkBar b={bk} acts={acts} noun="connector" />
        </div>
      )}
      <p className="cn-note"><I.Lock size={12} />Sign-ins are encrypted on the server. Tools that change data ask before running unless you allow them.</p>
      {onDesk && <LocalMcp say={app.say} />}
      {custom && <Custom init={custom} onClose={() => setCustom(null)} onAdd={(v, done) => addCustom(custom, v, done)} />}
    </>
  );
}

/** Lời gọi chỉ cho phép được từng lần (máy chủ cũng không nhận quyền lâu hơn). */
const once = (x: ApprovalCall) => !!x.once || !!x.cx?.strict;
// Thẻ hỏi người dùng có cho model dùng công cụ connector hay không (hiện ngay trong cuộc trò chuyện).
export function ApprovalCard({ calls, onDone }: { calls: ApprovalCall[]; onDone: (d: Record<string, Decision>, inputs?: Record<string, Record<string, unknown>>) => void }) {
  const [i, setI] = useState(0);
  const [show, setShow] = useState<boolean | null>(null);
  const acc = useRef<Record<string, Decision>>({});
  // Tham số người dùng sửa trước khi cho phép, theo id lời gọi; edit: chữ JSON đang sửa của lời gọi hiện tại.
  const inputs = useRef<Record<string, Record<string, unknown>>>({});
  const [edit, setEdit] = useState<string | null>(null);
  const c = calls[i];
  // Lần cho phép này chỉ dùng cho đúng dữ liệu đó mà thẻ chưa nói được dữ liệu gì: mở sẵn phần dữ liệu gửi đi.
  const open = show ?? (!!c && once(c) && !c.cx);
  const input = useMemo(() => { try { return JSON.stringify(c?.input ?? {}, null, 2); } catch { return "{}"; } }, [c]);
  const es = useArgs(edit, input, c?.schema);
  if (!c) return null;
  const blocked = !!es && (es.errors.length > 0 || !es.value);
  const pick = (d: Decision) => {
    if (d !== "deny" && blocked) return;
    if (d !== "deny" && es?.changed && es.value) inputs.current[c.id] = es.value;
    acc.current[c.id] = d;
    // "Luôn cho phép" áp dụng luôn cho các lượt gọi cùng công cụ ở bước này. Composio: chỉ lượt gọi ghi trong đúng các ứng dụng vừa cho phép
    // (cho phép Google Docs không mở luôn Gmail); lời gọi luôn phải hỏi (bash, gọi API) thì từng lần.
    const scope = (x: ApprovalCall) => (once(x) ? null : (x.cx?.apps ?? []).join(","));
    if ((d === "always" || d === "chat") && scope(c) !== null) for (const x of calls) if (x.connector.id === c.connector.id && x.tool.name === c.tool.name && scope(x) === scope(c)) acc.current[x.id] ??= "allow";
    let n = i + 1;
    while (n < calls.length && acc.current[calls[n].id]) n++;
    if (n >= calls.length) onDone(acc.current, inputs.current); else { setI(n); setShow(null); setEdit(null); }
  };
  const empty = input === "{}";
  return (
    <div className="ap-card" role="alertdialog" aria-label="Cho phép dùng công cụ">
      <div className="ap-h">
        <ConnLogo logo={c.connector.logo} color={c.connector.color} icon={c.connector.icon} site={c.connector.site} name={c.cx?.name ?? c.connector.name} size={32} />
        <div className="ap-t">
          {c.cx ? <b data-notr>{cxHead(c.cx)}</b> : <b>{`Cho phép Synchro dùng "${c.tool.title}"?`}</b>}
          <span>{c.cx ? tr(c.cx.via ? "Cho phép Synchro làm việc này qua Zapier của bạn?"
            : "Cho phép Synchro làm việc này qua Composio của bạn?") : `Công cụ của ${c.connector.name}`}{calls.length > 1 && <span data-notr>{` · ${i + 1}/${calls.length}`}</span>}</span>
        </div>
      </div>
      {c.cx ? <CxDetails cx={c.cx} /> : c.tool.description && <p className="ap-d" data-notr>{c.tool.description}</p>}
      {c.tool.destructive && <div className="ap-warn"><I.Alert size={16} /><span>Công cụ này có thể tạo, sửa hoặc xóa dữ liệu trong ứng dụng của bạn.</span></div>}
      {edit === null && !empty && <button className="api-adv ap-more" aria-expanded={open}
        onClick={() => setShow(!open)}><I.ChevronR size={13} />Xem dữ liệu gửi đi</button>}
      {edit === null && open && !empty && <pre className="ap-in" data-notr>{input}</pre>}
      {edit !== null && es && <ArgsEditor text={edit} onText={setEdit} state={es} />}
      <div className="ap-a">
        {c.editable && (edit === null
          ? <button className="btn ap-edit" onClick={() => setEdit(input)} aria-label="Sửa tham số trước khi cho phép"><I.Icon name="BracesCode" size={16} />Sửa</button>
          : <button className="btn ap-edit" onClick={() => setEdit(null)}>Hủy sửa</button>)}
        <button className="btn" onClick={() => pick("deny")}>Từ chối</button>
        {/* Nút chính (và tiêu điểm sẵn) là cho phép một lần: Enter không bao giờ cấp quyền vĩnh viễn; "Luôn cho phép" là lựa chọn phụ, phải bấm có chủ đích. */}
        {!once(c) && <button className="btn" disabled={blocked} onClick={() => pick("always")}>Luôn cho phép</button>}
        {!once(c) && <button className="btn" disabled={blocked} onClick={() => pick("chat")}>
          Cho phép trong cuộc trò chuyện này</button>}
        <button className="btn dark" disabled={blocked} onClick={() => pick("allow")} autoFocus={edit === null}>{es?.changed ? "Cho phép với tham số đã sửa" : "Cho phép một lần"}</button>
      </div>
    </div>
  );
}
