"use client";
// Credit của Speech: con số ở hàng trên, bảng nhỏ của nó, và lời nhắc cạnh nút chính khi không đủ. Chủ sở hữu thấy
// credit của tài khoản theo tháng; thành viên thấy phần của mình trong ngày.
import { useEffect, useState } from "react";
import { getLang, locale, tf, tr, trc } from "../i18n";
import type { Plan } from "../../shared/types/speech";
import type { SpeechAdmin } from "../../shared/types/speechfollow";
import { fmtNum, refreshPlan, usePlan, usePlanFailed } from "./client";
import { H2, Line, Mark } from "./controls";
import type { ActProps } from "./shell";

/** Credit còn dùng được; null khi không có hạn mức để đếm. */
export const leftOf = (p: Plan | null) => (p?.connected && p.credits.limit > 0
  ? p.credits.shared ? 0 : Math.max(0, p.credits.limit - p.credits.used) : null);
// 12/1 trong tiếng Anh có thể là 1 tháng 12: viết tên tháng.
const dayMonth = (t: number) => new Date(t).toLocaleDateString(locale(), { day: "numeric",
  month: getLang() === "en" ? "short" : "numeric" });
/** Bao giờ có lại: theo ngày với credit tháng, theo giờ với phần trong ngày. */
function backText({ credits: { resetAt }, owner }: Plan): string {
  if (!resetAt) return "";
  if (owner) return tf("Có lại ngày {date}", { date: dayMonth(resetAt) });
  const min = Math.max(1, Math.ceil((resetAt - Date.now()) / 60_000));
  return min < 60 ? tf("Có lại sau {n} phút", { n: min }) : tf("Có lại sau {n} giờ", { n: Math.ceil(min / 60) });
}
/**
 * Nút chính khi không đủ credit hoặc mất mạng: khóa nút, nói thiếu bao nhiêu hay bao giờ có lại. Chỉ chạm tới nút có
 * ghi giá; việc không tốn credit thì để nguyên. cheaper: lối sang cách rẻ hơn của chính công cụ đó.
 */
export function guardAct(act: ActProps, plan: Plan | null, online: boolean): ActProps {
  if (act.busy || act.price === undefined) return act;
  if (!online) return { ...act, disabled: true, price: tr("Đang mất mạng") };
  const left = leftOf(plan);
  if (left === null || !plan) return act;
  if (left === 0) {
    const n = fmtNum(plan.credits.limit);
    return { ...act, disabled: true, price: backText(plan),
      note: plan.credits.shared ? tr("Phần chung của hôm nay đã hết. Bản đã tạo vẫn nghe và tải được.")
        : plan.owner ? tr("Phần credit tháng này đã hết. Bản đã tạo vẫn nghe và tải được.")
          : tf("Bạn đã dùng hết {n} credit của hôm nay.", { n }) };
  }
  if (typeof act.price !== "number" || act.price <= left) return act;
  return { ...act, disabled: true, note: <>{tf("Còn {left} credit, thiếu {n}.", { left: fmtNum(left),
    n: fmtNum(act.price - left) })} {act.cheaper?.(left)}</> };
}

/** Quản trị: ElevenLabs có thay đổi chưa xem không. Hỏng thì chỉ không có dấu, trang đó vẫn mở được. */
export function useUnseen(on: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch("/api/admin/speech").then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as SpeechAdmin;
      if (live) setN(j.state?.unseen ?? 0);
    }).catch((e: Error) => console.warn("[speech] chưa đọc được danh sách thay đổi:", e.message));
    return () => { live = false; };
  }, [on]);
  return n;
}

export const CreditNumber = ({ plan }: { plan: Plan }) => {
  const left = leftOf(plan);
  if (left === null) return null;
  if (!left) return <>{trc("Hết credit", "Speech")}<i className="sx-cr"
    style={{ "--p": "0%" } as React.CSSProperties} /></>;
  return <><span>{fmtNum(left)}<span className="unit mut"> {trc("credit", "Speech")}</span></span><i className="sx-cr"
    style={{ "--p": `${Math.min(100, (left / plan.credits.limit) * 100)}%` } as React.CSSProperties} /></>;
};

export function CreditMenu({ admin, unseen, onChanges, say }: {
  admin: boolean; unseen: number; onChanges: () => void; say: (m: string) => void;
}) {
  const plan = usePlan(), failed = usePlanFailed(), left = leftOf(plan), c = plan?.credits;
  const again = () => { void refreshPlan(true).then(() => say(tr("Đã đọc lại gói"))); };
  const unread = failed || (plan?.connected && !plan.readPlan);
  return (
    <>
      {unread && <p className="sx-p">{plan?.note ?? tr("Chưa đọc được gói")}</p>}
      {plan?.connected && <H2><span data-notr>{plan.owner ? `ElevenLabs ${plan.tierName}`
        : tr("Phần của bạn hôm nay")}</span></H2>}
      {left !== null && c && <>
        <p className="sx-bigno num">{fmtNum(left)}<small>{trc("credit còn lại", "Speech")}</small></p>
        <b className="sx-meter" style={{ "--p": Math.min(1, left / c.limit) } as React.CSSProperties} />
        <Line label="Đã dùng" value={<span className="num">{fmtNum(c.used)} / {fmtNum(c.limit)}</span>} />
        {!!c.resetAt && <Line label={trc("Đầy lại", "Speech")} value={plan?.owner ? dayMonth(c.resetAt)
          : new Date(c.resetAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })} />}
      </>}
      {!!plan?.connected && plan.voices.limit > 0 && <Line label="Chỗ lưu giọng"
        value={<span className="num">{fmtNum(plan.voices.used)} / {fmtNum(plan.voices.limit)}</span>} />}
      {c?.shared && <p className="sx-p">{tr("Phần chung của hôm nay đã hết. Bản đã tạo vẫn nghe và tải được.")}</p>}
      {plan?.connected && plan.note && !unread && <p className="sx-p">{plan.note}</p>}
      <div className="sx-cut" />
      {admin && plan?.connected && <Line label={<>{tr("ElevenLabs đổi gì")}<Mark of={{ isNew: unseen > 0 }} dot /></>}
        icon="caret-right" onClick={onChanges} />}
      <Line label="Đọc lại gói" icon="arrow-clockwise" onClick={again} />
    </>
  );
}
