"use client";
// Sách nói: thả một cuốn sách, chọn người đọc. ElevenLabs đọc từng chương rồi giao một tệp cho cả cuốn.
import { PROJECT_HOLD } from "../../shared/speech/data";
import { usePref } from "../store";
import { tf, tr, trc } from "../i18n";
import { ago, fmtNum, itemTitle, running, postForm, type Item } from "./client";
import { useVoiceBox } from "./choose";
import { Seg } from "./controls";
import { useFrameInfo } from "./frame";
import { Recent, jobLane, useJob } from "./made";
import { hush } from "./player";
import { chaptersOf, projectLane, useProjects } from "./projects";
import { In, Screen } from "./shell";
import { MAX_MB, SourceRow, fits, sizeText, useSourceFile } from "./source";
import type { ToolProps } from "./view";

const ACCEPT = ".epub,.pdf,.docx,.txt,.html";
type Quality = "standard" | "high" | "ultra" | "ultra_lossless";
const DONE = /convert|done|ready|default/i;

export function BookTool({ say, go, voice, setVoice }: ToolProps) {
  const [any, setFile] = useSourceFile(), file = any && fits(any, ACCEPT) ? any : null;
  const all = useProjects("book", say), job = useJob("book", say), [q, setQ] =
    usePref<Quality>("spBookQuality", "high");
  const box = useVoiceBox({ label: trc("Người đọc", "Speech"), voice, onVoice: setVoice,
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
  return <Screen
    page={box.page || (file ? <><SourceRow name={file.name} info={sizeText(file.size)} source={source}
      onOther={() => setFile(null)} />
      {!lanes.length && <In><p className="sx-lead">
        ElevenLabs sẽ đọc cả cuốn. Sách dài có thể mất vài chục phút.</p></In>}</> : null)}
    voice={box.bare ? null : voice} rack={box.bare ? null : <>{box.box}<section><Seg label={trc("Chất lượng", "Speech")}
      value={q} onChange={setQ}
      options={[["standard", trc("Thường", "Speech")], ["high", trc("Cao", "Speech")],
        ["ultra", trc("Rất cao", "Speech")], ["ultra_lossless", trc("Gốc", "Speech")]]} /></section></>}
    act={box.bare ? null : { label: trc("Chuyển sách", "Speech"), short: trc("Chuyển", "Speech"), icon: "book-open",
      run,
      busy: job.busy, disabled: !file || !voice,
      price: file ? tf("Giữ trước {n} credit", { n: fmtNum(PROJECT_HOLD) }) : undefined }}
    deck={box.page ? null : lanes.length ? { lanes, onActive: () => {} } : file ? null
      : { lanes: [], onActive: () => {},
      drop: { title: tr("Sách nào thành sách nói?"),
        note: tf("EPUB, PDF, DOCX, TXT, HTML, tối đa {n} MB.", { n: MAX_MB }),
        source,
        recent: <Recent kinds={["book"]} icon="book-open" onOpen={all.open} /> } }} />;
}
