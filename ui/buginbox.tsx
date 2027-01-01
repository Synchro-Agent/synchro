"use client";
import "./styles/bugreport.css";

// Cài đặt → Hộp thư báo lỗi (chỉ chủ sở hữu): hộp thư báo lỗi người dùng gửi. Lọc theo trạng thái / loại / mức độ, tìm
// theo chữ; mở một báo lỗi để xem đủ nội dung, ảnh cỡ thật, tải từng ảnh hay cả gói ZIP, sao chép Markdown, đổi trạng
// thái, trả lời người gửi, xóa. Mọi quyền vẫn kiểm tra lại ở /api/bug-reports.
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "./icons";
import { useApp } from "./store";
import { useTextDraft } from "./formdraft";
import { tf, tr, trc } from "./i18n";
import { call } from "./adminui";
import { Dropdown } from "./listbox";
import { fmtSize } from "./fileicon";
import { BUGS_CHANGED } from "./bugnav";
import { catText, Gallery, markdownOf, sevText, StatusPill, statusText, TechList, when } from "./bugview";
import { SettingsSkeleton } from "./skeleton";
import { useFitPlaceholder } from "./phfit";
import { Spinner } from "./spinner";
import {
  BUG_CATEGORIES, BUG_LIMITS, BUG_SEVERITIES, BUG_STATUSES, type BugReport, type BugStatus,
} from "../shared/bugreport";

type Row = BugReport & { imageCount: number };
type Page = {
  reports: Row[]; total: number; page: number; per: number; counts: Record<BugStatus, number>; unread: number;
};
const changed = () => window.dispatchEvent(new Event(BUGS_CHANGED));

/** Thành phần riêng để chữ gợi ý đo được ô ngay khi ô hiện ra (hộp thư chờ tải xong mới có ô này). */
function Find({ q, setQ }: { q: string; setQ: (q: string) => void }) {
  const box = useRef<HTMLInputElement>(null);
  const ph = useFitPlaceholder(box, ["Tìm theo tiêu đề, nội dung, người gửi", "Tìm báo lỗi"]);
  return <div className="s-search"><I.Search size={16} /><input ref={box} value={q}
    onChange={(e) => setQ(e.target.value)} placeholder={tr(ph)} aria-label={tr("Tìm báo lỗi")} /></div>;
}

export function BugInbox() {
  const [status, setStatus] = useState<BugStatus | "">("");
  const [cat, setCat] = useState(""), [sev, setSev] = useState("");
  const [q, setQ] = useState(""), [qq, setQq] = useState("");
  const [data, setData] = useState<Page | null>(null);
  const [err, setErr] = useState("");
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Gõ tìm: hỏi máy chủ sau khi ngừng gõ một nhịp, không hỏi theo từng phím.
  useEffect(() => { const t = setTimeout(() => setQq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const seq = useRef(0);
  const load = useCallback(async (page = 0) => {
    const n = ++seq.current;
    const p = new URLSearchParams({ status, category: cat, severity: sev, q: qq, page: String(page) });
    try {
      const j = await call<Page>("GET", `/api/bug-reports?${p}`);
      // Câu trả lời của lần lọc cũ về muộn: bỏ, không đè kết quả mới.
      if (n !== seq.current) return;
      setData((d) => (page && d ? { ...j, reports: [...d.reports, ...j.reports] } : j));
      setErr("");
    } catch (e) { if (n === seq.current) setErr((e as Error).message); }
  }, [status, cat, sev, qq]);
  useEffect(() => { void load(0); }, [load]);
  useEffect(() => {
    const h = () => void load(0);
    window.addEventListener(BUGS_CHANGED, h);
    return () => window.removeEventListener(BUGS_CHANGED, h);
  }, [load]);

  if (open) return <Detail id={open} back={() => setOpen(null)} />;
  if (!data && !err) return <SettingsSkeleton />;
  const all = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;
  const filtered = !!(status || cat || sev || qq);
  return (
    <div className="br bi">
      <p className="br-intro">Báo lỗi người dùng gửi từ Cài đặt → Báo lỗi. Mở một báo lỗi để xem ảnh, tải về, trả lời
        người gửi hoặc đổi trạng thái.</p>
      <div className="br-chips bi-tabs" role="tablist" aria-label={trc("Trạng thái", "báo lỗi")}>
        <button type="button" role="tab" aria-selected={!status} className={!status ? "on" : ""}
          onClick={() => setStatus("")}>{tr("Tất cả")}<i>{all}</i></button>
        {BUG_STATUSES.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={status === s} className={status === s ? "on" : ""}
            onClick={() => setStatus(s)}>{statusText(s)}<i>{data?.counts[s] ?? 0}</i></button>
        ))}
      </div>
      <div className="bi-bar">
        <Find q={q} setQ={setQ} />
        <Dropdown size="sm" minWidth={150} value={cat} onChange={setCat} label={trc("Loại lỗi", "báo lỗi")}
          options={[["", trc("Mọi loại", "báo lỗi")] as const,
            ...BUG_CATEGORIES.map((c) => [c, catText(c)] as const)]} />
        <Dropdown size="sm" minWidth={150} value={sev} onChange={setSev} label={trc("Mức độ", "báo lỗi")}
          options={[["", tr("Mọi mức độ")] as const, ...BUG_SEVERITIES.map((s) => [s, sevText(s)] as const)]} />
      </div>
      {err && <p className="br-err" role="alert">{tr(err)}</p>}
      {data && !data.reports.length && (
        <div className="br-empty bi-empty">
          {filtered ? <I.Search size={20} /> : <I.CheckCircle size={22} />}
          <span>{filtered ? "Không có báo lỗi nào khớp bộ lọc."
            : "Chưa có báo lỗi nào. Khi người dùng gửi, báo lỗi sẽ hiện ở đây."}</span>
        </div>
      )}
      {data && data.reports.length > 0 && (
        <ul className="bi-list">
          {data.reports.map((r) => (
            <li key={r.id}>
              <button type="button" className={`bi-row ${r.unread ? "unread" : ""}`} onClick={() => setOpen(r.id)}>
                <span className="bi-dot" aria-label={r.unread ? trc("Chưa đọc", "báo lỗi") : undefined} />
                <span className="bi-main">
                  <span className="bi-t" data-notr>{r.title}</span>
                  <span className="bi-m"><span data-notr>{r.reporter?.name || r.reporter?.email}</span>
                    {` · ${when(r.createdAt)} · ${catText(r.category)} · ${sevText(r.severity)}`}</span>
                </span>
                {r.imageCount > 0 && <span className="bi-imgs" aria-label={tf("{n} ảnh", { n: r.imageCount })}>
                  <I.Image size={16} />{r.imageCount}</span>}
                <StatusPill s={r.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && data.reports.length < data.total && (
        <button type="button" className="btn bi-more" disabled={more} onClick={async () => {
          setMore(true); await load(data.page + 1); setMore(false);
        }}>
          {more ? <Spinner className="br-spin" /> : null}
          {tf("Xem thêm ({n})", { n: data.total - data.reports.length })}
        </button>
      )}
    </div>
  );
}

function Detail({ id, back }: { id: string; back: () => void }) {
  const app = useApp();
  const [r, setR] = useState<BugReport | null>(null);
  const [err, setErr] = useState("");
  const [reply, setReply, dropReply] = useTextDraft(`bug-reply:${id}`, r?.reply ?? "");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let off = false;
    call<{ report: BugReport }>("GET", `/api/bug-reports/${id}`).then(async ({ report }) => {
      if (off) return;
      setR(report);
      if (report.unread) {
        await call("PATCH", `/api/bug-reports/${id}`, { seen: true });
        changed();
      }
    }).catch((e: Error) => { if (!off) setErr(e.message); });
    return () => { off = true; };
  }, [id]);
  const patch = async (b: Record<string, unknown>, what: string) => {
    setBusy(what);
    try {
      const { report } = await call<{ report: BugReport }>("PATCH", `/api/bug-reports/${id}`, b);
      setR(report); changed();
      return report;
    } catch (e) { app.say(tr((e as Error).message)); return null; } finally { setBusy(""); }
  };
  const copy = async () => {
    if (!r) return;
    try {
      await navigator.clipboard.writeText(markdownOf(r));
      app.say(tr("Đã sao chép Markdown"));
    } catch (e) {
      console.warn("[bug-reports] sao chép", e);
      app.say(tr("Trình duyệt không cho sao chép. Hãy thử lại."));
    }
  };
  const del = () => app.confirm(tr("Xóa báo lỗi này?"),
    tr("Báo lỗi và mọi ảnh đính kèm sẽ bị xóa hẳn. Không hoàn tác được."), tr("Xóa"), async () => {
      try {
        await call("DELETE", `/api/bug-reports/${id}`);
        changed(); app.say(tr("Đã xóa báo lỗi")); back();
      } catch (e) { app.say(tr((e as Error).message)); }
    });

  return (
    <div className="br bi-d">
      <button type="button" className="bi-back" onClick={back}><I.ChevronL size={14} />Tất cả báo lỗi</button>
      {err && <p className="br-err" role="alert">{tr(err)}</p>}
      {!r && !err && <SettingsSkeleton />}
      {r && (
        <>
          <div className="bi-head">
            <h3 data-notr>{r.title}</h3>
            <div className="bi-who">
              <span data-notr>{r.reporter?.name}</span>
              {r.reporter?.email && <span className="bi-mail" data-notr>{r.reporter.email}</span>}
              <span>{when(r.createdAt)}</span>
            </div>
            <div className="bi-tags">
              <span className="br-tag">{catText(r.category)}</span>
              <span className={`br-tag sev-${r.severity}`}>{sevText(r.severity)}</span>
            </div>
          </div>
          <div className="bi-acts">
            <Dropdown size="sm" minWidth={140} value={r.status} label={trc("Trạng thái", "báo lỗi")}
              onChange={(s) => void patch({ status: s }, "status")}
              options={BUG_STATUSES.map((s) => [s, statusText(s)] as const)} />
            <button type="button" className="btn sm" onClick={() => void copy()}>
              <I.Copy size={16} />Sao chép Markdown</button>
            <a className="btn sm" href={`/api/bug-reports/${id}/zip`} download>
              <I.Download size={16} />Tải tất cả (.zip)</a>
            <button type="button" className="btn sm" disabled={!!busy} onClick={async () => {
              if (await patch({ seen: false }, "unread")) { app.say(tr("Đã đánh dấu chưa đọc")); back(); }
            }}><I.Eye size={16} />Đánh dấu chưa đọc</button>
            <button type="button" className="btn sm bi-del" onClick={del}><I.Trash size={16} />Xóa</button>
          </div>

          <div className="br-sub">Chuyện gì đã xảy ra</div>
          <p className="br-body" data-notr>{r.body}</p>
          {r.steps && <><div className="br-sub">Các bước để gặp lại lỗi</div>
            <p className="br-body" data-notr>{r.steps}</p></>}
          {r.expected && <><div className="br-sub">Điều người gửi mong đợi</div>
            <p className="br-body" data-notr>{r.expected}</p></>}

          {r.images.length > 0 && (
            <>
              <div className="br-sub">{tf("Ảnh chụp màn hình ({n})", { n: r.images.length })}</div>
              <Gallery images={r.images} />
              <ul className="bi-files">
                {r.images.map((im) => (
                  <li key={im.id}>
                    <span className="bi-fn" data-notr>{im.name}</span>
                    <span className="bi-fm">
                      {im.width && im.height ? `${im.width}×${im.height} · ` : ""}{fmtSize(im.bytes)}</span>
                    <a className="lnk" href={`${im.url}?dl=1`} download>Tải về</a>
                  </li>
                ))}
              </ul>
            </>
          )}

          {r.tech && <><div className="br-sub">Thông tin kỹ thuật</div><TechList t={r.tech} /></>}
          {!r.tech && <p className="br-wait">Người gửi không đính kèm thông tin kỹ thuật.</p>}

          <div className="br-sub">Trả lời người gửi</div>
          <textarea className="textarea br-ta" value={reply} maxLength={BUG_LIMITS.replyMax} rows={3}
            aria-label={tr("Trả lời người gửi")} placeholder={tr("Ví dụ: Cảm ơn bạn, lỗi đã được sửa ở bản mới.")}
            onChange={(e) => setReply(e.target.value)} />
          <div className="br-foot">
            <button type="button" className="btn dark" disabled={!!busy || reply.trim() === r.reply.trim()}
              onClick={async () => {
                if (await patch({ reply }, "reply")) { dropReply(); app.say(tr("Đã gửi trả lời")); }
              }}>
              {busy === "reply" ? <><Spinner className="br-spin" />Đang gửi…</>
                : r.reply ? "Cập nhật trả lời" : "Gửi trả lời"}
            </button>
            <span className="br-left">{r.replyAt ? tf("Đã trả lời {at}", { at: when(r.replyAt) })
              : tr("Người gửi thấy trả lời trong Cài đặt → Báo lỗi và nhận một thông báo.")}</span>
          </div>
        </>
      )}
    </div>
  );
}
