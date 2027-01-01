"use client";
import "./styles/bell.css";
// Danh sách thông báo của Synchro: bấm một dòng thì mở chữ của nó ngay tại chỗ, kèm nút tới đúng nơi xử lý.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./autopilot/api";
import { dayName, hm } from "./autopilot/clock";
import { tr, trc } from "./i18n";
import * as I from "./icons";
import { INBOX_CHANGED } from "./inboxcount";
import { Markdown } from "./md";
import { useApp } from "./store";

type Note = { run: string; title: string; text: string; at: number; read: boolean; link?: string };
/** Câu Synchro tự viết thì theo ngôn ngữ giao diện, từng dòng; chữ người khác gõ (bình luận, trả lời) thì giữ nguyên. */
const said = (n: Note) => (/^(app:|settings:Report)/.test(n.link ?? "") ? n.text
  : tr(n.text) !== n.text ? tr(n.text) : n.text.split("\n").map((l) => tr(l)).join("\n"));
const changed = () => window.dispatchEvent(new Event(INBOX_CHANGED));

function Go({ link, onClose }: { link: string; onClose: () => void }) {
  const { openSettings } = useApp(), i = link.indexOf(":"), kind = link.slice(0, i), to = link.slice(i + 1);
  if (kind === "settings") return <button type="button" className="btn" onClick={() => { onClose(); openSettings?.(to); }}>
    {tr(to === "Providers" ? "Mở phần model và gói" : "Mở Cài đặt")}</button>;
  if (kind === "app") return <a className="btn" target="_blank" rel="noopener" onClick={onClose}
    href={`/apps/${encodeURIComponent(to)}#comments`}>{tr("Mở bình luận")}</a>;
  return null;
}

/** at: thông báo cần mở sẵn (bấm từ dòng báo nổi hay thông báo của trình duyệt). */
export function BellList({ at, say, onClose }: { at: string; say: (m: string) => void; onClose: () => void }) {
  const [list, setList] = useState<Note[] | null>(null), [bad, setBad] = useState(false), [open, setOpen] = useState(at);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    setBad(false);
    api<{ items: Note[] }>("GET", "/api/autopilot?notices=1").then((r) => setList(r.items))
      .catch((e) => { console.warn("[bell] chưa tải được thông báo", e); setBad(true); });
  }, []);
  useEffect(load, [load]);
  useEffect(() => { if (at) setOpen(at); }, [at]);
  useEffect(() => { box.current?.focus(); }, []);
  const send = async (body: { read: string[] } | { remove: string[] }, next: (l: Note[]) => Note[]) => {
    const before = list ?? [];
    setList(next(before));
    try { await api("POST", "/api/autopilot", body); changed(); }
    catch (e) { setList(before); say(tr((e as Error).message)); }
  };
  const fresh = (list ?? []).filter((n) => !n.read);
  const read = (ids: string[]) => void send({ read: ids }, (l) => l.map((n) => (ids.includes(n.run)
    ? { ...n, read: true } : n)));
  // Mở chữ của một thông báo là đã đọc nó, dù mở bằng tay hay mở sẵn.
  const unread = fresh.find((n) => n.run === open)?.run;
  useEffect(() => { if (unread) read([unread]); }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="bell-list" ref={box} tabIndex={-1} aria-label={trc("Thông báo", "chuông")}>
    <header><b>{trc("Thông báo", "chuông")}</b>{fresh.length > 0 && <button type="button" className="bell-all"
      onClick={() => read(fresh.map((n) => n.run))}>{tr("Đánh dấu đã đọc hết")}</button>}</header>
    {bad && !list ? <p className="bell-none">{tr("Chưa tải được thông báo.")} <button type="button" className="bell-all"
      onClick={load}>{tr("Thử lại")}</button></p>
      : !list ? <p className="bell-none" aria-busy="true">{tr("Đang tải")}</p>
        : !list.length ? <p className="bell-none">{tr("Chưa có thông báo nào.")}</p>
          : <ul>{list.map((n) => <li key={n.run} className={`${open === n.run ? "open" : ""}${n.read ? "" : " new"}`}>
            <button type="button" className="bell-row" aria-expanded={open === n.run}
              onClick={() => setOpen(open === n.run ? "" : n.run)}>
              <span data-notr>{tr(n.title)}</span>
              <time>{dayName(n.at)} {hm(n.at)}</time></button>
            {open === n.run && <div className="bell-body">
              {n.text && <article className="mdx"><Markdown text={said(n)} say={say} />
              </article>}
              <div>{n.link && <Go link={n.link} onClose={onClose} />}
                <button type="button" className="icon-btn" aria-label={tr("Gỡ thông báo này")}
                  data-tip={tr("Gỡ thông báo này")} onClick={() => void send({ remove: [n.run] },
                    (l) => l.filter((x) => x.run !== n.run))}><I.Trash size={16} /></button></div></div>}
          </li>)}</ul>}
  </div>;
}
