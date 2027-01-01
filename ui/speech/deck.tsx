"use client";
// Bàn nghe: đầu máy (phát, tên, tốc độ, lặp, tải, thêm) và các làn. Mọi bản của một việc nằm chung một trục giờ, đổi
// bản bằng phím số mà vẫn ở đúng từ đang nghe. Khi chưa có gì, chính chỗ này nhận tệp (DropDeck).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { useSending } from "../sending";
import { clockPair, saveAudioUrl } from "../audioplayer";
import { fmtDur } from "./client";
import { useFrameInfo } from "./frame";
import { MenuButton, layersOpen, useLayer } from "./layers";
import { LaneOrb, toneOf } from "./orb";
import { player, takeOver, useFrame, useNow } from "./player";
import { SourceButtons, type SourceProps } from "./source";
import { GHOST, drawWave, onTheme, ticks, usePeaks, type Peaks } from "./wave";
import { sameWord, wordAt, type Words } from "./words";

export type Lane = {
  id: string; name: string; sub?: string; title: string;
  src?: string; sec?: number;
  /** Giọng của làn: quả cầu ở đầu làn và màu của phần đã nghe. Không có (nhạc, tệp gốc): màu trung tính. */
  voice?: string;
  /** Độ cao sóng 0 đến 99 từ máy chủ; không có thì trình duyệt tự đo. */
  peaks?: Peaks;
  /** Tiếng đang vào micro: peaks chạy dần từ mép phải, không có trục giờ. */
  live?: boolean;
  /** Mốc từ, vị trí tính trên text (chữ đã bỏ thẻ cảm xúc). */
  words?: Words; text?: string;
  /** Mỗi người nói một sóng mảnh; segs: các lượt của người đó (giây). */
  who?: { id: string; name: string; sub?: string; voice?: string; segs?: [number, number][] }[];
  /** Đang làm. part null: chưa biết độ dài. */
  run?: { part: number | null; note: string };
  err?: { text: string; retry?: () => void };
  /** Tệp tải về: đường dẫn máy chủ, hoặc blob kèm tên. */
  dl?: { url: string; name?: string };
  /** Bản vừa tạo: sóng mọc ra một lần. */
  fresh?: boolean;
  onDelete?: () => void;
  /** Mục thêm trong menu của bản này. */
  menu?: (close: () => void) => React.ReactNode;
  /** Nút riêng ở cuối hàng, thay cho Tải và Xóa. */
  end?: React.ReactNode;
};
export type DropProps = {
  /** Câu hỏi lớn và giới hạn. */
  title: string; note: React.ReactNode; source: SourceProps;
  /** Vài việc gần đây của công cụ. */
  recent?: React.ReactNode;
};
export type DeckProps = {
  lanes: Lane[]; active?: string; onActive: (id: string) => void;
  /** Sang làn khác thì giữ gì: từ đang đọc, đúng giây (so bản gốc với kết quả), hay về đầu (các chương). */
  keep?: "word" | "time" | "none";
  drop?: DropProps | null;
  /** Nút tròn là nút thu: ghi âm, chép trực tiếp, cuộc gọi. */
  rec?: { on: boolean; label: string; icon: string; onClick: () => void; title?: string; time?: string;
    /** Nút chính của màn cũng dừng: ở điện thoại hai nút sát nhau nên chỉ giữ nút chính. */
    twin?: boolean } | null;
  /** Tên chung thay cho tên của làn. */
  title?: string;
  /** Việc thêm ở đầu máy. */
  actions?: React.ReactNode;
};
const ready = (l?: Lane): l is Lane & { src: string } => !!l?.src && !l.run && !l.err;
const RATES = [1, 1.25, 1.5, 2, 0.75];
const NONE: Peaks = [];
const rateText = (r: number) => `${r.toLocaleString(locale())}×`;

// ---------------------------------------------------------------- một sóng
type WaveProps = {
  lane: Lane; max: number; on: boolean; big?: boolean; only?: [number, number][]; voice?: string; ownTime?: boolean;
  together?: boolean;
  onPick: () => void; onLearn: (id: string, sec: number) => void;
};
/** together: làn không đang chọn cũng chạy màu cùng lúc (so gốc với kết quả). ownTime: chiếm trọn bề ngang. */
function Wave({ lane, max, on, big, only, voice = lane.voice, ownTime, together, onPick, onLearn }: WaveProps) {
  const box = useRef<HTMLDivElement>(null), dim = useRef<HTMLCanvasElement>(null),
    ink = useRef<HTMLCanvasElement>(null);
  const lid = useRef<HTMLDivElement>(null), grip = useRef<{ x: number; y: number; id: number;
    drag: boolean } | null>(null);
  const { peaks: got, sec } = usePeaks(lane.src, lane.peaks, lane.sec ?? 0);
  const sending = useSending("speech");
  const run = !!lane.run, live = !!lane.live, peaks = live ? lane.peaks ?? NONE : got;
  const share = ownTime || !max || !peaks ? 1 : Math.min(1, sec / max);
  useEffect(() => { if (sec && sec !== lane.sec) onLearn(lane.id, sec); }, [lane.id, lane.sec, sec, onLearn]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const paint = () => {
      for (const c of [dim.current, ink.current]) if (c) drawWave(c, peaks ?? GHOST, share, { only, sec, live });
    };
    paint();
    const size = new ResizeObserver(paint), off = onTheme(paint);
    size.observe(el);
    return () => { size.disconnect(); off(); };
  }, [peaks, share, only, sec, live, run, voice]);
  useFrame(() => {
    if (!lid.current || !ink.current) return;
    const t = on || together ? player.at(together ? player.now().src : lane.src) : 0;
    const q = lane.run ? lane.run.part ?? 1 : sec ? Math.min(sec, t) / (ownTime ? sec : max || sec) : 0;
    lid.current.style.transform = `translateX(${(q - 1) * 100}%)`;
    ink.current.style.transform = `translateX(${(1 - q) * 100}%)`;
  });
  const at = (x: number) => {
    const r = box.current?.getBoundingClientRect();
    return r ? Math.min(sec - 0.05, Math.max(0, ((x - r.left) / r.width) * (ownTime ? sec : max))) : 0;
  };
  const seek = (x: number) => {
    if (!ready(lane) || !sec) return;
    if (player.now().src !== lane.src) player.load(lane.src, { title: lane.title, sec });
    player.seek(at(x));
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !ready(lane)) return;
    if (!on) { onPick(); return; }
    const touch = e.pointerType === "touch";
    grip.current = { x: e.clientX, y: e.clientY, id: e.pointerId, drag: !touch };
    if (touch) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    seek(e.clientX);
  };
  // Cảm ứng: vuốt dọc cuộn trang, chỉ kéo ngang hay chạm nhẹ mới tua.
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.drag) {
      const dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y);
      if (dx < 8 && dy < 8) return;
      if (dy >= dx) { grip.current = null; return; }
      g.drag = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    seek(e.clientX);
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = grip.current;
    grip.current = null;
    if (g && !g.drag && e.type === "pointerup") seek(e.clientX);
  };
  const key = (e: React.KeyboardEvent) => {
    const t = player.at(lane.src), s = Math.min(5, sec / 10);
    const to = ({ ArrowRight: t + s, ArrowUp: t + s, ArrowLeft: t - s, ArrowDown: t - s, Home: 0, End: sec - 0.1,
      PageUp: t + sec / 10, PageDown: t - sec / 10 } as Record<string, number>)[e.key];
    if (to === undefined || !ready(lane)) return;
    e.preventDefault(); e.stopPropagation();
    if (player.now().src !== lane.src) player.load(lane.src, { title: lane.title, sec });
    player.seek(to);
  };
  // Giá trị cho trình đọc màn hình theo từng giây, ghi thẳng để không dựng lại sóng.
  const said = useRef(-1);
  useFrame(() => {
    if (!big || !on || !box.current?.hasAttribute("role")) return;
    const t = Math.floor(player.at(lane.src));
    if (said.current === t) return;
    said.current = t;
    box.current.setAttribute("aria-valuenow", String(t));
    box.current.setAttribute("aria-valuetext", clockPair(t, sec));
  });
  const slider = big && on && ready(lane) ? { role: "slider", tabIndex: 0, "aria-label": tr("Tua"), "aria-valuemin": 0,
    "aria-valuemax": Math.round(sec), "aria-valuenow": 0 } : {};
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- làn đang chọn là slider có phím; làn khác chọn bằng nút tên
    <div ref={box} className={`sx-wv ${voice ? "v" : ""} ${run ? "run" : ""} ${lane.run?.part === null ? "ind" : ""} ${
      live ? "live" : ""} ${peaks ? "" : "wait"} ${ready(lane) ? "" : "still"}`} style={toneOf(voice)}
      data-lane={lane.id} {...slider}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onKeyDown={slider.role ? key : undefined}>
      <canvas ref={dim} />
      {!live && <div className="sx-pd" ref={lid}><canvas ref={ink} /></div>}
      {lane.run?.note && big && <p className="sx-wait">{lane.id === "run" && sending
        ? "Tệp đang tải lên, đừng đóng trang." : lane.run.note}</p>}
    </div>
  );
}
function Failed({ lane, big }: { lane: Lane; big?: boolean }) {
  return (
    <div className="sx-wv still"><p className="sx-err" role={big ? "alert" : undefined}>
      <PhIcon ph="warning-circle" size={16} />
      <span>{big ? lane.err?.text : trc("Không tạo được", "Speech")}</span>
      {big && lane.err?.retry && <button type="button" className="sx-btn sm"
        onClick={lane.err.retry}>Thử lại</button>}</p></div>
  );
}

// ---------------------------------------------------------------- nhãn khi rê
/** Rê trên sóng: giờ và cụm từ ở chỗ đó, trước khi bấm. */
function Tip({ lanes, max, box }: { lanes: Lane[]; max: number; box: React.RefObject<HTMLDivElement | null> }) {
  const tip = useRef<HTMLElement>(null);
  const now = useRef({ lanes, max });
  useEffect(() => { now.current = { lanes, max }; });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const hide = () => tip.current?.classList.remove("on");
    const over = (e: PointerEvent) => {
      const w = (e.target as Element).closest?.<HTMLElement>(".sx-wv[data-lane]"), b = tip.current;
      const l = w ? now.current.lanes.find((x) => x.id === w.dataset.lane) : undefined;
      if (!b || !w || !ready(l) || e.pointerType === "touch") return hide();
      const r = w.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width) * now.current.max;
      if (l.sec && t > l.sec) return hide();
      const i = l.words ? wordAt(l.words, t) : -1;
      const phrase = i < 0 || !l.text ? "" : l.words!.slice(i, i + 3).map((x) => l.text!.slice(x[0], x[1])).join(" ");
      b.textContent = phrase ? `${fmtDur(Math.floor(t))}  ${phrase}` : fmtDur(Math.floor(t));
      b.style.transform = `translateX(${Math.min(r.width - 40, Math.max(0, e.clientX - r.left))}px)`;
      b.classList.add("on");
    };
    el.addEventListener("pointermove", over);
    el.addEventListener("pointerleave", hide);
    return () => { el.removeEventListener("pointermove", over); el.removeEventListener("pointerleave", hide); };
  }, [box]);
  return <div className="sx-hd" aria-hidden="true"><b ref={tip} className="num" data-notr /></div>;
}
function Ruler({ sec }: { sec: number }) {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(() => setW(el.clientWidth));
    setW(el.clientWidth);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return <div className="sx-rule num" aria-hidden="true"><div ref={ref}>{ticks(sec, w).map((t) =>
    <span key={t} style={{ left: `${(t / sec) * 100}%` }}>{fmtDur(t)}</span>)}</div></div>;
}
/** Đồng hồ của bản đang chọn, đổi mỗi giây. one: chỉ một số (bàn nghe gọn ở điện thoại). */
function Clock({ lane, sec, one }: { lane?: Lane; sec: number; one?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null), text = useRef("");
  useFrame(() => {
    const t = player.at(lane?.src);
    const s = one ? fmtDur(t || sec) : clockPair(t, sec);
    if (ref.current && s !== text.current) { text.current = s; ref.current.textContent = s; }
  });
  return <span ref={ref} className="num cut" data-notr />;
}

// ---------------------------------------------------------------- bàn nghe
type Full = DeckProps & { tall?: boolean; page?: React.ReactNode };
export function Deck(p: Full) {
  const { lanes, onActive, keep = p.tall ? "time" : "word", drop, rec } = p;
  const { tab, phone } = useFrameInfo();
  const [secs, setSecs] = useState<Record<string, number>>({});
  const [full, setFull] = useState(false);
  const learn = useRef((id: string, sec: number) => setSecs((s) => (s[id] === sec ? s : { ...s, [id]: sec }))).current;
  const rows = lanes.map((l) => (l.sec || !secs[l.id] ? l : { ...l, sec: secs[l.id] }));
  const act = rows.find((l) => l.id === p.active) ?? rows.find((l) => l.run) ?? rows[0];
  const nums = rows.filter(ready), mine = nums.map((l) => l.src).join("\n"), any = rows.length > 0;
  // Trước khi vẽ, để hàng "đang phát ở công cụ khác" không kịp hiện cạnh bàn này, kể cả khi bản đầu còn đang tạo.
  useLayoutEffect(() => { if (any) takeOver(tab.k, mine.split("\n")); }, [any, mine, tab.k]);
  const pick = (id: string) => {
    const b = rows.find((l) => l.id === id);
    if (!b || b.id === act?.id) return;
    const was = player.now().playing && player.now().src === act?.src, t = player.at(act?.src);
    onActive(id);
    if (!ready(b)) { if (was) player.pause(); return; }
    const sa = { words: act?.words, sec: act?.sec ?? 0 }, sb = { words: b.words, sec: b.sec ?? 0 };
    const at = keep === "none" ? 0 : keep === "time" ? Math.min(t, sb.sec || t) : sameWord(t, sa, sb);
    player.load(b.src, { at, title: b.title, home: tab.k, sec: b.sec });
    if (was) player.play();
  };
  const play = () => { if (ready(act)) player.toggle(act.src, { title: act.title, home: tab.k, sec: act.sec }); };
  const save = (l = act) => { if (l?.dl) saveAudioUrl(l.dl.url, l.dl.name); };
  // Phím của cả màn: chỉ khi không gõ chữ, không đứng trên nút và không có lớp nổi nào.
  const keys = (e: KeyboardEvent) => {
    const t = e.target as Element;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || layersOpen()) return;
    if (t.closest?.("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider],.overlay"))
      return;
    const k = e.key.toLowerCase();
    if (k === " ") { if (!t.closest?.("button,a,[role=button]")) { e.preventDefault(); play(); } return; }
    if (/^[1-9]$/.test(k)) { const l = nums[Number(k) - 1]; if (l) pick(l.id); return; }
    if (k === "l") player.loop(!player.now().loop);
    else if (k === "d") save();
    else if ((k === "arrowleft" || k === "arrowright") && ready(act) && player.now().src === act.src
      && !t.closest?.("[role=tablist],[role=radiogroup]")) {
      e.preventDefault(); player.seek(player.at(act.src) + (k === "arrowleft" ? -5 : 5));
    }
  };
  const live = useRef(keys);
  useEffect(() => { live.current = keys; });
  useEffect(() => {
    const h = (e: KeyboardEvent) => live.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  if (!rows.length && !rec) return drop ? <DropDeck {...drop} glass /> : null;
  const view = { ...p, rows, act, nums, pick, play, save, learn };
  if (!phone || p.tall) return <Table {...view} />;
  return (
    <>
      <Bar {...view} onFull={() => setFull(true)} />
      {full && <FullDeck onClose={() => setFull(false)} page={p.page}><Table {...view} inFull /></FullDeck>}
    </>
  );
}
type View = Full & {
  rows: Lane[]; act?: Lane; nums: Lane[]; pick: (id: string) => void; play: () => void; save: (l?: Lane) => void;
  learn: (id: string, sec: number) => void;
};

function PlayButton({ act, rec, play }: Pick<View, "act" | "rec" | "play">) {
  const now = useNow(), on = !!act?.src && now.src === act.src && now.playing;
  if (rec) return <button type="button" className={`sx-play ${rec.on ? "rec" : ""}`} aria-label={rec.label}
    title={rec.label}
    onClick={rec.onClick}><PhIcon ph={rec.icon} size={20} /></button>;
  return <button type="button" className="sx-play" aria-label={on ? tr("Tạm dừng") : tr("Phát")} disabled={!ready(act)}
    onClick={play}><PhIcon ph={on ? "pause" : "play"} size={20} /></button>;
}
function Table(v: View & { inFull?: boolean }) {
  const { rows, act, nums, pick, play, save, learn, rec, tall, inFull } = v, { phone } = useFrameInfo();
  const big = useRef<HTMLDivElement>(null), now = useNow();
  const max = Math.max(...rows.map((l) => l.sec ?? 0), 0);
  const bigs = tall ? rows : act ? [act] : [], many = rows.length > 1;
  const bad = !!act?.src && now.src === act.src && now.bad;
  const status = rec?.time ?? (act?.run ? trc("Đang tạo", "Speech") : act?.err ? trc("Không tạo được", "Speech")
    : bad ? tr("Không phát được bản này") : null);
  const gear = !rec && ready(act);
  // Có làn mang quả cầu thì làn tệp gốc mang một biểu tượng cùng cỡ: tên các làn thẳng cột.
  const voiced = rows.some((l) => !!l.voice);
  // Chỉ chạy cùng khi máy phát đang giữ một làn ở đây: tiếng của tệp trước không được vẽ lên tệp mới.
  const joint = tall && v.keep !== "none" && rows.some((l) => !!l.src && l.src === now.src);
  const wave = (l: Lane, on: boolean, o: { big?: boolean; only?: [number, number][]; voice?: string } = {}) =>
    (l.err ? <Failed lane={l} big={o.big} /> : <Wave lane={l} max={max} on={on} together={joint}
      {...o}
      onPick={() => pick(l.id)} onLearn={learn} />);
  const label = (l: Lane, on: boolean, n: string, s?: string, w: Pick<Lane, "voice"> & {
    segs?: [number, number][] } = l) => (
    <button type="button" role={tall && many ? "radio" : undefined} aria-checked={tall && many ? on : undefined}
      className="sx-lab"
      onClick={() => pick(l.id)}>
      <Lead n={tall && many ? (ready(l) ? nums.indexOf(l) + 1 : "") : undefined}>
        {w.voice ? <LaneOrb voice={w.voice} src={l.src} peaks={l.peaks} segs={w.segs} />
          : voiced && <PhIcon ph="waveform" size={20} />}</Lead>
      <span><b className="cut" data-notr>{n}</b><small className="cut num">{s}</small></span></button>
  );
  return (
    <div className={`sx-deck ${tall ? "tall" : ""} ${inFull ? "" : "in"}`}>
      <div className="sx-dh">
        <PlayButton act={act} rec={rec} play={play} />
        <div className="sx-tt grow"><b className="cut" data-notr>{rec?.title ?? v.title ?? act?.title ?? act?.name}</b>
          {status ? <span className="num cut" role="status">{status}</span> : <Clock lane={act}
            sec={act?.sec ?? 0} />}</div>
        {v.actions}
        {gear && <>
          <button type="button" className="sx-ib txt num" title={trc("Tốc độ nghe", "Speech")}
            aria-label={tf("Tốc độ nghe {n}", { n: rateText(now.rate) })} data-notr
            onClick={() => player.rate(RATES[(RATES.indexOf(now.rate) + 1) % RATES.length])}>
              {rateText(now.rate)}</button>
          {!phone && <button type="button" className={`sx-ib ${now.loop ? "on" : ""}`} title={trc("Lặp lại", "Speech")}
            aria-label={trc("Lặp lại", "Speech")}
            aria-pressed={now.loop} onClick={() => player.loop(!now.loop)}><PhIcon ph="repeat" /></button>}
          {act.dl && <button type="button" className="sx-ib" title="Tải về" aria-label="Tải về" onClick={() => save()}>
            <PhIcon ph="download-simple" /></button>}
          {(act.menu || act.onDelete || phone) && <LaneMenu lane={act} />}
        </>}
      </div>
      {bigs.length > 0 && <div className="sx-big" ref={big} role={tall && many ? "radiogroup" : undefined}
        aria-label={tall && many ? tr("Các bản nghe") : undefined}>
        {bigs.map((l) => {
          const on = l.id === act?.id, who = ready(l) && !tall ? l.who : undefined;
          return (
            <div key={l.id} className={`sx-lane ${who ? "multi" : ""} ${on ? "" : "off"} ${l.fresh ? "fresh" : ""} ${
              tall && (l.run || l.err) ? "thin" : ""}`}
              style={who && ({ "--n": who.length } as React.CSSProperties)}>
              {who ? who.map((w) => <LaneWho key={w.id} head={label(l, on, w.name, w.sub, w)}
                body={wave(l, on, { big: true, only: w.segs, voice: w.voice })} />)
                : <>{label(l, on, l.name, l.sub ?? (l.sec ? fmtDur(l.sec) : ""))}{wave(l, on, { big: true })}</>}
            </div>
          );
        })}
        <Tip lanes={bigs} max={max} box={big} />
      </div>}
      {max > 0 && !act?.err && !act?.live && <Ruler sec={max} />}
      {many && !tall && <div className="sx-rows" role="radiogroup" aria-label={tr("Các bản nghe")}>
        {rows.map((l) => <LaneRow key={l.id} lane={l} on={l.id === act?.id} n={nums.indexOf(l) + 1} pick={pick}
          save={save}
          wave={wave(l, l.id === act?.id)} />)}
      </div>}
    </div>
  );
}
/** Cột đầu của một làn, rộng bằng nút phát ở trên: số và quả cầu nằm giữa cột, tên làn thẳng hàng với tên bản. */
const Lead = ({ n, children }: { n?: number | string; children?: React.ReactNode }) => (
  <span className="sx-ld">{n !== undefined && <i className="num">{n}</i>}{children}</span>
);
const LaneWho = ({ head, body }: { head: React.ReactNode; body: React.ReactNode }) => <>{head}{body}</>;

function LaneMenu({ lane }: { lane: Lane }) {
  const { phone } = useFrameInfo(), now = useNow();
  return (
    <MenuButton className="sx-ib" title={trc("Thêm", "Speech")} label={trc("Thêm", "Speech")} width={230}
      menu={(close) => <>
        {phone && <LoopItem on={now.loop} close={close} />}
        {lane.menu?.(close)}
        {lane.onDelete && <button type="button" role="menuitem" className="sx-opt bad"
          onClick={() => { close(); lane.onDelete?.(); }}><PhIcon ph="trash" /><span>Xóa bản này</span></button>}
      </>}><PhIcon ph="dots-three" /></MenuButton>
  );
}
const LoopItem = ({ on, close }: { on: boolean; close: () => void }) => (
  <button type="button" role="menuitem" className="sx-opt" onClick={() => { player.loop(!on); close(); }}>
    <PhIcon ph="repeat" /><span>{on ? trc("Thôi lặp", "Speech") : trc("Lặp lại", "Speech")}</span></button>
);
function LaneRow({ lane: l, on, n, pick, save, wave }: {
  lane: Lane; on: boolean; n: number; pick: (id: string) => void; save: (l: Lane) => void; wave: React.ReactNode;
}) {
  const share = l.run ? (l.run.part === null ? "" : `${Math.round(l.run.part * 100)}%`) : l.err || !l.sec ? ""
    : fmtDur(l.sec);
  return (
    <div className={`sx-row ${on ? "on" : ""}`}>
      <button type="button" role="radio" aria-checked={on} className="sx-lab" onClick={() => pick(l.id)}>
        <Lead n={ready(l) ? n : ""}>{l.voice && <LaneOrb voice={l.voice} src={l.src} peaks={l.peaks} />}</Lead>
        <span className="cut" data-notr>{l.name}</span>
          <small className="num">{share}</small>
      </button>
      {wave}
      {ready(l) && <span className="sx-xa">{l.end ?? <>
        {l.dl && <button type="button" className="sx-ib sm" title="Tải về"
          aria-label={tf("Tải {name} về", { name: l.name })}
          onClick={() => save(l)}><PhIcon ph="download-simple" size={16} /></button>}
        {l.onDelete && <button type="button" className="sx-ib sm" title="Xóa bản này"
          aria-label={tf("Xóa {name}", { name: l.name })}
          onClick={l.onDelete}><PhIcon ph="trash" size={16} /></button>}</>}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- điện thoại
function Bar(v: View & { onFull: () => void }) {
  const { rows, act, play, rec, learn, pick } = v;
  const l = rows.find((x) => x.run || x.err) ?? act;
  return (
    <div className={`sx-deck one ${rec?.twin ? "solo" : ""} ${v.actions ? "act" : ""}`}>
      {!rec?.twin && <PlayButton act={act} rec={rec} play={play} />}
      {l ? (l.err ? <Failed lane={l} big /> : <Wave lane={l} max={0} on={l.id === act?.id} ownTime
        onPick={() => pick(l.id)} onLearn={learn} />)
        : <span className="cut mut">{rec?.title}</span>}
      {ready(l) && !rec
        ? <button type="button" className="sx-more" aria-label="Mở bàn nghe" onClick={v.onFull}>
            <Clock lane={l} sec={l.sec ?? 0} one />{rows.length > 1 && <em className="num">{rows.length}</em>}
            <PhIcon ph="caret-up" size={16} /></button>
        : <span className="num mut">{rec?.time}</span>}
      {v.actions}
    </div>
  );
}
/** Trình phát trọn màn hình ở điện thoại: chữ chạy ở trên, sóng và mọi bản ở dưới. */
function FullDeck({ page, onClose, children }: { page?: React.ReactNode; onClose: () => void;
  children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayer(onClose);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  return createPortal(
    <div ref={box} className="sx sx-full" role="dialog" aria-modal="true" aria-label={trc("Bàn nghe", "Speech")}
      tabIndex={-1}>
      <header><button type="button" className="sx-ib lg" aria-label="Thu nhỏ" onClick={onClose}>
        <PhIcon ph="caret-down" size={20} /></button></header>
      <div className="sx-fp">{page}</div>
      {children}
    </div>, document.body);
}

// ---------------------------------------------------------------- chỗ nhận tệp
/** Chưa có gì để nghe: chọn tệp, ghi âm hay dán liên kết ngay tại nơi sóng sẽ hiện. */
export function DropDeck({ title, note, source, recent, glass }: DropProps & { glass?: boolean }) {
  return (
    <div className={`sx-deck sx-drop ${glass ? "" : "flat"}`}>
      <div className="sx-dz"><h1>{title}</h1><p>{note}</p><SourceButtons {...source} /></div>
      {recent && <div className="sx-rec">{recent}</div>}
    </div>
  );
}
