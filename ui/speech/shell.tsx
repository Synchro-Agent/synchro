"use client";
// Khung chung của Speech. Mỗi công cụ là một thẻ: chỗ làm việc, hàng việc nhỏ, rồi chân thẻ với vài lựa chọn, nút Tùy
// chỉnh, giá và một nút chính. Thứ vừa làm ra nằm ngay dưới thẻ; cài đặt, giọng và cách dùng mở thành một tấm.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PearlOrb } from "../pearlorb";
import { PhIcon } from "../phicon";
import { useSending } from "../sending";
import type { LevelRef } from "../voicefx";
import type { Cost } from "../../shared/types/speechfollow";
import { FoldGroup, Mark, priceOf } from "./controls";
import { Deck, type DeckProps } from "./deck";
import { guardAct } from "./credit";
import { useFrameInfo } from "./frame";
import { nameOf } from "./help";
import { Sheet, layersOpen, trap, useLayer } from "./layers";
import { locale, tf, tr, trc } from "../i18n";
import { fmtDur, fmtNum, usePlan } from "./client";

export { Menu, MenuButton, MenuItem, Sheet } from "./layers";

export type ActProps = {
  label: string;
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
/** Cuối chân thẻ: giá và việc chính, một chỗ cho mọi công cụ. Điện thoại: nút rộng hết thẻ, giá nằm trong nút. */
export function Act({ label, icon, run, price, busy, disabled, tone = "main" }: ActProps) {
  const { phone } = useFrameInfo(), sending = useSending("speech");
  if (busy) {
    return <div className="sx-act">{sending
      ? <span className="grow mut num cut" role="status" data-notr>{sending}</span> : <Secs since={busy.since} />}
      {busy.stop && <button type="button" className="sx-btn big" onClick={busy.stop}><PhIcon ph="stop" size={16} />
        <span>{trc("Dừng", "Speech")}</span></button>}</div>;
  }
  const cost = <span className="sx-price num"><Price of={price} /></span>, known = !!price;
  return (
    <div className="sx-act">
      {(!phone || disabled) && known && cost}
      <button type="button" className={`sx-btn big ${tone === "main" ? "ink" : tone === "bad" ? "bad" : ""}`}
        disabled={disabled || !run} onClick={run}>
        {icon && <PhIcon ph={icon} />}<span>{label}</span>{phone && !disabled && known && cost}</button>
    </div>
  );
}

const netWatch = (f: () => void) => {
  addEventListener("online", f); addEventListener("offline", f);
  return () => { removeEventListener("online", f); removeEventListener("offline", f); };
};
const useOnline = () => useSyncExternalStore(netWatch, () => navigator.onLine, () => true);

/** Vùng chữ trong thẻ: lề và cuộn. */
export const In = ({ children, className = "" }: { children: React.ReactNode; className?: string }) =>
  <div className={`sx-in ${className}`}>{children}</div>;

/** Quả cầu ngọc của Trò chuyện và Chép lời trực tiếp: phồng theo tiếng, đứng yên trên vùng chữ khi chữ cuộn. */
export const Pearl = ({ level, on }: { level?: LevelRef; on?: boolean }) =>
  <div className={`sx-pearl ${on ? "on" : ""}`}><PearlOrb level={level} active={on} /></div>;

/** Một tấm của công cụ: danh sách giọng, người nói. k: khóa để mở nó (frame.panel). */
export type Side = { k: string; title: string; body: React.ReactNode; right?: React.ReactNode;
  foot?: React.ReactNode };

function Panel({ side, over, onClose }: { side: Side; over?: boolean; onClose: () => void }) {
  const box = useRef<HTMLElement>(null), shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; });
  // Đóng tấm thì tiêu điểm về nút đã mở nó, không rơi về đầu trang.
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    return () => {
      const at = document.activeElement;
      if (back?.isConnected && (!at || at === document.body)) back.focus({ preventScroll: true });
    };
  }, []);
  useLayer(onClose, !!over);
  // Tấm đứng cạnh cột không phải một lớp nổi, nhưng Esc vẫn đóng nó dù tiêu điểm đang ở đâu trên trang.
  useEffect(() => {
    if (over) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && !e.defaultPrevented && !layersOpen()) shut.current();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [over]);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, [side.k]);
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- giữ Tab trong tấm nằm trên trang
    <aside ref={box} className={`sx-panel ${over ? "over" : ""}`} aria-label={side.title} tabIndex={-1}
      onKeyDown={over ? trap : undefined}>
      <header><span className="grow">{side.title}</span>{side.right}
        <button type="button" className="sx-ib" aria-label="Đóng" onClick={onClose}><PhIcon ph="x" /></button></header>
      <div className="sx-ri" key={side.k}>{side.body}</div>
      {side.foot && <footer>{side.foot}</footer>}
    </aside>
  );
}
/**
 * Sàn của mọi trang Speech: một cột giữa, và tối đa một tấm. Vùng rộng thì tấm đứng cạnh và cột dời sang trái; hẹp hơn
 * thì tấm nằm trên trang, bấm ra ngoài để đóng; điện thoại là tấm kéo từ dưới lên. scroll: cả cột cuộn.
 */
export function Stage({ children, side, scroll }: { children: React.ReactNode; side?: Side | null;
  scroll?: boolean }) {
  const f = useFrameInfo(), close = () => f.setPanel("");
  return (
    <div className={`sx-work ${side && f.wide ? "side" : ""} ${scroll ? "scroll" : ""}`}>
      <div className="sx-mid">{children}</div>
      {side && (f.phone ? <Sheet title={side.title} right={side.right} onClose={close}
        foot={side.foot && <footer>{side.foot}</footer>}>{side.body}</Sheet>
        : <>{!f.wide && <button type="button" className="sx-tint" aria-label="Đóng" tabIndex={-1} onClick={close} />}
          <Panel side={side} over={!f.wide} onClose={close} /></>)}
    </div>
  );
}

/** Bốn nhóm của tấm Tùy chỉnh, luôn theo thứ tự này. Nhóm không có gì thì để trống. copy: của các công cụ chép lời. */
export type Groups = Partial<Record<"say" | "read" | "copy" | "sound" | "more", React.ReactNode>>;
const groupNames = (): [keyof Groups, string][] => [["say", trc("Cách nói", "Speech")],
  ["read", trc("Cách đọc chữ", "Speech")], ["copy", trc("Cách chép", "Speech")],
  ["sound", trc("Âm thanh", "Speech")], ["more", trc("Nâng cao", "Speech")]];

export type ScreenProps = {
  /** Chỗ làm việc trong thẻ: ô chữ, tệp, kịch bản. */
  page: React.ReactNode;
  /** Hàng việc nhỏ ngay dưới chỗ làm việc. */
  foot?: React.ReactNode;
  /** Việc nhỏ ở cuối hàng tên công cụ. */
  tools?: React.ReactNode;
  /** Tối đa ba lựa chọn nhìn thấy ở chân thẻ (picks.tsx). */
  picks?: React.ReactNode;
  /** Mọi lựa chọn còn lại, trong tấm Tùy chỉnh. Không có nhóm nào thì không có nút. */
  set?: Groups | null;
  /** Số mục đang khác mặc định, lệnh về mặc định, và có thứ mới trong tấm không. */
  changed?: number; onReset?: () => void; isNew?: boolean;
  act?: ActProps | null;
  /** Dòng báo trên chân thẻ: giọng hay model vừa được thay. */
  notes?: React.ReactNode;
  deck?: DeckProps | null;
  /** Âm thanh là nội dung chính: mọi làn hiện sóng lớn. */
  tall?: boolean;
  sides?: (Side | null | false)[];
  /** Tên thay cho tên công cụ. */
  title?: React.ReactNode;
  /** Công cụ có bước trong: mũi tên lùi một bước thay vì về danh sách. */
  onBack?: () => void;
};
export function Screen({ page, foot, tools, picks, set, changed = 0, onReset, isNew, act: asked, notes, deck, tall,
  sides, title, onBack }: ScreenProps) {
  const f = useFrameInfo(), plan = usePlan(), online = useOnline(), { panel, setPanel } = f;
  const act = asked && guardAct(asked, plan, online);
  const groups = groupNames().filter(([k]) => !!set?.[k]), inVoice = f.tab.group === "voice";
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key !== "Enter" || e.isComposing || layersOpen()) return;
      if (!act?.run || act.disabled || act.busy) return;
      e.preventDefault(); act.run();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
  const where = inVoice || onBack ? tr("Về trang trước") : trc("Về Công cụ", "Speech");
  const side: Side | null = panel === "help" && f.help ? { k: "help", title: tr("Cách dùng"), body: f.help }
    : panel === "set" && groups.length ? { k: "set", title: trc("Tùy chỉnh", "Speech"),
      right: changed > 0 && onReset && <button type="button" className="sx-tb" onClick={onReset}>
        {trc("Về mặc định", "Speech")}</button>,
      body: f.loading ? <Wait /> : <FoldGroup>{groups.map(([k, n]) => <section key={k}>
        {groups.length > 1 && <h2>{n}</h2>}{set?.[k]}</section>)}</FoldGroup> }
      : sides?.find((x): x is Side => !!x && x.k === panel) ?? null;
  const bar = !!picks || groups.length > 0 || !!act;
  return (
    <Stage side={side}>
      <div className="sx-head">
        <button type="button" className="sx-ib" onClick={onBack ?? f.back}
          aria-label={where} title={where}><PhIcon ph="arrow-left" /></button>
        <h1 className="cut" data-notr={f.tab.tool === "more" || undefined}>{title ?? nameOf(f.tab)}</h1>
        <span className="grow" />{tools}
        {f.help && <button type="button" className={`sx-tb ${panel === "help" ? "on" : ""}`}
          aria-label={tr("Cách dùng")}
          aria-expanded={panel === "help"} onClick={() => setPanel(panel === "help" ? "" : "help")}>
          <PhIcon ph="question" />{!f.phone && <span>Cách dùng</span>}</button>}
      </div>
      <section className="sx-card">
        {page}
        {foot && <div className="sx-foot">{foot}</div>}
        {(act?.note || notes) && <div className="sx-note" role="status">{notes}{act?.note && <p>{act.note}</p>}</div>}
        {bar && <div className="sx-bar">
          {(picks || groups.length > 0) && <div className="sx-picks">{picks}
            {groups.length > 0 && <button type="button" className={`sx-tb sx-opts ${panel === "set" ? "on" : ""}`}
              aria-expanded={panel === "set"} onClick={() => setPanel(panel === "set" ? "" : "set")}>
              <PhIcon ph="sliders-horizontal" /><span>{trc("Tùy chỉnh", "Speech")}{changed > 0
                && <span className="num"> · {changed}</span>}</span>
              {isNew && <Mark of={{ isNew: true }} dot />}</button>}</div>}
          {act && <Act {...act} />}</div>}
      </section>
      {f.other}
      {deck && <Deck {...deck} tall={tall} page={tall ? null : page} />}
    </Stage>
  );
}
/** Tấm Tùy chỉnh khi gói còn đang đọc: vạch đúng cỡ các hàng sắp hiện. */
const Wait = () => (
  <div className="sx-sk" role="status" aria-label="Đang đọc gói">
    {["30%", "100%", "55%", "100%", "100%", "80%"].map((w, i) =>
      <i key={i} className={i === 1 ? "box" : ""} style={{ width: w }} />)}
    <i className="gap" /><i /><i /><i />
  </div>
);
