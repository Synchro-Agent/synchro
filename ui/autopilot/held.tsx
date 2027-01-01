"use client";
// Một lời gọi đang bị khóa gửi giữ lại: gửi cho ai, tiêu đề, nội dung, tệp kèm; sửa ngay tại chỗ. Máy chủ gửi đúng
// những gì hiện ở đây.
import { Fragment, type ReactNode } from "react";
import { sendParts, withField, type HeldCall, type SendField } from "../../shared/sendcard";
import { tf, tr, trc } from "../i18n";
import { Facts } from "./parts";
import type { Proposal } from "./types";

type Rec = Record<string, unknown>;
const names = (): Record<string, string> => ({
  to: trc("Gửi tới", "autopilot"), cc: trc("Đồng gửi Cc", "autopilot"), bcc: trc("Gửi ẩn Bcc", "autopilot"),
  subject: trc("Tiêu đề", "autopilot"), body: trc("Nội dung", "autopilot"), files: trc("Tệp kèm", "autopilot"),
  when: trc("Thời gian", "autopilot"), command: trc("Lệnh", "autopilot"), code: trc("Code", "autopilot"),
  account: tr("Tài khoản"), language: trc("Ngôn ngữ", "autopilot"), network: trc("Mạng", "autopilot"),
});
const label = (f: SendField) => names()[f.key || f.name] ?? f.name;

/** Chữ của nút và trạng thái: gửi, đẩy code, hay chạy (lệnh, code, công cụ chỉ đọc đang để "hỏi trước"). */
export const heldWords = (c: HeldCall) => (c.via === "git" ? {
  yes: trc("Đẩy code", "autopilot"), again: trc("Đẩy lại", "autopilot"), done: trc("Đã đẩy code", "autopilot"),
  running: tr("Synchro đang đẩy code"), failed: tr("Chưa đẩy được code"), unsure: tr("Không rõ đã đẩy code chưa"),
  look: tr("Xem trên repo đã có commit chưa rồi hãy đẩy lại."),
} : c.via || c.read ? {
  yes: tr("Chạy"), again: tr("Chạy lại"), done: tr("Đã chạy xong"), running: tr("Synchro đang chạy"),
  failed: tr("Chưa chạy được"), unsure: tr("Đã chạy nhưng không rõ kết quả"),
  look: tr("Lệnh có thể vẫn đang chạy. Xem đã có kết quả chưa rồi hãy chạy lại."),
} : {
  yes: tr("Gửi"), again: tr("Gửi lại"), done: tr("Đã gửi"), running: tr("Synchro đang gửi"),
  failed: tr("Chưa gửi được"), unsure: tr("Không rõ đã gửi chưa"),
  look: tr("Mở ứng dụng nhận xem đã có chưa rồi hãy bấm lại, để không gửi hai lần."),
});
/** Tên của một mục chờ duyệt: xin bấm trên trang thì nói rõ là bấm, khác với xin mở trang. */
export const askTitle = (p: Proposal) => (p.kind === "site" && (p.payload as { act?: boolean }).act
  ? tf("Bấm trên {host}", { host: p.title }) : p.title);
export const heldState = (p: Proposal) => (p.status === "pending" ? "" : p.status === "rejected"
  ? trc("Đã bỏ", "autopilot") : heldWords(p.payload as HeldCall)[p.status]);

export function HeldBody({ call, input, onEdit }: {
  call: HeldCall; input: Rec; onEdit?: (input: Rec) => void;
}) {
  const parts = sendParts({ ...call, input });
  const field = (f: SendField, k: string): ReactNode => {
    if (!onEdit || f.fixed) return <span key={k} className="auj-pre" data-notr>
      {f.name === "network" && f.value === "true" ? trc("Có", "autopilot") : f.value}</span>;
    const p = { className: "field", value: f.value, "aria-label": label(f), "data-notr": true,
      onChange: (e: { target: { value: string } }) => onEdit(withField(input, f, e.target.value)) };
    return f.key === "body" || f.name === "command" || f.name === "code" || f.value.length > 80
      ? <textarea key={k} {...p} rows={f.key === "body" || f.name === "code" ? 10 : 4} /> : <input key={k} {...p} />;
  };
  const git: [string, ReactNode][] = call.via !== "git" ? [] : [
    [trc("Repo", "autopilot"), <span key="r" data-notr>{call.repo || trc("Chưa rõ", "autopilot")}</span>],
    [trc("Nhánh", "autopilot"), <span key="b" data-notr>{call.branch || trc("Chưa rõ", "autopilot")}</span>],
    [trc("Commit", "autopilot"), <span key="c" className="auj-pre" data-notr>
      {call.commits?.join("\n") || call.head?.slice(0, 7)}</span>],
  ];
  return <>{parts.map((x, i) => <Fragment key={i}>
    <Facts rows={[
      [trc("Qua", "autopilot"), <span key="q" data-notr>{[x.app, x.act].filter(Boolean).join(", ")}</span>],
      ...(i ? [] : git), ...x.fields.map((f) => [label(f), field(f, f.path.join("."))] as [string, ReactNode]),
    ]} />
    {i < parts.length - 1 && <p className="auj-cons">{tf("Phần {a} trên {b}", { a: i + 2, b: parts.length })}</p>}
  </Fragment>)}</>;
}
