"use client";
// Nhịp của một việc: mỗi cột một lần chạy, cao theo thời gian chạy, lần chưa xong màu đỏ. Bấm cột để sang lần đó.
import { tf, trc } from "../i18n";
import * as I from "../icons";
import { dm, dur, hm } from "./clock";
import type { RunLine } from "./history";

const MOST = 30;
/** cur: lần đang xem, có thêm hai mũi tên và số tổng. wide: ở tờ việc, giãn hết hàng, có ngày đầu và ngày cuối. */
export function Rhythm({ runs, cur, onGo, wide }: {
  runs: RunLine[]; cur?: string; onGo: (run: string) => void; wide?: boolean;
}) {
  const l = runs.filter((r) => r.status !== "running").sort((a, b) => a.at - b.at).slice(-MOST);
  if (l.length < 2) return null;
  const took = l.filter((r) => r.end).map((r) => r.end! - r.at);
  const avg = took.length ? took.reduce((a, b) => a + b, 0) / took.length : 0;
  const tall = (r: RunLine) => (r.end && avg ? Math.round(Math.min(100, Math.max(22, (r.end - r.at) / avg * 56))) : 40);
  const i = l.findIndex((r) => r.run === cur), bad = l.filter((r) => r.status === "error").length;
  const say = (r: RunLine) => `${dm(r.at)} ${hm(r.at)}${r.status === "error"
    ? `, ${trc("Chưa xong", "autopilot").toLowerCase()}`
    : r.end ? `, ${dur(r.end - r.at)}` : ""}`;
  const bars = <div className="au-bars">{l.map((r) => <button key={r.run} type="button" tabIndex={-1} data-tip={say(r)}
    className={`${r.status}${r.run === cur ? " on" : ""}`} aria-label={say(r)} onClick={() => onGo(r.run)}>
    <i style={{ height: `${tall(r)}%` }} /></button>)}</div>;
  if (wide) {
    return <div className="au-rhw" style={{ maxWidth: Math.max(180, l.length * 20) }}>{bars}
      <div className="au-rhx au-num"><span>{dm(l[0].at)}</span><span>{dm(l[l.length - 1].at)}</span></div></div>;
  }
  const step = (r: RunLine | undefined, name: string, key: string, icon: React.ReactNode, k: string) => (
    <button type="button" className="icon-btn" disabled={!r} data-step={k} aria-label={name}
      data-tip={`${name}  ${key}`} onClick={() => r && onGo(r.run)}>{icon}</button>);
  return <div className="au-rh">
    {step(i > 0 ? l[i - 1] : undefined, trc("Lần trước", "autopilot"), "←", <I.ChevronL size={14} />, "prev")}{bars}
    {step(i >= 0 ? l[i + 1] : undefined, trc("Lần sau", "autopilot"), "→", <I.ChevronR size={14} />, "next")}
    <span className="au-cap">{tf("{n} lần gần nhất", { n: l.length })}{bad
      ? `, ${tf("{n} chưa xong", { n: bad })}` : ""}</span></div>;
}
