"use client";
// Dải nhắc xác minh email cho tài khoản mới: không chặn chat. Gửi lại thư ngay tại đây; xác minh ở tab khác thì quay lại trang này là tự biến mất và mở đủ tính năng.
import { useEffect, useState } from "react";
import { resendVerify } from "./verify";
import type { AuthUser } from "./auth";
import * as I from "./icons";
import { Spinner } from "./spinner";
import { toastBelow } from "./toastplace";

export function VerifyBanner({ me, onChange }: { me: AuthUser | null; onChange: (u: AuthUser) => void }) {
  const [state, setState] = useState<"" | "busy" | "sent" | "limit">("");
  const [hidden, setHidden] = useState(false);
  const pending = !!me?.verifyPending;
  useEffect(() => {
    if (!pending) return;
    const check = () => { if (document.visibilityState !== "visible") return; fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (j.user && !j.user.verifyPending) onChange(j.user); }).catch(() => {}); };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => { window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [pending, onChange]);
  if (!pending || hidden) return null;
  const resend = async () => {
    setState("busy");
    setState(await resendVerify() ? "sent" : "limit");
  };
  return (
    <div className="verify-banner" role="status" ref={toastBelow}>
      <span style={{ flex: "none", display: "grid" }}><I.Alert size={16} /></span>
      <span style={{ flex: "1 1 240px", minWidth: 0 }}>
        {/* Chỉ kể tính năng bị khóa khi chúng thật sự bị khóa (quản trị viên có thể tắt yêu cầu xác minh). */}
        <span>{me?.verifyLocked
          ? "Confirm your email to use file attachments, connectors, voice and Levitate."
          : "Please confirm your email."}</span>{" "}
        <span data-notr style={{ overflowWrap: "anywhere" }}>{me?.email}</span>
        {state === "sent" && <> · <span>Sent. Check your inbox and Spam.</span></>}
        {state === "limit" && <> · <span>Couldn&apos;t send right now. Try again in a while, or ask your administrator.</span></>}
      </span>
      <button className="btn" style={{ height: 28 }} disabled={state === "busy"} onClick={() => void resend()}>
        {state === "busy" ? <Spinner className="api-spin" /> : "Resend email"}</button>
      <button className="icon-btn" aria-label="Hide" title="Hide" onClick={() => setHidden(true)}><I.X size={14} /></button>
    </div>
  );
}
