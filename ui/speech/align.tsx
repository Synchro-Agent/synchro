"use client";
// Khớp lời: dán đúng lời nói trong tệp, ElevenLabs trả về lúc đọc từng từ. Chữ chạy theo tiếng ngay trên trang, và tải
// được thành phụ đề.
import { useRef, useState } from "react";
import { usePref } from "../store";
import { tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { STT_CREDIT_PER_MIN } from "../../shared/speech/data";
import { saveText, postForm } from "./client";
import { H2, Seg } from "./controls";
import { perMin, priceFor } from "./choose";
import { useFrameInfo } from "./frame";
import { Failed, fileUrl, useFileSec, useJob } from "./made";
import { hush } from "./player";
import { Paper } from "./script";
import { In, Screen } from "./shell";
import { giveFile, useSourceFile, useTaker } from "./source";
import { baseName, cuesOf, placeWords, srt, vtt } from "./transcript";
import type { ToolProps } from "./view";

type W = { t: string; s: number; e: number };
type Fmt = "srt" | "vtt" | "json";
// Lời đã dán và kết quả giữ qua việc sang công cụ khác.
const kept: { text: string; done: { file: File; text: string; words: W[] } | null } = { text: "", done: null };

export function AlignTool({ say }: ToolProps) {
  const [file, setFile] = useSourceFile(), sec = useFileSec(file), job = useJob("align", say);
  const pick = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(kept.text), [done, setDone] = useState(kept.done);
  const [fmt, setFmt] = usePref<Fmt>("spAlignAs", "srt");
  // Sửa chữ hay đổi tệp thì mốc cũ không còn đúng.
  const ok = done && done.file === file && done.text === text ? done : null;
  const type = (v: string) => { kept.text = v; setText(v); };
  const home = useFrameInfo().tab.k;
  const take = (f: File) => { hush(home); job.setErr(""); setFile(f); };
  const source = { accept: "audio/*,video/*", onFile: take };
  useTaker(source);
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
  return <Screen
    rack={ok ? <section><H2>{trc("Tải thành", "Speech")}</H2>
      <Seg label={trc("Tải thành", "Speech")} showLabel={false} value={fmt} onChange={setFmt}
      options={[["srt", "SRT"], ["vtt", "VTT"], ["json", "JSON"]]} /></section> : null}
    act={ok ? { label: "Tải phụ đề", icon: "download-simple", run: save }
      : { label: trc("Khớp lời", "Speech"), icon: "subtitles", run: () => void run(),
        disabled: !file || !text.trim(), busy: job.busy,
        price: file ? priceFor(perMin(STT_CREDIT_PER_MIN), { sec }) : undefined }}
    deck={file ? { lanes: [{ id: "al", name: tr("Tệp của bạn"), title: file.name, src, sec, words, text }],
      onActive: () => {} } : null}
    page={<In>
      <h1>Khớp lời với tiếng</h1>
      <Paper value={text} onChange={type} placeholder="Dán đúng lời nói trong tệp: kịch bản, lời bài hát"
        fixed={text ? undefined : "lg"} run={ok ? { src, words, text } : null} />
      <input ref={pick} type="file" hidden accept={source.accept} aria-label={tr("Chọn tệp âm thanh, video")}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) giveFile(source, f, say);
        }} />
      <button type="button" className="sx-btn big sx-up" onClick={() => pick.current?.click()}>
        <PhIcon ph="upload-simple" />
        <span>{file ? trc("Tệp khác", "Speech") : "Chọn tệp âm thanh, video"}</span></button>
      {job.err && <Failed text={job.err} />}
    </In>} />;
}
