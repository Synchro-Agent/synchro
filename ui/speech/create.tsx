"use client";
// Tạo giọng: giọng của chính mình (nhanh, hoặc giống nhất qua huấn luyện), tả bằng lời, phối từ giọng đã có. Mẫu ghi
// và bản nháp nằm trên bàn nghe như mọi bản khác.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fileDuration } from "../audioplayer";
import { getLang, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { DESIGN_PRESETS, REMIX_IDEAS } from "../../shared/speech/data";
import { api, on, post, postForm, reloadVoices, usePlan, type Voice } from "./client";
import { Area, Field, H2, LangRow, Line, Row, Slider, Toggle } from "./controls";
import { priceFor, useModel, useVoiceBox } from "./choose";
import type { DeckProps, Lane } from "./deck";
import { useFrameInfo } from "./frame";
import { Failed, jobLane, sendJson, takeClone, useJob } from "./made";
import { Paper } from "./script";
import { In, Screen, type ActProps } from "./shell";
import { KeptRecording, fits, giveFile, useRecorder, useTaker, type RecorderState } from "./source";
import type { ToolProps } from "./view";
import { useSlots } from "./voices";
import { Group, Words, addWord } from "./wordlist";

type Way = "clone" | "pvc" | "design" | "remix";
const WAYS: { k: Way; feat: "ivc" | "pvc" | "design" | "remix"; icon: string; name: string; note: () => string }[] = [
  { k: "clone", feat: "ivc", icon: "microphone", name: "Giọng của tôi",
    note: () => tf("Đọc vài câu, từ {n} giây", { n: 10 }) },
  { k: "pvc", feat: "pvc", icon: "user-sound", name: "Giọng của tôi, giống nhất",
    note: () => tf("Từ {n} phút ghi âm, huấn luyện vài giờ", { n: 10 }) },
  { k: "design", feat: "design", icon: "magic-wand", name: "Tả bằng lời", note: () => tr("Ra ba bản để chọn") },
  { k: "remix", feat: "remix", icon: "arrows-left-right", name: "Phối từ giọng đã có",
    note: () => tr("Trẻ hơn, trầm hơn, đổi vùng") },
];
const OLD: Record<string, Way> = { ivc: "clone" };

export function CreateTool(p: ToolProps) {
  const plan = usePlan(), slots = useSlots(), { phone } = useFrameInfo();
  const want = OLD[p.sub] ?? p.sub, open = WAYS.filter((w) => on(plan, w.feat)),
    way = open.find((w) => w.k === want)?.k;
  const back = !phone && <button type="button" className="sx-btn" onClick={() => p.setSub("")}>
    {trc("Cách khác", "Speech")}</button>;
  if (way === "clone") return <Clone {...p} back={back} />;
  if (way === "pvc") return <Pro {...p} back={back} />;
  if (way === "design" || way === "remix") return <Draft key={way} {...p} way={way} back={back} />;
  return <Screen tools={!phone && <span className="mut num sx-slot">{slots.text}</span>} page={<In>
    <h1>Giọng mới từ đâu?</h1>
    {open.map((w) => (
      <button key={w.k} type="button" className="sx-bl" onClick={() => p.setSub(w.k)}><PhIcon ph={w.icon} size={22} />
        <b className="cut">{w.name}</b><small className="cut">{w.note()}</small><PhIcon ph="caret-right" size={16} />
          </button>))}
  </In>} />;
}
type Sub = ToolProps & { back: React.ReactNode };
/** Điện thoại không có nút "Cách khác" ở hàng tên, nên nó đứng đầu tấm cài đặt. */
function Other({ setSub }: { setSub: (s: string) => void }) {
  return useFrameInfo().phone ? <section><Line label={trc("Cách khác", "Speech")} icon="arrow-left"
    onClick={() => setSub("")} />
    </section> : null;
}

// ---- mẫu giọng ----
type Sample = { id: string; f: File; sec: number; url: string };
const MOST = 25, MB_EACH = 10, ACCEPT = "audio/*,video/*";
// Mẫu đã ghi giữ qua việc sang công cụ khác: ghi lại từ đầu rất mất công.
const box: Record<"clone" | "pvc", Sample[]> = { clone: [], pvc: [] };
const subs = new Set<() => void>();
const watch = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const NONE: Sample[] = [];
let seq = 1;
function useSamples(k: "clone" | "pvc") {
  const list = useSyncExternalStore(watch, () => box[k], () => NONE), [active, setActive] = useState("");
  const put = (l: Sample[]) => { box[k] = l; subs.forEach((f) => f()); };
  const add = async (files: File[]) => {
    const l = await Promise.all(files.map(async (f) => ({ id: `s${seq++}`, f, sec: await fileDuration(f),
      url: URL.createObjectURL(f) })));
    put([...box[k], ...l].slice(0, MOST));
    setActive(l[l.length - 1]?.id ?? "");
  };
  const drop = (id: string) => {
    const x = box[k].find((s) => s.id === id);
    put(box[k].filter((s) => s.id !== id));
    if (x) URL.revokeObjectURL(x.url);
  };
  const clear = () => { box[k].forEach((s) => URL.revokeObjectURL(s.url)); put([]); };
  const lanes: Lane[] = list.map((s, i) => ({ id: s.id, name: tf("Đoạn {n}", { n: i + 1 }), title: s.f.name, src: s.url,
    sec: s.sec || undefined, onDelete: () => drop(s.id) })).reverse();
  return { list, add, clear, lanes, active, setActive, total: list.reduce((n, x) => n + x.sec, 0) };
}
/** Bàn nghe của các mẫu: đang ghi thì nút tròn là Dừng, không thì có nút ghi thêm. */
const sampleDeck = (s: ReturnType<typeof useSamples>, rec: RecorderState, more: boolean): DeckProps | null => {
  if (rec.state !== "off") {
    return { lanes: s.lanes, active: s.active, onActive: s.setActive,
      rec: { on: true, label: tr("Dừng ghi"), icon: "stop",
      onClick: rec.stop, title: rec.state === "opening" ? tr("Đang mở micro") : trc("Đang ghi", "Speech"),
      time: clock(rec.sec), twin: true } };
  }
  return s.lanes.length ? { lanes: s.lanes, active: s.active || s.lanes[0].id, onActive: s.setActive, keep: "none",
    actions: more && <button type="button" className="sx-btn" onClick={() => void rec.start()}>
      <PhIcon ph="microphone" size={16} />Ghi đoạn nữa</button> } : null;
};
const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

/** Đoạn văn để đọc to: AI viết, mỗi lần ghi xong thì sang đoạn khác. */
function usePassage(say: (m: string) => void) {
  const [lang, setLang] = useState<"vi" | "en">(getLang() === "en" ? "en" : "vi");
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), last = useRef("");
  const load = async (l = lang) => {
    setBusy(true);
    try { last.current = (await post<{ text: string }>("script", { lang: l, avoid: last.current })).text;
      setText(last.current); }
    catch (e) { say((e as Error).message); }
    setBusy(false);
  };
  const go = useRef(load);
  useEffect(() => { go.current = load; });
  useEffect(() => { void go.current(); }, []);
  return { text, busy, lang, next: () => void load(), flip: () => {
    const l = lang === "vi" ? "en" : "vi";
    setLang(l); setText(""); void load(l);
  } };
}
function Passage({ p, fold }: { p: ReturnType<typeof usePassage>; fold?: boolean }) {
  if (!p.text) return <div className="sx-sk" role="status" aria-label={tr("AI đang viết đoạn văn cho bạn đọc")}><i />
    <i /><i /></div>;
  return fold ? <blockquote data-notr>{p.text}</blockquote>
    : <div className="sx-paper" data-z={p.text.length > 420 ? "md" : "lg"} data-notr>{p.text}</div>;
}
/** Chân trang khi ghi mẫu: đoạn khác, đổi tiếng, và dùng tệp có sẵn. */
function PassageFoot({ p, onFiles, max, say }: {
  p: ReturnType<typeof usePassage>; onFiles: (f: File[]) => void; max: number; say: (m: string) => void;
}) {
  const pick = useRef<HTMLInputElement>(null);
  const take = (files: File[]) => {
    const good = files.filter((f) => fits(f, ACCEPT) && f.size <= max * 1048576),
      bad = files.find((f) => !good.includes(f));
    if (bad) giveFile({ accept: ACCEPT, maxMB: max, onFile: () => {} }, bad, say);
    if (good.length) onFiles(good);
  };
  useTaker({ accept: ACCEPT, maxMB: max, onFile: (f) => onFiles([f]) });
  return (
    <>
      <button type="button" className="sx-tb" disabled={p.busy} onClick={p.next}><PhIcon ph="arrow-clockwise" />
        <span>Đoạn khác</span></button>
      <button type="button" className="sx-tb" disabled={p.busy} onClick={p.flip}><PhIcon ph="translate" />
        <span>{p.lang === "vi" ? "Đọc tiếng Anh" : "Đọc tiếng Việt"}</span></button>
      <input ref={pick} type="file" hidden multiple accept={ACCEPT} aria-label={tr("Tệp có sẵn")} onChange={(e) => {
        take([...(e.target.files ?? [])]); e.target.value = "";
      }} />
      <button type="button" className="sx-tb" title={tf("Tới {n} tệp, mỗi tệp tới {m} MB", { n: MOST, m: max })}
        onClick={() => pick.current?.click()}><PhIcon ph="upload-simple" /><span>Tệp có sẵn</span></button>
    </>
  );
}
function Recorded({ sec, need, best, text }: { sec: number; need: number; best: number;
  text: (enough: boolean) => string }) {
  const min = sec >= 60;
  return <section>
    <H2>{trc("Đã ghi", "Speech")}</H2>
    <p className="sx-bigno num">{min ? clock(sec) : Math.floor(sec)}<small>{min ? trc("phút", "Speech")
      : trc("giây", "Speech")}</small></p>
    <b className="sx-meter" style={{ "--p": Math.min(1, sec / best) } as React.CSSProperties} />
    <p className="sx-p">{text(sec >= need)}</p>
  </section>;
}
const Consent = ({ on: ok, set }: { on: boolean; set: (v: boolean) => void }) => (
  <Toggle label="Đây là giọng của tôi" hint="hoặc tôi được phép dùng, không để mạo danh ai" checked={ok}
    onChange={set} />
);

// ---- giọng của tôi, nhanh ----
function Clone({ say, go, setSub, back }: Sub) {
  const s = useSamples("clone"), job = useJob("clone", say), slots = useSlots(), text = usePassage(say);
  const [name, setName] = useState(""), [clean, setClean] = useState(true), [mine, setMine] = useState(false);
  const rec = useRecorder({ key: "Ghi âm và đọc", max: 180, say, onDone: (f) => { void s.add([f]); text.next(); } });
  const add = useRef(s.add);
  useEffect(() => { add.current = s.add; });
  useEffect(() => { const f = takeClone(); if (f) void add.current([f]); }, []);
  const save = () => job.run(async () => {
    const fd = new FormData(), n = name.trim() || tr("Giọng của tôi");
    fd.set("name", n); fd.set("denoise", String(clean));
    for (const x of s.list) fd.append("files", x.f, x.f.name);
    await postForm("ivc", fd);
    await reloadVoices(true);
    s.clear();
    say(tf("Đã lưu giọng “{name}”", { name: n })); go("voices", "mine");
  });
  const act: ActProps = rec.state !== "off" ? { label: "Dừng ghi", icon: "stop", tone: "plain", run: rec.stop }
    : !s.list.length ? { label: trc("Ghi âm", "Speech"), icon: "microphone", run: () => void rec.start(),
      price: tr("Miễn phí") }
      : { label: trc("Lưu giọng", "Speech"), icon: "check", run: () => void save(), disabled: !mine || slots.full,
        price: tr("Miễn phí"),
        note: slots.full ? "Đã hết chỗ lưu giọng của gói. Xóa bớt một giọng rồi thêm." : undefined,
        busy: job.busy && { since: job.busy.since } };
  return <Screen tools={back} act={act} deck={sampleDeck(s, rec, true)}
    foot={<PassageFoot p={text} max={MB_EACH} say={say} onFiles={(f) => void s.add(f)} />}
    rack={<><Other setSub={setSub} />
      <Recorded sec={s.total} need={10} best={180} text={(ok) => (ok
        ? tf("Đủ để tạo. Tới {n} phút thì giống hơn.", { n: 3 })
        : tf("Cần thêm {n} giây nữa.", { n: Math.ceil(10 - s.total) }))} />
      <section><Field label="Tên giọng" value={name} onChange={setName} placeholder={tr("Giọng của tôi")}
        maxLength={100} />
        <Toggle label="Lọc tạp âm trong mẫu" checked={clean} onChange={setClean} /></section>
      <section><Consent on={mine} set={setMine} /></section></>}
    page={<In><p className="sx-lead">Đọc to đoạn này, tự nhiên như đang kể.</p>
      {job.err && <Failed text={job.err} />}
      <Passage p={text} /><KeptRecording rec={rec} /></In>} />;
}

// ---- giọng của tôi, giống nhất: mẫu, xác minh, huấn luyện ----
type Proof = { text?: string; image?: string };
function Pro({ say, go, setSub, back }: Sub) {
  const s = useSamples("pvc"), job = useJob("pvc", say), slots = useSlots(), text = usePassage(say);
  const [name, setName] = useState(""), [lang, setLang] = useState(getLang() === "en" ? "en" : "vi");
  const [clean, setClean] = useState(true), [mine, setMine] = useState(false);
  const [voice, setVoice] = useState(""), [step, setStep] = useState(0),
    [proof, setProof] = useState<Proof | null>(null);
  const rec = useRecorder({ key: "Ghi âm và đọc, giống nhất", max: 600, say,
    onDone: (f) => { void s.add([f]); text.next(); } });
  const oath = useRecorder({ key: "Ghi âm câu xác minh", max: 60, say, onDone: (f) => void verify(f) });
  const send = () => job.run(async () => {
    let id = voice;
    if (!id) {
      id = (await post<{ voiceId: string }>("pvc/create", { name: name.trim() || tr("Giọng của tôi"), lang })).voiceId;
      setVoice(id);
    }
    const fd = new FormData();
    fd.set("voice", id); fd.set("denoise", String(clean));
    for (const x of s.list) fd.append("files", x.f, x.f.name);
    await postForm("pvc/samples", fd);
    setProof(await api<Proof>(`pvc?voice=${encodeURIComponent(id)}`));
    setStep(1);
  });
  const verify = (f: File) => job.run(async () => {
    const fd = new FormData();
    fd.set("voice", voice); fd.set("recording", f, f.name);
    await postForm("pvc/verify", fd);
    setStep(2);
  });
  const train = () => job.run(async () => {
    const fd = new FormData();
    fd.set("voice", voice);
    await postForm("pvc/train", fd);
    await reloadVoices(true);
    s.clear();
    say("Đã bắt đầu huấn luyện. Vài giờ nữa giọng dùng được."); go("voices", "mine");
  });
  const live = rec.state !== "off" ? rec : oath.state !== "off" ? oath : null, m = Math.floor(s.total / 60);
  const busy = job.busy && { since: job.busy.since };
  const act: ActProps = live ? { label: "Dừng ghi", icon: "stop", tone: "plain", run: live.stop }
    : step === 1 ? { label: "Đọc câu xác minh", icon: "microphone", run: () => void oath.start(), busy }
      : step === 2 ? { label: trc("Huấn luyện", "Speech"), icon: "sparkle", run: () => void train(), busy }
        : !s.list.length ? { label: trc("Ghi âm", "Speech"), icon: "microphone", run: () => void rec.start(),
          price: tr("Miễn phí") }
          : { label: trc("Gửi mẫu", "Speech"), icon: "arrow-right", run: () => void send(),
            disabled: !mine || slots.full, busy,
            note: slots.full ? "Đã hết chỗ lưu giọng của gói. Xóa bớt một giọng rồi thêm." : undefined };
  const steps: [string, string][] = [
    ["Ghi âm", m >= 10 ? tf("{n} phút, đủ để bắt đầu. Tới {m} giờ thì giống nhất.", { n: m, m: 2 })
      : tf("Từ {n} phút là bắt đầu được. Tới {m} giờ thì giống nhất.", { n: 10, m: 2 })],
    ["Xác minh là bạn", "Đọc to một câu hiện trên màn hình"],
    [trc("Huấn luyện", "Speech"), "Vài giờ. Xong thì có tin trong chuông."]];
  return <Screen tools={back} act={act} deck={live === oath ? sampleDeck(s, oath, false)
    : sampleDeck(s, rec, step === 0)}
    foot={step === 0 ? <PassageFoot p={text} max={40} say={say} onFiles={(f) => void s.add(f)} /> : null}
    rack={step > 0 ? null : <><Other setSub={setSub} />
      <Recorded sec={s.total} need={600} best={7200} text={() => tr("Không tốn credit, giữ một chỗ lưu giọng.")} />
      <section><Field label="Tên giọng" value={name} onChange={setName} placeholder={tr("Giọng của tôi")}
        maxLength={100} />
        <LangRow value={lang} onChange={setLang} auto={false} />
        <Toggle label="Lọc tạp âm trong mẫu" checked={clean} onChange={setClean} /></section>
      <section><Consent on={mine} set={setMine} /></section></>}
    page={<In><h1>Giọng của bạn, giống nhất</h1>
      {job.err && <Failed text={job.err} />}
      {steps.map(([n, d], i) => (
        <div key={i} className={`sx-stp ${i > step ? "wait" : ""}`} aria-current={i === step ? "step" : undefined}>
          <i className="num">{i < step ? <PhIcon ph="check" size={16} /> : i + 1}</i>
          <span className="grow"><b>{n}</b><small>{d}</small>
            {i === 0 && step === 0 && <><Passage p={text} fold /><KeptRecording rec={rec} /></>}
            {i === 1 && step === 1 && proof && (proof.image ? <img src={proof.image} alt={tr("Câu xác minh")} />
              : <blockquote data-notr>{proof.text}</blockquote>)}</span></div>))}
    </In>} />;
}

// ---- tả bằng lời, và phối từ giọng đã có: đều ra ba bản nháp để chọn ----
type Prev = { id: string; audio: string; dur: number };
const kept: Record<"design" | "remix", { text: string; list: Prev[]; of: string }> = {
  design: { text: "", list: [], of: "" }, remix: { text: "", list: [], of: "" } };
function Draft({ way, say, go, setSub, voice, back }: Sub & { way: "design" | "remix" }) {
  const { phone } = useFrameInfo();
  const remix = way === "remix", m = useModel(way), job = useJob(way, say), slots = useSlots();
  const [text, setText0] = useState(kept[way].text), [list, setList] = useState(kept[way].list),
    [of, setOf] = useState(kept[way].of);
  const [active, setActive] = useState(""), [name, setName] = useState(""), [saving, setSaving] = useState(0);
  const [near, setNear] = useState(remix ? 50 : 30), [rich, setRich] = useState(false), [line, setLine] = useState("");
  const [src, setSrc] = useState<Voice | null>(voice && voice.category !== "premade" ? voice : null),
    [shift, setShift] = useState(0);
  const own = (v: Voice) => v.category !== "premade" && !v.lib;
  const from = useVoiceBox({ label: trc("Phối từ", "Speech"), voice: src, onVoice: setSrc, only: own,
    onCreate: () => setSub("") });
  const setText = (v: string) => { kept[way].text = v; setText0(v); };
  const least = m.limits.minChars ?? (remix ? 5 : 20), shortLine = !!line.trim() && line.trim().length < 100;
  const ready = text.trim().length >= least && (remix ? !!src : !shortLine);
  const make = () => job.run(async (signal) => {
    const body = remix ? { voice: src?.id, desc: text, strength: near / 100 }
      : { desc: text, text: line.trim(), guidance: near / 10, enhance: rich };
    const j = await sendJson<{ previews: Prev[] }>(way, { ...body, ...m.fields }, signal);
    Object.assign(kept[way], { list: j.previews, of: text });
    setList(j.previews); setOf(text); setActive(j.previews[0]?.id ?? "");
  });
  const i = Math.max(0, list.findIndex((p) => p.id === active)), cur = list[i];
  const auto = remix ? tf("{name}, bản {n}", { name: src?.name ?? tr("Giọng"), n: i + 1 })
    : tf("Giọng {n}", { n: i + 1 });
  const save = async () => {
    if (!cur) return;
    setSaving(Date.now());
    try {
      await post("voices/save", { id: cur.id, name: name.trim() || auto, desc: remix ? `${src?.name}: ${text}`
        : text });
      await reloadVoices(true);
      Object.assign(kept[way], { list: [], of: "" });
      say(tf("Đã lưu giọng “{name}”", { name: name.trim() || auto })); go("voices", "mine");
    } catch (e) { say((e as Error).message); setSaving(0); }
  };
  // Lời tả đã đổi sau khi ra bản nháp: việc chính trở lại là tạo bản mới, bản cũ vẫn nghe được.
  const done = !!cur && of === text && !job.on;
  const price = priceFor(m.model?.cost, { chars: line.trim().length }) ?? undefined;
  const lanes: Lane[] = [...jobLane(job, { name: trc("Bản nháp", "Speech"), title: text, again: () => void make() }),
    ...list.map((p, k) => ({ id: p.id, voice: p.id, name: tf("Giọng {n}", { n: k + 1 }), title: of, src: p.audio,
      sec: p.dur || undefined,
      dl: { url: p.audio, name: `${tf("Giọng {n}", { n: k + 1 })}.mp3` } }))];
  const ideas = Array.from({ length: 4 }, (_, k) => DESIGN_PRESETS[(shift + k) % DESIGN_PRESETS.length]);
  const act: ActProps = done
    ? { label: "Lưu giọng này", icon: "check", run: () => void save(), disabled: slots.full,
      busy: saving ? { since: saving } : null,
      note: slots.full ? "Đã hết chỗ lưu giọng của gói. Xóa bớt một giọng rồi thêm." : undefined }
    : { label: remix ? trc("Phối giọng", "Speech") : "Ra ba bản", icon: "magic-wand", run: () => void make(),
      disabled: !ready, note: remix && !src && (phone || text.trim()) ? "Chọn giọng gốc ở Tùy chỉnh trước." : undefined,
      price: ready ? price : undefined, busy: job.busy };
  const rack = <>
    <Other setSub={setSub} />
    {remix && from.box}
    <section>
      <Slider label={remix ? "Đổi bao nhiêu" : "Bám sát lời tả"} min={0} max={100} step={1} value={near}
        show={`${near}%`}
        onChange={setNear} />
      {!remix && <Toggle label="AI viết lời tả kỹ hơn" checked={rich} onChange={setRich} />}
      <Field label={remix ? "Tên giọng mới" : "Tên giọng"} value={name} onChange={setName} placeholder={auto}
        maxLength={100} />
    </section>
    {(!remix || m.info.models.length > 1 || m.extras) && <section>{m.row}{m.extras}
      {!remix && <Row id="line" label="Câu nghe thử" value={line.trim() ? <span data-notr>{line}</span>
        : trc("AI tự viết", "Speech")}>
        <Area label={trc("Câu", "Speech")} value={line} onChange={setLine} maxLength={1000} rows={4}
          placeholder={tf("Từ {n} ký tự", { n: 100 })} /></Row>}</section>}
    {done && <section><Line label="Ba bản khác" icon="arrow-clockwise" onClick={() => void make()} /></section>}
  </>;
  return <Screen tools={back} voice={remix ? src : undefined} act={from.bare ? null : act} rack={from.bare ? null : rack} page={from.page ?? <In>
    {!text && !lanes.length && <h1>{remix ? "Đổi giọng có sẵn thành giọng mới" : "Giọng bạn cần nghe thế nào?"}</h1>}
    <Paper value={text} onChange={setText} maxLength={m.limits.chars ?? 1000} label="Lời tả giọng"
      placeholder={remix ? "Tả điều cần đổi: trẻ hơn, trầm hơn" : "Tả tuổi, vùng, chất giọng, cách nói"} />
    {remix ? <Words text={text} groups={[[trc("Ý tưởng", "Speech"), REMIX_IDEAS]]}
      onPick={(w) => setText(addWord(text, w))} />
      : <><div className="sx-words"><Group name={trc("Mẫu", "Speech")}>{ideas.map(([n, v]) => (
        <button key={n} type="button" onClick={() => setText(tr(v))}>{n}</button>))}</Group></div>
      <button type="button" className="sx-btn sx-gap" onClick={() => setShift(shift + 4)}>
        {trc("Mẫu khác", "Speech")}</button></>}
  </In>} deck={from.page || !lanes.length ? null
    : { lanes, active: active || lanes[0].id, onActive: setActive, keep: "none" }} />;
}
