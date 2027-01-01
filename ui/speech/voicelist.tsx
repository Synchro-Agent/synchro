"use client";
// Một danh sách giọng cho ba chỗ: tấm Chọn giọng của các công cụ, giọng của tài khoản, và thư viện. Ô tìm nhận tên,
// chất giọng, vùng, hoặc một Voice ID; mọi điều kiện lọc nằm trong nút Lọc. Quả cầu của mỗi hàng bấm để nghe thử.
import "../styles/speech-tools.css";
import { useEffect, useRef } from "react";
import { trc, untranslated } from "../i18n";
import { PhIcon } from "../phicon";
import { Spinner } from "../spinner";
import { AGES } from "../../shared/speech/data";
import { LANGS, type Voice } from "./client";
import { Find, Mark, Pill, Pills } from "./controls";
import { useFrameInfo } from "./frame";
import { MenuButton } from "./layers";
import { Hear } from "./orb";
import { NO_FILTER, kindOf, placeOf, type VoiceFilter, type VoiceFind, type VoiceMode } from "./voicefind";

const chips = (): [string, string][] => [["own", trc("Tôi tạo", "Speech")], ["female", "Nữ"],
  ["male", "Nam"], ["vi", "Tiếng Việt"], ["en", "Tiếng Anh"]];
const LIB_CHIPS: [string, string][] = [["new", "Mới nhất"], ["female", "Nữ"], ["male", "Nam"],
  ["north", "Miền Bắc"], ["south", "Miền Nam"]];
// Cách dùng: của tài khoản lọc theo nhãn máy chủ trả về, thư viện hỏi theo mã của ElevenLabs.
const uses = (): [name: string, mine: string, lib: string][] => [["Kể chuyện", "Kể chuyện", "narrative_story"],
  [trc("Trò chuyện", "Kiểu giọng"), "Hội thoại", "conversational"], ["Quảng cáo", "Quảng cáo", "advertisement"],
  [trc("Dạy học", "Speech"), "Giáo dục", "informative_educational"], ["Mạng xã hội", "Mạng xã hội", "social_media"],
  ["Nhân vật", "Nhân vật", "characters_animation"]];
const kindNames = () => ({ library: "Thư viện", premade: trc("Có sẵn", "Speech"),
  cloned: trc("Nhân bản", "Speech"), designed: trc("Thiết kế", "Speech") });
export const kindName = (v: Voice) => kindNames()[kindOf(v)];
const KINDS = ["premade", "cloned", "designed", "library"] as const;

function Filters({ find }: { find: VoiceFind }) {
  const { f, setF } = find, lib = find.mode === "library", quick = lib ? LIB_CHIPS : chips();
  const group = (name: string, k: "chip" | "age" | "use" | "kind" | "lang", l: [string, string][]) => (
    <div key={k}><h3>{name}</h3><Pills>{l.map(([id, n]) => (
      <Pill key={id} on={f[k] === id} onClick={() => setF({ ...f, [k]: f[k] === id ? "" : id })}>{n}</Pill>))}
    </Pills></div>
  );
  return (
    <>
      {group(trc("Hay dùng", "Speech"), "chip", quick)}
      {group(trc("Tuổi", "Speech"), "age", AGES.map(([n, k]) => [k, n]))}
      {group(trc("Dùng để", "Speech"), "use", uses().map(([n, m, k]) => [lib ? k : m, n]))}
      {lib ? group("Ngôn ngữ", "lang", LANGS.filter(([c]) => c))
        : group(trc("Loại", "Speech"), "kind", KINDS.map((k) => [k, kindNames()[k]]))}
      {active(f) > 0 && <button type="button" className="sx-lk pad" onClick={() => setF(NO_FILTER)}>
        {trc("Bỏ lọc", "speech")}</button>}
    </>
  );
}
const active = (f: VoiceFilter) => Object.values(f).filter(Boolean).length;
/** Ô tìm giọng và nút Lọc, kèm số điều kiện đang bật. */
export function VoiceSearch({ find }: { find: VoiceFind }) {
  const { phone } = useFrameInfo(), n = active(find.f), name = trc("Lọc", "Speech");
  return <>
    <Find value={find.q} onChange={find.setQ} placeholder={trc("Tìm giọng", "Speech")} />
    <MenuButton className={`sx-tb ${n ? "set" : ""}`} width={320} pad label={trc("Lọc giọng", "Speech")}
      sheet={phone && trc("Lọc giọng", "Speech")} menu={() => <Filters find={find} />}>
      <PhIcon ph="funnel-simple" size={16} /><span>{name}{n > 0 && <span className="num"> · {n}</span>}</span>
    </MenuButton></>;
}

/** Dấu chọn hàng loạt: những giọng xóa được. */
export type VoiceTicks = { ids: Set<string>; can: (v: Voice) => boolean; flip: (v: Voice) => void };
type RowProps = { v: Voice; mode: VoiceMode; on: boolean; ticks?: VoiceTicks | null; busy?: boolean; full?: boolean;
  onPick: (v: Voice) => void; onAdd?: (v: Voice) => void };
function VoiceRow({ v, mode, on, ticks, busy, full, onPick, onAdd }: RowProps) {
  const can = !ticks || ticks.can(v), ticked = !!ticks?.ids.has(v.id), pick = mode === "pick";
  const look = pick ? "tight" : mode === "library" ? "lib" : "";
  const place = placeOf(v) || v.lang, got = v.added || v.mine;
  return (
    <div className={`sx-vi ${look} ${(ticks ? ticked : on) ? "on" : ""} ${can ? "" : "fix"}`}>
      <Hear voice={v} size={40} />
      <button type="button" className="nm" aria-pressed={ticks ? ticked : on}
        disabled={!can || (pick && !!v.need)} onClick={() => (ticks ? ticks.flip(v) : onPick(v))}>
        <b><span className="cut" data-notr>{v.name}</span><Mark of={v} /></b>
        <small className="cut"><span data-notr={untranslated(v.desc) || undefined}>{v.desc || " "}</span>
          {pick && place && <span data-notr={v.accent ? true : undefined}> · {place}</span>}</small></button>
      {!pick && <span className="rg cut" data-notr={v.accent ? true : undefined}>{place}</span>}
      <span className="ac">{v.need
        ? <span className="sx-need"><PhIcon ph="lock-simple" size={14} /><span data-notr>{v.need}</span></span>
        : ticks ? can && <i className={`sx-ck ${ticked ? "on" : ""}`}>{ticked && <PhIcon ph="check" size={14} />}</i>
          : pick ? on && <PhIcon ph="check" />
            : mode === "library" ? (got ? <small>{trc("Đã thêm", "Speech")}</small>
              : <button type="button" className="sx-btn sm" disabled={busy || full} onClick={() => onAdd?.(v)}>
                {busy ? <Spinner className="sx-spin" /> : null}Thêm</button>)
              : <PhIcon ph="caret-right" size={16} />}</span>
    </div>
  );
}

const Note = ({ children, again }: { children: React.ReactNode; again?: () => void }) => (
  <p className="sx-err pad" role="status"><PhIcon ph="warning-circle" size={16} /><span>{children}</span>
    {again && <button type="button" className="sx-btn sm" onClick={again}>Thử lại</button>}</p>
);
/** Hàng trả lời khi trong ô tìm là một Voice ID. */
function IdRow({ find, onPick }: { find: VoiceFind; onPick: (v: Voice) => void }) {
  const s = find.id;
  if (s.k === "wait") {
    return <p className="sx-live pad" role="status"><Spinner className="sx-spin" />Đang tìm giọng này</p>;
  }
  if (s.k === "missing") return <Note>Không có giọng nào với mã này.</Note>;
  if (s.k === "net") return <Note>Chưa hỏi được ElevenLabs. Kiểm tra mạng rồi thử lại.</Note>;
  if (s.k === "plan") return <Note>{s.text}</Note>;
  if (s.k !== "ok") return null;
  return <VoiceRow v={s.voice} mode={find.mode === "pick" ? "pick" : "manage"} on={false} onPick={onPick} />;
}

export type VoiceRowsProps = {
  find: VoiceFind; value?: string | null;
  /** Chọn một giọng: trong tấm Chọn giọng là dùng luôn, ở trang Giọng là mở chi tiết. */
  onPick: (v: Voice) => void;
  /** Nút Thêm trên hàng của thư viện. */
  onAdd?: (v: Voice) => void;
  ticks?: VoiceTicks | null; busy?: string; full?: boolean; foot?: React.ReactNode;
  /** Chỉ hiện giọng qua được điều kiện này (ví dụ: giọng tự tạo để biến đổi). */
  only?: (v: Voice) => boolean;
};
export function VoiceRows({ find, value, onPick, onAdd, ticks, busy, full, foot, only }: VoiceRowsProps) {
  const { shelf, mode } = find, end = useRef<HTMLDivElement>(null), add = useRef(shelf.add);
  useEffect(() => { add.current = shelf.add; });
  // Thư viện dài hàng chục nghìn giọng: tới gần cuối thì đọc thêm một trang.
  useEffect(() => {
    if (!end.current || !shelf.more) return;
    const eye = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) add.current(); },
      { rootMargin: "300px" });
    eye.observe(end.current);
    return () => eye.disconnect();
  }, [shelf.more, shelf.voices?.length]);
  const list = only ? find.list?.filter(only) : find.list;
  if (find.id.k !== "none") return <IdRow find={find} onPick={onPick} />;
  if (!list) return <p className="sx-live pad" role="status"><Spinner className="sx-spin" />Đang tải giọng</p>;
  return (
    <>
      {list.map((v) => <VoiceRow key={v.id} v={v} mode={mode} on={v.id === value} ticks={ticks}
        busy={busy === v.id} full={full} onPick={onPick} onAdd={onAdd} />)}
      {find.err ? <Note again={find.again}>{find.err}</Note>
        : !list.length && <p className="sx-p pad">{mode === "library" || find.q.trim() || active(find.f) > 0
          ? "Không có giọng khớp." : "Chưa có giọng nào của bạn."}</p>}
      {shelf.more && <div ref={end} className="sx-live pad"><Spinner className="sx-spin" /></div>}
      {foot}
    </>
  );
}
/** Tấm Chọn giọng: ô tìm đứng yên, danh sách cuộn bên dưới. */
export const VoiceList = (p: VoiceRowsProps) => <>
  <div className="sx-vbar"><VoiceSearch find={p.find} /></div>
  <div className="sx-vlist"><VoiceRows {...p} /></div></>;
