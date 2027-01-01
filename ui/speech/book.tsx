"use client";
// Sách nói: thả một cuốn sách, chọn người đọc. ElevenLabs đọc từng chương rồi giao một tệp cho cả cuốn.
import { PROJECT_HOLD } from "../../shared/speech/data";
import { usePref } from "../store";
import { tf, tr, trc } from "../i18n";
import { ago, fmtNum, itemTitle, running, postForm, type Item } from "./client";
import { useVoicePick } from "./choose";
import { useFrameInfo } from "./frame";
import { jobLane, useJob } from "./made";
import { PickOne } from "./picks";
import { hush } from "./player";
import { chaptersOf, projectLane, useProjects } from "./projects";
import { In, Screen } from "./shell";
import { MAX_MB, SourceDrop, SourceRow, fits, sizeText, useSourceFile } from "./source";
import type { ToolProps } from "./view";

const ACCEPT = ".epub,.pdf,.docx,.txt,.html";
type Quality = "standard" | "high" | "ultra" | "ultra_lossless";
const DONE = /convert|done|ready|default/i;

export function BookTool({ say, go, voice, setVoice }: ToolProps) {
  const [any, setFile] = useSourceFile(), file = any && fits(any, ACCEPT) ? any : null;
  const all = useProjects("book", say), job = useJob("book", say), [q, setQ] =
    usePref<Quality>("spBookQuality", "high");
  const reader = useVoicePick({ label: trc("Người đọc", "Speech"), voice, onVoice: setVoice,
    onCreate: () => go("create") });
  const home = useFrameInfo().tab.k;
  const take = (f: File) => { hush(home); job.setErr(""); all.close(); setFile(f); };
  const source = { accept: ACCEPT, onFile: take };
  const run = () => void job.run(async (signal) => {
    if (!file || !voice) return;
    const fd = new FormData();
    fd.set("file", file, file.name); fd.set("voice", voice.id); fd.set("quality", q);
    const j = await postForm<{ item: Item }>("book", fd, signal);
    setFile(null); all.open(j.item);
  });
  const cur = all.cur;
  if (cur) {
    const lane = projectLane(cur, { name: trc("Cả cuốn", "Speech"), note: tr("ElevenLabs đang đọc sách."),
      fail: tr("Không làm được sách nói."),
      onDelete: () => all.remove(cur) }), parts = chaptersOf(cur), wait = running(cur);
    return <Screen page={<><SourceRow name={itemTitle(cur)} source={source}
      onOther={() => { hush(home); all.close(); setFile(null); }}
      info={[parts.length ? tf("{n} chương", { n: parts.length }) : "",
        ago(cur.createdAt)].filter(Boolean).join(" · ")} />
      {parts.length > 0 && <In><ol className="sx-parts">{parts.map((c, i) => <li key={i}><span data-notr>{c.name}</span>
        {wait && c.state && <small>{DONE.test(c.state) && !/ing/i.test(c.state) ? trc("Đã đọc", "Speech")
          : trc("Đang đọc", "Speech")}</small>}</li>)}</ol></In>}</>}
      deck={{ lanes: [lane], active: lane.id, onActive: () => {} }} />;
  }
  const lanes = jobLane(job, { name: trc("Cả cuốn", "Speech"), title: file?.name ?? "", again: run });
  const grades: { k: Quality; name: string }[] = [{ k: "standard", name: trc("Thường", "Speech") },
    { k: "high", name: trc("Cao", "Speech") }, { k: "ultra", name: trc("Rất cao", "Speech") },
    { k: "ultra_lossless", name: trc("Gốc", "Speech") }];
  if (!file) {
    return <Screen page={<SourceDrop title={tr("Đưa sách vào đây")} icon="book-open" {...source}
      note={tf("EPUB, PDF, DOCX, TXT, HTML, tối đa {n} MB.", { n: MAX_MB })} />}
      deck={lanes.length ? { lanes, onActive: () => {} } : null} />;
  }
  return <Screen
    page={<SourceRow name={file.name} source={source} onOther={() => setFile(null)}
      info={`${sizeText(file.size)} · ${tr("Sách dài có thể mất vài chục phút.")}`} />}
    picks={<>{reader.pick}<PickOne label={trc("Chất lượng", "Speech")} value={q} options={grades} onChange={setQ} /></>}
    sides={[reader.side]}
    act={{ label: "Tạo sách nói", icon: "book-open", run, busy: job.busy, disabled: !voice,
      price: tf("Giữ trước {n} credit", { n: fmtNum(PROJECT_HOLD) }) }}
    deck={lanes.length ? { lanes, onActive: () => {} } : null} />;
}
