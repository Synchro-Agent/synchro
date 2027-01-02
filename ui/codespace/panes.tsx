"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Trạng thái workspace và khung bên phải của Levitate (khung nào đang mở, vẽ ở frame/panehost.tsx), cùng khung soạn /
// chạy thử một code block (Monaco, xem trước HTML/JS, Python bằng Pyodide, Node bằng WebContainer, sandbox máy chủ,
// Auto-Fix tối đa 3 lần) với móc của ứng dụng gốc mà Prism trang trí (artifact-view, artifact-editor-header,
// sidecar-iframe, .agy-callout). Mọi lối mở khung (nút, bảng lệnh, agent, thẻ của lượt) đi qua show(): một chỗ biết
// khung đó là của trang hay của app.
// Kiểu của khung trình duyệt (bp-*) và bảng ngữ cảnh dùng chung với trang Trình duyệt của chat.
import "../styles/codeview.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import { lazyView } from "../lazy";
import { usePref } from "../store";
import { useDev } from "../devstore";
import { readGit, useCodeUi, wsStatus, type AgentEvent } from "../wsclient";
import { runNode, runPython, runServer, type RunResult } from "../heavy";
import { useWebTabs } from "./webtabs";
import { autoFixAgain, PANE_W, panelFor, previewDoc, tierOf, type Panel } from "./work";
import { desk } from "../desktop/bridge";
import { type MacPanes, paneCtx } from "./desk/macpanes";
import { PANES, panesFor, type PaneKey } from "./frame/panes";

const Monaco = lazyView(() => import("@monaco-editor/react").then((m) => m.Editor),
  () => <div className="cs-muted cs-pad" role="status">{tr("Đang tải trình soạn mã…")}</div>);
type Say = (m: string) => void;
type Pane = PaneKey;
/** Khung chỉ có trong workspace trên đám mây (khi phiên không mở thư mục trên máy). */
const CLOUD: Pane[] = ["terminal", "browser", "files"];
type UiEvent = Extract<AgentEvent, { t: "ui" }>;

/** Trạng thái workspace của trang: dùng được không, git của phiên, khung nào đang mở, độ rộng, phóng to. */
export function useWorkspace({ sid, ensureSid, say, fills, mac }: {
  sid: number | null; ensureSid: () => number; say: Say; mac: MacPanes;
  /** Khung bên phải mở ra là phủ kín hội thoại (điện thoại, cột chính hẹp). */
  fills: boolean;
}) {
  const status = useCodeUi((s) => s.status);
  const setStatus = useCodeUi((s) => s.setStatus);
  const gitMap = useCodeUi((s) => s.git);
  const setGit = useCodeUi((s) => s.setGit);
  const showTerm = useCodeUi((s) => s.showTerm);
  const showFile = useCodeUi((s) => s.showFile);
  const showInTree = useCodeUi((s) => s.showInTree);
  const panel = useDev((s) => s.panel);
  const setPanel = useDev((s) => s.setPanel);
  const [pane, setPane] = useState<Pane | null>(null);
  const [mounted, setMounted] = useState<Pane[]>([]);
  const mountedRef = useRef(mounted); mountedRef.current = mounted;
  const [width, setWidth] = usePref("codePaneW", PANE_W);
  const [max, setMax] = useState(false);
  const [rail, setRail] = usePref("codeRail", false);
  const [autoBrowser, setAutoBrowser] = usePref("codeAutoBrowser", true);
  const autoRef = useRef(autoBrowser); autoRef.current = autoBrowser;
  // Hỏi workspace dùng được không; hỏi không được (mất mạng, máy chủ khởi động lại) thì tự hỏi lại, không để kẹt.
  useEffect(() => {
    let t = 0, dead = false;
    const check = () => wsStatus().then((j) => { if (!dead) setStatus(j); }, (e: unknown) => {
      console.warn("[code-space] chưa hỏi được workspace", e);
      if (dead) return;
      setStatus({ available: false, reason: tr("Không kiểm tra được workspace. Synchro tự thử lại sau ít giây.") });
      t = window.setTimeout(check, 15_000);
    });
    void check();
    return () => { dead = true; clearTimeout(t); };
  }, [setStatus]);
  const refreshStatus = useCallback(() => {
    wsStatus().then(setStatus, (e: unknown) => console.warn("[code-space] chưa hỏi được workspace", e));
  }, [setStatus]);
  const git = sid !== null ? gitMap[sid] : undefined;
  // Workspace đang chạy thì đọc git của phiên (không bật máy chỉ để xem trạng thái). Phiên đã có số cũ cũng đọc lại:
  // lúc đang ở phiên khác, lượt chạy nền của nó có thể đã đổi tệp.
  useEffect(() => {
    if (sid === null || !status?.available || !status.running) return;
    readGit(sid).catch((e: unknown) => console.warn("[code-space] chưa đọc được git", e));
  }, [sid, status?.available, status?.running]);
  /** Lượt vừa xong có gọi công cụ: tệp có thể đã đổi, và workspace có thể vừa được bật để làm việc đó. */
  const afterTurn = useCallback(async (id: number) => {
    try {
      const st = await wsStatus();
      setStatus(st);
      if (st.available && st.running) await readGit(id);
    } catch (e) { console.warn("[code-space] chưa đọc lại được git sau lượt", e); }
  }, [setStatus]);
  // Đổi phiên: khung soạn code block là của phiên cũ nên đóng; khung workspace đang mở thì mở lại cho phiên mới.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setPanel(null); setNews(null);
    setMounted((m) => m.filter((k) => k !== "block"));
    if (sid === null) { setPane(null); setMax(false); }
    else setPane((p) => (p === "block" ? null : p));
  }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lời dặn kèm lần mở gần nhất của từng khung (tệp nào, lượt nào), đưa cho khung qua PaneProps.arg.
  const [args, setArgs] = useState<Partial<Record<Pane, unknown>>>({});
  const [last, setLast] = useState<Pane | null>(null);
  // Agent vừa chạy lệnh: nút Terminal mang một chấm, khung không tự mở để hội thoại đứng yên.
  const [news, setNews] = useState<Pane | null>(null);
  const macRef = useRef(mac); macRef.current = mac;
  const open = useCallback((k: Pane, arg?: unknown) => {
    // App bản cũ chưa đặt được khung của nó vào trang: khung ở cột riêng của app.
    const p = macRef.current.panelOf(k);
    if (p && !macRef.current.slot) { desk()?.openPanel(p); return; }
    setPane(k); setLast(k); setNews((n) => (n === k ? null : n));
    if (arg !== undefined) setArgs((a) => ({ ...a, [k]: arg }));
    setMounted((m) => (m.includes(k) ? m : [...m, k]));
    // Mở khung workspace là bật máy: hỏi lại trạng thái sau ít giây để bảng tổng quan thấy đang chạy.
    if (!p && CLOUD.includes(k)) setTimeout(refreshStatus, 4000);
  }, [refreshStatus]);
  // Trang web Prism xin mở: Trình duyệt của workspace; chưa có workspace thì thẻ mới của trình duyệt người dùng.
  const [goto, setGoto] = useState("");
  const openPage = (url: string) => {
    if (!status?.available) { window.open(url, "_blank", "noopener,noreferrer"); return; }
    ensureSid();
    setGoto(url);
    open("browser");
  };
  const web = useWebTabs(sid, { show: () => open("web"), openPage });
  // Thẻ trang xem cuối cùng đóng, hay sang phiên không có thẻ nào: về khung còn mở, không thì đóng khung.
  const noWeb = web.tabs.length === 0;
  useEffect(() => {
    if (!noWeb) return;
    setMounted((m) => (m.includes("web") ? m.filter((k) => k !== "web") : m));
    setPane((p) => (p === "web" ? mountedRef.current.filter((k) => k !== "web").at(-1) ?? null : p));
  }, [noWeb]);
  const close = () => { setPane(null); setMax(false); };
  /** Đóng một thẻ: thẻ đang xem đóng thì sang thẻ bên cạnh, hết thẻ thì đóng khung. */
  const drop = (k: Pane) => {
    const i = mounted.indexOf(k), left = mounted.filter((x) => x !== k);
    setMounted(left);
    if (k === "block") setPanel(null);
    if (pane !== k) return;
    const next = left[Math.min(i, left.length - 1)] ?? null;
    if (next) setPane(next); else close();
  };
  /** Mở một khung cho người dùng; không mở được thì nói lý do. */
  const show = (k: Pane, arg?: unknown) => {
    // Terminal của máy Mac vẫn dùng được khi đám mây không sẵn sàng. Chưa biết trạng thái (vừa mở trang) thì vẫn mở:
    // khung tự báo nếu workspace không dùng được.
    const own = !!mac.panelOf(k) || (k === "terminal" && mac.slot && mac.panels.includes("terminal"));
    if (!own && CLOUD.includes(k) && status && !status.available) {
      say(status.reason ?? tr("Workspace chưa sẵn sàng"));
      return;
    }
    ensureSid();
    open(k, arg);
  };
  const toggle = (k: Pane) => {
    const p = mac.panelOf(k);
    if (pane === k) close();
    else if (p && !mac.slot) desk()?.togglePanel(p);
    else show(k);
  };
  const avail = useMemo(() => panesFor(paneCtx(mac, !!status?.available)), [mac, status?.available]);
  // App xin mở một khung của nó (agent vừa chạy máy chủ thử, menu của app): mở đúng khung đó ở đây.
  const showRef = useRef(show); showRef.current = show;
  useEffect(() => desk()?.slot?.onOpen((p) => {
    const d = PANES.find((x) => x.mac === p);
    if (d && macRef.current.panels.includes(p)) showRef.current(d.k);
  }), []);
  const isOn = (k: Pane) => (pane === k || (!!mac.docked && mac.panelOf(k) === mac.docked));
  useEffect(() => {
    if (panel) open("block"); else setPane((p) => (p === "block" ? null : p));
  }, [panel]); // eslint-disable-line react-hooks/exhaustive-deps
  const fillsRef = useRef(fills); fillsRef.current = fills;
  const paneRef = useRef(pane); paneRef.current = pane;
  /** Agent mở khung (trình duyệt khi duyệt web, tệp vừa sửa). Terminal thì chỉ báo ở nút của nó: lượt nào cũng chạy
   *  lệnh, tự mở là hội thoại hẹp lại giữa lúc đang đọc. Khung phủ kín hội thoại thì không
   *  tự mở vì sẽ che câu trả lời đang viết; người dùng bấm nút của khung là thấy đúng thẻ, đúng tệp đó. */
  const onUi = useCallback((e: UiEvent) => {
    if (e.open === "browser" && !autoRef.current) return;
    const m = macRef.current;
    if (e.open === "terminal") setNews(paneRef.current === "terminal" ? null : "terminal");
    else if (!fillsRef.current && (m.slot || !m.panelOf(e.open))) open(e.open);
    if (e.open === "terminal") showTerm(e.tab ?? "log");
    if (e.open === "files" && e.path) showFile(e.path);
  }, [open, showTerm, showFile]);
  const openPanel = useCallback((b: { lang: string; code: string; name: string; run?: boolean }) => {
    setPanel(panelFor(b));
  }, [setPanel]);
  /** Nút Xem lại của một lượt: khung Thay đổi, mở đúng lượt và tệp đó; chưa có khung này thì khung Tệp. */
  const review = (path: string, node?: number) => {
    if (avail.some((d) => d.k === "changes")) show("changes", { path, node });
    else viewFile(path);
  };
  /** Xem một tệp đã đổi (từ bảng tổng quan): mở khung Tệp ở chế độ so sánh. */
  const viewFile = (path: string) => { showFile(path, true); open("files"); };
  /** Đưa một tệp ra trước trong cây thư mục của khung Tệp. */
  const reveal = (path: string) => {
    if (sid === null) return;
    showInTree(sid, path); open("files");
  };
  return {
    reveal, status, git, setGit: (g: Parameters<typeof setGit>[1]) => { if (sid !== null) setGit(sid, g); }, afterTurn,
    // Ghi git theo mã phiên của chính thao tác: clone / đổi nhánh xong sau khi phiên mới được tạo, lúc trang còn giữ
    // mã phiên cũ (null) trong hàm setGit ở trên.
    setGitOf: setGit,
    refreshStatus, pane, setPane, mounted, width, setWidth, max, setMax, rail, setRail, autoBrowser, setAutoBrowser,
    panel, setPanel, open, show, close, drop, toggle, onUi, openPanel, viewFile, review, web, goto, setGoto,
    args, last, news, avail, isOn, mac,
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;

const MONACO_LANG: Record<string, string> = {
  ts: "typescript", tsx: "typescript", typescript: "typescript", js: "javascript", jsx: "javascript",
  javascript: "javascript", py: "python", python: "python", html: "html", css: "css", json: "json", go: "go",
  rust: "rust", rs: "rust", sh: "shell", bash: "shell", sql: "sql", yaml: "yaml", java: "java", md: "markdown",
};
const TIER_NAME = { pyodide: "Pyodide", webcontainer: "WebContainer", frame: "" } as const;

/** Khung soạn / chạy thử một code block: Mã (Monaco, sửa được) và Xem trước / Chạy, sao chép, tải về, Auto-Fix. */
export function CodePanel({ panel, setPanel, say, onFix }: {
  panel: Panel; setPanel: (p: Panel | null) => void; say: Say; onFix: (err: string, code: string, name: string) => void;
}) {
  const [code, setCode] = useState(panel.code);
  const [nonce, setNonce] = useState(0);
  const [err, setErr] = useState("");
  const [res, setRes] = useState<(RunResult & { by: string }) | null>(null);
  const [running, setRunning] = useState(false);
  const tier = tierOf(panel.lang, code);
  const [edTheme] = usePref("codeEdTheme", "Auto");
  const dark = edTheme === "Dark" || (edTheme === "Auto" && document.documentElement.dataset.theme === "dark");
  // Hai hiệu ứng dưới chạy ngay trong lần gắn khung (layout effect): trang xem trước chạy và báo lỗi chỉ sau vài mili
  // giây, hiệu ứng thường có khi chạy sau tin báo đó nên bỏ lỡ hoặc xóa mất lỗi, thanh Auto-Fix không hiện.
  useLayoutEffect(() => {
    const h = (e: MessageEvent) => {
      const d = e.data as { nx?: string; m?: unknown } | null;
      if (d?.nx === "err") setErr((x) => x || String(d.m).slice(0, 400));
    };
    addEventListener("message", h);
    return () => removeEventListener("message", h);
  }, []);
  // Khối đang trong vòng Auto-Fix lại lỗi: tự nhờ sửa tiếp (tối đa 3 lần), không chờ người dùng bấm.
  useEffect(() => { if (err && autoFixAgain(panel.fix)) onFix(err, code, panel.name); }, [err]); // eslint-disable-line
  useLayoutEffect(() => { setErr(""); setRes(null); }, [nonce, code]);
  const execute = async (server = false) => {
    setRunning(true); setErr(""); setRes(null);
    const r = server ? await runServer(panel.lang, code)
      : tier === "pyodide" ? await runPython(code) : await runNode(code);
    setRes({ ...r, by: server ? tr("sandbox máy chủ") : TIER_NAME[tier] });
    if (r.err) setErr(r.err.slice(0, 400));
    setRunning(false);
  };
  useEffect(() => {
    if (panel.tab === "preview" && tier !== "frame") void execute();
  }, [nonce, panel.tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const doc = useMemo(() => previewDoc(panel.lang, code), [code, nonce, panel.lang]); // eslint-disable-line
  const download = () => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url; a.download = panel.name.split("/").pop() || panel.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  };
  const lines = code.split("\n").length;
  const goPreview = () => { setNonce((n) => n + 1); setPanel({ ...panel, tab: "preview" }); };
  const copy = () => navigator.clipboard?.writeText(code).then(() => say(tr("Đã sao chép mã")),
    (e: unknown) => console.warn("[code-space] không chép được", e));
  return (
    <div data-testid="artifact-view" className="cs-art">
      <div data-testid="artifact-editor-header" className="cs-art-h">
        <span className="cs-art-n"><I.Code size={15} /><b className="cs-ell" data-notr>{panel.name}</b></span>
        {panel.runnable && (
          <div className="cs-art-tabs" role="tablist">
            <button type="button" role="tab" className="agy-aux-tab cs-aux" aria-selected={panel.tab === "code"}
              data-testid="cs-art-code" onClick={() => setPanel({ ...panel, tab: "code" })}>{tr("Mã")}</button>
            <button type="button" role="tab" className="agy-aux-tab cs-aux" aria-selected={panel.tab === "preview"}
              data-testid="cs-art-run" onClick={goPreview}>{tier === "frame" ? tr("Xem trước") : tr("Chạy")}</button>
          </div>
        )}
        <span className="cs-flex" />
        {panel.runnable && <button type="button" className="cs-icon" onClick={goPreview} aria-label={tr("Chạy lại")}
          title={tr("Chạy lại")}><I.Retry size={15} /></button>}
        <button type="button" className="cs-icon" onClick={copy} aria-label={tr("Sao chép")} title={tr("Sao chép")}>
          <I.Copy size={15} /></button>
        <button type="button" className="cs-icon" onClick={download} aria-label={tr("Tải về")} title={tr("Tải về")}>
          <I.Download size={15} /></button>
        <button type="button" className="cs-icon" onClick={() => setPanel(null)} aria-label={tr("Đóng")}
          title={tr("Đóng")}><I.X size={15} /></button>
      </div>
      {panel.tab === "preview" && err && (
        <div className="agy-callout cs-fix" role="alert" data-testid="cs-autofix">
          <span className="cs-fix-t">✖ {err}</span>
          <button type="button" className="cs-chip" data-primary onClick={() => onFix(err, code, panel.name)}>
            <I.Wrench size={13} />{tr("Auto-Fix")}</button>
        </div>
      )}
      <div className="cs-art-b">
        {panel.tab === "preview" ? (
          tier === "frame" ? (
            <iframe key={nonce} data-testid="sidecar-iframe" className="cs-frame" sandbox="allow-scripts" srcDoc={doc}
              title={tr("Xem trước")} />
          ) : (
            <div className="cs-run" data-testid="cs-run-out">
              <div className="cs-run-h">
                <span>{running ? tr("Đang chạy…") : res ? tf("Chạy bằng {name}", { name: res.by }) : ""}</span>
                {!running && (res?.err || tier === "webcontainer") && (
                  <button type="button" className="cs-chip" onClick={() => void execute(true)}>
                    {tr("Chạy trên sandbox máy chủ")}</button>
                )}
              </div>
              <pre data-notr>{res ? res.out + (res.err ? "\n" : "") : ""}{res?.err && <span className="cs-tool-err">
                {res.err}</span>}{res && !res.out && !res.err ? tr("(không có đầu ra)") : ""}</pre>
            </div>
          )
        ) : (
          <Monaco height="100%" theme={dark ? "vs-dark" : "light"} value={code} onChange={(v) => setCode(v ?? "")}
            language={MONACO_LANG[panel.lang.toLowerCase()] ?? "plaintext"}
            // Phông và cỡ chữ của khung soạn do font-customizer của Prism quyết (nó trang trí .view-lines); chủ nhà
            // chỉ giữ cỡ mặc định cũ.
            options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true,
              wordWrap: "on", padding: { top: 10 } }} />
        )}
      </div>
      <div className="cs-art-f cs-muted">
        <span>{panel.lang || "text"} · {tf("{n} dòng", { n: lines })}
          {panel.runnable && tier !== "frame" ? ` · ${TIER_NAME[tier]}` : ""}</span>
        <span>{code !== panel.code ? tr("Đã chỉnh sửa") : tr("Có thể chỉnh sửa trực tiếp")}</span>
      </div>
    </div>
  );
}
