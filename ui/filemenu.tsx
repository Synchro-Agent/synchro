"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "./icons";
import { Markdown } from "./md";

import { docText, getBlob, getStatus, hasBlob } from "./filestate";
import { sameFile } from "./fileicon";
import { locale } from "./i18n";
import { copySay } from "./copytext";
import { lazyView, ViewLoading } from "./lazy";
export { saveBlob, saveDoc, fileContext } from "./filestate";

function NoText({ name, b }: { name: string; b?: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => { if (b && b.type.startsWith("image/")) { const u = URL.createObjectURL(b); setUrl(u); return () => URL.revokeObjectURL(u); } }, [b]);
  if (url) return <img src={url} alt={name} style={{ maxWidth: "100%", borderRadius: "var(--r-plate)" }} />;
  return <p className="muted" style={{ margin: 0 }}>Không có bản xem trước cho loại tệp này. Dùng “Tải về” để mở tệp gốc.</p>;
}

const SentFile = lazyView(() => import("./filepreview").then((m) => m.SentFile));
// Các loại dựng được nguyên trang từ tệp gốc (officeview.ts); danh sách ở đây để không tải phần dựng khi chưa mở tệp.
const PAGED = /\.(pdf|docx|xlsx|xlsm|csv|tsv|pptx)$/i;
/** Phần chữ của tệp trên máy chủ; ném lỗi kèm lý do để hiện cho người dùng. */
async function textOf(fid: string): Promise<string> {
  const r = await fetch(`/api/files/mine?text=${encodeURIComponent(fid)}`)
    .catch(() => { throw new Error("Chưa đọc được nội dung tệp. Kiểm tra kết nối mạng rồi mở lại."); });
  const j = await r.json().catch(() => null) as { text?: string; error?: string } | null;
  if (!r.ok || typeof j?.text !== "string") throw new Error(j?.error ?? "Chưa đọc được nội dung tệp. Hãy mở lại.");
  return j.text;
}
// fid: mã tệp trên máy chủ (tin đã gửi): sau khi tải lại trang máy không còn tệp gốc, xem và tải về theo mã này.
type Target = { name: string; text: string; fid?: string; x: number; y: number } | null;

export function useFileMenu(say: (m: string) => void) {
  const [t, setT] = useState<Target>(null);
  const [view, setView] = useState<{ name: string; text: string; fid?: string } | null>(null);
  const [raw, setRaw] = useState(false);
  // Chữ của tệp chỉ còn trong bộ nhớ tới khi tải lại trang; sau đó lấy lại từ máy chủ theo mã tệp.
  const [far, setFar] = useState<{ fid: string; text?: string; err?: string } | null>(null);
  const want = view && !view.text ? view.fid : undefined;
  useEffect(() => {
    if (!want) return;
    let live = true;
    setFar({ fid: want });
    textOf(want).then((text) => { if (live) setFar({ fid: want, text }); },
      (e: Error) => { if (live) setFar({ fid: want, err: e.message }); });
    return () => { live = false; };
  }, [want]);
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    if (!t) return;
    const close = () => setT(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc); window.addEventListener("blur", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); window.removeEventListener("blur", close); };
  }, [t]);
  useEffect(() => {
    if (!view && !img) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setView(null); setImg(null); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [view, img]);
  const open = (e: React.MouseEvent, name: string, text?: string, fid?: string) => {
    const own = sameFile(name, fid);
    const tx = text ?? (own ? docText(name) : undefined) ?? "";
    if (!tx && !(own && hasBlob(name)) && !fid) return;
    e.preventDefault(); e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 210), y = Math.min(e.clientY, window.innerHeight - 140);
    setT({ name, text: tx, fid, x, y });
  };
  /** Bấm vào thẻ tệp như Claude: ảnh mở khung xem lớn, tệp khác mở bản xem trước nội dung. */
  const show = (name: string, fid?: string, text?: string) => {
    const own = sameFile(name, fid), st = own ? getStatus(name) : undefined, b = own ? getBlob(name) : undefined;
    if (st?.thumb && !st.pdf && !st.folder) { setImg(st.thumb); return; }
    if (b && b.type.startsWith("image/")) { setImg(URL.createObjectURL(b)); return; }
    if (fid && /\.(png|jpe?g|gif|webp)$/i.test(name)) { setImg(`/api/files/thumb?id=${fid}`); return; }
    setView({ name, text: (own ? docText(name) : undefined) ?? text ?? "", fid }); setRaw(false);
  };
  // Tệp gốc còn trong máy thì lấy ở máy; không thì lấy bản gốc trên máy chủ theo mã tệp; chỉ khi không có cả hai mới
  // tải phần chữ đã đọc được.
  const download = (n: string, tx: string, fid?: string) => {
    const b = sameFile(n, fid) ? getBlob(n) : undefined, a = document.createElement("a");
    a.download = n;
    if (!b && fid) { a.href = `/api/files/mine?download=${encodeURIComponent(fid)}`; a.click(); return; }
    const u = URL.createObjectURL(b ?? new Blob([tx], { type: "text/plain" }));
    a.href = u; a.click(); URL.revokeObjectURL(u);
  };
  const copyFar = async (fid?: string) => {
    let tx = "";
    try { if (fid) tx = await textOf(fid); } catch (e) { return say((e as Error).message); }
    if (!tx.trim()) return say("Tệp này không có nội dung văn bản để sao chép");
    void copySay(tx, say, "Đã sao chép nội dung");
  };
  const got = far && far.fid === want ? far : null, text = view ? view.text || got?.text || "" : "";
  const viewBlob = view && sameFile(view.name, view.fid) ? getBlob(view.name) : undefined;
  const node = typeof document === "undefined" ? null : createPortal(
    <>
      {t && (
        <div className="menu fm-menu" style={{ position: "fixed", left: t.x, top: t.y, width: 200, zIndex: "calc(var(--z-full) + 200)" }} onMouseDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
          <button className="menu-item" onClick={() => {
            setView({ name: t.name, text: t.text, fid: t.fid }); setRaw(false); setT(null);
          }}><I.Eye />Xem trước</button>
          <button className="menu-item" onClick={() => { download(t.name, t.text, t.fid); setT(null); }}>
            <I.Download />Tải về</button>
          <button className="menu-item" onClick={() => { if (!t.text) { void copyFar(t.fid); setT(null); return; } void copySay(t.text, say, "Đã sao chép nội dung"); setT(null); }}><I.Copy />Sao chép nội dung</button>
        </div>
      )}
      {img && (
        <div className="overlay ft-lightbox" onMouseDown={(e) => e.target === e.currentTarget && setImg(null)}>
          {/* Cơ chế hộp thoại chung (a11y.ts) cần một phần tử mang vai trò dialog; display:contents để không đổi bố cục ảnh. */}
          <div role="dialog" aria-modal="true" aria-label="Xem ảnh" style={{ display: "contents" }}>
            <img src={img} alt="Ảnh đang xem" />
            <button className="icon-btn" onClick={() => setImg(null)} aria-label="Đóng"><I.X size={16} /></button>
          </div>
        </div>
      )}
      {view && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setView(null)}>
          <div className="modal upl wide">
            <div className="upl-h"><span>{view.name}</span><span className="upl-beta">Xem trước</span><button className="icon-btn" onClick={() => setView(null)} aria-label="Đóng"><I.X size={16} /></button></div>
            <div className="upl-res">
              <div className="upl-bar">
                <div className="seg"><button className={!raw ? "on" : ""} onClick={() => setRaw(false)}>Xem</button><button className={raw ? "on" : ""} onClick={() => setRaw(true)}>Mã nguồn</button></div>
                <span className="upl-meta">
                  {text ? <>{text.length.toLocaleString(locale())} ký tự</> : null}
                </span>
                {(text || view.fid || viewBlob) && (
                  <button className="icon-btn" aria-label="Tải về" data-tip="Tải về"
                    onClick={() => download(view.name, text, view.fid)}><I.Download size={16} /></button>
                )}
              </div>
              {!raw && PAGED.test(view.name) && (viewBlob || view.fid)
                ? <div className="upl-doc" style={{ padding: 0 }}>
                  <SentFile key={view.fid ?? view.name} name={view.name} blob={viewBlob} fid={view.fid} /></div>
                : <div className="upl-doc">{text
                  ? raw || !/\.(md|markdown)$/i.test(view.name) ? <pre data-notr>{text}</pre>
                    : <Markdown text={text} say={say} />
                  : want && !got?.err && got?.text === undefined ? <ViewLoading />
                    : got?.err ? <p className="muted" role="alert" style={{ margin: 0 }}>{got.err}</p>
                      : <NoText name={view.name} b={viewBlob} />}</div>}
            </div>
          </div>
        </div>
      )}
    </>, document.body);
  return { open, show, node };
}
