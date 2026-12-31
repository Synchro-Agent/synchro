"use client";
// Thứ các công cụ làm ra: danh sách của lần mở này (còn nguyên khi sang công cụ khác), đổi một sản phẩm thành làn của
// bàn nghe, hàng Gần đây ở trang trống, và lần chạy đang chờ ElevenLabs.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fileDuration } from "../audioplayer";
import { locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { useApp } from "../store";
import { userScope } from "../userscope";
import { ago, api, del, fmtDur, itemTitle, langLabel, useItems, type Item } from "./client";
import { fmtClockOf } from "../../shared/speech/fmt";
import type { ItemExtra } from "../../shared/types/speechfollow";
import type { DeckProps, Lane } from "./deck";
import { useFrameInfo } from "./frame";
import { Mini } from "./history";
import { hush, player } from "./player";
import { OtherFile, SourceRow, fits, sizeText, useSourceFile, type SourceProps } from "./source";
import type { Peaks } from "./wave";
import type { Words } from "./words";

/** Tiếng động ghi độ dài ở duration, nhạc ở seconds, còn lại ở dur. */
export const secOfItem = (it: Item) => Number(it.meta.dur ?? it.meta.seconds ?? it.meta.duration ?? 0) || undefined;
const plays = (it: Item) => !!it.url && /^(audio|video)\//.test(it.mime ?? "");
export function itemLane(it: Item, o: Partial<Lane> & { name: string }): Lane {
  const m = it.meta as { peaks?: Peaks; words?: Words; text?: string };
  return { id: it.id, title: itemTitle(it), sec: secOfItem(it),
    ...(plays(it) ? { src: it.url!, dl: { url: it.url! } } : {}),
    peaks: m.peaks, ...(typeof m.text === "string" ? { words: m.words, text: m.text } : {}), ...o };
}

// ---- làm ra trong lần mở này ----
type Shelf = { uid: string | null; items: Item[]; active: string; fresh: string; since: number; err: string };
const shelves = new Map<string, Shelf>();
const subs = new Set<() => void>();
/** Công cụ còn đang mở không: việc xong sau khi đã sang chỗ khác thì chỉ báo, không tự phát tiếng. */
function useHere() {
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  return here;
}
const watch = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const EMPTY: Shelf = { uid: null, items: [], active: "", fresh: "", since: 0, err: "" };
const shelf = (k: string) => { const s = shelves.get(k); return s && s.uid === userScope() ? s : EMPTY; };
const put = (k: string, p: Partial<Shelf>) => {
  shelves.set(k, { ...shelf(k), uid: userScope(), ...p });
  subs.forEach((f) => f());
};
/** Mở một sản phẩm cũ trong bàn nghe của công cụ k. */
export const openMade = (k: string, it: Item) => {
  const { items } = shelf(k);
  put(k, { items: items.some((x) => x.id === it.id) ? items : [it, ...items], active: it.id, fresh: "" });
};
/** k: tên riêng của công cụ. Bản mới nhất đứng đầu và được chọn. */
export function useMade(k: string, say: (m: string) => void) {
  const s = useSyncExternalStore(watch, () => shelf(k), () => EMPTY), app = useApp(), here = useHere();
  const home = useFrameInfo().tab.k;
  const add = (it: Item) => {
    put(k, { items: [it, ...shelf(k).items.filter((x) => x.id !== it.id)], active: it.id, fresh: it.id });
    if (!here.current) { say(tf("Đã xong “{name}”", { name: itemTitle(it) })); return; }
    // Người dùng vừa bấm nút tạo và đang chờ nghe: phát luôn, trình duyệt chặn thì bản vẫn nằm sẵn đó.
    if (plays(it)) { player.load(it.url!, { title: itemTitle(it), home, sec: secOfItem(it) }); player.play(); }
  };
  const remove = (it: Item) => app.confirm("Xóa bản này?", "Bản này và tệp của nó sẽ bị xóa, không hoàn tác được.",
    "Xóa",
    () => del("items", it.id).then(() => {
      if (player.now().src === it.url) player.close();
      put(k, { items: shelf(k).items.filter((x) => x.id !== it.id) });
    }).catch((e: Error) => say(e.message)));
  const setItems = useCallback((f: (l: Item[]) => Item[]) => put(k, { items: f(shelf(k).items) }), [k]);
  return { items: s.items, active: s.active, fresh: s.fresh, add, remove, setItems, open: (it: Item) => openMade(k, it),
    setActive: (id: string) => put(k, { active: id, fresh: "" }),
    clear: () => put(k, { items: [], active: "", fresh: "" }) };
}
export type Made = ReturnType<typeof useMade>;
/** A, B, C… cho các bản cùng một lời tả; quá 26 bản thì đánh số. */
export const takeName = (i: number) => trc("Bản {n}", "Speech")
  .replace("{n}", i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

// ---- hàng Gần đây ----
/** Hôm nay thì giờ, cũ hơn thì ngày: đủ ngắn cho cột cuối. */
const when = (t: number) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    : d.toLocaleDateString(locale(), { day: "numeric", month: "numeric" });
};
/** Dưới một giây thì ghi cả phần mười, để tiếng động ngắn không thành 0:00 hay 0:01. */
const lasts = (sec?: number) => (!sec ? "" : sec < 1 ? fmtClockOf(sec, sec, locale()) : fmtDur(sec));
/** Điều đáng biết nhất về một bản, ngoài tên: giọng, số người nói, thứ tiếng, số phần. */
const gist = ({ meta: m }: Item) => (m.voiceName ? String(m.voiceName)
  : Array.isArray(m.speakers) && m.speakers.length > 1 ? tf("{n} người nói", { n: m.speakers.length })
    : m.target ? langLabel(m.target) : m.stems ? tf("{n} phần", { n: Number(m.stems) }) : "");
/** Tên cuộc gọi kèm sẵn ngày giờ, mà hàng này đã có cột ngày: chỉ giữ tên. */
const shortTitle = (it: Item) => (it.kind === "call" ? itemTitle(it).split(" · ")[0] : itemTitle(it));
export function Recent({ kinds, icon, title = "Gần đây", onOpen, take = 4 }: {
  kinds: string[]; icon: string; title?: string; onOpen: (it: Item) => void; take?: number;
}) {
  const [items] = useItems(kinds);
  if (!items?.length) return null;
  return (
    <>
      <h2>{title}</h2>
      {items.slice(0, take).map((it) => (
        <button key={it.id} type="button" className="sx-hr" onClick={() => onOpen(it)}><PhIcon ph={icon} size={16} />
          <span className="cut" data-notr>{shortTitle(it)}</span>
          <small className="cut" data-notr>{gist(it)}</small>
          {plays(it) && (it.meta as ItemExtra).peaks?.length
            ? <Mini peaks={(it.meta as ItemExtra).peaks!} sec={secOfItem(it) ?? 0} /> : <span />}
          <small className="num">{lasts(secOfItem(it))}</small>
          <small className="num">{when(it.createdAt)}</small></button>))}
    </>
  );
}
/** Đọc đủ dữ liệu của một sản phẩm (bản chép, lời thoại). */
export const readItem = <T,>(id: string) => api<{ item: Item; data: T | null }>(`items?id=${encodeURIComponent(id)}`);

// ---- một lần chạy ----
const waits = new Map<string, AbortController>();
/**
 * Một việc đang chờ của công cụ k. Sang công cụ khác thì việc vẫn chạy và đồng hồ vẫn đúng khi quay lại. stop chỉ thôi
 * chờ: ElevenLabs đã nhận việc thì vẫn làm xong và lưu vào Đã tạo.
 */
export function useJob(k: string, say: (m: string) => void) {
  const s = useSyncExternalStore(watch, () => shelf(k), () => EMPTY);
  const run = async (f: (signal: AbortSignal) => Promise<void>) => {
    if (waits.has(k)) return;
    const me = new AbortController();
    waits.set(k, me);
    put(k, { since: Date.now(), err: "" });
    let err = "";
    try { await f(me.signal); } catch (e) { err = (e as Error).message; }
    if (waits.get(k) !== me) return;
    waits.delete(k);
    put(k, { since: 0, err });
  };
  const stop = () => {
    waits.get(k)?.abort();
    waits.delete(k);
    put(k, { since: 0 });
    say("Đã thôi chờ. Bản đang làm dở sẽ vào Đã tạo khi xong.");
  };
  return { on: !!s.since, busy: s.since ? { since: s.since, stop } : null, err: s.err,
    setErr: (err: string) => put(k, { err }),
    run, stop };
}
export type Job = ReturnType<typeof useJob>;
/** Làn của lần đang chạy, hoặc của lần vừa hỏng kèm nút Thử lại. */
export const jobLane = (job: Job, o: { name: string; title: string; note?: string; again?: () => void }): Lane[] => {
  const l = { id: "run", name: o.name, title: o.title };
  if (job.on) return [{ ...l, run: { part: null, note: o.note ?? tr("Rời trang vẫn chạy.") } }];
  return job.err ? [{ ...l, err: { text: job.err, retry: o.again } }] : [];
};
export const sendForm = <T,>(op: string, fd: FormData, signal?: AbortSignal) =>
  api<T>(op, { method: "POST", body: fd, signal });
export const sendJson = <T,>(op: string, body: unknown, signal?: AbortSignal) => api<T>(op, { method: "POST", signal,
  headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const Failed = ({ text }: { text: string }) => (
  <p className="sx-err" role="alert"><PhIcon ph="warning-circle" size={16} /><span>{text}</span></p>
);

// ---- tệp nguồn ----
// Một địa chỉ cho tệp đang giữ: đổi tệp thì địa chỉ cũ được thu hồi, trừ khi nó còn đang phát.
let held: { file: File; url: string } | null = null;
export function fileUrl(f: File): string {
  if (held?.file === f) return held.url;
  if (held && player.now().src !== held.url) URL.revokeObjectURL(held.url);
  held = { file: f, url: URL.createObjectURL(f) };
  return held.url;
}
/** Độ dài của tệp, giây; 0 khi chưa biết. */
export function useFileSec(file: File | null) {
  const [got, setGot] = useState<{ file: File; sec: number } | null>(null);
  useEffect(() => {
    if (!file) return;
    let live = true;
    void fileDuration(file).then((sec) => live && setGot({ file, sec }));
    return () => { live = false; };
  }, [file]);
  return got && got.file === file ? got.sec : 0;
}
/** Lấy một sản phẩm đã có làm nguồn cho công cụ khác. */
export async function fileOfItem(it: Item): Promise<File> {
  const r = await fetch(it.url!);
  if (!r.ok) throw new Error(tr("Không đọc được tệp này. Thử lại."));
  const b = await r.blob(), type = (it.mime || b.type).split(";")[0];
  const ext = /wav/.test(type) ? "wav" : /mp4|m4a/.test(type) ? "m4a" : "mp3";
  return new File([b], `${itemTitle(it).replace(/\.[a-z0-9]{2,4}$/i, "").slice(0, 80)}.${ext}`, { type });
}
/** Tệp gửi sang Nhân bản giọng: trang đó nhận khi mở, một lần. */
let clone: File | null = null;
export const toClone = (f: File) => { clone = f; };
export const takeClone = () => { const f = clone; clone = null; return f; };

const origin = new Map<string, File>();
const NEVER = () => {};
/**
 * Khung của các công cụ sửa một tệp (đổi giọng, lọc, tách nhạc, nhạc cho video): tệp đang giữ, những bản làm từ chính
 * tệp đó, và một sản phẩm cũ mở từ Đã tạo (khi ấy không còn tệp gốc để so).
 */
export function useFileTool(k: string, accept: string, say: (m: string) => void) {
  const [any, setFile] = useSourceFile(), made = useMade(k, say), job = useJob(k, say);
  const file = any && fits(any, accept) ? any : null, sec = useFileSec(file);
  const at = made.items.find((x) => x.id === made.active), old = at && !origin.has(at.id) ? at : null;
  const items = old ? [old] : file ? made.items.filter((x) => origin.get(x.id) === file) : [];
  const { phone, tab } = useFrameInfo();
  const take = (f: File) => { hush(tab.k); job.setErr(""); made.setActive(""); setFile(f); };
  const source = { accept, onFile: take };
  const has = !!file || !!old;
  const other = () => { hush(tab.k); job.setErr(""); made.setActive(""); setFile(null); };
  return {
    file, sec, made, job, old, items, has, source,
    fresh: other,
    added: (it: Item) => { if (file) origin.set(it.id, file); made.add(it); },
    /** Hàng nguồn ở đầu trang. Máy tính không cần: tên tệp và nút Tệp khác nằm ở đầu bàn nghe. */
    row: (extra?: React.ReactNode) => (!phone ? null
      : <SourceRow name={old ? itemTitle(old) : file?.name ?? ""} source={source} onOther={other}
        info={old ? [secOfItem(old) && fmtDur(secOfItem(old)!), ago(old.createdAt)].filter(Boolean).join(" · ")
          : [sec ? fmtDur(sec) : "", file ? sizeText(file.size) : ""].filter(Boolean).join(" · ")}>{extra}</SourceRow>),
    src: (name = tr("Bản gốc")): Lane[] => (file && !old
      ? [{ id: "src", name, title: file.name, src: fileUrl(file), sec }] : []),
    deck: (lanes: Lane[], o: Partial<DeckProps> = {}): DeckProps => {
      const cur = lanes.find((l) => l.id === made.active) ?? lanes[0];
      return { lanes, keep: "time", active: cur?.id, onActive: made.setActive, ...o,
        ...(phone ? { title: cur?.name }
          : { actions: <>{o.actions}<OtherFile onOther={other} source={source} /></> }) };
    },
    drop: (title: string, note: React.ReactNode,
      o: Partial<SourceProps> & { recent?: React.ReactNode } = {}): DeckProps => {
      const { recent, ...src } = o;
      return { lanes: [], onActive: NEVER, drop: { title, note, source: { ...source, ...src }, recent } };
    },
  };
}
