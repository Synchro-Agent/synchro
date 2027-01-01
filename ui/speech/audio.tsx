"use client";
// Đổi giọng và Lọc tạp âm: một tệp vào, một bản mới ra, hai làn chạy cùng giờ để so ngay với bản gốc.
import { useState } from "react";
import { locale, tf, tr, trc } from "../i18n";
import { VOICE_CREDIT_PER_MIN } from "../../shared/speech/data";
import { download, on, usePlan, postForm, type Item } from "./client";
import { Slider, Toggle } from "./controls";
import { perMin, priceFor, setFields, useModel, useVoicePick } from "./choose";
import { useFrameInfo } from "./frame";
import { fileOfItem, itemLane, jobLane, useFileTool } from "./made";
import { Screen } from "./shell";
import { MAX_MB } from "./source";
import type { Swap } from "../../shared/types/speechfollow";
import type { ToolProps } from "./view";

// ElevenLabs không nhận đoạn ngắn hơn chừng này để đổi giọng. Nói ngay khi có tệp, không chờ gửi lên mới biết.
const MIN_CHANGER_SEC = 4.6;
const ACCEPT = "audio/*,video/*";
type Made = { item: Item; swaps?: Swap[] };
const pct = (n: number) => `${Math.round(n)}%`;

export function ChangerTool({ say, voice, setVoice, go }: ToolProps) {
  const t = useFileTool("changer", ACCEPT, say), m = useModel("changer"), { file, sec, job, made } = t;
  const [stab, setStab] = useState(50), [sim, setSim] = useState(75), [style, setStyle] = useState(0);
  const [boost, setBoost] = useState(true), [den, setDen] = useState(false);
  const to = useVoicePick({ label: trc("Đổi sang", "Speech"), voice, onVoice: setVoice,
    onCreate: () => go("create") });
  const max = m.limits.maxSec ?? 300;
  const bad = file && sec > 0 ? sec < MIN_CHANGER_SEC
    ? tf("Bản thu dài {n} giây, cần ít nhất {m} giây.", { n: sec.toLocaleString(locale(),
      { maximumFractionDigits: 1 }),
      m: MIN_CHANGER_SEC.toLocaleString(locale()) })
    : sec > max ? tf("Bản thu dài hơn {n} phút. Cắt ngắn rồi thử lại.", { n: Math.round(max / 60) }) : "" : "";
  const run = () => job.run(async (signal) => {
    if (!file || !voice) return;
    const fd = new FormData();
    fd.set("file", file, file.name);
    setFields(fd, { voice: voice.id, voiceName: voice.name, stability: stab / 100, similarity: sim / 100,
      style: style / 100, boost, denoise: den, ...m.fields });
    const j = await postForm<Made>("changer", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const lanes = [
    ...jobLane(job, { name: voice?.name ?? "", voice: voice?.id, title: file?.name ?? "", again: () => void run() }),
    ...t.items.map((it) => itemLane(it, {
      name: String(it.meta.voiceName || trc("Giọng mới", "Speech")), sub: trc("Giọng mới", "Speech"),
      fresh: it.id === made.fresh, onDelete: () => made.remove(it) })),
    ...t.src()];
  const price = priceFor(m.model?.cost ?? perMin(VOICE_CREDIT_PER_MIN), { sec });
  const off = (stab !== 50 ? 1 : 0) + (sim !== 75 ? 1 : 0) + (style ? 1 : 0) + (boost ? 0 : 1) + (den ? 1 : 0);
  const reset = () => { setStab(50); setSim(75); setStyle(0); setBoost(true); setDen(false); m.reset(); };
  if (!t.has) {
    return <Screen page={t.drop(tr("Đưa bản thu vào đây"),
      tf("Tới {n} phút mỗi lần. Nhấn nhá và cảm xúc của bạn được giữ nguyên.", { n: Math.round(max / 60) }),
      { icon: "arrows-left-right", record: { key: "Ghi âm trực tiếp", max } })} />;
  }
  return <Screen tall page={t.row()} picks={to.pick} sides={[to.side]} notes={m.notes}
    set={{ say: <><Slider label={trc("Giọng điệu", "Speech")} min={0} max={100} step={1} value={stab} show={pct(stab)}
      left={trc("Biểu cảm", "Speech")} right={trc("Đều giọng", "Speech")} onChange={setStab} />
      <Slider label="Giống giọng đích" min={0} max={100} step={1} value={sim} show={pct(sim)} onChange={setSim} />
      <Slider label={trc("Phong cách", "Speech")} min={0} max={100} step={1} value={style} show={pct(style)}
        onChange={setStyle} />
      <Toggle label="Làm rõ giọng" checked={boost} onChange={setBoost} />
      <Toggle label="Lọc tạp âm trước" checked={den} onChange={setDen} /></>,
    sound: m.formatRow, more: (m.row || m.extras) && <>{m.row}{m.extras}</> }}
    changed={m.changed + off} isNew={m.isNew} onReset={reset}
    act={{ label: trc("Đổi giọng", "Speech"), icon: "arrows-left-right", run: () => void run(),
      disabled: !file || !voice || !!bad || !!t.old, note: bad || undefined, price: file && !t.old ? price : undefined,
      busy: job.busy }}
    deck={t.deck(lanes)} />;
}

export function IsolateTool({ say, go }: ToolProps) {
  const plan = usePlan(), f = useFrameInfo(), t = useFileTool("isolate", ACCEPT, say), m = useModel("isolate"),
    { file, sec, job, made } = t;
  const run = () => job.run(async (signal) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file, file.name);
    setFields(fd, m.fields);
    const j = await postForm<Made>("isolate", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const done = t.items[0];
  const lanes = [
    ...jobLane(job, { name: trc("Đã lọc", "Speech"), title: file?.name ?? "", again: () => void run() }),
    ...t.items.map((it) => itemLane(it, { name: trc("Đã lọc", "Speech"), sub: tr("Chỉ giọng nói"),
      fresh: it.id === made.fresh, onDelete: () => made.remove(it) })),
    ...t.src()];
  const songs = <>{tf("Giữ lại giọng nói, bỏ nhạc nền và tiếng ồn. Tới {n} MB.", { n: m.limits.maxMB ?? MAX_MB })}
    {on(plan, "music") && <>{" "}{tr("Bài hát thì dùng")}{" "}
      <button type="button" className="sx-lk" onClick={() => go("music", "stems")}>
        {trc("Tách giọng hát và nhạc", "Speech")}</button>.</>}</>;
  if (!t.has) {
    return <Screen page={t.drop(tr("Đưa bản thu vào đây"), songs, {
      icon: "funnel-simple", record: { key: "Ghi âm" } })} />;
  }
  // Mang bản đã lọc sang công cụ khác: cùng bảng chọn như khi thả một tệp vào trang.
  const ok = done && !job.on, use = () => { if (done) fileOfItem(done).then(f.use, (e: Error) => say(e.message)); };
  return <Screen tall page={t.row()} notes={m.notes} changed={m.changed} isNew={m.isNew} onReset={m.reset}
    set={ok ? null : { more: (m.row || m.extras) && <>{m.row}{m.extras}</> }}
    picks={ok && <button type="button" className="sx-tb" onClick={use}>Dùng ở công cụ khác</button>}
    act={ok ? { label: "Tải bản đã lọc", icon: "download-simple", run: () => download(done.url!) }
      : { label: trc("Lọc tạp âm", "Speech"), icon: "funnel-simple", run: () => void run(), disabled: !file,
        price: file ? priceFor(m.model?.cost ?? perMin(VOICE_CREDIT_PER_MIN), { sec }) : undefined, busy: job.busy }}
    deck={t.deck(lanes)} />;
}
