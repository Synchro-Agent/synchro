"use client";

// Cài đặt → Tài khoản: bật, tắt xác minh hai bước (server/mfa.ts). Quét mã QR bằng điện thoại, mở thẳng ứng dụng tạo mã
// trên máy này, hoặc chép khóa để nhập tay: ứng dụng nào cũng dùng được ít nhất một cách.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { call as api } from "./adminui";
import { useStepUp } from "./stepup";
import { Fade } from "./ui";
import { copySay } from "./copytext";
import { tr } from "./i18n";
import * as I from "./icons";
import { qrMatrix, qrPath } from "./qr";

type Stage = null | { step: "scan"; secret: string; uri: string } | { step: "codes"; codes: string[] } | { step: "off" };
/** Mã QR của liên kết otpauth. Nền luôn trắng, ô luôn đen: nhiều máy quét không đọc được mã đảo màu của giao diện tối. */
function Qr({ text }: { text: string }) {
  const m = qrMatrix(text), n = m.length;
  return <svg className="mfa-qr" role="img" aria-label={tr("Mã QR cho ứng dụng tạo mã")} shapeRendering="crispEdges"
    viewBox={`-4 -4 ${n + 8} ${n + 8}`}>
    <rect x={-4} y={-4} width={n + 8} height={n + 8} fill="#fff" /><path d={qrPath(m)} fill="#000" /></svg>;
}

export function MfaRow({ Row, say }: { Row: (p: { t: React.ReactNode; d?: React.ReactNode; children?: React.ReactNode }) => React.ReactNode; say: (s: string) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [left, setLeft] = useState(0);
  const [st, setSt] = useState<Stage>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const step = useStepUp();
  const load = () => api<{ enabled: boolean; recoveryLeft: number }>("GET", "/api/auth/mfa").then((r) => { setOn(r.enabled); setLeft(r.recoveryLeft); }).catch(() => setOn(false));
  useEffect(() => { void load(); }, []);
  const act = async (f: () => Promise<void>) => { if (busy) return; setBusy(true); try { await f(); } catch (e) { say((e as Error).message); } finally { setBusy(false); } };
  // Phiên không còn mới: máy chủ đòi xác minh lại (403 { reauth: true }), hộp xác minh hỏi mật khẩu / khóa rồi chạy lại.
  const start = () => act(async () => { const r = await step.run((p) => api<{ secret: string; uri: string }>("POST", "/api/auth/mfa", { op: "start", ...p })); if (!r) return; setCode(""); setSt({ step: "scan", ...r }); });
  const confirm = () => act(async () => { const r = await api<{ recovery: string[] }>("POST", "/api/auth/mfa", { op: "confirm", code }); setCode(""); setSt({ step: "codes", codes: r.recovery }); await load(); });
  const off = () => act(async () => { await api("POST", "/api/auth/mfa", { op: "disable", code }); setCode(""); setSt(null); await load(); say("Two-step verification turned off"); });
  const field = (onEnter: () => void) => <input className="field" autoFocus inputMode="text" autoComplete="one-time-code" placeholder="Verification code" aria-label="Verification code" value={code} onChange={(e) => setCode(e.target.value.slice(0, 20))} onKeyDown={(e) => e.key === "Enter" && code.trim() && onEnter()} />;
  return <>
    <Row t="Two-step verification" d={on ? `On. ${left} recovery code${left === 1 ? "" : "s"} left.` : "Ask for a code from an authenticator app each time you sign in."}>
      {on === null ? null : <button className="btn" disabled={busy} onClick={on ? () => { setCode(""); setSt({ step: "off" }); } : start}>{on ? "Turn off" : "Turn on"}</button>}
    </Row>
    {/* Hàng này nằm trong thẻ có overflow của Cài đặt: khung phải ra ngoài mới phủ đúng màn hình. */}
    {typeof document !== "undefined" && createPortal(<Fade show={!!st}>{st ? <div className="overlay" style={{ zIndex: "var(--z-overlay)" }} onMouseDown={(e) => e.target === e.currentTarget && st.step !== "codes" && setSt(null)}>
      <div className="modal sm" style={{ width: "min(420px, 92vw)" }}>
        {st.step === "scan" && <>
          <h2 style={{ fontSize: "var(--fs-4)" }}>Turn on two-step verification</h2>
          <p className="d">{tr("Quét mã này bằng ứng dụng tạo mã (Google Authenticator, Authy, 1Password…) rồi nhập mã "
            + "ứng dụng hiện ra.")}</p>
          <div className="mfa-scan">
            <Qr text={st.uri} />
            <div>
              <p className="d">{tr("Không quét được? Nhập tay khóa này:")}</p>
              <p className="mono mfa-key" data-notr>{st.secret.match(/.{1,4}/g)?.map((g, i) => <span key={i}>{g}</span>)}</p>
              <button className="btn sm" onClick={() => void copySay(st.secret, say, "Copied")}>
                <I.Copy size={14} />{tr("Chép khóa này")}</button>
              <a className="btn sm" href={st.uri}>{tr("Mở ứng dụng tạo mã")}</a>
            </div>
          </div>
          {field(confirm)}
          <div className="modal-foot"><button className="btn" onClick={() => setSt(null)}>Cancel</button><button className="btn dark" disabled={!code.trim() || busy} onClick={confirm}>Turn on</button></div>
        </>}
        {st.step === "codes" && <>
          <h2 style={{ fontSize: "var(--fs-4)" }}>Save your recovery codes</h2>
          <p className="d">Each code works once if you lose your authenticator app. They are shown only now. Without them or the app, you can&apos;t sign in.</p>
          <p className="mono" data-notr style={{ whiteSpace: "pre-wrap", userSelect: "all" }}>{st.codes.join("\n")}</p>
          <div className="modal-foot"><button className="btn" onClick={() => { void copySay(st.codes.join("\n"), say, "Copied"); }}>Copy</button><button className="btn dark" onClick={() => setSt(null)}>I saved them</button></div>
        </>}
        {st.step === "off" && <>
          <h2 style={{ fontSize: "var(--fs-4)" }}>Turn off two-step verification</h2>
          <p className="d">Enter a code from your authenticator app, or a recovery code.</p>
          {field(off)}
          <div className="modal-foot"><button className="btn" onClick={() => setSt(null)}>Cancel</button><button className="btn dark" disabled={!code.trim() || busy} onClick={off}>Turn off</button></div>
        </>}
      </div>
    </div> : null}</Fade>, document.body)}
    {step.node}
  </>;
}
