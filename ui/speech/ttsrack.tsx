"use client";
// Hàng cài đặt chỉ trang Đọc văn bản có: hiệu ứng âm thanh, từ điển phát âm, và bảng thẻ cảm xúc.
import { useEffect, useState } from "react";
import { DISTANCES, FX_VI, TAG_GROUPS } from "../../shared/speech/data";
import { tf, tr, trc } from "../i18n";
import { usePref } from "../store";
import { Spinner } from "../spinner";
import { useDicts, useEffectsCatalog } from "./client";
import { Find, Pill, Pills, Row, Seg, Toggle } from "./controls";

export type Fx = { filter?: string; space?: string; noise?: string; distance?: string };
/** Năm cảnh hay dùng, mỗi cảnh một hiệu ứng của ElevenLabs. */
const SCENES: Fx[] = [{ filter: "old_radio" }, { filter: "phone" }, { space: "hall" }, { noise: "cafe" },
  { space: "tunnel" }];
const PARTS: [keyof Fx, string][] = [["filter", "Lọc âm"], ["noise", "Tiếng nền"], ["space", "Không gian"],
  ["distance", "Khoảng cách"]];
const idOf = (f: Fx) => f.filter ?? f.space ?? f.noise ?? "";
const same = (a: Fx, b: Fx) => PARTS.every(([k]) => a[k] === b[k]);
const nameOf = (id: string) => trc(FX_VI[id] ?? DISTANCES.find((d) => d[0] === id)?.[1] ?? id, "Speech");
/** Phần gửi đi; undefined khi không dùng hiệu ứng nào. */
export function fxOut(f: Fx): Record<string, unknown> | undefined {
  const far = DISTANCES.find((d) => d[0] === f.distance)?.[2];
  const out = { ...(f.filter ? { filter: f.filter } : {}), ...(f.noise ? { noise: f.noise } : {}),
    ...(f.space ? { space: f.space } : {}), ...(far ? { distance: far } : {}) };
  return Object.keys(out).length ? out : undefined;
}

export function EffectsRow({ fx, onChange, format }: { fx: Fx; onChange: (f: Fx) => void; format: string }) {
  const cat = useEffectsCatalog(true), used = PARTS.flatMap(([k]) => fx[k] ?? []);
  const [own, setOwn] = useState(used.length > 0 && !SCENES.some((s) => same(s, fx)));
  const list = (k: keyof Fx) => (k === "distance" ? DISTANCES.map((d) => ({ id: d[0], name: d[1] }))
    : (k === "filter" ? cat?.filters : k === "noise" ? cat?.noises : cat?.spaces) ?? []);
  const flat = !!fx.space && !!format && !/^(mp3|opus|wav)/.test(format);
  return (
    <Row id="fx" label={trc("Tiếng nền và không gian", "Speech")}
      value={used.length ? <span data-notr>{used.map(nameOf).join(", ")}</span>
      : trc("Không", "Speech")}>
      <Pills>{SCENES.map((s) => <Pill key={idOf(s)} on={same(s, fx)}
        onClick={() => { setOwn(false); onChange(same(s, fx) ? {} : s); }}><span data-notr>{nameOf(idOf(s))}</span>
          </Pill>)}
        <Pill on={own} onClick={() => setOwn(!own)}>{trc("Tự chỉnh", "Speech")}</Pill></Pills>
      {own && PARTS.map(([k, label]) => !!list(k).length && <div key={k}>
        <p className="sx-lbl">{trc(label, "Speech")}</p>
        <Pills>{list(k).map((x) => <Pill key={x.id} on={fx[k] === x.id}
          onClick={() => onChange({ ...fx, [k]: fx[k] === x.id ? undefined : x.id })}>
          <span data-notr>{nameOf(x.id) === x.id ? x.name : nameOf(x.id)}</span></Pill>)}</Pills></div>)}
      {flat && <p className="sx-p">Không gian cần tệp MP3, Opus hoặc WAV.</p>}
    </Row>
  );
}

type Chosen = { id: string; version: string; name: string };
const MOST = 3;
/** Từ điển đang bật, luôn theo phiên bản mới nhất của nó. */
export function useChosenDicts(on: boolean) {
  const all = useDicts(on), [sel, setSel] = usePref<Chosen[]>("spDicts", []);
  useEffect(() => {
    if (!all) return;
    const now = sel.flatMap((s) => {
      const d = all.find((x) => x.id === s.id);
      return d ? [{ id: d.id, version: d.version, name: d.name }] : [];
    });
    if (JSON.stringify(now) !== JSON.stringify(sel)) setSel(now);
  }, [all, sel, setSel]);
  return { all, sel, setSel };
}
export function DictRow({ of: { all, sel, setSel }, onEdit }: { of: ReturnType<typeof useChosenDicts>;
  onEdit: () => void }) {
  const flip = (d: Chosen) => setSel(sel.some((x) => x.id === d.id) ? sel.filter((x) => x.id !== d.id)
    : [...sel, { id: d.id, version: d.version, name: d.name }]);
  return (
    <Row id="dict" label={trc("Tên riêng", "Speech")}
      value={sel.length ? <span data-notr>{sel.map((d) => d.name).join(", ")}</span> : trc("Không", "Speech")}>
      {all === null && <p className="sx-live" role="status"><Spinner className="sx-spin" />Đang tải…</p>}
      {all?.length === 0 && <p className="sx-p">Dạy AI đọc đúng tên riêng, chữ viết tắt.</p>}
      {all?.map((d) => {
        const on = sel.some((x) => x.id === d.id);
        return <Toggle key={d.id} label={d.name} hint={tf("{n} từ", { n: d.count })} checked={on}
          disabled={!on && sel.length >= MOST} onChange={() => flip(d)} />;
      })}
      <button type="button" className="sx-lk pad" onClick={onEdit}>{all?.length ? "Sửa từ điển"
        : "Tạo từ điển"}</button>
    </Row>
  );
}
export function NumberRow({ norm, onChange }: { norm: string; onChange: (norm: string) => void }) {
  const ways: [string, string][] = [["auto", trc("Tự đọc", "Speech")], ["on", trc("Thành chữ", "Speech")],
    ["off", trc("Giữ nguyên", "Speech")]];
  return <Row id="num" label={trc("Số và ký hiệu", "Speech")} value={ways.find((w) => w[0] === norm)?.[1]}>
    <Seg label={trc("Số và ký hiệu", "Speech")} showLabel={false} value={norm} options={ways} onChange={onChange} />
  </Row>;
}
export const SeedField = ({ seed, onChange }: { seed: string; onChange: (seed: string) => void }) => (
  <label className="sx-fld"><span>Mã để tạo lại đúng bản cũ</span>
    <input inputMode="numeric" value={seed} placeholder={trc("Ngẫu nhiên", "Speech")}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 10))} /></label>
);

/** Bảng thẻ cảm xúc: thẻ gửi đi là tiếng Anh, nút hiện tên theo ngôn ngữ giao diện. */
export function Tags({ onPick }: { onPick: (tag: string) => void }) {
  const [q, setQ] = useState(""), w = q.trim().toLowerCase();
  const groups = TAG_GROUPS.map((g) =>
    ({ ...g, tags: g.tags.filter(([t, n]) => !w || t.includes(w) || n.includes(w)
    || tr(n).toLowerCase().includes(w)) }))
    .filter((g) => g.tags.length);
  return (
    <>
      <Find value={q} onChange={setQ} placeholder={tr("Tìm: cười, thì thầm")} />
      {groups.map((g) => <div key={g.label}><h3>{trc(g.label, "Speech")}</h3><Pills>
        {g.tags.map(([t, n]) => <Pill key={t} title={t} onClick={() => onPick(t)}>{n}</Pill>)}</Pills></div>)}
      {!groups.length && <p className="sx-p">Không có thẻ nào khớp.</p>}
    </>
  );
}
