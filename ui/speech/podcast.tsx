"use client";
// Podcast: từ một liên kết hoặc một bài viết thành cuộc trò chuyện của hai giọng, hay một người bình luận.
import { useRef, useState } from "react";
import { PROJECT_HOLD } from "../../shared/speech/data";
import { useTextDraft } from "../formdraft";
import { tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { ago, fmtNum, useMyVoices, type Item, type Voice } from "./client";
import { useCastPick } from "./choose";
import { Field, LangRow, Seg } from "./controls";
import { jobLane, sendJson, useJob } from "./made";
import { useGift } from "./place";
import { chaptersOf, projectLane, useProjects } from "./projects";
import { PickOne } from "./picks";
import { Paper } from "./script";
import { In, Screen } from "./shell";
import type { ToolProps } from "./view";

const TEXT = ".txt,.md,.markdown,.csv,.srt,.vtt", MOST = 100_000;
type Len = "short" | "default" | "long";
/** Cả ô là một liên kết thì ElevenLabs tự đọc trang đó; còn lại là chữ của bài. */
export const sourceOf = (v: string) => {
  const t = v.trim();
  return /^https?:\/\/\S+$/i.test(t) ? { type: "url", url: t } : { type: "text", text: t };
};

export function PodcastTool({ say, go }: ToolProps) {
  const mine = useMyVoices(), all = useProjects("podcast", say),
    job = useJob("podcast", say);
  const [text, setText] = useTextDraft("podcast", ""), pick = useRef<HTMLInputElement>(null);
  const [cast, setCast] = useState<(Voice | null)[]>([null, null]), [two, setTwo] = useState(2),
    [len, setLen] = useState<Len>("default");
  const [lang, setLang] = useState("vi"), [focus, setFocus] = useState("");
  useGift("podcast", (g) => { if (g.text) { all.close(); setText(g.text); } });
  const hosts = [cast[0] ?? mine?.[0] ?? null, cast[1] ?? mine?.[1] ?? null], used = hosts.slice(0, two);
  const people = useCastPick({ label: trc("Người dẫn", "Speech"), onCreate: () => go("create"),
    cast: used.map((v, i) => ({ voice: v, name: v?.name ?? trc("Chọn giọng", "Speech"),
      note: i ? trc("Khách mời", "Speech") : trc("Dẫn chính", "Speech") })),
    onVoice: (i, v) => setCast(cast.map((x, j) => (j === i ? v : x))),
    head: <Seg label={trc("Kiểu", "Speech")} showLabel={false} value={two} onChange={setTwo}
      options={[[2, trc("Hai người", "Speech")], [1, trc("Một người", "Speech")]]} /> });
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
    return <Screen page={<In><h2 className="sx-nam" data-notr>{lane.title}</h2><p className="sx-lead">
      {ago(cur.createdAt)}</p>
      {parts.length > 1 && <ol className="sx-parts">{parts.map((c, i) => <li key={i} data-notr>{c.name}</li>)}</ol>}
      <button type="button" className="sx-btn" onClick={all.close}>
        <PhIcon ph="plus" size={16} />{trc("Podcast mới", "Speech")}</button></In>}
      deck={{ lanes: [lane], active: lane.id, onActive: () => {} }} />;
  }
  const lanes = jobLane(job, { name: "Podcast", title: text.trim().slice(0, 80), again: run });
  const long: { k: Len; name: string }[] = [{ k: "short", name: trc("Ngắn", "Speech") },
    { k: "default", name: trc("Vừa", "Speech") }, { k: "long", name: trc("Dài", "Speech") }];
  return <Screen
    page={<In className="write">
      <Paper value={text} onChange={setText} placeholder="Dán liên kết bài viết, hoặc cả bài vào đây"
        label="Nội dung nguồn" maxLength={MOST} /></In>}
    foot={<><input ref={pick} type="file" hidden accept={TEXT} aria-label={trc("Tệp chữ", "Speech")}
      onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="sx-tb" onClick={() => pick.current?.click()}>
        <PhIcon ph="file-arrow-up" /><span>{trc("Tệp chữ", "Speech")}</span></button>
      <span className="grow" />{!!text && <button type="button" className="sx-tb"
        onClick={() => setText("")}>{trc("Xóa hết", "Speech")}</button>}</>}
    picks={<>{people.pick}<PickOne label={trc("Độ dài", "Speech")} value={len} options={long} onChange={setLen} /></>}
    sides={[people.side]}
    set={{ say: <><LangRow value={lang} onChange={setLang} auto={false} />
      <Field label={trc("Tập trung vào", "Speech")} value={focus} onChange={setFocus}
        placeholder="lợi ích cho sinh viên" maxLength={1000} /></> }}
    changed={(lang !== "vi" ? 1 : 0) + (focus.trim() ? 1 : 0)} onReset={() => { setLang("vi"); setFocus(""); }}
    act={{ label: "Tạo podcast", icon: "microphone", run, busy: job.busy,
      disabled: !text.trim() || used.some((v) => !v), price: tf("Giữ trước {n} credit", { n: fmtNum(PROJECT_HOLD) }) }}
    deck={lanes.length ? { lanes, onActive: () => {} } : null} />;
}
