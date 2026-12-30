"use client";
// Lần đang chạy: nhắn thêm và dừng.
import { useState } from "react";
import { tr } from "../i18n";
import * as I from "../icons";
import { Spinner } from "../spinner";
import { api } from "./api";

export const LOG_KINDS = new Set(["tool", "note", "step", "say", "ui", "steer"]);
/** Nhắn thêm cho việc đang chạy nền: tin được thêm vào việc đang làm (model đọc ở bước kế tiếp), không dừng việc. */
export function RunSteer({ run, say, onSent }: { run: string; say: (m: string) => void; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const j = await api<{ queued: boolean }>("POST", `/api/runs/${run}`, { text: t });
      if (j.queued) { setText(""); say(tr("Đã thêm vào việc đang làm")); onSent(); }
      else say(tr("Việc này vừa chạy xong nên tin chưa được thêm. Hãy mở đoạn chat để hỏi tiếp."));
    } catch (e) {
      say(tr((e as Error).message));
    } finally { setBusy(false); }
  };
  return (
    <form className="tk-steer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <input className="field" value={text} maxLength={20_000} onChange={(e) => setText(e.target.value)}
        placeholder={tr("Thêm thông tin cho việc đang làm…")} aria-label={tr("Thêm thông tin cho việc đang làm")}
        data-notr />
      <button className="btn" type="submit" disabled={!text.trim() || busy} aria-busy={busy}>
        {busy ? <Spinner className="art-spin sm" /> : <I.Plus size={16} />}{tr("Thêm vào việc")}
      </button>
    </form>
  );
}
export function StopButton({ run, onStop }: { run: string; onStop: (run: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const stop = () => { setBusy(true); void onStop(run).finally(() => setBusy(false)); };
  return <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={stop}>
    {busy ? <Spinner className="art-spin sm" /> : <I.Stop size={14} />}{tr("Dừng")}</button>;
}
