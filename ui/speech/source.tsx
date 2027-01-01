"use client";
// Nguồn âm thanh của Speech: chọn tệp, ghi âm, dán liên kết, thả vào trang. Tệp đã chọn ở một công cụ còn nguyên khi
// sang công cụ khác của cùng việc. Rời đi giữa lúc ghi: micro tắt ngay, phần đã ghi được giữ lại để dùng sau.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { locale, tf, tr, trc } from "../i18n";
import { openMic, takeMic } from "../mic";
import { PhIcon } from "../phicon";
import { fmtDur, micError } from "./client";
import { Find } from "./controls";
import { useFrameInfo } from "./frame";
import { dropRec, keepRec, useKeptRec } from "./keep";

export const MAX_MB = 100;
export type SourceProps = {
  accept?: string; maxMB?: number; onFile: (f: File) => void;
  /** Ghi âm: khóa riêng của công cụ để giữ bản ghi dở, và số giây tối đa. */
  record?: { key: string; max?: number } | false;
  /** Dán liên kết; bấm Enter hoặc dán xong là chạy. */
  link?: { onLink: (url: string) => void; placeholder?: string } | false;
  label?: string;
};

// ---- tệp dùng chung giữa các công cụ ----
let file: File | null = null;
const subs = new Set<() => void>();
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const sourceFile = { get: () => file, set: (f: File | null) => { file = f; subs.forEach((g) => g()); } };
export const useSourceFile = () => [useSyncExternalStore(sub, sourceFile.get, () => null), sourceFile.set] as const;

/** Tệp có hợp thuộc tính accept không (audio/*, .pdf, video/mp4). */
export function fits(f: File, accept = "") {
  const name = f.name.toLowerCase(), l = accept.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !l.length || l.some((a) => (a.startsWith(".") ? name.endsWith(a)
    : a.endsWith("/*") ? f.type.startsWith(a.slice(0, -1)) : f.type === a));
}
export const sizeText = (n: number) => (n >= 1048576
  ? `${(n / 1048576).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`
  : `${Math.max(1, Math.round(n / 1024))} KB`);

type Taker = Pick<SourceProps, "accept" | "maxMB" | "onFile">;
let taker: Taker | null = null;
/** Công cụ đang mở nhận tệp thả vào trang. */
export function useTaker(p: Taker | null) {
  useEffect(() => {
    if (!p) return;
    taker = p;
    return () => { if (taker === p) taker = null; };
  });
}
export const takerFor = (f: File) => (taker && fits(f, taker.accept) ? taker : null);
/** Đưa tệp cho công cụ, hoặc nói vì sao không nhận. */
export function giveFile(p: Taker, f: File, say: (m: string) => void) {
  const max = p.maxMB ?? MAX_MB;
  if (!fits(f, p.accept)) { say(tf("Công cụ này không đọc được “{name}”.", { name: f.name })); return; }
  if (f.size > max * 1048576) {
    say(tf("“{name}” lớn hơn {n} MB. Dán liên kết, hoặc cắt ngắn tệp.", { name: f.name, n: max }));
    return;
  }
  p.onFile(f);
}

// ---- ghi âm ----
type Run = { ac: AbortController; free: () => void; r?: MediaRecorder; sec: number; left?: boolean };
/** key: nơi giữ bản ghi dở khi rời đi. Hết max giây thì tự dừng và giao tệp. */
export function useRecorder({ key, max = 300, onDone, say }: {
  key: string; max?: number; onDone: (f: File, sec: number) => void; say: (m: string) => void;
}) {
  const [state, setState] = useState<"off" | "opening" | "on">("off");
  const [sec, setSec] = useState(0);
  const kept = useKeptRec(key), run = useRef<Run | null>(null), last = useRef<Run | null>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  const halt = (left = false) => {
    const x = run.current;
    if (!x) return;
    run.current = null; last.current = x;
    x.left = left; x.free();
    // Đang ghi: stop() gom nốt phần đã ghi rồi mới đóng micro. Còn chờ quyền: hủy, không có gì để giữ.
    if (x.r && x.r.state !== "inactive") x.r.stop();
    x.ac.abort();
    setState("off");
  };
  useEffect(() => {
    if (state !== "on") return;
    const t = setInterval(() => {
      const x = run.current;
      if (!x) return;
      setSec(++x.sec);
      if (x.sec >= max) halt();
    }, 1000);
    // Bản ghi quá lớn để cất kịp khi trang đóng: hỏi trước, đừng để mất vì lỡ tay.
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => { clearInterval(t); window.removeEventListener("beforeunload", ask); };
  }, [state, max]);
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      const live = !!run.current?.r;
      halt(true);
      // Vừa bấm dừng đã rời đi: tệp chưa kịp giao cũng giữ lại, nơi nhận nó không còn nữa.
      if (last.current) last.current.left = true;
      if (live) say(tr("Đã dừng ghi âm và tắt micro. Phần đã ghi còn ở công cụ vừa rồi."));
    };
  });
  useEffect(() => () => leave.current(), []);
  const start = async () => {
    const x: Run = { ac: new AbortController(), free: takeMic((why) => halt(why === "signout")), sec: 0 };
    run.current = x;
    setSec(0); setState("opening");
    try {
      const mic = await openMic({ audio: { echoCancellation: true, noiseSuppression: true }, signal: x.ac.signal });
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t))
        ?? "";
      const r = new MediaRecorder(mic.stream, type ? { mimeType: type } : undefined), chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      // Cũng chạy khi micro bị rút giữa chừng: trình duyệt tự dừng ghi, phần đã ghi vẫn giao lại.
      r.onstop = () => {
        mic.close(); x.free();
        if (run.current === x) { run.current = null; setState("off"); }
        if (!chunks.length) return;
        const mime = r.mimeType || "audio/webm", ext = /mp4/.test(mime) ? "m4a" : "webm";
        const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
        const name = tf("Ghi âm {time}", { time: `${two(d.getHours())}-${two(d.getMinutes())}` });
        const f = new File(chunks, `${name}.${ext}`, { type: mime.split(";")[0] });
        if (x.left) keepRec(key, f, x.sec); else done.current(f, x.sec);
      };
      x.r = r;
      r.start(250); setState("on");
    } catch (e) {
      if (x.ac.signal.aborted) return;
      halt(); say(micError(e));
    }
  };
  return { state, sec, max, start, stop: () => halt(), kept, useKept: () => {
    if (!kept) return;
    dropRec(key); onDone(kept.file, kept.sec);
  }, dropKept: () => dropRec(key) };
}
export type RecorderState = ReturnType<typeof useRecorder>;

/** Đang ghi: nút tròn đỏ dừng, và đồng hồ. */
export function Recording({ rec }: { rec: RecorderState }) {
  return (
    <div className="sx-recn">
      <button type="button" className="sx-play rec" aria-label="Dừng ghi" title="Dừng ghi" onClick={rec.stop}>
        <PhIcon ph="stop" size={20} /></button>
      <div role="status"><b>{tr(rec.state === "opening" ? "Đang mở micro" : trc("Đang ghi", "Speech"))}</b>
        <small className="num">{fmtDur(rec.sec)} / {fmtDur(rec.max)}</small></div>
    </div>
  );
}
/** Bản ghi còn lại từ lần trước. */
export function KeptRecording({ rec }: { rec: RecorderState }) {
  if (!rec.kept || rec.state !== "off") return null;
  return (
    <div className="sx-kept"><PhIcon ph="microphone" size={16} />
      <span>{tf("Bản ghi chưa dùng, {time}", { time: fmtDur(rec.kept.sec) })}</span>
      <button type="button" className="sx-btn sm" onClick={rec.useKept}>{trc("Dùng", "Speech")}</button>
      <button type="button" className="sx-btn sm" onClick={rec.dropKept}>{trc("Xóa", "Speech")}</button></div>
  );
}
const NOREC = { key: "" };
/** Hàng nút: Chọn tệp, Ghi âm, Dán liên kết. */
export function SourceButtons(p: SourceProps) {
  const { accept, record, link, label = "Chọn tệp" } = p, { say } = useFrameInfo();
  const pick = useRef<HTMLInputElement>(null), [url, setUrl] = useState("");
  const rec = useRecorder({ ...(record || NOREC), onDone: (f) => p.onFile(f), say });
  useTaker(p);
  const send = (v = url) => {
    const u = v.trim();
    if (!link || !u) return;
    if (!/^https?:\/\/\S+$/i.test(u)) { say(tr("Dán liên kết bắt đầu bằng http:// hoặc https://")); return; }
    setUrl(""); link.onLink(u);
  };
  if (rec.state !== "off") return <Recording rec={rec} />;
  return (
    <>
      <div className="sx-dzb">
        <input ref={pick} type="file" hidden accept={accept} aria-label={tr(label)} onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) giveFile(p, f, say);
        }} />
        <button type="button" className="sx-btn big" onClick={() => pick.current?.click()}><PhIcon ph="upload-simple" />
          <span>{tr(label)}</span></button>
        {record && <button type="button" className="sx-btn big" onClick={() => { void rec.start(); }}><PhIcon
          ph="microphone" />
          <span>{trc("Ghi âm", "Speech")}</span></button>}
        {link && <Find big icon="link-simple" value={url} placeholder={link.placeholder ?? tr("Dán liên kết")}
          onChange={(v) => { setUrl(v); if (!url && /^https?:\/\/\S{6,}$/i.test(v)) send(v); }}
            onEnter={() => send()} />}
      </div>
      <KeptRecording rec={rec} />
    </>
  );
}
/** Trang trống của công cụ nhận tệp dùng cùng tên với bảng thành phần. */
export const Source = SourceButtons;

/** Nút Tệp khác ở đầu bàn nghe: bàn nghe đã ghi tên tệp nên trang không cần thêm một hàng nguồn. */
export function OtherFile({ onOther, source }: { onOther: () => void; source: Taker }) {
  useTaker(source);
  return <button type="button" className="sx-btn" onClick={onOther}>{trc("Tệp khác", "Speech")}</button>;
}
/** Hàng nguồn ở đầu trang khi đã có tệp: tên, dài bao nhiêu, và Tệp khác. */
export function SourceRow({ name, info, onOther, source, children }: {
  name: string; info?: React.ReactNode; onOther: () => void;
  /** Thả tệp khác vào trang thì thay tệp này. */
  source?: Taker; children?: React.ReactNode;
}) {
  useTaker(source ?? null);
  return (
    <div className="sx-src"><span className="grow"><b className="cut" data-notr>{name}</b><small
      className="num">{info}</small></span>
      {children}<button type="button" className="sx-btn" onClick={onOther}>{trc("Tệp khác", "Speech")}</button></div>
  );
}
