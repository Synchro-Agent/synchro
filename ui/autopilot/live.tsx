"use client";
// Lần đang chạy: từng bước đang làm, nhắn thêm và dừng.
import { useEffect, useState } from "react";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { lazyView } from "../lazy";
import { Spinner } from "../spinner";
import { api } from "./api";
import { dur, hm } from "./clock";
import { Pane } from "./pane";
import { Asks, JobLink, Note, Send, upper, usual } from "./parts";
import { useRunLog, useRunOrch } from "./runlog";
import type { RunPaneProps } from "./run";
import { Steps, stepsOf } from "./steps";
// Sơ đồ tổ chức của Orchestra: chỉ lần chạy chia việc cho nhiều model mới cần.
const OrchestraCard = lazyView(() => import("../orchestra").then((m) => m.OrchestraCard), null);

/** Nhắn thêm cho việc đang chạy nền: tin được thêm vào việc đang làm (model đọc ở bước kế tiếp), không dừng việc. */
function Steer({ run, say }: { run: string; say: (m: string) => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const { queued } = await api<{ queued: boolean }>("POST", `/api/runs/${run}`, { text: t });
      if (queued) setText("");
      say(tr(queued ? "Đã thêm vào việc đang làm"
        : "Việc này vừa chạy xong nên tin chưa được thêm. Hãy mở đoạn chat để hỏi tiếp."));
    } catch (e) { say(tr((e as Error).message)); }
    setBusy(false);
  };
  return <form className="auj-say" onSubmit={(e) => { e.preventDefault(); void send(); }}>
    <input value={text} maxLength={20_000} data-notr placeholder={tr("Thêm thông tin cho việc đang làm")}
      aria-label={tr("Thêm thông tin cho việc đang làm")} onChange={(e) => setText(e.target.value)} />
    <button type="submit" className="icon-btn" disabled={!text.trim() || busy} aria-busy={busy} aria-label={tr("Gửi")}
      data-tip="Gửi">{busy ? <Spinner className="art-spin sm" /> : <I.Arrow size={16} />}</button>
  </form>;
}

export function LivePane({ x, task, runs, asks, go, say, reload, onStop, menu, pos, onClose }: RunPaneProps) {
  const events = useRunLog(x, reload), steps = stepsOf(events), orch = useRunOrch(x, events), usually = usual(runs);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 5000);
    return () => clearInterval(t);
  }, []);
  const ran = now - x.at;
  return <Pane dock onClose={onClose} over={<JobLink task={task} title={x.title} go={go} />}
    title={tr("Đang làm")} acts={<>{pos}{menu}</>}
    meta={upper([tf("bắt đầu {t}", { t: hm(x.at) }),
      tf("đã chạy {t}", { t: ran < 10_000 ? trc("vài giây", "autopilot") : dur(ran) }),
      usually ? tf("thường mất khoảng {t}", { t: dur(usually) }) : ""].filter(Boolean).join(", "))}
    foot={<><Steer run={x.run} say={say} />
      <Send label={tr("Dừng")} icon={<I.Stop size={14} />} onSend={() => onStop(x.run)} /></>}>
    <Asks asks={asks} go={go} />
    <Note x={x} />
    {orch && <OrchestraCard s={orch} live />}
    {steps.length ? <Steps steps={steps} live /> : <p className="auj-wait0"><Spinner className="art-spin sm" />
      {tr("Synchro đang chạy việc này trên máy chủ")}</p>}
  </Pane>;
}
