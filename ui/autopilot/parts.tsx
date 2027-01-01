"use client";
// Các mảnh dùng chung của khung đọc: liên kết tới việc, dòng nhắc có nút, bảng tên và giá trị, ghi chú của lần chạy.
import { Fragment, useState, type ReactNode } from "react";
import { tf, tr } from "../i18n";
import * as I from "../icons";
import { Spinner } from "../spinner";
import { Mark, type MarkState } from "./marks";
import type { RunLine } from "./history";
import type { Item, Proposal, Task } from "./types";

/** Đi tới chỗ khác trong Autopilot từ khung đọc. */
export type Go = {
  job: (id: string, part?: "model") => void; run: (run: string, at?: number) => void;
  need: (id: string) => void;
};

/** Việc đã xóa thì chỉ còn tên, không phải liên kết. */
export const JobLink = ({ task, title, go }: { task?: Task; title: string; go: Go }) => (task
  ? <button type="button" className="auj-lk" data-notr onClick={() => go.job(task.id)}>{title}</button>
  : <span data-notr>{title}</span>);

export const Ask = ({ st, title, sub, label, onGo }: {
  st: MarkState; title: string; sub?: string; label: string; onGo: () => void;
}) => <div className="auj-ask"><Mark st={st} /><span className="au-tx"><b data-notr>{title}</b>
  {sub && <span>{sub}</span>}</span><button type="button" className="btn sm" onClick={onGo}>{label}</button></div>;

const ASKED: Record<Proposal["status"], [string, MarkState]> = {
  pending: ["Lần chạy này đang chờ bạn quyết", "ask"], running: ["Synchro đang làm", "running"],
  done: ["Đã duyệt", "done"], rejected: ["Đã bỏ qua", "stopped"],
  failed: ["Đã cho phép nhưng công cụ báo lỗi", "error"], unsure: ["Không rõ đã gửi chưa", "error"],
};
/** Các đề xuất gửi từ một lần chạy. */
export const Asks = ({ asks, go }: { asks: Proposal[]; go: Go }) => asks.map((a) => <Ask key={a.id} title={a.title}
  st={ASKED[a.status][1]} sub={tr(ASKED[a.status][0])} label={tr("Xem")} onGo={() => go.need(a.id)} />);

export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (rows.length ? <dl className="auj-kv">
  {rows.map(([k, v], i) => <Fragment key={i}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl> : null);

/** Phần phụ gập lại dưới tờ việc; n là số mục bên trong. */
export function Fold({ label, n, children }: { label: string; n: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <section className={`auj-trust${open ? " open" : ""}`}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="auj-tt">{label} <em>{n}</em></span><I.Chevron size={14} /></button>
    {open && children}</section>;
}

/** Nút gửi lệnh: khóa tới khi máy chủ trả lời, bấm đúp không gửi hai lệnh. */
export function Send({ onSend, icon, dark, ghost, label, off }: {
  onSend: () => Promise<unknown>; label: string; icon?: ReactNode; dark?: boolean; ghost?: boolean; off?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const go = () => { setBusy(true); void onSend().finally(() => setBusy(false)); };
  return <button type="button" className={`btn${dark ? " dark" : ghost ? " ghost" : ""}`} disabled={busy || off}
    aria-busy={busy} onClick={go}>{busy ? <Spinner className="art-spin sm" /> : icon}{label}</button>;
}

const RETRY = /^Thử lại lần (\d+)\/\d+ vì /;
/** Số lần Synchro đã tự thử lại trước lần chạy này (máy chủ ghi trong ghi chú của lần chạy). */
export const triesOf = (x: Pick<Item, "note">) => (
  Number(x.note?.split("\n").map((l) => RETRY.exec(l)?.[1]).find(Boolean) ?? 0));
/** Ghi chú của lần chạy, dịch từng dòng. skip: dòng đã nói ở chỗ khác của khung. */
export function Note({ x, skip }: { x: Pick<Item, "note">; skip?: RegExp }) {
  const lines = (x.note ?? "").split("\n").filter((l) => l && !skip?.test(l));
  return lines.length ? <p className="auj-note" data-notr>{lines.map((l) => tr(l)).join(" ")}</p> : null;
}
export const SAID_IN_FACTS = /^(?:Thử lại lần \d+\/\d+ vì |Lần này đã bắt đầu: )/;

/** Lần chạy của việc này thường mất bao lâu, tính từ các lần đã xong. 0: chưa biết. */
export function usual(runs: RunLine[] | null) {
  const l = (runs ?? []).filter((r) => r.status === "done" && r.end);
  return l.length ? l.reduce((n, r) => n + r.end! - r.at, 0) / l.length : 0;
}
export const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const tries = (n: number) => tf("{n} lần thử", { n });
