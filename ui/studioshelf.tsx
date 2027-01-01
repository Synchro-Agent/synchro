"use client";
import "./styles/skills.css";
// Skill của từng mục Tài liệu, Trình bày, Thiết kế: xem, tìm, thêm, bỏ. Mở từ Kho kỹ năng, nơi người dùng quản lý skill.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "./icons";
import { tr } from "./i18n";
import { fmtCount, useStudios } from "./studios";
import { Spinner } from "./spinner";

type Studio = "docs" | "slides" | "design";
type Lib = { name: string; skills: number; autoTotal?: number };
const NAME: Record<Studio, () => string> = { docs: () => tr("Tài liệu"), slides: () => tr("Trình bày"), design: () => tr("Thiết kế") };
const ALL = Object.keys(NAME) as Studio[];
// Nói rõ số đếm gồm cả skill tự nhận diện, không để người xem tưởng đó là thư viện chọn lọc.
const countText = (l: Lib) => (l.autoTotal ? `${fmtCount(l.skills)} skill, gồm ${fmtCount(l.autoTotal)} skill Synchro tự nhận diện` : `${fmtCount(l.skills)} skill`);

// Danh sách skill của một mục: tìm kiếm và tải theo trang ở máy chủ, không dựng hàng nghìn dòng trong trình duyệt.
type Row = { name: string; description: string };
// Sửa cho riêng mình: máy chủ lưu theo từng người, không đổi nhãn chung của thư viện.
const setOverride = (studio: string, name: string, on: boolean | null) => fetch("/api/plugins/studio", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ studio, name, on }) }).then((r) => r.ok);
function Shelf({ studio, name, lib, onClose }: { studio: Studio; name: string; lib?: Lib; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [matched, setMatched] = useState(0);
  const [busy, setBusy] = useState(true);
  const seq = useRef(0);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState<Row[]>([]);
  // Hoàn tác được ngay tại chỗ: dòng vừa bỏ hay vừa thêm vẫn ở đó cho tới lần tải sau.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const flip = (name: string, on: boolean, undo: boolean) => { void setOverride(studio, name, undo ? null : on).then((ok) => { if (ok) setChanged((c) => { const n = { ...c }; if (undo) delete n[name]; else n[name] = on; return n; }); else setFailed(true); }); };
  const load = (query: string, offset: number) => {
    const id = ++seq.current;
    setBusy(true);
    setFailed(false);
    fetch(`/api/plugins?view=studio&studio=${studio}&q=${encodeURIComponent(query)}&offset=${offset}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((j: { matched: number; skills: Row[]; more?: Row[] }) => {
      if (id !== seq.current) return;
      if (!offset) setMore(j.more ?? []);
      setMatched(j.matched ?? 0);
      setRows((old) => (offset ? [...old, ...(j.skills ?? [])] : j.skills ?? []));
    }).catch(() => { if (id === seq.current) { if (!offset) setRows([]); setFailed(true); } }).finally(() => { if (id === seq.current) setBusy(false); });
  };
  useEffect(() => { const t = setTimeout(() => load(q.trim(), 0), q ? 200 : 0); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="overlay" style={{ zIndex: "var(--z-overlay)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal pl-modal st-shelf" role="dialog" aria-modal="true" aria-labelledby="st-shelf-h">
        <button className="icon-btn" style={{ position: "absolute", top: 12, right: 12 }} onClick={onClose} aria-label="Đóng"><I.X size={16} /></button>
        <h2 id="st-shelf-h">{name}</h2>
        <p className="d" data-notr>{lib ? tr(countText(lib)) : ""}</p>
        <p className="d">Số này gồm cả skill Synchro tự nhận diện trong các thư viện đã cài: skill của bạn, thư viện chọn lọc và danh mục skill của Claude.</p>
        <input className="field st-shelf-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm skill" aria-label="Tìm skill" autoFocus />
        <div className="st-shelf-list">
          {rows.map((r) => <div key={r.name} className={`st-shelf-row${changed[r.name] === false ? " off" : ""}`}><div className="st-shelf-t"><b data-notr>{r.name}</b><span data-notr>{r.description}</span></div>
            {changed[r.name] === false ? <button className="lnk" onClick={() => flip(r.name, false, true)}>Hoàn tác</button> : <button className="lnk" onClick={() => flip(r.name, false, false)}>Bỏ khỏi mục này</button>}</div>)}
          {more.length > 0 && <div className="st-shelf-sub">Có trong thư viện đã cài, chưa ở mục này</div>}
          {more.map((r) => <div key={r.name} className="st-shelf-row"><div className="st-shelf-t"><b data-notr>{r.name}</b><span data-notr>{r.description}</span></div>
            {changed[r.name] === true ? <button className="lnk" onClick={() => flip(r.name, true, true)}>Hoàn tác</button> : <button className="lnk" onClick={() => flip(r.name, true, false)}>Thêm vào mục này</button>}</div>)}
          {/* Lỗi tải không được trông như mục này không có skill nào. */}
          {!busy && failed && <div className="st-shelf-empty">Chưa tải được danh sách. <button className="lnk" onClick={() => load(q.trim(), rows.length)}>Thử lại</button></div>}
          {!busy && !failed && !rows.length && !more.length && <div className="st-shelf-empty">Không có skill nào khớp</div>}
          {rows.length < matched
            && <button className="btn st-shelf-more" disabled={busy} onClick={() => load(q.trim(), rows.length)}>{busy
            ? <Spinner className="art-spin sm" /> : null}Xem thêm</button>}
        </div>
      </div>
    </div>
  );
}

/** Hàng nút mở danh sách của các mục. only: những mục mà thư viện đang xem có góp skill; trống thì hiện cả ba. */
export function StudioShelves({ only = [], wait }: { only?: Studio[]; wait?: boolean }) {
  const libs = useStudios();
  const [open, setOpen] = useState<Studio | null>(null);
  const show = only.length ? ALL.filter((k) => only.includes(k)) : ALL;
  return (
    <div className="pl-row pl-row-sel">
      <div><b>{tr("Skill của từng mục")}</b><span>{tr("Xem, tìm, thêm hoặc bỏ skill mà Synchro dùng khi bạn tạo tài liệu, trang trình bày, thiết kế. Chỉ đổi cho riêng bạn.")}</span></div>
      <span className="st-shelves">{!wait && show.map((k) => <button key={k} className="btn sm" onClick={() => setOpen(k)}>
        {NAME[k]()}{libs[k] && <i data-notr>{fmtCount(libs[k]!.skills)}</i>}</button>)}</span>
      {/* Gắn vào <body>: nằm trong hộp chi tiết thì nó canh theo hộp đó, lệch khỏi giữa màn hình. */}
      {open && createPortal(<Shelf studio={open} name={NAME[open]()} lib={libs[open]} onClose={() => setOpen(null)} />, document.body)}
    </div>
  );
}
