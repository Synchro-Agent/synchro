"use client";
// Trang xem một phiên Levitate được chia sẻ, và cũng là bản xem trước trong hộp thoại Chia sẻ phiên: hai nơi cùng một
// hình. Chỉ vẽ bản chụp máy chủ đã lọc (server/codeshare.ts), không gọi API nào của tài khoản. Phần này là mã của
// Synchro nên không nhập gì từ ui/codespace; dáng của Levitate nằm ở vài biến trong codeshareview.css.
import { type ReactNode, useEffect, useState } from "react";
import { ROLE_LABEL } from "../shared/orchestra";
import type { CodeSeg, ShareFile, ShareMsg, ShareSeg, ShareSnap, ShareStep } from "../shared/types/share";
import { locale, tf, tr, trc, useLangReady } from "./i18n";
import { PublicFrames, setD2Share } from "./artifactui";
import { LangSwitch } from "./langswitch";
import { Markdown } from "./md";
import "./styles/codeshareview.css";

const noop = () => {};
/** Icon nét mảnh 16px: tệp, lệnh, xong, chưa xong, mũi tên. */
const PATHS = {
  file: "M4 2.5h5l3 3v8H4zM9 2.5v3h3", run: "M3.5 5l3 3-3 3M8.5 11h4", done: "M3.5 8.5l3 3 6-7",
  todo: "M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3z", bad: "M4.5 4.5l7 7M11.5 4.5l-7 7", go: "M6 4l4 4-4 4",
  look: "M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 10l3 3", web: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM2.5 8h11",
};
const Ic = ({ k }: { k: keyof typeof PATHS }) => (
  <svg className="cv-ic" width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d={PATHS[k]} fill="none"
    stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const stepText = (s: ShareStep) => {
  const n = s.n ?? 1;
  return s.v === "read" ? tf("Đã đọc {n} tệp", { n }) : s.v === "edit" ? tf("Đã sửa {n} tệp", { n })
    : s.v === "find" ? tr("Đã tìm trong dự án") : s.v === "web" ? tr("Đã xem trên trình duyệt")
    : s.v === "more" ? tf("và {n} lệnh khác", { n }) : tf("Đã dùng {n} công cụ", { n });
};
const STEP_IC: Record<ShareStep["v"], keyof typeof PATHS> = {
  read: "file", edit: "file", run: "run", find: "look", web: "web", tool: "go", more: "go",
};

function Steps({ items }: { items: ShareStep[] }) {
  return (
    <ul className="cv-steps">{items.map((s, i) => (
      <li key={i} data-bad={s.bad || undefined}><Ic k={s.bad ? "bad" : STEP_IC[s.v]} />
        {s.v === "run" ? <code data-notr>{s.t}</code> : <span>{stepText(s)}</span>}
        {s.bad && <span className="cv-sr">{tr("Không thành công")}</span>}</li>
    ))}</ul>
  );
}
const Count = ({ f }: { f: { add: number; del: number } }) => (
  <span className="cv-count" data-notr>{!!f.add && <span>+{f.add}</span>}
    {!!f.del && <span data-del>−{f.del}</span>}</span>
);
const stateOf = (s: "new" | "gone" | "edit") => (s === "new" ? trc("tệp mới", "đưa lên web")
  : s === "gone" ? trc("đã xóa", "đưa lên web") : "");

function FileDiff({ f }: { f: ShareFile }) {
  const [open, setOpen] = useState(false);
  const has = !!f.hunks?.length;
  const note = f.hid ? tr("tệp riêng tư, không hiện nội dung") : stateOf(f.state);
  const head = (
    <><Ic k={has ? "go" : "file"} /><span className="cv-path" data-notr>{f.path}</span>
      {note && <span className="cv-mut">{note}</span>}<Count f={f} /></>
  );
  if (!has) return <div className="cv-file"><div className="cv-file-h">{head}</div></div>;
  return (
    <div className="cv-file" data-open={open || undefined}>
      <button type="button" className="cv-file-h" aria-expanded={open} onClick={() => setOpen(!open)}>{head}</button>
      {open && (
        <div className="cv-diff" data-notr>
          {f.hunks!.map((h, i) => (
            <pre key={i}><span className="cv-hunk">{h.head}{"\n"}</span>{h.lines.map((l, k) => (
              <span key={k} data-l={l[0] === "+" ? "add" : l[0] === "-" ? "del" : undefined}>{l || " "}{"\n"}</span>
            ))}</pre>
          ))}
          {!!f.left && <p className="cv-mut">{tf("còn {n} dòng", { n: f.left })}</p>}
        </div>
      )}
    </div>
  );
}
function Diff({ files }: { files: ShareFile[] }) {
  const [all, setAll] = useState(false);
  const sum = files.reduce((a, f) => ({ add: a.add + f.add, del: a.del + f.del }), { add: 0, del: 0 });
  const show = all ? files : files.slice(0, 8);
  return (
    <section className="cv-box" aria-label={tr("Tệp đã đổi")}>
      <header><span>{tf("{n} tệp đã đổi", { n: files.length })}</span><Count f={sum} /></header>
      {show.map((f) => <FileDiff key={f.path} f={f} />)}
      {files.length > show.length && <button type="button" className="cv-more" onClick={() => setAll(true)}>
        {tf("Hiện thêm {n} tệp", { n: files.length - show.length })}</button>}
    </section>
  );
}
function Plan({ s }: { s: Extract<CodeSeg, { k: "plan" }> }) {
  const [open, setOpen] = useState(false);
  const done = s.items.filter((x) => x.done).length;
  return (
    <section className="cv-box">
      <button type="button" className="cv-file-h" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ic k="go" /><span className="cv-path">{tf("{done}/{total} việc đã xong", { done, total: s.items.length })}
        </span></button>
      {open && <ul className="cv-list">{s.items.map((x, i) => <li key={i} data-notr>
        <Ic k={x.done ? "done" : "todo"} />{x.t}</li>)}</ul>}
    </section>
  );
}
function Team({ s }: { s: Extract<CodeSeg, { k: "team" }> }) {
  return (
    <section className="cv-box" aria-label={tr("Nhóm đã làm")}>
      <header><span>{tf("Nhóm {n} thành viên", { n: s.members.length })}</span></header>
      <p className="cv-team">{s.members.map((m, i) => (
        <span key={i}><span data-notr>{m.name}</span> <span className="cv-mut">
          {tr(ROLE_LABEL[m.role as keyof typeof ROLE_LABEL] ?? "")}</span></span>
      ))}</p>
      <ul className="cv-list">{s.tasks.map((t, i) => <li key={i} data-notr><Ic k={t.ok ? "done" : "bad"} />
        <span>{t.t} <span className="cv-mut">{t.name}</span></span></li>)}</ul>
    </section>
  );
}
function Seg({ s }: { s: ShareSeg }): ReactNode {
  switch (s.k) {
    case "text": return <div className="ai-msg cv-md"><Markdown text={s.t} say={noop} viz /></div>;
    case "steps": return <Steps items={s.items} />;
    case "plan": return <Plan s={s} />;
    case "team": return <Team s={s} />;
    case "diff": return <Diff files={s.files} />;
    case "steer": return <div className="cv-user" data-notr>{s.t}</div>;
    case "ask": return (
      <section className="cv-box cv-ask"><p data-notr>{s.q}</p>
        <p className="cv-ans">{s.a.length ? <span data-notr>{s.a.join(", ")}</span> : tr("Đã bỏ qua")}</p></section>
    );
    case "file": return (
      <details className="cv-box"><summary><Ic k="go" /><span data-notr>{s.name}</span></summary>
        <pre className="cv-att" data-notr>{s.t}</pre></details>
    );
     
    case "img": return <img className="cv-img" src={s.src} alt={s.name} />;
    // Loại của bản chụp mới hơn trang đang mở: bỏ qua.
    default: return null;
  }
}
function Message({ m }: { m: ShareMsg }) {
  if (m.r === "u") {
    return (
      <section className="cv-u" aria-label={tr("Người dùng")}>
        {m.segs.map((s, i) => (s.k === "text" ? <div key={i} className="cv-user" data-notr>{s.t}</div>
          : <Seg key={i} s={s} />))}
        {!!m.files && <p className="cv-mut">{tf("{n} tệp gửi kèm không có trong bản này", { n: m.files })}</p>}
      </section>
    );
  }
  return <section className="cv-a" aria-label="Levitate">{m.segs.map((s, i) => <Seg key={i} s={s} />)}</section>;
}

/** Hội thoại, dùng cho cả trang công khai và bản xem trước. */
export function CodeShareBody({ snap }: { snap: ShareSnap }) {
  return <div className="cv-thread">{snap.msgs.map((m, i) => <Message key={i} m={m} />)}</div>;
}

export function CodeShareView({ snap, at, token }: { snap: ShareSnap; at: number; token: string }) {
  // Trước khi sơ đồ D2 bên dưới gọi api/d2 (hiệu ứng của con chạy trước của cha).
  setD2Share(token);
  // Ngày giờ và ngôn ngữ phụ thuộc trình duyệt: dựng sau khi gắn để không lệch với bản của máy chủ.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  useLangReady();
  return (
    <main className="cv-page cv">
      <header className="cv-top"><span className="cv-name">Levitate</span><LangSwitch inline /></header>
      <h1 data-notr>{snap.title}</h1>
      {ready && (
        <PublicFrames.Provider value={true}>
          <p className="cv-at">{tf("Bản chụp lúc {when}, chỉ để đọc", {
            when: new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" }) })}</p>
          <CodeShareBody snap={snap} />
          <footer className="cv-foot">
            <span>{tr("Nội dung do người chia sẻ chọn đăng và có thể chứa lỗi của AI.")}</span>
            <Report token={token} />
          </footer>
        </PublicFrames.Provider>
      )}
    </main>
  );
}
function Report({ token }: { token: string }) {
  const [st, setSt] = useState<"" | "form" | "busy" | "sent" | "err">("");
  const [why, setWhy] = useState("");
  const send = async () => {
    setSt("busy");
    const r = await fetch("/api/share/report", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, reason: why }) }).catch(() => null);
    setSt(r?.ok ? "sent" : "err");
  };
  if (st === "sent") return <span role="status">{tr("Đã gửi báo cáo. Cảm ơn bạn.")}</span>;
  if (!st) return <button type="button" className="cv-link" onClick={() => setSt("form")}>{trc("Báo cáo", "đưa lên web")}</button>;
  return (
    <form className="cv-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <input maxLength={1000} value={why} onChange={(e) => setWhy(e.target.value)}
        placeholder={tr("Nội dung này có vấn đề gì?")} aria-label={tr("Nội dung này có vấn đề gì?")} />
      <button className="cv-link" disabled={st === "busy"}>{tr("Gửi báo cáo")}</button>
      {st === "err" && <span role="alert">{tr("Chưa gửi được, hãy thử lại sau ít phút.")}</span>}
    </form>
  );
}
