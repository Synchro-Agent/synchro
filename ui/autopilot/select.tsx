"use client";
// Thanh hành động khi chọn nhiều, thay chỗ chân danh sách ở cả hai góc nhìn. Phần chọn dùng chung useBulk
// (ui/bulk.tsx).
import { useState } from "react";
import type { Bulk, BulkAct } from "../bulk";
import { tf, tr, trc } from "../i18n";
import { Spinner } from "../spinner";
import { useApp } from "../store";

export function PickBar<T>({ b, acts }: { b: Bulk<T>; acts: BulkAct<T>[] }) {
  const app = useApp(), [busy, setBusy] = useState("");
  const run = (a: BulkAct<T>) => {
    const items = b.picked;
    const go = async () => {
      setBusy(a.id);
      try { await a.run(items); b.exit(); } catch (e) { app.say(tr((e as Error).message)); }
      setBusy("");
    };
    const c = a.confirm?.(items);
    if (c) app.confirm(c.title, c.text, c.ok, () => { void go(); });
    else void go();
  };
  const full = b.count > 0 && b.count === b.total;
  return <div className="au-ft pick" role="toolbar" aria-label={tf("Đã chọn {n}", { n: b.count })}>
    <b role="status">{tf("Đã chọn {n}", { n: b.count })}</b>
    <button type="button" className="all" disabled={!b.total || !!busy} onClick={full ? b.none : b.all}>
      {tr(full ? "Bỏ chọn" : "Chọn tất cả")}</button><span className="au-gap" />
    {acts.map((a) => <button key={a.id} type="button" disabled={!b.count || !!busy || (!!a.when && !a.when(b.picked))}
      aria-busy={busy === a.id} onClick={() => run(a)}>{busy === a.id ? <Spinner className="art-spin sm" /> : a.icon}
      <span>{a.label}</span></button>)}
    <button type="button" className="fin" onClick={b.exit}>{trc("Xong", "autopilot")}</button>
  </div>;
}
