"use client";
// Một lần chạy đã kết thúc: lúc nào, đã dùng gì, và nút mở đoạn chat giữ kết quả. Kết quả từ trước khi có đoạn chat
// (hay phần đã làm của một lần bị dừng) không nằm ở đâu khác nên đọc ngay tại đây.
import { useState } from "react";
import { canRunAgain, isExpired } from "../../shared/taskerr";
import { afterLine, leadEnd } from "../../shared/apline";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { lazyView } from "../lazy";
import { modelName } from "../models";
import { dayName, dur, hm } from "./clock";
import { ErrorPane } from "./error";
import type { RunLine } from "./history";
import { LivePane } from "./live";
import { Pane } from "./pane";
import { Asks, JobLink, Note, Send, type Go } from "./parts";
import { ResultText } from "./result";
import { useRunLog, useRunOrch } from "./runlog";
import { stepsOf, Trust } from "./steps";
import type { Item, Proposal, Task } from "./types";
const OrchestraCard = lazyView(() => import("../orchestra").then((m) => m.OrchestraCard), null);

export type RunPaneProps = {
  x: Item; task?: Task; runs: RunLine[] | null;
  /** Đề xuất gửi từ lần chạy này. */
  asks: Proposal[];
  say: (m: string) => void; go: Go; reload: () => void; menu: React.ReactNode; pos?: React.ReactNode;
  onClose?: () => void; onRetry: (t: Task) => Promise<unknown>; onStop: (run: string) => Promise<unknown>;
  onSkip?: () => Promise<unknown>; again: boolean;
  /** Mở đoạn chat kết quả; art: mở luôn khung xem artifact này. */
  onChat: (art?: string) => void;
};
export function RunPane(p: RunPaneProps) {
  if (p.x.status === "running") return <LivePane {...p} />;
  if (isExpired(p.x)) return <OldPane {...p} />;
  return p.x.status === "error" || p.x.error ? <ErrorPane {...p} /> : <DonePane {...p} />;
}

/** Kết quả đã bị dọn: chỉ còn biết nó từng chạy lúc nào. */
function OldPane({ x, task, go, menu, pos, onClose, onRetry }: RunPaneProps) {
  return <Pane onClose={onClose} over={<JobLink task={task} title={x.title} go={go} />} acts={<>{pos}{menu}</>}
    title={tr("Kết quả đã quá cũ, không còn lưu")} meta={`${dayName(x.at)} ${hm(x.at)}`}
    foot={task && <><Send dark label={tr("Chạy lại")} icon={<I.Retry size={16} />} onSend={() => onRetry(task)} />
      <button type="button" className="btn" onClick={() => go.job(task.id)}>{trc("Mở việc", "autopilot")}</button></>} />;
}

function DonePane({ x, task, asks, say, go, reload, menu, pos, onClose, onRetry, onChat }: RunPaneProps) {
  const events = useRunLog(x, reload), orch = useRunOrch(x, events), [log, setLog] = useState(false);
  const [told, setTold] = useState(false);
  const stopped = x.status === "stopped", took = x.end ? dur(x.end - x.at) : "";
  // Có CLI chỉ trả một khối chữ, lời model kể từng bước đứng trước kết quả (shared/apline.ts): xếp lời kể xuống dưới,
  // mở ra là đọc được, để khung đọc bắt đầu bằng kết quả. Kết quả lưu từ trước cũng vậy.
  const cut = leadEnd(x.text), lead = x.text.slice(0, cut), main = x.text.slice(cut);
  // Tiêu đề là câu đầu của kết quả, nên chữ bên dưới bắt đầu từ sau câu đó.
  const title = (!x.chat && x.line) || (stopped ? tr("Bạn đã dừng việc này, phần đã làm vẫn còn.") : trc("Đã xong", "autopilot"));
  const body = x.chat ? "" : x.line ? afterLine(main, x.line) : main;
  return <Pane onClose={onClose} over={<JobLink task={task} title={x.title} go={go} />} title={title}
    acts={<>{pos}{menu}</>}
    meta={[`${dayName(x.at)} ${hm(x.at)}`, took && tf(stopped ? "bạn đã dừng sau {t}" : "xong sau {t}", { t: took }),
      x.model ? modelName(x.model) : ""].filter(Boolean).join(", ")}
    foot={<>
      {(x.chat || x.text) && <button type="button" className="btn dark" onClick={() => onChat()}>
        <I.Chat2 size={16} />{x.chat ? tr("Mở đoạn chat kết quả") : trc("Hỏi tiếp", "autopilot")}</button>}
      {task && canRunAgain(x) && <Send label={tr("Chạy lại")} icon={<I.Retry size={16} />}
        onSend={() => onRetry(task)} />}
    </>}>
    <Asks asks={asks} go={go} />
    <Note x={x} />
    {x.chat && <p className="auj-cons">{tr("Kết quả nằm trong đoạn chat của lần chạy này, ở danh sách đoạn chat.")}</p>}
    {stopped && x.line && <p className="auj-note">{tr("Bạn đã dừng việc này, phần đã làm vẫn còn.")}</p>}
    {body.trim() && <ResultText run={x.run} text={body} say={say} onArt={onChat} />}
    {orch && <OrchestraCard s={orch} live={false} />}
    {lead && !x.chat && <section className={`auj-trust${told ? " open" : ""}`}>
      <button type="button" aria-expanded={told} onClick={() => setTold(!told)}>
        <span className="auj-tt">{tr("Các bước đã làm")}</span><I.Chevron size={14} /></button>
      {told && <div className="auj-told"><ResultText run={x.run} text={lead} say={say} onArt={onChat} /></div>}
    </section>}
    <Trust used={x.used} steps={stepsOf(events)} open={log} onOpen={() => setLog(!log)} />
  </Pane>;
}
