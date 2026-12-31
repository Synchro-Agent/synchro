"use client";
// Tờ việc: xem kế hoạch, đọc và sửa một việc là cùng một tờ. Bấm một dòng thì ô sửa mở ngay dưới dòng đó.
import { useId, type ReactNode } from "react";
import { AUTO_EFFORTS, clampEffort, effortCap, isEffort, modelEfforts } from "../../shared/catalog";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { EFFORT_NAMES } from "../modelpicker";
import { AUTO, modelName, useModels } from "../models";
import { useApp } from "../store";
import { resendVerify } from "../verify";
import { sameZone, zoneName } from "./clock";
import { draftSchedule, type JobDraft } from "./draft";
import { scheduleText, tz } from "./time";
import type { Plan, Task } from "./types";
import { ModelEdit, UseEdit, useOf, USES } from "./using";
import { WhenEdit } from "./when";

export type Part = "prompt" | "when" | "use" | "model";
type Props = {
  d: JobDraft; set: (x: Partial<JobDraft>) => void; open: Part | null; onOpen: (p: Part | null) => void;
  /** Việc đang sửa; trống là việc mới. */
  init?: Task | null;
  /** Kế hoạch của Synchro: thêm hai dòng "Hỏi bạn trước" và "Cần có". */
  plan?: Pick<Plan, "approvals" | "needs"> | null;
  say: (m: string) => void;
};

function Row({ name, value, open, onOpen, children }: {
  name: string; value: ReactNode; open: boolean; onOpen: () => void; children: ReactNode;
}) {
  const id = useId();
  return <div className={`auj-row${open ? " open" : ""}`}>
    <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onOpen}>
      <span className="auj-l">{name}</span><span className="auj-v">{value}</span><I.Chevron size={14} />
    </button>
    {open && <div className="auj-ed" id={id}>{children}</div>}
  </div>;
}
const Still = ({ name, children }: { name: string; children: ReactNode }) => <div className="auj-row">
  <div className="auj-line"><span className="auj-l">{name}</span>
    <span className="auj-v">{children}</span></div></div>;
function Switch({ name, text, note, on, off, onFlip }: {
  name: string; text: string; note: ReactNode; on: boolean; off?: boolean; onFlip: () => void;
}) {
  return <div className="auj-row"><div className="auj-line">
    <span className="auj-l">{name}</span><span className="auj-v">{tr(text)}<small>{note}</small></span>
    <button type="button" className={`toggle sm${on ? " on" : ""}`} role="switch" aria-checked={on} disabled={off}
      aria-label={tr(text)} onClick={onFlip} />
  </div></div>;
}

// Việc chưa được tự gửi thì máy chủ giữ mọi lời gọi gửi ra ngoài lại; chữ ở đây tả đúng điều máy chủ làm.
const SEND_ON = {
  chat: "Thư, tin nhắn, bài đăng gửi ngay, không hỏi bạn. Công cụ để “hỏi trước” vẫn chờ bạn duyệt.",
  code: "Lệnh và đẩy code theo chế độ quyền của Levitate, không chờ bạn duyệt từng lần nếu đang để Tự động.",
};
const SEND_OFF = {
  chat: "Thư, tin nhắn, bài đăng chờ ở Cần bạn. Bạn đọc, bấm Gửi thì mới đi.",
  code: "Lệnh và đẩy code chờ ở Cần bạn. Bạn đọc, bấm Chạy hoặc Đẩy code thì mới làm.",
};
const SEND_OLD = "Công cụ bạn đã đặt “Luôn cho phép” vẫn tự gửi như trước.";

export function Sheet({ d, set, open, onOpen, init, plan, say }: Props) {
  const me = useApp().me, models = useModels();
  const acts = d.acts ?? init?.acts ?? [];
  const code = !!me?.perms.features.code, chrome = me?.perms.features.chrome !== false;
  const mail = me?.emailVerified !== false;
  const row = (p: Part) => ({ open: open === p, onOpen: () => onOpen(open === p ? null : p) });
  const verify = async () => {
    say(tr(await resendVerify() ? "Đã gửi thư xác minh. Hãy mở hộp thư của bạn."
      : "Chưa gửi được thư xác minh. Thử lại sau."));
  };
  const from = models.providers.find((p) => p.models.some((x) => x.key === d.model));
  const levels = d.model === AUTO ? AUTO_EFFORTS
    : modelEfforts(from?.kind, from?.models.find((x) => x.key === d.model));
  const level = isEffort(d.effort) && levels.length > 1
    ? clampEffort(d.effort, effortCap(models.effort, d.model), levels) : null;
  // Việc cần Chrome mà quản trị viên chưa cho dùng: máy chủ chạy nó bằng trình duyệt của Synchro.
  const locked = d.engine === "chat" && d.browser === "user" && !chrome;
  return <div className="auj-sheet">
    <Row name={trc("Làm gì", "autopilot")} {...row("prompt")} value={d.prompt.trim()
      ? <span className="auj-clamp" data-notr>{d.prompt.replace(/\s+/g, " ")}</span>
      : <span className="auj-none">{tr("Viết việc cần làm ở đây")}</span>}>
      <textarea className="field" value={d.prompt} maxLength={8000} rows={6} data-notr
        aria-label={trc("Làm gì", "autopilot")}
        placeholder={tr("Viết như khi nhắn cho Synchro.")} onChange={(e) => set({ prompt: e.target.value })} />
    </Row>
    <Row name={trc("Khi nào", "autopilot")} {...row("when")} value={<span data-notr>{scheduleText(draftSchedule(d))}
      {!sameZone(d.zone, tz()) && d.kind !== "once" && <em>{zoneName(d.zone)}</em>}</span>}>
      <WhenEdit d={d} set={set} savedDay={init?.schedule.at?.slice(0, 10)} />
    </Row>
    {plan && plan.approvals.length > 0
      && <Still name={tr("Hỏi bạn trước")}><span data-notr>{plan.approvals.join(", ")}</span>
      <small>{tr("Trang mới và công cụ để “hỏi trước” cũng dừng lại hỏi bạn.")}</small></Still>}
    {plan && plan.needs.length > 0 && <Still name={trc("Cần có", "autopilot")}>
      <span data-notr>{plan.needs.join(", ")}</span></Still>}
    <Row name={trc("Bằng gì", "autopilot")} {...row("use")} value={<>{tr(USES[useOf(d)].name)}{locked
      && <small>
        {tr("Quản trị viên chưa cho phép dùng Chrome của bạn, việc này chạy bằng trình duyệt của Synchro.")}</small>}
    </>}>
      <UseEdit d={d} set={set} code={code} chrome={chrome} />
    </Row>
    <Row name="Model" {...row("model")} value={<span data-notr>{tr(modelName(d.model))}{level
      && <em>{tf("nỗ lực {e}", { e: tr(EFFORT_NAMES[level]).toLowerCase() })}</em>}</span>}>
      <ModelEdit d={d} set={set} />
    </Row>
    <Switch name={trc("Gửi đi", "autopilot")} text="Tự gửi ra ngoài" on={d.send === true}
      onFlip={() => set({ send: d.send !== true })} note={<>{tr((d.send ? SEND_ON : SEND_OFF)[d.engine])}
        {d.send === null && d.engine === "chat" && <>{" "}{tr(SEND_OLD)}</>}</>} />
    {d.send !== true && acts.length > 0 && <Still name={trc("Được bấm", "autopilot")}>
      {acts.map((h) => <span key={h} className="auj-act"><span data-notr>{h}</span>
        <button type="button" className="auj-lk" aria-label={tf("Bỏ quyền bấm trên {host}", { host: h })}
          onClick={() => set({ acts: acts.filter((x) => x !== h) })}>{trc("Bỏ", "autopilot")}</button></span>)}
      <small>{tr("Việc này bấm và gõ được trên các trang trên, kể cả nút gửi.")}</small></Still>}
    <Switch name={trc("Trí nhớ", "autopilot")} text="Nhớ các lần trước"
      note={tr("So với lần trước, không báo lại điều đã có")} on={d.memory} onFlip={() => set({ memory: !d.memory })} />
    <Switch name={trc("Khi xong", "autopilot")} text="Gửi thêm email" on={d.email} off={!mail && !d.email}
      onFlip={() => set({ email: !d.email })} note={mail ? tr("Trong Synchro lúc nào cũng có thông báo")
        : <>{tr("Email của bạn chưa xác minh nên chưa gửi thư được.")}{" "}
          <button type="button" className="auj-lk" onClick={() => void verify()}>
            {tr("Gửi thư xác minh")}</button></>} />
  </div>;
}
