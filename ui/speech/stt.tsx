"use client";
// Chép lời từ tệp, liên kết hoặc bản ghi: chọn nguồn, chỉnh, rồi bản chép có tên người nói, chạy theo tiếng và tải được
// thành chữ hay phụ đề. Chép trực tiếp và khớp lời là hai công cụ cạnh đó (live.tsx, align.tsx).
import { useEffect, useMemo, useRef, useState } from "react";
import { usePref } from "../store";
import { copySay } from "../copytext";
import { getLang, tf, tr, trc } from "../i18n";
import { Spinner } from "../spinner";
import { EDIT_IDEAS, STT_CREDIT_PER_MIN } from "../../shared/speech/data";
import { fmtDur, langLabel, post, saveText, type Item } from "./client";
import { Area, Find, H2, LangRow, Line, Pick, Pill, Pills, Row, Seg, Slider, Toggle } from "./controls";
import type { Lane } from "./deck";
import { useFrameInfo } from "./frame";
import { KeyTermsRow, useKeyTerms } from "./keyterms";
import { lateSave } from "./latesave";
import { Failed, Recent, fileUrl, itemLane, readItem, sendForm, useFileSec, useJob, useMade } from "./made";
import { perMin, priceFor, setFields, useModel } from "./choose";
import { hush, player } from "./player";
import { useGift } from "./place";
import { Script } from "./script";
import { In, Screen, type ActProps } from "./shell";
import { MAX_MB, useSourceFile, useTaker } from "./source";
import { hidden, baseName, pieces, plainText, shares, srt, turnsOf, vtt, type Transcript } from "./transcript";
import type { ToolProps } from "./view";
import { AlignTool } from "./align";
import { LiveTool } from "./live";

type Set = { diar: boolean; nsp: number; roles: boolean; lib: boolean; lang: string; gran: string; events: boolean;
  verb: boolean; ents: boolean; redact: boolean };
const SET: Set = { diar: true, nsp: 0, roles: false, lib: false, lang: "", gran: "word", events: true, verb: false,
  ents: false, redact: false };
const stamps = (): { k: string; name: string }[] => [{ k: "word", name: "Từng từ" },
  { k: "character", name: "Từng ký tự" }, { k: "none", name: trc("Không ghi", "Speech") }];
const ACCEPT = "audio/*,video/*";
type Open = { item: Item; data: Transcript };
// Bản chép đang mở giữ qua việc sang công cụ khác, như các làn của những công cụ tạo ra tiếng.
const texts = new Map<string, Transcript>();

export function STT(p: ToolProps) {
  if (p.sub === "live") return <LiveTool {...p} />;
  return p.sub === "align" ? <AlignTool {...p} /> : <FileTool {...p} />;
}

function FileTool({ say }: ToolProps) {
  const [file, setFile] = useSourceFile(), [url, setUrl] = useState("");
  const [set, setSet] = usePref<Set>("spStt", SET), s = { ...SET, ...set };
  const [edit, setEdit] = useState(""), [keys] = useKeyTerms();
  const m = useModel("stt"), made = useMade("stt", say), job = useJob("stt", say), sec = useFileSec(file);
  const cur = made.items.find((x) => x.id === made.active), data = cur && texts.get(cur.id);
  const put = (x: Partial<Set>) => setSet((o) => ({ ...SET, ...o, ...x }));
  const show = ({ item, data: d }: { item: Item; data: Transcript | null }) => {
    texts.set(item.id, d ?? { text: String(item.meta.preview ?? "") });
    made.open(item);
  };
  const load = (it: Item) => { readItem<Transcript>(it.id).then(show,
    (e: Error) => { made.setActive(""); say(e.message); }); };
  const k = useFrameInfo().tab.k;
  const take = (f: File) => { hush(k); setUrl(""); job.setErr(""); setFile(f); made.setActive(""); };
  useGift("stt", ({ text }) => { if (text) { setFile(null); setUrl(text); job.setErr(""); made.setActive(""); } });
  // Mở từ Đã tạo: danh sách chỉ có tên, chữ thì đọc bây giờ.
  const late = cur && !data ? cur : null, open = useRef(load);
  useEffect(() => { open.current = load; });
  useEffect(() => { if (late) open.current(late); }, [late]);
  const fresh = () => { hush(k); setFile(null); setUrl(""); job.setErr(""); made.setActive(""); };
  const source = { accept: ACCEPT, onFile: take };
  const has = !!file || !!url, max = m.limits.keyterms ?? 100;
  useTaker(has || cur ? source : null);

  const run = () => job.run(async (signal) => {
    const fd = new FormData();
    if (file) fd.set("file", file, file.name); else fd.set("url", url);
    setFields(fd, { lang: s.lang, diarize: s.diar, speakers: s.diar && s.nsp ? s.nsp : "", events: s.events,
      entities: s.ents, redact: s.redact, noVerbatim: s.verb, granularity: s.gran, keyterms: keys.slice(0, max),
        roles: s.diar && s.roles,
      speakerLibrary: s.diar && s.lib, edit: edit.trim(), ...m.fields });
    const j = await sendForm<Open & { swaps?: Parameters<typeof m.took>[0] }>("stt", fd, signal);
    m.took(j.swaps); show(j);
  });

  if (cur && data) {
    return <Done key={cur.id} open={{ item: cur, data }} say={say} onNew={fresh} onDelete={() => made.remove(cur)} />;
  }
  if (late) {
    return <Screen page={<In><p className="sx-live" role="status"><Spinner className="sx-spin" />
      Đang mở bản chép</p></In>} />;
  }
  const speakers = m.limits.speakers ?? 32;
  const rack = <>
    <section>
      <Toggle label="Tách người nói" checked={s.diar} onChange={(diar) => put({ diar })} />
      {s.diar && <>
        <Row id="nsp" label={trc("Số người", "Speech")}
          value={s.nsp ? <span className="num">{s.nsp}</span> : trc("Tự đếm", "Speech")}>
          <Slider label={trc("Số người", "Speech")} min={0} max={speakers} value={s.nsp}
            show={s.nsp ? String(s.nsp) : trc("Tự đếm", "Speech")}
            left={trc("Tự đếm", "Speech")} right={String(speakers)} onChange={(nsp) => put({ nsp })} /></Row>
        <Toggle label={trc("Nhận vai", "Speech")} hint="Nhân viên, khách hàng" checked={s.roles}
          onChange={(roles) => put({ roles })} />
        <Toggle label="Nhận người đã lưu" checked={s.lib} onChange={(lib) => put({ lib })} /></>}
    </section>
    <section>
      {m.row}
      <LangRow value={s.lang} codes={m.model?.langs} onChange={(lang) => put({ lang })} />
      <KeyTermsRow max={max} />
      <Pick id="ts" label="Mốc thời gian" value={s.gran} onChange={(gran) => put({ gran })}
        options={stamps()} />
    </section>
    <section>
      <Toggle label="Ghi cả tiếng cười, vỗ tay" checked={s.events} onChange={(events) => put({ events })} />
      <Toggle label="Bỏ từ đệm" checked={s.verb} onChange={(verb) => put({ verb })} />
      <Toggle label="Đánh dấu tên, địa điểm, số" checked={s.ents}
        onChange={(ents) => put({ ents, ...(ents ? {} : { redact: false }) })} />
      {s.ents && <Toggle label="Che ngay khi chép" hint="Tên, số điện thoại, email thay bằng nhãn"
        checked={s.redact} onChange={(redact) => put({ redact })} />}
      <Row id="edt" label="Nhờ AI sửa" value={edit.trim() ? <span data-notr>{edit}</span> : trc("Không", "Speech")}>
        <Area label="Yêu cầu" value={edit} onChange={setEdit} maxLength={m.limits.editChars ?? 2000}
          placeholder={tr("viết lại thành biên bản")} />
        <Pills>{EDIT_IDEAS.map((x) => <Pill key={x} onClick={() => setEdit(tr(x))}>{x}</Pill>)}</Pills></Row>
      {m.extras}
    </section>
  </>;
  const name = file?.name ?? url, cost = m.model?.cost ?? perMin(STT_CREDIT_PER_MIN);
  const act: ActProps = { label: trc("Chép lời", "Speech"), icon: "text-align-left", disabled: !has,
    run: () => void run(), price: has ? priceFor(cost, { sec }) : undefined, busy: job.busy };
  const lanes: Lane[] = file ? [{ id: "src", name: tr("Tệp của bạn"), title: file.name, src: fileUrl(file), sec }] : [];
  return <Screen rack={rack} act={act}
    tools={has && !job.on && <button type="button" className="sx-btn" onClick={fresh}>
      {trc("Tệp khác", "Speech")}</button>}
    page={has ? <In>
      <h1>{job.on ? trc("Đang chép", "Speech") : "Sẵn sàng chép"}</h1>
      <p className="sx-lead">{job.on ? <span className="cut" data-notr>{name}</span>
        : "Biết trước số người nói thì đặt trong Số người, bản chép tách đúng hơn."}</p>
      {!file && !job.on && <p className="sx-p cut" data-notr>{url}</p>}
      {job.on && <p className="sx-live" role="status"><Spinner className="sx-spin" />
        Tệp dài thì mất vài phút.</p>}
      {job.err && <Failed text={job.err} />}
    </In> : null}
    deck={has ? { lanes, onActive: () => {} } : { lanes: [], onActive: () => {}, drop: { title: tr("Chép lời từ đâu?"),
      note: tf("Âm thanh hoặc video, tới {n} MB. Lớn hơn thì dán liên kết.", { n: m.limits.maxMB ?? MAX_MB }),
      source: { ...source, record: { key: "Ghi âm để chép" }, link: { onLink: (u) => { setFile(null); setUrl(u); } } },
      recent: <Recent kinds={["stt", "live"]} icon="text-align-left" title="Bản chép gần đây" onOpen={load} /> } }} />;
}

type Fmt = "txt" | "srt" | "vtt" | "json";
function Done({ open: { item, data }, say, onNew, onDelete }: {
  open: Open; say: (m: string) => void; onNew: () => void; onDelete: () => void;
}) {
  const { phone, wide } = useFrameInfo();
  const turns = useMemo(() => turnsOf(data), [data]), part = useMemo(() => shares(turns), [turns]);
  const people = [...part.keys()].filter(Boolean), timed = turns.some((t) => t.words.length);
  const [find, setFind] = useState(""), [hide, setHide] = useState(false);
  const [edited, setEdited] = useState(!!data.edited);
  const [fmt, setFmt] = usePref<Fmt>("spSttAs", "srt");
  // Tên người nói lưu cùng bản chép: gõ xong một nhịp thì lưu, rời ô hay rời bản chép thì lưu ngay.
  const [names, setNames] = useState<Record<string, string>>(() => (item.meta.names as Record<string, string>) ?? {});
  const sayRef = useRef(say);
  useEffect(() => { sayRef.current = say; });
  const [saver] = useState(() => lateSave((v: Record<string, string>) =>
    post("items/names", { id: item.id, names: v }).catch((e: Error) => sayRef.current(e.message))));
  useEffect(() => () => void saver.flush(), [saver]);
  const rename = (who: string, v: string) => {
    const n = { ...names, [who]: v };
    setNames(n); saver.push(n);
    item.meta.names = n;
  };
  const label = (who: string) => names[who]?.trim() || (who ? tf("Người {n}", { n: people.indexOf(who) + 1 }) : "");
  const ents = data.entities ?? [], word = find.trim().toLowerCase();
  const cues = turns.map((t) => ({ s: t.s, e: t.e, text: hide ? hidden(t.text, ents) : t.text,
    who: people.length > 1 ? label(t.who) : undefined }));
  const whole = edited && data.edited ? data.edited : plainText(cues);
  const as = timed || fmt === "txt" || fmt === "json" ? fmt : "txt";
  const save = () => {
    const base = baseName(item.title, "ban-chep-loi");
    if (as === "txt") saveText(`${base}.txt`, whole);
    else if (as === "srt") saveText(`${base}.srt`, srt(cues));
    else if (as === "vtt") saveText(`${base}.vtt`, vtt(cues), "text/vtt");
    else {
      const segments = cues.map((c) => ({ speaker: c.who ?? "", start: c.s, end: c.e, text: c.text }));
      saveText(`${base}.json`, JSON.stringify({ text: hide ? cues.map((c) => c.text).join(" ") : data.text, segments,
        ...(hide ? {} : { words: data.words ?? [] }) }, null, 2), "application/json");
    }
  };
  const lines = turns.map((t, i) => ({ id: String(i), who: people.length > 1 ? t.who : undefined, text: t.text,
    ...(timed ? { start: t.s, words: t.words } : {}) })).filter((l) => !word || l.text.toLowerCase().includes(word));
  const marked = (l: { text: string }) => pieces(l.text, ents, hide).map((x, i) => (x.kind
    ? <mark key={i} className="sx-ent" title={x.kind}>{x.text}</mark> : x.text));
  const seek = item.url ? (t: number) => {
    player.load(item.url!, { at: t, title: item.title, home: "stt", sec: Number(item.meta.dur) || undefined });
    player.play();
  } : undefined;
  const search = <Find value={find} onChange={setFind} placeholder="Tìm trong bản chép"
    className={phone ? "" : "top"} />;
  const lang = langLabel(item.meta.lang, String(item.meta.langName ?? "")), sure = Number(item.meta.prob);
  const lane: Lane[] = item.url ? [itemLane(item, { name: tr("Tệp của bạn"), onDelete, words: undefined,
    ...(people.length > 1 && people.length < 5 && timed ? { who: people.map((w) => {
      const l = turns.filter((t) => t.who === w);
      return { id: w, name: label(w), sub: fmtDur(l.reduce((n, t) => n + t.e - t.s, 0)),
        segs: l.map((t) => [t.s, t.e] as [number, number]) };
    }) } : {}) })] : [];
  const rack = <>
    {(phone || !wide) && <section>{search}
      <Line label="Tệp mới" icon="arrow-right" onClick={onNew} /></section>}
    {people.length > 1 && <section><H2>Người nói</H2>{people.map((w, i) => (
      <div key={w} className="sx-nm"><input value={names[w] ?? label(w)} maxLength={60} data-notr
        aria-label={`${trc("Tên người", "Speech")} ${i + 1}`} onChange={(e) => rename(w, e.target.value)}
        onBlur={() => void saver.flush()} />
        <small className="num">{Math.round((part.get(w) ?? 0) * 100)}%</small></div>))}</section>}
    <section>
      <H2>{trc("Tải thành", "Speech")}</H2>
      <Seg label={trc("Tải thành", "Speech")} showLabel={false} value={as} onChange={setFmt} options={timed
        ? [["txt", "TXT"], ["srt", "SRT"], ["vtt", "VTT"], ["json", "JSON"]] : [["txt", "TXT"], ["json", "JSON"]]} />
      <Line label="Chép toàn bộ" icon="copy" onClick={() => void copySay(whole, say, "Đã sao chép")} />
    </section>
    {(!!data.edited || !!ents.length) && <section>
      {data.edited && <Toggle label="Xem bản AI đã sửa câu" checked={edited} onChange={setEdited} />}
      {!!ents.length && <Toggle label="Che tên và số điện thoại" checked={hide} onChange={setHide} />}</section>}
    <section>
      {lang && <Line label="Ngôn ngữ" value={<><span data-notr={getLang() === "vi" || undefined}>{lang}</span>
        {sure ? <span className="num"> {Math.round(sure * 100)}%</span> : null}</>} />}
      <Line label="Xóa bản chép" bad onClick={onDelete} />
    </section>
  </>;
  return <Screen rack={rack} deck={{ lanes: lane, onActive: () => {}, title: item.title }}
    act={{ label: "Tải bản chép", icon: "download-simple", run: save }}
    tools={wide && <>{search}<button type="button" className="sx-btn" onClick={onNew}>Tệp mới</button></>}
    page={<In>
      {!item.url && <p className="sx-lead" data-notr>{item.title}</p>}
      {edited && data.edited ? <article className="sx-paper" data-z="md" data-notr>{data.edited}</article>
        : <Script lines={lines} names={Object.fromEntries(people.map((w) => [w, label(w)]))} src={item.url ?? undefined}
            onSeek={seek} onRename={rename} render={ents.length ? marked : undefined} />}
      {word && !lines.length && <p className="sx-p">Không có câu nào chứa chữ này.</p>}
    </In>} />;
}
