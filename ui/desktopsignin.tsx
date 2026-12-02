"use client";
// Trang hỏi "Đăng nhập Synchro Desktop bằng tài khoản X?". Đồng ý thì trình duyệt mở lại app qua
// synchro://signin?h=…&code=…; mã chỉ đổi được thành phiên khi app có verifier của chính lượt này, nên mở nhầm liên kết
// cũng không sao.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Laptop } from "lucide-react";
import { Lockup } from "./brand";
import { tr } from "./i18n";
import { LangSwitch } from "./langswitch";

type Info = { device: string; expiresAt: number; user: { email: string; name: string } | null };
type Stage = "loading" | "ask" | "login" | "bad" | "done";

export function DesktopSignin() {
  const [stage, setStage] = useState<Stage>("loading");
  const [info, setInfo] = useState<Info | null>(null);
  const [h, setH] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("h") ?? "";
    setH(id);
    fetch(`/api/desktop/signin/approve?h=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          setErr(j.error || "");
          setStage("bad");
          return;
        }
        setInfo(j);
        setStage(j.user ? "ask" : "login");
      })
      .catch((e) => {
        console.error("[desktop] đọc lượt đăng nhập:", e);
        setErr("Chưa kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.");
        setStage("bad");
      });
  }, []);
  const approve = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/desktop/signin/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ h }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Không đăng nhập được. Hãy thử lại.");
      setLink(j.redirect);
      setStage("done");
      location.href = j.redirect;
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const next = `/?next=${encodeURIComponent(`/desktop/signin?h=${h}`)}`;
  return (
    <main className="rp">
      <LangSwitch />
      <div className="rp-card">
        <Link href="/" className="rp-brand" aria-label="Synchro">
          <Lockup height={20} className="lk-hover" />
        </Link>
        {stage === "loading" && (
          <div className="rp-wait" role="status" aria-label={tr("Đang tải")}>
            <span className="art-spin sm" />
          </div>
        )}
        {stage === "ask" && info?.user && (
          <>
            <div className="rp-ico">
              <Laptop size={20} />
            </div>
            <h1>Đăng nhập Synchro Desktop?</h1>
            <p className="rp-lead">Synchro Desktop muốn đăng nhập bằng tài khoản của bạn.</p>
            <p className="rp-lead">
              <b data-notr>{info.user.email}</b>
              {info.device ? (
                <>
                  {" "}
                  · <span data-notr>{info.device}</span>
                </>
              ) : null}
            </p>
            <p className="rp-hint">Chỉ đồng ý nếu bạn vừa bấm Đăng nhập trong Synchro Desktop trên máy của mình.</p>
            {err && (
              <p className="auth-field-err rp-err" role="alert">
                {tr(err)}
              </p>
            )}
            <button className="btn dark rp-go" disabled={busy} onClick={() => void approve()}>
              {busy ? <span className="api-spin" /> : "Đăng nhập"}
            </button>
            <Link className="lnk rp-back" href={next}>
              Dùng tài khoản khác
            </Link>
          </>
        )}
        {stage === "login" && (
          <>
            <div className="rp-ico">
              <Laptop size={20} />
            </div>
            <h1>Đăng nhập Synchro Desktop</h1>
            <p className="rp-lead">
              Đăng nhập Synchro trong trình duyệt này trước, rồi quay lại đây để cho phép Synchro Desktop.
            </p>
            <Link className="btn dark rp-go" href={next}>
              Đăng nhập
            </Link>
          </>
        )}
        {stage === "done" && (
          <>
            <div className="rp-ico">
              <Check size={20} />
            </div>
            <h1>Xong, quay lại Synchro Desktop</h1>
            <p className="rp-lead">Trình duyệt sẽ mở lại Synchro Desktop. Nếu không thấy, bấm nút bên dưới.</p>
            <a className="btn dark rp-go" href={link}>
              Mở Synchro Desktop
            </a>
          </>
        )}
        {stage === "bad" && (
          <>
            <div className="rp-ico">
              <Laptop size={20} />
            </div>
            <h1>Lượt đăng nhập đã hết hạn</h1>
            <p className="rp-lead">
              {tr(err || "Lượt đăng nhập này đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.")}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
