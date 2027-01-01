"use client";
// Khớp lời: dán đúng lời nói trong tệp, ElevenLabs trả về lúc đọc từng từ. Chữ chạy theo tiếng ngay trên trang, và tải
// được thành phụ đề.
import { useState } from "react";
import { usePref } from "../store";
import { tf, tr, trc } from "../i18n";
import { STT_CREDIT_PER_MIN } from "../../shared/speech/data";
import { fmtDur, saveText, postForm } from "./client";
import { perMin, priceFor } from "./choose";
import { useFrameInfo } from "./frame";
import { Failed, fileUrl, useFileSec, useJob } from "./made";
import { PickOne } from "./picks";
import { hush } from "./player";
import { Paper } from "./script";
import { In, Screen } from "./shell";
import { MAX_MB, SourceDrop, SourceRow, sizeText, useSourceFile } from "./source";
import { baseName, cuesOf, placeWords, srt, vtt } from "./transcript";
import type { ToolProps } from "./view";

type W = { t: string; s: number; e: number };
type Fmt = "srt" | "vtt" | "json";
// Lời đã dán và kết quả giữ qua việc sang công cụ khác.
const kept: { text: string; done: { file: File; text: string; words: W[] } | null } = { text: "", done: null };

export function AlignTool({ say }: ToolProps) {
  const [file, setFile] = useSourceFile(), sec = useFileSec(file), job = useJob("align", say);
  const [text, setText] = useState(kept.text), [done, setDone] = useState(kept.done);
  const [fmt, setFmt] = usePref<Fmt>("spAlignAs", "srt");
  // Sửa chữ hay đổi tệp thì mốc cũ không còn đúng.
  const ok = done && done.file === file && done.text === text ? done : null;
  const type = (v: string) => { kept.text = v; setText(v); };
  const home = useFrameInfo().tab.k;
  const take = (f: File) => { hush(home); job.setErr(""); setFile(f); };
  const source = { accept: "audio/*,video/*", onFile: take };
  const run = () => job.run(async (signal) => {
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file, file.name); fd.set("text", text);
    const j = await postForm<{ data: { words: W[] } }>("align", fd, signal);
    kept.done = { file, text, words: j.data.words };
    setDone(kept.done);
  });
  const save = () => {
    if (!ok) return;
    const base = baseName(ok.file.name, "phu-de");
    if (fmt === "srt") saveText(`${base}.srt`, srt(cuesOf(ok.words)));
    else if (fmt === "vtt") saveText(`${base}.vtt`, vtt(cuesOf(ok.words)), "text/vtt");
    else saveText(`${base}.json`, JSON.stringify(ok.words.map((w) => ({ text: w.t, start: w.s, end: w.e })), null, 2),
      "application/json");
  };
  const src = file ? fileUrl(file) : undefined, words = ok ? placeWords(text, ok.words) : undefined;
  const formats: { k: Fmt; name: string }[] = [{ k: "srt", name: "SRT" }, { k: "vtt", name: "VTT" },
    { k: "json", name: "JSON" }];
  if (!file) {
    return <Screen page={<SourceDrop title={tr("Đưa bản thu vào đây")} icon="subtitles" {...source}
      note={tf("Âm thanh hoặc video, tới {n} MB. Rồi dán đúng lời nói trong đó.", { n: MAX_MB })} />} />;
  }
  return <Screen
    page={<><SourceRow name={file.name} source={source} onOther={() => setFile(null)}
      info={[sec ? fmtDur(sec) : "", sizeText(file.size)].filter(Boolean).join(" · ")} />
      <In className="write">{job.err && <Failed text={job.err} />}
        <Paper value={text} onChange={type} placeholder="Dán đúng lời nói trong tệp: kịch bản, lời bài hát"
          label="Lời trong bản thu" fixed={text ? undefined : "lg"} run={ok ? { src, words, text } : null} /></In></>}
    picks={ok && <PickOne label={trc("Loại tệp", "Speech")} value={fmt} options={formats} onChange={setFmt} />}
    act={ok ? { label: "Tải phụ đề", icon: "download-simple", run: save }
      : { label: trc("Khớp lời", "Speech"), icon: "subtitles", run: () => void run(),
        disabled: !text.trim(), busy: job.busy, price: priceFor(perMin(STT_CREDIT_PER_MIN), { sec }) }}
    deck={{ lanes: [{ id: "al", name: tr("Tệp của bạn"), title: file.name, src, sec, words, text }],
      onActive: () => {} }} />;
}
