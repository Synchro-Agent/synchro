"use client";
// Lần chạy chưa xong: đã làm gì ra bên ngoài, đã thử lại chưa, bao giờ chạy tiếp, và nút sửa được đúng lỗi đó.
import { useState } from "react";
import { failInfo, failLine } from "../../shared/taskerr";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { lazyView } from "../lazy";
import { AUTO, modelName } from "../models";
import { dayName, dur, hm, zoneWhen } from "./clock";
import { Pane } from "./pane";
import { Asks, Facts, JobLink, Note, Past, SAID_IN_FACTS, Send, tries, triesOf } from "./parts";
import type { RunPaneProps } from "./run";
import { useRunLog, useRunOrch } from "./runlog";
import { foreign, SignIn } from "./state";
import { stepsOf, stepText, Trust } from "./steps";
const OrchestraCard = lazyView(() => import("../orchestra").then((m) => m.OrchestraCard), null);

/** onSkip: chỉ có khi lần này đang nằm trong "Cần bạn". again: chạy lại được từ đây. */
export function ErrorPane({
  x, task, runs, asks, go, reload, onRetry, onSkip, again, menu, pos, onClose,
}: RunPaneProps) {
  const events = useRunLog(x, reload), [log, setLog] = useState(false), [raw, setRaw] = useState(false);
  const orch = useRunOrch(x, events), e = failInfo(x.error, foreign), text = tr(e.text);
  const line = failLine(text), detail = e.detail;
  // Câu đầu đã là tiêu đề, bên dưới chỉ còn phần chưa nói.
  const more = line.endsWith("…") ? text : text.replace(/\s+/g, " ").trim().slice(line.length).trim();
  // Gói phải đăng nhập lại hay chưa kết nối model: chạy lại bao nhiêu lần cũng hỏng, nút chính là chỗ sửa được.
  const login = !!x.relogin || e.act === "providers", n = triesOf(x);
  const next = task?.enabled ? task.next_run_at : null;
  // Kết quả lưu từ trước khi có mốc xong thì không biết đã làm gì ra ngoài: bỏ dòng đó, không nói là chưa làm gì.
  const did = (x.did ?? []).map((t) => stepText({ seq: 0, at: 0, kind: "tool", text: t }, true));
  return <Pane onClose={onClose} over={<JobLink task={task} title={x.title} go={go} />} title={line}
    acts={<>{pos}{menu}</>}
    meta={[`${dayName(x.at)} ${hm(x.at)}`, x.end ? tf("dừng sau {t}", { t: dur(x.end - x.at) }) : "",
      x.model ? modelName(x.model) : ""].filter(Boolean).join(", ")}
    foot={<>
      {login ? <SignIn dark /> : again && task && <Send dark label={tr("Chạy lại")} icon={<I.Retry size={16} />}
        onSend={() => onRetry(task)} />}
      {task && !(login && task.model === AUTO) && <button type="button" className="btn"
        onClick={() => go.job(task.id, "model")}>{trc("Đổi model", "autopilot")}</button>}
      {onSkip && <><span className="au-gap" /><Send ghost label={tr("Bỏ qua")} onSend={onSkip} /></>}
    </>}>
    <Past runs={runs} cur={x.run} go={go} />
    <Asks asks={asks} go={go} />
    <Note x={x} skip={SAID_IN_FACTS} />
    {more && <p className="auj-cons" data-notr>{more}</p>}
    <Facts rows={[
      ...(n ? [[tr("Đã tự thử lại"), tries(n)] as [string, string]] : []),
      ...(did.length ? [[tr("Đã làm ra bên ngoài"), <span key="d" data-notr>{did.join(", ")}
        <small>{tr("Synchro không tự chạy lại để tránh làm hai lần.")}</small></span>] as [string, React.ReactNode]]
        : x.end ? [[tr("Đã làm ra bên ngoài"), tr("Chưa gửi hay sửa gì")] as [string, string]] : []),
      ...(next ? [[tr("Lần tới theo lịch"),
        `${zoneWhen(task!.schedule.tz, next)}, ${tr("vẫn chạy như thường")}`] as [string, string]] : []),
    ]} />
    {detail && <><button type="button" className="auj-lk auj-raw" aria-expanded={raw} onClick={() => setRaw(!raw)}>
      {tr(raw ? "Ẩn nguyên văn lỗi" : "Xem nguyên văn lỗi")}</button>
    {raw && <pre className="auj-rawp" data-notr>{detail}</pre>}</>}
    {orch && <OrchestraCard s={orch} live={false} />}
    <Trust used={x.used} steps={stepsOf(events)} open={log} onOpen={() => setLog(!log)} />
  </Pane>;
}
