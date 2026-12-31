"use client";
// Khung chung của từng công cụ Speech: trang bên trái, bàn nghe bên dưới, cài đặt và giá bên phải. Màn hình hẹp thì cài
// đặt thành tấm kéo lên, giá và nút chính nằm ở chân trang.
import { useEffect, useState, useSyncExternalStore } from "react";
import { PearlOrb } from "../pearlorb";
import { PhIcon } from "../phicon";
import { useSending } from "../sending";
import type { LevelRef } from "../voicefx";
import type { Cost } from "../../shared/types/speechfollow";
import { FoldGroup, priceOf } from "./controls";
import { Deck, DropDeck, type DeckProps } from "./deck";
import { guardAct } from "./credit";
import { useFrameInfo } from "./frame";
import { Sheet, layersOpen } from "./layers";
import { Orb } from "./orb";
import { locale, tf, trc } from "../i18n";
import { fmtDur, fmtNum, usePlan } from "./client";

export { Menu, MenuButton, MenuItem, Sheet } from "./layers";

export type ActProps = {
  label: string;
  /** Tên ngắn cho điện thoại, nơi giá và giọng đứng cùng hàng với nút. */
  short?: string;
  icon?: string; run?: () => void;
  /** Số credit cho lần này, giá theo đơn vị, hoặc một câu. null: chưa rõ giá. */
  price?: number | Cost | string | null;
  /** Dòng giải thích phía trên nút: thiếu bao nhiêu, bao giờ có lại. */
  note?: React.ReactNode;
  /** Đang làm từ lúc nào; có stop thì nút thành Dừng. */
  busy?: { since: number; stop?: () => void } | null;
  disabled?: boolean; tone?: "main" | "plain" | "bad";
  /** Không đủ credit: lối sang cách rẻ hơn, vừa với số còn lại. */
  cheaper?: (left: number) => React.ReactNode;
};
function Secs({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(t); }, []);
  const n = Math.max(0, now - since) / 1000;
  return <span className="grow mut num">{n < 60
    ? tf("{n} giây", { n: n.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
    : fmtDur(n)}</span>;
}
function Price({ of }: { of: ActProps["price"] }) {
  if (of === undefined || of === "") return null;
  if (typeof of === "number") return <><b>{fmtNum(of)}</b> <span>{trc("credit", "Speech")}</span></>;
  return <>{typeof of === "string" ? of : priceOf(of)}</>;
}
/** Góc phải dưới: giá và việc chính, một chỗ cho mọi công cụ. small: phần đứng trước giá khi giá nằm dưới chân trang. */
export function Act({ label, short, icon, run, price, note, busy, disabled, tone = "main",
  small }: ActProps & { small?: React.ReactNode }) {
  const { phone } = useFrameInfo(), sending = useSending("speech");
  if (busy) {
    return <div className="sx-act">{small}{sending
      ? <span className="grow mut num cut" role="status" data-notr>{sending}</span> : <Secs since={busy.since} />}
      {busy.stop && <button type="button" className="sx-btn big" onClick={busy.stop}><PhIcon ph="stop" size={16} />
        <span>{trc("Dừng", "Speech")}</span></button>}</div>;
  }
  return (
    <>
      {note && <div className="sx-note">{note}</div>}
      <div className="sx-act">
        {small}
        <span className="grow sx-price num"><Price of={price} /></span>
        <button type="button" className={`sx-btn big ${tone === "main" ? "ink" : tone === "bad" ? "bad" : ""}`}
          disabled={disabled || !run} onClick={run}>
          {icon && <PhIcon ph={icon} />}<span>{phone && short ? short : label}</span></button>
      </div>
    </>
  );
}

const netWatch = (f: () => void) => {
  addEventListener("online", f); addEventListener("offline", f);
  return () => { removeEventListener("online", f); removeEventListener("offline", f); };
};
const useOnline = () => useSyncExternalStore(netWatch, () => navigator.onLine, () => true);

/** Vùng chữ của trang: lề và cuộn. */
export const In = ({ children, className = "" }: { children: React.ReactNode; className?: string }) =>
  <div className={`sx-in ${className}`}>{children}</div>;

/** Quả cầu ngọc của Trò chuyện và Chép lời trực tiếp: phồng theo tiếng, đứng yên trên vùng chữ khi chữ cuộn. */
export const Pearl = ({ level, on }: { level?: LevelRef; on?: boolean }) =>
  <div className={`sx-pearl ${on ? "on" : ""}`}><PearlOrb level={level} active={on} /></div>;

export type ScreenProps = {
  /** Nội dung trang, thường là một <In>. Trống khi nguồn nằm ở bàn nghe (deck.drop). */
  page?: React.ReactNode; foot?: React.ReactNode;
  /** Việc nhỏ ở cuối hàng tên công cụ. */
  tools?: React.ReactNode;
  /** Các <section> cài đặt. Không có: không bày tấm trống. */
  rack?: React.ReactNode;
  act?: ActProps | null; deck?: DeckProps | null;
  /** Âm thanh là nội dung chính: trang co thành hàng nguồn, bàn nghe trải hết phần còn lại. */
  tall?: boolean;
  /** Giọng đang chọn, hiện ở chân trang khi giá là một tấm. */
  voice?: { id: string; name: string } | null;
};
export function Screen({ page, foot, tools, rack, act: asked, deck, tall, voice }: ScreenProps) {
  const f = useFrameInfo(), [sheet, setSheet] = useState(false), plan = usePlan(), online = useOnline();
  const act = asked && guardAct(asked, plan, online);
  const set = f.loading ? <Wait /> : rack;
  const solo = !set && !act && !f.aside, quiet = !deck?.lanes.length && !deck?.rec;
  const dropIn = !f.wide && quiet && !!deck?.drop;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key !== "Enter" || e.isComposing || layersOpen()) return;
      if (!act?.run || act.disabled || act.busy) return;
      e.preventDefault(); act.run();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  // Mở rộng cửa sổ thì giá trở lại cạnh trang, tấm không còn chỗ đứng.
  useEffect(() => { if (f.wide) setSheet(false); }, [f.wide]);
  const small = <>
    {voice && <button type="button" className="sx-dv" aria-label={tf("Giọng {name}, đổi giọng", { name: voice.name })}
      onClick={() => setSheet(true)}><Orb voice={voice.id} /><span className="cut" data-notr>{voice.name}</span>
        </button>}
    {set && <button type="button" className="sx-ib lg" aria-label={trc("Tùy chỉnh", "Speech")}
      title={trc("Tùy chỉnh", "Speech")} onClick={() => setSheet(true)}><PhIcon ph="sliders-horizontal"
        size={20} /></button>}
  </>;
  const cls = `sx-work ${tall ? "tall" : ""} ${f.wide ? (solo ? "bare" : "") : "slim"} ${quiet ? "quiet" : ""}`;
  return (
    <div className={cls}>
      <section className="sx-page">
        {(f.tabs || tools) && <div className="sx-tabs">{f.tabs}<span className="grow" />{tools}{f.help}</div>}
        {dropIn ? <In>{deck?.drop && <DropDeck {...deck.drop} />}</In> : page}
        {foot && <div className="sx-foot">{foot}</div>}
      </section>
      <div className="sx-low">
        {f.other}
        {deck && !dropIn && <Deck {...deck} tall={tall} page={page} />}
        {!f.wide && !solo && <div className="sx-dock">
          {act ? <Act {...act} small={small} /> : <div className="sx-act">{small}</div>}</div>}
      </div>
      {f.wide && !solo && <aside className="sx-rack" aria-label={trc("Tùy chỉnh", "Speech")}>
        {(f.aside || set) && <div className="sx-gl"><div className="sx-ri">
          {f.aside ? f.aside.body : <FoldGroup>{set}</FoldGroup>}</div></div>}
        {f.aside ? f.aside.act && <div className="sx-do">{f.aside.act}</div>
          : act && <div className="sx-do"><Act {...act} /></div>}
      </aside>}
      {sheet && set && <Sheet title={trc("Tùy chỉnh", "Speech")} onClose={() => setSheet(false)}>
        <FoldGroup>{set}</FoldGroup></Sheet>}
    </div>
  );
}
/** Giá khi gói còn đang đọc: vạch đúng cỡ các hàng sắp hiện. */
const Wait = () => (
  <div className="sx-sk" role="status" aria-label="Đang đọc gói">
    {["30%", "100%", "55%", "100%", "100%", "80%"].map((w, i) =>
      <i key={i} className={i === 1 ? "box" : ""} style={{ width: w }} />)}
    <i className="gap" /><i /><i /><i />
  </div>
);
