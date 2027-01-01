"use client";
// Thành phần dùng chung của mục Speech: tab, thanh trượt, công tắc, chọn, vùng thả tệp, ghi âm, dạng sóng, trình phát, bộ chọn giọng.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isAway } from "../clickaway";
import { createPortal } from "react-dom";
import { tf, tr } from "../i18n";
import * as I from "../icons";
import { LiquidOrb } from "../liquidorb";
import { Dropdown } from "../listbox";
import { useStripActive } from "../strip";
import { fileDuration } from "../audioplayer";
import { readBrowser, stopBrowserRead } from "../browserspeak";
import { openMic, takeMic } from "../mic";
import { dropRec, keepRec, useKeptRec } from "./keep";
import { useApp, usePref, VOICE_RATE } from "../store";
import { toSpeech, VI } from "../voiceflow";
import { CAT_LABEL, LANGS, api, fmtDur, fmtNum, hueOf, micError, on, post, refreshPlan, reloadVoices, useMyVoices, usePlan, usePlanFailed, type Voice } from "./client";
import { AGES, CATEGORIES, GENDERS } from "../../shared/speech/data";
import { MAX_FILE_BYTES } from "../../shared/fileproc/types";
import { Spinner } from "../spinner";
import { useSending } from "../sending";
import {
  AudioPlayer, clockPair, DURATION_EVENT, mediaDuration, saveAudioUrl, type AudioPlayerProps,
} from "../audioplayer";

// Mức hoạt động khi đang phát (âm tiết và quãng nghỉ), dùng chung cho các quả cầu.
const talking = () => { const t = performance.now() / 1000; return Math.max(0, Math.sin(t * 0.85) + 0.35) * (0.12 + Math.max(0, Math.sin(t * 9.3 + Math.sin(t * 2.1))) ** 2 * 0.6); };
export const MAX_UPLOAD = MAX_FILE_BYTES;

export function Seg<T extends string>({ items, value, onChange, label, small }: { items: { k: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; small?: boolean }) {
  const ref = useStripActive<HTMLDivElement>(value);
  return (
    <div ref={ref} className={`sp-seg ${small ? "sm" : ""}`} role="tablist" aria-label={label}>
      {items.map((x) => <button key={x.k} role="tab" aria-selected={value === x.k} className={value === x.k ? "on" : ""} onClick={() => onChange(x.k)}>{x.label}</button>)}
    </div>
  );
}

export function Range({ id, label, value, onChange, min = 0, max = 100, step = 1, left, right, show }: { id: string; label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; left?: string; right?: string; show?: string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="sp-fld">
      <label htmlFor={id} className="sp-fl"><span>{label}</span>{show && <em>{show}</em>}</label>
      <input id={id} className="sp-range" type="range" min={min} max={max} step={step} value={value} style={{ "--p": `${pct}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      {(left || right) && <div className="sp-ends"><span>{left}</span><span>{right}</span></div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="sp-line">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <button role="switch" aria-checked={checked} aria-label={label} className={`sp-tg ${checked ? "on" : ""}`} onClick={() => onChange(!checked)} />
    </div>
  );
}

type Opt = string | [string, string];
export function Select({ id, label, value, options, onChange, inline }: { id: string; label: string; value: string; options: Opt[]; onChange: (v: string) => void; inline?: boolean }) {
  const sel = <Dropdown id={id} size={inline ? "sm" : "md"} value={value} options={options} onChange={onChange} block={!inline} minWidth={inline ? 160 : 200} align={inline ? "end" : "start"} className="sp-dd" />;
  if (inline) return <div className="sp-line"><label htmlFor={id}>{label}</label>{sel}</div>;
  return <div className="sp-fld"><label htmlFor={id} className="sp-fl"><span>{label}</span></label>{sel}</div>;
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: React.ReactNode; htmlFor?: string }) {
  return <div className="sp-fld"><label htmlFor={htmlFor} className="sp-fl"><span>{label}</span>{hint && <em>{hint}</em>}</label>{children}</div>;
}

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
// Vùng thả tệp: bấm để chọn, kéo thả, hiện tên và dung lượng tệp đã chọn; tệp quá giới hạn tải lên thì báo ngay.
export function Drop({ title, sub, accept, file, onFile, multiple, compact, say, max = MAX_UPLOAD }: { title: string; sub: string; accept?: string; file?: File | null; onFile: (f: File[]) => void; multiple?: boolean; compact?: boolean; say?: (m: string) => void; max?: number }) {
  const ref = useRef<HTMLInputElement>(null), sending = useSending("speech");
  const [over, setOver] = useState(false);
  const take = (fl: File[]) => {
    const big = fl.find((f) => f.size > max);
    if (big) { say?.(`“${big.name}” lớn hơn ${Math.round(max / 1024 / 1024)} MB. Dán liên kết tới tệp, hoặc cắt ngắn tệp.`); fl = fl.filter((f) => f.size <= max); }
    if (fl.length) onFile(fl);
  };
  return (
    <button type="button" className={`sp-drop ${compact ? "sm" : ""} ${over ? "over" : ""} ${file ? "has" : ""}`} onClick={() => ref.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(Array.from(e.dataTransfer.files)); }}>
      <input ref={ref} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => { take(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <span className="sp-drop-ic"><I.Upload size={18} /></span>
      <b>{file ? file.name : title}</b>
      <span>{!file ? sub : sending || `${size(file.size)} · bấm để chọn tệp khác`}</span>
    </button>
  );
}

// Ghi âm bằng micro (MediaRecorder): trả về tệp âm thanh để chép lời, đổi giọng, nhân bản hay xác minh giọng.
// Rời đi giữa chừng: micro tắt ngay, phần đã ghi giữ lại trong tab và nút “Dùng bản ghi dở” hiện khi quay lại.
export function Recorder({ onDone, say, label = "Ghi âm", max = 300 }: { onDone: (f: File) => void; say: (m: string) => void; label?: string; max?: number }) {
  const [st, setSt] = useState<"off" | "opening" | "on">("off");
  const [sec, setSec] = useState(0);
  const kept = useKeptRec(label);
  type Run = { ac: AbortController; free: () => void; r?: MediaRecorder; sec: number; left?: boolean };
  const run = useRef<Run | null>(null), last = useRef<Run | null>(null);
  const halt = (left = false) => {
    const x = run.current;
    if (!x) return;
    run.current = null; last.current = x;
    x.left = left; x.free();
    // Đang ghi: stop() gom nốt phần đã ghi, rồi mới đóng micro. Còn chờ quyền: hủy, không có gì để giữ.
    if (x.r && x.r.state !== "inactive") x.r.stop();
    x.ac.abort();
    setSt("off");
  };
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (st !== "on") return;
    const t = setInterval(() => {
      const x = run.current;
      if (!x) return;
      setSec(++x.sec);
      if (x.sec >= max) halt();
    }, 1000);
    // Bản ghi âm quá lớn để cất kịp khi trang đóng: hỏi trước, đừng để mất vì lỡ tay.
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => { clearInterval(t); window.removeEventListener("beforeunload", ask); };
  }, [st, max]); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = useRef(() => {});
  leave.current = () => {
    const on_ = !!run.current?.r;
    halt(true);
    // Vừa bấm dừng đã rời đi: tệp chưa kịp giao thì cũng giữ lại, nơi nhận nó không còn nữa.
    if (last.current) last.current.left = true;
    if (on_) say("Đã dừng ghi âm và tắt micro. Phần đã ghi còn ở công cụ vừa rồi.");
  };
  useEffect(() => () => leave.current(), []);
  const start = async () => {
    const x: Run = { ac: new AbortController(), free: takeMic((why) => halt(why === "signout")), sec: 0 };
    run.current = x;
    setSec(0); setSt("opening");
    try {
      const mic = await openMic({ audio: { echoCancellation: true, noiseSuppression: true }, signal: x.ac.signal });
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const r = new MediaRecorder(mic.stream, type ? { mimeType: type } : undefined), chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      // Cũng chạy khi micro bị rút giữa chừng: trình duyệt tự dừng ghi, phần đã ghi vẫn giao lại.
      r.onstop = () => {
        mic.close(); x.free();
        if (run.current === x) { run.current = null; setSt("off"); }
        const mime = r.mimeType || "audio/webm", ext = /mp4/.test(mime) ? "m4a" : "webm";
        const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
        if (!chunks.length) return;
        const name = tf("Ghi âm {time}", { time: `${two(d.getHours())}-${two(d.getMinutes())}` });
        const f = new File(chunks, `${name}.${ext}`, { type: mime.split(";")[0] });
        if (x.left) keepRec(label, f, x.sec); else done.current(f);
      };
      x.r = r;
      r.start(250); setSt("on");
    } catch (e) {
      if (x.ac.signal.aborted) return;
      halt(); say(micError(e));
    }
  };
  const stop = () => halt();
  if (st === "on") {
    return <button type="button" className="btn sp-recon" onClick={stop}>
      <i className="sp-recdot" />Dừng · {fmtDur(sec)}</button>;
  }
  if (st === "opening") {
    return <button type="button" className="btn" onClick={stop}><I.Mic size={16} />Đang mở micro…</button>;
  }
  return (
    <>
      <button type="button" className="btn" onClick={start}><I.Mic size={16} />{label}</button>
      {kept && (
        <span className="sp-kept">
          <button type="button" className="btn" onClick={() => { dropRec(label); onDone(kept.file); }}>
            <I.History size={16} />{tf("Dùng bản ghi dở · {time}", { time: fmtDur(kept.sec) })}
          </button>
          <button type="button" className="icon-btn" aria-label="Bỏ bản ghi dở" onClick={() => dropRec(label)}>
            <I.X size={14} />
          </button>
        </span>
      )}
    </>
  );
}

// ---- trình phát ----
// Bản đang phát, cho trình phát chung ở đáy trang Speech: vẫn điều khiển được khi đã cuộn khỏi thẻ kết quả.
type Now = { el: HTMLAudioElement; title: string; dl: string | null } | null;
let nowPlaying: Now = null;
const nowSubs = new Set<() => void>();
const setNow = (n: Now) => { nowPlaying = n; nowSubs.forEach((f) => f()); };
export const useNowPlaying = () => useSyncExternalStore((f) => { nowSubs.add(f); return () => nowSubs.delete(f); }, () => nowPlaying, () => null);
export const closeNowPlaying = () => { nowPlaying?.el.pause(); setNow(null); };

/** Trình phát của mục Speech: trình phát dùng chung (ui/audioplayer.tsx), báo bản đang phát cho thanh ở đáy trang. */
export function Player({ title, label, name, dl, ...p }: AudioPlayerProps & { label?: string }) {
  const show = label ?? title ?? name ?? "Âm thanh";
  return (
    <AudioPlayer {...p} title={title} name={name} dl={dl}
      onPlay={(a) => { if (nowPlaying?.el !== a) setNow({ el: a, title: show, dl: dl ?? null }); }}
      onGone={(a) => { if (nowPlaying?.el === a) setNow(null); }} />
  );
}

const DOCK_EVENTS = [
  "timeupdate", "play", "pause", "ended", "loadedmetadata", "durationchange", "error", DURATION_EVENT,
];
/** Trình phát chung ở đáy trang Speech: hiện bản đang phát, phát / tạm dừng, tua, tải xuống, đóng. */
export function Dock() {
  const now = useNowPlaying();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!now) return;
    const f = () => tick((x) => x + 1);
    for (const e of DOCK_EVENTS) now.el.addEventListener(e, f);
    return () => { for (const e of DOCK_EVENTS) now.el.removeEventListener(e, f); };
  }, [now]);
  if (!now) return null;
  const a = now.el, dur = mediaDuration(a), p = dur ? Math.min(1, a.currentTime / dur) : 0;
  const clock = clockPair(a.currentTime, dur), bad = !!a.error;
  const toggle = () => {
    if (a.paused) void a.play().catch((e: Error) => console.debug("[audio] không phát được:", e.message));
    else a.pause();
  };
  return (
    <div className="sp-dock" role="region" aria-label="Trình phát">
      <button className="aud-btn" aria-label={a.paused ? "Phát" : "Tạm dừng"} onClick={toggle} disabled={bad}>
        {a.paused ? <I.M icon="Play" size={16} /> : <I.M icon="Pause" size={16} />}
      </button>
      <span className="sp-dock-t" data-notr>{now.title}</span>
      {bad ? <span className="aud-bad sp-dock-bad" role="status">Không phát được bản này</span> : (<>
        <input className="sp-range sp-dock-r" type="range" min={0} max={1000} value={Math.round(p * 1000)}
          aria-label="Tua" disabled={!dur} aria-valuetext={clock} style={{ "--p": `${p * 100}%` } as React.CSSProperties}
          onChange={(e) => { if (dur) a.currentTime = (Number(e.target.value) / 1000) * dur; }} />
        <span className="aud-time">{clock}</span>
      </>)}
      {now.dl && (
        <button className="icon-btn" aria-label="Tải xuống" title="Tải xuống" onClick={() => saveAudioUrl(now.dl!)}>
          <I.Download size={16} />
        </button>
      )}
      <button className="icon-btn" aria-label="Đóng trình phát" onClick={closeNowPlaying}><I.X size={16} /></button>
    </div>
  );
}

// Ô chọn model ElevenLabs có mô tả ngắn, dùng chung cho Đọc văn bản, Chép lời, Nhạc, Voice Agent: nhãn “Khuyên dùng”, vài ngôn ngữ hỗ trợ.
export type ModelOpt = { id: string; name: string; note: string; badge?: string; langs?: string[] };
export function ModelPick({ models, value, onChange, label = "Model" }: { models: ModelOpt[]; value: string; onChange: (id: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (isAway(box.current, e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const m = models.find((x) => x.id === value) ?? models[0];
  if (!m) return <div className="sp-note">Chưa có model nào.</div>;
  const langs = (l?: string[]) => (l?.length ? <span className="sp-mlangs">{l.slice(0, 5).map((x) => <i key={x}>{x}</i>)}{l.length > 5 && <i>+{l.length - 5}</i>}</span> : null);
  return (
    <div className="sp-mpick" ref={box}>
      <button className="sp-vbig sp-mcard" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen(!open)}>
        <span><b><span data-notr>{m.name}</span>{m.badge && <em className="sp-badge-r">{m.badge}</em>}</b><small>{m.note}</small></span><I.Chevron size={14} />
      </button>
      {open && (
        <div className="sp-mmenu" role="listbox" aria-label={label}>
          {models.map((x) => (
            <button key={x.id} role="option" aria-selected={x.id === value} className={x.id === value ? "on" : ""} onClick={() => { onChange(x.id); setOpen(false); }}>
              <span><b><span data-notr>{x.name}</span>{x.badge && <em className="sp-badge-r">{x.badge}</em>}</b><small>{x.note}</small>{langs(x.langs)}</span>{x.id === value && <I.Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Tab gạch chân cho các mục trong một trang.
export function Tabs<T extends string>({ items, value, onChange, label }: { items: { k: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const ref = useStripActive<HTMLDivElement>(value);
  return (
    <div ref={ref} className="sp-utabs" role="tablist" aria-label={label}>
      {items.map((x) => <button key={x.k} role="tab" aria-selected={value === x.k} className={value === x.k ? "on" : ""} onClick={() => onChange(x.k)}>{x.label}</button>)}
    </div>
  );
}

// Ảnh đại diện giọng: quả cầu màu chuyển động nhẹ, màu cố định theo id giọng.
export function VoiceAvatar({ v, size = 22, playing }: { v: { id: string } | null; size?: number; playing?: boolean }) {
  return <span className={`sp-av ${playing ? "on" : ""}`} style={{ width: size, height: size }}><LiquidOrb hue={v ? hueOf(v.id) : 210} activity={playing ? talking : 0} /></span>;
}
// Tên giọng là tên riêng (giữ nguyên); mô tả, ngôn ngữ, giọng vùng dịch theo giao diện.
/** Tên đứng sau chữ “giọng” trong câu: giọng tên “Giọng thiết kế 1” thành “giọng thiết kế 1”, không lặp chữ. */
export const bareVoice = (name: string) => name.replace(/^giọng\s+/i, "");
export const voiceLine = (v: Voice) => [v.desc, v.lang, v.accent].filter(Boolean).map((x) => tr(x as string)).join(" · ");
export function VoiceChip({ v, onClick, small }: { v: Voice | null; onClick: () => void; small?: boolean }) {
  return <button type="button" className={`sp-vchip ${small ? "sm" : ""}`} onClick={onClick}><VoiceAvatar v={v} size={small ? 18 : 22} /><span>{v ? <><span data-notr>{v.name}</span>{v.desc ? ` · ${tr(v.desc)}` : ""}</> : "Chọn giọng"}</span><I.Chevron size={12} /></button>;
}

// Quả cầu giọng nói lớn kèm nút phát và vòng tiến độ “tối thiểu / tốt nhất” như trang tạo giọng.
export function OrbStage({ hue, active, progress, min, best, size = 168, onPlay, playing }: { hue: number; active?: boolean; progress?: number; min?: string; best?: string; size?: number; onPlay?: () => void; playing?: boolean }) {
  const r = size / 2 + 14, c = 2 * Math.PI * r;
  return (
    <div className="sp-orbstage" style={{ width: size + 40, height: size + 40 }}>
      {progress !== undefined && (
        <svg className="sp-dial" viewBox={`0 0 ${size + 40} ${size + 40}`} aria-hidden="true">
          <circle cx={(size + 40) / 2} cy={(size + 40) / 2} r={r} pathLength={c} strokeDasharray="2 6" />
          <circle className="p" cx={(size + 40) / 2} cy={(size + 40) / 2} r={r} strokeDasharray={`${c * Math.min(1, progress)} ${c}`} />
        </svg>
      )}
      <div className="sp-orbc" style={{ width: size, height: size }}><LiquidOrb hue={hue} activity={active || playing ? talking : 0} /></div>
      {onPlay && <button className="sp-orbplay" onClick={onPlay} aria-label={playing ? "Dừng nghe" : "Nghe thử"}>{playing ? <I.M icon="Pause" size={16} /> : <I.M icon="Play" size={16} />}</button>}
      {min && <span className="sp-dial-l"><b>Tối thiểu</b>{min}</span>}
      {best && <span className="sp-dial-r"><b>Tốt nhất</b>{best}</span>}
    </div>
  );
}

/** Nút đang làm việc / thông báo lỗi dùng chung. */
export const Spin = () => <Spinner className="sp-spin" />;
/** Đưa một khối vào tầm nhìn, cách mép dưới đúng chiều cao thanh tạo dính ở đáy (.sp-bottom): không bị thanh che. */
function reveal(el: HTMLElement | null) {
  if (!el) return;
  const bar = el.closest(".sp-main")?.querySelector<HTMLElement>(":scope > .sp-bottom");
  el.style.scrollMarginBlock = `12px ${(bar?.offsetHeight ?? 0) + 12}px`;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
}
/** Gắn vào thẻ của bản mới nhất: làm xong thì trang cuộn tới đó, tài khoản mới không phải tự tìm trình phát ở dưới.
 *  newest = undefined là danh sách còn đang tải; bản có sẵn từ trước không kéo trang đi. */
export function useReveal<T extends HTMLElement>(newest: { createdAt: number } | null | undefined) {
  const ref = useRef<T>(null), last = useRef<number | null>(null);
  const at = newest === undefined ? null : newest?.createdAt ?? 0;
  useEffect(() => {
    if (at === null) return;
    if (last.current !== null && at > last.current) reveal(ref.current);
    last.current = Math.max(at, last.current ?? 0);
  }, [at]);
  return ref;
}
/** Độ dài (giây) của tệp vừa chọn để ước tính credit; 0 khi chưa có tệp hoặc chưa đọc được. */
export function useFileSec(file: File | null) {
  const [got, setGot] = useState<{ file: File; sec: number } | null>(null);
  useEffect(() => {
    if (!file) return;
    let live = true;
    void fileDuration(file).then((sec) => { if (live) setGot({ file, sec }); });
    return () => { live = false; };
  }, [file]);
  return got && got.file === file ? got.sec : 0;
}
/** Credit ước tính cạnh nút chạy, một cách ghi cho mọi công cụ. Chưa biết độ dài thì ghi giá mỗi phút (perMin). */
export function Cost({ n, perMin, children }: { n: number; perMin?: number; children?: React.ReactNode }) {
  const c = usePlan()?.credits;
  const left = !c ? Infinity : c.shared ? 0 : Math.max(0, c.limit - c.used);
  if (!n) return perMin ? <span className="sp-cost">{tf("{n} credit mỗi phút", { n: fmtNum(perMin) })}</span> : null;
  const over = n > left;
  return (
    <span className={`sp-cost ${over ? "bad" : ""}`}>
      {tf("≈ {n} credit", { n: fmtNum(n) })}{children}{over && <>{" "}<span>· vượt số credit còn lại</span></>}
    </span>
  );
}
export function ErrBox({ msg }: { msg: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msg) reveal(ref.current); }, [msg]);
  return msg ? <div ref={ref} className="api-err" role="alert"><I.Alert size={16} /><span>{msg}</span></div> : null;
}

function Sec({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="sp-fsec">
      <button className="sp-fsec-h" aria-expanded={open} onClick={onToggle}>{title}<span className={`sec-chev ${open ? "open" : ""}`}>{open ? <I.M icon="Chevron" size={16} /> : <I.M icon="ChevronR" size={16} />}</span></button>
      {open && <div className="sp-fsec-b">{children}</div>}
    </div>
  );
}
const CAT_ICON: Record<string, (p: { size?: number }) => React.ReactNode> = { conversational: I.Chat2, narrative_story: I.Book, characters_animation: I.Sparkle, social_media: I.Heart, informative_educational: I.Grad, advertisement: I.Speaker, entertainment_tv: I.Film };
const flag = (code: string) => (code ? code.split(/[-_]/)[0].toUpperCase().slice(0, 2) : "··");

// Nghe thử giọng (preview_url của ElevenLabs, không tốn credit).
function usePreview(say: (m: string) => void) {
  const [cur, setCur] = useState<string | null>(null);
  const el = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { el.current?.pause(); }, []);
  const toggle = (v: Voice) => {
    if (cur === v.id) { el.current?.pause(); setCur(null); return; }
    el.current?.pause();
    if (!v.preview) { setCur(null); return; }
    const a = new Audio(v.preview); el.current = a; a.onended = () => setCur(null);
    void a.play().then(() => setCur(v.id)).catch((e: Error) => {
      setCur(null);
      // Bấm sang giọng khác khi bản này còn đang tải: không phải lỗi.
      if (e.name !== "AbortError") say("Không phát được bản này");
    });
  };
  return [cur, toggle] as const;
}

/** Bộ chọn giọng: “Giọng của tôi” là giọng trong tài khoản ElevenLabs dùng được với gói; “Thư viện” là thư viện cộng đồng
 *  (chỉ hiện khi gói dùng được giọng Thư viện qua API — gói Free thì không). */
export function VoicePicker({ value, onPick, onClose, say }: { value?: string; onPick: (v: Voice) => void; onClose: () => void; say: (m: string) => void }) {
  const plan = usePlan();
  const mine = useMyVoices();
  const [tab, setTab] = useState<"mine" | "lib">("mine");
  const [q, setQ] = useState("");
  const [lang, setLang] = useState("");
  const [cat, setCat] = useState("");
  const [gender, setGender] = useState("");
  const [age, setAge] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({ cat: true, gender: true, age: false });
  const [filters, setFilters] = useState(false);
  const [lib, setLib] = useState<Voice[] | null>(null);
  const [busy, setBusy] = useState("");
  const [vid, setVid] = useState("");
  const [playing, toggle] = usePreview(say);
  const input = useRef<HTMLInputElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { input.current?.focus(); const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close.current(); } }; window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true); }, []);
  // Thư viện: lọc ở máy chủ ElevenLabs (gõ xong 350 ms mới tìm).
  useEffect(() => {
    if (tab !== "lib") return;
    let dead = false;
    setLib(null);
    const t = setTimeout(() => {
      const p = new URLSearchParams({ lib: "1", q, lang, gender, age, use: cat });
      api<{ voices: Voice[] }>(`voices?${p}`).then((j) => !dead && setLib(j.voices)).catch((e: Error) => { if (!dead) { setLib([]); say(e.message); } });
    }, 350);
    return () => { dead = true; clearTimeout(t); };
  }, [tab, q, lang, gender, age, cat]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => {
    if (tab === "lib") return lib;
    if (!mine) return null;
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    return mine.filter((v) => w.every((x) => `${v.name} ${v.desc} ${v.lang} ${v.accent} ${v.gender} ${v.age} ${v.use}`.toLowerCase().includes(x)) && (!lang || v.langCode.startsWith(lang))
      && (!gender || v.gender === GENDERS.find((g) => g[1] === gender)?.[0]) && (!age || v.age === AGES.find((g) => g[1] === age)?.[0]));
  }, [tab, lib, mine, q, lang, gender, age]);
  const nFilters = (cat ? 1 : 0) + (gender ? 1 : 0) + (age ? 1 : 0) + (lang ? 1 : 0);
  const reset = () => { setCat(""); setGender(""); setAge(""); setLang(""); };
  const pill = (label: string, active: boolean, flip: () => void, Icon?: (p: { size?: number }) => React.ReactNode) => (
    <button key={label} className={`sp-fpill ${active ? "on" : ""}`} aria-pressed={active} onClick={flip}>{Icon && <Icon size={13} />}{label}</button>
  );
  const sec = (k: string, title: string, body: React.ReactNode) => <Sec key={k} title={title} open={!!open[k]} onToggle={() => setOpen({ ...open, [k]: !open[k] })}>{body}</Sec>;
  const slots = plan?.voices;
  // Thêm giọng thư viện vào tài khoản (tốn một chỗ lưu giọng của gói) rồi chọn luôn.
  const add = async (v: Voice) => {
    setBusy(v.id);
    try {
      const j = await post<{ voiceId: string }>("voices/add", { owner: v.owner, id: v.id, name: v.name });
      await reloadVoices(true);
      onPick({ ...v, id: j.voiceId, mine: true }); say(`Đã thêm “${v.name}” vào Giọng của tôi`); onClose();
    } catch (e) { say((e as Error).message); } finally { setBusy(""); }
  };
  const applyVoiceId = async () => {
    const id = vid.trim();
    if (!/^[A-Za-z0-9]{16,40}$/.test(id)) { say("Voice ID không hợp lệ (16–40 ký tự chữ và số)"); return; }
    setBusy("id");
    try {
      const j = await api<{ voice: Voice }>(`voices?id=${encodeURIComponent(id)}`);
      onPick(j.voice); say(`Đã chọn giọng “${j.voice.name}”`); onClose();
    } catch (e) { say((e as Error).message); } finally { setBusy(""); }
  };
  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal sp-picker ${filters ? "show-f" : ""}`} role="dialog" aria-modal="true" aria-label="Chọn giọng">
        <aside className="sp-pf" aria-label="Bộ lọc">
          <div className="sp-pf-h"><b>Bộ lọc</b>{nFilters > 0 && <button className="sp-link" onClick={reset}>Xóa {nFilters} bộ lọc</button>}<button className="icon-btn sp-pf-x" onClick={() => setFilters(false)} aria-label="Đóng bộ lọc"><I.X size={16} /></button></div>
          <Select id="vp-lang" label="Ngôn ngữ" value={lang} options={LANGS.map(([c, n]) => [c, c ? n : "Tất cả ngôn ngữ"] as [string, string])} onChange={setLang} />
          {tab === "lib" && sec("cat", "Danh mục", <div className="sp-fpills">{CATEGORIES.map(([l, k]) => pill(l, cat === k, () => setCat(cat === k ? "" : k), CAT_ICON[k]))}</div>)}
          {sec("gender", "Giới tính", <div className="sp-fpills">{GENDERS.map(([l, k]) => pill(l, gender === k, () => setGender(gender === k ? "" : k)))}</div>)}
          {sec("age", "Độ tuổi", <div className="sp-fpills">{AGES.map(([l, k]) => pill(l, age === k, () => setAge(age === k ? "" : k)))}</div>)}
        </aside>
        <div className="sp-pm">
          <div className="sp-pm-h">
            {plan?.library && <Seg label="Nguồn giọng" value={tab} onChange={setTab} items={[{ k: "mine", label: "Giọng của tôi" }, { k: "lib", label: "Thư viện" }]} />}
            <label className="sp-search"><I.Search size={16} /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm giọng: tên, “ấm áp”, “kể chuyện”…" aria-label="Tìm giọng" /></label>
            <button className={`icon-btn sp-pf-t ${nFilters ? "on" : ""}`} onClick={() => setFilters(true)} aria-label="Bộ lọc"><I.Sliders size={18} />{nFilters > 0 && <i>{nFilters}</i>}</button>
            <button className="icon-btn" onClick={onClose} aria-label="Đóng"><I.X size={18} /></button>
          </div>
          <div className="sp-vlist" role="listbox" aria-label="Danh sách giọng">
            {list === null && <div className="sp-empty"><Spin /> Đang tải giọng từ ElevenLabs…</div>}
            {list?.length === 0 && <div className="sp-empty">{tab === "lib" ? "Không có giọng khớp. Thử bỏ bớt bộ lọc." : "Không có giọng khớp."}</div>}
            {list?.map((v) => (
              <div key={v.id} role="option" aria-selected={value === v.id} className={`sp-vrow ${value === v.id ? "is-sel" : ""} ${playing === v.id ? "playing" : ""}`}>
                <button className="sp-avbtn" aria-label={playing === v.id ? `Dừng nghe ${v.name}` : `Nghe thử ${v.name}`} onClick={() => toggle(v)} disabled={!v.preview}>
                  <VoiceAvatar v={v} size={34} playing={playing === v.id} /><span className="sp-avplay">{playing === v.id ? <I.M icon="Pause" size={12} /> : <I.M icon="Play" size={12} />}</span>
                </button>
                <div className="sp-vmeta"><b><span data-notr>{v.name}</span>{v.desc ? ` · ${tr(v.desc)}` : ""}</b><span>{v.mine ? CAT_LABEL[v.category] ?? v.category : [v.use, v.gender, v.age].filter(Boolean).join(" · ")}</span></div>
                <span className="sp-vlang"><span className="sp-flag">{flag(v.langCode)}</span>{v.lang || "Đa ngôn ngữ"}{v.accent && <em>{v.accent}</em>}</span>
                {!v.mine && <span className="sp-vnum" title="Lượt nhân bản"><I.User size={14} />{fmtNum(v.uses ?? 0)}</span>}
                <span className="sp-vact">
                  {v.mine
                    ? <button className="btn dark sp-use" onClick={() => { onPick(v); onClose(); }}>{value === v.id ? "Đang dùng" : "Dùng"}</button>
                    : v.added ? <span className="sp-muted">Đã thêm</span>
                    : <button className="btn dark sp-use" disabled={!!busy || (!!slots && slots.limit > 0 && slots.used >= slots.limit)} title={slots && slots.used >= slots.limit ? "Đã dùng hết chỗ lưu giọng của gói" : undefined} onClick={() => add(v)}>{busy === v.id ? <Spin /> : <I.Plus size={14} />}Thêm và dùng</button>}
                </span>
              </div>
            ))}
            {tab === "lib" && slots && slots.limit > 0 && <p className="sp-vnote">Đã dùng {slots.used}/{slots.limit} chỗ lưu giọng của gói {plan?.tierName}. Nghe thử miễn phí, không tốn credit.</p>}
          </div>
          {/* Dán Voice ID từ Thư viện: chỉ có ích khi gói dùng được giọng Thư viện qua API. */}
          {plan?.library && <div className="sp-vp-foot">
            <label htmlFor="sp-vid">Hoặc dán Voice ID từ ElevenLabs</label>
            <div className="sp-vid">
              <input id="sp-vid" value={vid} onChange={(e) => setVid(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void applyVoiceId(); }} placeholder="vd. JBFqnCBsd6RMkjVDRZzb" spellCheck={false} />
              <button className="btn dark" onClick={applyVoiceId} disabled={!vid.trim() || !!busy}>{busy === "id" ? <Spin /> : null}Dùng ID này</button>
            </div>
            <span className="sp-hint"><a href="https://elevenlabs.io/app/voice-library" target="_blank" rel="noreferrer">Mở Thư viện giọng ElevenLabs<I.External size={12} /></a> · chọn giọng, bấm “Copy voice ID”, dán vào đây.</span>
          </div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Khung chờ của một công cụ khi gói ElevenLabs còn đang đọc: khối giả đúng chỗ của thẻ công cụ, không để trang trống chỉ có vòng xoay. */
export function ToolWait() {
  return (
    <div className="sp-card sp-wait-tool" aria-busy="true">
      <span className="sr-only" role="status">Đang đọc gói ElevenLabs…</span>
      <span className="sk-blk sp-wait-l1" aria-hidden /><span className="sk-blk sp-wait-l2" aria-hidden /><span className="sk-blk sp-wait-box" aria-hidden />
    </div>
  );
}

/** Trạng thái khi chưa gắn ElevenLabs hoặc gói chưa có tính năng. */
export function NotReady({ admin }: { admin: boolean }) {
  const plan = usePlan();
  const failed = usePlanFailed();
  const app = useApp();
  if (!plan) return failed
    ? <div className="sp-card sp-detect"><span className="sp-tic big"><I.Speaker size={24} /></span><b>Chưa đọc được gói ElevenLabs</b><p>Kiểm tra kết nối mạng rồi thử lại.</p><button className="btn" onClick={() => { void refreshPlan(true); }}><I.Retry size={16} />Thử lại</button></div>
    : <ToolWait />;
  return (
    <>
      <div className="sp-card sp-detect">
        <span className="sp-tic big"><I.Speaker size={24} /></span>
        <b>{plan.connected ? "Gói ElevenLabs hiện tại chưa có tính năng này" : "Chưa kết nối ElevenLabs"}</b>
        <p>{plan.note ?? (plan.connected ? "Tính năng sẽ tự hiện khi gói được nâng." : admin ? "Thêm khóa API ElevenLabs ở Cài đặt → Providers để dùng giọng nói thật." : "Nhờ quản trị viên thêm khóa API ElevenLabs ở Cài đặt → Providers.")}</p>
        {!plan.connected && <p>Không có khóa vẫn dùng được: đọc to câu trả lời, nhập và trò chuyện bằng giọng nói trong khung chat đều chạy bằng giọng của trình duyệt. Tạo giọng, nhạc, lồng tiếng thì cần khóa.</p>}
        {!plan.connected && admin && <button className="btn" onClick={() => app.openSettings?.("Providers")}>
          <I.Gear size={16} />Mở Cài đặt → Providers</button>}
      </div>
      {!plan.connected && <BrowserVoice />}
    </>
  );
}
// Đọc thử một đoạn bằng giọng của trình duyệt khi chưa có ElevenLabs: chỉ nghe, không tải về được và không tốn credit.
function BrowserVoice() {
  const app = useApp();
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [rate] = usePref("vspeed", "Normal");
  useEffect(() => () => stopBrowserRead(), []);
  const go = () => {
    if (reading) { stopBrowserRead(); setReading(false); return; }
    const parts = toSpeech(text);
    if (!parts.length) return;
    setReading(true);
    readBrowser(parts, { lang: VI.test(text) ? "vi-VN" : "en-US", rate: VOICE_RATE[rate] ?? 1, onEnd: () => setReading(false), onFail: (m) => { setReading(false); app.say(m); }, onNote: app.say });
  };
  return (
    <div className="sp-card sp-bv">
      <div className="sp-card-h">Nghe bằng giọng của trình duyệt</div>
      <textarea className="sp-input ta" rows={4} value={text} aria-label="Văn bản cần đọc" onChange={(e) => setText(e.target.value)} placeholder="Dán một đoạn văn để nghe thử" />
      <div className="sp-gen"><span className="sp-muted">Chỉ nghe, không tải về được</span><button className="btn dark sp-go" style={{ marginLeft: "auto" }} disabled={!reading && !text.trim()} onClick={go}>{reading ? <I.Stop size={14} /> : <I.Play size={14} />}{reading ? "Dừng" : "Đọc"}</button></div>
    </div>
  );
}
export const has = on;
