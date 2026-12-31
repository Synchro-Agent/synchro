"use client";
import "./styles/settings.css";
// Cài đặt → Providers: mỗi hãng (Claude, ChatGPT, Gemini, Grok, DeepSeek) là một mục. Bấm vào để chọn cách dùng:
// - Đăng nhập gói subscription của chính mình: máy chủ chạy CLI chính chủ (Claude Code, Codex, Antigravity, Grok CLI), Synchro chỉ hiện link
//   đăng nhập và nhận mã người dùng dán vào; thông tin đăng nhập nằm trong thư mục riêng của tài khoản trên máy chủ.
// - Liên kết khóa API (chỉ quản trị viên): khóa dùng chung cho cả hệ thống, kèm số dư đã nạp.
// Chọn cách nào thì mới hiện các bước của cách đó. DeepSeek (không có gói đăng nhập) và ElevenLabs chỉ dùng khóa API.
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "./icons";
import { useApp } from "./store";
import { call } from "./adminui";
import { modelsAt, refreshModels, useModels } from "./models";
import { BrandLogo } from "./brands";
import { ProviderCard, TestBox, type ApiProvider, type ApiState } from "./apiui";
import { ModelRegistry } from "./modelregui";
import { CliUpdates } from "./cliupdateui";
import { getLang } from "./i18n";
import { resetClock } from "./resetfmt";
import { Spinner } from "./spinner";
import { copyText, NO_COPY } from "./copytext";

type Cli = "claude" | "codex" | "agy" | "grok";
type Login = {
  state: "starting" | "open_url" | "verifying" | "verify_account" | "done" | "error"; method: string | null; url?: string;
  userCode?: string; needsCode: boolean; verify?: { url: string; tries: number }; message?: string; startedAt: number;
};
export type EngineStatus = {
  plan?: string | null; cli: Cli; installed: boolean; version: string | null; loggedIn: boolean; method: string | null;
  refused?: boolean; signedInAt?: number; detail?: string; login: Login | null; blockedUntil?: number | null;
  usingApiUntil?: number | null; apiModel?: string | null; setup?: boolean; ran?: number | null;
};

// cli: null khi hãng không có gói đăng nhập (DeepSeek chỉ có khóa API).
// plan: tài khoản cần có. Chỉ Claude Code đòi gói trả phí; ChatGPT, Gemini, Grok dùng được tài khoản miễn phí.
// img: khả năng tạo ảnh, chỉ nói điều đã kiểm chứng trên tài khoản thật: ChatGPT Plus, Grok Pro và Antigravity miễn phí đều ra ảnh thật.
const VENDORS: { id: string; cli: Cli | null; name: string; vendor: string; plan: string; via: string; img?: string }[] = [
  { id: "anthropic", cli: "claude", name: "Claude", vendor: "Anthropic", plan: "Claude Pro or Max plan", via: "Claude Code" },
  { id: "openai", cli: "codex", name: "ChatGPT", vendor: "OpenAI", plan: "ChatGPT account, free or paid", via: "Codex CLI", img: "Creates images in chat. Tested on ChatGPT Plus; the Free plan has no image tool." },
  { id: "google", cli: "agy", name: "Gemini", vendor: "Google", plan: "Google account, free or paid", via: "Antigravity CLI", img: "Creates images in chat when you ask for a photo, illustration, logo or poster. Tested on a free account." },
  { id: "xai", cli: "grok", name: "Grok", vendor: "xAI", plan: "Grok account, free or paid", via: "Grok CLI", img: "Creates images in chat. Tested on Grok Pro; limits depend on your xAI account." },
  { id: "deepseek", cli: null, name: "DeepSeek", vendor: "DeepSeek", plan: "", via: "" },
];
type Vendor = (typeof VENDORS)[number];
type PlanVendor = Vendor & { cli: Cli };
const METHOD: Record<string, string> = { token: "long-lived token", oauth: "claude.ai account", chatgpt: "ChatGPT account", apikey: "API key", google: "Google account", grok: "Grok account" };
const when = (t: number) => resetClock(t, getLang());

/** Lượt đăng nhập còn đang chờ người dùng hoặc chờ CLI (đã xong hay lỗi thì không còn gì để hiện). */
const pending = (l: Login | null | undefined) => (l && l.state !== "done" && l.state !== "error" ? l : null);

/**
 * Trạng thái CLI của chính tài khoản cho một hãng (hãng không có gói: không hỏi gì), kể cả lượt đăng nhập đang chờ.
 * Lượt đó lấy từ máy chủ, không giữ riêng ở phần thân thẻ: thu gọn thẻ, đổi mục Cài đặt hay tải lại trang rồi mở lại
 * vẫn thấy đúng mã đang chờ, không phải xin mã mới trong khi trang của hãng còn mở với mã cũ.
 */
function usePlan({ cli, name }: Vendor) {
  const app = useApp();
  const [st, setSt] = useState<EngineStatus | null>(null);
  const [err, setErr] = useState("");
  const [starting, setStarting] = useState(false);
  const base = `/api/engines/${cli}`;
  // seq: câu trả lời tới sau một lần đọc mới hơn, sau khi bấm Hủy hay bắt đầu lại là của quá khứ, bỏ qua.
  // flow: lượt đăng nhập đang theo dõi (giờ bắt đầu), 0 là không có.
  // tries: lần bấm Đăng nhập gần nhất; câu trả lời của lần trước (bấm liền hai lần, đã bấm Hủy) không được ghi đè.
  const seq = useRef(0), flow = useRef(0), tries = useRef(0);
  const read = useCallback((fresh: boolean) => (cli
    ? call<EngineStatus>("GET", `/api/engines/${cli}/status${fresh ? "?fresh=1" : ""}`)
    : Promise.reject(new Error("No plan sign-in for this provider."))), [cli]);
  // Đăng nhập chỉ xong khi chính lượt này báo xong. Không nhìn loggedIn: CLI đọc tệp trên máy nên phiên đã bị hãng thu
  // hồi vẫn là "đã đăng nhập", và mã một lần từng biến mất sau 2 giây kèm lời báo đã đăng nhập.
  const settle = useCallback((l: Login | null, signedInAt = 0) => {
    const at = flow.current, now = pending(l);
    flow.current = now?.startedAt ?? 0;
    if (!at || now) return;
    // Máy chủ chỉ nhớ kết quả một phút; tab nằm nền có khi hỏi muộn hơn: giờ đăng nhập gần nhất cho biết lượt đã xong.
    if (l?.state === "done" || (!l && signedInAt >= at)) {
      setErr("");
      const n = ++seq.current;
      void read(true).then((s) => { if (n === seq.current) setSt(s); })
        .catch((e) => console.warn("[providers] chưa đọc lại được trạng thái sau đăng nhập:", (e as Error).message))
        .then(() => refreshModels())
        .then(() => app.say(`Signed in to ${name}. Its models are now in the model picker.`));
    // Máy chủ không còn lượt này: nó nằm trong bộ nhớ tiến trình, deploy giữa chừng là mất (không phải bạn làm sai).
    } else {
      setErr(l ? l.message ?? "Sign-in failed."
        : "This sign-in stopped: it was cancelled elsewhere or the server restarted. Click Sign in to start again.");
    }
  }, [app, name, read]);
  const load = useCallback(async (fresh = false) => {
    const n = ++seq.current, s = await read(fresh);
    if (n === seq.current) { setSt(s); settle(s.login, s.signedInAt); }
    return s;
  }, [read, settle]);
  /** Lượt đăng nhập đổi theo thao tác ngay tại đây (bắt đầu, dán mã, hủy). */
  const setLogin = useCallback((l: Login | null) => {
    seq.current++;
    // Dán mã xong: thẻ đổi ngay, không hiện thêm lời "hãng đã từ chối" trong mấy giây đọc lại trạng thái.
    setSt((s) => s && { ...s, login: l, ...(l?.state === "done" ? { loggedIn: true, refused: false } : {}) });
    settle(l);
  }, [settle]);
  useEffect(() => {
    if (!cli) return;
    // Đăng nhập xong trong lúc mục này đang đóng thì không ai đọc lại model: bộ chọn model từng thiếu gói đó.
    load().then((s) => {
      if (s.loggedIn && (s.login?.state === "done" || (s.signedInAt ?? 0) > modelsAt())) void refreshModels();
    }).catch((e) => setErr(e.message));
  }, [load, cli]);
  const start = async (method?: string) => {
    // Bắt đầu lại thì lượt cũ bị máy chủ bỏ: thôi theo dõi nó để không báo nhầm là máy chủ khởi động lại.
    const n = ++tries.current;
    setStarting(true); setErr(""); flow.current = 0; seq.current++;
    try {
      const l = await call<Login>("POST", `${base}/login/start`, method ? { method } : {});
      if (n !== tries.current) return;
      if (l.state === "error") setErr(l.message ?? "Sign-in failed.");
      setLogin(l);
    } catch (e) { if (n === tries.current) setErr((e as Error).message); }
    finally { if (n === tries.current) setStarting(false); }
  };
  const cancel = () => {
    flow.current = 0; tries.current++;
    setStarting(false); setLogin(null);
    call("DELETE", `${base}/login/start`).then(() => load(true))
      .catch((e) => console.warn("[providers] chưa hủy được lượt đăng nhập:", (e as Error).message));
  };
  const login = pending(st?.login), at = login?.startedAt ?? 0;
  // Hỏi máy chủ mỗi 2 giây tới khi lượt xong; lần hỏi sau chờ lần trước trả lời. Hàm đọc qua ref để vòng hỏi không bị
  // tạo lại (và ngừng) mỗi khi context của ứng dụng đổi.
  const cur = useRef(load);
  cur.current = load;
  useEffect(() => {
    if (!at || starting) return;
    let t: ReturnType<typeof setTimeout>, stop = false;
    const tick = () => {
      t = setTimeout(() => {
        cur.current().catch((e) => console.warn("[providers] chưa hỏi được trạng thái, hỏi lại:", (e as Error).message))
          .then(() => { if (!stop) tick(); });
      }, 2000);
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }, [at, starting]);
  return { st, setSt, load, err, setErr, login, setLogin, start, starting, cancel };
}

// ---------------------------------------------------------------- đăng nhập gói subscription
/** Một lời cho cả nhãn ở đầu thẻ lẫn trong thẻ. */
const planState = ({ st, err, login }: ReturnType<typeof usePlan>) => (!st ? (err ? "Couldn't check" : "Checking…")
  : !st.installed ? "Not installed" : login ? "Signing in…" : st.refused ? "Sign in again"
    : st.loggedIn ? "Signed in" : "Not signed in");

/** Hãng đòi chủ tài khoản xác minh trước khi cho đăng nhập: mở trang của hãng, làm xong rồi quay lại đây kiểm tra. */
function VerifySteps({ url, tries, busy, check }: { url: string; tries: number; busy: boolean; check: () => void }) {
  return (
    <ol className="pv-steps pv-verify">
      <li>
        <b>Verify your Google account</b>
        <span>Your code is correct, but Google wants to confirm that this account is yours before Gemini can use it. Open the page, use the same Google account and follow the steps there.</span>
        <a className="btn dark pv-open" href={url} target="_blank" rel="noreferrer noopener">Open verification page<I.External size={12} /></a>
      </li>
      <li>
        <b>Come back here when you&apos;re done</b>
        <span>Synchro then asks Google again and finishes signing you in. The link only works for a few minutes; checking again also gets you a new one.</span>
        <button className="btn pv-open" onClick={check} disabled={busy}>{busy
          ? <><Spinner className="api-spin" />Checking…</> : "I've verified it"}</button>
        {tries > 0 && !busy && <span className="pv-still" role="status">Google hasn&apos;t confirmed this account yet. Open the page again, finish every step, then check once more.</span>}
      </li>
    </ol>
  );
}

function PlanPane({ v, admin, plan }: { v: PlanVendor; admin: boolean; plan: ReturnType<typeof usePlan> }) {
  const app = useApp();
  const models = useModels();
  const { st, setSt, load, err, setErr, login, setLogin, cancel } = plan;
  const [working, setBusy] = useState<"" | "code" | "install" | "out" | "mode">("");
  // Vừa tải lại trang lúc máy chủ đang kiểm tra mã đã dán: vẫn là đang kiểm tra.
  const busy = plan.starting ? "start" : login?.state === "verifying" ? "code" : working;
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const base = `/api/engines/${v.cli}`;
  const start = (method?: string) => { setCode(""); void plan.start(method); };
  const submit = async () => {
    if (!code.trim()) return;
    setBusy("code"); setErr("");
    try {
      setLogin(await call<Login>("POST", `${base}/login/code`, { code: code.trim() }));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); setCode(""); }
  };
  // Người dùng vừa xác minh tài khoản ở trang của hãng: hỏi lại trong chính lượt đang chờ, không phải làm lại từ đầu.
  const verified = async () => {
    setBusy("code"); setErr("");
    try { setLogin(await call<Login>("POST", `${base}/login/verified`)); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };
  const install = async () => {
    setBusy("install"); setErr("");
    try {
      const r = await call<{ ok: boolean; version: string | null; output: string }>("POST", `${base}/install`);
      if (!r.ok) setErr(r.output.split("\n").filter(Boolean).slice(-3).join("\n") || "Install failed.");
      else app.say(`Installed ${v.via} ${r.version ?? ""}`.trim());
      await load(true);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };
  // Đổi gói ở trang của hãng: Synchro đọc lại gói và danh sách model, không phải đăng xuất rồi đăng nhập lại.
  const [fresh, setFresh] = useState(false);
  const refresh = async () => {
    setFresh(true); setErr("");
    try {
      const s = await call<EngineStatus>("POST", `${base}/refresh`);
      setSt((o) => ({ ...o, ...s }));
      await refreshModels();
      app.say(!s.loggedIn || s.refused ? `Sign in to ${v.name} again`
        : s.plan ? `Checked ${v.name} again: ${s.plan}` : `Checked ${v.name} again`);
    }
    catch (e) { setErr((e as Error).message); }
    finally { setFresh(false); }
  };
  const logout = () => app.confirm(`Sign out of ${v.name}?`, `Synchro removes this sign-in from the server. ${v.name} models from your plan disappear from the model picker until you sign in again.`, "Sign out", async () => {
    setBusy("out");
    try { setSt(await call<EngineStatus>("POST", `${base}/logout`)); await refreshModels(); app.say(`Signed out of ${v.name}`); }
    catch (e) { app.say((e as Error).message); } finally { setBusy(""); }
  });
  // Dùng khóa API thay gói (chỉ khi người dùng bấm) hoặc quay lại gói.
  const switchToApi = async (on: boolean) => {
    setBusy("mode");
    try { await call("POST", `${base}/use-api`, { on }); await load(true); await refreshModels(); app.say(on ? `${v.name} now uses the shared API key until your plan resets` : `${v.name} is back on your plan`); }
    catch (e) { app.say((e as Error).message); } finally { setBusy(""); }
  };
  const copy = (t: string) => void copyText(t).then((ok) => {
    if (!ok) return app.say(NO_COPY);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  });

  const mine = models.providers.find((x) => x.plan?.cli === v.cli)?.plan?.models ?? [];
  const hasApi = !!st?.apiModel;
  const state = planState(plan), planName = st?.plan ? ` · ${st.plan[0].toUpperCase()}${st.plan.slice(1)}` : "";
  return (
    <div className="pv-pane">
      <div className="pv-pane-h">
        <div className="api-meta">
          <div className="api-sub">{st?.loggedIn && !st.refused
            ? `Signed in with your ${METHOD[st.method ?? ""] ?? "account"}${planName}${
              mine.length ? ` · ${mine.length} models` : ""}`
            : st?.refused && !login ? v.via : `${v.plan} · ${v.via}`}</div>
        </div>
        <span className={`api-badge ${login ? "" : st?.refused ? "bad" : st?.loggedIn ? "ok" : ""}`}><i />{state}</span>
        <div className="api-btns">
          {st && !st.installed && admin
            && <button className="btn dark" onClick={install} disabled={!!busy}>{busy === "install"
            ? <><Spinner className="api-spin" />Installing…</> : "Install"}</button>}
          {st?.installed && (!st.loggedIn || st.refused) && !login
            && <button className="btn dark" onClick={() => start()} disabled={!!busy}>{busy === "start"
            ? <><Spinner className="api-spin" />Starting…</> : "Sign in"}</button>}
          {st?.loggedIn && !login && <button className="icon-btn" aria-label="Refresh plan and models"
            data-tip="Refresh plan and models" disabled={fresh} onClick={refresh}>{fresh ? <Spinner
            className="api-spin" /> : <I.Retry size={16} />}</button>}
          {(st?.loggedIn || st?.refused) && !login
            && <button className="btn" onClick={logout} disabled={!!busy}>{busy === "out"
            ? <Spinner className="api-spin" /> : "Sign out"}</button>}
        </div>
      </div>
      {st && !st.installed && !admin && <p className="pv-note">{`An administrator needs to install ${v.via} on the server first.`}</p>}
      {st?.refused && !login && <p className="pv-note">
        {`${v.vendor} rejected this sign-in the last time it was used. Sign in again to keep using your plan.`}</p>}
      {busy === "install" && <p className="pv-note">{`Downloading the official ${v.via}. This can take a minute.`}</p>}
      {err && <div className="api-err in" role="alert"><I.Alert size={16} /><span>{err}</span></div>}
      {/* Gemini đã chạy được (ran): màn hình làm quen của Antigravity chỉ còn chặn việc đọc bảng hạn mức, không chặn chat (lỗi 11 của ma trận H1). */}
      {st?.loggedIn && !login && st.setup && st.ran && (
        <div className="pv-mode"><span>Gemini is working normally. Synchro can&apos;t show its plan limits yet because Antigravity&apos;s limits panel isn&apos;t available on this account; chat isn&apos;t affected, and if the plan hits its limit Synchro still notices and tells you.</span></div>
      )}
      {st?.loggedIn && !login && st.setup && !st.ran && (
        <div className="pv-mode warn"><span>Antigravity is waiting for you to finish its first-run setup: pick a color scheme, then accept its terms and choose whether Google may use your interactions. Synchro never answers these for you. Until then, chat works but plan limits can&apos;t be read.</span></div>
      )}
      {st?.loggedIn && !login && st.usingApiUntil && (
        <div className="pv-mode"><span>{`Using the shared API key instead of your plan until ${when(st.usingApiUntil)}.`}</span><button className="btn" onClick={() => switchToApi(false)} disabled={!!busy}>Back to my plan</button></div>
      )}
      {st?.loggedIn && !login && !st.usingApiUntil && st.blockedUntil && (
        <div className="pv-mode warn"><span>{`Your plan hit its limit. It resets ${when(st.blockedUntil)}.`}</span>{hasApi && <button className="btn" onClick={() => switchToApi(true)} disabled={!!busy}>Use the shared API key</button>}</div>
      )}
      {login && (
        <div className="api-form pv-flow">
          {login.verify ? <VerifySteps {...login.verify} busy={busy === "code"} check={verified} /> : <ol className="pv-steps">
            <li>
              <b>{`Open the ${v.name} sign-in page`}</b>
              <span>{v.cli === "codex" ? "Sign in to ChatGPT, then enter the one-time code below." : v.cli === "grok" ? "Sign in to Grok, then confirm the code below." : v.cli === "agy" ? "Sign in with your Google account, then copy the code the page shows you." : `Sign in with the account that has your ${v.plan.replace(/ plan$/, "")}, then copy the code the page shows you.`}</span>
              {!login.url && <span className="pv-wait"><Spinner className="api-spin" />Starting…</span>}
              {login.url && <a className="btn dark pv-open" href={login.url} target="_blank" rel="noreferrer noopener">Open sign-in page<I.External size={12} /></a>}
            </li>
            {login.userCode && (
              <li>
                <b>{v.cli === "grok" ? "Check this code" : "Enter this code"}</b>
                <span>{v.cli === "grok" ? "The sign-in page should show the same code. It expires in 10 minutes. Never share it with anyone." : "It expires in 15 minutes. Never share it with anyone."}</span>
                <div className="pv-code"><code data-notr>{login.userCode}</code><button className="icon-btn" aria-label="Copy code" data-tip={copied ? "Copied" : "Copy code"} onClick={() => copy(login.userCode!)}>{copied ? <I.M icon="Check" size={16} /> : <I.M icon="Copy" size={16} />}</button></div>
                <span className="pv-wait"><Spinner className="api-spin" />Waiting for you to approve…</span>
              </li>
            )}
            {login.needsCode && (
              <li>
                <b>Paste the code here</b>
                <span>Use the code from the page you just opened. Each time you press Sign in, a new link is created and older codes stop working.</span>
                <form className="pv-paste" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                  <input className="field" autoComplete="off" spellCheck={false}
                    placeholder="Paste the code here" aria-label="Paste the code from the sign-in page" value={code}
                    onChange={(e) => setCode(e.target.value)} disabled={busy === "code"} autoFocus />
                  <button type="submit" className="btn dark" disabled={!code.trim() || busy === "code"}>{busy === "code"
                    ? <><Spinner className="api-spin" />Checking…</> : "Continue"}</button>
                </form>
              </li>
            )}
          </ol>}
          <div className="api-actions">
            {v.cli === "claude" && login.method === "token" && <button className="api-adv pv-alt" onClick={() => start("oauth")}>Use claude.ai sign-in instead</button>}
            <button className="btn" onClick={() => { setCode(""); cancel(); }}>Cancel</button>
          </div>
          <p className="api-note"><I.Lock size={12} /><span>{v.cli === "claude" && login.method === "token" ? "Claude Code creates a long-lived sign-in token for this account. Synchro stores it encrypted and only hands it to Claude Code." : `${v.via} keeps your sign-in in a folder only your account uses on the server.`}</span></p>
        </div>
      )}
      {st?.loggedIn && mine.length > 0 && !login && <div className="api-chips">{mine.map((m) => <span key={m.key} className="api-chip" data-notr>{m.name}</span>)}</div>}
      {!login && hasApi && <p className="pv-note pv-hint">Synchro never switches from your plan to an API key on its own. When your plan hits its limit, it asks you first.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- mục của một hãng
function VendorItem({ v, admin, api, apiState, setApi }: { v: Vendor; admin: boolean; api?: ApiProvider; apiState: ApiState | null; setApi: (s: ApiState) => void }) {
  const plan = usePlan(v);
  // Mở sẵn hãng người dùng vừa chọn ở thẻ làm quen của trang chủ.
  const [open, setOpen] = useState(() => { try { if (sessionStorage.getItem("pv-open") !== v.id) return false; sessionStorage.removeItem("pv-open"); return true; } catch { return false; } });
  const [picked, setMode] = useState<"plan" | "api" | null>(null);
  const st = plan.st, flow = plan.login?.startedAt ?? 0;
  // Chưa chọn cách nào: gói đã đăng nhập (hay chỉ có một cách dùng) thì mở thẳng phần gói, thấy ngay model và nút đăng
  // xuất, không đứng ở "Đăng nhập bằng gói" như chưa đăng nhập.
  const mode = picked ?? (!v.cli ? "api" : !admin || st?.loggedIn ? "plan" : null);
  // Còn lượt đăng nhập đang chờ từ trước khi tải lại trang hay đổi mục Cài đặt: mở sẵn đúng chỗ đó. Sau đó người dùng
  // thu gọn thì để yên.
  useEffect(() => { if (flow) { setOpen(true); setMode("plan"); } }, [flow]);
  const planText = planState(plan);
  const apiText = !api ? "" : !api.configured ? "Not connected" : api.status === "error" ? "Needs attention" : `Connected · ${api.models.length} models`;
  const credit = apiState?.credits?.find((c) => c.provider === v.id) ?? null;
  return (
    <div className={`api-card pv-vendor ${open ? "open" : ""}`} data-vendor={v.id}>
      <button className="pv-vendor-h" aria-expanded={open} onClick={() => {
        setOpen(!open);
        if (open) setMode(flow ? "plan" : null);
      }}>
        <span className="api-mark" aria-hidden data-notr><BrandLogo id={v.id} size={20} /></span>
        <span className="api-meta">
          <span className="api-name"><b>{v.name}</b>{v.vendor !== v.name && <span className="api-vendor">{v.vendor}</span>}</span>
          <span className="pv-sum">
            {v.cli ? <span className={`pv-tag ${st?.loggedIn && !st.refused && !flow ? "ok" : ""}`}><i />
              {`Plan: ${planText}`}</span> : <span className="pv-tag"><i />API key only</span>}
            {admin && api && <span className={`pv-tag ${api.configured && api.status !== "error" ? "ok" : ""}`}><i />{`API: ${apiText}`}</span>}
          </span>
        </span>
        <I.ChevronR size={16} />
      </button>
      {open && (
        <div className="pv-body">
          {!v.cli && <p className="pv-note">{`${v.name} has no plan sign-in for other apps, so it connects with an API key only.`}</p>}
          {v.img && <p className="pv-note pv-hint">{v.img}</p>}
          <div className="pv-choose" role="radiogroup" aria-label={`How to use ${v.name}`}>
            {v.cli && (
              <button role="radio" aria-checked={mode === "plan"} className={`pv-opt ${mode === "plan" ? "on" : ""}`} onClick={() => setMode("plan")}>
                <I.SetAccount size={18} />
                <span><b>Sign in with your plan</b><em>{`Use your own ${v.plan}. Only your account uses it.`}</em></span>
              </button>
            )}
            {admin && (
              <button role="radio" aria-checked={mode === "api"} className={`pv-opt ${mode === "api" ? "on" : ""}`} onClick={() => setMode("api")}>
                <I.Key size={18} />
                <span><b>Link an API key</b><em>Shared with everyone on this Synchro, billed to the key.</em></span>
              </button>
            )}
          </div>
          {mode === "plan" && v.cli && <PlanPane v={v as PlanVendor} admin={admin} plan={plan} />}
          {mode === "api" && admin && (api ? <ProviderCard p={api} onChange={setApi} credit={credit} bare /> : <p className="pv-note">Loading…</p>)}
        </div>
      )}
    </div>
  );
}

export function ProvidersPanel() {
  const me = useApp().me;
  const admin = !!me?.isAdmin;
  // Máy chủ chỉ chạy bằng gói (không có khóa API dùng chung): không nói về khóa dùng chung như thể đang có.
  const shared = useModels().sharedApi;
  const [api, setApi] = useState<ApiState | null>(null);
  const [apiErr, setApiErr] = useState("");
  useEffect(() => { if (admin) call<ApiState>("GET", "/api/admin/apikeys").then(setApi).catch((e) => setApiErr(e.message)); }, [admin]);
  const update = (s: ApiState) => { setApi(s); refreshModels(); };
  const others = api?.providers.filter((p) => !VENDORS.some((v) => v.id === p.id)) ?? [];
  return (
    <>
      <div className="adm-head">
        <div className="adm-badge"><I.Sparkle size={22} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="s-title">Providers</div>
          <div className="d">{admin && shared ? "Connect Claude, ChatGPT, Gemini, Grok and DeepSeek with your own plan or with an API key shared by everyone." : admin ? "Connect Claude, ChatGPT, Gemini and Grok with your own plan. No shared API key is linked right now, so each person signs in with their own plan." : "Use your own AI accounts. ChatGPT, Gemini and Grok work on a free account; Claude needs a Pro or Max plan. Sign in once and every model your account allows shows up in the model picker, only for you."}</div>
        </div>
      </div>
      {apiErr && <div className="api-err" role="alert"><I.Alert size={16} /><span>{apiErr}</span></div>}
      {admin && api && !api.owner && <p className="api-own top"><I.Lock size={14} /><span>Only the Owner can add, change or remove shared API keys and prepaid balances. As an administrator you can refresh model lists and send test messages.</span></p>}
      {/* Hãng chỉ có khóa API (DeepSeek): chỉ quản trị viên nối được nên chỉ hiện cho quản trị viên. */}
      <div className="api-list">{VENDORS.filter((v) => admin || v.cli).map((v) => <VendorItem key={v.id} v={v} admin={admin} api={api?.providers.find((p) => p.id === v.id)} apiState={api} setApi={update} />)}</div>
      {admin && api && others.length > 0 && (
        <>
          <h3 className="sec">Other providers</h3>
          <p className="d pv-shared-d">API key only. Speech (ElevenLabs) and paid image generation (Replicate) work with an API key only.</p>
          <div className="api-list">{others.map((p) => <ProviderCard key={p.id} p={p} onChange={update} credit={p.id === "elevenlabs" || p.id === "replicate" ? undefined : api.credits?.find((c) => c.provider === p.id) ?? null} />)}</div>
        </>
      )}
      {admin && api && (
        <>
          <h3 className="sec">New models</h3>
          <ModelRegistry />
        </>
      )}
      {admin && api && (
        <>
          <h3 className="sec">CLI updates</h3>
          <CliUpdates />
        </>
      )}
      {admin && api && (
        <>
          <h3 className="sec">Test a model</h3>
          <TestBox catalog={api.catalog} />
        </>
      )}
      <h3 className="sec">How it works</h3>
      <ol className="api-steps pv-how">
        <li><b>Pick a provider, then how to connect it</b><span>{admin && shared ? "Sign in with your own plan, or link an API key that everyone on this Synchro can use." : "Sign in with your own account. Synchro runs the provider's official app on the server and shows you its sign-in link. Your password never passes through Synchro."}</span></li>
        <li><b>Chat with it</b><span>{shared ? "The model picker keeps one group per provider. A group shows your plan's models while you are signed in, otherwise the shared API models." : "The model picker keeps one group per provider and shows your plan's models while you are signed in."}</span></li>
        <li><b>When your plan runs out</b><span>{shared ? "Synchro asks before switching to the shared API key. You switch back to your plan automatically when it resets." : "Synchro shows when the plan resets. Until then you can keep going with another provider's plan if you signed in to one."}</span></li>
      </ol>
    </>
  );
}
