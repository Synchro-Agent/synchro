"use client";
// Sáng tác: nhạc, tiếng động, nhạc cho video; và Tách nhạc. Tả bằng chữ ngay trên trang, mỗi lần tạo thêm một bản cạnh
// các bản trước để nghe so.
import { useEffect, useState } from "react";
import { usePref } from "../store";
import { locale, getLang, tf, tr, trc } from "../i18n";
import { MUSIC_CHIPS, MUSIC_DEFAULT_SEC, MUSIC_EX, SFX_CATS, STEM_CREDIT_PER_SEC,
  estSfxCredits } from "../../shared/speech/data";
import type { Swap } from "../../shared/types/speechfollow";
import { download, type Item } from "./client";
import { Area, Field, Seg, Slider, Toggle } from "./controls";
import { perMin, priceFor, setFields, useModel } from "./choose";
import type { DeckProps } from "./deck";
import { Recent, itemLane, jobLane, sendForm, sendJson, takeName, useFileTool, useJob, useMade,
  type Made } from "./made";
import { Paper } from "./script";
import { In, Screen } from "./shell";
import { useGift } from "./place";
import { MAX_MB } from "./source";
import { partsOf, type Part } from "./unzip";
import { Picture, VideoButton } from "./picture";
import type { ToolProps } from "./view";
import { Group, Words, addWord } from "./wordlist";

type Answer = { item: Item; swaps?: Swap[] };
export function MusicTool(p: ToolProps) {
  return p.sub === "stems" ? <Stems {...p} /> : p.sub === "video" ? <VideoMusic {...p} /> : <Music {...p} />;
}
/** Các bản của một công cụ sáng tác: bản mới nhất ở trên, tên theo thứ tự tạo. */
function takes(made: Made, extra: DeckProps["lanes"]): DeckProps {
  const n = made.items.length;
  const lanes = [...extra, ...made.items.map((it, i) => itemLane(it, { name: takeName(n - 1 - i),
    fresh: it.id === made.fresh, onDelete: () => made.remove(it) }))];
  return { lanes, active: made.active, onActive: made.setActive, keep: "none" };
}
const long = (s: number) => (s < 60 ? tf("{n} giây", { n: s.toLocaleString(locale()) })
  : s % 60 ? tf("{m} phút {s} giây", { m: Math.floor(s / 60), s: s % 60 }) : tf("{n} phút", { n: s / 60 }));
const pct = (n: number) => `${Math.round(n)}%`;
// Chữ đang viết còn nguyên khi sang công cụ khác rồi quay lại.
const kept = { music: "", lyrics: "", sfx: "", video: "", tags: "" };
function useText(k: keyof typeof kept) {
  const [v, set] = useState(kept[k]);
  return [v, (x: string) => { kept[k] = x; set(x); }] as const;
}

// ---- nhạc ----
type Lyr = "none" | "auto" | "mine";
function Music({ say }: ToolProps) {
  const m = useModel("music"), made = useMade("music", say), job = useJob("music", say);
  const [text, setText] = useText("music"), [lyrics, setLyrics] = useText("lyrics");
  const [lyr, setLyr] = usePref<Lyr>("spLyr", "auto"), [auto, setAuto] = useState(false);
  const [sec, setSec] = useState(MUSIC_DEFAULT_SEC), max = m.limits.maxSec ?? 300;
  useGift("music", (g) => { if (g.text) setText(g.text); });
  const ready = !!text.trim() && (lyr !== "mine" || !!lyrics.trim());
  const run = () => job.run(async (signal) => {
    const j = await sendJson<Answer>("music", { prompt: text.trim(), seconds: auto ? null : Math.min(sec, max),
      instrumental: lyr === "none", lyrics: lyr === "mine" ? lyrics : "", ...m.fields }, signal);
    m.took(j.swaps); made.add(j.item);
  });
  const empty = !text && !made.items.length;
  const rack = <>
    <section><Seg label={trc("Lời", "Speech")} value={lyr} onChange={setLyr}
      options={[["none", trc("Không lời", "Speech")], ["auto", trc("AI viết", "Speech")],
        ["mine", trc("Của tôi", "Speech")]]} /></section>
    <section>
      {!auto && <Slider label="Độ dài" min={Math.max(10, m.limits.minSec ?? 10)} max={max} step={5}
        value={Math.min(sec, max)}
        show={long(Math.min(sec, max))} onChange={setSec} />}
      <Toggle label="Để AI chọn độ dài" checked={auto} onChange={setAuto} />
    </section>
    <section>{m.row}{m.extras}{m.formatRow}</section>
  </>;
  const cost = priceFor(m.model?.cost, { sec: Math.min(sec, max) });
  return <Screen rack={rack}
    act={{ label: "Tạo nhạc", short: trc("Tạo", "Speech"), icon: "music-notes", run: () => void run(), disabled: !ready,
      price: !ready ? undefined : auto ? tr("Giá theo độ dài") : cost, busy: job.busy }}
    deck={made.items.length || job.on || job.err ? takes(made, jobLane(job,
      { name: takeName(made.items.length), title: text,
      again: () => void run() })) : null}
    page={<In>
      {empty && <h1>Bài nhạc nghe thế nào?</h1>}
      <Paper value={text} onChange={setText} placeholder="Tả thể loại, tâm trạng, nhạc cụ" label="Lời tả bản nhạc"
        maxLength={m.limits.chars} />
      {lyr === "mine" && <><h2 className="sx-gap">Lời bài hát</h2>
        <Paper value={lyrics} onChange={setLyrics} fixed="sm" label="Lời bài hát" maxLength={4000}
          placeholder="Dòng [Verse], [Chorus] để chia đoạn" /></>}
      <Words text={text} groups={MUSIC_CHIPS.map((g) => [g.label, g.items])}
        onPick={(w) => setText(addWord(text, w))} />
      {!text && <div className="sx-words"><Group name={trc("Mẫu", "Speech")}>{MUSIC_EX.map(([n, v]) => (
        <button key={n} type="button" onClick={() => setText(tr(v))}>{n}</button>))}</Group></div>}
      {!made.items.length && <div className="sx-rec"><Recent kinds={["music"]} icon="music-notes" onOpen={made.open} />
        </div>}
    </In>} />;
}

// ---- tiếng động ----
const FIRST = 4;
export function SfxTool({ say }: ToolProps) {
  const m = useModel("sfx"), made = useMade("sfx", say), job = useJob("sfx", say), [text, setText] = useText("sfx");
  const [auto, setAuto] = useState(true), [sec, setSec] = useState(5), [near, setNear] = useState(30);
  const [loop, setLoop] = useState(false), [all, setAll] = useState(false);
  useGift("sfx", (g) => { if (g.text) setText(g.text); });
  const ready = !!text.trim(), lo = m.limits.minSec ?? 0.5, hi = m.limits.maxSec ?? 30;
  const run = () => job.run(async (signal) => {
    const j = await sendJson<Answer>("sfx", { text: text.trim(), duration: auto ? null : sec,
      influence: near / 100, loop,
      ...m.fields }, signal);
    m.took(j.swaps); made.add(j.item);
  });
  const en = getLang() === "en";
  const cats = SFX_CATS.slice(0, all ? undefined : FIRST);
  const rack = <>
    <section>
      <Toggle label="Để AI chọn độ dài" checked={auto} onChange={setAuto} />
      {!auto && <Slider label="Độ dài" min={lo} max={hi} step={0.5} value={sec} show={long(sec)} onChange={setSec} />}
      <Slider label="Bám sát lời tả" min={0} max={100} step={1} value={near} show={pct(near)} onChange={setNear} />
      <Toggle label="Nối liền để lặp" checked={loop} onChange={setLoop} />
    </section>
    <section>{m.row}{m.extras}{m.formatRow}</section>
  </>;
  return <Screen rack={rack}
    act={{ label: "Tạo tiếng động", short: trc("Tạo", "Speech"), icon: "speaker-simple-high", run: () => void run(),
      disabled: !ready, busy: job.busy,
      price: !ready ? undefined : auto ? estSfxCredits(null) : priceFor(m.model?.cost, { sec }) ?? estSfxCredits(sec) }}
    deck={made.items.length || job.on || job.err ? takes(made, jobLane(job,
      { name: takeName(made.items.length), title: text,
      again: () => void run() })) : null}
    page={<In>
      {!text && !made.items.length && <h1>Cần tiếng động gì?</h1>}
      <Paper value={text} onChange={setText} placeholder="Tả nguồn âm, không gian, gần hay xa" label="Lời tả tiếng động"
        maxLength={m.limits.chars ?? 450} />
      <div className="sx-words">{cats.map((c) => <Group key={c.label} name={c.label}>{c.items.map(([vi, x]) => (
        <button key={x} type="button" data-notr={en || undefined}
          onClick={() => setText(en ? x : vi)}>{en ? x : vi}</button>))}
      </Group>)}</div>
      {!all && <button type="button" className="sx-btn sx-gap" onClick={() => setAll(true)}>Thêm ý tưởng</button>}
      {!made.items.length && <div className="sx-rec"><Recent kinds={["sfx"]} icon="speaker-simple-high"
        onOpen={made.open} /></div>}
    </In>} />;
}

// ---- nhạc cho video ----
function VideoMusic({ say }: ToolProps) {
  const t = useFileTool("vmusic", "video/*", say), m = useModel("videoMusic"), { file, sec, job, made } = t;
  const [text, setText] = useText("video"), [tags, setTags] = useText("tags"), [sfx, setSfx] = useState(false);
  const [show, setShow] = useState(true);
  const run = () => job.run(async (signal) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file, file.name);
    setFields(fd, { prompt: text, tags, sfx, ...m.fields });
    const j = await sendForm<Answer>("music/video", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const n = t.items.length, lanes = [
    ...jobLane(job, { name: takeName(n), title: file?.name ?? "", again: () => void run() }),
    ...t.items.map((it, i) => itemLane(it, { name: takeName(n - 1 - i), fresh: it.id === made.fresh,
      onDelete: () => made.remove(it) })), ...t.src(trc("Video gốc", "Speech"))];
  const film = file && <VideoButton on={show} onClick={() => setShow(!show)} />;
  const deck = t.has ? t.deck(lanes, { actions: film }) : t.drop(tr("Video nào cần nhạc?"),
    tf("MP4, MOV, WEBM, tới {n} MB. AI xem hình rồi viết nhạc theo nhịp cảnh.", { n: m.limits.maxMB ?? MAX_MB }));
  const at = lanes.find((l) => l.id === deck.active);
  return <Screen tall={t.has} deck={deck}
    rack={<>
      <section><Area label="Muốn nhạc thế nào" value={text} onChange={setText} maxLength={m.limits.chars ?? 1000}
        placeholder={tr("tươi vui, cao trào ở cuối")} />
        <Field label="Phong cách" value={tags} onChange={setTags} maxLength={300} placeholder="cinematic, piano" />
          </section>
      <section><Toggle label="Thêm tiếng động theo cảnh" checked={sfx}
        onChange={setSfx} />{m.row}{m.extras}{m.formatRow}</section>
    </>}
    act={{ label: trc("Làm nhạc", "Speech"), icon: "film-strip", run: () => void run(),
      disabled: !file || !!t.old, busy: job.busy,
      price: file && !t.old ? priceFor(m.model?.cost, { sec }) : undefined }}
    page={t.has ? <>{t.row(film)}
      {show && file && <Picture file={file} src={at?.src} />}</> : null} />;
}

// ---- tách nhạc ----
/** Các phần của một gói đã tách; bad: gói không mở được. */
function useParts(it?: Item) {
  const [got, setGot] = useState<{ id: string; parts: Part[]; bad?: boolean } | null>(null), url = it?.url, id = it?.id;
  useEffect(() => {
    if (!id || !url) return;
    let live = true;
    partsOf(id, url).then((parts) => live && setGot({ id, parts }), (e: Error) => {
      console.warn("[speech] không mở được gói nhạc đã tách:", e.message);
      if (live) setGot({ id, parts: [], bad: true });
    });
    return () => { live = false; };
  }, [id, url]);
  return got && got.id === id ? got : null;
}
function Stems({ say }: ToolProps) {
  const t = useFileTool("stems", "audio/*", say), m = useModel("stems"), { file, sec, job, made } = t;
  const [n, setN] = usePref<"2" | "6">("spStems", "6");
  const done = t.old ?? t.items.find((x) => String(x.meta.stems) === n), pack = useParts(done);
  const run = () => job.run(async (signal) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file, file.name); fd.set("stems", n);
    // Số phần quyết định model: gửi thêm tên model thì hai chỗ có thể nói khác nhau.
    const { model: _, ...rest } = m.fields;
    setFields(fd, rest);
    const j = await sendForm<Answer>("music/stems", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const title = file?.name ?? done?.title ?? "";
  const lanes = [
    ...jobLane(job, { name: trc("Tách nhạc", "Speech"), title, again: () => void run() }),
    ...(pack?.bad ? [{ id: "bad", name: trc("Tách nhạc", "Speech"), title,
      err: { text: tr("Không mở được gói đã tách") } }] : []),
    ...(pack?.parts ?? []).map((p) => ({ id: p.id, name: p.name, title, src: p.url, sec: sec || undefined,
      dl: { url: p.url, name: p.file } })),
    ...t.src()];
  const six = n === "6", ok = done && !job.on;
  return <Screen tall={t.has} page={t.has ? t.row() : null}
    rack={t.old ? null : <><section><Seg label="Tách thành" value={n} onChange={setN}
      options={[["2", tf("{n} phần", { n: 2 })], ["6", tf("{n} phần", { n: 6 })]]} />
      <p className="sx-p">{six ? "Giọng hát, trống, bass, guitar, piano, phần còn lại." : "Giọng hát và nhạc."}</p>
    </section>
    {(m.info.formats.length > 1 || m.extras) && <section>{m.extras}{m.formatRow}</section>}</>}
    act={ok ? { label: "Tải cả gói", icon: "download-simple",
      run: () => download(done.url!) }
      : { label: trc("Tách nhạc", "Speech"), icon: "vinyl-record", run: () => void run(),
        disabled: !file, busy: job.busy,
        price: file ? priceFor(m.model?.cost ?? perMin(STEM_CREDIT_PER_SEC * 60), { sec }) : undefined }}
    deck={t.has ? t.deck(lanes, { title }) : t.drop(tr("Tách bài hát nào?"),
      tf("MP3, WAV, M4A, tới {n} MB. Mỗi phần tách ra là một làn.", { n: m.limits.maxMB ?? MAX_MB }),
      { recent: <Recent kinds={["stems"]} icon="vinyl-record" onOpen={made.open} /> })} />;
}
