"use client";
import "./styles/bugreport.css";

// Phần dùng chung của Báo lỗi (người gửi, ui/bugreportui.tsx) và hộp thư chủ sở hữu (ui/buginbox.tsx): nhãn trạng thái,
// lưới ảnh, khung xem ảnh cỡ thật, bảng thông tin kỹ thuật.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "./icons";
import { locale, tf, tr, trc } from "./i18n";
import { fmtSize } from "./fileicon";
import { desk } from "./desktop/bridge";
import {
  bugMarkdown, categoryName, severityName, statusName, TECH_KEYS, type BugCategory, type BugImage, type BugReport,
  type BugSeverity, type BugStatus, type BugTech,
} from "../shared/bugreport";

/** Ngày giờ ngắn theo ngôn ngữ giao diện ("2 thg 12, 14:05"). */
export const when = (t: number) => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit",
  minute: "2-digit" }).format(t);

// Nhãn theo ngôn ngữ giao diện (shared/bugreport.ts dịch theo ngữ cảnh "báo lỗi").
const tc = (x: string, c: string) => trc(x, c);
export const statusText = (s: BugStatus) => statusName(s, tc);
export const catText = (c: BugCategory) => categoryName(c, tc);
export const sevText = (s: BugSeverity) => severityName(s, tc);
/** Markdown theo ngôn ngữ giao diện (nút Sao chép Markdown). */
export const markdownOf = (r: BugReport) => bugMarkdown(r, location.origin, tc);

export function StatusPill({ s }: { s: BugStatus }) {
  return <span className={`br-pill st-${s}`}><i aria-hidden />{statusText(s)}</span>;
}

/** Lưới ảnh thu nhỏ; bấm một ảnh mở khung xem cỡ thật (có tải về). */
export function Gallery({ images, small }: { images: BugImage[]; small?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  if (!images.length) return null;
  return (
    <>
      <div className={`br-gal ${small ? "sm" : ""}`}>
        {images.map((im, i) => (
          <button key={im.id} type="button" className="br-thumb" onClick={() => setAt(i)}
            aria-label={tf("Xem ảnh {name}", { name: im.name })}>
            <img src={im.url} alt="" loading="lazy" decoding="async" />
          </button>
        ))}
      </div>
      {at !== null && <Lightbox images={images} at={at} setAt={setAt} />}
    </>
  );
}

/** Khung xem ảnh cỡ thật: ← → chuyển ảnh, Esc đóng (chỉ đóng khung này, Cài đặt vẫn mở), nút tải về và mở ảnh gốc
 *  (trên web). */
export function Lightbox({ images, at, setAt }: { images: BugImage[]; at: number; setAt: (n: number | null) => void }) {
  const im = images[at];
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); setAt(null); }
      else if (e.key === "ArrowRight" && images.length > 1) { e.preventDefault(); setAt((at + 1) % images.length); }
      else if (e.key === "ArrowLeft" && images.length > 1) {
        e.preventDefault(); setAt((at - 1 + images.length) % images.length);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [at, images.length, setAt]);
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  if (!im) return null;
  return createPortal(
    <div className="overlay br-lb-ov" onMouseDown={(e) => e.target === e.currentTarget && setAt(null)}>
      <div className="br-lb" role="dialog" aria-label={im.name}>
        <div className="br-lb-bar">
          <span className="br-lb-name" data-notr>{im.name}</span>
          <span className="br-lb-meta">
            {im.width && im.height ? `${im.width}×${im.height} · ` : ""}{fmtSize(im.bytes)}
            {images.length > 1 ? ` · ${at + 1}/${images.length}` : ""}
          </span>
          <a className="icon-btn" href={`${im.url}?dl=1`} download aria-label={tr("Tải ảnh về")}
            data-tip={tr("Tải ảnh về")}>
            <I.Download size={16} /></a>
          {/* Synchro Desktop mở liên kết target=_blank bằng trình duyệt của máy, nơi không có phiên đăng nhập nên ảnh
              trả 401. Khung này đã hiện ảnh cỡ thật và có nút tải về, nên trong app bỏ nút mở ảnh gốc. */}
          {!desk() && <a className="icon-btn" href={im.url} target="_blank" rel="noopener"
            aria-label={tr("Mở ảnh gốc")} data-tip={tr("Mở ảnh gốc")}><I.External size={16} /></a>}
          <button ref={close} type="button" className="icon-btn" onClick={() => setAt(null)} aria-label={tr("Đóng")}>
            <I.X size={16} /></button>
        </div>
        <div className="br-lb-stage" onMouseDown={(e) => e.target === e.currentTarget && setAt(null)}>
          {images.length > 1 && <button type="button" className="br-lb-nav prev"
            aria-label={trc("Ảnh trước", "xem ảnh")}
            onClick={() => setAt((at - 1 + images.length) % images.length)}><I.ChevronL size={18} /></button>}
          <img key={im.id} src={im.url} alt={im.name} />
          {images.length > 1 && <button type="button" className="br-lb-nav next" aria-label={trc("Ảnh sau", "xem ảnh")}
            onClick={() => setAt((at + 1) % images.length)}><I.ChevronR size={18} /></button>}
        </div>
      </div>
    </div>, document.body);
}

// Tên dòng thông tin kỹ thuật: chữ ngắn nên dịch theo ngữ cảnh.
function techLabel(k: string) {
  switch (k) {
    case "page": return trc("Trang", "thông tin kỹ thuật");
    case "desktop": return trc("Ứng dụng máy tính", "thông tin kỹ thuật");
    case "browser": return trc("Trình duyệt", "thông tin kỹ thuật");
    case "os": return trc("Hệ điều hành", "thông tin kỹ thuật");
    case "theme": return trc("Giao diện", "thông tin kỹ thuật");
    case "lang": return trc("Ngôn ngữ", "thông tin kỹ thuật");
    case "screen": return trc("Màn hình", "thông tin kỹ thuật");
    case "viewport": return trc("Cửa sổ", "thông tin kỹ thuật");
    case "time": return trc("Thời điểm", "thông tin kỹ thuật");
    case "zone": return trc("Múi giờ", "thông tin kỹ thuật");
    case "chat": return trc("Liên kết đoạn chat", "thông tin kỹ thuật");
    default: return trc("Bản build", "thông tin kỹ thuật");
  }
}

/** Bảng thông tin kỹ thuật: đúng những gì gửi đi (người dùng xem trước), hoặc đã nhận (chủ sở hữu). */
export function TechList({ t }: { t: BugTech }) {
  const rows = [...TECH_KEYS, "build" as const].filter((k) => t[k]);
  return (
    <div className="br-tech">
      <dl>
        {rows.map((k) => <div key={k}><dt>{techLabel(k)}</dt><dd data-notr>{t[k]}</dd></div>)}
      </dl>
      {!!t.errors?.length && (
        <>
          <div className="br-tech-h">{tf("Lỗi trình duyệt gần đây ({n})", { n: t.errors.length })}</div>
          <pre className="br-errs" data-notr>{t.errors.map((e) => `${e.at ? new Date(e.at).toLocaleTimeString(locale())
            : ""} ${e.where} — ${e.message}`).join("\n")}</pre>
        </>
      )}
    </div>
  );
}
