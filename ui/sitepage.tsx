"use client";
// Trang công khai của một sản phẩm đưa lên web từ Levitate (/apps/<id>): khung cô lập chiếm hết màn hình, một dải mỏng
// nói rõ ai làm và cho báo cáo. Người xem có thể chưa đăng nhập: không gọi API nào của tài khoản, không AI, không kho
// dữ liệu chung. Khung không có allow-same-origin nên mã trong đó không đụng được Synchro (thêm CSP sandbox ở từng
// tệp).
import { useState } from "react";
import { tr, trc, useLangReady } from "./i18n";
import "./styles/sitepage.css";

export const SITE_SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox"
  + " allow-downloads";

export function SitePage({ id, title, src, mine }: { id: string; title: string; src: string; mine: boolean }) {
  useLangReady();
  return (
    <main className="site-page">
      <iframe className="site-frame" src={src} sandbox={SITE_SANDBOX} referrerPolicy="no-referrer" title={title}
        allow="fullscreen; autoplay" />
      <footer className="site-line">
        <b data-notr>{title}</b>
        <span className="site-by">{tr("Trang do người dùng Synchro tạo")}</span>
        {mine ? null : <Report id={id} />}
      </footer>
    </main>
  );
}

function Report({ id }: { id: string }) {
  const [st, setSt] = useState<"" | "form" | "busy" | "sent" | "err">("");
  const [why, setWhy] = useState("");
  const send = async () => {
    setSt("busy");
    const r = await fetch("/api/share/report", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ app: id, reason: why }) }).catch(() => null);
    setSt(r?.ok ? "sent" : "err");
  };
  if (st === "sent") return <span role="status">{tr("Đã gửi báo cáo. Cảm ơn bạn.")}</span>;
  if (!st) return <button className="site-report" onClick={() => setSt("form")}>{trc("Báo cáo", "đưa lên web")}</button>;
  return (
    <form className="site-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <input autoFocus maxLength={1000} value={why} onChange={(e) => setWhy(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") setSt(""); }}
        placeholder={tr("Nội dung này có vấn đề gì?")} aria-label={tr("Nội dung này có vấn đề gì?")} />
      <button className="site-report" disabled={st === "busy"}>{tr("Gửi báo cáo")}</button>
      {st === "err" && <span role="alert">{tr("Chưa gửi được, hãy thử lại sau ít phút.")}</span>}
    </form>
  );
}
