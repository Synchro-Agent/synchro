"use client";
// Trang Đã tạo: mọi thứ Speech làm ra, xếp theo ngày; việc còn đang chạy đứng trên cùng. Tìm theo chữ hoặc giọng, lọc
// theo loại, chọn nhiều để tải hay xóa. Bấm một hàng thì mở nó ở đúng công cụ đã làm ra nó.
import { useCallback, useEffect, useRef, useState } from "react";
import { locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { useApp } from "../store";
import { Spinner } from "../spinner";
import { api, del, download, fmtDur, itemTitle, langLabel, type Item } from "./client";
import { fmtClockOf } from "../../shared/speech/fmt";
import { Find, Option } from "./controls";
import { dubPart } from "./dub";
import { useFrameInfo } from "./frame";
import { useLaneMenu } from "./lanemenu";
import { plays, secOfItem } from "./made";
import { player, usePlaying } from "./player";
import { nameOf } from "./help";
import { MenuButton, MenuItem, Stage } from "./shell";
import { TABS, type Tab } from "./tabs";
import { useWave } from "./wavekeep";

const PAGE = 40;
export const tabOfKind = (kind: string): Tab | undefined => TABS.find((t) => t.kinds?.includes(kind));
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

/** Độ dài của một bản. Dưới một giây thì ghi cả phần mười, để tiếng động ngắn không thành 0:00 hay 0:01. */
export function Lasts({ it }: { it: Item }) {
  const box = useRef<HTMLElement>(null), { sec } = useWave(it, secOfItem(it), box);
  return <small className="num" ref={box}>{!sec ? "" : sec < 1 ? fmtClockOf(sec, sec, locale()) : fmtDur(sec)}</small>;
}
function dayOf(t: number): string {
  const d = new Date(t), today = new Date(), last = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return tr("Hôm nay");
  if (d.toDateString() === last.toDateString()) return tr("Hôm qua");
  return d.toLocaleDateString(locale(), { day: "numeric", month: "long",
    ...(d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}
const clock = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit",
  hourCycle: "h23" });

const WORK: Record<string, string> = { dub: "Đang lồng tiếng", podcast: "Đang làm podcast", book: "Đang đọc sách",
  native: "Đang chuẩn bị bài đọc", more: "Công cụ mới đang chạy" };
/** Một việc dài ở ElevenLabs: phần đã xong và còn bao lâu, khi họ báo. */
function Running({ it, onClick }: { it: Item; onClick: () => void }) {
  const { part: guess, left } = dubPart(it, Date.now()), told = Number(it.meta.part), part = told > 0 ? told : guess;
  return (
    <div className="sx-it">
      <span className="dm"><PhIcon ph={tabOfKind(it.kind)?.icon ?? "sparkle"} /></span>
      <button type="button" className="nm" onClick={onClick}><b className="cut" data-notr>{itemTitle(it)}</b>
        <small className="cut">{tr(WORK[it.kind])}{it.meta.target ? ` · ${langLabel(it.meta.target)}`
          : ""}</small></button>
      {part !== null && <i className="sx-meter" style={{ "--p": part } as React.CSSProperties} />}
      <small className="num tg">{left > 0 ? tf("còn {n} phút", { n: Math.max(1, Math.ceil(left / 60)) })
        : part === null ? "" : `${Math.round(part * 100)}%`}</small>
    </div>
  );
}
function PlayItem({ it, title }: { it: Item; title: string }) {
  const on = usePlaying(it.url);
  return <button type="button" className="sx-play sm" aria-label={on ? tf("Dừng nghe {name}", { name: title })
    : tf("Phát {name}", { name: title })}
    onClick={() => player.toggle(it.url!, { title, home: "made", sec: secOfItem(it) })}>
    <PhIcon ph={on ? "pause" : "play"} size={16} /></button>;
}

/** jobs: việc dài đang chạy, đứng trên cùng. onPick: mở trang Công cụ khi chưa có gì. */
export function Created({ jobs, say, onOpen, onPick }: {
  jobs: Item[]; say: (m: string) => void; onOpen: (it: Item) => void; onPick: () => void;
}) {
  const app = useApp(), { phone, other } = useFrameInfo(), extra = useLaneMenu();
  const [items, setItems] = useState<Item[] | null>(null), [more, setMore] = useState(false),
    [bad, setBad] = useState(false);
  const [q, setQ] = useState(""), [kind, setKind] = useState(""), [pick, setPick] = useState<Set<string> | null>(null);
  const only = TABS.find((t) => t.k === kind)?.kinds?.join(",") ?? "";
  // turn: lượt đọc mới nhất. Đổi loại giữa lúc một trang đang về thì đọc lại từ đầu, trang cũ về sau bị bỏ.
  const busy = useRef(false), turn = useRef(0);
  const load = useCallback(async (before?: number) => {
    if (before && busy.current) return;
    const t = before ? turn.current : ++turn.current;
    busy.current = true;
    try {
      const page = before ? `&before=${before}` : "";
      const { items: l } = await api<{ items: Item[] }>(`items?kinds=${only}&limit=${PAGE}${page}`);
      if (t !== turn.current) return;
      setItems((o) => (before ? [...(o ?? []), ...l.filter((x) => !o?.some((y) => y.id === x.id))] : l));
      setMore(l.length === PAGE); setBad(false);
    } catch (e) {
      console.warn("[speech] chưa đọc được danh sách đã tạo:", (e as Error).message);
      if (t !== turn.current) return;
      setBad(true); setItems((o) => o ?? []);
    } finally { if (t === turn.current) busy.current = false; }
  }, [only]);
  // Một việc dài vừa xong thì bản của nó phải có ngay trong danh sách.
  const up = jobs.map((x) => x.id).join();
  useEffect(() => { void load(); }, [load, up]);
  // Cuộn tới cuối thì đọc tiếp. Đang tìm thì đọc hết dần, để kết quả không chỉ nằm trong trang đầu.
  const end = useRef<HTMLDivElement>(null);
  const last = items?.[items.length - 1]?.createdAt;
  useEffect(() => {
    if (!more || !last || !end.current) return;
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) void load(last); },
      { rootMargin: "200px" });
    o.observe(end.current);
    return () => o.disconnect();
  }, [more, last, load, q]);

  const words = plain(q.trim()), going = new Set(jobs.map((x) => x.id));
  const fits = (x: Item) => !words || plain(`${itemTitle(x)} ${String(x.meta.voiceName ?? "")}`).includes(words);
  const shown = (items ?? []).filter((x) => !going.has(x.id) && fits(x));
  const live = jobs.filter((x) => fits(x) && (!only || only.split(",").includes(x.kind)));
  const flip = (id: string) => setPick((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const chosen = (items ?? []).filter((x) => pick?.has(x.id));
  const remove = (l: Item[]) => app.confirm(l.length > 1 ? tf("Xóa {n} bản đã chọn?", { n: l.length })
    : tr("Xóa bản này?"), tr("Không lấy lại được."), trc("Xóa", "Speech"), async () => {
    const gone = new Set<string>();
    let err = "";
    for (const x of l) {
      try { await del("items", x.id); gone.add(x.id); if (player.now().src === x.url) player.close(); }
      catch (e) { err = (e as Error).message; }
    }
    setItems((o) => o?.filter((x) => !gone.has(x.id)) ?? null);
    setPick(null);
    say(err || tf("Đã xóa {n} bản", { n: gone.size }));
  });
  const save = () => {
    const l = chosen.filter((x) => x.url);
    // Trình duyệt chặn nhiều lượt tải cùng lúc: cách nhau một nhịp.
    l.forEach((x, i) => setTimeout(() => download(x.url!), i * 350));
    setPick(null);
  };
  const row = (x: Item) => {
    const on = !!pick?.has(x.id), t = tabOfKind(x.kind), title = itemTitle(x), sound = plays(x);
    const voice = x.meta.voiceName ? String(x.meta.voiceName) : x.meta.target ? langLabel(x.meta.target) : "";
    const what = [t ? nameOf(t) : trc("Công cụ mới", "Speech"), voice, phone ? clock(x.createdAt) : ""];
    const m = x.meta as { text?: string };
    return (
      <div key={x.id} className={`sx-it ${on ? "on" : ""}`}>
        {pick ? <span className="dm none"><i className={`sx-ck ${on ? "on" : ""}`}>
          {on && <PhIcon ph="check" size={14} />}</i></span>
          : sound ? <PlayItem it={x} title={title} />
            : <span className="dm"><PhIcon ph={t?.icon ?? "sparkle"} /></span>}
        <button type="button" className="nm" aria-pressed={pick ? on : undefined}
          onClick={() => (pick ? flip(x.id) : onOpen(x))}><b className="cut" data-notr>{title}</b>
          <small className="cut" data-notr>{what.filter(Boolean).join(" · ")}</small></button>
        <Lasts it={x} />
        {!phone && <small className="num tg">{clock(x.createdAt)}</small>}
        {!pick && <MenuButton className="sx-ib" width={250} title={trc("Thêm", "Speech")}
          label={tf("Việc với {name}", { name: title })} menu={(close) => <>
            {x.url && <MenuItem icon="download-simple" label="Tải về"
              onClick={() => { close(); download(x.url!); }} />}
            {sound && extra.menu(x, undefined, x.kind === "tts" ? m.text : undefined)(close)}
            <MenuItem icon="trash" bad label={trc("Xóa", "Speech")} onClick={() => { close(); remove([x]); }} /></>}>
          <PhIcon ph="dots-three" /></MenuButton>}
      </div>
    );
  };
  const days: [string, Item[]][] = [];
  for (const x of shown) {
    const d = dayOf(x.createdAt), at = days[days.length - 1];
    if (at?.[0] === d) at[1].push(x); else days.push([d, [x]]);
  }
  const kinds = TABS.filter((t) => t.kinds), cur = kinds.find((t) => t.k === kind);
  const blank = !!items && !bad && !shown.length && !live.length && !(more && words);
  const empty = blank && !words && !only;
  const option = (k: string, name: string, close: () => void) => <Option key={k} label={name} on={kind === k}
    onClick={() => { setKind(k); setItems(null); close(); }} />;
  return (
    <Stage>
      {!empty && <div className="sx-seek">
        <Find value={q} onChange={setQ} placeholder={tr("Tìm theo chữ, giọng")} />
        <MenuButton className="sx-tb" width={270} sheet={phone && trc("Loại", "Speech")} menu={(close) => <>
          {option("", trc("Mọi loại", "Speech"), close)}{kinds.map((t) => option(t.k, nameOf(t), close))}</>}>
          <span className="cut">{cur ? nameOf(cur) : trc("Mọi loại", "Speech")}</span>
          <PhIcon ph="caret-down" size={12} /></MenuButton>
        <span className="grow" />
        {!!items?.length && <button type="button" className="sx-tb" aria-label={pick ? "Xong"
          : trc("Chọn nhiều", "Speech")} onClick={() => setPick(pick ? null : new Set())}>
          {pick ? "Xong" : phone ? <PhIcon ph="list-checks" /> : trc("Chọn nhiều", "Speech")}</button>}</div>}
      {empty ? <div className="sx-none"><p>{tr("Bản bạn tạo sẽ nằm ở đây.")}</p>
        <button type="button" className="sx-btn" onClick={onPick}>{tr("Chọn một công cụ")}</button></div>
        : <section className="sx-card sx-list" aria-label={trc("Đã tạo", "Speech")}>
          <div className="sx-lst">
            {live.length > 0 && <div><h2>{trc("Đang làm", "Speech")}</h2>
              {live.map((it) => <Running key={it.id} it={it} onClick={() => onOpen(it)} />)}</div>}
            {items === null && <p className="sx-live pad" role="status"><Spinner className="sx-spin" />Đang tải</p>}
            {bad && <p className="sx-p pad">{tr("Chưa đọc được danh sách.")}{" "}
              <button type="button" className="sx-lk" onClick={() => void load()}>Thử lại</button></p>}
            {blank && <p className="sx-p pad">Không có bản nào khớp.</p>}
            {days.map(([d, l]) => <div key={d}><h2>{d}</h2>{l.map(row)}</div>)}
            {more && <div ref={end} className="sx-end" />}
          </div>
          {pick && <div className="sx-bar"><span className="grow mut num">
            {tf("{n} bản đã chọn", { n: chosen.length })}</span>
            <button type="button" className="sx-btn" disabled={!chosen.some((x) => x.url)}
              onClick={save}>{trc("Tải", "Speech")}</button>
            <button type="button" className="sx-btn bad" disabled={!chosen.length}
              onClick={() => remove(chosen)}>{trc("Xóa", "Speech")}</button></div>}
        </section>}
      {other}
    </Stage>
  );
}
