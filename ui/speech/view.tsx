"use client";
// Mục Speech: sáu việc ở hàng trên, các công cụ của việc đó ở hàng dưới, và công cụ đang mở. Công cụ nào hiện là do gói
// ElevenLabs quét được; gói cao hơn thì tự hiện thêm. Bố cục của từng công cụ nằm ở Screen (shell.tsx).
import "../styles/speech.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SideToggle } from "../sidetoggle";
import { PhIcon } from "../phicon";
import { tf, tr, trc, useLangVer } from "../i18n";
import { useApp } from "../store";
import { useStripActive } from "../strip";
import { Spinner } from "../spinner";
import { normTool, type SpeechTool } from "../../shared/speech/data";
import { fmtDur, itemTitle, useMyVoices, usePlan, usePlanFailed, type Item,
  type Voice } from "./client";
import { NotConnected } from "./browserread";
import { Line, Mark } from "./controls";
import { CreditMenu, CreditNumber, leftOf, useUnseen } from "./credit";
import { Dropped } from "./dropped";
import { useFresh } from "./fresh";
import { useCatalog } from "./follow";
import { FrameCtx, type Frame } from "./frame";
import { Help, nameOf } from "./help";
import { tabOfKind, useHistory } from "./history";
import { useLongJobs } from "./longjobs";
import { openMade } from "./made";
import { doorOf, give, setSub, useSubs, visit } from "./place";
import { useVoiceChoice } from "./myvoice";
import { player, useNow } from "./player";
import { In, MenuButton, MenuItem, Screen, Sheet } from "./shell";
import { giveFile, sourceFile, takerFor } from "./source";
import { JOBS, TABS, openTabs, split, tabOf, type JobKey, type Tab } from "./tabs";
import { AgentTool } from "./agent";
import { ChangerTool, IsolateTool } from "./audio";
import { BookTool } from "./book";
import { ChangesTool } from "./changes";
import { DictTool } from "./dict";
import { DubTool, dubPart } from "./dub";
import { MoreTool } from "./more";
import { NativeTool } from "./native";
import { PodcastTool } from "./podcast";
import { MusicTool, SfxTool } from "./sound";
import { STT } from "./stt";
import { TTS } from "./tts";
import { VoicesTool } from "./voices";

export type ToolProps = {
  say: (m: string) => void; sub: string; setSub: (s: string) => void; go: (t: SpeechTool, sub?: string) => void;
  voice: Voice | null; setVoice: (v: Voice) => void; admin: boolean;
};

const PHONE = "(max-width: 760px)", WIDE = 860;
const phoneWatch = (f: () => void) => {
  const m = matchMedia(PHONE);
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
};
const usePhone = () => useSyncExternalStore(phoneWatch, () => matchMedia(PHONE).matches, () => false);
const TEXT = /\.(txt|md|markdown|csv|srt|vtt)$/i, BOOK = /\.(epub|pdf|docx|html?)$/i;
/** Trang của quản trị viên: không thuộc việc nào, không có tab. */
const CHANGES: Tab = { k: "changes", job: "read", name: "Có gì mới", tool: "changes", icon: "sparkle" };

/**
 * workbar: thanh công cụ của trang (ui/workbar.tsx), đặt cuối hàng trên như ở mọi trang. lead: nút đứng đầu hàng trên
 * (Lùi / Tới của app khi toàn màn hình). notice: dải nhắc, giữa hàng trên và vùng làm việc.
 */
export function SpeechView({ say, tool: raw, setTool, sideOpen, onSide, workbar, lead, notice }: {
  say: (m: string) => void; tool: SpeechTool; setTool: (t: SpeechTool) => void; sideOpen: boolean;
  onSide: () => void; workbar?: React.ReactNode; lead?: React.ReactNode; notice?: React.ReactNode;
}) {
  useLangVer();
  const admin = !!useApp().me?.isAdmin, plan = usePlan(), failed = usePlanFailed(), cat = useCatalog();
  const phone = usePhone(), room = useRef<HTMLDivElement>(null), [wide, setWide] = useState(true);
  const mine = useMyVoices(), [voice, setVoice] = useVoiceChoice(mine);
  const [aside, setAside] = useState<"hist" | "help" | "jobs" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false), [said, setSaid] = useState("");
  const known = normTool(raw), tool = known === "home" ? "tts" : known, sub = useSubs()[tool] ?? "";
  const tabs = useMemo(() => openTabs(plan, cat.more), [plan, cat]);
  // Gói không có công cụ này nữa thì vẫn giữ tên nó trên hàng, kèm lời báo ở trang.
  const open = tool === "changes" ? CHANGES : tabOf(tabs, tool, sub);
  const tab = open ?? tabOf(TABS, tool, sub) ?? { k: `more:${sub}`, job: "edit" as JobKey, name: "", tool, sub,
    icon: "sparkle" };
  const off = !open && tool !== "more" && !!plan?.connected;
  const none = !!plan && !plan.connected, loading = !plan && !failed;

  // Trò chuyện, đọc to trong chat cũng trừ credit, và ElevenLabs có thứ mới: hỏi lại lúc mở và khi trang mở lâu.
  useFresh();
  useEffect(() => { if (raw !== tool) setTool(tool); }, [raw, tool, setTool]);
  useEffect(() => { if (open) visit(open); }, [open]);
  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const o = new ResizeObserver(() => setWide(el.clientWidth >= WIDE));
    setWide(el.clientWidth >= WIDE);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const go = (t: SpeechTool, s?: string) => { if (s) setSub(t, s); setFile(null); setTool(t); };
  const enter = (t: Tab) => { setAside(null); go(t.tool, t.sub); };
  const openItem = (it: Item) => {
    const t = tabOfKind(it.kind);
    if (!wide) setAside(null);
    // Công cụ mới của ElevenLabs không có tab cố định: nơi mở là mã công cụ ghi trong sản phẩm.
    if (it.kind === "more") {
      const id = String(it.meta.tool);
      give(`more:${id}`, { item: it }); go("more", id);
      return;
    }
    if (!t) return;
    openMade(t.k, it);
    give(t.k, { item: it });
    go(t.tool, it.kind === "dialogue" ? "dialogue" : t.sub ?? "single");
  };
  const hist = useHistory({ on: aside === "hist", sheet: phone || !wide, tab, say, onOpen: openItem });
  const jobs = useLongJobs(tab.k, (it) => {
    const text = tf(it.meta.status === "failed" ? "Không làm xong “{name}”" : "Đã xong “{name}”",
      { name: itemTitle(it) });
    say(text); setSaid(text);
  });
  const unseen = useUnseen(admin && !!plan?.connected);
  const strip = useStripActive<HTMLDivElement>(`${tab.k}:${tabs.length}:${phone}`);

  // ---- hàng tên công cụ ----
  const here = tabs.filter((t) => t.job === tab.job), { head, rest } = split(here, tab.k, phone);
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], i = head.findIndex((t) => t.k === tab.k);
    if (!d || i < 0) return;
    e.preventDefault();
    const n = (i + d + head.length) % head.length;
    enter(head[n]);
    (e.currentTarget.children[n] as HTMLElement).focus();
  };
  const row = tab === CHANGES ? null : (
    <div ref={strip} className={phone ? "sx-tabl hstrip" : "sx-tabl"} role="tablist"
      aria-label={nameOf(JOBS.find((j) => j.k === tab.job)!)} tabIndex={-1} onKeyDown={keys}>
      {head.map((t) => <button key={t.k} type="button" role="tab" aria-selected={t.k === tab.k && !file}
        tabIndex={t.k === tab.k ? 0 : -1} className={`sx-tab ${t.k === tab.k && !file ? "on" : ""}`}
        data-notr={t.tool === "more" || undefined} onClick={() => enter(t)}>
        {nameOf(t)}{t.k !== tab.k && <Mark of={{ isNew: t.isNew }} dot />}</button>)}
      {rest.length > 0 && <MenuButton className="sx-tab" width={300} label={trc("Thêm", "Speech")} menu={(close) =>
        rest.map((t) => <MenuItem key={t.k} onClick={() => { close(); enter(t); }}
          label={<><span data-notr={t.tool === "more" || undefined}>{nameOf(t)}</span>
            <Mark of={{ isNew: t.isNew }} /></>}
          hint={<span data-notr>{cat.more.find((m) => m.id === t.sub)?.desc}</span>} />)}>
        {trc("Thêm", "Speech")}<Mark of={{ isNew: rest.some((t) => t.isNew) }} dot /></MenuButton>}
    </div>
  );

  // ---- thả tệp ----
  const files = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  // Chặn ở đây: cả trang cũng nhận tệp thả, nhưng là để đính vào tin nhắn đang soạn.
  const drag = {
    onDragEnter: (e: React.DragEvent) => { if (files(e)) { e.preventDefault(); e.stopPropagation(); setOver(true); } },
    onDragOver: (e: React.DragEvent) => { if (files(e)) { e.preventDefault(); e.stopPropagation(); } },
    onDragLeave: (e: React.DragEvent) => {
      if (!files(e)) return;
      e.stopPropagation();
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); e.stopPropagation();
      setOver(false);
      const f = e.dataTransfer.files[0];
      if (f) drop(f);
    },
  };
  const drop = (f: File) => {
    const t = takerFor(f);
    if (t) { setFile(null); giveFile(t, f, say); return; }
    if (f.type.startsWith("audio/") || f.type.startsWith("video/")) { setAside(null); setFile(f); return; }
    if (TEXT.test(f.name)) {
      f.text().then((text) => { give("tts", { text }); go("tts", "single"); },
        (e: Error) => {
          console.warn("[speech] không đọc được tệp chữ:", e.message);
          say(tr("Không đọc được tệp này. Thử lại."));
        });
      return;
    }
    if (BOOK.test(f.name) && tabs.some((x) => x.k === "book")) { sourceFile.set(f); go("studio", "book"); return; }
    say(tf("Speech không đọc được “{name}”.", { name: f.name }));
  };

  // ---- vùng làm việc ----
  const help = <Help tab={tab} phone={phone} sheet={phone || !wide} onClose={() => setAside(null)} />;
  const frame: Frame = {
    tab, phone, wide: wide && !phone, loading, say, announce: setSaid, tabs: row,
    aside: !wide || phone ? null : aside === "hist" ? { body: hist.body, act: hist.act }
      : aside === "help" ? { body: help } : null,
    help: tab === CHANGES || none ? null : <button type="button" className={`sx-ib ${aside === "help" ? "on" : ""}`}
      title="Cách dùng" aria-label="Cách dùng"
      aria-pressed={aside === "help"} onClick={() => setAside(aside === "help" ? null : "help")}>
        <PhIcon ph="question" /></button>,
    other: <Other tab={tab.k} />, open: openItem, all: () => setAside("hist"),
    use: (f) => { setAside(null); setFile(f); },
  };
  const p: ToolProps = { say, sub, setSub: (s) => setSub(tool, s), go, voice, setVoice,
    admin };
  const page = none ? <NotConnected admin={admin} /> : file ? <Dropped file={file} go={go} />
    : off ? <Screen page={<In><h1>Gói này chưa có công cụ này</h1>
      <p className="sx-lead">Nâng gói ở ElevenLabs thì công cụ tự hiện lại ở đây.</p></In>} />
      : <Tool key={tab.k} tab={tab} p={p} />;

  // ---- hàng trên ----
  const credit = { admin, unseen, say, onChanges: () => { setAside(null); go("changes"); } };
  const job = tab === CHANGES ? undefined : JOBS.find((j) => j.k === tab.job);
  const running = jobs.length > 0 && (
    <MenuButton className="sx-tb" width={320} label={tf("{n} việc đang chạy", { n: jobs.length })}
      menu={(close) => jobs.map((it) => <Running key={it.id} it={it} onClick={() => { close(); openItem(it); }} />)}>
      <Spinner className="sx-spin" /><span className="num">{jobs.length}
        <span className="lg">{" "}{trc("đang chạy", "Speech")}</span></span></MenuButton>
  );
  return (
    <div className="sx sx-app" {...drag}>
      <header className="sx-top">
        {lead}
        {!sideOpen && <SideToggle onClick={onSide} />}
        {phone ? <button type="button" className="sx-vb1" aria-haspopup="dialog" aria-expanded={aside === "jobs"}
          onClick={() => setAside("jobs")}>
          {job ? nameOf(job) : trc("Có gì mới", "Speech")}<PhIcon ph="caret-down" size={14} /></button>
          : <nav className="sx-verbs" aria-label={trc("Việc", "Speech")}>
            {JOBS.map((j) => {
              const door = doorOf(tabs, j.k);
              return door && <button key={j.k} type="button" className={j === job ? "on" : ""}
                aria-current={j === job ? "page" : undefined}
                onClick={() => { if (j !== job || file) enter(door); }}>
                  <PhIcon ph={j.icon} /><span>{nameOf(j)}</span></button>;
            })}</nav>}
        <span className="grow" />
        {running}
        {!none && <button type="button" className={`${phone ? "sx-ib" : "sx-tb"} ${aside === "hist" ? "on" : ""}`}
          aria-label={trc("Đã tạo", "Speech")}
          title={trc("Đã tạo", "Speech")} aria-pressed={aside === "hist"}
            onClick={() => setAside(aside === "hist" ? null : "hist")}>
          <PhIcon ph="clock-counter-clockwise" size={phone ? 20 : 18} />
            {!phone && <span className="lg">{trc("Đã tạo", "Speech")}</span>}</button>}
        {!phone && !none && !loading && <MenuButton className={`sx-tb num ${leftOf(plan) === 0 ? "bad" : ""}`}
          width={300} pad label={trc("Credit còn lại", "Speech")}
          menu={(close) => <CreditMenu {...credit} onChanges={() => { close(); credit.onChanges(); }} />}>
          {plan && leftOf(plan) !== null ? <CreditNumber plan={plan} /> : <PhIcon ph="gauge" />}</MenuButton>}
        {workbar}
      </header>
      {notice}
      <div className="sx-room" ref={room}>
        <FrameCtx.Provider value={frame}>{page}</FrameCtx.Provider>
        {over && <div className="sx-over"><p>Thả vào đây</p><span>Âm thanh, video hoặc văn bản</span></div>}
      </div>
      <p className="sr-only" role="status" aria-live="polite" data-notr>{said}</p>
      {(phone || !wide) && aside === "hist" && <Sheet title={trc("Đã tạo", "Speech")} onClose={() => setAside(null)}
        right={hist.right} foot={hist.act}>
        {hist.body}</Sheet>}
      {(phone || !wide) && aside === "help" && <Sheet title={tr("Cách dùng")}
        onClose={() => setAside(null)}>{help}</Sheet>}
      {phone && aside === "jobs" && <Sheet title={trc("Việc", "Speech")} onClose={() => setAside(null)}>
        {JOBS.map((j) => {
          const l = tabs.filter((t) => t.job === j.k);
          return l.length > 0 && <div key={j.k} className="sx-vg">
            <PhIcon ph={j.icon} size={20} /><div><b>{nameOf(j)}</b>
            <p>{l.map((t) => <button key={t.k} type="button" className={t.k === tab.k ? "on" : ""}
              aria-current={t.k === tab.k ? "page" : undefined}
              data-notr={t.tool === "more" || undefined} onClick={() => enter(t)}>{nameOf(t)}
                <Mark of={{ isNew: t.isNew }} /></button>)}</p></div></div>;
        })}
        {!none && <><Line label="Cách dùng công cụ này" icon="caret-right" onClick={() => setAside("help")} />
          <div className="sx-cut" /><CreditMenu {...credit} /></>}
      </Sheet>}
    </div>
  );
}

function Tool({ tab, p }: { tab: Tab; p: ToolProps }) {
  switch (tab.tool) {
    case "changer": return <ChangerTool {...p} />;
    case "agent": return <AgentTool {...p} />;
    case "voices": return <VoicesTool {...p} sub={tab.sub ?? ""} area="voices" />;
    case "create": return <VoicesTool {...p} area="create" />;
    case "stt": return <STT {...p} sub={tab.sub ?? ""} />;
    case "dub": return <DubTool {...p} />;
    case "music": return <MusicTool {...p} sub={tab.sub ?? ""} />;
    case "sfx": return <SfxTool {...p} />;
    case "isolate": return <IsolateTool {...p} />;
    case "dict": return <DictTool {...p} />;
    case "native": return <NativeTool {...p} />;
    case "studio": return tab.sub === "book" ? <BookTool {...p} /> : <PodcastTool {...p} />;
    case "more": return <MoreTool {...p} />;
    case "changes": return <ChangesTool {...p} />;
    default: return <TTS {...p} />;
  }
}

/** Tiếng của công cụ khác còn trong máy phát: một hàng để dừng hay tắt nó mà không phải quay lại. */
function Other({ tab }: { tab: string }) {
  const n = useNow();
  if (!n.src || !n.home || n.home === tab || n.home === "hear") return null;
  // Đã nghe hết thì không giữ chỗ trên trang của công cụ khác.
  if (!n.playing && n.dur && player.at(n.src) >= n.dur - 0.1) return null;
  return (
    <div className="sx-other">
      <button type="button" className="sx-play sm" aria-label={n.playing ? tr("Tạm dừng") : tr("Phát")}
        onClick={() => player.toggle(n.src)}>
        <PhIcon ph={n.playing ? "pause" : "play"} size={16} /></button>
      <span className="grow cut" data-notr>{n.title}</span><small className="num">{n.dur ? fmtDur(n.dur) : ""}</small>
      <button type="button" className="sx-ib" aria-label="Đóng" onClick={player.close}>
        <PhIcon ph="x" size={16} /></button>
    </div>
  );
}

const WORK: Record<string, string> = { dub: "Đang lồng tiếng", podcast: "Đang làm podcast", book: "Đang đọc sách",
  native: "Đang chuẩn bị bài đọc", more: "Công cụ mới đang chạy" };
function Running({ it, onClick }: { it: Item; onClick: () => void }) {
  const { part: guess, left } = dubPart(it, Date.now()), told = Number(it.meta.part), part = told > 0 ? told : guess;
  return (
    <button type="button" role="menuitem" className="sx-job" onClick={onClick}>
      <b className="cut" data-notr>{itemTitle(it)}</b><small className="num">
        {part === null ? "" : `${Math.round(part * 100)}%`}</small>
      <small className="cut">{WORK[it.kind]}</small><small>
        {left > 0 ? tf("khoảng {n} phút", { n: Math.max(1, Math.ceil(left / 60)) }) : ""}</small>
      {part !== null && <i className="sx-meter" style={{ "--p": part } as React.CSSProperties} />}
    </button>
  );
}
