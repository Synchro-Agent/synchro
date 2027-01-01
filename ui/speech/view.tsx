"use client";
// Mục Speech có ba trang: Công cụ (danh sách việc, và màn của từng việc), Đã tạo, Giọng. Công cụ nào hiện là do gói
// ElevenLabs quét được; gói cao hơn thì tự hiện thêm. Bố cục của một màn công cụ nằm ở Screen (shell.tsx).
import "../styles/speech.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SideToggle } from "../sidetoggle";
import { PhIcon } from "../phicon";
import { tf, tr, trc, useLangVer } from "../i18n";
import { useApp } from "../store";
import { normTool, type SpeechTool } from "../../shared/speech/data";
import { fmtDur, itemTitle, useMyVoices, usePlan, usePlanFailed, type Item,
  type Voice } from "./client";
import { NotConnected } from "./browserread";
import { CreditMenu, CreditNumber, leftOf, useUnseen } from "./credit";
import { Dropped } from "./dropped";
import { useFresh } from "./fresh";
import { useCatalog } from "./follow";
import { FrameCtx, type Frame } from "./frame";
import { Help } from "./help";
import { Created, tabOfKind } from "./history";
import { useLongJobs } from "./longjobs";
import { openMade } from "./made";
import { doorOf, give, setSub, useSubs, visit } from "./place";
import { useVoiceChoice } from "./myvoice";
import { player, useNow } from "./player";
import { In, MenuButton, Screen } from "./shell";
import { giveFile, sourceFile, takerFor } from "./source";
import { TABS, openTabs, pageOf, tabOf, type PageKey, type Tab } from "./tabs";
import { ToolList } from "./toollist";
import { AgentTool } from "./agent";
import { ChangerTool, IsolateTool } from "./audio";
import { BookTool } from "./book";
import { ChangesTool } from "./changes";
import { DictTool } from "./dict";
import { DubTool } from "./dub";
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

const PHONE = "(max-width: 760px)", WIDE = 1040;
const phoneWatch = (f: () => void) => {
  const m = matchMedia(PHONE);
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
};
const usePhone = () => useSyncExternalStore(phoneWatch, () => matchMedia(PHONE).matches, () => false);
const TEXT = /\.(txt|md|markdown|csv|srt|vtt)$/i, BOOK = /\.(epub|pdf|docx|html?)$/i;
/** Trang của quản trị viên: không có hàng ở danh sách, mở từ menu credit. */
const CHANGES: Tab = { k: "changes", group: "say", name: "Có gì mới", about: "", tool: "changes", icon: "sparkle" };
const PAGES: [PageKey, string][] = [["tools", "Công cụ"], ["made", "Đã tạo"], ["voices", "Giọng"]];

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
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false), [said, setSaid] = useState("");
  const tool = normTool(raw), sub = useSubs()[tool] ?? "", at = pageOf(tool);
  const tabs = useMemo(() => openTabs(plan, cat.more), [plan, cat]);
  // Gói không có công cụ này nữa thì vẫn giữ tên nó trên màn, kèm lời báo trong thẻ.
  const open = tool === "changes" ? CHANGES : tabOf(tabs, tool, sub);
  const tab = open ?? tabOf(TABS, tool, sub) ?? { k: tool === "more" ? `more:${sub}` : tool, group: "say" as const,
    name: "", about: "", tool, sub, icon: "sparkle" };
  const none = !!plan && !plan.connected, loading = !plan && !failed, list = tool === "home" || tool === "made";
  const off = !open && !list && tool !== "more" && !!plan?.connected;
  // Màn của một việc, có mũi tên về: khác với ba trang danh sách.
  const deep = !!file || (!list && tool !== "voices");
  // Mỗi màn nhớ tấm của riêng nó: sang màn khác là không còn tấm nào mở.
  const here = file ? "file" : tab.k, [panel, setPanel] = useState({ at: "", k: "" });

  // Trò chuyện, đọc to trong chat cũng trừ credit, và ElevenLabs có thứ mới: hỏi lại lúc mở và khi trang mở lâu.
  useFresh();
  useEffect(() => { visit(tool, tab.sub); }, [tool, tab.sub]);
  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const o = new ResizeObserver(() => setWide(el.clientWidth >= WIDE));
    setWide(el.clientWidth >= WIDE);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const go = (t: SpeechTool, s?: string) => {
    // Tạo giọng mới luôn bắt đầu ở danh sách các cách, trừ khi nơi gọi chỉ đích danh một cách.
    const way = s ?? (t === "create" ? "" : undefined);
    if (way !== undefined) setSub(t, way);
    // Tấm của chỗ cũ không được chờ sẵn khi quay lại.
    setFile(null); setPanel({ at: "", k: "" }); setTool(t);
  };
  const enter = (t: Tab) => go(t.tool, t.sub);
  const toPage = (p: PageKey) => {
    if (p === "made") go("made");
    else if (p === "voices") go("voices");
    // Đang ở trong một công cụ mà bấm Công cụ là về danh sách; từ trang khác thì về đúng công cụ đang làm dở.
    else if (at === "tools") go("home");
    else { const d = doorOf(); go(d.tool, d.sub); }
  };
  const openItem = (it: Item) => {
    const t = tabOfKind(it.kind);
    // Công cụ mới của ElevenLabs không có mục cố định: nơi mở là mã công cụ ghi trong sản phẩm.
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
  const jobs = useLongJobs(here, (it) => {
    const text = tf(it.meta.status === "failed" ? "Không làm xong “{name}”" : "Đã xong “{name}”",
      { name: itemTitle(it) });
    say(text); setSaid(text);
  });
  const unseen = useUnseen(admin && !!plan?.connected);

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
    if (f.type.startsWith("audio/") || f.type.startsWith("video/")) { setFile(f); return; }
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
  const frame: Frame = {
    tab, phone, wide: wide && !phone, loading, say, announce: setSaid,
    help: none || off || file || list || tab === CHANGES ? null : <Help tab={tab} phone={phone} />,
    panel: panel.at === here ? panel.k : "", setPanel: (k) => setPanel({ at: here, k }),
    back: () => {
      if (file) setFile(null); else if (tool === "create" && sub) setSub("create", "");
      else go(tool === "create" ? "voices" : "home");
    },
    other: <Other tab={tab.k} />, open: openItem, use: setFile,
  };
  const p: ToolProps = { say, sub, setSub: (s) => setSub(tool, s), go, voice, setVoice, admin };
  const page = none ? <NotConnected admin={admin} /> : file ? <Dropped file={file} go={go} />
    : tool === "home" ? <ToolList tabs={tabs} onOpen={enter} />
      : tool === "made" ? <Created jobs={jobs} say={say} onOpen={openItem} onPick={() => go("home")} />
        : off ? <Screen page={<In><h2>Gói này chưa có công cụ này</h2>
          <p className="sx-lead">Nâng gói ở ElevenLabs thì công cụ tự hiện lại ở đây.</p></In>} />
          : <Tool key={tab.k} tab={tab} p={p} />;

  // ---- hàng trên ----
  const credit = { admin, unseen, say, onChanges: () => go("changes") };
  const pills = !none && <nav className="sx-pls" aria-label={trc("Trang", "Speech")}>
    {PAGES.map(([k, name]) => (
      <button key={k} type="button" className={`sx-pl ${k === at ? "on" : ""}`}
        aria-current={k === at ? "page" : undefined}
        onClick={() => toPage(k)}>{trc(name, "Speech")}{k === "made" && jobs.length > 0
          && <em className="num">{tf("{n} đang làm", { n: jobs.length })}</em>}</button>))}</nav>;
  return (
    <div className="sx sx-app" {...drag}>
      {!(phone && deep && !none) && <header className="sx-top">
        {lead}
        {!sideOpen && <SideToggle onClick={onSide} />}
        {!phone && pills}
        <span className="grow" />
        {!none && !loading && <MenuButton className={`sx-tb num ${leftOf(plan) === 0 ? "bad" : ""}`}
          width={300} pad label={trc("Credit còn lại", "Speech")} sheet={phone && trc("Credit còn lại", "Speech")}
          menu={(close) => <CreditMenu {...credit} onChanges={() => { close(); credit.onChanges(); }} />}>
          {plan && leftOf(plan) !== null ? <CreditNumber plan={plan} /> : <PhIcon ph="gauge" />}</MenuButton>}
        {workbar}
      </header>}
      {phone && !deep && pills}
      {notice}
      <div className="sx-room" ref={room}>
        <FrameCtx.Provider value={frame}>{page}</FrameCtx.Provider>
        {over && <div className="sx-over"><p>Thả vào đây</p><span>Âm thanh, video hoặc văn bản</span></div>}
      </div>
      <p className="sr-only" role="status" aria-live="polite" data-notr>{said}</p>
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
