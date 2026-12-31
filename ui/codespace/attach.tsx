"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Đính kèm của ô soạn Levitate: mọi loại tệp, cả thư mục (nén ngay trong trình duyệt, giữ cấu trúc), tệp .zip, ảnh dán,
// kéo thả, đoạn dán dài và log lỗi. Logic tải lên là của Synchro (ui/filestate.ts, chung với khung chat); thẻ tệp mang
// data-testid của ô soạn gốc (input-attachment, attached-context-pill) để Prism trang trí như thẻ của chính nó.
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import {
  abortFile, addKeys, attachFiles, capFiles, getStatus, ingestFile, retryFile, useFileStatus,
} from "../filestate";
import { sendText } from "../sending";
import { errorAtt, pastedName, type Att, type Sent } from "./compose";

type Say = (m: string) => void;
export type Entry = { path: string; file: File };
// Tệp chữ / code nhỏ: đọc thêm nội dung làm ngữ cảnh (tắt sẵn) để @ nhắc đến tệp, hàm và @codebase tìm được trong đó.
const TEXT_RE = new RegExp("\\.(txt|md|mdx|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|sh|sql"
  + "|html?|css|scss|json|ya?ml|toml|vue|svelte|lua|dart)$", "i");
const TEXT_MAX = 400_000;

// Đọc cả thư mục được kéo thả (giữ nguyên mọi tệp và cấu trúc, chỉ bỏ tệp rác của hệ điều hành).
export async function readEntry(en: FileSystemEntry, base: string, out: Entry[]) {
  if (en.isFile) {
    if (en.name === ".DS_Store" || en.name === "Thumbs.db") return;
    const file = await new Promise<File>((res, rej) => (en as FileSystemFileEntry).file(res, rej));
    out.push({ path: base + en.name, file });
  } else if (en.isDirectory) {
    const rd = (en as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => rd.readEntries(res, rej));
      if (!batch.length) break;
      for (const c of batch) await readEntry(c, base + en.name + "/", out);
    }
  }
}

/** Đính kèm của tin đang soạn. onText: nội dung tệp chữ nhỏ, để phiên thêm vào ngữ cảnh. */
export function useAttach(say: Say, onText?: (items: { name: string; text: string; size: number }[]) => void) {
  // Tên thẻ trong filestate; danh sách mới nhất giữ ở ref vì một lần thả gọi addFiles / addFolder nhiều lần trước khi
  // React vẽ lại.
  const [files, setFiles] = useState<string[]>([]);
  const [atts, setAtts] = useState<Att[]>([]);
  const now = useRef(files); now.current = files;
  const readTexts = (list: File[]) => {
    const small = list.filter((f) => TEXT_RE.test(f.name) && f.size <= TEXT_MAX);
    if (!small.length || !onText) return;
    void Promise.all(small.map((f) => f.text().then((text) => ({ name: f.name, text, size: f.size }))))
      .then(onText, (e: unknown) => console.warn("[code-space] không đọc được nội dung tệp chữ", e));
  };
  const addFiles = (list: File[]) => {
    const ok = list.filter((f) => f.name !== ".DS_Store");
    if (!ok.length) return;
    const r = attachFiles(now.current, ok, say, { raw: true });
    now.current = addKeys(now.current, r.keys);
    setFiles((cur) => addKeys(cur, r.keys, say));
    if (r.note) say(r.note);
    readTexts(ok);
  };
  const addFolder = async (name: string, list: Entry[]) => {
    if (!list.length) { say(tf("Thư mục \"{name}\" trống", { name })); return; }
    try {
      const JSZip = (await import("jszip")).default;
      const z = new JSZip();
      for (const { path, file } of list) z.file(path.split("/").slice(1).join("/") || file.name, file);
      const blob = await z.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
      ingestFile(new File([blob], `${name}.zip`, { type: "application/zip" }), say,
        { raw: true, key: name, folder: true, count: list.length });
      now.current = [...now.current.filter((n) => n !== name), name];
      setFiles((cur) => capFiles(cur.filter((n) => n !== name), [name], say));
      readTexts(list.map((x) => new File([x.file], x.path, { type: x.file.type })));
    } catch (e) {
      console.warn("[code-space] nén thư mục lỗi", e);
      say(tf("Không nén được thư mục \"{name}\"", { name }));
    }
  };
  /** Tệp chọn từ hộp chọn tệp; dir: chọn cả thư mục (gom theo thư mục gốc của webkitRelativePath). */
  const onFiles = async (picked: FileList | File[] | null, dir = false) => {
    if (!picked?.length) return;
    const arr = Array.from(picked);
    if (!dir) { addFiles(arr); return; }
    const groups = new Map<string, Entry[]>();
    for (const f of arr) {
      const p = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      if (f.name === ".DS_Store") continue;
      const root = p.includes("/") ? p.split("/")[0] : "";
      if (!root) { addFiles([f]); continue; }
      groups.set(root, [...(groups.get(root) ?? []), { path: p, file: f }]);
    }
    for (const [root, list] of groups) await addFolder(root, list);
  };
  const onDrop = async (e: Pick<DragEvent, "preventDefault" | "dataTransfer">) => {
    e.preventDefault();
    const items = Array.from(e.dataTransfer.items ?? []);
    const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
    if (!entries.length) { await onFiles(e.dataTransfer.files); return; }
    const loose: File[] = [];
    for (const en of entries) {
      if (en.isFile) {
        loose.push(await new Promise<File>((res, rej) => (en as FileSystemFileEntry).file(res, rej)));
        continue;
      }
      const out: Entry[] = [];
      await readEntry(en, "", out);
      await addFolder(en.name, out);
    }
    if (loose.length) addFiles(loose);
  };
  /** Dán: ảnh / tệp đã sao chép thành thẻ tệp. Trả về true khi đã xử lý (không dán chữ vào ô soạn). */
  const pasteFiles = (list: File[]) => {
    if (!list.length) return false;
    addFiles(list.map((f) => new File([f], pastedName(f.name, f.type), { type: f.type })));
    return true;
  };
  const remove = (name: string) => { abortFile(name); setFiles((x) => x.filter((y) => y !== name)); };
  /** Phần đính kèm gửi cùng tin, rồi dọn khỏi ô soạn. */
  const take = (): { files: Sent[]; atts: Att[] } => ({
    files: files.map((name) => ({ name, folder: getStatus(name)?.folder || undefined, count: getStatus(name)?.count })),
    atts,
  });
  const clear = () => { setFiles([]); setAtts([]); now.current = []; };
  return { files, atts, setAtts, addFiles, onFiles, onDrop, pasteFiles, remove, take, clear };
}
export type Attach = ReturnType<typeof useAttach>;

function FileChip({ name, onRemove, say }: { name: string; onRemove: () => void; say: Say }) {
  const st = useFileStatus(name);
  const err = st?.state === "error";
  const sub = !st ? "" : st.state === "uploading" ? st.note ? tr(st.note) : `${st.pct}%`
    : err ? st.short ?? tr("Lỗi") : st.folder ? tf("{n} tệp", { n: st.count ?? 0 })
      : st.lines ? tf("{n} dòng", { n: st.lines }) : "";
  return (
    <div data-testid="input-attachment" className="cs-att" data-state={st?.state} title={err ? st?.error : name}>
      {st?.thumb ? <img src={st.thumb} alt="" className="cs-att-thumb" />
        : st?.folder ? <I.Folder size={15} /> : <I.File size={15} />}
      <span className="cs-att-n" data-notr>{name}</span>
      {sub && <span className="cs-muted cs-att-s">{sub}</span>}
      {err && !st.short && (
        <button type="button" className="cs-att-x" aria-label={tr("Thử lại")} title={tr("Thử lại")}
          onClick={() => retryFile(name, say)}><I.Retry size={13} /></button>
      )}
      <button type="button" className="cs-att-x" aria-label={tf("Bỏ {name}", { name })} onClick={onRemove}>
        <I.X size={13} /></button>
    </div>
  );
}

/** Dải đính kèm trên ô soạn: thẻ tệp, thẻ đoạn dán / log lỗi / trích dẫn, và gợi ý hành động cho đoạn dán. */
export function AttachRow({ a, say, onPill }: {
  a: Attach; say: Say; onPill: (label: string, prompt: string) => void;
}) {
  const [view, setView] = useState<Att | null>(null);
  const pills = a.atts.flatMap((x) => x.pills ?? []);
  if (!a.files.length && !a.atts.length) return null;
  return (
    <>
      <div className="cs-attach" data-testid="cs-attach-row">
        {a.files.map((f) => <FileChip key={f} name={f} say={say} onRemove={() => a.remove(f)} />)}
        {a.atts.map((x, k) => (
          <div key={k} data-testid="attached-context-pill" className="cs-att" data-kind={x.k}>
            <button type="button" className="cs-att-open" onClick={() => setView(x)} title={tr("Xem lại")}>
              {x.k === "error" ? <I.Alert size={14} /> : <I.Code size={14} />}
              <span className="cs-att-n">{x.name}</span></button>
            <button type="button" className="cs-att-x" aria-label={tr("Xóa")}
              onClick={() => a.setAtts((v) => v.filter((_, j) => j !== k))}><I.X size={13} /></button>
          </div>
        ))}
      </div>
      {!!pills.length && (
        <div className="cs-pills" data-testid="cs-paste-actions">
          {pills.map((p) => (
            <button key={p.label} type="button" className="cs-chip" onClick={() => onPill(p.label, p.prompt)}>
              {tr(p.label)}</button>
          ))}
        </div>
      )}
      {view && <TextViewer att={view} onClose={() => setView(null)} />}
    </>
  );
}

/** Hộp thoại theo kiểu của Prism (div role=dialog), gắn vào body để không bị khung ô soạn cắt. */
export function Dialog({ label, onClose, children, wide }: {
  label: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", k, true);
    return () => document.removeEventListener("keydown", k, true);
  }, [onClose]);
  return createPortal(
    <div className="cs-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={label} className="agy-dialog cs-dialog"
        data-wide={wide || undefined}>
        <div className="cs-dialog-h"><b>{label}</b>
          <button type="button" className="cs-icon" aria-label={tr("Đóng")} onClick={onClose}><I.X size={15} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// Log lỗi: dòng có chữ lỗi và vị trí tệp:dòng được đánh dấu, như khung Code cũ.
function ErrView({ text }: { text: string }) {
  return (
    <pre className="cs-trace" data-notr>
      {text.split("\n").map((l, i) => {
        const bad = /(error|exception|traceback|fatal|panic|uncaught|failed)/i.test(l);
        const parts = l.split(/([\w./\\-]+\.(?:tsx?|jsx?|py|go|rs|java|rb):\d+(?::\d+)?)/g);
        return <div key={i} data-bad={bad || undefined}>{parts.map((p, k) => (k % 2 ? <mark key={k}>{p}</mark> : p))}
          {"\n"}</div>;
      })}
    </pre>
  );
}
export function TextViewer({ att, onClose }: { att: Att; onClose: () => void }) {
  return (
    <Dialog label={att.name} onClose={onClose} wide>
      {att.k === "error" ? <ErrView text={att.text} /> : <pre className="cs-trace" data-notr>{att.text}</pre>}
    </Dialog>
  );
}

/** Ô dán log lỗi / stack trace ngay trong ô soạn. */
export function ErrorBox({ onAdd, onClose }: { onAdd: (a: Att) => void; onClose: () => void }) {
  const [t, setT] = useState("");
  return (
    <div className="cs-errbox agy-sheet" data-testid="cs-error-box">
      <div className="cs-mgroup-h"><I.Alert size={13} /> {tr("Dán log lỗi / stack trace")}</div>
      <textarea autoFocus rows={6} className="agy-textarea cs-ta" aria-label={tr("Dán log lỗi / stack trace")}
        value={t} onChange={(e) => setT(e.target.value)}
        placeholder={"TypeError: Cannot read properties of undefined\n    at login (src/lib/auth.ts:12:18)"} />
      <div className="cs-row-btns">
        <button type="button" className="cs-chip" onClick={onClose}>{tr("Hủy")}</button>
        <button type="button" className="cs-chip" data-primary disabled={!t.trim()}
          onClick={() => { onAdd(errorAtt(t)); onClose(); }}>{tr("Đính kèm")}</button>
      </div>
    </div>
  );
}

/** Hộp thoại "Tải tệp lên": kéo thả hoặc chọn tệp, hay chọn một tệp để chuyển thành Markdown trước khi gửi. */
export function UploadDialog({ onClose, onFiles }: { onClose: () => void; onFiles: (f: File[]) => void }) {
  const pick = useRef<HTMLInputElement>(null), md = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(""), [step, setStep] = useState("");
  const [err, setErr] = useState("");
  // Đóng hộp thoại là thôi, không gửi tiếp cả trăm MB ở nền.
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const convert = async (f: File) => {
    const { signal } = stop.current = new AbortController();
    setErr(""); setBusy(f.name); setStep("");
    try {
      const { toMarkdown } = await import("../chunkup");
      const md = await toMarkdown(f, { signal, onProgress: (n, of) => setStep(sendText(n / of)),
        onWait: () => setStep(sendText("wait")), onReading: () => setStep("") });
      const out = f.name.replace(/\.[^.]+$/, "") + ".md";
      onFiles([new File([md], out, { type: "text/markdown" })]);
    } catch (e) {
      if (signal.aborted) return;
      console.warn("[code-space] chuyển tệp thành Markdown lỗi", e);
      setErr((e as Error).message);
    }
    setBusy("");
  };
  return (
    <Dialog label={tr("Tải lên hoặc thêm tệp")} onClose={onClose}>
      <div className="cs-drop-zone" data-over={over || undefined} data-testid="cs-upload-zone"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault(); e.stopPropagation(); setOver(false);
          const f = Array.from(e.dataTransfer.files);
          if (f.length) onFiles(f);
        }}>
        <b>{tr("Kéo tệp hoặc ảnh vào đây")}</b>
        <span className="cs-muted">{tr("Mọi loại tệp: tài liệu, hình ảnh, bảng tính, mã nguồn, .zip")}</span>
        <input ref={pick} type="file" multiple hidden onChange={(e) => {
          const f = Array.from(e.target.files ?? []); e.target.value = "";
          if (f.length) onFiles(f);
        }} />
        <input ref={md} type="file" hidden onChange={(e) => {
          const f = e.target.files?.[0]; e.target.value = "";
          if (f) void convert(f);
        }} />
        <div className="cs-row-btns">
          <button type="button" className="cs-chip" data-primary disabled={!!busy}
            onClick={() => pick.current?.click()}>
            {tr("Chọn tệp")}</button>
          <button type="button" className="cs-chip" disabled={!!busy} onClick={() => md.current?.click()}>
            {busy ? step || tf("Đang chuyển {name}…", { name: busy })
              : tr("Chọn tệp và chuyển thành markdown")}</button>
        </div>
        {err && <span role="alert" className="cs-muted">{err}</span>}
      </div>
    </Dialog>
  );
}
