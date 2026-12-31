"use client";
// Đã tạo: mọi thứ Speech làm ra, thay chỗ giá cài đặt. Tìm theo chữ hoặc giọng, lọc theo công cụ đang mở, chọn nhiều để
// tải hay xóa. Bấm một hàng thì mở nó ở đúng công cụ đã làm ra nó.
import { useCallback, useEffect, useRef, useState } from "react";
import { locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { useApp } from "../store";
import { Spinner } from "../spinner";
import { api, del, download, fmtDur, itemTitle, type Item } from "./client";
import { fmtClockOf } from "../../shared/speech/fmt";
import { Find, H2, Seg } from "./controls";
import { secOfItem } from "./made";
import { player } from "./player";
import { nameOf } from "./help";
import { TABS, type Tab } from "./tabs";
import { drawWave, onTheme } from "./wave";
import { useWave } from "./wavekeep";

const PAGE = 40;
export const tabOfKind = (kind: string): Tab | undefined => TABS.find((t) => t.kinds?.includes(kind));
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

/** Sóng nhỏ của một bản. Chưa biết mà đo được thì giữ sẵn chỗ, để hàng không nhảy khi sóng tới. */
export function Mini({ it, cell }: { it: Item; cell?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), box = useRef<HTMLSpanElement>(null);
  const { peaks, sec, can } = useWave(it, secOfItem(it), box);
  useEffect(() => {
    const c = ref.current;
    if (!c || !peaks) return;
    const paint = () => drawWave(c, peaks, 1, getComputedStyle(c).getPropertyValue("--sx-wave"), { sec });
    paint();
    return onTheme(paint);
  }, [peaks, sec]);
  if (!peaks && !can) return cell ? <span /> : null;
  return <span className="sx-mini" ref={box}>{peaks && <canvas ref={ref} />}</span>;
}
/** Độ dài của một bản. Dưới một giây thì ghi cả phần mười, để tiếng động ngắn không thành 0:00 hay 0:01. */
export function Lasts({ it }: { it: Item }) {
  const { sec } = useWave(it, secOfItem(it));
  return <small className="num">{!sec ? "" : sec < 1 ? fmtClockOf(sec, sec, locale()) : fmtDur(sec)}</small>;
}
function dayOf(t: number): string {
  const d = new Date(t), today = new Date(), last = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return tr("Hôm nay");
  if (d.toDateString() === last.toDateString()) return tr("Hôm qua");
  return d.toLocaleDateString(locale(), { day: "numeric", month: "long",
    ...(d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}
/** Giờ trong hôm nay, ngày với bản cũ hơn: một cột hẹp là đủ. */
export const stamp = (t: number) => (new Date(t).toDateString() === new Date().toDateString() ? clock(t)
  : new Date(t).toLocaleDateString(locale(), { day: "numeric", month: "numeric" }));
const clock = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit",
  hourCycle: "h23" });

/** Phần thân và phần chân (tải, xóa khi đang chọn nhiều) của tấm Đã tạo. */
export function useHistory({ on, sheet, tab, say, onOpen }: {
  on: boolean; tab: Tab;
  /** Nằm trong tấm kéo lên: tấm đã có tiêu đề, nút Chọn nhiều đứng ở đó. */
  sheet: boolean; say: (m: string) => void; onOpen: (it: Item) => void;
}) {
  const app = useApp();
  const [items, setItems] = useState<Item[] | null>(null), [more, setMore] = useState(false),
    [bad, setBad] = useState(false);
  const [q, setQ] = useState(""), [mine, setMine] = useState<"all" | "this">("all"),
    [pick, setPick] = useState<Set<string> | null>(null);
  const kinds = tab.kinds ?? [], only = mine === "this" && kinds.length ? kinds.join(",") : "";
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
  useEffect(() => { if (on) { setItems(null); void load(); } else { setPick(null); setQ(""); } }, [on, load]);
  // Cuộn tới cuối thì đọc tiếp. Đang tìm thì đọc hết dần, để kết quả không chỉ nằm trong trang đầu.
  const end = useRef<HTMLDivElement>(null);
  const last = items?.[items.length - 1]?.createdAt;
  useEffect(() => {
    if (!on || !more || !last || !end.current) return;
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) void load(last); },
      { rootMargin: "200px" });
    o.observe(end.current);
    return () => o.disconnect();
  }, [on, more, last, load, q]);

  const words = plain(q.trim());
  const shown = (items ?? []).filter((x) => !words
    || plain(`${itemTitle(x)} ${String(x.meta.voiceName ?? "")}`).includes(words));
  const flip = (id: string) => setPick((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const chosen = (items ?? []).filter((x) => pick?.has(x.id));
  const remove = () => app.confirm(tf("Xóa {n} bản đã chọn?", { n: chosen.length }), tr("Không lấy lại được."),
    trc("Xóa", "Speech"), async () => {
    const gone = new Set<string>();
    let err = "";
    for (const x of chosen) {
      try { await del("items", x.id); gone.add(x.id); if (player.now().src === x.url) player.close(); }
      catch (e) { err = (e as Error).message; }
    }
    setItems((l) => l?.filter((x) => !gone.has(x.id)) ?? null);
    setPick(null);
    say(err || tf("Đã xóa {n} bản", { n: gone.size }));
  });
  const save = () => {
    const l = chosen.filter((x) => x.url);
    // Trình duyệt chặn nhiều lượt tải cùng lúc: cách nhau một nhịp.
    l.forEach((x, i) => setTimeout(() => download(x.url!), i * 350));
    setPick(null);
  };
  let day = "";
  const right = !!items?.length && <button type="button" className="sx-lk"
    onClick={() => setPick(pick ? null : new Set())}>{pick ? "Xong" : trc("Chọn nhiều", "Speech")}</button>;
  const body = (
    <>
      <section>
        {!sheet && <H2 right={right}>{trc("Đã tạo", "Speech")}</H2>}
        <Find value={q} onChange={setQ} placeholder={tr("Tìm theo chữ, giọng")} />
        {kinds.length > 0 && <Seg label={trc("Loại", "Speech")} showLabel={false} value={mine} onChange={setMine}
          options={[["all", trc("Mọi loại", "Speech")], ["this", nameOf(tab)]]} />}
      </section>
      {items === null && <p className="sx-live" role="status"><Spinner className="sx-spin" />Đang tải</p>}
      {bad && <p className="sx-p">{tr("Chưa đọc được danh sách.")}{" "}
        <button type="button" className="sx-lk" onClick={() => void load()}>Thử lại</button></p>}
      {items && !bad && !shown.length && !(more && words) && <p className="sx-p">{words ? "Không có bản nào khớp."
        : "Thứ bạn tạo sẽ nằm ở đây."}</p>}
      {shown.map((x) => {
        const d = dayOf(x.createdAt), head = d !== day ? <h2 className="sx-day">{d}</h2> : null,
          on1 = !!pick?.has(x.id);
        day = d;
        const t = tabOfKind(x.kind);
        const what = [x.meta.voiceName ? String(x.meta.voiceName) : t ? nameOf(t) : "", clock(x.createdAt)];
        return (
          <div key={x.id}>{head}
            <button type="button" className={`sx-hi ${on1 ? "on" : ""}`} aria-pressed={pick ? on1 : undefined}
              onClick={() => (pick ? flip(x.id) : onOpen(x))}>
              {pick ? <i className={`sx-ck ${on1 ? "on" : ""}`}>{on1 && <PhIcon ph="check" size={14} />}</i>
                : <PhIcon ph={t?.icon ?? "sparkle"} />}
              <b className="cut" data-notr>{itemTitle(x)}</b><Lasts it={x} />
              <small className="cut" data-notr>{what.filter(Boolean).join(" · ")}</small>
              <Mini it={x} />
            </button></div>
        );
      })}
      {more && <div ref={end} className="sx-end" />}
    </>
  );
  const act = pick ? (
    <div className="sx-act"><span className="grow mut num">{tf("{n} bản đã chọn", { n: chosen.length })}</span>
      <button type="button" className="sx-btn" disabled={!chosen.some((x) => x.url)}
        onClick={save}>{trc("Tải", "Speech")}</button>
      <button type="button" className="sx-btn bad" disabled={!chosen.length}
        onClick={remove}>{trc("Xóa", "Speech")}</button></div>
  ) : null;
  return { body, act, right };
}
