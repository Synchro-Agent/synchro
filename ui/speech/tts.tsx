"use client";
// Đọc văn bản: một trang chữ và bàn nghe. Thêm người nói thì trang thành kịch bản, mỗi lượt lời một giọng. Mỗi lần tạo
// thêm một bản cạnh các bản trước; đổi bản vẫn ở đúng từ đang nghe.
import { useEffect, useRef, useState } from "react";
import { keepDraft, readDraft } from "../formdraft";
import { locale, tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { usePref } from "../store";
import { STARTERS, stripTags } from "../../shared/speech/data";
import type { ItemExtra, Swap, WordTime } from "../../shared/types/speechfollow";
import { fmtDur, fmtNum, on, useMyVoices, usePlan, type Item, type Voice } from "./client";
import { useBrowserRead } from "./browserread";
import { priceFor, useModel, useVoiceBox } from "./choose";
import { H2, LangRow, Line as Plain, Row, Seg, Slider, Toggle } from "./controls";
import { leftOf } from "./credit";
import type { Lane } from "./deck";
import { creditsFor } from "./follow";
import { useFrameInfo } from "./frame";
import { useLaneMenu } from "./lanemenu";
import { itemLane, jobLane, readItem, sendJson, useJob, useMade } from "./made";
import { useGift } from "./place";
import { player } from "./player";
import { Paper, Script, type EditorHandle } from "./script";
import { SelBar } from "./selbar";
import { Hear } from "./orb";
import { In, Menu, MenuButton, MenuItem, Screen, type ActProps } from "./shell";
import { Hint, Start, spoken } from "./start";
import { blankTalk, dropSpeaker, newId, sameTalk, talkOf, voiceNamed, whoOf, type Line, type SaidLine,
  type Speaker } from "./talk";
import { DictRow, EffectsRow, NumberRow, Tags, fxOut, useChosenDicts, type Fx } from "./ttsrack";
import type { ToolProps } from "./view";
import { useVoiceFind } from "./voicefind";
import { VoiceList } from "./voicelist";
import type { Words } from "./words";

type Set = { speed: number; stab: number; sim: number; style: number; boost: boolean; lang: string; norm: string;
  seed: string; fx: Fx };
const SET: Set = { speed: 1, stab: 50, sim: 75, style: 0, boost: true, lang: "", norm: "auto", seed: "", fx: {} };
type Kept = { text: string; sub: string; lines?: Line[]; speakers?: Speaker[]; split?: string };
type Said = ItemExtra & { text?: string; more?: boolean; chars?: number; voice?: string; voiceName?: string;
  model?: string; format?: string; lang?: string; lines?: SaidLine[]; settings?: Record<string, unknown> };
type Marks = NonNullable<ItemExtra["words"]>;
const marks = new Map<string, Marks>();
/** Mốc từ của các bản trên bàn nghe: danh sách chỉ ghi là có, mốc đọc về một lần rồi giữ. */
function useMarks(items: Item[]) {
  const [, again] = useState(0), need = items.filter((x) => { const m = saidOf(x);
    return m.timed && !m.words && !marks.has(x.id); }).map((x) => x.id).join(" ");
  useEffect(() => {
    if (!need) return;
    let live = true;
    for (const id of need.split(" ")) {
      marks.set(id, []);
      readItem<{ words?: Marks }>(id).then((j) => { marks.set(id, j.data?.words ?? []); if (live) again((n) => n + 1); },
        (e: Error) => { marks.delete(id); console.debug("[speech] chưa đọc được mốc từ:", e.message); });
    }
    return () => { live = false; };
  }, [need]);
  return (it: Item) => saidOf(it).words ?? marks.get(it.id);
}
const KEEP = "tts", MOST_CHARS = 5000, MOST_SPEAKERS = 10;
const saidOf = (it: Item) => it.meta as Said;
/** Cài đặt của một bản cũ, theo tên của Synchro hay theo tên ElevenLabs. */
function setOf(m: Said): Partial<Set> {
  const s = m.set?.settings ?? m.settings ?? {};
  const n = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : undefined);
  const pct = (v?: number) => (v === undefined ? undefined : Math.round(v * 100));
  const boost = s.boost ?? s.use_speaker_boost;
  const out = { speed: n("speed"), stab: pct(n("stability")), sim: pct(n("similarity") ?? n("similarity_boost")),
    style: pct(n("style")), boost: typeof boost === "boolean" ? boost : undefined, lang: m.set?.lang ?? m.lang };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export function TTS({ say, sub, setSub, go, voice, setVoice }: ToolProps) {
  const plan = usePlan(), mine = useMyVoices(), { phone, wide } = useFrameInfo();
  const [kept] = useState(() => readDraft<Kept>(KEEP));
  const [text, setText] = useState(kept?.text ?? "");
  const [lines, setLines] = useState<Line[]>(() => kept?.lines ?? blankTalk());
  const [cast, setCast] = useState<Speaker[]>(kept?.speakers ?? []);
  // Chữ một giọng đã tách ra (hay gộp từ) các lượt đang có: chưa đổi thì qua lại không làm mất lượt nào.
  const [split, setSplit] = useState(kept?.split ?? "");
  const [pref, setPref] = usePref<Set>("spTts", SET), s = { ...SET, ...pref };
  const put = (x: Partial<Set>) => setPref((o) => ({ ...SET, ...o, ...x }));
  // Chưa đọc xong gói thì cứ hiện kịch bản đang dở, đừng nháy sang trang một giọng.
  const canTalk = !plan || on(plan, "dialogue"), talk = sub === "dialogue" && canTalk;
  const one = useModel("tts"), many = useModel("dialogue"), m = talk ? many : one, can = m.model?.can;
  const [, setModels] = usePref<Record<string, string>>("spModels", {});
  const [, setFormats] = usePref<Record<string, string>>("spFormats", {});
  const made = useMade("tts", say), job = useJob("tts", say), [at, setAt] = useState("");
  const dicts = useChosenDicts(on(plan, "dict")), extra = useLaneMenu(), browser = useBrowserRead();
  const paper = useRef<EditorHandle>(null), stage = useRef<HTMLDivElement>(null);

  // Hai người nói đầu tiên là hai giọng đầu của tài khoản, tới khi người dùng tự chọn.
  const speakers: Speaker[] = (cast.length ? cast : [mine?.[0] ?? null, mine?.[1] ?? mine?.[0] ?? null])
    .map((v) => (v ? mine?.find((x) => x.id === v.id) ?? v : null));
  const nameAt = (i: number) => speakers[i]?.name ?? tf("Người {n}", { n: i + 1 });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ một lần khi mở: trở lại đúng kiểu đang soạn dở
  useEffect(() => { if (!sub && kept?.sub === "dialogue") setSub("dialogue"); }, []);
  useEffect(() => {
    const some = lines.some((l) => l.text.trim());
    keepDraft(KEEP, text.trim() || some ? { text, sub: talk ? "dialogue" : "single",
      ...(some ? { lines, speakers: cast, split } : {}) } : null);
  }, [text, lines, cast, talk, split]);

  // ---- mở lại một bản cũ, hay chữ gửi từ chỗ khác ----
  const restore = async (it: Item) => {
    const d = saidOf(it), tool = it.kind === "dialogue" ? "dialogue" : "tts";
    const model = d.set?.model ?? d.model, format = d.set?.format ?? d.format;
    let full = d.text ?? "";
    if (d.more) {
      // Danh sách chỉ mang phần đầu của bài dài. Không lấy được bản đủ thì giữ nguyên trang, không dán nửa bài.
      try { full = (await readItem<{ text: string }>(it.id)).data?.text ?? full; }
      catch (e) { say((e as Error).message); return; }
    }
    if (model) setModels((o) => ({ ...o, [tool]: model }));
    if (format) setFormats((o) => ({ ...o, [tool]: format }));
    put(setOf(d));
    if (it.kind === "dialogue" && d.lines?.length) {
      const ids = [...new Set(d.lines.map((l) => l.voice_id ?? ""))];
      setCast(ids.map((id) => voiceNamed(id, d.lines!.find((l) => l.voice_id === id)?.name ?? "")));
      setLines(d.lines.map((l) => ({ id: newId(), sp: ids.indexOf(l.voice_id ?? ""), text: l.text })));
      setSub("dialogue");
      return;
    }
    setText(full); setSub("single");
    if (d.voice) setVoice(mine?.find((v) => v.id === d.voice) ?? voiceNamed(d.voice, d.voiceName ?? ""));
  };
  useGift("tts", (g) => {
    if (g.item) void restore(g.item);
    else if (g.text) { setText(g.text.slice(0, max)); setSub("single"); }
  });

  // ---- soạn ----
  const max = m.model?.maxChars ?? m.limits.chars ?? MOST_CHARS;
  const chars = talk ? lines.reduce((n, l) => n + l.text.length, 0) : text.length;
  const has = talk ? lines.some((l) => l.text.trim()) : !!text.trim();
  const toTalk = () => {
    if (text === split && lines.some((l) => l.text.trim())) { setSub("dialogue"); return; }
    const t = talkOf(spoken(text));
    setSplit(text);
    if (t.lines.length) {
      setLines(t.lines);
      setCast(t.names.slice(0, MOST_SPEAKERS).map((_, i) => mine?.[i % Math.max(1, mine.length)] ?? null));
    } else if (text.trim()) setLines([{ id: newId(), sp: 0, text }, { id: newId(), sp: 1, text: "" }]);
    setSub("dialogue");
  };
  const toOne = () => {
    if (!text.trim() || text === split) {
      const all = lines.map((l) => l.text).filter((x) => x.trim()).join("\n");
      setText(all); setSplit(all);
    }
    setSub("single");
  };
  const sample = (i: number) => {
    const st = STARTERS[i], fix = (t: string) => (can?.tags ? tr(t) : stripTags(tr(t)));
    if (st.lines) {
      setLines(st.lines.map(([sp, t]) => ({ id: newId(), sp, text: fix(t) })));
      setCast([]); setSub("dialogue");
      return;
    }
    setText(fix(st.text ?? ""));
    requestAnimationFrame(() => paper.current?.focus());
  };
  const clear = () => {
    if (talk) setLines(blankTalk()); else setText("");
    requestAnimationFrame(() => paper.current?.focus());
  };
  const limit = m.limits.voices ?? MOST_SPEAKERS;
  const addSpeaker = () => {
    const next = mine?.find((v) => !speakers.some((x) => x?.id === v.id)) ?? mine?.[0] ?? null;
    setCast([...speakers, next]);
    return speakers.length;
  };
  // Chèn thẻ vào câu đang đứng của kịch bản: mỗi câu là một ô riêng nên nhớ ô và chỗ con trỏ gần nhất.
  const spot = useRef<{ el: HTMLElement; at: number } | null>(null);
  useEffect(() => {
    if (!talk) return;
    const h = () => {
      const x = getSelection(), el = x?.anchorNode && (x.anchorNode.parentElement?.closest<HTMLElement>(".ln") ?? null);
      if (x && el && stage.current?.contains(el)) spot.current = { el, at: x.anchorOffset };
    };
    document.addEventListener("selectionchange", h);
    return () => document.removeEventListener("selectionchange", h);
  }, [talk]);
  const tag = (t: string) => {
    if (!talk) { paper.current?.insert(`${t} `); return; }
    const all = stage.current?.querySelectorAll<HTMLElement>(".ln"), sp = spot.current;
    const el = sp?.el.isConnected ? sp.el : all?.[all.length - 1];
    if (!el) return;
    const node = el.firstChild ?? el, x = Math.min(sp?.el === el ? sp.at : Infinity, node.textContent?.length ?? 0);
    el.focus();
    getSelection()?.setBaseAndExtent(node, x, node, x);
    document.execCommand("insertText", false, `${t} `);
  };
  const addLine = () => {
    setLines((l) => [...l, { id: newId(), sp: l.length ? (l[l.length - 1].sp + 1) % speakers.length : 0, text: "" }]);
    requestAnimationFrame(() => [...stage.current?.querySelectorAll<HTMLElement>(".ln") ?? []].pop()?.focus());
  };

  // ---- tạo ----
  const run = (part?: string) => {
    setAt("run");
    void job.run(async (signal) => {
      const common = { ...m.fields, lang: s.lang, effects: fxOut(s.fx),
        dicts: dicts.sel.map(({ id, version }) => ({ id, version })) };
      const j = await (talk ? sendJson<{ item: Item; swaps?: Swap[] }>("dialogue", { ...common,
        lines: lines.filter((l) => l.text.trim()).map((l) =>
          ({ text: l.text, voice: speakers[l.sp]?.id, name: speakers[l.sp]?.name })) }, signal)
        : sendJson<{ item: Item; swaps?: Swap[] }>("tts", { ...common, text: part ?? text, voice: voice?.id,
          voiceName: voice?.name,
          settings: { stability: s.stab / 100, similarity: s.sim / 100, style: s.style / 100, speed: s.speed,
            boost: s.boost },
          normalize: s.norm, seed: s.seed }, signal));
      m.took(j.swaps);
      const to = j.swaps?.find((x) => x.kind === "voice")?.toId, now = to && mine?.find((v) => v.id === to);
      if (now && !talk) setVoice(now);
      made.add(j.item);
      setAt("");
    });
  };

  // ---- bàn nghe ----
  const timesOf = useMarks(made.items.slice(0, 8));
  const laneOf = (it: Item): Lane => {
    const d = saidOf(it), l = itemLane(it, { name: d.voiceName || tr("Giọng AI") });
    const got = timesOf(it), words = (got?.length ? got : extra.found[it.id]) as Words | undefined;
    const base = { ...l, words, fresh: it.id === made.fresh, onDelete: () => made.remove(it),
      sub: [(it.kind === "dialogue" ? many : one).info.models.find((x) => x.id === d.model)?.name ?? "",
        l.sec ? fmtDur(l.sec) : ""].filter(Boolean).join(" · ") };
    if (it.kind !== "dialogue" || !d.lines) return { ...base, menu: extra.menu(it, words, d.text) };
    const who = whoOf(d.lines, (got?.length ? got : undefined) as WordTime[][] | undefined);
    return { ...base, name: trc("Hội thoại", "Speech"), words: undefined, menu: extra.menu(it),
      // Chưa có mốc từ thì không biết ai nói lúc nào: một sóng chung, đúng hơn là chia bừa.
      ...(who.length > 1 && who.every((w) => w.segs.length)
        ? { who: who.map((w) => ({ id: w.id, name: w.name, voice: w.id,
          sub: tf("{n} lượt nói", { n: w.turns }), segs: w.segs })) }
        : {}) };
  };
  const title = stripTags(talk ? lines.find((l) => l.text.trim())?.text ?? "" : text).trim().split("\n")[0].slice(0,
    80);
  const busyLane = jobLane(job, { name: talk ? trc("Hội thoại", "Speech") : voice?.name ?? "", title,
    voice: talk ? undefined : voice?.id,
    again: () => run() }).map((l) => ({ ...l, sub: m.model?.name }));
  const lanes = [...busyLane, ...made.items.map(laneOf)];
  const active = at === "run" && busyLane.length ? "run" : made.active || lanes.find((l) => l.src)?.id;
  const cur = made.items.find((x) => x.id === active), said = cur && saidOf(cur);
  const heard = lanes.find((l) => l.id === active);

  // ---- giọng ----
  const [who, setWho] = useState<number | null>(null), find = useVoiceFind("pick", who !== null);
  const [turn, setTurn] = useState<{ id: string; by: HTMLElement } | null>(null);
  const box = useVoiceBox({ label: tr("Giọng"), voice, onVoice: setVoice, note: m.note("voice"),
    onCreate: () => go("create") });
  const leave = () => { find.setQ(""); setWho(null); };
  const list = talk ? who !== null && <VoiceList mode="pick" find={find} value={speakers[who]?.id} onBack={leave}
    onCreate={() => go("create")}
    onPick={(v: Voice) => { setCast(speakers.map((x, i) => (i === who ? v : x))); leave(); }} /> : box.page;
  const bare = talk ? who !== null && !wide : box.bare;

  // ---- giá và nút chính ----
  const cost = has ? priceFor(m.model?.cost, { chars }) : "", long = chars > max;
  const cheaper = (left: number) => {
    const l = m.info.models.filter((x) => x.id !== m.id && !x.need && x.stage === "stable" && x.cost?.per === "char"
      && x.cost.credits * chars <= left).sort((a, b) => b.cost!.credits - a.cost!.credits)[0];
    return l && <button type="button" className="sx-lk"
      onClick={() => setModels((o) => ({ ...o, [talk ? "dialogue" : "tts"]: l.id }))}>
      {tf("Đổi sang {name}, {n} credit", { name: l.name, n: fmtNum(creditsFor(l.cost, { chars }) ?? 0) })}</button>;
  };
  const act: ActProps = { label: "Tạo giọng nói", short: trc("Tạo", "Speech"), icon: "play", run: () => run(),
    price: cost, cheaper, busy: job.busy,
    disabled: !has || long || (talk ? speakers.some((v) => !v) : !voice),
    note: long ? tf("Dài hơn {n} ký tự so với mức một lần của {model}. Bớt chữ, hoặc đổi model.",
      { n: fmtNum(chars - max), model: m.model?.name ?? "" })
      : has && !m.model?.cost ? tr("Chưa rõ giá. Trừ theo số ElevenLabs báo khi xong.") : undefined };

  const out = leftOf(plan) === 0, readWith = browser.on ? trc("Dừng", "Speech") : tr("Giọng trình duyệt");
  const foot = !list && <>
    {can?.tags && <MenuButton width={340} pad label={trc("Thẻ cảm xúc", "Speech")}
      sheet={phone && trc("Thẻ cảm xúc", "Speech")}
      menu={(close) => <Tags onPick={(t) => { close(); requestAnimationFrame(() => tag(t)); }} />}>
      <PhIcon ph="smiley" />{!phone && <span>{trc("Thẻ cảm xúc", "Speech")}</span>}</MenuButton>}
    {canTalk && <button type="button" className="sx-tb" onClick={talk ? toOne : toTalk}>
      <PhIcon ph={talk ? "user" : "chats-circle"} />
      <span>{talk ? "Về một giọng" : "Thêm người nói"}</span></button>}
    <span className="grow" />
    {out && has && <button type="button" className="sx-tb" aria-label={phone ? readWith : undefined}
      onClick={() => browser.read(talk ? lines.map((l) => l.text).join("\n") : text)}>
      <PhIcon ph={browser.on ? "stop" : "speaker-simple-high"} />{!phone && <span>{readWith}</span>}</button>}
    {chars > 0 && <span className="mut num">{phone || out ? fmtNum(chars) : `${fmtNum(chars)} / ${fmtNum(max)}`}</span>}
    {has && <button type="button" className="sx-tb" onClick={clear}>{trc("Xóa hết", "Speech")}</button>}
  </>;
  const rack = <>
    {talk ? <section className="sx-vb">
      <H2 right={speakers.length < limit && <button type="button" className="sx-lk"
        onClick={addSpeaker}>{trc("Thêm", "Speech")}</button>}>{trc("Người nói", "Speech")}</H2>
      {speakers.map((v, i) => <div key={i} className="sx-sp">{v && <Hear voice={v} size={28} />}
        <button type="button" className="grow" onClick={() => setWho(i)}>
          <b className="cut" data-notr>{nameAt(i)}</b><small className="cut" data-notr>{v?.desc}</small></button>
        <PhIcon ph="caret-right" size={16} />
        {speakers.length > 2 && <button type="button" className="sx-ib sm" title={tf("Bỏ {name}", { name: nameAt(i) })}
          aria-label={tf("Bỏ {name}", { name: nameAt(i) })}
          onClick={() => { setCast(speakers.filter((_, j) => j !== i)); setLines((l) => dropSpeaker(l, i)); }}>
            <PhIcon ph="x" size={14} /></button>}
      </div>)}{m.note("voice")}</section> : box.box}
    {!talk && <section>
      <Slider label={trc("Tốc độ", "Speech")} min={0.7} max={1.2} step={0.05} value={s.speed}
        show={`${s.speed.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`}
        onChange={(speed) => put({ speed })} />
      {can?.stability3 ? <Seg label="Độ ổn định" value={s.stab < 34 ? 0 : s.stab < 67 ? 50 : 100}
        onChange={(stab) => put({ stab })}
        options={[[0, trc("Sáng tạo", "Speech")], [50, trc("Tự nhiên", "Speech")], [100, trc("Ổn định", "Speech")]]} />
        : <Slider label="Độ ổn định" value={s.stab} onChange={(stab) => put({ stab })} />}
    </section>}
    <section>
      {m.row}
      <LangRow value={s.lang} codes={m.model?.langs} onChange={(lang) => put({ lang })} />
      <EffectsRow fx={s.fx} format={m.format} onChange={(fx) => put({ fx })} />
      {on(plan, "dict") && <DictRow of={dicts} onEdit={() => go("dict")} />}
      {!talk && <Row id="fine" label="Chi tiết giọng" value={tf("Giống {n}%", { n: s.sim })}
        isNew={m.info.extras.some((x) => x.isNew && (!x.models?.length || x.models.includes(m.id)))}>
        <Slider label="Giống giọng gốc" value={s.sim} onChange={(sim) => put({ sim })} />
        {can?.style && <Slider label={trc("Phong cách", "Speech")} value={s.style}
          onChange={(style) => put({ style })} />}
        {can?.boost && <Toggle label="Rõ người nói" checked={s.boost} onChange={(boost) => put({ boost })} />}
        {m.extras}</Row>}
      {!talk && <NumberRow norm={s.norm} seed={s.seed} onChange={put} />}
      {talk && m.extras}
      {m.formatRow}
      <Plain quiet label="Về mặc định" onClick={() => {
        const drop = (o: Record<string, string>) =>
          Object.fromEntries(Object.entries(o).filter(([k]) => k !== "tts" && k !== "dialogue"));
        setPref(SET); setModels(drop); setFormats(drop);
      }} />
    </section>
  </>;

  // ---- trang ----
  const match = talk && sameTalk(said?.lines, lines, speakers);
  const times = match && cur ? timesOf(cur) as WordTime[][] | undefined : undefined;
  let nth = 0;
  const rows = lines.map((l) => {
    const w = l.text.trim() ? times?.[nth++] : undefined;
    return { id: String(l.id), who: String(l.sp), voice: speakers[l.sp]?.id, text: l.text, ...(w?.length ? { words: w, start: w[0][2] } : {}) };
  });
  const talkBy = (i: number) => setLines((l) => l.map((x) => (String(x.id) === turn?.id ? { ...x, sp: i } : x)));
  const talking = <In><div ref={stage}><Script lines={rows} tags={can?.tags} src={match ? heard?.src : undefined}
    names={Object.fromEntries(speakers.map((_, i) => [String(i), nameAt(i)]))}
    onSeek={(t) => { if (heard?.src) {
      player.load(heard.src, { at: t, title: heard.title, home: "tts", sec: heard.sec }); player.play();
    } }}
    edit={{ placeholder: trc("Câu nói", "Speech"),
      onText: (id, v) => setLines((l) => l.map((x) => (String(x.id) === id ? { ...x, text: v } : x))),
      onWho: (id, by) => setTurn({ id, by }),
      onRemove: (id) => setLines((l) => l.filter((x) => String(x.id) !== id)) }} />
    <button type="button" className="sx-add" onClick={addLine}><PhIcon ph="plus"
      size={16} />{trc("Thêm câu", "Speech")}</button></div>
    {turn && <Menu by={turn.by} onClose={() => setTurn(null)} label={tr("Ai nói câu này")}>
      {speakers.map((v, i) => <MenuItem key={i} label={<span data-notr>{nameAt(i)}</span>}
        hint={v?.desc ? <span data-notr>{v.desc}</span> : undefined}
        onClick={() => { talkBy(i); setTurn(null); }} />)}
      {speakers.length < limit && <MenuItem icon="plus" label="Thêm người nói" onClick={() => {
        talkBy(addSpeaker()); setTurn(null);
      }} />}
    </Menu>}</In>;
  const empty = !text.trim() && !lanes.length;
  const writing = <In className={text.trim() || lanes.length ? "has" : ""}>
    {empty && <h1 className="sx-hello">Bạn muốn nghe điều gì?</h1>}
    <Paper ref={paper} value={text} onChange={setText} placeholder="Gõ hoặc dán chữ vào đây" label="Chữ cần đọc"
      tags={can?.tags} maxLength={max}
      run={heard?.src ? { src: heard.src, words: heard.words, text: heard.text } : null} />
    <Hint text={text} go={go} onTalk={canTalk && spoken(text).length ? toTalk : undefined} />
    {empty && <Start onSample={sample} go={go} />}
    <SelBar paper={paper}>{(part, close) => <>
      <button type="button" disabled={job.on || !voice} onClick={() => { close(); run(part); }}>Đọc đoạn này
        <span className="mut num">{fmtNum(creditsFor(m.model?.cost, { chars: part.length }) ?? 0)}</span></button>
      {can?.tags && <MenuButton className="" width={340} pad label={trc("Thẻ cảm xúc", "Speech")}
        menu={(shut) => <Tags onPick={(t) => { shut(); close(); tag(t); }} />}>
        {trc("Thẻ cảm xúc", "Speech")}</MenuButton>}
      {on(plan, "dict") && <button type="button" onClick={() => { close(); go("dict"); }}>Sửa cách đọc</button>}
    </>}</SelBar></In>;
  return <Screen page={list || (talk ? talking : writing)} foot={foot} rack={bare ? null : rack} act={bare ? null : act}
    voice={talk ? null : voice}
    deck={lanes.length && !(list && phone) ? { lanes, active, keep: "word",
      onActive: (id) => { setAt(id); if (id !== "run") made.setActive(id); } } : null} />;
}
