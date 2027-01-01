"use client";
// Nhúng web: trình phát đặt vào trang của người dùng, đọc bài viết bằng một giọng ElevenLabs. Gửi bài đi, nhận mã nhúng
// ngay; tiếng sẵn sàng sau vài phút.
import { useState } from "react";
import { ColorField } from "../colorpick";
import { copySay } from "../copytext";
import { useTextDraft } from "../formdraft";
import { tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { ago, fmtNum, itemTitle, running, type Item } from "./client";
import { priceFor, useModel, useVoicePick } from "./choose";
import { Field, H2 } from "./controls";
import { Failed, sendJson, useJob } from "./made";
import { PickMenu } from "./picks";
import { player, usePlaying } from "./player";
import { projectLane, useProjects } from "./projects";
import { Paper } from "./script";
import { In, Screen } from "./shell";
import type { ToolProps } from "./view";

const INK = "#111111", PAPER = "#ffffff", MOST = 200_000;
/** Đúng những gì người đọc web sẽ thấy: màu, tiêu đề và giọng đang chọn. */
function Embed({ title, voice, src, ink = INK, paper = PAPER }: {
  title: string; voice: string; src?: string | null; ink?: string; paper?: string;
}) {
  const on = usePlaying(src);
  return (
    <div className="sx-embed" style={{ ["--ink" as string]: ink, ["--paper" as string]: paper }}>
      <button type="button" className="sx-play sm" disabled={!src}
        aria-label={on ? tr("Tạm dừng") : tr("Nghe thử")}
        onClick={() => player.toggle(src!, { title: title || voice, home: "hear" })}><PhIcon ph={on ? "pause" : "play"}
          size={16} /></button>
      <span className="grow"><b className="cut" data-notr={title ? true : undefined}>{title || "Nghe bài viết này"}</b>
        <small className="cut" data-notr>{[voice, "ElevenLabs"].filter(Boolean).join(" · ")}</small></span>
    </div>
  );
}

export function NativeTool({ say, go, voice, setVoice }: ToolProps) {
  const all = useProjects("native", say), job = useJob("native", say), m = useModel("tts");
  const [text, setText] = useTextDraft("native", ""), [title, setTitle] = useState(""),
    [author, setAuthor] = useState("");
  const [ink, setInk] = useState(INK), [paper, setPaper] = useState(PAPER);
  const reader = useVoicePick({ label: trc("Giọng đọc", "Speech"), voice, onVoice: setVoice,
    onCreate: () => go("create") });
  const run = () => void job.run(async (signal) => {
    const j = await sendJson<{ item: Item }>("native", { title, author, text, voice: voice?.id, voiceName: voice?.name,
      model: m.id,
      textColor: ink, bgColor: paper }, signal);
    setText(""); setTitle(""); all.open(j.item);
  });
  const cur = all.cur;
  if (cur) {
    const d = cur.meta as { snippet?: string; audioUrl?: string | null; voiceName?: string; preview?: string;
      status?: string };
    const lane = projectLane(cur, { name: d.voiceName || tr("Giọng AI"),
      note: tr("Mã dùng được ngay, tiếng có sau vài phút."),
      fail: tr("ElevenLabs không đọc được bài này."), onDelete: () => all.remove(cur) });
    return <Screen page={<In><h2 className="sx-nam" data-notr>{itemTitle(cur)}</h2>
      <p className="sx-lead">{ago(cur.createdAt)}</p>
      <div className="sx-col"><H2 right={d.snippet && <button type="button" className="sx-lk"
        onClick={() => void copySay(d.snippet!, say, "Đã chép mã nhúng")}>
        {trc("Chép", "Speech")}</button>}>{trc("Mã nhúng", "Speech")}</H2>
      {d.snippet && <pre className="sx-code" data-notr>{d.snippet}</pre>}
      <p className="sx-p">Dán mã này vào chỗ muốn hiện trình phát trên trang của bạn.</p></div>
      <h2 className="sx-gap">Người đọc web thấy</h2>
      <Embed title={itemTitle(cur)} voice={d.voiceName ?? ""} src={d.audioUrl} />
      <p className="sx-next"><button type="button" className="sx-btn" onClick={all.close}>
        <PhIcon ph="plus" size={16} />{trc("Bài khác", "Speech")}</button></p></In>}
      deck={running(cur) || d.status === "failed" || d.audioUrl
        ? { lanes: [{ ...lane, ...(d.audioUrl ? { src: d.audioUrl } : {}) }], active: lane.id, onActive: () => {} }
        : null} />;
  }
  const colours = ink === INK && paper === PAPER;
  return <Screen
    page={<In className="write">
      <div className="sx-two"><Field label={trc("Tiêu đề", "Speech")} value={title} onChange={setTitle}
        maxLength={200} />
        <Field label={trc("Tác giả", "Speech")} value={author} onChange={setAuthor} maxLength={100} /></div>
      <Paper value={text} onChange={setText} placeholder="Dán bài viết vào đây" label={trc("Bài viết", "Speech")}
        fixed="md" maxLength={MOST} />
      <h2 className="sx-gap">Người đọc web thấy</h2><Embed title={title} voice={voice?.name ?? ""} src={voice?.preview}
        ink={ink} paper={paper} />
      {job.err && <Failed text={job.err} />}</In>}
    foot={!!text && <><span className="grow" /><span className="mut num">
      {tf("{n} ký tự", { n: fmtNum(text.length) })}</span>
      <button type="button" className="sx-tb" onClick={() => setText("")}>{trc("Xóa hết", "Speech")}</button></>}
    picks={<>{reader.pick}<PickMenu label={trc("Màu", "Speech")} pad width={280} value={colours ? "Mực trên giấy"
      : trc("Tự chọn", "Speech")} menu={() => <>
        <ColorField label={trc("Nền", "Speech")} value={paper} onChange={setPaper} />
        <ColorField label="Chữ và nút" value={ink} onChange={setInk} /></>} /></>}
    sides={[reader.side]} notes={m.notes} set={{ more: m.row }} changed={m.changed} isNew={m.isNew} onReset={m.reset}
    act={{ label: trc("Tạo mã", "Speech"), icon: "browser", run, busy: job.busy, disabled: !text.trim(),
      price: text.trim() ? priceFor(m.model?.cost, { chars: text.length }) : undefined }} />;
}
