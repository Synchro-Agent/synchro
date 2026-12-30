"use client";
// Lựa chọn chung của các công cụ: model (nhớ theo từng công cụ, tự sang model thay khi hãng ngừng), thông số mới lấy từ
// danh mục, định dạng tệp, và ô giọng ở đầu giá kèm danh sách đầy đủ.
import { useEffect, useState } from "react";
import { usePref } from "../store";
import { locale, tf, tr, trc, untranslated } from "../i18n";
import { PhIcon } from "../phicon";
import type { Cost, Swap, ToolKey } from "../../shared/types/speechfollow";
import { useMyVoices, type Voice } from "./client";
import { Extras, FormatRow, H2, ModelRow, SwapNote, type Values } from "./controls";
import { seedOf } from "../../shared/speech/follow/seed";
import { creditsFor, extraValues, savedModel, toolInfo, useCatalogState } from "./follow";
import { useFrameInfo } from "./frame";
import { Hear, Stroke, type StrokeVoice } from "./stroke";
import { VoiceList } from "./voicelist";
import { placeOf, useVoiceFind } from "./voicefind";

const swapText = (s: Swap) => tf(s.why === "plan" ? "Gói hiện tại không dùng được {from}, đã chuyển sang {to}."
  : s.kind === "voice" ? "Thay cho {from}, giọng này không còn ở ElevenLabs."
    : "{from} đã ngừng, đã chuyển sang {to}.", { from: seedOf(s.from)?.name ?? s.from, to: s.to });
/** "MP3 44,1 kHz · 128 kbps", "PCM 48 kHz (thô)": danh mục viết theo tiếng Việt, đổi dấu thập phân
 *  và phần trong ngoặc. */
const fileType = (label: string) => label
  .replace(/(\d+),(\d+)/, (_, a, b) => Number(`${a}.${b}`).toLocaleString(locale()))
  .replace(/\((.+)\)$/, (_, w: string) => `(${tr(w)})`);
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
  const extra = extraValues(info, id, values);
  const note = (kind: Swap["kind"]) => {
    const s = swaps.find((x) => x.kind === kind);
    return s && <SwapNote onClose={() => drop(kind)}><span data-notr>{swapText(s)}</span></SwapNote>;
  };
  return {
    info, model, id, format, note, limits: info.limits,
    fields: { model: id, ...(format ? { format } : {}), ...(Object.keys(extra).length ? { extra } : {}) },
    /** Máy chủ báo đã thay thứ gì trong chính lần chạy này: hiện một dòng, và ghi lại model đã thay. */
    took: (l?: Swap[]) => {
      if (!l?.length) return;
      setSwaps(l);
      const m = l.find((x) => x.kind === "model" && x.toId);
      if (m?.toId) setSaved((o) => ({ ...o, [tool]: m.toId! }));
    },
    row: <>{info.models.length > 1 && <ModelRow models={info.models} value={id} onChange={pick} />}{note("model")}</>,
    extras: info.extras.length ? <Extras list={info.extras} model={id} values={values} onChange={setValues} /> : null,
    formatRow: <><FormatRow formats={info.formats.map((f) => ({ ...f, label: fileType(f.label) }))} value={format}
      onChange={(f) => {
      drop("format"); setFormats((o) => ({ ...o, [tool]: f }));
    }} />{note("format")}</>,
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

// ---- ô giọng ----
/**
 * Giọng của một công cụ: ô ở đầu giá, và trang danh sách thay cho nội dung khi bấm Tất cả. Trong lúc ô tìm là một Voice
 * ID thì giá để trống: giọng đang chọn không phải giọng đang xem.
 */
export function useVoiceBox(o: {
  label: string; voice: Voice | null; onVoice: (v: Voice) => void; note?: React.ReactNode;
  only?: (v: Voice) => boolean; onCreate?: () => void;
}) {
  const [open, setOpen] = useState(false), { wide } = useFrameInfo();
  const mine = useMyVoices(), find = useVoiceFind("pick", open), v = o.voice;
  const pick = (x: Voice) => { o.onVoice(x); find.setQ(""); setOpen(false); };
  const rest = (mine ?? []).filter((x) => x.id !== v?.id && !x.need && (!o.only || o.only(x))).slice(0, 3);
  const place = [v?.desc, (v && placeOf(v)) || v?.lang].filter(Boolean).join(" · ");
  return {
    /** Trang danh sách, khi đang chọn. */
    page: open ? <VoiceList mode="pick" find={find} value={v?.id} only={o.only} onPick={pick} onCreate={o.onCreate}
      onBack={() => { find.setQ(""); setOpen(false); }} /> : null,
    /** Danh sách đang chiếm trang: tấm giá ở màn hẹp, hoặc giá khi đang tra một Voice ID, đều nhường chỗ. */
    bare: open && (!wide || find.id.k !== "none"),
    box: (
      <section className="sx-vb">
        <H2 right={<button type="button" className="sx-lk" onClick={() => setOpen(true)}>
          {trc("Tất cả", "Speech")}</button>}>{o.label}</H2>
        {v && <Hear voice={v} size="l" />}
        <button type="button" className="sx-vn" onClick={() => setOpen(true)}>
          <span className="grow"><b className="cut" data-notr={v ? true : undefined}>{v?.name ?? "Chọn giọng"}</b>
            <small className="cut" data-notr={untranslated(place) || undefined}>{place}</small></span>
          <PhIcon ph="caret-right" size={16} /></button>
        {o.note}
        {!!rest.length && <div className="sx-vq">{rest.map((x) => (
          <button key={x.id} type="button" className="sx-vr" onClick={() => pick(x)}><Stroke voice={x as StrokeVoice} />
            <b className="cut" data-notr>{x.name}</b>
            <small className="cut" data-notr={untranslated(x.desc) || undefined}>{x.desc}</small></button>))}</div>}
      </section>
    ),
  };
}
