"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Kết quả một phần của nhóm: chữ thành viên đã nộp và bản vá của nó theo từng tệp. Bản chụp của nhóm không mang chữ này
// nên chỉ hỏi máy chủ khi người dùng mở; máy chủ giữ một thời gian ngắn, hết thì nói rõ.
import { useEffect, useMemo, useState } from "react";
import * as I from "../../icons";
import { tf, tr } from "../../i18n";
import { Markdown, MdHost } from "../../md";
import { patchFiles, withoutPatch, type PatchFile } from "./workflow";

type Got = { text: string; diff: string } | { error: string };
const kept = new Map<string, Got>();

function File({ f, onReview }: { f: PatchFile; onReview?: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cs-wf-file">
      <div className="cs-wf-file-h">
        <button type="button" className="cs-wf-file-b" aria-expanded={open} onClick={() => setOpen(!open)}>
          <I.ChevronR size={11} /><span className="cs-wf-path" data-notr title={f.path}>{f.path}</span>
          <span className="cs-diffn" data-notr><span className="cs-add">+{f.add}</span>{" "}
            <span className="cs-del">−{f.del}</span></span></button>
        {onReview && <button type="button" className="cs-fold-a" data-testid="cs-part-review"
          onClick={() => onReview(f.path)}>{tr("Xem")}</button>}
      </div>
      {open && <pre className="cs-wf-diff" data-notr>{f.rows.map((r, i) => (
        <span key={i} data-k={r.k}>{r.k === "add" ? "+" : r.k === "del" ? "−"
          : r.k === "at" ? "" : " "}{r.text}{"\n"}</span>
      ))}</pre>}
    </div>
  );
}

export function PartResult({ run, part, stamp, onReview, say }: {
  run: string; part: string;
  /** Đổi khi phần được nộp lại: hỏi lại bản mới. */
  stamp: string; onReview?: (path: string) => void; say: (m: string) => void;
}) {
  const key = `${run} ${part} ${stamp}`;
  const [got, setGot] = useState<Got | null>(() => kept.get(key) ?? null);
  useEffect(() => {
    const have = kept.get(key);
    setGot(have ?? null);
    if (have) return;
    let on = true;
    void (async () => {
      let r: Got;
      try {
        const res = await fetch(`/api/orchestra?id=${encodeURIComponent(run)}&part=${encodeURIComponent(part)}`,
          { cache: "no-store" });
        r = (await res.json()) as Got;
        if (res.ok) kept.set(key, r);
        if (kept.size > 40) kept.delete(kept.keys().next().value!);
      } catch (e) {
        console.warn("[levitate] kết quả của một phần:", (e as Error).message);
        r = { error: "Chưa lấy được kết quả. Thử lại sau." };
      }
      if (on) setGot(r);
    })();
    return () => { on = false; };
  }, [key, run, part]);
  const files = useMemo(() => (got && "text" in got ? patchFiles(got.diff) : []), [got]);
  if (!got) return <div className="cs-wf-res cs-muted" role="status">{tr("Đang lấy kết quả…")}</div>;
  if ("error" in got) return <div className="cs-wf-res cs-muted" data-testid="cs-part-gone">{tr(got.error)}</div>;
  const text = withoutPatch(got.text);
  return (
    <div className="cs-wf-res" data-testid="cs-part-result">
      {text && <div className="cs-md cs-wf-text" data-notr>
        <MdHost value><Markdown text={text} say={say} /></MdHost></div>}
      {files.length > 0 && <div className="cs-wf-files" aria-label={tf("{n} tệp trong bản vá", { n: files.length })}>
        {files.map((f) => <File key={f.path} f={f} onReview={onReview} />)}</div>}
      {!text && !files.length && <span className="cs-muted">{tr("Phần này không để lại chữ nào.")}</span>}
    </div>
  );
}
