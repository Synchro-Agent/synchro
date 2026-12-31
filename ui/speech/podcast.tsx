"use client";
// Podcast: từ một liên kết hoặc một bài viết thành cuộc trò chuyện của hai giọng, hay một người bình luận.
import { useRef, useState } from "react";
import { PROJECT_HOLD } from "../../shared/speech/data";
import { useTextDraft } from "../formdraft";
import { tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { ago, fmtNum, useMyVoices, type Item, type Voice } from "./client";
import { Field, H2, LangRow, Row, Seg } from "./controls";
import { useFrameInfo } from "./frame";
import { Recent, jobLane, sendJson, useJob } from "./made";
import { useGift } from "./place";
import { chaptersOf, projectLane, useProjects } from "./projects";
import { Hear } from "./orb";
import { Paper } from "./script";
import { In, Screen } from "./shell";
import type { ToolProps } from "./view";
import { useVoiceFind } from "./voicefind";
import { VoiceList } from "./voicelist";

const TEXT = ".txt,.md,.markdown,.csv,.srt,.vtt", MOST = 100_000;
type Len = "short" | "default" | "long";
/** Cả ô là một liên kết thì ElevenLabs tự đọc trang đó; còn lại là chữ của bài. */
export const sourceOf = (v: string) => {
  const t = v.trim();
  return /^https?:\/\/\S+$/i.test(t) ? { type: "url", url: t } : { type: "text", text: t };
};

export function PodcastTool({ say, go }: ToolProps) {
  const mine = useMyVoices(), { wide } = useFrameInfo(), all = useProjects("podcast", say),
    job = useJob("podcast", say);
  const [text, setText] = useTextDraft("podcast", ""), pick = useRef<HTMLInputElement>(null);
  const [cast, setCast] = useState<(Voice | null)[]>([null, null]), [two, setTwo] = useState(2),
    [len, setLen] = useState<Len>("default");
  const [lang, setLang] = useState("vi"), [focus, setFocus] = useState("");
  const [who, setWho] = useState<number | null>(null), find = useVoiceFind("pick", who !== null);
  useGift("podcast", (g) => { if (g.text) { all.close(); setText(g.text); } });
  const hosts = [cast[0] ?? mine?.[0] ?? null, cast[1] ?? mine?.[1] ?? null], used = hosts.slice(0, two);
  const leave = () => { find.setQ(""); setWho(null); };
  const read = (f?: File) => {
    f?.text().then((t) => setText(t.slice(0, MOST)), (e: Error) => {
      console.warn("[speech] không đọc được tệp chữ:", e.message); say(tr("Không đọc được tệp này. Thử lại."));
    });
  };
  const run = () => void job.run(async (signal) => {
    const j = await sendJson<{ item: Item }>("podcast", { source: sourceOf(text), mode: two === 2 ? "conversation"
      : "bulletin",
      host: hosts[0]?.id, guest: hosts[1]?.id, length: len, lang, focus }, signal);
    setText(""); all.open(j.item);
  });
  const cur = all.cur;
  if (cur) {
    const lane = projectLane(cur, { name: "Podcast", note: tr("ElevenLabs đang làm podcast."),
      fail: tr("Không làm được podcast."),
      onDelete: () => all.remove(cur) });
    const parts = chaptersOf(cur);
    return <Screen page={<In><h1 data-notr>{lane.title}</h1><p className="sx-lead">{ago(cur.createdAt)}</p>
      {parts.length > 1 && <ol className="sx-parts">{parts.map((c, i) => <li key={i} data-notr>{c.name}</li>)}</ol>}
      <button type="button" className="sx-btn" onClick={all.close}>
        <PhIcon ph="plus" size={16} />{trc("Podcast mới", "Speech")}</button></In>}
      deck={{ lanes: [lane], active: lane.id, onActive: () => {} }} />;
  }
  const list = who !== null && <VoiceList mode="pick" find={find} value={hosts[who]?.id} onBack={leave}
    onCreate={() => go("create")}
    onPick={(v) => { setCast(cast.map((x, i) => (i === who ? v : x))); leave(); }} />;
  const lanes = jobLane(job, { name: "Podcast", title: text.trim().slice(0, 80), again: run });
  const bare = who !== null && !wide;
  return <Screen
    page={list || <In><h1>Podcast về chuyện gì?</h1>
      <Paper value={text} onChange={setText} placeholder="Dán liên kết bài viết, hoặc cả bài vào đây"
        label="Nội dung nguồn" maxLength={MOST} />
      {!text.trim() && <div className="sx-rec"><Recent kinds={["podcast"]} icon="microphone"
        onOpen={all.open} /></div>}</In>}
    foot={!list && <><input ref={pick} type="file" hidden accept={TEXT} aria-label={trc("Tệp chữ", "Speech")}
      onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="sx-tb" onClick={() => pick.current?.click()}>
        <PhIcon ph="file-arrow-up" /><span>{trc("Tệp chữ", "Speech")}</span></button>
      <span className="grow" />{!!text && <button type="button" className="sx-tb"
        onClick={() => setText("")}>{trc("Xóa hết", "Speech")}</button>}</>}
    rack={bare ? null : <>
      <section className="sx-vb"><H2>{trc("Người dẫn", "Speech")}</H2>
        {used.map((v, i) => <div key={i} className="sx-sp">{v && <Hear voice={v} size={28} />}
          <button type="button" className="grow" onClick={() => setWho(i)}><b className="cut"
            data-notr={v ? true : undefined}>{v?.name ?? "Chọn giọng"}</b>
            <small>{i ? trc("Khách mời", "Speech") : trc("Dẫn chính", "Speech")}</small></button>
              <PhIcon ph="caret-right" size={16} /></div>)}
      </section>
      <section>
        <Seg label={trc("Kiểu", "Speech")} value={two} onChange={setTwo}
          options={[[2, trc("Hai người", "Speech")], [1, trc("Một người", "Speech")]]} />
        <Seg label={trc("Độ dài", "Speech")} value={len} onChange={setLen}
          options={[["short", trc("Ngắn", "Speech")], ["default", trc("Vừa", "Speech")],
            ["long", trc("Dài", "Speech")]]} />
      </section>
      <section><LangRow value={lang} onChange={setLang} auto={false} />
        <Row id="focus" label={trc("Tập trung vào", "Speech")} value={focus ? <span data-notr>{focus}</span>
          : trc("Cả bài", "Speech")}>
          <Field label={trc("Ý chính", "Speech")} value={focus} onChange={setFocus} placeholder="lợi ích cho sinh viên"
            maxLength={1000} /></Row></section>
    </>}
    act={bare ? null : { label: "Tạo podcast", short: trc("Tạo", "Speech"), icon: "microphone", run, busy: job.busy,
      disabled: !text.trim() || used.some((v) => !v), price: tf("Giữ trước {n} credit", { n: fmtNum(PROJECT_HOLD) }) }}
    deck={lanes.length ? { lanes, onActive: () => {} } : null} />;
}
