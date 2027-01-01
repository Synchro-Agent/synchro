"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung bên phải của Levitate: Terminal, Trình duyệt, Tệp của workspace và khung soạn / chạy thử một code block
// (Monaco, xem trước HTML/JS, Python bằng Pyodide, Node bằng WebContainer, sandbox máy chủ, Auto-Fix tối đa 3 lần). Ba
// khung workspace dùng nguyên các khung của Synchro Code (ui/codepanes.tsx); vỏ ngoài mang móc của ứng dụng gốc mà
// Prism trang trí (tiling-splitter, .agy-aux-tab, toggle-maximize-pane, artifact-view, artifact-editor-header,
// sidecar-iframe, .agy-callout). Web và ứng dụng máy tính như nhau: khung workspace mở khi workspace dùng được
// (status.available).
// Kiểu của khung trình duyệt (bp-*) và bảng ngữ cảnh dùng chung với trang Trình duyệt của chat.
import "../styles/codeview.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { usePref } from "../store";
import { useDev } from "../devstore";
import { BrowserPane, docTitle, FilesPane, TerminalPane, useFileDocs } from "../codepanes";
import { readGit, useCodeUi, wsStatus, type AgentEvent, type PaneKind } from "../wsclient";
import { runNode, runPython, runServer, type RunResult } from "../heavy";
import { useTreeUp } from "./treeup";
import { useWebTabs } from "./webtabs";
import { autoFixAgain, clampPaneW, PANE_W, panelFor, previewDoc, tierOf, type Panel } from "./work";

const Monaco = dynamic(() => import("@monaco-editor/react"), {
  ssr: false, loading: () => <div className="cs-muted cs-pad" role="status">{tr("Đang tải trình soạn mã…")}</div>,
});
type Say = (m: string) => void;
/** Khung agent mở được, cộng thẻ trang xem tệp (ui/codespace/webtabs.ts). */
type Pane = PaneKind | "web";
type UiEvent = Extract<AgentEvent, { t: "ui" }>;

/** Trạng thái workspace của trang: dùng được không, git của phiên, khung nào đang mở, độ rộng, phóng to. */
export function useWorkspace({ sid, ensureSid, say, fills }: {
  sid: number | null; ensureSid: () => number; say: Say;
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
    setPanel(null);
    setMounted((m) => m.filter((k) => k !== "block"));
    if (sid === null) { setPane(null); setMax(false); }
    else setPane((p) => (p === "block" ? null : p));
  }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = useCallback((k: Pane) => {
    setPane(k);
    setMounted((m) => (m.includes(k) ? m : [...m, k]));
    // Mở khung workspace là bật máy: hỏi lại trạng thái sau ít giây để bảng tổng quan thấy đang chạy.
    if (k !== "block" && k !== "web") setTimeout(refreshStatus, 4000);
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
  const toggle = (k: PaneKind) => {
    if (pane === k) { close(); return; }
    // Chưa biết trạng thái (vừa mở trang) thì vẫn mở: khung tự báo nếu workspace không dùng được.
    if (k !== "block" && status && !status.available) { say(status.reason ?? tr("Workspace chưa sẵn sàng")); return; }
    ensureSid();
    open(k);
  };
  useEffect(() => {
    if (panel) open("block"); else setPane((p) => (p === "block" ? null : p));
  }, [panel]); // eslint-disable-line react-hooks/exhaustive-deps
  const fillsRef = useRef(fills); fillsRef.current = fills;
  /** Agent mở khung (terminal khi chạy lệnh, trình duyệt khi duyệt web, tệp vừa sửa). Khung phủ kín hội thoại thì không
   *  tự mở vì sẽ che câu trả lời đang viết; người dùng bấm nút của khung là thấy đúng thẻ, đúng tệp đó. */
  const onUi = useCallback((e: UiEvent) => {
    if (e.open === "browser" && !autoRef.current) return;
    if (!fillsRef.current) open(e.open);
    if (e.open === "terminal") showTerm(e.tab ?? "log");
    if (e.open === "files" && e.path) showFile(e.path);
  }, [open, showTerm, showFile]);
  const openPanel = useCallback((b: { lang: string; code: string; name: string; run?: boolean }) => {
    setPanel(panelFor(b));
  }, [setPanel]);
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
    panel, setPanel, open, close, toggle, onUi, openPanel, viewFile, web, goto, setGoto,
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;

export const TABS: { k: PaneKind; label: string; icon: (s: number) => React.ReactNode }[] = [
  { k: "terminal", label: "Terminal", icon: (s) => <I.Terminal size={s} /> },
  { k: "browser", label: "Trình duyệt", icon: (s) => <I.Globe size={s} /> },
  { k: "files", label: "Tệp", icon: (s) => <I.Folder size={s} /> },
];
/** Các nút của khung workspace ở thanh đầu khung (cùng chỗ nút của ứng dụng gốc trong pane-titlebar-toolbar). Nút
 *  Terminal mang mốc toggle-aux-sidebar như nút Terminal của chủ nhà gốc. */
export function PaneToggles({ w }: { w: Workspace }) {
  return <>
    {TABS.map((t) => (
      <button key={t.k} type="button" className="cs-icon"
        data-testid={t.k === "terminal" ? "toggle-aux-sidebar" : `cs-pane-${t.k}`}
        aria-pressed={w.pane === t.k}
        aria-label={tr(t.label)} title={tr(t.label)} onClick={() => w.toggle(t.k)}>{t.icon(16)}</button>
    ))}
    {/* Khung đang mở: phóng to và đóng nằm ở đây, trong khung chỉ có thẻ như bản gốc (side-panel-vtabs của Prism xếp
        nút đặt trong khung thành từng hàng trên dải thẻ dọc). Khung nào cũng cùng một chỗ, kể cả Trình duyệt. */}
    {w.pane && <>
      <button type="button" className="cs-icon cs-pane-max" data-testid="toggle-maximize-pane"
        onClick={() => w.setMax(!w.max)} aria-label={w.max ? tr("Thu nhỏ") : tr("Phóng to")}
        title={w.max ? tr("Thu nhỏ") : tr("Phóng to")}>
        {w.max ? <I.Collapse size={15} /> : <I.Expand size={15} />}</button>
      <button type="button" className="cs-icon" data-testid="cs-pane-close" onClick={w.close}
        aria-label={tr("Đóng khung")} title={tr("Đóng khung")}><I.X size={15} /></button>
    </>}
  </>;
}

/** Khung bên phải: thanh thẻ, kéo đổi độ rộng (nhớ lại), phóng to, đóng; khung đã mở giữ nguyên khi chuyển thẻ. */
export function PaneHost({ w, sid, say, onFix, rail }: {
  w: Workspace; sid: number | null; say: Say; onFix: (err: string, code: string, name: string) => void;
  /** Bảng tổng quan đang hiện cạnh khung (chiếm chỗ khi kéo đổi độ rộng). */
  rail: boolean;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const files = useFileDocs(sid, say), up = useTreeUp(sid, say);
  if (!w.pane) return null;
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const railW = rail ? 300 : 0;
    let x = w.width;
    const move = (ev: PointerEvent) => { x = clampPaneW(innerWidth - ev.clientX, innerWidth, railW); setDrag(x); };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      w.setWidth(x); setDrag(null);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  const tabs = TABS.filter((t) => w.mounted.includes(t.k));
  const nTabs = tabs.length + files.docs.length + w.web.tabs.length + (w.panel ? 1 : 0);
  // Thẻ Tệp là cây thư mục; mỗi tệp đang mở có thẻ riêng của nó.
  const on = (k: PaneKind) => w.pane === k && (k !== "files" || !files.act);
  const pick = (k: PaneKind) => { if (k === "files") files.setAct(null); w.setPane(k); };
  const pickDoc = (p: string) => { files.setAct(p); w.setPane("files"); };
  return <>
    <div data-testid="tiling-splitter" className="cs-splitter" role="separator" aria-orientation="vertical"
      aria-label={tr("Kéo để đổi độ rộng")} onPointerDown={startDrag} onDoubleClick={() => w.setWidth(PANE_W)}
      hidden={w.max} />
    {/* Khung mang hình của chủ nhà gốc: vỏ agy-inset-shell chứa khối có thanh thẻ (data-side-panel-strip, mỗi thẻ một
        data-tab-id) cùng thân khung (data-side-panel-body); side-panel-vtabs của Prism dựng thanh thẻ dọc từ đó. */}
    <section className="cs-pane agy-inset-shell" data-testid="cs-pane" data-kind={w.pane}
      data-max={w.max || undefined} data-side-panel-maximized={w.max || undefined}
      style={w.max ? undefined : { width: drag ?? w.width }} aria-label={trc("Khung workspace", "codeSpace")}>
      <div className="cs-pane-host">
      {(w.pane !== "browser" || nTabs > 1) && (
        <div className="cs-pane-h" data-side-panel-strip="true">
          <div className="cs-pane-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.k} type="button" role="tab" aria-selected={on(t.k)} className="agy-aux-tab cs-aux"
                data-testid={`cs-pane-tab-${t.k}`} data-tab-id={t.k} onClick={() => pick(t.k)}>
                {t.icon(14)}<span className="tab-title">{tr(t.label)}</span></button>
            ))}
            {files.docs.map((d) => (
              <div key={d.path} role="tab" tabIndex={0} aria-selected={w.pane === "files" && files.act === d.path}
                className="agy-aux-tab cs-aux" data-testid="cs-pane-tab-doc" data-tab-id={d.path} title={d.path}
                onClick={() => pickDoc(d.path)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault(); pickDoc(d.path);
                }}>
                <I.File size={14} /><span className="tab-title cs-ell" data-notr>{docTitle(d)}</span>
                <button type="button" className="cs-tab-x" data-testid="cs-doc-close" aria-label={tr("Đóng")}
                  onClick={(e) => { e.stopPropagation(); files.close(d.path); }}><I.X size={11} /></button></div>
            ))}
            {w.web.tabs.map((t) => (
              <div key={t.id} role="tab" tabIndex={0} aria-selected={w.pane === "web" && w.web.act === t.id}
                className="agy-aux-tab cs-aux" data-testid="cs-pane-tab-web" data-tab-id={t.id} title={t.title}
                onClick={() => w.web.pick(t.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault(); w.web.pick(t.id);
                }}>
                <I.Globe size={14} /><span className="tab-title cs-ell" data-notr>
                  {t.title || trc("Trang xem", "codeSpace")}</span>
                <button type="button" className="cs-tab-x" data-testid="cs-web-close" aria-label={tr("Đóng")}
                  onClick={(e) => { e.stopPropagation(); w.web.close(t.id); }}><I.X size={11} /></button></div>
            ))}
            {w.panel && (
              <button type="button" role="tab" aria-selected={w.pane === "block"} className="agy-aux-tab cs-aux"
                data-testid="cs-pane-tab-block" data-tab-id="block" onClick={() => w.setPane("block")}>
                <I.Code size={14} /><span className="tab-title cs-ell" data-notr>{w.panel.name}</span></button>
            )}
          </div>
        </div>
      )}
      <div className="cs-pane-b" data-side-panel-body="true">
        {sid !== null && w.mounted.includes("terminal") && (
          <div data-testid="bottom-terminal-panel" className="cs-pane-in" hidden={w.pane !== "terminal"}>
            <TerminalPane sid={sid} visible={w.pane === "terminal"} /></div>
        )}
        {sid !== null && w.mounted.includes("browser") && (
          <div data-testid="sidecar-iframe-slot" className="cs-pane-in" hidden={w.pane !== "browser"}>
            <BrowserPane sid={sid} visible={w.pane === "browser"} say={say}
              autoOpen={w.autoBrowser} setAutoOpen={w.setAutoBrowser} goto={w.goto}
              onGoto={() => w.setGoto("")} /></div>
        )}
        {/* Trang xem của Omni chạy cùng bộ quyền khung mà Prism đặt cho trang xem trong khung tệp; nội dung tệp của
            người dùng nằm trong một khung sandbox riêng bên trong nó. */}
        {w.web.tabs.map((t) => (
          <div key={t.id} className="cs-pane-in" data-testid="cs-web" hidden={w.pane !== "web" || w.web.act !== t.id}>
            <iframe data-testid="sidecar-iframe" className="cs-frame" src={t.url}
              title={t.title || trc("Trang xem", "codeSpace")}
              sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" /></div>
        ))}
        {sid !== null && w.mounted.includes("files") && (
          <div className="cs-pane-in" data-testid="cs-files" hidden={w.pane !== "files"}>
            <FilesPane sid={sid} visible={w.pane === "files"} say={say} files={files} up={up} /></div>
        )}
        {w.panel && (
          <div className="cs-pane-in" hidden={w.pane !== "block"}>
            <CodePanel key={w.panel.name + w.panel.code.length + (w.panel.fix ?? 0)} panel={w.panel}
              setPanel={w.setPanel} say={say} onFix={onFix} /></div>
        )}
      </div>
      </div>
    </section>
  </>;
}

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
