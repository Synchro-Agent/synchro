"use client";
// Một danh sách giọng cho ba chỗ: chọn giọng (trang chữ, đổi giọng, trợ lý), quản lý giọng của tài khoản, và thư viện.
// Ô tìm nhận tên, chất giọng, vùng, hoặc một Voice ID. Mỗi hàng: nét giọng bấm để nghe thử, tên, vùng, việc làm được.
import "../styles/speech-tools.css";
import { useEffect, useRef } from "react";
import { useStripActive } from "../strip";
import { tf, tr, trc, untranslated } from "../i18n";
import { PhIcon } from "../phicon";
import { Spinner } from "../spinner";
import { AGES } from "../../shared/speech/data";
import { LANGS, fmtNum, type Voice } from "./client";
import { Find, Mark, Pill, Pills } from "./controls";
import { useFrameInfo } from "./frame";
import { MenuButton } from "./layers";
import { Hear } from "./stroke";
import { NO_FILTER, kindOf, placeOf, useVoiceFind,
  type VoiceFilter, type VoiceFind, type VoiceMode } from "./voicefind";

const chips = (): [string, string][] => [["", "Tất cả"], ["own", trc("Tôi tạo", "Speech")], ["female", "Nữ"],
  ["male", "Nam"], ["vi", "Tiếng Việt"], ["en", "Tiếng Anh"]];
const LIB_CHIPS: [string, string][] = [["", "Tất cả"], ["new", "Mới nhất"], ["female", "Nữ"], ["male", "Nam"],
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

function Filters({ find, close }: { find: VoiceFind; close: () => void }) {
  const { f, setF } = find, lib = find.mode === "library";
  const put = (p: Partial<VoiceFilter>) => { setF({ ...f, ...p }); close(); };
  const group = (name: string, k: "age" | "use" | "kind" | "lang", l: [string, string][]) => (
    <div key={k}><h3>{name}</h3><Pills>{l.map(([id, n]) => (
      <Pill key={id} on={f[k] === id} onClick={() => put({ [k]: f[k] === id ? "" : id })}>{n}</Pill>))}</Pills></div>
  );
  return (
    <>
      {group(trc("Tuổi", "Speech"), "age", AGES.map(([n, k]) => [k, n]))}
      {group(trc("Dùng để", "Speech"), "use", uses().map(([n, m, k]) => [lib ? k : m, n]))}
      {lib ? group("Ngôn ngữ", "lang", LANGS.filter(([c]) => c))
        : group(trc("Loại", "Speech"), "kind", KINDS.map((k) => [k, kindNames()[k]]))}
    </>
  );
}
/** Tên các điều kiện đang bật trong "Lọc thêm", để nút tự nói nó đang lọc gì. */
function moreName({ f, mode }: VoiceFind) {
  const lib = mode === "library";
  return [AGES.find((x) => x[1] === f.age)?.[0], uses().find((x) => x[lib ? 2 : 1] === f.use)?.[0],
    f.kind && kindNames()[f.kind as (typeof KINDS)[number]], f.lang && LANGS.find((x) => x[0] === f.lang)?.[1]]
    .filter((x): x is string => !!x).map((x) => tr(x)).join(", ");
}

/** Dấu chọn hàng loạt: những giọng xóa được. */
export type VoiceTicks = { ids: Set<string>; can: (v: Voice) => boolean; flip: (v: Voice) => void };
type RowProps = { v: Voice; mode: VoiceMode; on: boolean; ticks?: VoiceTicks | null; busy?: boolean; full?: boolean;
  onPick: (v: Voice) => void; onUse: (v: Voice) => void };
function VoiceRow({ v, mode, on, ticks, busy, full, onPick, onUse }: RowProps) {
  const can = !ticks || ticks.can(v), ticked = !!ticks?.ids.has(v.id), add = mode === "library" && !v.added;
  return (
    <div className={`sx-vi ${(ticks ? ticked : on) ? "on" : ""} ${can ? "" : "fix"}`}>
      <Hear voice={v} size="m" />
      <button type="button" className="nm" aria-pressed={ticks ? ticked : on} disabled={!can}
        onClick={() => (ticks ? ticks.flip(v) : onPick(v))}>
        <b><span className="cut" data-notr>{v.name}</span><Mark of={v} /></b>
        <small className="cut" data-notr={untranslated(v.desc) || undefined}>{v.desc || " "}</small></button>
      <span className="rg"><span className="cut" data-notr={v.accent ? true : undefined}>{placeOf(v) || v.lang}</span>
        <small className="cut">{mode === "library" ? tf("{n} người dùng", { n: fmtNum(v.uses ?? 0) })
          : kindName(v)}</small></span>
      <span className="ac">{v.need
        ? <span className="sx-need"><PhIcon ph="lock-simple" size={14} /><span data-notr>{v.need}</span></span>
        : ticks ? can && <i className={`sx-ck ${ticked ? "on" : ""}`}>{ticked && <PhIcon ph="check" size={14} />}</i>
          : mode === "pick" ? on && <PhIcon ph="check" />
            : <button type="button" className="sx-btn" disabled={busy || (add && full)} onClick={() => onUse(v)}>
              {busy ? <Spinner className="sx-spin" /> : null}{add ? "Thêm" : "Dùng"}</button>}</span>
    </div>
  );
}

const Note = ({ children, again }: { children: React.ReactNode; again?: () => void }) => (
  <p className="sx-err pad" role="status"><PhIcon ph="warning-circle" size={16} /><span>{children}</span>
    {again && <button type="button" className="sx-btn sm" onClick={again}>Thử lại</button>}</p>
);
/** Hàng trả lời khi trong ô tìm là một Voice ID. */
function IdRow({ find, onUse, busy }: { find: VoiceFind; onUse: (v: Voice) => void; busy?: string }) {
  const s = find.id;
  if (s.k === "wait") {
    return <p className="sx-live pad" role="status"><Spinner className="sx-spin" />Đang tìm giọng này</p>;
  }
  if (s.k === "missing") return <Note>Không có giọng nào với mã này.</Note>;
  if (s.k === "net") return <Note>Chưa hỏi được ElevenLabs. Kiểm tra mạng rồi thử lại.</Note>;
  if (s.k === "plan") return <Note>{s.text}</Note>;
  if (s.k !== "ok") return null;
  const v = s.voice, id = find.q.trim();
  return (
    <div className="sx-vi on">
      <Hear voice={v} size="m" />
      <span className="nm"><b><span className="cut" data-notr>{v.name}</span><Mark of={v} /></b>
        <small className="cut num" data-notr>{id}</small></span>
      <span className="rg"><span className="cut" data-notr>{placeOf(v) || v.desc}</span><small>{v.lang}</small></span>
      <span className="ac">{v.need
        ? <span className="sx-need"><PhIcon ph="lock-simple" size={14} /><span data-notr>{v.need}</span></span>
        : <button type="button" className="sx-btn" disabled={!!busy} onClick={() => onUse(v)}>Dùng</button>}</span>
    </div>
  );
}

export type VoiceListProps = {
  mode: VoiceMode; value?: string | null;
  /** Chọn một giọng. Ở chế độ pick là dùng luôn; ở hai chế độ kia là xem chi tiết. */
  onPick: (v: Voice) => void;
  /** Nút trên hàng (Dùng, Thêm). Không có thì như onPick. */
  onUse?: (v: Voice) => void;
  /** Mũi tên về trang trước. */
  onBack?: () => void;
  /** Sang trang Tạo giọng khi không có giọng khớp. */
  onCreate?: () => void;
  find?: VoiceFind; ticks?: VoiceTicks | null; busy?: string; full?: boolean; foot?: React.ReactNode;
  /** Chỉ hiện giọng qua được điều kiện này (ví dụ: giọng tự tạo để phối lại). */
  only?: (v: Voice) => boolean;
};
export function VoiceList(p: VoiceListProps) {
  const { mode, value, onPick, onBack, onCreate, ticks, busy, full, foot, only } = p;
  const own = useVoiceFind(mode, !p.find), find = p.find ?? own, { phone } = useFrameInfo();
  const use = p.onUse ?? onPick, { f, setF, shelf } = find, more = moreName(find);
  const end = useRef<HTMLDivElement>(null), add = useRef(shelf.add);
  const strip = useStripActive<HTMLDivElement>(`${mode}:${f.chip}:${phone}`);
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
  return (
    <>
      <div className="sx-vbar">
        {onBack && <button type="button" className="sx-ib" aria-label="Về trang trước" title="Về trang trước"
          onClick={onBack}><PhIcon ph="arrow-left" /></button>}
        <Find big value={find.q} onChange={find.setQ} placeholder="Tên, chất giọng, vùng, hoặc Voice ID" /></div>
      <div ref={strip} className={phone ? "sx-fil hstrip" : "sx-fil"} role="group"
        aria-label={trc("Lọc giọng", "Speech")}>
        {(mode === "library" ? LIB_CHIPS : chips()).map(([k, n]) => (
          <Pill key={k} on={f.chip === k} onClick={() => setF({ ...f, chip: k })}>{n}</Pill>))}
        <MenuButton className={`sx-pill ${more ? "set" : ""}`} width={320} pad label={trc("Lọc thêm", "Speech")}
          sheet={phone && trc("Lọc giọng", "Speech")} menu={(close) => <Filters find={find} close={close} />}>
          <PhIcon ph="sliders-horizontal" size={16} />{more || trc("Lọc thêm", "Speech")}</MenuButton>
        {more && <button type="button" className="sx-ib sm" aria-label="Bỏ lọc thêm" title="Bỏ lọc thêm"
          onClick={() => setF({ ...NO_FILTER, chip: f.chip })}><PhIcon ph="x" size={14} /></button>}
      </div>
      <div className="sx-in sx-vlist">
        {find.id.k !== "none" ? <IdRow find={find} onUse={use} busy={busy} />
          : !list ? <p className="sx-live pad" role="status"><Spinner className="sx-spin" />Đang tải giọng</p>
            : <>
              {list.map((v) => <VoiceRow key={v.id} v={v} mode={mode} on={v.id === value} ticks={ticks}
                busy={busy === v.id} full={full} onPick={onPick} onUse={use} />)}
              {shelf.err ? <Note again={shelf.again}>{shelf.err}</Note> : !list.length && (
                <p className="sx-p pad">{onCreate ? <>Không có giọng khớp. Thử chữ khác, hoặc{" "}
                  <button type="button" className="sx-lk" onClick={onCreate}>{trc("tạo giọng", "Speech")}</button></>
                  : "Không có giọng khớp."}</p>)}
              {shelf.more && <div ref={end} className="sx-live pad"><Spinner className="sx-spin" /></div>}
              {foot}
            </>}
      </div>
    </>
  );
}
