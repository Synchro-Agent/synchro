"use client";
// Các khung bên phải của Synchro Code: terminal (PTY thật trong workspace), trình duyệt (Chromium của workspace,
// người dùng và agent cùng điều khiển), file (cây thư mục + Monaco) và session rail (môi trường, ngữ cảnh, thay đổi git).
import { tf, tr } from "./i18n";
import { termDown } from "./apierr";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAway } from "./clickaway";
import { WORK } from "../shared/workroot";
import dynamic from "next/dynamic";
import "./styles/vendor/xterm.css";
import * as I from "./icons";
import { Mark } from "./brand";
import { AskText } from "./modals";
import { gitOp, isLocalUrl, readGit, useCodeUi, wsOp, type GitState, type PrInfo, type WsStatus } from "./wsclient";
import { Spinner } from "./spinner";
import { toastBelow } from "./toastplace";
import { createScreenView, type ScreenState, type ScreenView } from "./screenview";

const Monaco = dynamic(() => import("@monaco-editor/react"), { ssr: false, loading: () => <div className="cv-ed-load">Đang tải Monaco…</div> });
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
const MOD = (e: React.KeyboardEvent | React.MouseEvent) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
const BTN = ["left", "middle", "right"] as const;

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
  // Ô nhập ẩn nhận bàn phím: bộ gõ tiếng Việt (Telex, VNI…), dán chữ.
  const kb = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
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
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => { if (isAway(menuRef.current, e.target)) setMenu(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu]);

  const focusKb = () => kb.current?.focus({ preventScroll: true });
  // Di chuột: tối đa một lần mỗi nhịp làm tươi (rê chuột, kéo thả mượt); bấm / nhả gửi ngay, sau vị trí chuột mới nhất.
  const mouse = (type: string) => (e: React.MouseEvent) => {
    const v = sv.current;
    if (!v) return;
    const moved = type === "mouseMoved";
    const button = moved ? (e.buttons & 1 ? "left" : e.buttons & 2 ? "right" : "none") : BTN[e.button] ?? "left";
    const ev = { t: "mouse", type, ...v.pt(e.clientX, e.clientY), button, buttons: e.buttons,
      clickCount: moved ? 0 : e.detail || 1, mod: MOD(e) };
    if (type === "mouseMoved") return v.move(ev);
    if (type === "mousePressed") { e.preventDefault(); focusKb(); }
    v.input(ev);
  };
  const key = (type: "down" | "up") => (e: React.KeyboardEvent) => {
    // Bộ gõ (Telex, VNI, tiếng Nhật…) đang ghép chữ: để ô nhập ẩn nhận, ghép xong mới gửi cả chữ.
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if ((e.metaKey || e.ctrlKey) && ["v", "c", "x"].includes(e.key.toLowerCase())) return; // để trình duyệt xử lý dán / sao chép
    e.preventDefault();
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey;
    const text = printable ? e.key : e.key === "Enter" ? "\r" : undefined;
    send({ t: "key", type: type === "up" ? "keyUp" : text ? "keyDown" : "rawKeyDown", key: e.key, code: e.code, text: type === "down" ? text : undefined, kc: e.keyCode, mod: MOD(e) });
  };
  const go = (to: string) => { editing.current = false; if (to.trim()) { send({ t: "go", url: to.trim() }); setAddr(to.trim()); } addrIn.current?.blur(); focusKb(); };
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
              <button onClick={() => send({ t: "tab", id: t.id })}>{t.icon ? <TabIcon src={t.icon} /> : <I.Globe size={14} />}<span className="cv-ell" data-notr>{blankUrl(t.url) ? "Tab mới" : unesc(t.title || "") || hostOf(t.url)}</span></button>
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
            placeholder="Nhập địa chỉ" spellCheck={false} data-notr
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
      <div ref={view} className={`bp-view ${fixed ? "fixed" : ""}`} onMouseDown={mouse("mousePressed")} onMouseUp={mouse("mouseReleased")} onMouseMove={mouse("mouseMoved")} onContextMenu={(e) => e.preventDefault()}>
        {loading && <div className="bp-load" aria-hidden />}
        <canvas ref={cv} aria-label="Trang đang mở" className={st === "retrying" || st === "closed" ? "dim" : undefined}
          style={{ visibility: blank || isNew ? "hidden" : "visible" }} />
        <textarea ref={kb} className="bp-kb" aria-label="Gõ vào trang" autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false} data-notr
          onKeyDown={key("down")} onKeyUp={key("up")}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={(e) => { composing.current = false; const t = e.data || e.currentTarget.value; if (t) send({ t: "text", text: t }); e.currentTarget.value = ""; }}
          onInput={(e) => { if (composing.current) return; const t = e.currentTarget.value; if (t) send({ t: "text", text: t }); e.currentTarget.value = ""; }}
          onPaste={(e) => { e.preventDefault(); send({ t: "text", text: e.clipboardData.getData("text") }); }} />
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
                    <div key={p} className="bp-nt-row"><div><span>localhost · cổng {p}</span><code data-notr>http://localhost:{p}</code></div><button className="btn" onClick={() => go(`http://localhost:${p}`)}>Mở</button></div>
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

// ------------------------------------------------------------------ file
type Ent = { name: string; path: string; dir: boolean; size: number };
export type FileDoc = {
  path: string; content: string; orig: string; binary?: boolean; diff?: string; truncated?: boolean; size?: number;
};
const LANG: Record<string, string> = { ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", py: "python", html: "html", css: "css", scss: "scss", json: "json", md: "markdown", go: "go", rs: "rust", sh: "shell", yml: "yaml", yaml: "yaml", sql: "sql", java: "java", rb: "ruby", php: "php", c: "c", cpp: "cpp", h: "c", xml: "xml", svg: "xml", toml: "ini", vue: "html" };
const langOf = (p: string) => LANG[p.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext";
const name = (p: string) => p.split("/").pop() || p;

const docKey = (p: string, diff: boolean) => (diff ? `diff:${p}` : p);
/** Tên hiện trên thẻ của một tệp đang mở (so sánh: Δ; chưa lưu: •). */
export const docTitle = (d: FileDoc) => (d.diff !== undefined ? "Δ " : "") + name(d.path.replace(/^diff:/, ""))
  + (d.content !== d.orig && d.diff === undefined ? " •" : "");

/** Các tệp đang mở của khung Tệp. Mỗi tệp là một thẻ trên thanh thẻ của khung bên phải như ở chủ nhà gốc, nên trạng
 *  thái nằm ngoài FilesPane và còn nguyên khi khung đóng rồi mở lại. act null: đang xem cây thư mục. */
export function useFileDocs(sid: number | null, say: Say) {
  const [docs, setDocs] = useState<FileDoc[]>([]);
  const [act, setAct] = useState<string | null>(null);
  const want = useCodeUi((s) => s.openFile);
  const sidRef = useRef(sid); sidRef.current = sid;
  // Đổi phiên là đổi workspace: tệp của phiên cũ không thuộc phiên mới.
  useEffect(() => { setDocs([]); setAct(null); }, [sid]);
  const open = useCallback(async (p: string, diff = false) => {
    if (sid === null) return;
    const key = docKey(p, diff);
    if (docs.some((d) => d.path === key)) { setAct(key); return; }
    try {
      let doc: FileDoc;
      if (diff) {
        const r = await gitOp(sid, "diff", { path: p }) as unknown as { diff: string };
        doc = { path: key, content: r.diff || "(không có thay đổi)", orig: "", diff: r.diff };
      } else {
        const r = await wsOp<{ content?: string; binary?: boolean; truncated?: boolean; size?: number }>(
          "read", sid, { path: p });
        doc = { path: key, content: r.content ?? "", orig: r.content ?? "", binary: r.binary, truncated: r.truncated,
          size: r.size };
      }
      // Phiên đã đổi trong lúc đọc: bỏ tệp của phiên cũ.
      if (sidRef.current !== sid) return;
      setDocs((ds) => (ds.some((d) => d.path === key) ? ds : [...ds, doc]));
      setAct(key);
    } catch (e) { say((e as Error).message); }
  }, [docs, sid, say]);
  useEffect(() => {
    if (want) void open(want.path, want.diff);
  }, [want?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = docs.find((d) => d.path === act) ?? null;
  const save = useCallback(async () => {
    if (sid === null || !cur || cur.diff !== undefined || cur.binary || cur.content === cur.orig) return;
    try {
      await wsOp("write", sid, { path: cur.path, content: cur.content });
      setDocs((ds) => ds.map((d) => (d.path === cur.path ? { ...d, orig: cur.content } : d)));
      say(`Đã lưu ${name(cur.path)}`);
    } catch (e) { say((e as Error).message); }
  }, [cur, sid, say]);
  const close = (p: string) => {
    const rest = docs.filter((d) => d.path !== p);
    setDocs(rest);
    if (act === p) setAct(rest[rest.length - 1]?.path ?? null);
  };
  const edit = (p: string, content: string) => setDocs((ds) => ds.map((d) => (d.path === p ? { ...d, content } : d)));
  return { docs, act: cur ? act : null, cur, setAct, open, save, close, edit };
}
export type FileDocs = ReturnType<typeof useFileDocs>;

/** Địa chỉ file:// của một tệp trong workspace phiên. */
const fileUri = (sid: number, p: string) =>
  `file://${WORK}/s${sid}/${p.replace(/^\.?\//, "").split("/").map(encodeURIComponent).join("/")}`;

const diffClass = (l: string) => (l.startsWith("+") && !l.startsWith("+++") ? "add"
  : l.startsWith("-") && !l.startsWith("---") ? "del" : l.startsWith("@@") ? "hunk" : "");

/** Nội dung một tệp đang mở: so sánh, tệp nhị phân, hay trình soạn. */
function FileDocView({ files }: { files: FileDocs }) {
  const cur = files.cur;
  if (!cur) return null;
  if (cur.binary) {
    return <div className="fp-empty" data-testid="binary-file-no-preview">
      <b>File nhị phân</b><span>Không hiển thị được dạng văn bản.</span></div>;
  }
  if (cur.diff !== undefined) {
    return <pre className="fp-diff" data-notr>{cur.content.split("\n").map((l, i) => (
      <div key={i} className={diffClass(l)}>{l || " "}</div>))}</pre>;
  }
  return <>
    {cur.truncated && <div className="fp-note" role="note">{tf(
      "Tệp dài {mb} MB: ở đây chỉ hiện 2 MB đầu và không sửa được. Tệp trong phiên vẫn nguyên vẹn.",
      { mb: Math.round((cur.size ?? 0) / 1048576) })}</div>}
    <div className="fp-ed">
      <Monaco height="100%" theme={isDark() ? "vs-dark" : "light"} path={cur.path} language={langOf(cur.path)}
        value={cur.content} onChange={(v) => files.edit(cur.path, v ?? "")}
        options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true,
          wordWrap: "on", padding: { top: 8 }, readOnly: cur.truncated }} />
      {cur.content !== cur.orig && <button className="btn dark fp-save" onClick={files.save}>Lưu (⌘S)</button>}
    </div>
  </>;
}

/** Đưa tệp từ máy vào cây. Nơi dùng khung lo việc gửi; cây chỉ báo thả vào thư mục nào. landed: đổi khi có tệp vừa
 *  vào. */
export type TreeUp = { bar: React.ReactNode; landed: number; pick: () => void;
  drop: (d: DataTransfer, dir: string) => void };

/** Khung Tệp: cây thư mục của workspace, hoặc tệp đang mở (chọn bằng thẻ của khung bên phải) chiếm cả khung. */
export function FilesPane({ sid, visible, say, files, up }: {
  sid: number; visible: boolean; say: Say; files: FileDocs; up?: TreeUp;
}) {
  const [dirs, setDirs] = useState<Record<string, Ent[] | undefined>>({});
  const [loadErr, setLoadErr] = useState("");
  const [exp, setExp] = useState<Set<string>>(new Set(["."]));
  const [filter, setFilter] = useState("");
  const load = useCallback(async (p: string) => {
    try {
      const r = await wsOp<{ entries: Ent[] }>("list", sid, { path: p });
      setDirs((d) => ({ ...d, [p]: r.entries }));
      if (p === ".") setLoadErr("");
    } catch (e) {
      // Không đọc được thư mục gốc: nói lý do kèm nút thử lại, không hiện như thư mục trống (tưởng mất file).
      setDirs((d) => ({ ...d, [p]: [] }));
      if (p === ".") setLoadErr((e as Error).message); else say((e as Error).message);
    }
  }, [sid, say]);
  const refresh = useCallback(() => { setDirs({}); for (const p of exp) load(p); }, [exp, load]);
  const tree = !files.cur;
  useEffect(() => { setDirs({}); }, [sid]);
  // Quay lại cây thư mục: đọc lại các thư mục đang mở, vẫn hiện danh sách cũ trong lúc đọc.
  useEffect(() => {
    if (visible && tree) for (const p of exp) void load(p);
  }, [visible, tree, sid, up?.landed]); // eslint-disable-line react-hooks/exhaustive-deps
  // Thư mục đang nằm dưới tệp kéo từ máy vào; thả lên một tệp là vào thư mục chứa nó.
  const [into, setInto] = useState<string | null>(null);
  const over = (e: React.DragEvent) => {
    if (!up || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setInto((e.target as Element).closest<HTMLElement>("[data-dir]")?.dataset.dir ?? ".");
  };
  const drop = (e: React.DragEvent) => {
    if (!up || into === null) return;
    e.preventDefault();
    setExp((x) => new Set([...x, into]));
    setInto(null);
    up.drop(e.dataTransfer, into);
  };
  // Có nơi xin đưa một tệp ra trước: về cây thư mục, mở các thư mục chứa nó, cuộn tới và đánh dấu dòng của nó.
  const at = useCodeUi((s) => s.treeAt);
  const mark = at?.sid === sid ? at.path : "";
  const { setAct } = files;
  useEffect(() => {
    if (!mark) return;
    const parts = mark.split("/").slice(0, -1), up = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    setAct(null); setFilter("");
    setExp((x) => new Set([...x, ...up]));
    for (const p of [".", ...up]) void load(p);
  }, [at?.n, sid]); // eslint-disable-line react-hooks/exhaustive-deps
  const markRow = useCallback((el: HTMLButtonElement | null) => el?.scrollIntoView({ block: "nearest" }), []);
  const toggle = (p: string) => {
    const n = new Set(exp);
    if (n.has(p)) n.delete(p); else { n.add(p); if (!dirs[p]) load(p); }
    setExp(n);
  };

  const rows: React.ReactNode[] = [];
  const walk = (p: string, depth: number) => {
    for (const e of dirs[p] ?? []) {
      if (filter && !e.dir && !e.path.toLowerCase().includes(filter.toLowerCase())) continue;
      rows.push(
        <button key={e.path} className="fp-row" style={{ paddingLeft: 8 + depth * 14 }} title={e.path}
          ref={e.path === mark ? markRow : undefined} aria-current={e.path === mark || undefined}
          data-dir={e.dir ? e.path : p} data-into={(e.dir && e.path === into) || undefined}
          onClick={() => (e.dir ? toggle(e.path) : void files.open(e.path))}>
          {e.dir ? <span className={`ag-chev ${exp.has(e.path) ? "on" : ""}`}><I.ChevronR size={11} /></span>
            : <span className="fp-sp" />}
          <I.M icon={e.dir ? "Folder" : "File"} size={14} /><span className="cv-ell" data-notr>{e.name}</span>
        </button>,
      );
      if (e.dir && exp.has(e.path)) walk(e.path, depth + 1);
    }
  };
  if (tree) walk(".", 0);
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); void files.save(); }
  };
  return (
    <div className="fp" onKeyDown={onKey}>
      {!tree ? (
        // Khung xem một tệp mang lớp, địa chỉ và cỡ tệp như khung xem tệp của chủ nhà gốc: Omni của Prism đặt thanh
        // đổi "Xem trước / Mã nguồn" và trang xem của nó lên đúng khung này. Bản so sánh không phải một tệp.
        // Khóa riêng: về cây tệp hay sang bản so sánh thì phần tử này phải rời trang, không thì Omni coi tệp còn mở,
        // trang xem và thanh của nó che cây tệp, che bản so sánh.
        <div key={files.cur?.diff === undefined ? "file-view" : "diff-view"} className="fp-main relative h-full w-full"
          data-omni-file-size={files.cur?.size}
          data-active-file-uri={files.cur && files.cur.diff === undefined ? fileUri(sid, files.cur.path) : undefined}>
          <FileDocView files={files} /></div>
      ) : (
        <div className="fp-tree" data-into={into === "." || undefined} onDragOver={over} onDrop={drop}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInto(null); }}>
          <div className="fp-search"><I.Search size={14} />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc file" />
            {up && <button className="icon-btn" onClick={up.pick} aria-label={tr("Tải tệp lên")}
              title={tr("Tải tệp lên")}><I.Upload size={13} /></button>}
            <button className="icon-btn" onClick={refresh} aria-label="Làm mới" title="Làm mới"><I.Retry size={13} />
            </button></div>
          {up?.bar}
          <div className="fp-rows">{dirs["."] === undefined
            ? <div className="fp-note"><Spinner className="ag-spin" />Đang tải…</div> : loadErr
            ? <div className="fp-note" role="alert"><span>{tr("Chưa đọc được danh sách file.")} <span>{loadErr}</span>
            </span><button className="btn sm" onClick={refresh}><I.Retry size={13} />Thử lại</button></div>
            : rows.length ? rows
            : <div className="fp-note">Thư mục trống. Kết nối repo GitHub hoặc nhờ agent tạo file.</div>}</div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ session rail
// Các thẻ thu gọn được, giống Claude: Môi trường, Ngữ cảnh, Thay đổi.
function Sec({ id, title, open, onToggle, right, children }: { id: string; title: string; open: boolean; onToggle: (id: string) => void; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="sr-sec">
      <div className="sr-sec-h">
        <button onClick={() => onToggle(id)}>{title}<span className={`sr-chev ${open ? "" : "off"}`}><I.Chevron size={13} /></span></button>
        {right}
      </div>
      {open && <div className="sr-sec-b">{children}</div>}
    </section>
  );
}

// Nằm trong cột chat, ngay dưới hàng nút (giống Claude); đóng bằng nút session rail phía trên.
export function SessionRail({ sid, status, git, onGit, say, context }: { sid: number | null; status: WsStatus | null; git?: GitState; onGit: (g: GitState) => void; say: Say; context: React.ReactNode; onClose?: () => void }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [list, setList] = useState(false);
  const [ask, setAsk] = useState<"pr" | "branch" | null>(null);
  // Phiên chưa dùng workspace thì không ai hỏi trạng thái git, phần Thay đổi từng kẹt ở "Đang tải…" mãi. Workspace đang chạy thì tự hỏi; đang tắt thì nói rõ, không bật máy chỉ để xem.
  const [gitBad, setGitBad] = useState(false);
  const noGit = sid !== null && !!status?.available && !!status.running && !git;
  useEffect(() => {
    if (!noGit || sid === null) return;
    let dead = false;
    setGitBad(false);
    gitOp(sid, "status").then((g) => { if (!dead) onGit(g); }, () => { if (!dead) setGitBad(true); });
    return () => { dead = true; };
  }, [noGit, sid]); // eslint-disable-line react-hooks/exhaustive-deps
  const [closed, setClosed] = useState<string[]>([]);
  const toggle = (id: string) => setClosed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const showFile = useCodeUi((s) => s.showFile);
  const run = async (action: string, body: Record<string, unknown> = {}, ok?: string) => {
    if (sid === null) return;
    setBusy(action);
    try {
      const g = await gitOp(sid, action, body);
      onGit(g);
      if (action === "commit") setMsg("");
      if (g.git && g.pr?.created !== false && g.pr) { say(`Đã tạo pull request #${g.pr.number}`); window.open(g.pr.url, "_blank", "noopener"); loadPrs(); }
      else if (g.git && g.pr) { say(`Đã push · pull request #${g.pr.number}`); loadPrs(); }
      else if (ok) say(ok);
    } catch (e) { say((e as Error).message); }
    setBusy("");
  };
  const stop = async () => { setBusy("stop"); try { await wsOp("stop", null); say("Đã dừng workspace (file vẫn được giữ)"); } catch (e) { say((e as Error).message); } setBusy(""); };
  // Pull request của phiên: trạng thái và việc Synchro tự sửa (cập nhật mỗi 15 giây khi khung đang mở).
  const [prs, setPrs] = useState<PrInfo[]>([]);
  const loadPrs = useCallback(() => { if (sid !== null && status?.available) wsOp<{ prs: PrInfo[] }>("git", sid, { action: "prs" }).then((j) => setPrs(j.prs ?? [])).catch(() => {}); }, [sid, status?.available]);
  useEffect(() => { loadPrs(); const t = setInterval(loadPrs, 15_000); return () => clearInterval(t); }, [loadPrs]);
  const prState = (p: PrInfo) => (p.busy ? "Synchro đang tự sửa" : p.state === "merged" ? "Đã gộp" : p.state === "closed" ? "Đã đóng" : "Đang mở");
  const files = git?.git ? git.files : [];
  const add = files.reduce((n, f) => n + f.add, 0), del = files.reduce((n, f) => n + f.del, 0);
  const ready = sid !== null && !!status?.available;
  return (
    <aside className="sr">
      {ask === "pr" && <AskText title="Tiêu đề pull request" ok="Tạo PR" onCancel={() => setAsk(null)} onOk={(t) => { setAsk(null); void run("pr", { title: t }); }} />}
      {ask === "branch" && <AskText title="Tên nhánh mới" init={`synchro/${new Date().toISOString().slice(0, 10)}`} ok="Tạo nhánh" need onCancel={() => setAsk(null)} onOk={(b) => { setAsk(null); void run("branch", { name: b }, `Đã chuyển sang nhánh ${b}`); }} />}
      <Sec id="env" title="Môi trường" open={!closed.includes("env")} onToggle={toggle}>
        {!status ? <p className="sr-note">Đang kiểm tra…</p> : !status.available ? <p className="sr-note">{status.reason}</p> : <>
          <div className="sr-row" title={status.running ? `Đang chạy · tự tắt sau ${status.idleMin ?? 20} phút không dùng, file vẫn được giữ` : "Đang tắt · tự bật khi cần"}><I.Monitor size={16} /><span>Workspace Linux</span><i className={`sr-dot ${status.running ? "on" : ""}`} />
            {status.running ? <button className="sr-link" disabled={busy === "stop"} onClick={stop}>Dừng</button> : <em>đang tắt</em>}</div>
          <div className="sr-row"><I.Folder size={16} /><span className="cv-ell" data-notr>{git?.git && git.repo ? git.repo.split("/")[1] : "work"}<i className="sr-dim"> · {sid !== null ? `s${sid}` : "chưa có phiên"}</i></span></div>
          {git?.git && <div className="sr-row"><I.Branch size={16} /><span className="cv-ell" data-notr>{git.branch}</span>{git.ahead ? <em>{git.ahead} chưa push</em> : null}</div>}
          {git?.git && git.repo && <div className="sr-row"><I.GitHub size={16} /><a className="cv-ell" href={`https://github.com/${git.repo}`} target="_blank" rel="noreferrer" data-notr>{git.repo}</a></div>}
        </>}
      </Sec>
      {prs.length > 0 && (
        <Sec id="pr" title="Pull request" open={!closed.includes("pr")} onToggle={toggle}>
          {prs.map((p) => (
            <div key={p.repo + p.number} className="sr-pr">
              <div className="sr-row">{p.busy ? <Spinner className="wl-spin" /> : <I.Branch size={16} />}
                <a className="cv-ell" href={p.url ?? undefined} target="_blank" rel="noreferrer"><span data-notr>#{p.number}</span> · {prState(p)}</a>
              </div>
              {p.note && <p className="sr-note sr-pr-note">{p.note}</p>}
            </div>
          ))}
        </Sec>
      )}
      <Sec id="ctx" title="Ngữ cảnh" open={!closed.includes("ctx")} onToggle={toggle}>{context}</Sec>
      <Sec id="chg" title="Thay đổi" open={!closed.includes("chg")} onToggle={toggle}
        right={ready && git?.git ? <button className="icon-btn sr-mini" onClick={() => run("status")} aria-label="Làm mới" title="Làm mới"><I.Retry size={14} /></button> : undefined}>
        {!ready ? <p className="sr-note">Chưa có workspace cho phiên này.</p>
          : !git ? (!status?.running ? <p className="sr-note">Workspace đang tắt. Thay đổi sẽ hiện khi nó chạy.</p>
            : gitBad ? <div className="sr-row"><span className="sr-dim">Chưa đọc được trạng thái git.</span><button className="ctxp-btn" disabled={!!busy} onClick={() => run("status")}>Thử lại</button></div>
            : <p className="sr-note">Đang tải…</p>)
          : !git.git ? <div className="sr-row"><I.Branch size={16} /><span className="sr-dim">Chưa dùng git</span><button className="ctxp-btn" disabled={!!busy} onClick={() => run("init", {}, "Đã khởi tạo git")}>Khởi tạo git</button></div>
          : <>
            <div className="sr-row">
              <button className="sr-sum" onClick={() => setList(!list)} disabled={!files.length} title={files.length ? "Xem các file thay đổi" : undefined}>
                <I.File size={16} />{files.length ? <span className="ag-diff"><b>+{add}</b><i>−{del}</i></span> : <span className="sr-dim">Không có thay đổi</span>}
              </button>
              {git.repo && <button className="ctxp-btn" disabled={!!busy} onClick={() => setAsk("pr")}>Tạo PR</button>}
            </div>
            {list && files.length > 0 && (
              <div className="sr-files">
                {files.map((f) => (
                  <button key={f.path} className="sr-file" onClick={() => showFile(f.path, true)} title={f.path}>
                    <span className={`sr-st s-${f.status}`}>{f.status}</span><span className="cv-ell" data-notr>{f.path}</span>
                    <span className="ag-diff"><b>+{f.add}</b><i>−{f.del}</i></span>
                  </button>
                ))}
              </div>
            )}
            {files.length > 0 && (
              <div className="sr-commit">
                <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && msg.trim()) run("commit", { message: msg }, "Đã commit"); }} placeholder="Nội dung commit" />
                <button className="ctxp-btn" disabled={!msg.trim() || !!busy} onClick={() => run("commit", { message: msg }, "Đã commit")}>Commit</button>
              </div>
            )}
            {git.repo && (
              <div className="sr-acts">
                <button className="ctxp-btn" disabled={!!busy} onClick={() => run("push", {}, "Đã push lên GitHub")}>{busy === "push" ? "Đang push…" : `Push${git.ahead ? ` (${git.ahead})` : ""}`}</button>
                <button className="ctxp-btn" disabled={!!busy} onClick={() => run("pull", {}, "Đã cập nhật từ GitHub")}>Pull</button>
                <button className="ctxp-btn" disabled={!!busy} onClick={() => setAsk("branch")}>Nhánh mới</button>
              </div>
            )}
          </>}
      </Sec>
    </aside>
  );
}
