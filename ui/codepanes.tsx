"use client";
// Các khung bên phải của Synchro Code: terminal (PTY thật trong workspace), trình duyệt (Chromium của workspace,
// người dùng và agent cùng điều khiển). Khung Tệp ở ui/codespace/solid/filespane.tsx.
import { tf, tr } from "./i18n";
import { termDown } from "./apierr";
import { useEffect, useRef, useState } from "react";
import { isAway } from "./clickaway";
import "./styles/vendor/xterm.css";
import * as I from "./icons";
import { Mark } from "./brand";
import { isLocalUrl, readGit, useCodeUi, wsOp } from "./wsclient";
import { useLayer } from "./esclayer";
import { Spinner } from "./spinner";
import { toastBelow } from "./toastplace";
import { useScreenInput } from "./screeninput";
import { createScreenView, type ScreenState, type ScreenView } from "./screenview";

type Say = (m: string) => void;
const isDark = () => typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";

// ------------------------------------------------------------------ terminal
type TermTab = { id: number; kind: "log" | "term"; title: string };
export function TerminalPane({ sid, visible }: { sid: number; visible: boolean }) {
  const [tabs, setTabs] = useState<TermTab[]>([{ id: 1, kind: "log", title: "Agent" }, { id: 2, kind: "term", title: "Terminal" }]);
  const [act, setAct] = useState(2);
  const want = useCodeUi((s) => s.termTab);
  useEffect(() => { if (want) setAct(want.tab === "log" ? 1 : tabs.find((t) => t.kind === "term")?.id ?? 1); }, [want?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => { const id = Math.max(...tabs.map((t) => t.id)) + 1; setTabs([...tabs, { id, kind: "term", title: `Terminal ${tabs.filter((t) => t.kind === "term").length + 1}` }]); setAct(id); };
  const close = (id: number) => { const rest = tabs.filter((t) => t.id !== id); setTabs(rest); if (act === id) setAct(rest[rest.length - 1]?.id ?? 1); };
  return (
    <div className="tp">
      <div className="tp-tabs">
        {tabs.map((t) => (
          <div key={t.id} className={`tp-tab ${act === t.id ? "on" : ""}`}>
            <button onClick={() => setAct(t.id)}>{t.kind === "log" ? <Mark size={13} /> : <I.Terminal size={14} />}{t.title}</button>
            {t.kind === "term" && tabs.filter((x) => x.kind === "term").length > 1 && <button className="tp-x" onClick={() => close(t.id)} aria-label="Đóng terminal"><I.X size={11} /></button>}
          </div>
        ))}
        <button className="icon-btn tp-add" onClick={add} aria-label="Terminal mới" title="Terminal mới"><I.Plus size={16} /></button>
      </div>
      <div className="tp-body">
        {tabs.map((t) => <Term key={`${sid}-${t.id}`} sid={sid} kind={t.kind} visible={visible && act === t.id} />)}
      </div>
    </div>
  );
}

const THEMES = {
  light: {
    background: "#fcfcfa", foreground: "#1f1e1d", cursor: "#1f1e1d", selectionBackground: "#c9d9f7",
    black: "#1f1e1d", brightBlack: "#87867f", blue: "#2f6fd6", cyan: "#0f8a9a", green: "#2f8a3e", yellow: "#a26a00",
    red: "#c63c2f", magenta: "#9a3fb5", white: "#ebeae6",
    // Màu "sáng" của terminal (dòng "$ lệnh" của agent in bằng xanh lơ sáng): bộ mặc định của xterm dành cho nền tối,
    // trên nền sáng gần như không đọc được.
    brightBlue: "#1f5fc4", brightCyan: "#0b7280", brightGreen: "#237a33", brightYellow: "#8a5a00",
    brightRed: "#b3261e", brightMagenta: "#8431a0", brightWhite: "#4b4a46" },
  dark: { background: "#141414", foreground: "#ecebe6", cursor: "#ecebe6", selectionBackground: "#35507a", black: "#141414", brightBlack: "#87867f", blue: "#6aa6ff", cyan: "#4cc7d6", green: "#6ccf7a", yellow: "#e6c45c", red: "#ff7a6b", magenta: "#d38cf0", white: "#ecebe6" },
};
// Nền trong suốt: terminal nằm trên nền của khung (bảng màu hay ảnh nền của Prism). Chữ dưới con trỏ vẫn cần màu đặc.
const termTheme = () => {
  const t = isDark() ? THEMES.dark : THEMES.light;
  return { ...t, background: "#00000000", cursorAccent: t.background };
};

// Các terminal đang mở của trang, ở chỗ Obsidian Prism tìm thể hiện xterm của chủ nhà (window.__agXtermInstances,
// vendor/custom-assets/terminal-font-sync.js): phông terminal chọn trong Prism đặt thẳng vào options.fontFamily của
// từng terminal như trên cửa sổ chủ nhà gốc. Chỉ phơi chính các đối tượng Terminal đã có, không thêm gì.
const xtermList = () => {
  const w = window as unknown as { __agXtermInstances?: Set<import("@xterm/xterm").Terminal> };
  return (w.__agXtermInstances ??= new Set());
};

function Term({ sid, kind, visible }: { sid: number; kind: "log" | "term"; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ fit: () => void; connect: () => void; focus: () => void } | null>(null);
  const [st, setSt] = useState<"connecting" | "open" | "closed">("connecting");
  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let ro: ResizeObserver | null = null;
    let term: import("@xterm/xterm").Terminal | null = null;
    let stopRetry = () => {};
    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      if (disposed || !host.current) return;
      const t = new Terminal({
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12.5, lineHeight: 1.25,
        cursorBlink: kind === "term", disableStdin: kind === "log", scrollback: 8000, theme: termTheme(),
        allowTransparency: true, allowProposedApi: false,
      });
      term = t;
      const fit = new FitAddon();
      t.loadAddon(fit);
      t.open(host.current);
      xtermList().add(t);
      // bash báo sẵn khi nào một lệnh chạy: dấu nhắc bật chế độ dán có ngoặc (CSI ? 2004 h), Enter tắt nó rồi lệnh mới
      // chạy. Tắt rồi bật lại là lệnh vừa xong, tệp hay nhánh của phiên có thể đã khác: đọc lại git.
      let ran = false;
      const paste = (final: "h" | "l") => t.parser.registerCsiHandler({ prefix: "?", final }, (p) => {
        if (!p.includes(2004)) return false;
        if (final === "h" && ran) {
          readGit(sid).catch((e: unknown) => console.warn("[terminal] chưa đọc lại được git", e));
        }
        ran = final === "l";
        return false;
      });
      if (kind === "term") { paste("h"); paste("l"); }
      const refit = () => { try { if (host.current?.offsetWidth) fit.fit(); } catch {} if (ws?.readyState === 1) ws.send(JSON.stringify({ r: [t.cols, t.rows] })); };
      let retries = 0, timer: ReturnType<typeof setTimeout> | null = null;
      stopRetry = () => { if (timer) clearTimeout(timer); };
      const connect = async () => {
        if (timer) clearTimeout(timer);
        const old = ws; ws = null; old?.close();
        setSt("connecting");
        try {
          const { url } = await wsOp<{ url: string }>("ticket", sid, { kind });
          if (disposed) return;
          const s = new WebSocket(`${url}&cols=${t.cols}&rows=${t.rows}`);
          ws = s;
          s.binaryType = "arraybuffer";
          s.onopen = () => { retries = 0; setSt("open"); refit(); };
          s.onmessage = (e) => {
            if (typeof e.data === "string") { try { const j = JSON.parse(e.data); if (j.error) t.write(`\r\n\x1b[31m${j.error}\x1b[0m\r\n`); } catch {} }
            else t.write(new Uint8Array(e.data as ArrayBuffer));
          };
          // Đứt kết nối (đổi mạng, máy chủ khởi động lại, workspace tắt): tự nối lại vài lần, thưa dần. Mã 1006 chỉ có nghĩa là kết nối đứt,
          // không nói được do đâu, nên chỉ nói mất mạng khi trình duyệt báo mất mạng; hết lượt thì hỏi máy chủ tình trạng thật rồi mới hiện nút Kết nối lại.
          s.onclose = (e) => {
            if (ws !== s || disposed) return;
            const why = e.reason ? `: ${e.reason}` : navigator.onLine === false ? `: ${tr("mất kết nối mạng")}` : "";
            if (retries < 4) { const wait = 1000 * 2 ** retries++; t.write(`\r\n\x1b[2m[${tr("Đã ngắt kết nối")}${why}. ${tr("Đang nối lại…")}]\x1b[0m\r\n`); setSt("connecting"); timer = setTimeout(() => { if (!disposed) void connect(); }, wait); return; }
            setSt("closed"); t.write(`\r\n\x1b[2m[${tr("Đã ngắt kết nối")}${why}]\x1b[0m\r\n`);
            void fetch("/api/ws").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j: { available?: boolean; reason?: string; running?: boolean } | null) => {
              if (disposed || ws !== s) return;
              const msg = termDown(j, navigator.onLine !== false);
              t.write(`\x1b[2m${tr(msg)}\x1b[0m\r\n`);
            });
          };
        } catch (e) { t.write(`\x1b[31m${(e as Error).message}\x1b[0m\r\n`); setSt("closed"); }
      };
      t.onData((d) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ i: d })); });
      ro = new ResizeObserver(refit);
      ro.observe(host.current);
      api.current = { fit: refit, connect: () => { retries = 0; return connect(); }, focus: () => t.focus() };
      refit();
      connect();
    })();
    const theme = new MutationObserver(() => { if (term) term.options.theme = termTheme(); });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      disposed = true; stopRetry(); theme.disconnect(); ro?.disconnect(); const s = ws; ws = null; s?.close();
      if (term) xtermList().delete(term);
      term?.dispose();
    };
  }, [sid, kind]);
  useEffect(() => { if (visible) setTimeout(() => { api.current?.fit(); if (kind === "term") api.current?.focus(); }, 30); }, [visible, kind]);
  return (
    <div className="tp-term" style={{ display: visible ? "flex" : "none" }}>
      <div ref={host} className="tp-xterm" />
      {st === "closed" && <button className="tp-re btn" onClick={() => api.current?.connect()}><I.Retry size={16} />Kết nối lại</button>}
      {st === "connecting" && <div className="tp-wait"><Spinner className="ag-spin" />Đang bật workspace…</div>}
    </div>
  );
}

// ------------------------------------------------------------------ trình duyệt
type BTab = { id: string; title: string; url: string; icon?: string };
// Tên tab từ DevTools có thể còn mã HTML (&#39;, &amp;…): đổi về chữ thường.
const unesc = (t: string) => t.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_m, k: string) => k[0] === "#" ? String.fromCodePoint(k[1] === "x" || k[1] === "X" ? parseInt(k.slice(2), 16) : +k.slice(1)) : ({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" } as Record<string, string>)[k.toLowerCase()] ?? _m);
type Viewport = "responsive" | "desktop" | "tablet" | "mobile";
const VIEWPORTS: { k: Viewport; label: string; w?: number; h?: number; mobile?: boolean }[] = [
  { k: "responsive", label: "Tự co giãn" }, { k: "desktop", label: "Máy tính · 1280×800", w: 1280, h: 800 },
  { k: "tablet", label: "Máy tính bảng · 768×1024", w: 768, h: 1024, mobile: true }, { k: "mobile", label: "Điện thoại · 390×844", w: 390, h: 844, mobile: true },
];
const blankUrl = (u: string) => !u || u === "about:blank" || u.startsWith("chrome://newtab");
const hostOf = (u: string) => { try { const x = new URL(u); return x.host || u; } catch { return u; } };

// Biểu tượng trang trên tab (Chrome của Synchro đã tải); không tải được thì dùng quả địa cầu.
function TabIcon({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  return ok ? <img className="bp-fav" src={src} width={14} height={14} alt="" referrerPolicy="no-referrer" onError={() => setOk(false)} /> : <I.Globe size={14} />;
}

// Trình duyệt của workspace (giống trình duyệt tích hợp của Claude): hàng tab, thanh địa chỉ, trang tab mới (gợi ý server đang chạy
// ở Synchro Code), menu ⋮ (mở bằng trình duyệt của bạn, sao chép URL, lưu ảnh chụp, mở file HTML, khung nhìn, xóa dữ liệu) và nút phóng to.
// Dùng ở Synchro Code (sid: phiên code) và ở khung chat / trang Trình duyệt (ticket: vé của /api/browser). Khi Synchro đang tự thao tác:
// dải "Synchro đang điều khiển" (nút Dừng), chấm sáng ở chỗ vừa bấm; hộp thoại của trang hiện cho người dùng tự chọn khi Synchro không thao tác.
type AgentAct = { kind: string; label?: string; x?: number; y?: number; at: number };
type PageDialog = { type: string; message: string; def: string };
export function BrowserPane({
  sid, ticket, visible, say, onClose, onExpand, expanded, autoOpen, setAutoOpen, onStop, goto, onGoto,
}: {
  goto?: string; onGoto?: () => void;
  sid?: number; ticket?: () => Promise<string>; visible: boolean; say: Say; onClose?: () => void;
  onExpand?: () => void; expanded?: boolean; autoOpen?: boolean; setAutoOpen?: (v: boolean) => void;
  onStop?: () => void; busy?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [addr, setAddr] = useState("");
  const [focus, setFocus] = useState(false);
  const [tabs, setTabs] = useState<BTab[]>([]);
  const [active, setActive] = useState("");
  const [st, setSt] = useState<ScreenState>("connecting");
  // Trình duyệt ngắt kết nối: hỏi máy chủ lý do thật (workspace tắt, chưa được bật, mất mạng); workspace vẫn chạy thì không có gì thêm để nói.
  const [downWhy, setDownWhy] = useState("");
  useEffect(() => {
    if (st !== "closed") { setDownWhy(""); return; }
    let dead = false;
    void fetch("/api/ws").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j: { available?: boolean; reason?: string; running?: boolean } | null) => { if (!dead && !(j?.available && j.running)) setDownWhy(termDown(j, navigator.onLine !== false)); });
    return () => { dead = true; };
  }, [st]);
  const [loading, setLoading] = useState(false);
  const [blank, setBlank] = useState(true);
  const [ports, setPorts] = useState<number[] | null>(null);
  const [menu, setMenu] = useState(false);
  const [vp, setVp] = useState<Viewport>("responsive");
  const [navd, setNavd] = useState(false); // đã nhận địa chỉ thật của tab (tránh coi nhầm là tab mới lúc vừa kết nối)
  const [agentOn, setAgentOn] = useState(false);
  const [act, setAct] = useState<AgentAct | null>(null);
  const [dialog, setDialog] = useState<PageDialog | null>(null);
  const [promptText, setPromptText] = useState("");
  const idleT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const view = useRef<HTMLDivElement>(null);
  // Màn hình trang: ui/screenview.ts (kết nối, giải mã video / JPEG, vẽ đúng cỡ khung, tự nối lại, chuột, bánh xe).
  const cv = useRef<HTMLCanvasElement>(null);
  const sv = useRef<ScreenView | null>(null);
  const addrIn = useRef<HTMLInputElement>(null);
  const htmlIn = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const editing = useRef(false);
  const vpRef = useRef(vp); vpRef.current = vp;
  const send = (o: Record<string, unknown>) => sv.current?.send(o);
  // Tin của máy chủ (ngoài khung hình): tab, địa chỉ, con trỏ, hộp thoại… Hàm mới mỗi lần vẽ, khung xem gọi qua ref.
  const onMsg = (j: { t: string; [k: string]: unknown }) => {
    if (j.t === "nav") {
      const u = j.url as string | undefined;
      if (u !== undefined) { setUrl(u); setNavd(true); if (!editing.current) setAddr(blankUrl(u) ? "" : u); }
    }
    else if (j.t === "tabs") {
      // Giữ thứ tự tab đã thấy; tab mới thêm vào bên phải (Chromium trả tab mới nhất lên đầu).
      const list = j.list as BTab[];
      setTabs((old) => [
        ...old.filter((o) => list.some((x) => x.id === o.id)).map((o) => list.find((x) => x.id === o.id)!),
        ...list.filter((x) => !old.some((o) => o.id === x.id)).reverse(),
      ]);
      setActive(String(j.active ?? ""));
    }
    else if (j.t === "ports") setPorts(j.list as number[]);
    // Con trỏ của trang (bàn tay trên liên kết, dấu gõ chữ…): đổi thẳng trên khung xem, không vẽ lại React.
    else if (j.t === "cursor" && view.current) {
      view.current.style.cursor = /^[\w-]+$/.test(String(j.c)) ? String(j.c) : "default";
    }
    else if (j.t === "loading") setLoading(!!j.on);
    else if (j.t === "cleared") say("Đã xóa dữ liệu duyệt web");
    else if (j.t === "error" && j.error) say(String(j.error));
    else if (j.t === "agent") {
      const a = j as unknown as AgentAct & { kind: string };
      if (a.kind === "start") { clearTimeout(idleT.current); setAgentOn(true); }
      else if (a.kind === "idle") {
        clearTimeout(idleT.current);
        idleT.current = setTimeout(() => setAgentOn(false), 1500);
      }
      else { setAgentOn(true); setAct({ kind: a.kind, label: a.label, x: a.x, y: a.y, at: Date.now() }); }
    }
    else if (j.t === "dialog") {
      const d = j as unknown as PageDialog & { closed?: boolean };
      if (d.closed) setDialog(null);
      else { setDialog({ type: d.type, message: d.message, def: d.def }); setPromptText(d.def ?? ""); }
    }
    else if (j.t === "download") {
      const d = j as unknown as { name: string; state: string };
      say(d.state === "inProgress" ? `Đang tải về: ${d.name}`
        : d.state === "completed" ? `Đã tải về ${d.name} (thư mục Downloads của workspace)`
          : `Không tải được ${d.name}`);
    }
  };
  const live = useRef({ onMsg, ticket, sid });
  live.current = { onMsg, ticket, sid };
  useEffect(() => {
    if (!view.current || !cv.current) return;
    const v = createScreenView({
      view: view.current, canvas: cv.current,
      ticket: async () => {
        const l = live.current;
        return l.ticket ? l.ticket() : (await wsOp<{ url: string }>("ticket", l.sid!, { kind: "screen" })).url;
      },
      viewport: () => {
        const x = VIEWPORTS.find((y) => y.k === vpRef.current);
        return x?.w && x.h ? { w: x.w, h: x.h, mobile: x.mobile } : null;
      },
      onState: (s) => { setSt(s); if (s === "connecting") setNavd(false); },
      onMsg: (j) => live.current.onMsg(j),
      onShown: () => setBlank(false),
      // Lỗi giải mã đã được khung xem tự xử lý (xin khung khóa / giải mã phần mềm / JPEG): ghi lại để biết máy nào
      // hay lỗi.
      observe: (e) => { if (e.k === "decerr") console.warn("[trình duyệt] giải mã:", e.e); },
    });
    sv.current = v;
    return () => { v.dispose(); sv.current = null; };
  }, []);
  // Chỉ nhận hình khi khung đang hiện (tiết kiệm băng thông và CPU của máy chủ); ẩn thì ngắt.
  useEffect(() => { sv.current?.setVisible(visible); }, [visible]);
  // Đổi phiên / nguồn vé: nối lại với vé mới.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (visible) sv.current?.connect();
  }, [sid, ticket]); // eslint-disable-line react-hooks/exhaustive-deps
  const connect = () => sv.current?.connect();
  useEffect(() => { sv.current?.sendSize(); }, [vp]);
  // Trang được xin mở từ nơi khác (liên kết trong hội thoại): tab trống thì dùng luôn, không thì mở tab mới. Đợi nối
  // xong và biết địa chỉ tab hiện tại; mở rồi thì báo để lời xin không lặp lại khi khung dựng lại.
  useEffect(() => {
    if (!goto || st !== "open" || !navd) return;
    send(blankUrl(url) ? { t: "go", url: goto } : { t: "newtab", url: goto });
    onGoto?.();
  }, [goto, st, navd]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trang tab mới: gợi ý các server đang chạy trong workspace, cập nhật vài giây một lần.
  const isNew = st === "open" && navd && blankUrl(url);
  useEffect(() => {
    if (!isNew || !visible || sid == null) return;
    send({ t: "ports" });
    const i = setInterval(() => send({ t: "ports" }), 4000);
    setTimeout(() => addrIn.current?.focus(), 50);
    return () => clearInterval(i);
  }, [isNew, visible, active]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayer(menu, () => setMenu(false));
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => { if (isAway(menuRef.current, e.target)) setMenu(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu]);

  const inp = useScreenInput(sv, "Gõ vào trang");
  const go = (to: string) => {
    editing.current = false;
    if (to.trim()) { send({ t: "go", url: to.trim() }); setAddr(to.trim()); }
    addrIn.current?.blur(); inp.focus();
  };
  const local = blankUrl(url) || isLocalUrl(url) || url.startsWith("data:");
  const shot = () => {
    if (!cv.current || blank) return say("Chưa có hình để lưu");
    cv.current.toBlob((b) => {
      if (!b) return say("Chưa có hình để lưu");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = `synchro-${hostOf(url).replace(/[^\w.-]+/g, "_") || "trang"}-${Date.now()}.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
  };
  const openHtml = async (f?: File | null) => { if (!f) return; send({ t: "html", html: await f.text() }); say(`Đã mở ${f.name}`); };
  const item = (label: string, fn: () => void, o: { disabled?: boolean; check?: boolean; danger?: boolean; icon?: React.ReactNode } = {}) => (
    <button className={`menu-item bp-mi ${o.danger ? "del" : ""}`} disabled={o.disabled} onClick={() => { setMenu(false); fn(); }}>{o.icon}<span>{label}</span>{o.check && <span className="ck"><I.Check size={14} /></span>}</button>
  );
  const fixed = VIEWPORTS.find((x) => x.k === vp)?.w;

  return (
    <div className="bp">
      <div className="bp-tabs">
        <div className="bp-tablist">
          {tabs.map((t) => (
            <div key={t.id} className={`bp-tab ${t.id === active ? "on" : ""}`} title={t.url}>
              <button onClick={() => send({ t: "tab", id: t.id })}>{t.icon ? <TabIcon src={t.icon} /> : <I.Globe size={14} />}<span className="cv-ell" data-notr>{blankUrl(t.url) ? tr("Tab mới") : unesc(t.title || "") || hostOf(t.url)}</span></button>
              <button className="tp-x" onClick={() => send({ t: "closetab", id: t.id })} aria-label="Đóng tab"><I.X size={11} /></button>
            </div>
          ))}
          <button className="icon-btn bp-new" onClick={() => send({ t: "newtab" })} aria-label="Tab mới" title="Tab mới"><I.Plus size={16} /></button>
        </div>
        <div className="bp-acts" ref={menuRef}>
          <button className={`icon-btn ${menu ? "on" : ""}`} onClick={() => setMenu(!menu)} aria-label="Tùy chọn trình duyệt" title="Tùy chọn"><I.Dots size={16} /></button>
          {onExpand && <button className="icon-btn" onClick={onExpand} aria-label={expanded ? "Thu nhỏ" : "Phóng to"} title={expanded ? "Thu nhỏ" : "Phóng to"}>{expanded ? <I.M icon="Collapse" size={16} /> : <I.M icon="Expand" size={16} />}</button>}
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="Đóng trình duyệt" title="Đóng"><I.X size={15} /></button>}
          {menu && (
            <div className="menu bp-menu">
              {item("Mở trong trình duyệt của bạn", () => window.open(url, "_blank", "noopener"), { disabled: local, icon: <I.External size={15} /> })}
              {item("Sao chép URL", () => { navigator.clipboard?.writeText(url); say("Đã sao chép URL"); }, { disabled: blankUrl(url), icon: <I.Copy size={16} /> })}
              {item("Lưu ảnh chụp màn hình", shot, { icon: <I.Camera size={16} /> })}
              {item("Mở file HTML…", () => htmlIn.current?.click(), { icon: <I.File size={16} /> })}
              <hr />
              <div className="cv-mh">Khung nhìn</div>
              {VIEWPORTS.map((v) => <div key={v.k}>{item(v.label, () => setVp(v.k), { check: vp === v.k })}</div>)}
              <hr />
              {setAutoOpen && <>{item(sid == null ? "Tự mở khi Synchro dùng trình duyệt" : "Tự mở trình duyệt khi agent dùng", () => setAutoOpen(!autoOpen), { check: autoOpen })}<hr /></>}
              {item("Xóa dữ liệu duyệt web", () => send({ t: "clear" }), { danger: true })}
            </div>
          )}
          <input ref={htmlIn} type="file" accept=".html,.htm,text/html" hidden onChange={(e) => { openHtml(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </div>
      <form className="bp-bar" ref={toastBelow} onSubmit={(e) => { e.preventDefault(); go(addr); }}>
        <button type="button" className="icon-btn" onClick={() => send({ t: "back" })} aria-label="Quay lại"><I.Back size={16} /></button>
        <button type="button" className="icon-btn" onClick={() => send({ t: "forward" })} aria-label="Tiến tới"><span style={{ display: "inline-flex", transform: "scaleX(-1)" }}><I.Back size={16} /></span></button>
        <button type="button" className="icon-btn" onClick={() => send({ t: "reload" })} aria-label="Tải lại">{loading
          ? <Spinner className="ag-spin" /> : <I.Retry size={16} />}</button>
        {/* Không gõ: tên miền nổi, đường dẫn mờ (như thanh địa chỉ của trình duyệt thường); bấm vào thì sửa cả địa chỉ. */}
        <span className="bp-addr-w">
          <input ref={addrIn} className={focus || !addr ? "" : "rest"} value={addr}
            placeholder={tr("Nhập địa chỉ")} spellCheck={false} data-notr
            onFocus={(e) => { editing.current = true; setFocus(true); setTimeout(() => e.target.select(), 0); }}
            onBlur={() => { editing.current = false; setFocus(false); }} onChange={(e) => setAddr(e.target.value)} />
          {!focus && addr && (
            <span className="bp-addr" data-notr onMouseDown={(e) => { e.preventDefault(); addrIn.current?.focus(); }}>
              {(() => { try { const x = new URL(addr), dec = (v: string) => { try { return decodeURI(v); } catch { return v; } }; return <><b>{x.host}</b><span>{dec(x.pathname === "/" ? "" : x.pathname)}{dec(x.search)}</span></>; } catch { return <b>{addr}</b>; } })()}
            </span>
          )}
        </span>
        <button type="button" className="icon-btn" disabled={local} onClick={() => window.open(url, "_blank", "noopener")} title={local ? "Địa chỉ localhost chỉ có trong workspace" : "Mở trong trình duyệt của bạn"} aria-label="Mở trong trình duyệt của bạn"><I.External size={15} /></button>
      </form>
      <div ref={view} className={`bp-view ${fixed ? "fixed" : ""}`} {...inp.view}>
        {loading && <div className="bp-load" aria-hidden />}
        <canvas ref={cv} aria-label="Trang đang mở" className={st === "retrying" || st === "closed" ? "dim" : undefined}
          style={{ visibility: blank || isNew ? "hidden" : "visible" }} />
        {inp.keys}
        {act && Date.now() - act.at < 900 && act.x != null && cv.current && sv.current?.frame().w ? (() => {
          const im = cv.current!.getBoundingClientRect(), vr = view.current!.getBoundingClientRect();
          const z = sv.current!.frame();
          const left = im.left - vr.left + (act.x! / z.w) * im.width;
          const top = im.top - vr.top + (act.y! / z.h) * im.height;
          return <span key={act.at} className="bp-ripple" style={{ left, top }} />;
        })() : null}
        {/* Chỉ hiện khi Synchro thật sự đang thao tác trên trình duyệt (không phải khi đoạn chat đang chạy việc khác hay bạn tự mở trang). */}
        {agentOn && (
          <div className="bp-agent" onMouseDown={(e) => e.stopPropagation()}>
            <Spinner size={14} />
            <span className="bp-agent-t"><b>Synchro đang điều khiển trình duyệt</b>{act?.label ? <span data-notr>{act.kind === "type" ? `Gõ “${act.label}”` : act.kind === "navigate" ? `Mở ${hostOf(act.label)}` : act.kind === "key" ? `Nhấn ${act.label}` : act.kind === "select" ? `Chọn “${act.label}”` : `${act.kind === "hover" ? "Rê chuột" : act.kind === "drag" ? "Kéo thả" : act.kind === "upload" ? "Tải tệp" : "Bấm"} ${act.label}`}</span> : null}</span>
            {onStop && <button className="btn sm" onClick={onStop}><I.Stop size={12} />Dừng</button>}
          </div>
        )}
        {dialog && (
          <div className="bp-dialog-w" onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <div className="bp-dialog" role="alertdialog" aria-label="Hộp thoại của trang">
              <span className="bp-dialog-h">{hostOf(url)} cho biết</span>
              <p data-notr>{dialog.message}</p>
              {dialog.type === "prompt" && <input className="field" autoFocus aria-label={dialog.message} value={promptText} onChange={(e) => setPromptText(e.target.value)} />}
              <div className="bp-dialog-a">
                {dialog.type !== "alert" && <button className="btn sm" onClick={() => { send({ t: "dialog", accept: false }); setDialog(null); }}>Hủy</button>}
                <button className="btn sm dark" autoFocus={dialog.type !== "prompt"} onClick={() => { send({ t: "dialog", accept: true, text: promptText }); setDialog(null); }}>OK</button>
              </div>
            </div>
          </div>
        )}
        {isNew && sid == null && (
          <div className="bp-newtab" onMouseDown={(e) => e.stopPropagation()}>
            <div className="bp-nt-in">
              <p className="bp-nt-note txt">Gõ địa chỉ hoặc từ khóa ở thanh trên (từ khóa sẽ tìm trên Google). Hoặc nhờ Synchro trong khung chat, ví dụ “mở trang … rồi điền biểu mẫu giúp mình”: Synchro tự thao tác ngay tại đây, bạn xem và giành lại quyền điều khiển bất cứ lúc nào.</p>
              {[["google.com", "Google"], ["youtube.com", "YouTube"], ["vi.wikipedia.org", "Wikipedia"]].map(([h, n]) => (
                <div key={h} className="bp-nt-row"><div><span>{n}</span><code data-notr>{h}</code></div><button className="btn" onClick={() => go(`https://${h}`)}>Mở</button></div>
              ))}
            </div>
          </div>
        )}
        {isNew && sid != null && (
          <div className="bp-newtab" onMouseDown={(e) => e.stopPropagation()}>
            <div className="bp-nt-in">
              {ports === null
                ? <p className="bp-nt-note"><Spinner className="ag-spin" />Đang tìm server trong workspace…</p>
                : ports.length ? <>
                  <p className="bp-nt-note">Đã tìm thấy server đang chạy trong workspace.</p>
                  {ports.map((p) => (
                    <div key={p} className="bp-nt-row">
                      <div><span data-notr>{tf("localhost · cổng {p}", { p })}</span>
                        <code data-notr>http://localhost:{p}</code></div>
                      <button className="btn" onClick={() => go(`http://localhost:${p}`)}>Mở</button></div>
                  ))}
                </> : <p className="bp-nt-note txt">Chưa có server nào chạy trong workspace. Nhập địa chỉ ở trên, hoặc nhờ agent chạy dự án (vd. <code>npm run dev</code>).</p>}
            </div>
          </div>
        )}
        {blank && !isNew && st !== "closed" && <div className="bp-empty"><Spinner className="ag-spin" />{sid == null
          ? "Đang bật trình duyệt…" : "Đang bật trình duyệt của workspace…"}</div>}
        {/* Mất kết nối: giữ hình cũ (mờ nhẹ) và tự nối lại; chỉ báo ngắt kết nối khi workspace thật sự không chạy
            hoặc chưa từng có hình. */}
        {(st === "retrying" || (st === "closed" && !downWhy && !blank)) && (
          <div className="bp-chip" role="status"><Spinner size={12} />Đang nối lại…</div>
        )}
        {st === "closed" && (downWhy || blank) && (
          <div className="bp-empty">
            <span>Đã ngắt kết nối trình duyệt.</span>{downWhy && <span>{tr(downWhy)}</span>}
            <button className="btn" onClick={connect}><I.Retry size={16} />Kết nối lại</button>
          </div>
        )}
      </div>
    </div>
  );
}
