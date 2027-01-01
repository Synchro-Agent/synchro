"use client";
// Lựa chọn chung của các công cụ: model (nhớ theo từng công cụ, tự sang model thay khi hãng ngừng), thông số mới lấy từ
// danh mục, loại tệp, và giọng ở chân thẻ kèm tấm danh sách đầy đủ.
import { useEffect, useState } from "react";
import { usePref } from "../store";
import { locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import type { Cost, Swap, ToolKey } from "../../shared/types/speechfollow";
import type { Voice } from "./client";
import { Extras, FormatRow, ModelRow, SwapNote, type Values } from "./controls";
import { formatLabelOf } from "../../shared/speech/fmt";
import { seedOf } from "../../shared/speech/follow/seed";
import { creditsFor, extraValues, extrasFor, savedModel, toolInfo, useCatalogState } from "./follow";
import { useFrameInfo } from "./frame";
import { Hear, Orb } from "./orb";
import { PickPanel } from "./picks";
import type { Side } from "./shell";
import { VoiceList } from "./voicelist";
import { useVoiceFind } from "./voicefind";

const swapText = (s: Swap) => tf(s.why === "plan" ? "Gói hiện tại không dùng được {from}, đã chuyển sang {to}."
  : s.kind === "voice" ? "Thay cho {from}, giọng này không còn ở ElevenLabs."
    : "{from} đã ngừng, đã chuyển sang {to}.", { from: seedOf(s.from)?.name ?? s.from, to: s.to });
/** Model, thông số mới và định dạng của một công cụ. fields: phần gửi kèm lời gọi. */
export function useModel(tool: ToolKey) {
  const { cat, ready } = useCatalogState(), info = toolInfo(cat, tool);
  const [saved, setSaved] = usePref<Record<string, string>>("spModels", {});
  const [formats, setFormats] = usePref<Record<string, string>>("spFormats", {});
  const [values, setValues] = useState<Values>({}), [swaps, setSwaps] = useState<Swap[]>([]);
  const { model, swap } = savedModel(cat, tool, saved[tool]), id = model?.id ?? "";
  const from = ready && swap ? `${swap.from}>${id}` : "";
  useEffect(() => {
    if (!from || !swap) return;
    setSwaps((l) => [...l.filter((x) => x.kind !== "model"), swap]);
    setSaved((o) => ({ ...o, [tool]: id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- from gộp đủ những gì của swap
  }, [from]);
  const drop = (kind: Swap["kind"]) => setSwaps((l) => l.filter((x) => x.kind !== kind));
  const pick = (m: string) => { drop("model"); setSaved((o) => ({ ...o, [tool]: m })); };
  const format = info.formats.find((f) => f.id === formats[tool] && !f.need)?.id ?? info.formats[0]?.id ?? "";
  const extra = extraValues(info, id, values), own = extrasFor(info, id);
  const note = (kind: Swap["kind"]) => {
    const s = swaps.find((x) => x.kind === kind);
    return s && <SwapNote key={kind} onClose={() => drop(kind)}><span data-notr>{swapText(s)}</span></SwapNote>;
  };
  // Mặc định là thứ có hiệu lực khi người dùng chưa chọn gì, không phải phần tử đầu danh sách.
  const base = savedModel(cat, tool, null).model?.id ?? "";
  const forget = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== tool));
  return {
    info, model, id, format, limits: info.limits,
    /** Giọng, model hay loại tệp vừa được thay: dòng báo trên chân thẻ. */
    notes: swaps.length ? <>{note("voice")}{note("model")}{note("format")}</> : null,
    fields: { model: id, ...(format ? { format } : {}), ...(Object.keys(extra).length ? { extra } : {}) },
    /** Số mục ở đây đang khác mặc định; isNew: có thứ mới nằm trong tấm Tùy chỉnh. */
    changed: (info.models.length > 1 && id !== base ? 1 : 0) + (format !== (info.formats[0]?.id ?? "") ? 1 : 0)
      + Object.keys(extra).length,
    isNew: own.some((c) => c.isNew) || (info.models.length > 1 && info.models.some((x) => x.isNew
      && x.stage === "stable")),
    reset: () => { setSaved(forget); setFormats(forget); setValues({}); setSwaps([]); },
    /** Máy chủ báo đã thay thứ gì trong chính lần chạy này: hiện một dòng, và ghi lại model đã thay. */
    took: (l?: Swap[]) => {
      if (!l?.length) return;
      setSwaps(l);
      const m = l.find((x) => x.kind === "model" && x.toId);
      if (m?.toId) setSaved((o) => ({ ...o, [tool]: m.toId! }));
    },
    row: info.models.length > 1 ? <ModelRow models={info.models} value={id} onChange={pick} /> : null,
    extras: own.length ? <Extras list={info.extras} model={id} values={values} onChange={setValues} /> : null,
    formatRow: info.formats.length ? <FormatRow value={format}
      formats={info.formats.map((f) => ({ ...f, label: formatLabelOf(f.label, locale(), tr) }))}
      onChange={(f) => { drop("format"); setFormats((o) => ({ ...o, [tool]: f })); }} /> : null,
  };
}

/** Dán vào FormData như các trường khác: đối tượng thành JSON. */
export function setFields(fd: FormData, o: Record<string, unknown>) {
  for (const [k, v] of Object.entries(o)) fd.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
}
/** Giá của lần này: số credit khi biết độ dài, không thì giá theo đơn vị; null khi hãng chưa nêu giá. */
export const priceFor = (cost: Cost | null | undefined, amount: { sec?: number; chars?: number }) =>
  creditsFor(cost, amount) || cost || null;
export const perMin = (credits: number): Cost => ({ per: "min", credits, from: "table" });

// ---- giọng ở chân thẻ ----
/**
 * Giọng của một công cụ: nút ở chân thẻ (quả cầu để nghe, tên để đổi) và tấm Chọn giọng. k: khóa của tấm, khi một công
 * cụ có nhiều chỗ chọn giọng.
 */
export function useVoicePick(o: {
  label: string; voice: Voice | null; onVoice: (v: Voice) => void; only?: (v: Voice) => boolean;
  onCreate?: () => void; k?: string;
}) {
  const f = useFrameInfo(), k = o.k ?? "voice", open = f.panel === k, find = useVoiceFind("pick", open);
  const v = o.voice, { setQ } = find;
  // Đóng tấm rồi mở lại thì thấy đủ danh sách, không phải chữ tìm của lần trước.
  useEffect(() => { if (!open) setQ(""); }, [open, setQ]);
  const side: Side = { k, title: trc("Chọn giọng", "Speech"),
    body: <VoiceList find={find} value={v?.id} only={o.only} onPick={(x) => { o.onVoice(x); f.setPanel(""); }} />,
    foot: o.onCreate && <button type="button" className="sx-btn wide"
      onClick={o.onCreate}><PhIcon ph="plus" size={16} />
      {trc("Tạo giọng mới", "Speech")}</button> };
  return { side, pick: <PickPanel k={k} label={o.label} mark={v && <Hear voice={v} size={40} />}
    value={v ? <span data-notr>{v.name}</span> : trc("Chọn giọng", "Speech")} /> };
}

/**
 * Nhiều giọng cùng lúc (hội thoại, podcast): nút ở chân thẻ với quả cầu của từng người, và tấm để đổi giọng, thêm, bỏ.
 * Chọn đổi giọng của ai thì chính tấm đó thành danh sách giọng.
 */
export function useCastPick(o: {
  label: string; cast: { voice: Voice | null; name: string; note?: React.ReactNode }[];
  onVoice: (i: number, v: Voice) => void; onAdd?: () => void; onRemove?: (i: number) => void; onCreate?: () => void;
  head?: React.ReactNode;
}) {
  const f = useFrameInfo(), open = f.panel === "cast", [who, setWho] = useState<number | null>(null);
  const on = open && who !== null, find = useVoiceFind("pick", on), { setQ } = find;
  useEffect(() => { if (!open) setWho(null); }, [open]);
  useEffect(() => { if (!on) setQ(""); }, [on, setQ]);
  const list = (
    <>
      {o.head}
      {o.cast.map((c, i) => <div key={i} className="sx-sp">{c.voice && <Hear voice={c.voice} size={40} />}
        <button type="button" className="grow" aria-label={tf("Đổi giọng của {name}", { name: c.name })}
          onClick={() => setWho(i)}><b className="cut" data-notr>{c.name}</b>
          <small className="cut">{c.note}</small></button>
        <PhIcon ph="caret-right" size={16} />
        {o.onRemove && <button type="button" className="sx-ib sm" title={tf("Bỏ {name}", { name: c.name })}
          aria-label={tf("Bỏ {name}", { name: c.name })} onClick={() => o.onRemove?.(i)}>
          <PhIcon ph="x" size={14} /></button>}</div>)}
    </>
  );
  const side: Side = who === null ? { k: "cast", title: o.label, body: list,
    foot: o.onAdd && <button type="button" className="sx-btn wide" onClick={o.onAdd}><PhIcon ph="plus" size={16} />
      {trc("Thêm người nói", "Speech")}</button> }
    : { k: "cast", title: trc("Chọn giọng", "Speech"),
      right: <button type="button" className="sx-tb" onClick={() => setWho(null)}>{o.label}</button>,
      body: <VoiceList find={find} value={o.cast[who]?.voice?.id}
        onPick={(v) => { o.onVoice(who, v); setWho(null); }} />,
      foot: o.onCreate && <button type="button" className="sx-btn wide" onClick={o.onCreate}>
        <PhIcon ph="plus" size={16} />{trc("Tạo giọng mới", "Speech")}</button> };
  const orbs = o.cast.filter((c) => !!c.voice).slice(0, 4);
  return { side, pick: <PickPanel k="cast" label={o.label} value={<span data-notr>{o.cast.map((c) => c.name)
    .join(", ")}</span>} mark={orbs.length > 0 && <span className="sx-orbs">{orbs.map((c, i) =>
    <Orb key={i} voice={c.voice?.id} size={32} />)}</span>} /> };
}
