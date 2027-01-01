"use client";
// Nhạc, tiếng động, nhạc cho video; và tách giọng hát khỏi nhạc. Tả bằng chữ ngay trên trang, mỗi lần tạo thêm một bản
// cạnh các bản trước để nghe so.
import { useEffect, useState } from "react";
import { usePref } from "../store";
import { locale, getLang, tf, tr, trc } from "../i18n";
import { MUSIC_CHIPS, MUSIC_DEFAULT_SEC, MUSIC_EX, SFX_CATS, STEM_CREDIT_PER_SEC,
  estSfxCredits } from "../../shared/speech/data";
import type { Swap } from "../../shared/types/speechfollow";
import { download, postForm, type Item } from "./client";
import { Area, Field, Slider, Toggle } from "./controls";
import { perMin, priceFor, setFields, useModel } from "./choose";
import type { DeckProps } from "./deck";
import { itemLane, jobLane, sendJson, takeName, useFileTool, useJob, useMade,
  type Made } from "./made";
import { Paper } from "./script";
import { PickMenu, PickOne } from "./picks";
import { In, MenuButton, Screen } from "./shell";
import { PhIcon } from "../phicon";
import { useFrameInfo } from "./frame";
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
  const { phone } = useFrameInfo();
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
  const at = Math.min(sec, max), cost = priceFor(m.model?.cost, { sec: at }), name = trc("Gợi ý từ", "Speech");
  const songs: { k: Lyr; name: string }[] = [{ k: "none", name: trc("Không lời", "Speech") },
    { k: "auto", name: trc("AI viết", "Speech") }, { k: "mine", name: trc("Của tôi", "Speech") }];
  return <Screen notes={m.notes}
    act={{ label: "Tạo nhạc", icon: "music-notes", run: () => void run(), disabled: !ready,
      price: !ready ? undefined : auto ? tr("Giá theo độ dài") : cost, busy: job.busy }}
    picks={<><PickOne label={trc("Lời", "Speech")} value={lyr} options={songs} onChange={setLyr} />
      <PickMenu label={trc("Độ dài", "Speech")} pad width={280} value={auto ? trc("AI chọn", "Speech") : long(at)}
        menu={() => <><Toggle label="Để AI chọn độ dài" checked={auto} onChange={setAuto} />
          {!auto && <Slider label={trc("Độ dài", "Speech")} max={max} step={5} value={at}
            min={Math.max(10, m.limits.minSec ?? 10)}
            show={long(at)} onChange={setSec} />}</>} /></>}
    set={{ sound: m.formatRow, more: (m.row || m.extras) && <>{m.row}{m.extras}</> }}
    changed={m.changed} isNew={m.isNew} onReset={m.reset}
    deck={made.items.length || job.on || job.err ? takes(made, jobLane(job,
      { name: takeName(made.items.length), title: text,
      again: () => void run() })) : null}
    foot={<><MenuButton width={340} pad sheet={phone && name} menu={(close) => <>
      <div className="sx-words"><Group name={trc("Mẫu", "Speech")}>{MUSIC_EX.map(([n, v]) => (
        <button key={n} type="button" onClick={() => { close(); setText(tr(v)); }}>{n}</button>))}</Group></div>
      <Words text={text} groups={MUSIC_CHIPS.map((g) => [g.label, g.items])}
        onPick={(w) => setText(addWord(text, w))} /></>}><PhIcon ph="sparkle" /><span>{name}</span></MenuButton>
      <span className="grow" />{!!text && <button type="button" className="sx-tb" onClick={() => setText("")}>
        {trc("Xóa hết", "Speech")}</button>}</>}
    page={<In className="write">
      <Paper value={text} onChange={setText} placeholder="Tả thể loại, tâm trạng, nhạc cụ" label="Lời tả bản nhạc"
        maxLength={m.limits.chars} />
      {lyr === "mine" && <><h2 className="sx-gap">Lời bài hát</h2>
        <Paper value={lyrics} onChange={setLyrics} fixed="sm" label="Lời bài hát" maxLength={4000}
          placeholder="Dòng [Verse], [Chorus] để chia đoạn" /></>}
    </In>} />;
}

// ---- tiếng động ----
export function SfxTool({ say }: ToolProps) {
  const m = useModel("sfx"), made = useMade("sfx", say), job = useJob("sfx", say), [text, setText] = useText("sfx");
  const [auto, setAuto] = useState(true), [sec, setSec] = useState(5), [near, setNear] = useState(30);
  const [loop, setLoop] = useState(false), { phone } = useFrameInfo();
  useGift("sfx", (g) => { if (g.text) setText(g.text); });
  const ready = !!text.trim(), lo = m.limits.minSec ?? 0.5, hi = m.limits.maxSec ?? 30;
  const run = () => job.run(async (signal) => {
    const j = await sendJson<Answer>("sfx", { text: text.trim(), duration: auto ? null : sec,
      influence: near / 100, loop,
      ...m.fields }, signal);
    m.took(j.swaps); made.add(j.item);
  });
  const en = getLang() === "en";
  const name = trc("Gợi ý", "Speech");
  return <Screen notes={m.notes}
    act={{ label: "Tạo tiếng động", icon: "speaker-simple-high", run: () => void run(),
      disabled: !ready, busy: job.busy,
      price: !ready ? undefined : auto ? estSfxCredits(null) : priceFor(m.model?.cost, { sec }) ?? estSfxCredits(sec) }}
    picks={<PickMenu label={trc("Độ dài", "Speech")} pad width={280} value={<>{auto ? trc("AI chọn", "Speech")
      : long(sec)}{loop && <>{" · "}{trc("lặp liền", "Speech")}</>}</>}
      menu={() => <><Toggle label="Để AI chọn độ dài" checked={auto} onChange={setAuto} />
        {!auto && <Slider label={trc("Độ dài", "Speech")} min={lo} max={hi} step={0.5} value={sec} show={long(sec)}
          onChange={setSec} />}
        <Toggle label="Lặp liền mạch" checked={loop} onChange={setLoop} /></>} />}
    set={{ say: <Slider label="Bám sát lời tả" min={0} max={100} step={1} value={near} show={pct(near)}
      onChange={setNear} />, sound: m.formatRow, more: (m.row || m.extras) && <>{m.row}{m.extras}</> }}
    changed={m.changed + (near !== 30 ? 1 : 0)} isNew={m.isNew} onReset={() => { setNear(30); m.reset(); }}
    deck={made.items.length || job.on || job.err ? takes(made, jobLane(job,
      { name: takeName(made.items.length), title: text,
      again: () => void run() })) : null}
    foot={<><MenuButton width={340} pad sheet={phone && name} menu={(close) => <div className="sx-words">
      {SFX_CATS.map((c) => <Group key={c.label} name={c.label}>{c.items.map(([vi, x]) => (
        <button key={x} type="button" data-notr={en || undefined}
          onClick={() => { close(); setText(en ? x : vi); }}>{en ? x : vi}</button>))}</Group>)}</div>}>
      <PhIcon ph="sparkle" /><span>{name}</span></MenuButton>
      <span className="grow" />{!!text && <button type="button" className="sx-tb" onClick={() => setText("")}>
        {trc("Xóa hết", "Speech")}</button>}</>}
    page={<In className="write">
      <Paper value={text} onChange={setText} placeholder="Tả nguồn âm, không gian, gần hay xa" label="Lời tả tiếng động"
        maxLength={m.limits.chars ?? 450} /></In>} />;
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
    const j = await postForm<Answer>("music/video", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const n = t.items.length, lanes = [
    ...jobLane(job, { name: takeName(n), title: file?.name ?? "", again: () => void run() }),
    ...t.items.map((it, i) => itemLane(it, { name: takeName(n - 1 - i), fresh: it.id === made.fresh,
      onDelete: () => made.remove(it) })), ...t.src(trc("Video gốc", "Speech"))];
  if (!t.has) {
    return <Screen page={t.drop(tr("Đưa video vào đây"),
      tf("MP4, MOV, WEBM, tới {n} MB. AI xem hình rồi viết nhạc theo nhịp cảnh.", { n: m.limits.maxMB ?? MAX_MB }),
      { icon: "film-strip" })} />;
  }
  const film = file && <VideoButton on={show} onClick={() => setShow(!show)} />, deck = t.deck(lanes);
  const at = lanes.find((l) => l.id === deck.active);
  return <Screen tall deck={deck} notes={m.notes}
    set={{ say: <><Area label="Muốn nhạc thế nào" value={text} onChange={setText} maxLength={m.limits.chars ?? 1000}
      placeholder={tr("tươi vui, cao trào ở cuối")} />
      <Field label={trc("Phong cách", "Speech")} value={tags} onChange={setTags} maxLength={300}
        placeholder="cinematic, piano" /></>,
    sound: <><Toggle label="Thêm tiếng động theo cảnh" checked={sfx} onChange={setSfx} />{m.formatRow}</>,
    more: (m.row || m.extras) && <>{m.row}{m.extras}</> }}
    changed={m.changed + (text.trim() ? 1 : 0) + (tags.trim() ? 1 : 0) + (sfx ? 1 : 0)} isNew={m.isNew}
    onReset={() => { setText(""); setTags(""); setSfx(false); m.reset(); }}
    act={{ label: trc("Làm nhạc", "Speech"), icon: "film-strip", run: () => void run(),
      disabled: !file || !!t.old, busy: job.busy,
      price: file && !t.old ? priceFor(m.model?.cost, { sec }) : undefined }}
    page={<>{t.row(film)}{show && file && <Picture file={file} src={at?.src} />}</>} />;
}

// ---- tách giọng hát và nhạc ----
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
    const j = await postForm<Answer>("music/stems", fd, signal);
    m.took(j.swaps); t.added(j.item);
  });
  const title = file?.name ?? done?.title ?? "";
  const lanes = [
    ...jobLane(job, { name: trc("Tách", "Speech"), title, again: () => void run() }),
    ...(pack?.bad ? [{ id: "bad", name: trc("Tách", "Speech"), title,
      err: { text: tr("Không mở được gói đã tách") } }] : []),
    ...(pack?.parts ?? []).map((p) => ({ id: p.id, name: p.name, title, src: p.url, sec: sec || undefined,
      dl: { url: p.url, name: p.file } })),
    ...t.src()];
  if (!t.has) {
    return <Screen page={t.drop(tr("Đưa bản thu vào đây"),
      tf("MP3, WAV, M4A, tới {n} MB. Mỗi phần tách ra là một làn.", { n: m.limits.maxMB ?? MAX_MB }),
      { icon: "vinyl-record" })} />;
  }
  const ok = done && !job.on, ways: { k: "2" | "6"; name: string; hint: string }[] = [
    { k: "2", name: tf("{n} phần", { n: 2 }), hint: "Giọng hát và nhạc." },
    { k: "6", name: tf("{n} phần", { n: 6 }), hint: "Giọng hát, trống, bass, guitar, piano, phần còn lại." }];
  return <Screen tall page={t.row()} notes={m.notes}
    picks={!t.old && <PickOne label={trc("Tách thành", "Speech")} value={n} options={ways} onChange={setN} />}
    set={t.old ? null : { sound: m.formatRow, more: m.extras }} changed={m.changed} isNew={m.isNew} onReset={m.reset}
    act={ok ? { label: "Tải cả gói", icon: "download-simple", run: () => download(done.url!) }
      : { label: trc("Tách", "Speech"), icon: "vinyl-record", run: () => void run(), disabled: !file, busy: job.busy,
        price: file ? priceFor(m.model?.cost ?? perMin(STEM_CREDIT_PER_SEC * 60), { sec }) : undefined }}
    deck={t.deck(lanes, { title })} />;
}
