"use client";
// Chép lời từ tệp, liên kết hoặc bản ghi: chọn nguồn, chỉnh, rồi bản chép có tên người nói, chạy theo tiếng và tải được
// thành chữ hay phụ đề. Chép trực tiếp và khớp lời là hai công cụ cạnh đó (live.tsx, align.tsx).
import { useEffect, useMemo, useRef, useState } from "react";
import { usePref } from "../store";
import { copySay } from "../copytext";
import { getLang, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { Spinner } from "../spinner";
import { EDIT_IDEAS, STT_CREDIT_PER_MIN } from "../../shared/speech/data";
import { fmtDur, langLabel, post, saveText, postForm, type Item } from "./client";
import { Area, Find, Line, Pick, Pill, Pills, Row, Slider, Toggle, langOptions } from "./controls";
import type { Lane } from "./deck";
import { useFrameInfo } from "./frame";
import { KeyTermsRow, useKeyTerms } from "./keyterms";
import { lateSave } from "./latesave";
import { Failed, fileUrl, itemLane, readItem, useFileSec, useJob, useMade } from "./made";
import { perMin, priceFor, setFields, useModel } from "./choose";
import { PickMenu, PickOne, PickPanel } from "./picks";
import { hush, player } from "./player";
import { useGift } from "./place";
import { Script } from "./script";
import { In, Screen, type ActProps } from "./shell";
import { MAX_MB, SourceDrop, SourceRow, sizeText, useSourceFile, useTaker } from "./source";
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
  const [edit, setEdit] = useState(""), [keys, setKeys] = useKeyTerms();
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
  // Thẻ trống và hàng nguồn tự nhận tệp; ở bản chép đã mở thì tệp thả vào bắt đầu một bản mới.
  useTaker(cur ? source : null);

  const run = () => job.run(async (signal) => {
    const fd = new FormData();
    if (file) fd.set("file", file, file.name); else fd.set("url", url);
    setFields(fd, { lang: s.lang, diarize: s.diar, speakers: s.diar && s.nsp ? s.nsp : "", events: s.events,
      entities: s.ents, redact: s.redact, noVerbatim: s.verb, granularity: s.gran, keyterms: keys.slice(0, max),
        roles: s.diar && s.roles,
      speakerLibrary: s.diar && s.lib, edit: edit.trim(), ...m.fields });
    const j = await postForm<Open & { swaps?: Parameters<typeof m.took>[0] }>("stt", fd, signal);
    m.took(j.swaps); show(j);
  });

  if (cur && data) {
    return <Done key={cur.id} open={{ item: cur, data }} say={say} onNew={fresh} onDelete={() => made.remove(cur)} />;
  }
  if (late) {
    return <Screen page={<In><p className="sx-live" role="status"><Spinner className="sx-spin" />
      Đang mở bản chép</p></In>} />;
  }
  const source3 = { ...source, record: { key: "Ghi âm để chép" },
    link: { onLink: (u: string) => { setFile(null); setUrl(u); } } };
  if (!has) {
    return <Screen page={<SourceDrop title={tr("Đưa bản thu vào đây")} icon="text-align-left" {...source3}
      note={tf("Âm thanh hoặc video, tới {n} MB. Lớn hơn thì dán liên kết.", { n: m.limits.maxMB ?? MAX_MB })} />} />;
  }
  const most = m.limits.speakers ?? 32, auto = trc("Tự đếm", "Speech"), people = trc("Người nói", "Speech");
  // Đếm những gì đang khác mặc định và nằm sau Tùy chỉnh; ngôn ngữ và người nói đã thấy ngay ở chân thẻ.
  const deep: (keyof Set)[] = [...(s.diar ? ["roles" as const, "lib" as const] : []), "gran", "events", "verb", "ents",
    ...(s.ents ? ["redact" as const] : [])];
  const changed = m.changed + deep.filter((x) => s[x] !== SET[x]).length + (keys.length ? 1 : 0)
    + (edit.trim() ? 1 : 0);
  const cost = m.model?.cost ?? perMin(STT_CREDIT_PER_MIN);
  const act: ActProps = { label: trc("Chép lời", "Speech"), icon: "text-align-left",
    run: () => void run(), price: priceFor(cost, { sec }), busy: job.busy };
  const lanes: Lane[] = file ? [{ id: "src", name: tr("Tệp của bạn"), title: file.name, src: fileUrl(file), sec }] : [];
  return <Screen act={act} notes={m.notes} deck={file ? { lanes, onActive: () => {} } : null}
    page={<><SourceRow name={file?.name ?? url} source={source} onOther={fresh}
      info={file ? [sec ? fmtDur(sec) : "", sizeText(file.size)].filter(Boolean).join(" · ") : tr("Liên kết đã dán")} />
      {(job.on || job.err) && <In>{job.on && <p className="sx-live" role="status"><Spinner className="sx-spin" />
        Tệp dài thì mất vài phút.</p>}{job.err && <Failed text={job.err} />}</In>}</>}
    picks={<><PickOne label="Ngôn ngữ" value={s.lang} options={langOptions(m.model?.langs)}
      onChange={(lang) => put({ lang })} />
      <PickMenu label={people} pad width={300} value={!s.diar ? trc("Không tách", "Speech")
        : s.nsp ? tf("{n} người", { n: s.nsp }) : auto} menu={() => <>
        <Toggle label="Tách người nói" checked={s.diar} onChange={(diar) => put({ diar })} />
        {s.diar && <><Slider label={trc("Số người", "Speech")} min={0} max={most} value={s.nsp}
          show={s.nsp ? String(s.nsp) : auto} left={auto} right={String(most)} onChange={(nsp) => put({ nsp })} />
          <p className="sx-p">Biết trước số người nói thì bản chép tách đúng hơn.</p></>}</>} /></>}
    set={{ copy: <>
      {s.diar && <><Toggle label="Ghi vai từng người" hint="Nhân viên, khách hàng" checked={s.roles}
        onChange={(roles) => put({ roles })} />
        <Toggle label="Nhận người đã lưu" checked={s.lib} onChange={(lib) => put({ lib })} /></>}
      <KeyTermsRow max={max} />
      <Pick id="ts" label="Mốc thời gian" value={s.gran} onChange={(gran) => put({ gran })} options={stamps()} />
      <Toggle label="Ghi cả tiếng cười, vỗ tay" checked={s.events} onChange={(events) => put({ events })} />
      <Toggle label="Bỏ từ đệm" checked={s.verb} onChange={(verb) => put({ verb })} />
      <Toggle label="Đánh dấu tên, địa điểm, số" checked={s.ents}
        onChange={(ents) => put({ ents, ...(ents ? {} : { redact: false }) })} />
      {s.ents && <Toggle label="Che ngay khi chép" hint="Tên, số điện thoại, email thay bằng nhãn"
        checked={s.redact} onChange={(redact) => put({ redact })} />}
      <Row id="edt" label="Nhờ AI sửa" value={edit.trim() ? <span data-notr>{edit}</span> : trc("Không", "Speech")}>
        <Area label="Yêu cầu" value={edit} onChange={setEdit} maxLength={m.limits.editChars ?? 2000}
          placeholder={tr("viết lại thành biên bản")} />
        <Pills>{EDIT_IDEAS.map((x) => <Pill key={x} onClick={() => setEdit(tr(x))}>{x}</Pill>)}</Pills></Row></>,
    more: (m.row || m.extras) && <>{m.row}{m.extras}</> }}
    changed={changed} isNew={m.isNew}
    onReset={() => { setSet({ ...SET, lang: s.lang, diar: s.diar, nsp: s.nsp }); setKeys([]);
      setEdit(""); m.reset(); }} />;
}

type Fmt = "txt" | "srt" | "vtt" | "json";
function Done({ open: { item, data }, say, onNew, onDelete }: {
  open: Open; say: (m: string) => void; onNew: () => void; onDelete: () => void;
}) {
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
  const lang = langLabel(item.meta.lang, String(item.meta.langName ?? "")), sure = Number(item.meta.prob);
  const lane: Lane[] = item.url ? [itemLane(item, { name: tr("Tệp của bạn"), onDelete, words: undefined,
    ...(people.length > 1 && people.length < 5 && timed ? { who: people.map((w) => {
      const l = turns.filter((t) => t.who === w);
      return { id: w, name: label(w), sub: fmtDur(l.reduce((n, t) => n + t.e - t.s, 0)),
        segs: l.map((t) => [t.s, t.e] as [number, number]) };
    }) } : {}) })] : [];
  const fmts: Fmt[] = timed ? ["txt", "srt", "vtt", "json"] : ["txt", "json"], who = trc("Người nói", "Speech");
  return <Screen deck={lane.length ? { lanes: lane, onActive: () => {}, title: item.title } : null}
    act={{ label: "Tải bản chép", icon: "download-simple", run: save }}
    tools={<button type="button" className="sx-tb" onClick={onNew}>Tệp mới</button>}
    foot={<><button type="button" className="sx-tb" onClick={() => void copySay(whole, say, "Đã sao chép")}>
      <PhIcon ph="copy" /><span>Chép toàn bộ</span></button><span className="grow" />
      {lang && <span className="mut"><span data-notr={getLang() === "vi" || undefined}>{lang}</span>
        {sure ? <span className="num"> {Math.round(sure * 100)}%</span> : null}</span>}</>}
    picks={<>{people.length > 1 && <PickPanel k="people" label={who}
      value={<span data-notr>{people.map(label).join(", ")}</span>} />}
      <PickOne label={trc("Loại tệp", "Speech")} value={as} onChange={setFmt}
        options={fmts.map((k) => ({ k, name: k.toUpperCase() }))} /></>}
    sides={[people.length > 1 && { k: "people", title: who, body: people.map((w, i) => (
      <div key={w} className="sx-nm"><input value={names[w] ?? label(w)} maxLength={60} data-notr
        aria-label={`${trc("Tên người", "Speech")} ${i + 1}`} onChange={(e) => rename(w, e.target.value)}
        onBlur={() => void saver.flush()} />
        <small className="num">{Math.round((part.get(w) ?? 0) * 100)}%</small></div>)) }]}
    set={{ copy: <>
      {data.edited && <Toggle label="Xem bản AI đã sửa câu" checked={edited} onChange={setEdited} />}
      {!!ents.length && <Toggle label="Che tên và số điện thoại" checked={hide} onChange={setHide} />}
      <Line label="Xóa bản chép" bad onClick={onDelete} /></> }}
    page={<><div className="sx-cardtop"><Find value={find} onChange={setFind} placeholder="Tìm trong bản chép" /></div>
      <In>
      {!item.url && <p className="sx-lead" data-notr>{item.title}</p>}
      {edited && data.edited ? <article className="sx-paper" data-z="md" data-notr>{data.edited}</article>
        : <Script lines={lines} names={Object.fromEntries(people.map((w) => [w, label(w)]))} src={item.url ?? undefined}
            onSeek={seek} onRename={rename} render={ents.length ? marked : undefined} />}
      {word && !lines.length && <p className="sx-p">Không có câu nào chứa chữ này.</p>}
    </In></>} />;
}
