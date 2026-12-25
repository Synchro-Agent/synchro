"use client";
// Khung xem trước tệp do code tạo ra (run_code → outputs/), hiện cạnh cuộc trò chuyện như artifact:
// ảnh, âm thanh / video xem trực tiếp; PDF, Word, Excel / CSV, PowerPoint dựng trong khung cô lập (officeview.ts);
// văn bản, Markdown, JSON, mã nguồn đọc thẳng; trang HTML và SVG chạy trong khung artifact. Luôn có nút tải về.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isAway } from "./clickaway";
import * as I from "./icons";
import { locale, tr } from "./i18n";
import { Markdown } from "./md";
import type { OutFile } from "./llm";
import { FILE_KIND as KIND, fileKind, fmtSize } from "./fileicon";
import { ArtifactFrame, isDeck } from "./artifactui";
import { toastBelow } from "./toastplace";
import { Menu } from "./ui";
import { ART_LABEL, type ArtType } from "../shared/artifacts";
import { officeDoc, officeKind, type OfficeKind } from "./officeview";
import { Spinner } from "./spinner";
import { AudioPlayer, WAVE_MAX_BYTES } from "./audioplayer";

export const fileLabel = (f: OutFile) => `${tr(KIND[fileKind(f.name).ext] ?? "Tệp")} · ${fmtSize(f.size)}`;
const url = (f: OutFile, inline = false) => `/api/outputs/${f.id}${inline ? "?inline=1" : ""}`;
const TEXT = /\.(txt|log|md|markdown|json|jsonl|py|js|mjs|ts|tsx|jsx|css|sql|sh|yml|yaml|xml|ini|toml|html?|svg)$/i;
type Mode = "image" | "audio" | "video" | "office" | "text" | "none";
const modeOf = (f: OutFile): Mode =>
  /^image\/(png|jpeg|gif|webp)$/.test(f.mime) ? "image" : /^audio\/(mpeg|wav|mp4|ogg|flac)$/.test(f.mime) ? "audio" : /^video\/(mp4|webm|quicktime)$/.test(f.mime) ? "video"
    : officeKind(f.name) ? "office" : TEXT.test(f.name) && f.size <= 2_000_000 ? "text" : "none";
export const canPreview = (f: OutFile) => modeOf(f) !== "none";

const GONE = "Tệp không còn nữa (tệp được giữ 30 ngày).";
const loadUrl = (src: string, gone: string) => () => fetch(src).then((r) => {
  if (!r.ok) throw new Error(tr(gone));
  return r.arrayBuffer();
});
// Word / Excel / PowerPoint: khung cô lập nhận nội dung tệp qua postMessage. Gắn key theo tệp: load chỉ chạy một lần.
function OfficeFrame({ name, kind, load, onPages }: {
  name: string; kind: OfficeKind; load: () => Promise<ArrayBuffer>; onPages?: (n: number) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const ch = useMemo(() => Math.random().toString(36).slice(2), []);
  const doc = useMemo(() => officeDoc(kind, name, location.origin, ch, (s) => tr(s), locale()), [kind, name, ch]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const buf = useRef<Promise<ArrayBuffer> | null>(null);
  useEffect(() => {
    buf.current = load();
    buf.current.catch((e: Error) => setErr(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const h = (e: MessageEvent) => {
      const w = ref.current?.contentWindow;
      if (!w || e.source !== w || e.data?.__synchro !== ch) return;
      if (e.data.t === "ready") buf.current?.then((b) => { const c = b.slice(0); w.postMessage({ __synchro: ch, t: "file", buf: c }, "*", [c]); }).catch(() => {});
      else if (e.data.t === "done") { setLoading(false); if (typeof e.data.pages === "number") onPages?.(e.data.pages); }
      else if (e.data.t === "error") setLoading(false);
    };
    addEventListener("message", h); return () => removeEventListener("message", h);
  }, [ch]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="fp-none"><b>{err}</b></div>;
  return <>
    <iframe ref={ref} className="fp-frame" title={name} srcDoc={doc} sandbox="allow-scripts" referrerPolicy="no-referrer" />
    {loading && <div className="fp-loading"><Spinner className="art-spin" /><em>{tr("Đang mở tệp…")}</em></div>}
  </>;
}

/** Tệp người dùng đã gửi (thẻ tệp trong tin nhắn): dựng từ tệp gốc còn trong máy, không thì từ bản trên máy chủ. */
export function SentFile({ name, blob, fid }: { name: string; blob?: Blob; fid?: string }) {
  const src = `/api/files/mine?download=${encodeURIComponent(fid ?? "")}`;
  return (
    <div style={{ position: "relative", height: "100%", display: "flex" }}>
      <OfficeFrame name={name} kind={officeKind(name)!}
        load={() => (blob ? blob.arrayBuffer() : loadUrl(src, "Tệp này không còn trên máy chủ.")())} />
    </div>
  );
}

function TextView({ f, say }: { f: OutFile; say: (m: string) => void }) {
  const [t, setT] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { fetch(url(f)).then((r) => (r.ok ? r.text() : Promise.reject(new Error(tr("Tệp không còn nữa (tệp được giữ 30 ngày)."))))).then(setT, (e) => setErr(e.message)); }, [f.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="fp-none"><b>{err}</b></div>;
  if (t === null) return <div className="art-loading"><Spinner className="art-spin" /></div>;
  const ext = fileKind(f.name).ext;
  if (ext === "md" || ext === "markdown") return <div className="art-md mdx"><Markdown text={t} say={say} /></div>;
  if (ext === "html" || ext === "htm") return <ArtifactFrame type="html" content={t} ai={false} title={f.name} className="art-frame" />;
  if (ext === "svg") return <ArtifactFrame type="svg" content={t} ai={false} title={f.name} className="art-frame" />;
  let shown = t;
  if (ext === "json") try { shown = JSON.stringify(JSON.parse(t), null, 2); } catch { /* giữ nguyên */ }
  return <pre className="art-code">{shown.split("\n").map((l, i) => <div key={i}><span>{i + 1}</span>{l || " "}</div>)}</pre>;
}

export function FilePanel({ file, onClose, expanded, setExpanded, say, switcher }: {
  file: OutFile; onClose: () => void; expanded: boolean; setExpanded: (v: boolean) => void; say: (m: string) => void; switcher?: React.ReactNode;
}) {
  const k = fileKind(file.name);
  const mode = modeOf(file);
  const office = officeKind(file.name);
  const [pages, setPages] = useState(0);
  useEffect(() => { setPages(0); }, [file.id]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape" && expanded) setExpanded(false); };
    addEventListener("keydown", h); return () => removeEventListener("keydown", h);
  }, [expanded, setExpanded]);
  const unit = office === "pptx" ? "slide" : office === "pdf" || office === "docx" ? "trang" : office === "xlsx" || office === "csv" ? "trang tính" : "";
  return (
    <aside className={`art-panel fp ${expanded ? "full" : ""}`} aria-label={file.name}>
      <header className="art-head" ref={toastBelow}>
        <span className="out-badge" style={{ background: k.color }}>{k.label}</span>
        <div className="art-head-t"><b title={file.name} data-notr>{file.name}</b><span>{fileLabel(file)}{pages > 1 && unit ? ` · ${pages} ${tr(unit)}` : ""}</span></div>
        {switcher}
        <div className="art-acts">
          <a className="btn fp-dl" href={url(file)} download={file.name}
            onClick={() => say(`${tr("Đã tải")} ${file.name}`)}><I.Download size={16} /><span>{tr("Tải về")}</span></a>
        </div>
        <button className="icon-btn art-full-b" onClick={() => setExpanded(!expanded)}
          aria-label={expanded ? "Thu nhỏ" : "Toàn màn hình"} data-tip={expanded ? "Thu nhỏ" : "Toàn màn hình"}>
          <I.M icon={expanded ? "Collapse" : "Expand"} size={16} />
        </button>
        <button className="icon-btn art-x" onClick={onClose} aria-label="Đóng" data-tip="Đóng">
          <I.X size={16} /></button>
      </header>
      <div className={`art-body fp-body fp-${mode}`}>
        {mode === "image" ? <div className="fp-img"><img src={url(file, true)} alt={file.name} /></div>
          : mode === "audio" ? (
            <div className="fp-media fp-audio">
              {/* Đã biết dung lượng: tệp nặng không tải thêm lần nữa chỉ để vẽ dạng sóng. */}
              <AudioPlayer key={file.id} src={url(file, true)} noWave={file.size > WAVE_MAX_BYTES} />
            </div>
          )
          : mode === "video" ? <div className="fp-media"><video controls src={url(file, true)} /></div>
          : mode === "office" && office ? <OfficeFrame key={file.id} name={file.name} kind={office}
            load={loadUrl(url(file), GONE)} onPages={setPages} />
          : mode === "text" ? <TextView key={file.id} f={file} say={say} />
          : <div className="fp-none"><span className="out-badge" style={{ background: k.color }}>{k.label}</span><b>{tr("Chưa xem trước được loại tệp này")}</b><span>{tr("Tải về để mở bằng ứng dụng trên máy.")}</span>
            <a className="btn" href={url(file)} download={file.name}><I.Download size={16} />{tr("Tải về")}</a></div>}
      </div>
    </aside>
  );
}

// Danh sách sản phẩm của đoạn chat (artifact và tệp), mở từ đầu khung xem trước để chuyển nhanh.
export type Product = { key: string; title: string; open: () => void; type?: ArtType; content?: string; file?: OutFile };
export function ProductSwitcher({ items, active }: { items: Product[]; active: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (isAway(ref.current, e.target)) setOpen(false); };
    document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h);
  }, [open]);
  if (items.length < 2) return null;
  return (
    <div className="prod-sw" ref={ref}>
      <button className="icon-btn prod-sw-b" onClick={() => setOpen(!open)} aria-label="Sản phẩm của đoạn chat" data-tip="Sản phẩm của đoạn chat" aria-expanded={open}>
        <I.Grid size={16} />
        <span>{items.length}</span>
      </button>
      <Menu open={open} className="prod-menu">
        <div className="art-dl-h">{tr("Sản phẩm trong đoạn chat")}</div>
        <div className="menu-scroll gl-scroll">
        {[...items].reverse().map((p) => {
          const k = p.file ? fileKind(p.file.name) : null;
          return (
            <button key={p.key} className={`menu-item prod-it ${p.key === active ? "on" : ""}`} onClick={() => { setOpen(false); p.open(); }}>
              {k ? <span className="out-badge sm" style={{ background: k.color }}>{k.label}</span> : <span className="prod-ic">{p.type && p.content !== undefined && isDeck({ type: p.type, content: p.content }) ? "▶" : "◆"}</span>}
              <span className="art-dl-t"><b data-notr>{p.title}</b><em>{p.file ? fileLabel(p.file) : p.type && p.content !== undefined && isDeck({ type: p.type, content: p.content }) ? tr("Bản trình bày") : tr(ART_LABEL[p.type!])}</em></span>
            </button>
          );
        })}
        </div>
      </Menu>
    </div>
  );
}
