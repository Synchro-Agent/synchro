"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Thay đổi của phiên trên đám mây: một lượt hay cả phiên đã đổi những tệp nào, đổi thế nào. So với bản chụp lúc
// lượt bắt đầu (server/codesnap.ts), nên lượt đã tự commit vẫn xem được. Chỉ để xem.
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import type { FileChange, FilePatch } from "../../../shared/types/code";
import { useCodeUi, WsError, wsOp } from "../../wsclient";
import { MenuItem, MenuList } from "../desk/menu";
import type { PaneProps } from "../frame/panes";
import { Popper, useMenu } from "../menus";
import { baseName, openDoc, setAct } from "./filedocs";
import { DiffLines } from "./difflines";

/** Mã lượt; 0 là cả phiên. */
const WHOLE = 0;
type Arg = { path?: string; node?: number };
type Diff = { files: FileChange[] } | { none: "big" | "none" } | { bad: string };
const firstLine = (t: string) => t.trim().split("\n")[0].slice(0, 90);
const STATE: Record<FileChange["state"], () => string> = {
  new: () => trc("mới", "tệp"), edit: () => "", gone: () => trc("đã xóa", "tệp"),
};

function Patch({ sid, node, path }: { sid: number; node: number; path: string }) {
  const [p, setP] = useState<FilePatch | string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let dead = false;
    wsOp<FilePatch>("snap.patch", sid, { node, path }).then((r) => { if (!dead) setP(r); }, (e: Error) => {
      console.warn("[code-space] chưa đọc được thay đổi của tệp", e);
      if (!dead) setP(e.message);
    });
    return () => { dead = true; };
  }, [sid, node, path, n]);
  if (!p) return <div className="fp-note"><span className="cs-spin" aria-hidden />{tr("Đang tải…")}</div>;
  if (typeof p === "string") {
    return <div className="fp-note" role="alert"><span>{p}</span><button type="button" className="cs-chip"
      onClick={() => { setP(null); setN((x) => x + 1); }}><I.Retry size={13} />{tr("Thử lại")}</button></div>;
  }
  if (p.binary) return <div className="fp-note">{tr("Tệp nhị phân, không so sánh theo dòng được.")}</div>;
  if (!p.hunks.length) return <div className="fp-note">{trc("Tệp trống.", "codeSpace")}</div>;
  return <div className="cs-chg-p">{p.hunks.map((h) => (
    <section key={h.id}><div className="cs-chg-at" data-notr>{h.head.replace(/^@@[^@]*@@ ?/, "")
      || tf("Dòng {n}", { n: /\+(\d+)/.exec(h.head)?.[1] ?? "1" })}</div>
      <DiffLines className="fp-diff" lines={h.lines} /></section>
  ))}</div>;
}

function FileRow({ f, sid, node, first, stamp, onOpen }: {
  f: FileChange; sid: number; node: number; first: boolean; stamp: number; onOpen: () => void;
}) {
  const [open, setOpen] = useState(first);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (first) { setOpen(true); ref.current?.scrollIntoView({ block: "nearest" }); } }, [first]);
  const at = f.path.lastIndexOf("/") + 1;
  return (
    <div ref={ref} className="cs-chg-f" data-testid="cs-chg-file" data-state={f.state}>
      <div className="cs-chg-h">
        <button type="button" aria-expanded={open} title={f.path} onClick={() => setOpen(!open)}>
          <span className={`ag-chev ${open ? "on" : ""}`}><I.ChevronR size={11} /></span>
          <span className="cs-chg-n" data-notr><b>{f.path.slice(at)}</b>{at > 0 && <i>{f.path.slice(0, at - 1)}</i>}
          </span>
          {f.state !== "edit" && <em>{STATE[f.state]()}</em>}
          {!f.binary && <span className="cs-diffn"><span className="cs-add">+{f.add}</span>{" "}
            <span className="cs-del">−{f.del}</span></span>}</button>
        {f.state !== "gone" && <button type="button" className="cs-icon" data-testid="cs-chg-open" onClick={onOpen}
          aria-label={tf("Mở {name}", { name: baseName(f.path) })} title={trc("Mở tệp", "codeSpace")}>
          <I.External size={14} /></button>}
      </div>
      {open && <Patch key={stamp} sid={sid} node={node} path={f.path} />}
    </div>
  );
}

function Which({ node, set, turns, name }: {
  node: number; set: (n: number) => void; turns: { id: number; text: string }[]; name: string;
}) {
  const m = useMenu();
  const btn = useRef<HTMLButtonElement>(null);
  const pick = (n: number) => () => { m.setOpen(false); set(n); };
  return (
    <div ref={m.ref} className="cs-pop-anchor cs-chg-w">
      <button ref={btn} type="button" className="cs-chip" data-testid="cs-chg-which" aria-haspopup="menu"
        aria-expanded={m.open} onClick={() => m.setOpen(!m.open)}>
        <span className="cs-ell" data-notr={node !== WHOLE || undefined}>{name}</span><I.Chevron size={12} /></button>
      {m.open && <Popper anchor={btn}><MenuList close={() => m.setOpen(false)} from={btn}>
        <MenuItem icon={<I.Layers size={15} />} label={trc("Cả phiên", "codeSpace")}
          checked={node === WHOLE} testid="cs-chg-whole"
          onPick={pick(WHOLE)} />
        {turns.map((t) => <MenuItem key={t.id} icon={<I.Sparkle size={15} />} checked={node === t.id}
          label={firstLine(t.text) || trc("Một lượt", "codeSpace")} testid="cs-chg-turn" onPick={pick(t.id)} />)}
      </MenuList></Popper>}
    </div>
  );
}

export function ChangesPane({ sid, active, arg, c, say }: PaneProps) {
  const want = arg as Arg | undefined;
  const turns = c.turns();
  const [node, setNode] = useState<number>(want?.node ?? turns.at(-1)?.id ?? WHOLE);
  const [path, setPath] = useState(want?.path);
  const [diff, setDiff] = useState<Diff | null>(null);
  // Các lượt còn bản chụp: lượt cũ hơn thì không chọn được nữa.
  const [kept, setKept] = useState<number[]>([]);
  const [stamp, setStamp] = useState(0);
  const running = useCodeUi((s) => !!s.status?.running);
  useEffect(() => { if (want) { setNode(want.node ?? WHOLE); setPath(want.path); } }, [want]);
  const last = turns.at(-1)?.id ?? WHOLE, lastRef = useRef(last), sidRef = useRef(sid);
  // Phiên khác hay lượt mới: xem lượt mới nhất, trừ khi đang xem cả phiên.
  useEffect(() => {
    if (sidRef.current !== sid) { setNode(last); setPath(undefined); setDiff(null); }
    else if (last !== lastRef.current) setNode((n) => (n === WHOLE ? n : last));
    sidRef.current = sid; lastRef.current = last;
  }, [sid, last]);
  const turnNo = useRef(0);
  const load = useCallback(async () => {
    if (sid === null) return;
    // Đổi lượt trong lúc đang đọc: câu trả lời của lượt trước tới sau thì bỏ.
    const me = ++turnNo.current;
    try {
      const [d, t] = await Promise.all([wsOp<{ files: FileChange[] }>("snap.diff", sid, { node }),
        wsOp<{ turns: number[] }>("snap.turns", sid)]);
      if (turnNo.current !== me) return;
      setDiff(d); setKept(t.turns); setStamp(Date.now());
    } catch (e) {
      if (turnNo.current !== me) return;
      const none = e instanceof WsError ? e.extra.snap : undefined;
      if (!none) console.warn("[code-space] chưa đọc được thay đổi", e);
      setDiff(none ? { none } : { bad: (e as Error).message });
    }
  }, [sid, node]);
  useEffect(() => { setDiff(null); }, [sid, node]);
  // Lượt đang chạy thì tệp còn đổi: đọc lại khi lượt xong, và mỗi lần khung hiện ra.
  useEffect(() => { if (active) void load(); }, [active, load, c.busy]);

  const files = diff && "files" in diff ? diff.files : [];
  const add = files.reduce((n, f) => n + f.add, 0), del = files.reduce((n, f) => n + f.del, 0);
  const mine = turns.find((t) => t.id === node);
  const name = node === WHOLE ? trc("Cả phiên", "codeSpace")
    : firstLine(mine?.text ?? "") || trc("Một lượt", "codeSpace");
  const pickable = [...turns].reverse().filter((t) => t.id === node || kept.includes(t.id));
  const open = (p: string) => {
    if (sid === null) return;
    c.openPane("files");
    void openDoc(sid, p, false, say).then(() => setAct(sid, p));
  };
  const first = files.some((f) => f.path === path) ? path : files[0]?.path;
  const say1 = !diff ? null : "bad" in diff ? diff.bad : "none" in diff
    ? diff.none === "big" ? tr("Thư mục của phiên quá lớn nên Levitate không chụp lại thay đổi của từng lượt.")
      : node === WHOLE ? tr("Chưa có lượt nào sửa tệp trong phiên này.")
      // Lượt không gọi công cụ nào (mất mạng, chỉ trả lời) chưa từng có bản chụp để mà mất.
      : mine?.idle ? tr("Lượt này không đổi tệp nào.")
      : tr("Levitate không còn bản chụp của lượt này.")
    : files.length ? null : node === WHOLE ? tr("Phiên này chưa đổi tệp nào.") : tr("Lượt này không đổi tệp nào.");
  return (
    <div className="cs-chg" data-testid="cs-changes">
      <div className="cs-chg-top">
        <Which node={node} set={(n) => { setNode(n); setPath(undefined); }} turns={pickable} name={name} />
        {!!files.length && <span className="cs-muted cs-small" data-testid="cs-chg-sum">
          {tf("{n} tệp", { n: files.length })} <span className="cs-add">+{add}</span>{" "}
          <span className="cs-del">−{del}</span></span>}
      </div>
      <div className="cs-chg-l">
        {!diff ? <div className="fp-note"><span className="cs-spin" aria-hidden />
          {running ? tr("Đang tải…") : tr("Đang bật workspace…")}</div>
          : say1 ? <div className="fp-note" data-testid="cs-chg-none"><span>{say1}</span>
            {"bad" in diff && <button type="button" className="cs-chip" onClick={() => void load()}>
              <I.Retry size={13} />{tr("Thử lại")}</button>}
            {node !== WHOLE && !("bad" in diff) && !("none" in diff && diff.none === "big")
              && <button type="button" className="cs-chip" data-testid="cs-chg-all"
                onClick={() => setNode(WHOLE)}>{tr("Xem cả phiên")}</button>}</div>
          : files.map((f) => <FileRow key={`${node}:${f.path}`} f={f} sid={sid!} node={node} stamp={stamp}
            first={f.path === first} onOpen={() => open(f.path)} />)}
      </div>
    </div>
  );
}
