"use client";
import "./styles/bugreport.css";

// Cài đặt → Báo lỗi (mọi tài khoản trừ chủ sở hữu): mô tả lỗi, ảnh chụp màn hình (kéo thả, dán, chọn tệp), thông tin
// kỹ thuật người dùng xem trước được, rồi danh sách báo lỗi đã gửi với trạng thái và trả lời của chủ sở hữu.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "./icons";
import { useApp } from "./store";
import { keepDraft, readDraft } from "./formdraft";
import { getLang, tf, tr, trc } from "./i18n";
import { apiFetch, statusText as httpText } from "./apierr";
import { pageBehind, recentErrors } from "./errorreport";
import { BUGS_CHANGED } from "./bugnav";
import { catText, Gallery, sevText, StatusPill, TechList, when } from "./bugview";
import { SettingsSkeleton } from "./skeleton";
import { Spinner } from "./spinner";
import { useSending } from "./sending";
import {
  BUG_CATEGORIES, BUG_LIMITS, BUG_SEVERITIES, IMAGES_VERIFY, type BugCategory, type BugReport, type BugSeverity,
  type BugTech,
} from "../shared/bugreport";

type ToggleT = (p: { on: boolean; set: (v: boolean) => void; label?: string }) => React.ReactNode;
type Pick = { id: string; file: File; url: string | null };
type Mine = { reports: BugReport[]; limits: { left: number; images?: boolean }; build: string };

const ACCEPT = "image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif";
const OK_TYPE = /^image\/(png|jpe?g|webp|heic|heif)$/i, OK_NAME = /\.(png|jpe?g|webp|heic|heif)$/i;
const MB = 1024 * 1024;
// Mã của ảnh đang chọn (khóa React, nút gỡ): bộ đếm thay cho crypto.randomUUID, vốn không có ở http ngoài localhost.
let pickSeq = 0;
const pasteKey = () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘V" : "Ctrl+V");

const browserOf = (ua: string) => {
  const m = /(Edg|OPR|Firefox|Chrome|CriOS|FxiOS)\/(\d+)/.exec(ua);
  if (m) return `${{ Edg: "Edge", OPR: "Opera", CriOS: "Chrome", FxiOS: "Firefox" }[m[1]] ?? m[1]} ${m[2]}`;
  const s = /Version\/(\d+(?:\.\d+)?).*Safari/.exec(ua);
  return s ? `Safari ${s[1]}` : ua.slice(0, 80);
};
const osOf = (ua: string) => /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android"
  : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";

/** Đúng những gì sẽ gửi kèm khi bật "Đính kèm thông tin kỹ thuật". Không có nội dung chat, không có tệp. */
function techNow(withChat: boolean, build: string): BugTech {
  const ua = navigator.userAgent, h = pageBehind.hash;
  const desk = (window as { synchroDesktop?: { version?: string } }).synchroDesktop;
  const page = h.startsWith("#c=") ? "chat" : h.startsWith("#v=") ? h.slice(3).split("&")[0] : "home";
  const t: BugTech = {
    page, browser: browserOf(ua), os: osOf(ua), theme: document.documentElement.dataset.theme ?? "", lang: getLang(),
    screen: `${screen.width}×${screen.height} @${Math.round(devicePixelRatio * 100) / 100}x`,
    viewport: `${innerWidth}×${innerHeight}`, time: new Date().toISOString(),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  if (desk?.version) t.desktop = desk.version;
  if (withChat && h.startsWith("#c=")) t.chat = `${location.origin}/${h}`;
  if (recentErrors.length) t.errors = recentErrors.slice(-5);
  if (build) t.build = build;
  return t;
}

export function ReportBug({ Toggle }: { Toggle: ToggleT }) {
  const app = useApp();
  const [mine, setMine] = useState<Mine | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await apiFetch("/api/bug-reports", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || httpText(r.status));
      setMine(j as Mine); setLoadErr("");
    } catch (e) { setLoadErr((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const [done, setDone] = useState<BugReport | null>(null);
  if (!mine && !loadErr) return <SettingsSkeleton />;
  return (
    <div className="br">
      <p className="br-intro">Gặp lỗi khi dùng Synchro? Kể lại chuyện gì đã xảy ra và đính kèm ảnh chụp màn hình.
        Báo lỗi được gửi thẳng tới chủ Synchro; trả lời sẽ hiện ở danh sách bên dưới.</p>
      {loadErr && <p className="br-err" role="alert">{tr(loadErr)} <button type="button" className="lnk"
        onClick={() => void load()}>Thử lại</button></p>}
      {done
        ? <div className="br-done" role="status">
            <span className="br-done-ic"><I.CheckCircle size={22} /></span>
            <div>
              <b>Đã gửi báo lỗi. Cảm ơn bạn!</b>
              <p>Chủ Synchro sẽ xem sớm. Trạng thái và trả lời hiện ở mục Báo cáo đã gửi bên dưới.</p>
              <button type="button" className="btn" onClick={() => setDone(null)}>Gửi báo lỗi khác</button>
            </div>
          </div>
        : mine && <BugForm Toggle={Toggle} left={mine.limits.left} build={mine.build}
            images={mine.limits.images !== false} say={app.say}
            onSent={(r, left) => {
              setDone(r);
              setMine((m) => (m ? { ...m, reports: [r, ...m.reports], limits: { left } } : m));
              app.say(tr("Đã gửi báo lỗi"));
            }} />}
      {mine && <Sent reports={mine.reports} onSeen={(id) => setMine((m) => (m ? {
        ...m, reports: m.reports.map((x) => (x.id === id ? { ...x, replyNew: false } : x)) } : m))} />}
    </div>
  );
}

type Box = { top: number; left: number; width: number; height: number };
/** Mẫu báo lỗi đang viết dở. shots: số ảnh đã đính kèm; ảnh không giữ được, chỉ để nhắc đính kèm lại. */
type Kept = { title: string; body: string; steps: string; expected: string; cat: BugCategory | null;
  sev: BugSeverity; tech: boolean; withChat: boolean; shots: number };
const KEEP = "bug";
const LOST = "Synchro đã giữ phần chữ bạn viết dở. Ảnh thì không giữ được, hãy đính kèm lại.";

function BugForm({ Toggle, left, build, images, say, onSent }: { Toggle: ToggleT; left: number; build: string;
  images: boolean; say: (m: string) => void; onSent: (r: BugReport, left: number) => void }) {
  const id = useId();
  // Rời mục để xem lại chỗ đang lỗi rồi quay về thì mẫu còn nguyên (ui/formdraft.ts).
  const [kept] = useState(() => readDraft<Kept>(KEEP));
  const [title, setTitle] = useState(kept?.title ?? ""), [body, setBody] = useState(kept?.body ?? "");
  const [steps, setSteps] = useState(kept?.steps ?? ""), [expected, setExpected] = useState(kept?.expected ?? "");
  const [cat, setCat] = useState<BugCategory | null>(kept?.cat ?? null);
  const [sev, setSev] = useState<BugSeverity>(kept?.sev ?? "minor");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [tech, setTech] = useState(kept?.tech ?? true), [withChat, setWithChat] = useState(kept?.withChat ?? false);
  const [peek, setPeek] = useState(false);
  // drag: vùng phủ "Thả ảnh để đính kèm" trên cả phần thân Cài đặt (đo lúc ảnh bắt đầu được kéo vào cửa sổ).
  const [drag, setDrag] = useState<Box | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const sending = useSending("form");
  // lost: số ảnh của lần trước chưa đính kèm lại, còn nhắc cho tới khi có ảnh mới.
  const [lost, setLost] = useState(kept?.shots ?? 0);
  const [note, setNote] = useState(lost ? tr(LOST) : "");
  const inp = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null), dropRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const picksRef = useRef(picks);
  picksRef.current = picks;
  useEffect(() => {
    const some = [title, body, steps, expected].some((x) => x.trim()) || cat || picks.length || lost;
    keepDraft(KEEP, some ? { title, body, steps, expected, cat, sev, tech, withChat, shots: picks.length || lost }
      : null);
  }, [title, body, steps, expected, cat, sev, tech, withChat, picks.length, lost]);
  // Ảnh xem trước dùng URL tạm của trình duyệt: bỏ khi gỡ ảnh và khi rời mục.
  useEffect(() => () => picksRef.current.forEach((p) => p.url && URL.revokeObjectURL(p.url)), []);

  /** Thêm ảnh; from: "drop" / "paste" thì báo một dòng và cuộn tới ô ảnh (người dùng có thể đang ở chỗ khác của
   *  mẫu, không thấy ảnh vừa thêm, sẽ dán lại thành ảnh trùng). */
  const add = useCallback((files: File[], from?: "drop" | "paste") => {
    const bad: string[] = [], big: string[] = [];
    const ok = files.filter((f) => {
      if (!OK_TYPE.test(f.type) && !OK_NAME.test(f.name)) { bad.push(f.name || "?"); return false; }
      if (f.size > BUG_LIMITS.maxImageBytes) { big.push(f.name || "?"); return false; }
      return true;
    });
    const room = BUG_LIMITS.maxImages - picksRef.current.length;
    const take = ok.slice(0, Math.max(0, room));
    const msgs = [
      bad.length ? tf("Chỉ nhận ảnh PNG, JPG, WebP hoặc HEIC: bỏ qua {names}.", { names: bad.join(", ") }) : "",
      big.length ? tf("Ảnh lớn hơn 100 MB: bỏ qua {names}.", { names: big.join(", ") }) : "",
      ok.length > take.length ? tr("Tối đa 6 ảnh mỗi báo lỗi.") : "",
    ].filter(Boolean);
    setNote(msgs.join(" "));
    // Kéo / dán từ chỗ khác của mẫu: đưa ô ảnh (cùng lời báo ảnh bị bỏ qua nằm dưới nó) vào tầm nhìn.
    if (from && (take.length || msgs.length)) {
      requestAnimationFrame(() => dropRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    }
    if (!take.length) return;
    setLost(0);
    // HEIC: Chrome / Edge không vẽ được nên không tạo ảnh xem trước, ô hiện tên tệp.
    const heic = (f: File) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);
    setPicks((p) => [...p, ...take.map((file) => ({ id: String(++pickSeq), file,
      url: heic(file) ? null : URL.createObjectURL(file) }))]);
    if (from) say(tf("Đã thêm {n} ảnh", { n: take.length }));
  }, [say]);
  const remove = (pid: string) => setPicks((p) => p.filter((x) => {
    if (x.id === pid && x.url) URL.revokeObjectURL(x.url);
    return x.id !== pid;
  }));

  // Kéo thả và dán ảnh ở bất kỳ đâu khi mục này đang mở. Bắt ở pha capture của window để ô kéo thả tệp vào chat
  // (homehooks.ts useDragDrop) không nhận nhầm tệp vào đoạn chat đang mở phía sau Cài đặt.
  useEffect(() => {
    let n = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!n++) {
        const r = (formRef.current?.closest(".s-body") ?? formRef.current)?.getBoundingClientRect();
        if (r) setDrag({ top: r.top, left: r.left, width: r.width, height: r.height });
      }
    };
    const leave = (e: DragEvent) => {
      if (!files(e)) return;
      e.stopImmediatePropagation(); n = Math.max(0, n - 1); if (!n) setDrag(null);
    };
    const over = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); e.stopImmediatePropagation(); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); e.stopImmediatePropagation(); n = 0; setDrag(null);
      if (!images) { setNote(tr(IMAGES_VERIFY)); return; }
      add(Array.from(e.dataTransfer?.files ?? []), "drop");
    };
    const paste = (e: ClipboardEvent) => {
      // Dán chữ vào ô nhập (bản chép từ Word / Excel có kèm ảnh minh họa): giữ chữ, không lấy ảnh.
      const t = e.target as HTMLElement | null;
      if (t?.matches?.("input,textarea") && e.clipboardData?.types.includes("text/plain")) return;
      const fl = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (!fl.length) return;
      e.preventDefault();
      if (!images) { setNote(tr(IMAGES_VERIFY)); return; }
      add(fl, "paste");
    };
    window.addEventListener("dragenter", enter, true); window.addEventListener("dragleave", leave, true);
    window.addEventListener("dragover", over, true); window.addEventListener("drop", drop, true);
    window.addEventListener("paste", paste, true);
    return () => {
      window.removeEventListener("dragenter", enter, true); window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("dragover", over, true); window.removeEventListener("drop", drop, true);
      window.removeEventListener("paste", paste, true);
    };
  }, [add, images]);

  const preview = tech ? techNow(withChat, build) : null;
  const submit = async () => {
    if (!body.trim()) { setErr(tr("Hãy mô tả lỗi bạn gặp.")); bodyRef.current?.focus(); return; }
    setBusy(true); setErr("");
    const fd = new FormData();
    fd.set("data", JSON.stringify({ title, body, steps, expected, category: cat ?? "other", severity: sev,
      tech: tech ? techNow(withChat, build) : null }));
    for (const p of picks) fd.append("images", p.file, p.file.name);
    try {
      const { stageForm } = await import("./chunkup");
      const r = await apiFetch("/api/bug-reports", { method: "POST", body: await stageForm(fd, null) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || httpText(r.status));
      picks.forEach((p) => p.url && URL.revokeObjectURL(p.url));
      keepDraft(KEEP, null);
      window.dispatchEvent(new Event(BUGS_CHANGED));
      onSent(j.report as BugReport, Number(j.left) || 0);
    } catch (e) {
      setErr(tr((e as Error).message));
    } finally { setBusy(false); }
  };

  const out = left <= 0;
  return (
    <form ref={formRef} className="br-form" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      {drag && createPortal(
        <div className="br-dropov" style={drag} aria-hidden>
          <div className="br-dropov-in">
            <I.Image size={24} />
            <b>{!images ? tr(IMAGES_VERIFY) : picks.length >= BUG_LIMITS.maxImages ? tr("Tối đa 6 ảnh mỗi báo lỗi.")
              : tr("Thả ảnh để đính kèm")}</b>
            {images && <span>{tf("{n}/{max} ảnh", { n: picks.length, max: BUG_LIMITS.maxImages })}</span>}
          </div>
        </div>, document.body)}
      <label className="br-l" htmlFor={`${id}-t`}>Tiêu đề ngắn <span className="br-opt">(không bắt buộc)</span></label>
      <input id={`${id}-t`} className="field br-in" value={title} maxLength={BUG_LIMITS.titleMax}
        placeholder={tr("Ví dụ: Nút Gửi không phản hồi")} onChange={(e) => setTitle(e.target.value)} />

      <label className="br-l" htmlFor={`${id}-b`}>Chuyện gì đã xảy ra?{" "}
        <span className="br-req" aria-hidden>*</span></label>
      <textarea id={`${id}-b`} ref={bodyRef} className="textarea br-ta" required aria-required value={body}
        maxLength={BUG_LIMITS.bodyMax} rows={4} aria-invalid={!!err && !body.trim()}
        placeholder={tr("Bạn đang làm gì, Synchro đã làm gì khác với bình thường…")}
        onChange={(e) => setBody(e.target.value)} />

      <div className="br-shots">
        <div className="br-l">Ảnh chụp màn hình{" "}
          {images && <span className="br-opt">{`${picks.length}/${BUG_LIMITS.maxImages}`}</span>}</div>
        {images ? <>
          <div ref={dropRef} className={`br-drop ${drag ? "on" : ""} ${picks.length ? "has" : ""}`}>
            {picks.length > 0 && (
              <ul className="br-picks">
                {picks.map((p) => (
                  <li key={p.id} className="br-pick">
                    {p.url ? <img src={p.url} alt="" /> : <span className="br-pick-f"><I.Image size={20} /></span>}
                    <span className="br-pick-n" data-notr title={p.file.name}>{p.file.name}</span>
                    <button type="button" className="br-pick-x" onClick={() => remove(p.id)}
                      aria-label={tf("Gỡ ảnh {name}", { name: p.file.name })}><I.X size={12} /></button>
                  </li>
                ))}
              </ul>
            )}
            {picks.length < BUG_LIMITS.maxImages && (
              <div className="br-drop-in">
                <I.Image size={20} />
                <span>{tf("Kéo ảnh vào đây, dán bằng {key} hoặc", { key: pasteKey() })}</span>
                <button type="button" className="btn sm" onClick={() => inp.current?.click()}>Chọn ảnh</button>
              </div>
            )}
            <input ref={inp} type="file" accept={ACCEPT} multiple hidden aria-label={tr("Chọn ảnh")}
              onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; add(f); }} />
          </div>
          <p className="br-hint">
            {tf("PNG, JPG, WebP hoặc HEIC, mỗi ảnh tới {mb} MB.", { mb: BUG_LIMITS.maxImageBytes / MB })}{" "}
            {tr("Máy chủ xóa thông tin vị trí và thiết bị trong ảnh trước khi lưu.")}
            {picks.length > 0 && ` ${tr("Rời mục này thì phần chữ được giữ, ảnh phải đính kèm lại.")}`}</p>
        </> : <p className="br-hint br-noimg"><I.InfoCircle size={16} />{tr(IMAGES_VERIFY)}</p>}
        {note && <p className="br-note" role="status">{note}</p>}
      </div>

      <div className="br-two">
        <div>
          <div className="br-l" id={`${id}-c`}>{trc("Loại lỗi", "báo lỗi")}</div>
          <div className="br-chips" role="radiogroup" aria-labelledby={`${id}-c`}>
            {BUG_CATEGORIES.map((c) => <button key={c} type="button" role="radio" aria-checked={cat === c}
              className={cat === c ? "on" : ""} onClick={() => setCat(cat === c ? null : c)}>{catText(c)}</button>)}
          </div>
        </div>
        <div>
          <div className="br-l" id={`${id}-s`}>{trc("Mức độ", "báo lỗi")}</div>
          <div className="br-chips" role="radiogroup" aria-labelledby={`${id}-s`}>
            {BUG_SEVERITIES.map((s) => <button key={s} type="button" role="radio" aria-checked={sev === s}
              className={`sev-${s} ${sev === s ? "on" : ""}`} onClick={() => setSev(s)}>{sevText(s)}</button>)}
          </div>
        </div>
      </div>

      <label className="br-l" htmlFor={`${id}-st`}>Các bước để gặp lại lỗi{" "}
        <span className="br-opt">(không bắt buộc)</span></label>
      <textarea id={`${id}-st`} className="textarea br-ta sm" value={steps} maxLength={BUG_LIMITS.stepsMax} rows={3}
        placeholder={tr("1. Mở một đoạn chat\n2. Bấm…\n3. …")} onChange={(e) => setSteps(e.target.value)} />

      <label className="br-l" htmlFor={`${id}-ex`}>Bạn mong đợi điều gì?{" "}
        <span className="br-opt">(không bắt buộc)</span></label>
      <textarea id={`${id}-ex`} className="textarea br-ta sm" value={expected} maxLength={BUG_LIMITS.expectedMax}
        rows={2}
        onChange={(e) => setExpected(e.target.value)} />

      <div className="br-techbox">
        <div className="row br-row">
          <div><div className="t">Đính kèm thông tin kỹ thuật</div>
            <div className="d">Trang đang mở, trình duyệt, hệ điều hành, cỡ màn hình, giờ và lỗi trình duyệt vừa gặp.
              Không gửi nội dung chat hay tệp.</div></div>
          <Toggle on={tech} set={setTech} label={tr("Đính kèm thông tin kỹ thuật")} />
        </div>
        {tech && pageBehind.hash.startsWith("#c=") && (
          <div className="row br-row">
            <div><div className="t">Kèm liên kết đoạn chat đang mở</div>
              <div className="d">Chỉ gửi liên kết để tìm đúng lượt trả lời trong nhật ký máy chủ, không gửi nội dung
                đoạn chat.</div></div>
            <Toggle on={withChat} set={setWithChat} label={tr("Kèm liên kết đoạn chat đang mở")} />
          </div>
        )}
        {preview && (
          <>
            <button type="button" className="br-peek" aria-expanded={peek} onClick={() => setPeek(!peek)}>
              <I.ChevronR size={14} />{peek ? "Ẩn thông tin sẽ gửi" : "Xem thông tin sẽ gửi"}</button>
            {peek && <TechList t={preview} />}
          </>
        )}
      </div>

      {err && <p className="br-err" role="alert">{err}</p>}
      <div className="br-foot">
        <button type="submit" className="btn dark" disabled={busy || out}>
          {busy ? <><Spinner className="br-spin" />{sending || "Đang gửi…"}</> : "Gửi báo lỗi"}</button>
        <span className="br-left">{out ? tr("Bạn đã gửi đủ 10 báo lỗi trong 24 giờ qua. Hãy thử lại sau.")
          : tf("Còn {n} lần gửi trong 24 giờ", { n: left })}</span>
      </div>
    </form>
  );
}

function Sent({ reports, onSeen }: { reports: BugReport[]; onSeen: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const seen = (r: BugReport) => {
    if (!r.replyNew) return;
    onSeen(r.id);
    void apiFetch(`/api/bug-reports/${r.id}`, { method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ seen: true }) })
      .then(() => window.dispatchEvent(new Event(BUGS_CHANGED)))
      // Chỉ là dấu "đã đọc": không ghi được thì lần mở sau vẫn hiện Mới, không ảnh hưởng nội dung.
      .catch((e) => console.warn("[bug-reports] đánh dấu đã đọc", e));
  };
  return (
    <section className="br-sent" aria-labelledby="br-sent-h">
      <h3 className="sec" id="br-sent-h">Báo cáo đã gửi</h3>
      {!reports.length && <p className="br-empty">Bạn chưa gửi báo lỗi nào.</p>}
      <ul className="br-list">
        {reports.map((r) => {
          const on = open === r.id;
          return (
            <li key={r.id} className={`br-item ${on ? "open" : ""}`}>
              <button type="button" className="br-item-h" aria-expanded={on}
                onClick={() => { setOpen(on ? null : r.id); if (!on) seen(r); }}>
                <span className="br-item-t" data-notr>{r.title}</span>
                {r.replyNew && <span className="br-new">Có trả lời</span>}
                <StatusPill s={r.status} />
                <span className="br-item-m">{when(r.createdAt)} · {catText(r.category)}
                  {r.images.length ? ` · ${tf("{n} ảnh", { n: r.images.length })}` : ""}</span>
                <I.ChevronR size={14} />
              </button>
              {r.reply && !on && <p className="br-reply-peek" data-notr>{r.reply}</p>}
              {on && (
                <div className="br-item-b">
                  <p className="br-body" data-notr>{r.body}</p>
                  {r.steps && <><div className="br-sub">Các bước để gặp lại lỗi</div>
                    <p className="br-body" data-notr>{r.steps}</p></>}
                  {r.expected && <><div className="br-sub">Điều bạn mong đợi</div>
                    <p className="br-body" data-notr>{r.expected}</p></>}
                  <Gallery images={r.images} small />
                  {r.reply
                    ? <div className="br-reply">
                        <div className="br-reply-h"><b>Trả lời từ Synchro</b>
                          {r.replyAt && <span>{when(r.replyAt)}</span>}</div>
                        <p data-notr>{r.reply}</p>
                      </div>
                    : <p className="br-wait">Chưa có trả lời.</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
