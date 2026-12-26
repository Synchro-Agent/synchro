"use client";

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "./icons";
import { Avatar } from "./avatar";
import { getLang, locale, tf, tr, trc, trKey, useLangReady, useLangVer } from "./i18n";
import { resetClock } from "./resetfmt";
import { FileCard } from "./fileicon";
import { copySay } from "./copytext";
import { useFileMenu, saveDoc, fileContext } from "./filemenu";
import { addKeys, attachFiles, getStatus, abortFile, readyFiles, setAttachGate } from "./filestate";
import { resendVerify } from "./verify";
import { UPLOAD_ACCEPT } from "../shared/fileproc/types";
import { projectBrief, stripAppliedNotes, type Rejected } from "../shared/turnctx";
import { Boundary, Fade, Menu, Thinking } from "./ui";
import { chatError, GENERIC_ERR } from "../shared/chaterror";
import { draftOf, dropChatDrafts, heldElsewhere, keepFiles, keepText, keptFiles } from "./draft";
import { dropDrafts } from "./formdraft";
import { Lockup, Mark, Wordmark } from "./brand";
import { SideToggle } from "./sidetoggle";
import { BrandLogo, ModelLogo, ProviderLogo } from "./brands";
import { lazyView } from "./lazy";
import { deleteServerSession, flushAllNow, listServerSessions, patchServerSession, pushSession, resetCodePrefs, seedCodePrefs, useCodePrefs } from "./codesync";
import type { SpeechTool } from "../shared/speech/data";
import { aiVoiceNote, elSpeed, speakAI, type Speaking } from "./speak";
import { toSpeech, VI } from "./voiceflow";
import { ConnLoginWatcher } from "./connwatch";
import { readBrowser, stopBrowserRead } from "./browserspeak";
import { deltaSink } from "./deltasink";
import { growBox } from "./growbox";
import { applyEvent, QueueChips, type RunEv } from "./worklog";
import { addedOf, addSteer, deadWaits, dropWaits, failBare, holdLater, holdWait, keepQueue, movedOn, nextQueued,
  readQueue,
  runToJoin, steered, steersLater, strayTexts, unreadMeta, unreadSteers, withAdded, type ChatQueued } from "./runlife";
import type { SteerMeta, SteerWhy } from "../shared/steer";
import { authErrorText } from "../shared/autherrors";
import type { Scribe } from "./scribe";
import { openMic, releaseMics, takeMic } from "./mic";
import { dictate } from "./dictate";
import type { AuthUser, Providers } from "./auth";
import { VerifyBanner } from "./verifybanner";
import { OfflineBar } from "./offlinebar";
import { WorkBar, type PageTools } from "./workbar";
// Số đo hàng trên cùng của Synchro Desktop mà màn chờ cần ngay từ lần vẽ đầu (phần còn lại tải cùng phần riêng
// của app).
import "./styles/toprow.css";
import { cleanTags } from "./chattags";
import { TagChips, TagPicker } from "./tagsui";
import type { PaletteCmd, PaletteGo } from "./palette";
import { CHIP_LIMIT } from "./composerchips";
import { AttachStrip } from "./attachstrip";
import { adoptNewChip, designStyleFor, useDesignChip } from "./designchip";
import { ASK_EVENT } from "./askcard";
import { fit as fitFloat } from "./floatfit";
import { steerRun } from "./llm";
import { attachRun, callLLM, olderDigest, cancelRun, LLMError, setActiveEffort, setActiveModel, setApprover, type ApprovalCall, type ApprovalAnswer, type RunMeta, type LibUse, type Decision, buildSystemPrompt, extractMemory, getRelevantContext, HISTORY_LIMIT, MEMORY_EVERY_N_USER_MSGS, type LLMMsg } from "./llm";
import { useBrainSync } from "./brainsync";
import { countRender } from "./perfmark";
import { resetUi, sameFields, selectChatMeta, selectCurChat, selectNeedKey, useChatState, useChatStore, useChats, usePanelUi, useSideUi } from "./chatstore.client";
import type { ChatMeta } from "./chatstore.client";
import { useEvent } from "./useevent";
import { FLOATING, useClickAway } from "./clickaway";
import { useBackdrop, useBoot, useDragDrop, usePageSetup, useShortcuts } from "./homehooks";
import { motionHook } from "./motionhook";
import {
  desk, deskAfterTurn, deskRebind, deskSync, deskTurn, newDraftKey, useDesk, type FolderChip,
} from "./desktop/bridge";
import { slashQuery, useSlashKit, type SlashCmd } from "./desktop/slash";
import type { Composed } from "./desktop/compose";
import type { CodeItem, Say, View } from "./hometypes";
import { Sidebar, SpeechFold, useTagsAll, type SideActs } from "./Sidebar";
import {
  ChatThread, openLastProduct, stickToBottom, togglePanel, useLiveArtFollow, type BrwState, type ThreadActs,
} from "./Thread";


// Tên tạm khi vừa tạo đoạn chat (trước khi model đặt tên theo nội dung): theo sản phẩm / chủ đề của tin đầu, bỏ câu
// đóng vai ("Bạn là nhà thiết kế …"), ký hiệu Markdown và tham số công cụ (topicTitle); liên kết chỉ giữ tên miền.
const roughTitle = (t: string) => {
  const s = t.replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/g, "$1").replace(/[[\]]+/g, " ");
  return topicTitle(s) || t.slice(0, 40);
};
// Tin đầu chỉ là lời chào / quá ngắn: tên đặt lúc đầu chưa nói được gì, đặt lại khi đoạn chat đã rõ chủ đề (tin thứ ba).
const vagueMsg = (t: string) => t.trim().split(/\s+/).length <= 3 || /^(xin )?ch[àa]o|^(hi|hello|hey|alo|test)\b/i.test(t.trim());
// U6: mỗi mục có một địa chỉ #v=… để Back / liên kết / F5 mở đúng trang (đoạn chat vẫn dùng #c=, Cài đặt dùng #s=<tab>).
// "project" (chi tiết một dự án) là #v=projects&p=<mã>, danh sách là #v=projects. "new"/"chat" không có #v=.
const HASH_VIEW: Partial<Record<View, string>> = {
  projects: "projects", project: "projects", artifacts: "artifacts", autopilot: "autopilot", brain: "brain",
  code: "code", speech: "speech", customize: "skills",
};
// #v=inbox: địa chỉ cũ của Autopilot (trước đây là Hộp thư) trong dấu trang, email cũ: vẫn mở đúng trang, rồi địa chỉ
// tự đổi sang #v=autopilot.
// Synchro Code có không gian riêng (/code, ui/codespace/): mọi lối vào Code từ trang chat (bảng lệnh, địa chỉ #v=code
// cũ, Cài đặt) chuyển hẳn sang trang đó.
const toCode = (id?: number | null) => location.assign(id ? `/code#s=${id}` : "/code");
/** Tính năng mà tài khoản phải được dùng thì mới mở được trang. */
const VIEW_NEEDS: Partial<Record<View, Feature>> = {
  code: "code", speech: "speech", customize: "skills", projects: "projects", project: "projects",
};
const VIEW_OF_HASH: Record<string, View> = {
  projects: "projects", artifacts: "artifacts", autopilot: "autopilot", inbox: "autopilot", brain: "brain",
  code: "code", speech: "speech", skills: "customize",
};
import { AppCtx, useApp, VOICE_LANG, VOICE_RATE, initials, readPref, reloadPrefs, resetPrefs, useLinger, usePref,
  type Chat, type Msg, type Project } from "./store";
import { IMAGE_PLANS, allowsModel, clampEffort, codeGroups, codeViewOnly, effortCap, effortsFor, isEffort,
  legacyModel, type Effort } from "../shared/catalog";
import { AUTO, fitModel, modelName, modelsSettled, refreshModels, seedModels, useModels } from "./models";
import type { BootData } from "../server/bootdata";
import { INBOX_CHANGED, seedInboxCount, useInboxCount, type Fresh } from "./inboxcount";
import { pageBehind } from "./errorreport";
import { useFitPlaceholder } from "./phfit";
import type { Feature, ProviderInfo } from "../shared/catalog";
import { adoptLegacyData, clearAccountData, ls, setUserScope, userScope } from "./userscope";
import { useChatSync, useSyncStatus } from "./chatsync";
import { chatsForExport, closeChats, hydrateAll, loadChats, needChats, wipeChats, writeJournal } from "./chatload";
import { callName, shortName, topicTitle } from "../shared/names";
import { codeSpaceName } from "./spacename";
import { loadCaps, seedCaps, useCaps } from "./capsclient";
import { hasArtifacts, splitArtifacts, type ArtBlock } from "../shared/artifacts";
import { BootSkeleton } from "./skeleton";
import { resolveArt, type ArtVersion } from "../shared/vfs";
import { criticKey, fixPatch, important, type CriticEntry, type Finding } from "../shared/critic";
import { chatHistory, continuable, mixExtra } from "./history";
import { saveArtifacts } from "./artifactcard";
import { GEN_IMG_EVENT } from "../shared/artgen";
import { UsageRing } from "./usagering";
import { cachedJson, clearJsonCache, fmtCount, HUB_DISCOVER, HUB_SEARCH, seedMeta, useStudios } from "./studios";
import type { CzTab } from "./pluginsui";
import { ConnLogo } from "./connlogo";
import type { ComposioInfo, Conn } from "./connectorsui";
// Dữ liệu connector cho menu + ở ô chat: Composio (connector chính) và connector người dùng tự thêm.
// err: lần tải danh sách hỏng (mạng, máy chủ lỗi) — khác với "chưa có connector nào"; menu hiện nút Thử lại thay vì báo trống.
type CxData = { connectors: Conn[]; composio?: ComposioInfo; err?: boolean };
import { wantsIntro } from "./introflag";
import { startWarmPing, warmChoice } from "./warmping";
import {
  decodeSettingsTab, hashStep, readViewHash, settingsHash, settingsRedirect, viewHash,
} from "./hashnav";
import { Spinner } from "./spinner";
import { toastBelow, useUnderMenu } from "./toastplace";

// Trang đầu chỉ tải phần chat; các mục khác, hộp thoại và màn hình đăng nhập tải khi cần (rê chuột vào mục thì tải trước).
const SpeechView = lazyView(() => import("./speech/view").then((m) => m.SpeechView));
// Bảng chọn phong cách và chip "Kiểu: …" (cả CSS) nạp khi mở bảng hoặc khi đoạn chat có chip, không nằm trong tải đầu.
const DesignStylePop = lazyView(() => import("./designstyleui").then((m) => m.DesignStylePop), null);
const DesignChipCard = lazyView(() => import("./designstyleui").then((m) => m.DesignChipCard), null);
const BrainWorkspace = lazyView(() => import("./brainui").then((m) => m.BrainWorkspace));
const AutopilotPage = lazyView(() => import("./tasksui").then((m) => m.AutopilotPage));
const CustomizePage = lazyView(() => import("./pluginsui").then((m) => m.CustomizePage));
const ConnectorsPanel = lazyView(() => import("./connectorsui").then((m) => m.ConnectorsPanel));
const ProjectsPage = lazyView(() => import("./projects").then((m) => m.ProjectsPage));
// Danh sách model trong menu con của từng hãng (đội hình theo bậc): chỉ cần khi mở bộ chọn model, nạp trước lúc mở.
// Bấm hãng trước khi tệp về kịp (mạng chậm): menu con có dòng đang tải, tệp về thì danh sách thay vào chỗ đó.
const ModelsLoading = () => <div className="mload" role="status"><Spinner className="art-spin sm" />
  <span>Đang tải danh sách model…</span></div>;
const ProviderSub = lazyView(() => import("./modellist").then((m) => m.ProviderSub), <ModelsLoading />);
// Mạng chậm: giữ sẵn chỗ cao bằng thanh (46px, efforttrack.css), không thì thanh về làm menu cao thêm, các hãng trượt đi
// dưới con trỏ và menu con đang mở đổi sang hãng khác.
const EffortTrack = lazyView(() => import("./efforttrack").then((m) => m.EffortTrack),
  <div style={{ height: 46 }} aria-hidden />);
// Hộp chia sẻ chỉ cần khi bấm Chia sẻ. Bàn trộn ngữ cảnh (cả bảng chọn, ước tính token) chỉ có khi đã mở một đoạn chat:
// cả hai nằm ngoài tải đầu của trang chủ, nếu không JS tải đầu vượt ngân sách 350 KB gzip (tools/budget.mjs). Trong
// lúc nạp, bàn trộn hiện đúng nút của nó lúc chưa có ước tính ("…"), nên ô soạn tin không xô lệch.
const ShareModal = lazyView(() => import("./shareui").then((m) => m.ShareModal), null);
const DockMixer = lazyView(() => import("./mixer").then((m) => m.DockMixer), () => <div className="cx-w">
  <button className="cx-pill" aria-label={tr("Bàn trộn ngữ cảnh")} data-tip={tr("Ngữ cảnh gửi cho model")}>
    <I.Gauge size={16} /><span data-notr>…</span></button></div>);
const ProjectPage = lazyView(() => import("./projects").then((m) => m.ProjectPage));
// Khung chờ đúng cỡ sân khấu Tạo mới (section.st-wait, synchro-ds.css): không có nó thì hàng lọc bên dưới hiện ngay
// dưới tiêu đề rồi tụt xuống chừng 430px khi sân khấu tải xong.
const Studio = lazyView(() => import("./studio").then((m) => m.Studio),
  <section className="st st-wait" aria-hidden="true" />);
// Hàng thư mục dưới ô soạn tin, mục của menu + và menu Plugins chỉ có trong Synchro Desktop: trình duyệt thường
// không tải mã và CSS của chúng; trong app thì tải sẵn ngay khi biết đang chạy trong desktop (useDesk), menu mở ra là
// có ngay.
const FolderBar = lazyView(() => import("./desktop/folderbar").then((m) => m.FolderBar), null);
const PluginMenu = lazyView(() => import("./desktop/pluginmenu").then((m) => m.PluginMenu), null);
const DeskPlusItems = lazyView(() => import("./desktop/plusmenu").then((m) => m.DeskPlusItems), null);
// Phần chỉ có trong Synchro Desktop (ui/desktop/deskhost.tsx): hàng trên cùng của cửa sổ (đèn giao thông, Lùi / Tới),
// nhận nội dung từ nhập nhanh và menu gốc của app, thư mục đã gắn của ô soạn tin. Trong app tải ngay khi trang chạy
// (cùng CSS của app), để hàng trên cùng có mặt khi trang thật thay màn chờ.
const DeskHost = lazyView(() => import("./desktop/deskhost").then((m) => m.DeskHost), null);
const DeskWatch = lazyView(() => import("./desktop/deskhost").then((m) => m.DeskWatch), null);
const DeskNavInline = lazyView(() => import("./desktop/deskrow").then((m) => m.DeskNavInline), null);
if (desk()) DeskHost.preload();
/** Hộp chọn tệp gốc, Thêm thư mục: chỉ chạy trong Synchro Desktop, nên trang đầu của web không mang mã của chúng. */
const deskItems = () => import("./desktop/plusitems");
const AppsGallery = lazyView(() => import("./appsui").then((m) => m.AppsGallery));
const ArtifactsGallery = lazyView(() => import("./artifactui").then((m) => m.ArtifactsGallery));
const ReconnectLink = lazyView(() => import("./connectorsui").then((m) => m.ReconnectLink), null);
const VoiceMode = lazyView(() => import("./voicemode").then((m) => m.VoiceMode), null);
const CommandPalette = lazyView(() => import("./palette").then((m) => m.CommandPalette), null);
// Hộp thoại (Cài đặt, xác nhận xóa, đăng xuất, tải tệp lên…) chỉ hiện khi người dùng mở: không nằm trong phần tải đầu,
// tải sẵn khi trang đã rảnh nên mở ra vẫn tức thì.
const modals = () => import("./modals");
const Settings = lazyView(() => modals().then((m) => m.Settings), null);
const LangModal = lazyView(() => modals().then((m) => m.LangModal), null);
const UploadModal = lazyView(() => modals().then((m) => m.UploadModal), null);
const UpgradeModal = lazyView(() => modals().then((m) => m.UpgradeModal), null);
const ShortcutsModal = lazyView(() => modals().then((m) => m.ShortcutsModal), null);
const LogoutConfirm = lazyView(() => modals().then((m) => m.LogoutConfirm), null);
const Confirm = lazyView(() => modals().then((m) => m.Confirm), null);
const ProjectModal = lazyView(() => modals().then((m) => m.ProjectModal), null);
const AuthComponent = lazyView(() => import("./auth").then((m) => m.AuthComponent), null);
const IntroFilm = lazyView(() => import("./introfilm").then((m) => m.IntroFilm), null);
// Khách chưa đăng nhập lần nào: tải sẵn màn hình đăng nhập ngay từ đầu.
if (typeof document !== "undefined" && !document.documentElement.dataset.sess) AuthComponent.preload();
const PRELOAD: Partial<Record<View, () => void>> = {
  artifacts: () => { ArtifactsGallery.preload(); Studio.preload(); }, speech: SpeechView.preload,
  brain: BrainWorkspace.preload, autopilot: AutopilotPage.preload, customize: CustomizePage.preload,
  projects: ProjectsPage.preload,
};

const MODELS: [string, string][] = [["Opus 5", "Mạnh nhất cho việc phức tạp"], ["Sonnet 5.5", "Cân bằng tốc độ và chất lượng"], ["Haiku 5", "Nhanh nhất cho việc đơn giản"]];


function MicPicker({ say, rec, onMic }: { say: Say; rec: boolean; onMic: () => void }) {
  const [open, setOpen] = useState(false);
  const [devs, setDevs] = useState<MediaDeviceInfo[]>([]);
  const [sel, setSel] = usePref("micId", "default");
  const [lvl, setLvl] = useState(0);
  const ref = useClickAway(() => setOpen(false));

  useEffect(() => {
    if (!open) { setLvl(0); return; }
    let raf = 0;
    const ac = new AbortController();
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { say("Trình duyệt không cho phép truy cập micro"); setOpen(false); return; }
      try {
        const audio = sel === "default" ? true as const : { deviceId: { exact: sel } };
        const mic = await openMic({ audio, rate: 0, signal: ac.signal });
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
        if (ac.signal.aborted) return;
        setDevs(list);
        const an = mic.ctx!.createAnalyser(); an.fftSize = 512;
        mic.src!.connect(an);
        const buf = new Uint8Array(an.fftSize);
        const tick = () => {
          an.getByteTimeDomainData(buf);
          let m = 0; for (const b of buf) m = Math.max(m, Math.abs(b - 128));
          setLvl((o) => o + (Math.min(1, m / 60) - o) * 0.35);
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        if (ac.signal.aborted) return;
        console.warn("[mic] không mở được để đo âm lượng:", (e as Error).message);
        say("Không thể truy cập micro. Hãy cấp quyền cho trình duyệt");
        setOpen(false);
      }
    })();
    return () => { cancelAnimationFrame(raf); ac.abort(); };
  }, [open, sel, say]);

  const cur = devs.find((d) => d.deviceId === sel) ?? devs.find((d) => d.deviceId === "default") ?? devs[0];
  return (
    <div className="mic-wrap" ref={ref} data-open={open ? "1" : "0"}>
      <button className={`icon-btn mic-main ${rec ? "ghost-on" : ""}`} data-tip="Đọc chính tả" onClick={onMic} aria-label="Nhập bằng giọng nói"><I.Mic /></button>
      <button className="chev" aria-label="Chọn micro" aria-expanded={open} onClick={() => setOpen(!open)}><I.Chevron size={12} /></button>
      <Menu open={open} className="mic-menu" style={{ bottom: "calc(100% + 8px)", right: 0, width: 320 }}>
        <div className="mic-meter"><I.Mic size={16} /><div className="bar"><i style={{ transform: `scaleX(${Math.max(0.04, lvl)})` }} /></div></div>
        {devs.length === 0 && <div className="mic-empty">Đang tìm micro...</div>}
        {devs.map((d, i) => (
          <button key={d.deviceId + i} className="menu-item mic-item" onClick={() => { setSel(d.deviceId); setOpen(false); say("Đã chọn micro: " + (d.label || "Micro")); }}>
            <span className="mic-name">{d.label || `Micro ${i + 1}`}</span>
            {cur?.deviceId === d.deviceId && <span className="ck"><I.Check /></span>}
          </button>
        ))}
      </Menu>
    </div>
  );
}

const EFFORTS: [string, string][] = [["low", "Thấp"], ["medium", "Trung bình"], ["high", "Cao"], ["extra", "Cao hơn"], ["max", "Tối đa"]];

type TplKey = "doc" | "slides" | "design";
// Mỗi mẫu là một "studio": gắn với plugin cùng tên (Design / Slides / Docs Studio) để model có cả thư viện skill chuyên môn.
const STUDIO_OF: Record<TplKey, "docs" | "slides" | "design"> = { doc: "docs", slides: "slides", design: "design" };
// Dưới 860px: thanh bên đóng sẵn, mở ra là bảng nổi đè lên chat kèm lớp phủ tối, chọn chat hoặc bấm lớp phủ thì đóng.
// (Ngăn kéo điện thoại dưới 640px vẫn giữ nguyên — xem @media trong globals.css.)
const NARROW = "(max-width: 860px)";
const NEED_VERIFY = "Xác minh email để dùng";
/** Tên của phần đang khóa, cho tiêu đề hộp mời xác minh. */
const gatedName = (f: Feature) => (f === "code" ? codeSpaceName() : f === "speech" ? "Speech"
  : f === "connectors" ? "Connectors" : tr("tệp đính kèm"));
// Tin chỉ có tệp, không có chữ.
const FILES_ONLY = "Xem tệp đính kèm";
/** Chữ (và skill) đặt sẵn vào ô soạn tin; n tăng mỗi lần đặt. */
// add: nối vào chữ đang có trong ô thay vì đè lên.
type Prefill = { t: string; n: number; pick?: NonNullable<Msg["pick"]>; add?: boolean };
// Lần điền gần nhất đã vào ô: ô soạn tin gắn lại (sang đoạn chat khác) không được điền lần nữa đè lên bản nháp.
let filled: Prefill | null = null;
const NO_FILES: string[] = [];
// Tin nhắn thêm không ghép được vào việc đang làm nên chờ thành lượt riêng.
const STEER_WHY: Record<SteerWhy, string> = {
  image: "Tin có ảnh sẽ được gửi ngay khi câu trả lời này xong",
  long: "Tin dài sẽ được gửi ngay khi câu trả lời này xong",
  skill: "Skill bạn chọn cần một lượt riêng: tin được gửi ngay khi câu trả lời này xong",
  file: "Chưa ghép được tệp vào việc đang làm: tin được gửi ngay khi câu trả lời này xong",
};
// Menu + là tấm phủ ở đáy khi màn hình hẹp, hoặc thấp tới mức không phía nào của khung soạn chứa đủ menu (điện thoại
// nằm ngang). PLUS_ROOM: chỗ trống (px) đủ cho cả menu và menu con ngắn nhất.
const SHEET = "(max-width: 640px), (max-height: 480px)", PLUS_ROOM = 300;
const TPLS: { k: TplKey; name: string; label: string; ph: string; desc: string; sys: string }[] = [
  { k: "doc", name: "Tài liệu", label: "Synchro Docs", ph: "Tài liệu này nên nói về chủ đề gì?", desc: "Tài liệu mà nhóm của bạn đọc, bình luận và chỉnh sửa trực tiếp, trong khi Synchro giữ cho tài liệu luôn cập nhật.",
    sys: "Tôi tạo một tài liệu soạn thảo bằng công cụ Docs, gồm tiêu đề và nội dung các phần. Tài liệu này có thể xuất ra Word, PDF hoặc Markdown." },
  { k: "slides", name: "Trang trình bày", label: "Synchro Slides", ph: "Bộ trang chiếu này nên nói về chủ đề gì?", desc: "Bộ trang chiếu mà bạn có thể trình chiếu, đổi kiểu dáng bằng hệ thống thiết kế và tải về dạng PowerPoint hoặc PDF.",
    sys: "Tôi tạo một bộ slide trong trình chỉnh sửa riêng. Mỗi slide là một tệp dữ liệu nhỏ, bạn có thể tự sửa tiêu đề hay chữ mà không cần nhờ tôi, và có thể tải về dạng PowerPoint hoặc PDF." },
  { k: "design", name: "Thiết kế", label: "Synchro Design", ph: "Bản thiết kế này nên thể hiện điều gì?", desc: "Màn hình, luồng và đồ họa dựng bằng mã, bố trí thành các bảng vẽ trên cùng một khung vẽ mà bạn có thể tự chỉnh sửa. Ảnh chụp hay tranh được tạo bằng AI qua gói đã đăng nhập.",
    sys: "Tôi tạo một thiết kế trực quan như màn hình ứng dụng, poster, landing page hay mockup, dựng bằng mã; ảnh chụp hay tranh trong thiết kế thì tạo bằng AI qua gói đã đăng nhập. Nó hiện trên canvas để bạn xem, chỉnh và chia sẻ." },
];

// Thư viện mẫu khi đang ở chế độ studio: bấm để điền sẵn một yêu cầu đầy đủ vào ô nhập, sửa lại rồi gửi.
const STARTERS: Record<TplKey, { t: string; d: string; p: string }[]> = {
  design: [
    { t: "Landing page", d: "Trang giới thiệu một sản phẩm hay cửa hàng", p: "Thiết kế landing page cho quán cà phê specialty tên Lumen: phần mở đầu có ảnh lớn, thực đơn nổi bật, giờ mở cửa và nút đặt bàn." },
    { t: "Logo", d: "Logo SVG, có bản cho nền tối", p: "Thiết kế logo SVG cho thương hiệu Synchro: tối giản, dùng tốt làm icon ứng dụng, kèm phiên bản cho nền tối." },
    { t: "Màn hình ứng dụng", d: "Giao diện điện thoại bấm thử được", p: "Thiết kế màn hình chính của ứng dụng quản lý chi tiêu trên điện thoại: số dư, biểu đồ chi tiêu trong tuần và danh sách giao dịch gần đây." },
    { t: "Poster sự kiện", d: "Ấn phẩm cho hội thảo, khai trương", p: "Thiết kế poster cho hội thảo công nghệ ngày 15/12 tại Hà Nội, phong cách hiện đại, làm nổi bật tên ba diễn giả chính." },
  ],
  slides: [
    { t: "Pitch deck gọi vốn", d: "10 slide cho vòng seed", p: "Làm pitch deck 10 slide gọi vốn vòng seed cho startup giao đồ ăn healthy: vấn đề, giải pháp, thị trường, mô hình kinh doanh, đội ngũ và số vốn cần gọi." },
    { t: "Báo cáo quý", d: "Số liệu, điểm nổi bật, kế hoạch", p: "Làm bản trình bày báo cáo kết quả kinh doanh quý III: doanh thu, tăng trưởng, điểm nổi bật, khó khăn và kế hoạch quý IV." },
    { t: "Giới thiệu nhân viên mới", d: "Văn hóa, phòng ban, tuần đầu", p: "Làm slide giới thiệu công ty cho nhân viên mới: văn hóa, cơ cấu phòng ban, cách làm việc và những điều cần biết trong tuần đầu." },
    { t: "Kế hoạch dự án", d: "Mục tiêu, mốc thời gian, phân công", p: "Làm slide trình bày kế hoạch triển khai dự án trong 3 tháng: mục tiêu, các mốc chính, phân công và rủi ro." },
  ],
  doc: [
    { t: "Đề xuất dự án", d: "Bối cảnh, mục tiêu, chi phí, lộ trình", p: "Viết đề xuất dự án triển khai hệ thống chăm sóc khách hàng mới: bối cảnh, mục tiêu, phạm vi, chi phí và lộ trình." },
    { t: "Báo cáo tuần", d: "Kết quả, chỉ số, việc tuần tới", p: "Viết báo cáo công việc tuần cho nhóm marketing: kết quả chính, chỉ số, việc đang làm, vướng mắc và kế hoạch tuần tới." },
    { t: "Quy trình nội bộ", d: "Các bước, người duyệt, thời hạn", p: "Viết quy trình xin nghỉ phép cho công ty 50 người: các bước, người duyệt, thời hạn và mẫu đơn." },
    { t: "Thông báo toàn công ty", d: "Rõ ràng, giọng văn thân thiện", p: "Viết thông báo toàn công ty về việc chuyển văn phòng sang địa điểm mới từ tháng sau, giọng văn thân thiện và rõ ràng." },
  ],
};

const MODEL_MENU = "synchro:model-menu";
// Câu giải thích Tự động ở bộ chọn model. code: ở Synchro Code — "agent" khi tài khoản có agent / model viết code (chỉ
// kể các nhóm đó, đúng phần Tự động chọn trong đó), "plain" khi chưa có cái nào (Tự động dùng model thường của hãng).
// n: các nhóm hãng trong ngoặc. Mỗi câu là một chuỗi liền để bản dịch tiếng Anh nhận ra cả câu.
const autoCode = (n: string) =>
  `Ưu tiên agent và model viết code${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`;
const autoPlain = (n: string) =>
  `Dùng model thường của từng hãng${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`;
const autoDesc = (code: "agent" | "plain" | null, n: string) => (code === "agent" ? autoCode(n)
  : code === "plain" ? autoPlain(n)
    : `Chọn qua mọi hãng đã kết nối${n}: việc dễ dùng model nhanh, việc khó dùng model mạnh nhất hợp với việc đó`);
// Cỡ logo model trên nút chọn model (cùng cỡ ô logo hãng trong menu).
const LOGO16 = { width: 16, height: 16 };
// Vừa đổi model: icon model nảy nhẹ (synchro-ds.css, [data-fiber]). Gắn lên khối chứa cả ô soạn tin lẫn nút
// model: ở đoạn chat nút model nằm dưới ô soạn, ngoài ô.
function flashModel(from: HTMLElement | null) {
  const box = from?.closest<HTMLElement>(".dock,.hero-col");
  if (!box) return;
  delete box.dataset.fiber;
  void box.offsetWidth; // đọc bố cục để trình duyệt thấy thuộc tính mất rồi có lại: hoạt ảnh chạy lại từ đầu
  box.dataset.fiber = "";
  setTimeout(() => { delete box.dataset.fiber; }, 900);
}

function ModelPicker({ model, setModel, prefix }: { model: string; setModel: (m: string) => void; prefix?: string }) {
  const [mm, setMm] = useState(false);
  // Lệnh /model trong ô soạn tin mở menu này.
  useEffect(() => {
    if (prefix) return;
    const h = () => setMm(true);
    window.addEventListener(MODEL_MENU, h);
    return () => window.removeEventListener(MODEL_MENU, h);
  }, [prefix]);
  const [sub, setSub] = useState<null | string>(null);
  const [subPos, setSubPos] = useState<React.CSSProperties>({});
  const [subLeft, setSubLeft] = useState<number | string>("calc(100% + 8px)");
  const [effort, setEffort] = usePref("effort", "auto");
  const [allFor, setAllFor] = useState<Set<string>>(() => new Set());
  const { say, me, openSettings } = useApp();
  const { providers: groups, allowed, loaded, effort: caps } = useModels();
  // Synchro Code (có tiền tố): mỗi hãng là agent viết code của hãng (Claude Code, Codex…) khi tài khoản dùng được,
  // không thì model thường của hãng (shared/codemodels.ts); máy chủ đã tính theo tài khoản. Chat không thấy model chỉ
  // dành cho Code (codeViewOnly) để bộ chọn của chat giữ như trước.
  const providers = useMemo(() => (prefix ? codeGroups(groups) : groups
    .map((p) => ({ ...p, models: p.models.filter((m) => !codeViewOnly(p.kind, m)) })).filter((p) => p.models.length)),
  [groups, prefix]);
  const gname = (p: ProviderInfo) => (prefix && p.code?.on ? p.code.agent ?? p.name : p.name);
  const coding = prefix ? providers.filter((p) => p.code?.coding) : [];
  const told = coding.length ? coding : providers;
  const names = told.length ? ` (${told.map(gname).join(", ")})` : "";
  const autoKind = !prefix ? null : coding.length ? "agent" as const : "plain" as const;
  // Mức nỗ lực thật sự dùng: mức người dùng chọn, hạ theo giới hạn quản trị viên đặt cho model và các mức model hỗ trợ.
  const kind = providers.find((p) => p.models.some((m) => m.key === model))?.kind;
  const cap = effortCap(caps, model);
  // "Tự động": máy chủ chọn mức theo độ khó của từng việc (vẫn trong giới hạn quản trị viên đặt).
  const autoEff = effort === "auto";
  const eff = clampEffort(isEffort(effort) ? effort : "medium", cap, kind);
  const capped = cap !== "max";
  const levelName = (k: string) => EFFORTS.find((e) => e[0] === k)?.[1] ?? k;
  useEffect(() => { setActiveEffort(autoEff ? "auto" : eff); }, [eff, autoEff]);
  // Danh sách model mở ngang hàng với tên hãng; không đủ chỗ phía dưới thì neo vào đáy menu và mọc lên trên, dài quá thì cuộn.
  // Đo chiều cao thật của khung lúc nó gắn vào trang (MsubBody): ước lượng theo số dòng từng bỏ sót ghi chú gói, nên danh sách Gemini
  // bị đặt ngang hàng rồi phải cuộn trong một khung thấp dù phía trên còn nhiều chỗ.
  const subAnchor = useRef({ off: 0, below: 0, menuBottom: 0 });
  const hoverProv = (id: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect(), menu = (el.offsetParent as HTMLElement | null)?.getBoundingClientRect() ?? r;
    const below = window.innerHeight - r.top - 12;
    subAnchor.current = { off: el.offsetTop, below, menuBottom: menu.bottom };
    if (id === sub) return;
    // Chỗ tạm ngang hàng với tên hãng cho lúc danh sách chưa về; danh sách về thì placeSub đo và đặt lại theo chiều cao thật.
    setSubPos(below >= 140 ? { top: el.offsetTop - 6 } : { bottom: 0 });
    setSub(id);
  };
  // tall: đang mở "Xem tất cả model": khung được cao hết chỗ trống của màn hình thay vì dừng ở 420px, để người
  // vừa xin xem cả danh sách thấy được nhiều dòng nhất mà không phải cuộn trong một khung thấp.
  const placeSub = (scroller: HTMLElement, tall: boolean) => {
    const panel = scroller.closest<HTMLElement>(".msub-models"), a = subAnchor.current;
    if (!panel) return;
    const cap = tall ? Infinity : 420;
    const need = panel.offsetHeight - scroller.clientHeight + scroller.scrollHeight;
    setSubPos(need <= a.below
      ? { top: a.off - 6, maxHeight: Math.min(cap, a.below) }
      : { bottom: 0, maxHeight: Math.min(cap, Math.max(160, a.menuBottom - 12)) });
  };
  const mref = useClickAway(() => { setMm(false); setSub(null); });
  const close = () => { setMm(false); setSub(null); };
  // Đo trước khi vẽ: mở bằng bàn phím, menu con từng hiện ở chỗ cũ rồi mới nhảy, phần dời vào màn hình tính theo chỗ cũ nên cách menu chính 80-200px.
  useLayoutEffect(() => {
    if (!sub) return;
    const m = mref.current?.querySelector(".model-menu") as HTMLElement | null;
    if (!m) return;
    const r = m.getBoundingClientRect();
    const w = sub === "effort" ? 320 : 260, vw = window.innerWidth;
    // Ưu tiên bên phải menu, rồi bên trái; màn hình hẹp quá thì đặt sát mép phải màn hình (đè lên menu) để không bị cắt.
    let x = r.right + 8;
    if (x + w > vw - 8) { x = r.left - 8 - w; if (x < 8) x = Math.max(8, vw - 8 - w); }
    setSubLeft(x - r.left);
  }, [sub, mm]); // eslint-disable-line react-hooks/exhaustive-deps
  // Đổi chỗ mà không đổi cỡ thì bộ theo dõi kích thước không báo: tính lại phần dời ngay.
  useLayoutEffect(() => { mref.current?.querySelectorAll<HTMLElement>(".model-sub").forEach(fitFloat); }, [sub, subLeft, subPos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mm) { refreshModels(); ProviderSub.preload(); EffortTrack.preload(); } }, [mm]);
  // Mỗi lần mở menu, các hãng trở về đội hình ngắn (không giữ "Xem tất cả model" của lần trước).
  useEffect(() => { if (mm) setAllFor(new Set()); }, [mm]);
  // Menu mở ra bị tràn khỏi màn hình (nút nằm giữa ô soạn tin trên điện thoại): dịch ngang cho vừa.
  const [shift, setShift] = useState(0);
  useEffect(() => {
    if (!mm) { setShift(0); return; }
    // Menu canh mép phải theo nút; đo sau khi menu đã gắn (bỏ qua hiệu ứng phóng to lúc mở).
    const raf = requestAnimationFrame(() => {
      const m = mref.current?.querySelector(".model-menu") as HTMLElement | null, w = mref.current?.getBoundingClientRect();
      if (!m || !w) return;
      const left = w.right - m.offsetWidth, vw = window.innerWidth;
      setShift(left < 12 ? 12 - left : w.right > vw - 12 ? vw - 12 - w.right : 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [mm]);
  const subX = { left: subLeft };
  // Mỗi hãng chỉ hiện đội hình theo bậc như ứng dụng của hãng; model đời trước vẫn ở "Xem tất cả model".
  // Synchro Code (có tiền tố) thêm model chỉ viết code của hãng vào đội hình. Ô của mỗi bậc ưu tiên model người
  // dùng được phép dùng: quản trị viên chỉ cho bản cũ thì bản cũ đứng ở đội hình, không bị đẩy vào "Xem tất cả".
  const ownPlans = useMemo(() => new Set(providers.filter((p) => p.source === "plan").map((p) => p.kind as string)),
    [providers]);
  const can = useCallback((k: string) => allowsModel(allowed, k), [allowed]);
  const toggleAll = (id: string) => setAllFor((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const ok = (k: string) => k === AUTO || allowsModel(allowed, k);
  const pick = (k: string) => {
    if (!ok(k)) { close(); say("Quản trị viên chưa cho phép tài khoản của bạn dùng model này"); return; }
    if (k !== model) flashModel(mref.current);
    setModel(k); close();
  };
  const eLabel = autoEff ? "Tự động" : levelName(eff);
  const none = loaded && !providers.length;
  const lockedSay = () => say(`Quản trị viên giới hạn ${modelName(model)} tối đa ở mức ${levelName(cap)}`);
  const pickEff = (k: string) => { setEffort(k); if (k === "max") say("Mức Tối đa dùng giới hạn nhanh hơn từ 5 lần"); };
  return (
    <div ref={mref} style={{ position: "relative" }} onKeyDown={(e) => { if (e.key === "ArrowLeft" && sub && (e.target as HTMLElement).closest(".model-sub")) setSub(null); }}>
      <button className="model-btn" data-tip="Chọn model"
        aria-label={prefix
          ? `${prefix}: ${none ? tr("Chưa có model") : model ? tr(modelName(model)) : tr("Chọn model")}` : undefined}
        aria-haspopup="menu" aria-expanded={mm}
        onPointerEnter={() => { if (!mm) { refreshModels(); ProviderSub.preload(); EffortTrack.preload(); } }}
        onClick={() => { setMm(!mm); setSub(null); }}>{!none && model ? (
          model === AUTO ? <span className="vlogo" style={LOGO16} aria-hidden><I.Sparkle size={16} /></span>
            : <ModelLogo k={model} />) : null}{prefix ? (
        // Trong Synchro Code: thêm tiền tố "Model:" để phân biệt với hai nút "Chế độ"/"Quyền" bên cạnh; dưới 1100px CSS ẩn nhãn, chỉ còn icon.
        <span className="mp-lbl"><span className="mp-k">{prefix}</span>: {none ? "Chưa có model" : model ? modelName(model) : "Chọn model"}{!(model === AUTO && autoEff) && <> <span className="muted">{eLabel}</span></>}</span>
      ) : (<>{none ? "Chưa có model" : model ? modelName(model) : "Chọn model"}{!(model === AUTO && autoEff) && <> <span className="muted">{eLabel}</span></>}</>)}<I.Chevron size={14} /></button>
      <Menu open={mm} className="model-menu" style={{ position: "absolute", ...(shift ? { translate: `${shift}px 0` } : {}) }}>
        {none && (
          <div className="mempty">
            <b>Chưa kết nối model nào</b>
            <span>{me?.isAdmin ? "Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok của bạn, hoặc nhập khóa API dùng chung." : "Đăng nhập gói Claude, ChatGPT, Gemini hoặc Grok của bạn để bắt đầu."}</span>
            <button className="btn dark" onClick={() => { close(); openSettings?.("Providers"); }}>Mở Cài đặt → Providers</button>
          </div>
        )}
        {!none && (
          <button className="menu-item mline mauto" onClick={() => pick(AUTO)} onMouseEnter={() => setSub(null)}>
            <span className="vlogo mauto-ic" style={{ width: 16, height: 16 }} aria-hidden>
              <I.Sparkle size={16} /></span>
            <span className="mauto-t"><b>Tự động</b><em>{autoDesc(autoKind, names)}</em></span>
            {model === AUTO && <span className="ck"><I.Check /></span>}
          </button>
        )}
        {!none && <hr />}
        {/* Danh sách chưa về (máy chủ vừa khởi động lại còn kiểm tra đăng nhập gói): báo đang tải thay vì để trống. */}
        {!loaded && <ModelsLoading />}
        {providers.map((pv) => (
          <button key={pv.id} aria-haspopup="menu" aria-expanded={sub === pv.id} className={`menu-item mline mprov ${sub === pv.id ? "is-sel" : ""}`} onClick={(e) => hoverProv(pv.id, e.currentTarget)} onMouseEnter={(e) => hoverProv(pv.id, e.currentTarget)}>
            <ProviderLogo p={pv} /><span className="mname-t" data-notr>{gname(pv)}</span>
            <span className="sc">
              {pv.models.some((m) => m.key === model) && <i className="dot" />}<I.ChevronR size={16} /></span>
          </button>
        ))}
        {!none && <hr />}
        <button aria-haspopup="menu" aria-expanded={sub === "effort"}
          className={`menu-item mline eff-row ${sub === "effort" ? "is-sel" : ""}`} onClick={() => setSub("effort")}
          onMouseEnter={() => setSub("effort")}>
          Mức độ nỗ lực<span className="sc">{eLabel}<I.ChevronR size={16} /></span>
        </button>
        {/* Thanh chọn mức ngay trong menu (tải lười); hết chỗ phía trên nút thì thanh tự ẩn, còn menu con. */}
        {!none && <EffortTrack names={EFFORTS} kind={kind} cap={cap} value={autoEff ? null : eff} onPick={pickEff}
          onLocked={lockedSay} onEnter={() => setSub(null)} />}
        <Menu open={sub === "effort"} className="model-sub" style={{ ...subX, bottom: 0, width: 320 }}>
          <div className="msub-note">Mức nỗ lực cao hơn đồng nghĩa với phản hồi kỹ lưỡng hơn, nhưng mất nhiều thời gian hơn và dùng hết giới hạn của bạn nhanh hơn.</div>
          <button className="menu-item mline mauto" onClick={() => { setEffort("auto"); close(); }}>
            <span className="mauto-t"><b>Tự động</b><em>Việc dễ trả lời nhanh, việc khó suy nghĩ kỹ</em></span>{autoEff ? <span className="ck"><I.Check /></span> : <span className="mtag">Được đề xuất</span>}
          </button>
          {EFFORTS.filter(([k]) => effortsFor(kind).includes(k as Effort)).map(([k, l]) => {
            const locked = clampEffort(k as Effort, cap, kind) !== k;
            return (
              <button key={k} className={`menu-item mline ${locked ? "locked" : ""}`} aria-disabled={locked} title={locked ? "Quản trị viên đã khóa mức này" : undefined}
                onClick={() => { if (locked) { lockedSay(); return; } pickEff(k); close(); }}>
                {l}
                {!autoEff && eff === k ? <span className="ck"><I.Check /></span> : locked && <span className="sc"><I.Lock size={16} /></span>}
              </button>
            );
          })}
          {capped && <div className="msub-note msub-cap"><I.Lock size={12} />{`Quản trị viên giới hạn model này tối đa ở mức ${levelName(cap)}.`}</div>}
        </Menu>
        {providers.map((pv) => (
          <Menu key={pv.id} open={sub === pv.id} className="model-sub msub-models" style={{ ...subX, ...subPos, width: 260 }}>
            {pv.plan && <PlanNote pv={pv} />}
            <ProviderSub pv={pv} on={sub === pv.id} place={placeSub} model={model} ok={ok} pick={pick}
              opts={{ selected: model, code: !!prefix, agent: !!pv.code?.on, ownPlans, kind: pv.kind, ok: can }}
              all={allFor.has(pv.id)} onAll={() => toggleAll(pv.id)} />
          </Menu>
        ))}
      </Menu>
    </div>
  );
}

// Ghi chú gói subscription trong menu con của hãng: gói hết hạn mức (đề nghị dùng khóa API, chỉ chuyển khi người dùng bấm),
// đang dùng khóa API thay gói (quay lại gói), hay cần đăng nhập lại.

// Lượt lỗi → thông báo kèm tin nhắn. text: lời báo khi còn giữ được phần đã viết; không thì lời báo chính là nội dung tin (failed).
const noticeOf = (d: Record<string, unknown>, text: string, admin?: boolean): Msg["notice"] => ({
  ...(admin && typeof d.detail === "string" && d.detail ? { why: d.detail } : {}),
  ...(text ? { text, partial: true } : { failed: true }),
  ...(typeof d.resetsAt === "number" ? { at: d.resetsAt } : {}),
  ...(d.switchTo && typeof (d.switchTo as { model?: unknown }).model === "string" ? { switchTo: d.switchTo as NonNullable<Msg["notice"]>["switchTo"] } : {}),
  ...(d.partialWork ? { work: true } : {}),
  ...(Array.isArray(d.tried) ? { tried: d.tried as string[] } : {}),
});

/** Lượt xong mà có điều cần nói dưới câu trả lời: Tự động đã đổi model, tính vào khóa API, còn thiếu tệp / phần cuối. */
const metaNotice = (m: Partial<RunMeta>): Msg["notice"] => {
  const text = m.switched ?? m.keyNote;
  return text || m.gap ? { ...(text ? { text } : {}), ...(m.gap ? { gap: m.gap } : {}) } : undefined;
};

/** Dòng dưới câu trả lời nói model `was` không còn chạy được (không phải lúc đó hết hạn mức, bận hay lỗi). */
const saysGone = (line: string | undefined, was: string) => !!line?.startsWith(`${was} `)
  && /^(không còn|không có trong|hiện không chạy|cần bản)/.test(line.slice(was.length + 1));

function PlanNote({ pv }: { pv: ProviderInfo }) {
  const p = pv.plan!;
  const at = (t: number) => resetClock(t, getLang());
  const set = (on: boolean) => fetch(`/api/engines/${p.cli}/use-api`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }) }).then(() => refreshModels()).catch(() => {});
  if (pv.source === "api" && p.usingApiUntil) return (
    <div className="msub-note msub-plan">
      <span>{tf("Đang dùng khóa API dùng chung thay gói tới {at}.", { at: at(p.usingApiUntil) })}</span>
      <button className="lnk" onClick={() => set(false)}>{tr("Quay lại gói")}</button>
    </div>
  );
  // Theo trạng thái từ chối lâu dài (như thẻ Providers), không theo cờ vài phút mà việc tự chọn model dùng.
  if (p.refused || p.relogin) {
    return <div className="msub-note msub-plan"><span>{tr("Gói cần đăng nhập lại ở Cài đặt → Providers.")}</span></div>;
  }
  if (p.blockedUntil) return (
    <div className="msub-note msub-plan">
      <span>{tf("Gói đã hết hạn mức, hồi lại {at}.", { at: at(p.blockedUntil) })}</span>
      {p.hasApi && <button className="lnk" onClick={() => set(true)}>{tr("Dùng khóa API dùng chung")}</button>}
    </div>
  );
  return <div className="msub-note msub-plan"><span>{tr("Từ gói của bạn")}</span></div>;
}

type Rec = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (e: { error: string }) => void; onend: () => void; start: () => void; stop: () => void; abort: () => void;
};
/** Một lần đọc chính tả trong ô soạn tin: Scribe (x) hoặc nhận dạng của trình duyệt (sr). */
type Dictation = { ac: AbortController; free: () => void; x?: Scribe; sr?: Rec };
// Lỗi nhận dạng của trình duyệt → một câu cho người dùng. Không có tiếng (no-speech) và bị dừng (aborted) không phải lỗi.
const REC_ERR: Record<string, string> = { "not-allowed": "Không mở được micro: hãy cho phép Synchro dùng micro", "service-not-allowed": "Trình duyệt đang chặn nhận dạng giọng nói", "audio-capture": "Không tìm thấy micro trên máy này", network: "Nhận dạng giọng nói của trình duyệt cần kết nối mạng", "language-not-supported": "Trình duyệt chưa nhận dạng được ngôn ngữ này" };

// Ô soạn tin: memo, mọi prop là giá trị đơn hoặc hàm ổn định (useEvent ở Home), nên không vẽ lại theo từng mẩu chữ đang chảy (blueprint B2).
const Composer = memo(function Composer(p: {
  onSend: (t: string, f: string[], pick?: { id: string; label: string }[]) => void; busy: boolean; onStop: () => void; dock?: boolean; say: Say;
  prefill: Prefill; files: string[]; setFiles: (f: string[], key?: string) => void;
  /** Nơi đang soạn: mỗi nơi một bản nháp. Đổi nơi thì ô gắn lại (key), nên chữ không bao giờ lẫn sang nơi khác. */
  draftKey: string;
  model: string; setModel: (m: string) => void; goCustom: () => void; goConnectors?: () => void; placeholder?: string; focusPlaceholder?: string; openUpload: () => void;
  onVoice?: () => void; extra?: React.ReactNode;
  projects?: { id: number; name: string }[]; project?: number; onProject?: (id: number | undefined) => void;
  /** Đang chạy mà gửi thêm: later = false ghép vào việc đang làm, true = gửi sau khi xong. */
  onSteer?: (text: string, later: boolean, files?: string[], pick?: { id: string; label: string }[]) => void;
  /** Đổi giá trị (bấm Mới, mở đoạn chat, chọn chế độ…) thì đưa con trỏ vào ô nhập. */
  focusKey?: string;
  /** Synchro Desktop: khóa đoạn chat để gắn thư mục (id, hay khóa nháp "new:…" khi chưa gửi tin đầu). */
  deskChat?: string;
  /** Đoạn chat (hay đoạn chat sắp tạo) ẩn danh: thư mục chỉ ở trên máy. */
  deskInc?: boolean;
  onNewChat?: () => void;
  /** Lượt đang chờ người dùng duyệt: máy chủ không nhận tin ghép, tin gửi lúc này chờ tới khi xong. */
  waiting?: boolean;
  /** Đoạn chat đang soạn ("new" khi chưa tạo): chip "Kiểu: …" gắn theo đoạn chat này. */
  chatKey?: string;
}) {
  countRender("Composer");
  // memo chặn lần vẽ lại của Home khi từ điển ngôn ngữ vừa tải xong: tự theo dõi để chữ tr() đổi ngôn ngữ.
  useLangReady();
  const { onSend, busy, onStop, dock, say, files, draftKey, model, setModel, openUpload } = p;
  const setFiles = (f: string[]) => p.setFiles(f, draftKey);
  const fm = useFileMenu(say);
  const [v, setV] = useState("");
  // Chữ mới nhất của ô, kể cả lần ghi vừa xong mà React chưa vẽ lại (câu chốt và câu tạm rỗng tới liền nhau).
  const vNow = useRef(v);
  vNow.current = v;
  const [foc, setFoc] = useState(false);
  const [menu, setMenu] = useState(false);
  const app = useApp(), mdl = useModels();
  const perms = app.me?.perms;
  // Menu + → "Skill & Connectors": nhớ tab mở gần nhất của người xem.
  const [plusTab, setPlusTab] = usePref<"skills" | "conn">("plusTab", "skills");
  const [rec, setRec] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const steerPh = useFitPlaceholder(ta, ["Nhắn thêm: ↵ ghép vào việc đang làm, ⌘↵ gửi sau khi xong", "Nhắn thêm vào việc đang làm…"]);
  const fileIn = useRef<HTMLInputElement>(null);
  const ref = useClickAway(() => { setMenu(false); setSub(null); });
  // Menu + không che chữ đang gõ: ở trang chủ nó mở xuống dưới khung soạn, ở đoạn chat mở lên trên khung soạn; phía
  // đó không đủ chỗ (cửa sổ thấp) thì sang phía rộng hơn. room: chỗ trống của phía đó, menu con không cao hơn. Điện
  // thoại: tấm phủ ở đáy màn hình, gắn vào <body> để lớp che phủ được cả trang.
  const plusBtn = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState({ sheet: false, up: !!dock, room: 460 });
  const openPlus = () => {
    const box = plusBtn.current?.closest(".composer")?.getBoundingClientRect();
    const sheet = matchMedia(SHEET).matches;
    if (box) {
      const above = box.top - 16, below = innerHeight - box.bottom - 16;
      const up = dock ? above >= PLUS_ROOM || above >= below : below < PLUS_ROOM && above > below;
      setPlace({ sheet, up, room: Math.round(up ? above : below) });
    }
    // Bàn phím ảo còn mở thì che mất tấm phủ ở đáy.
    if (sheet) ta.current?.blur();
    setMenu(true);
  };
  // Menu + → Kho kỹ năng / Connectors: menu con bên phải (điện thoại: thay chỗ menu chính, có nút quay lại).
  const [sub, setSub] = useState<null | "skills" | "conn" | "access" | "plugins">(null);
  // Menu con mở ra trong tấm phủ thay cả nội dung tấm, đóng lại thì nó biến mất: mục đang có tiêu điểm mất theo và bàn
  // phím rơi về đầu trang. Mở thì tiêu điểm vào dòng quay lại, quay lại thì về đúng mục đã mở nó.
  const subWas = useRef(sub);
  useEffect(() => {
    const was = subWas.current;
    subWas.current = sub;
    const root = document.querySelector<HTMLElement>(".plus-menu"), at = document.activeElement;
    if (!menu || was === sub || !root || (at !== document.body && at?.getClientRects().length)) return;
    const fly = root.querySelector(":scope > .cm-fly");
    const back = was === "access" ? fly?.querySelector<HTMLElement>(".menu-item[aria-haspopup]")
      : sub ? place.sheet && fly?.querySelector<HTMLElement>(".cm-back")
        : [...root.querySelectorAll<HTMLElement>(":scope > .menu-item[aria-haspopup=menu]")]
          .at(was === "plugins" ? 0 : -1);
    if (back) back.focus({ preventScroll: true });
  }, [sub, menu, place.sheet]);
  // Synchro Desktop: mục của máy trong menu +, chip thư mục, lệnh gạch chéo của máy (ui/desktop/*).
  const dk = useDesk();
  useEffect(() => {
    if (!dk) return;
    DeskPlusItems.preload();
    PluginMenu.preload();
    FolderBar.preload();
  }, [dk]);
  const deskChat = dk ? p.deskChat ?? null : null;
  const [deskFolders, setDeskFolders] = useState<FolderChip[]>([]);
  const [deskPlugins, setDeskPlugins] = useState(0);
  const deskWatch = deskChat
    ? <DeskWatch chat={deskChat} onFolders={setDeskFolders} onPlugins={setDeskPlugins} /> : null;
  const [sl, setSl] = useState<string | null>(null);
  const [slSel, setSlSel] = useState(0);
  // Trong app tải danh sách lệnh ngay (menu mở ra là có); trên web chỉ khi gõ / lần đầu.
  const slashKit = useSlashKit(sl !== null || !!dk);
  const slList = sl === null || !slashKit ? [] : slashKit.slashMatches(sl, !!dk, deskPlugins > 0);
  const [picks, setPicks] = useState<{ id: string; label: string }[]>([]);
  // "Làm theo kiểu này": bảng chọn phong cách và chip của đoạn chat (gửi kèm mọi lượt tới khi bỏ).
  const [dsOpen, setDsOpen] = useState(false);
  const [dchip, setDchip] = useDesignChip(p.chatKey ?? "new");
  const closeDs = useCallback(() => setDsOpen(false), []);
  // Menu "+" vừa mở: tải trước bảng chọn phong cách để bấm "Làm theo kiểu này…" là hiện ngay.
  useEffect(() => {
    if (menu) DesignStylePop.preload();
  }, [menu]);
  const openDs = () => {
    setMenu(false);
    setSub(null);
    setDsOpen(true);
  };
  // Dải thẻ đính kèm: quá CHIP_LIMIT thẻ thì gộp phần dư vào "+N"; bấm "+N" trải ra lưới nhiều hàng (xem ui/composerchips.ts).
  const [chipsOpen, setChipsOpen] = useState(false);
  // Lưới đã trải chỉ dành cho bộ thẻ đang soạn: còn ≤ CHIP_LIMIT thẻ (đã gửi, đã gỡ bớt) thì lần đính kèm sau lại bắt đầu từ dải một hàng.
  const chipCount = picks.length + files.length + (dchip ? 1 : 0);
  useEffect(() => { if (chipCount <= CHIP_LIMIT) setChipsOpen(false); }, [chipCount]);
  const [skl, setSkl] = useState<{ id: string; label: string; lib?: boolean; cat?: boolean }[] | null>(null);
  const [skq, setSkq] = useState("");
  // Thư viện từ danh mục Claude không tải sẵn: gõ tìm thì hỏi máy chủ.
  const [skCat, setSkCat] = useState<{ id: string; label: string; lib?: boolean; cat?: boolean }[]>([]);
  useEffect(() => {
    const k = skq.trim();
    if (k.length < 2) { setSkCat([]); return; }
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/plugins?view=lite&q=${encodeURIComponent(k)}`).then((r) => (r.ok ? r.json() : { plugins: [] })).then((j: { plugins?: { slug: string; name: string; enabled: boolean; mine: { enabled: boolean } }[] }) => {
        if (live) setSkCat((j.plugins ?? []).filter((x) => x.enabled && x.mine?.enabled !== false).map((x) => ({ id: `lib-${x.slug}`, label: x.name, lib: true, cat: true })));
      }).catch(() => {});
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [skq]);
  const [cx, setCx] = useState<CxData | null>(null);
  const loadSkl = () => Promise.all([
    cachedJson<{ skills?: { name: string; enabled: boolean }[] }>("/api/skills").then((j) => j.skills ?? []),
    cachedJson<{ plugins?: { slug: string; name: string; enabled: boolean; mine: { enabled: boolean }; catalogId: string | null }[] }>("/api/plugins?view=lite").then((j) => j.plugins ?? []),
  ]).then(([s, l]) => { setSkq(""); setSkl([...l.filter((x) => x.enabled && x.mine?.enabled !== false).map((x) => ({ id: `lib-${x.slug}`, label: x.name, lib: true, cat: !!x.catalogId?.startsWith("cd:") })), ...s.filter((x) => x.enabled).map((x) => ({ id: x.name, label: x.name }))]); });
  // Danh sách hỏng (mạng, máy chủ lỗi): báo "Không tải được · Thử lại" thay vì để như "chưa có connector nào".
  const loadCx = () => fetch("/api/connectors").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((j) => setCx(j)).catch(() => setCx({ connectors: [], err: true }));
  const showSub = (k: NonNullable<typeof sub>) => {
    setSub(k);
    if (k === "skills") void loadSkl();
    if (k === "conn" || k === "access") void loadCx();
  };
  const openSub = (k: NonNullable<typeof sub>) => (sub === k ? setSub(null) : showSub(k));
  // Mở menu + là nạp sẵn danh sách skill và connector: rê tới "Skill & Connectors" thì menu con có ngay danh sách,
  // không hiện vòng chờ rồi nhảy lên và cao ra khi danh sách về.
  useEffect(() => {
    if (!menu) return;
    if (perms?.features.skills !== false) void loadSkl();
    if (perms?.features.connectors !== false) void loadCx();
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kỹ năng và Connectors chung một mục (một menu con có hai tab); tài khoản chỉ được dùng một trong hai thì chỉ
  // có tab đó.
  const canSkills = perms?.features.skills !== false, canConn = perms?.features.connectors !== false;
  const waits = (f: Feature) => !!app.me?.verifyGated?.includes(f);
  const lockSc = <span className="sc"><I.Lock size={14} /></span>;
  const hubTab = !canConn ? "skills" : !canSkills ? "conn" : plusTab;
  const pickTab = (k: "skills" | "conn") => { setPlusTab(k); showSub(k); };
  const hubOpen = sub === "skills" || sub === "conn" || sub === "access";
  const hubName = canSkills && canConn ? "Skill & Connectors" : canSkills ? "Kho kỹ năng" : "Connectors";
  // Composio của bạn đã liên kết và đang chạy (có trong lượt chat): thêm vào các thao tác chung như quyền dùng công cụ.
  const cxMain = cx?.composio?.state === "linked" && cx.composio.connector?.status === "ok" ? cx.composio.connector : null;
  const cxPatch = async (id: string, body: Record<string, unknown>) => {
    const r = await fetch(`/api/connectors/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { say(j.error || "Không đổi được connector"); return; }
    void loadCx();
  };
  // Gõ @ trong ô nhập (đầu dòng hoặc sau khoảng trắng, không phải giữa địa chỉ email): danh sách connector đang dùng được để chỉ định
  // connector cho tin này. Chọn là chèn "@Tên " vào tin; hướng dẫn hệ thống dặn model ưu tiên công cụ của connector được nhắc (connectors.ts).
  const [at, setAt] = useState<{ start: number; end: number; q: string } | null>(null);
  const [atSel, setAtSel] = useState(0);
  const foldAt = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  const atList = at && cx ? [...(cxMain && cxMain.enabled ? [{ id: cxMain.id, name: "Composio", logo: "composio" as string | undefined, color: "#5B4BDB", icon: undefined as string | undefined, site: undefined as string | undefined }] : []),
    ...cx.connectors.filter((c) => c.enabled && !c.adminBlocked && c.status === "ok").map((c) => ({ id: c.id, name: c.name, logo: c.logo, color: c.color, icon: c.icon, site: c.site }))]
    .filter((c) => !at.q || foldAt(c.name).includes(foldAt(at.q))).slice(0, 8) : [];
  const typed = (val: string, caret: number) => {
    setV(val);
    const q = slashQuery(val);
    if (q !== sl) { setSl(q); setSlSel(0); }
    const m = val.slice(0, caret).match(/(^|\s)@([^\s@]{0,30})$/);
    if (!m || perms?.features.connectors === false) { if (at) setAt(null); return; }
    if (!cx) void loadCx();
    setAt({ start: caret - m[2].length - 1, end: caret, q: m[2] });
    setAtSel(0);
  };
  const pickSlash = (c: SlashCmd) => {
    setV(""); setSl(null);
    if (c.id === "moi") p.onNewChat?.();
    else if (c.id === "model") window.dispatchEvent(new Event(MODEL_MENU));
    else if (c.id === "skill") { openPlus(); openSub("skills"); }
    else if (c.id === "plugins") { openPlus(); setSub("plugins"); }
    else if (c.desk) {
      deskItems().then((m) => m.runDeskSlash(c.id, deskChat, say))
        .catch((e: unknown) => { console.warn("[desk] slash:", e); say("Chưa làm được, hãy thử lại"); });
    }
  };
  const pickAt = (name: string) => {
    if (!at) return;
    const ins = `@${name.replace(/\s+/g, "")} `, next = v.slice(0, at.start) + ins + v.slice(at.end);
    setV(next); setAt(null);
    const pos = at.start + ins.length;
    requestAnimationFrame(() => { const el = ta.current; if (el) { el.focus(); el.setSelectionRange(pos, pos); } });
  };

  // Đọc chính tả: dict là lần đang nghe, tail là lần vừa bấm dừng còn chờ câu cuối.
  const dict = useRef<Dictation | null>(null), tail = useRef<Dictation | null>(null);
  /** Tắt micro ngay, không nhận thêm chữ nào (chữ đã đọc đang nằm sẵn trong ô soạn và bản nháp). */
  const hush = useCallback(() => {
    const d = dict.current;
    dict.current = null;
    for (const x of [d, tail.current]) { x?.ac.abort(); x?.sr?.abort(); }
    tail.current = null;
    if (d) { d.free(); setRec(false); }
  }, []);
  // Rời ô soạn tin (sang mục khác) hay sang đoạn chat khác: người dùng không còn nhìn ô này, micro phải tắt theo.
  useEffect(() => hush, [p.focusKey, hush]);
  // Bản nháp của nơi này: đọc trước khi vẽ. uid: ô có khi gắn trước lúc biết tài khoản.
  const uid = app.me?.id;
  useLayoutEffect(() => {
    const d = draftOf(draftKey);
    if (d.t) setV((o) => o || d.t);
    if (d.pick.length) setPicks((o) => (o.length ? o : d.pick));
  }, [uid, draftKey]);
  useEffect(() => { keepText(draftKey, { t: v, pick: picks }, p.deskInc); }, [uid, draftKey, v, picks, p.deskInc]);
  useEffect(() => {
    const { t, n, pick, add } = p.prefill;
    if (!n || filled === p.prefill) return;
    filled = p.prefill;
    hush();
    setV((o) => (add && o.trim() ? (t ? `${o.trimEnd()}\n\n${t}` : o) : t));
    if (pick) setPicks((o) => [...(add ? o.filter((x) => !pick.some((k) => k.id === x.id)) : []), ...pick]);
    ta.current?.focus();
  }, [p.prefill, hush]);
  // Bấm Mới, mở đoạn chat: gõ được ngay. Bấm Mới khi đang ở trang chủ thì ô nhập không gắn lại nên autoFocus không chạy, chữ gõ từng bị mất.
  // Điện thoại không tự mở bàn phím ảo; đang có hộp thoại thì tiêu điểm thuộc về hộp.
  useEffect(() => {
    if (p.focusPlaceholder || matchMedia("(pointer: coarse)").matches) return;
    const f = requestAnimationFrame(() => { if (!document.querySelector(".overlay")) ta.current?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(f);
  }, [p.focusKey, p.focusPlaceholder]);
  // Bấm vào chỗ trống trong khung soạn tin cũng là bấm vào ô nhập.
  const boxDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button,a,input,textarea,select,label,[role=button],.menu,.attach")) return;
    e.preventDefault();
    ta.current?.focus();
  };
  // Chữ gợi ý cũng chiếm chỗ khi ô trống (trình duyệt tính nó vào scrollHeight).
  const ph = busy && p.onSteer ? (p.waiting ? "Nhắn thêm, gửi sau khi xong…" : steerPh)
    : foc && !dock && p.focusPlaceholder ? p.focusPlaceholder
    : p.placeholder ?? (dock ? "Viết tin nhắn..." : "Hôm nay tôi có thể giúp gì cho bạn?");
  useEffect(() => { if (ta.current) growBox(ta.current); }, [v, ph]);
  // Bề rộng đổi thì chữ xuống dòng khác đi, phải đo lại. Ở điện thoại ô vừa gắn vào đoạn chat còn nằm chung hàng với
  // các nút, chữ gợi ý vỡ ba dòng; một nhịp sau ô được cả hàng riêng (data-tight, ui/Thread.tsx) mà chiều cao đo lúc
  // hẹp ở lại: ô trống cao 84px tới khi tải lại trang.
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === w) return;
      w = el.clientWidth;
      growBox(el);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    // Trong Synchro Desktop ⌘U mở hộp chọn tệp gốc của macOS (tệp trên máy, không qua hộp tải lên của trang).
    const h = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key?.toLowerCase() !== "u" || document.querySelector(".app[inert]")) return;
      e.preventDefault();
      if (!app.allow("files")) return;
      if (desk()) {
        deskItems().then((m) => m.pickDeskFiles((f) => attachRef.current(f), say))
          .catch((x: unknown) => { console.warn("[desk] pickFiles:", x); say("Không mở được hộp chọn tệp"); });
      }
      else openUpload();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  const canSend = !!(v.trim() || files.length);
  const submit = (later = false) => {
    // Gửi là xong phần đọc: micro còn bật thì câu sau lại đổ chữ đã gửi vào ô soạn.
    if (canSend) hush();
    // Đang chạy: không ngắt — Enter ghép tin vào việc đang làm, ⌘/Ctrl + Enter xếp hàng gửi sau khi xong.
    if (!canSend || (busy && !p.onSteer)) return;
    // Chưa có model nào: đưa tới chỗ kết nối, tin đang gõ vẫn nằm nguyên trong ô (không gửi đi để nhận về một câu lỗi).
    if (!busy && mdl.loaded && !mdl.providers.length) {
      say("Hãy kết nối một gói AI để gửi tin này");
      app.openSettings?.("Providers");
      return;
    }
    const fire = () => {
      const text = v.trim() || FILES_ONLY, pick = picks.length ? picks : undefined;
      if (busy) { p.onSteer!(text, later, files, pick); setFiles([]); } else onSend(text, files, pick);
      setV(""); setPicks([]); setAt(null); setChipsOpen(false);
      // Tin đầu mở đoạn chat mới và gỡ ô này ngay: hiệu ứng giữ nháp ở trên không còn dịp chạy.
      keepText(draftKey, { t: "", pick: [] });
    };
    // Có thẻ tệp báo lỗi: hỏi trước khi gửi, vì các tệp đó sẽ không gửi được (model chỉ được báo tên và lý do).
    const bad = files.filter((f) => getStatus(f)?.state === "error").length;
    if (bad) {
      const why = `${bad} ${tr("tệp không đọc được sẽ không được gửi. Gửi phần còn lại?")}`;
      app.confirm(tr("Không gửi được một số tệp"), why, tr("Gửi phần còn lại"), fire, { safe: true });
      return;
    }
    fire();
  };
  const keys = (e: React.KeyboardEvent) => {
    // Đang tải danh sách lệnh (vừa gõ / lần đầu): giữ Enter lại, để lệnh không bị gửi đi như một tin nhắn.
    if (sl !== null && !slashKit && (e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
      e.preventDefault();
      return;
    }
    if (slList.length && !e.nativeEvent.isComposing) {
      if (e.key === "Escape") { e.preventDefault(); setSl(null); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : slList.length - 1;
        setSlSel((i) => (i + step) % slList.length);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
        e.preventDefault();
        pickSlash(slList[Math.min(slSel, slList.length - 1)]);
        return;
      }
    }
    if (at && !e.nativeEvent.isComposing) {
      if (e.key === "Escape") { e.preventDefault(); setAt(null); return; }
      if (atList.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setAtSel((i) => (i + (e.key === "ArrowDown" ? 1 : atList.length - 1)) % atList.length); return; }
      if (atList.length && (e.key === "Enter" || e.key === "Tab") && !e.shiftKey) { e.preventDefault(); pickAt(atList[Math.min(atSel, atList.length - 1)].name); return; }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(e.metaKey || e.ctrlKey); }
  };
  const SlashMenu = slashKit?.SlashMenu;
  const slashMenu = slList.length > 0 && SlashMenu
    && <SlashMenu list={slList} sel={slSel} onHover={setSlSel} onPick={pickSlash} />;
  const atMenu = at && (
    <div className="at-menu" role="listbox" aria-label={tr("Chọn connector")} onMouseDown={(e) => e.preventDefault()}>
      <div className="at-h">{tr("Dùng connector cho tin này")}</div>
      {cx === null ? <div className="cm-empty"><Spinner className="art-spin sm" /></div>
        : atList.length ? atList.map((c, i) => (
          <button key={c.id} type="button" role="option" aria-selected={i === atSel} className={`menu-item${i === atSel ? " on" : ""}`} onMouseEnter={() => setAtSel(i)} onClick={() => pickAt(c.name)}>
            <ConnLogo logo={c.logo} color={c.color} icon={c.icon} site={c.site} name={c.name} size={18} /><span className="cv-ell" data-notr>{c.name}</span>
          </button>))
        : <button type="button" className="menu-item"
          onClick={() => { setAt(null); (p.goConnectors ?? p.goCustom)(); }}><I.Connectors />
          <span className="at-wrap">{tr(at.q ? "Không có connector nào khớp · Quản lý connectors"
            : "Chưa kết nối connector nào · Quản lý connectors")}</span></button>}
    </div>
  );
  const [vlang] = usePref("vlang", "Vietnamese");
  usePref("uilang", "vi");
  // Nhập bằng giọng nói: ElevenLabs Scribe Realtime (chữ hiện ngay khi nói); chưa có ElevenLabs thì dùng nhận dạng của trình duyệt.
  const mic = async () => {
    if (dict.current) {
      // Bấm dừng: micro tắt ngay, câu cuối về trong chưa tới một giây vẫn vào ô soạn.
      const d = dict.current;
      if (!d.x && !d.sr) { hush(); return; }
      dict.current = null; tail.current = d; d.free(); setRec(false);
      d.x?.stop(); d.sr?.stop();
      return;
    }
    hush();
    const d: Dictation = { ac: new AbortController(), free: takeMic(() => hush()) };
    dict.current = d;
    const over = () => { if (dict.current === d) { dict.current = null; d.free(); setRec(false); } };
    const lang = VOICE_LANG[vlang] ?? "vi-VN";
    const words = dictate();
    const write = (s: string) => { vNow.current = s; setV(s); };
    setRec(true);
    try {
      // Mã Scribe chỉ nạp khi bấm micro: trang chủ mở nhanh hơn, người không đọc chính tả không phải tải nó.
      const { startScribe } = await import("./scribe");
      if (d.ac.signal.aborted) return;
      // Không đặt ngôn ngữ: ElevenLabs tự nhận, nói tiếng nào chép tiếng đó (kể cả đổi tiếng giữa chừng).
      const s = await startScribe({ signal: d.ac.signal }, {
        onPartial: (t) => write(words.partial(vNow.current, t)),
        onCommit: (t) => write(words.commit(vNow.current, t)),
        onError: (m) => say(m),
        onClose: over,
      });
      if (d.ac.signal.aborted) return;
      if (s) { d.x = s; return; }
    } catch (e) {
      if (d.ac.signal.aborted) return;
      console.warn("[mic] không mở được để đọc chính tả:", (e as Error).message);
      over(); d.ac.abort();
      return say("Không mở được micro: hãy cho phép Synchro dùng micro");
    }
    const SR = (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;
    if (!SR) {
      over();
      return say("Trình duyệt này chưa nhập được bằng giọng nói. Hãy dùng Chrome, Edge hoặc Safari, hoặc gõ tin nhắn");
    }
    const r = new SR();
    // continuous: nghe tiếp qua các khoảng nghỉ, tới khi người dùng bấm dừng (hoặc trình duyệt tự kết thúc).
    r.lang = lang; r.interimResults = true; r.continuous = true;
    // finals: số câu trình duyệt đã chốt và đã ghi vào ô.
    let finals = 0;
    r.onresult = (e) => {
      if (d.ac.signal.aborted) return;
      const all = Array.from(e.results), done = all.filter((x) => x.isFinal).map((x) => x[0].transcript.trim());
      for (; finals < done.length; finals++) if (done[finals]) write(words.commit(vNow.current, done[finals]));
      write(words.partial(vNow.current, all.filter((x) => !x.isFinal).map((x) => x[0].transcript).join("").trim()));
    };
    r.onerror = (e) => { const m = REC_ERR[e.error]; if (m) say(m); };
    r.onend = over;
    d.sr = r;
    try { r.start(); } catch (e) {
      console.warn("[mic] nhận dạng của trình duyệt không chạy:", (e as Error).message);
      over(); say("Không mở được nhận dạng giọng nói, hãy thử lại");
    }
  };
  // Thêm tệp vào tin đang soạn; trả lời báo tên thẻ khác tên tệp (đã báo cho người dùng) để người gọi khỏi báo đè.
  const attach = (list: File[]) => {
    const r = attachFiles(files, list, say);
    setFiles(addKeys(files, r.keys, say));
    if (r.note) say(r.note);
    return r.note;
  };
  const attachRef = useRef(attach);
  attachRef.current = attach;
  // Dán ảnh / tệp từ bộ nhớ tạm (⌘V) như Claude, ChatGPT: thành tệp đính kèm; ảnh dán không tên thì đặt tên theo giờ.
  const paste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const fl = Array.from(e.clipboardData?.files ?? []);
    if (!fl.length) return;
    e.preventDefault();
    const d = new Date(), stamp = `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}.${String(d.getSeconds()).padStart(2, "0")}`;
    const named = fl.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `Ảnh dán ${stamp}${fl.length > 1 ? `-${i + 1}` : ""}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type })));
    attach(named);
  };
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fl = Array.from(e.target.files ?? []);
    if (fl.length) attach(fl);
    e.target.value = "";
  };
  const [projOpen, setProjOpen] = useState(false);
  // Chụp màn hình thật: trình duyệt hỏi chọn màn hình / cửa sổ / tab, chụp một khung hình rồi đính kèm như ảnh tải lên.
  const shot = async () => {
    setMenu(false);
    if (!app.allow("files")) return;
    if (!navigator.mediaDevices?.getDisplayMedia) return say("Trình duyệt này không hỗ trợ chụp màn hình");
    let stream: MediaStream | null = null;
    // Lỗi ở bước nào cũng phải thôi chia sẻ màn hình, không để trình duyệt báo "đang chia sẻ" mãi.
    const off = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const vid = document.createElement("video");
      vid.srcObject = stream; vid.muted = true; await vid.play();
      await new Promise((r) => setTimeout(r, 300));
      const c = document.createElement("canvas");
      c.width = vid.videoWidth; c.height = vid.videoHeight;
      c.getContext("2d")!.drawImage(vid, 0, 0);
      off();
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
      if (!blob) return say("Không chụp được màn hình");
      const d = new Date(), name = `Ảnh chụp màn hình ${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}.${String(d.getSeconds()).padStart(2, "0")}.png`;
      const note = attach([new File([blob], name, { type: "image/png" })]);
      if (!note) say("Đã đính kèm ảnh chụp màn hình");
    } catch (e) { if ((e as Error).name !== "NotAllowedError") say("Không chụp được màn hình"); } finally { off(); }
  };

  const plusMenu = (
        <Menu open={menu} opener={plusBtn}
          className={place.sheet ? `plus-menu plus-sheet${sub ? " has-fly" : ""}`
            : `plus-menu${place.up ? "" : " down"}`}
          style={place.sheet ? undefined : {
            bottom: place.up ? "calc(100% + 8px)" : "auto", top: place.up ? "auto" : "calc(100% + 8px)", left: 0,
            width: 264, transformOrigin: place.up ? "bottom left" : "top left", "--plus-room": `${place.room}px`,
          } as React.CSSProperties}>
          {dk && deskChat ? <DeskPlusItems chat={deskChat} close={() => setMenu(false)} attach={attach} say={say}
            plugins={sub === "plugins"} hasPlugins={deskPlugins > 0}
            onSlash={() => { setV("/"); setSl(""); ta.current?.focus(); }}
            onPlugins={() => setSub(sub === "plugins" ? null : "plugins")} /> : <>
          {(perms?.features.files !== false || waits("files")) && <>
            <button className="menu-item" title={waits("files") ? NEED_VERIFY : undefined}
              onClick={() => { setMenu(false); openUpload(); }}><I.Clip />Tải lên hoặc thêm tệp
              {waits("files") ? lockSc : <span className="sc kbd-hint">⌘U</span>}</button>
            <button className="menu-item" title={waits("files") ? NEED_VERIFY : undefined} onClick={shot}>
              <I.Camera />Chụp ảnh màn hình{waits("files") && lockSc}</button>
          </>}
          </>}
          <button className="menu-item" aria-haspopup="dialog" onClick={openDs}><I.Palette />Làm theo kiểu này…</button>
          {p.onProject && perms?.features.projects !== false && (p.projects?.length ? (
            <>
              <button className="menu-item" aria-expanded={projOpen} onClick={() => setProjOpen(!projOpen)}><I.Layers />Thêm vào dự án<span className="sc">{projOpen ? <I.M icon="Chevron" size={16} /> : <I.M icon="ChevronR" size={16} />}</span></button>
              {projOpen && <div className="cm-list cm-projs">{p.projects.map((pr) => (
                <button key={pr.id} className="menu-item sub" onClick={() => {
                  setMenu(false); setProjOpen(false); p.onProject!(p.project === pr.id ? undefined : pr.id);
                }}>
                  <span className="cv-ell" data-notr>{pr.name}</span>
                  {p.project === pr.id && <span className="ck"><I.Check /></span>}
                </button>))}</div>}
            </>
          ) : <button className="menu-item" onClick={() => { setMenu(false); p.onProject!(undefined); }}><I.Layers />Tạo dự án để thêm vào</button>)}
          {(canSkills || canConn) && <>
            <hr />
            <button className={`menu-item${hubOpen ? " on" : ""}`} aria-haspopup="menu" aria-expanded={hubOpen}
              onClick={() => (hubOpen ? setSub(null) : showSub(hubTab))}>
              <I.Plugins />{hubName}
              <span className="sc"><I.ChevronR size={16} /></span>
            </button>
          </>}
          {waits("connectors") && <button className="menu-item" title={NEED_VERIFY}
            onClick={() => { setMenu(false); app.allow("connectors"); }}><I.Connectors />Connectors{lockSc}</button>}
          {sub === "plugins" && deskChat
            && <PluginMenu chat={deskChat} say={say} onBack={() => setSub(null)} onClose={() => setMenu(false)} />}
          {sub && sub !== "plugins" && (
            <div className="menu cm-fly" role="menu">
              <button className="menu-item cm-back" onClick={() => setSub(sub === "access" ? "conn" : null)}>
                <I.ChevronL size={16} />{sub === "access" ? "Quyền dùng công cụ" : hubName}</button>
              {sub !== "access" && canSkills && canConn && (
                // Hai lựa chọn trong menu (role=menu không chứa được tablist): mục chọn một trong hai, phím mũi tên của
                // menu đi qua chúng như mọi mục khác.
                <div className="seg cm-tabs" role="group" aria-label="Skill & Connectors">
                  {(["skills", "conn"] as const).map((k) => (
                    <button key={k} role="menuitemradio" aria-checked={sub === k} className={sub === k ? "on" : ""}
                      onClick={() => pickTab(k)}>
                      {k === "skills" ? trc("Skill", "tên mục") : "Connectors"}</button>))}
                </div>)}
              {sub === "skills" && (<>
                {/* Như Claude: ô tìm ở đầu danh sách. Chưa gõ: skill và thư viện bạn tự cài; gõ: tìm cả thư viện của danh mục skill (vài nghìn). */}
                {skl && skl.length > 8 && <div className="cm-find"><I.Search size={16} />
                  <input autoFocus={!place.sheet} value={skq} onChange={(e) => setSkq(e.target.value)}
                    placeholder="Tìm skill hoặc thư viện" aria-label="Tìm skill hoặc thư viện" /></div>}
                <div className="cm-list">
                  {skl === null ? <div className="cm-empty"><Spinner className="art-spin sm" /></div> : !skl.length
                    ? <div className="cm-empty">Chưa có skill nào đang bật</div>
                    : (() => { const q = skq.trim().toLowerCase(); const l = (q ? [...skl, ...skCat].filter((k) => k.label.toLowerCase().includes(q) || k.id.includes(q)) : skl.filter((k) => !k.cat)).slice(0, 60); return l.length ? l : [null]; })().map((k) => { if (!k) return <div key="none" className="cm-empty">Không có skill hoặc thư viện nào khớp</div>; const on = picks.some((x) => x.id === k.id); return (
                      <button key={k.id} className="menu-item" role="menuitemcheckbox" aria-checked={on} onClick={() => { setPicks(on ? picks.filter((x) => x.id !== k.id) : [...picks, { id: k.id, label: k.label }]); setMenu(false); setSub(null); ta.current?.focus(); }}>
                        {k.lib ? <I.Plugins /> : <I.Scroll />}<span className="cv-ell" data-notr>{k.label}</span>{on && <span className="ck"><I.Check /></span>}
                      </button>); })}
                </div>
                <hr />
                <button className="menu-item" onClick={() => { setMenu(false); setSub(null); p.goCustom(); }}>
                  <I.Sliders />Quản lý skill</button>
                <button className="menu-item" onClick={() => {
                  setMenu(false); setSub(null);
                  // Bộ nhớ phiên bị chặn (chế độ riêng tư nghiêm): vẫn mở Kho kỹ năng, chỉ không nhớ tab Khám phá.
                  try { sessionStorage.setItem("hub-tab", "discover"); } catch {}
                  p.goCustom(); window.dispatchEvent(new Event(HUB_DISCOVER));
                }}><I.AppsPlus />Duyệt skill</button>
              </>)}
              {sub === "conn" && (<>
                <div className="cm-list">
                  {cx === null ? <div className="cm-empty"><Spinner className="art-spin sm" /></div> : cx.err
                    ? <div className="cm-empty cm-err"><span>Không tải được</span><span className="cm-dot">·</span>
                    <button className="cn-link" onClick={() => { setCx(null); void loadCx(); }}>Thử lại</button></div>
                    : <>
                    {cx.composio && (() => {
                      const k = cx.composio, c = k.connector, live = k.state === "linked" && c?.status === "ok", on = live && !!c?.enabled;
                      const note = k.state === "unlinked" ? "Chưa liên kết" : k.state === "blocked" ? "Không được phép" : live ? "" : "Cần liên kết lại";
                      return (
                        <div className="menu-item cm-conn cm-cx">
                          <ConnLogo logo="composio" color="#5B4BDB" name="Composio" size={20} /><span className="cv-ell" data-notr>Composio</span>{note && <span className={`cm-cnt${k.state !== "blocked" ? " cm-dup" : ""}`} title={note}>{note}</span>}
                          {live && c
                            ? <button className={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={`${on ? "Tắt" : "Bật"} Composio`} onClick={() => cxPatch(c.id, { enabled: !c.enabled })} />
                            : <button className="cn-link cm-rec" onClick={() => { setMenu(false); setSub(null); (p.goConnectors ?? p.goCustom)(); }}>{k.state === "blocked" ? "Xem" : "Liên kết"}</button>}
                        </div>);
                    })()}
                    {cx.connectors.map((c) => { const on = c.enabled && !c.adminBlocked && c.status === "ok"; return (
                      <div key={c.id} className="menu-item cm-conn">
                        <ConnLogo logo={c.logo} color={c.color} icon={c.icon} site={c.site} name={c.name} size={20} /><span className="cv-ell" data-notr>{c.name}</span>
                        {c.status !== "ok" && !c.adminBlocked
                          ? <ReconnectLink c={c} say={say} onDone={loadCx} onManage={() => { setMenu(false); setSub(null); (p.goConnectors ?? p.goCustom)(); }} />
                          : <button className={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={`${on ? "Tắt" : "Bật"} ${c.name}`} disabled={c.adminBlocked} onClick={() => cxPatch(c.id, { enabled: !c.enabled })} />}
                      </div>); })}
                    {!cx.composio && !cx.connectors.length && <div className="cm-empty">Chưa kết nối connector nào</div>}
                  </>}
                </div>
                <hr />
                <button className="menu-item"
                  onClick={() => { setMenu(false); setSub(null); (p.goConnectors ?? p.goCustom)(); }}>
                  <I.Sliders />Quản lý connectors</button>
                <button className="menu-item" aria-haspopup="menu" onClick={() => openSub("access")}
                  disabled={!cx?.connectors.length && !cxMain}>
                  <I.ShieldCheck />Quyền dùng công cụ<span className="sc"><I.ChevronR size={16} /></span></button>
              </>)}
              {sub === "access" && cx && (() => {
                const live = [...(cxMain ? [cxMain] : []), ...cx.connectors].filter((c) => c.status === "ok" && !c.adminBlocked);
                const cur = (ro: boolean) => { const ps = new Set(live.flatMap((c) => c.tools.filter((t) => t.readOnly === ro).map((t) => t.perm))); return ps.size === 1 ? [...ps][0] : null; };
                const set = async (kind: "read" | "write", perm: string) => { for (const c of live) await cxPatch(c.id, { group: { kind, perm } }); say("Đã đổi quyền dùng công cụ cho mọi connector"); };
                const opt = (kind: "read" | "write", perm: string, label: string) => <button key={kind + perm} className="menu-item" role="menuitemradio" aria-checked={cur(kind === "read") === perm} onClick={() => set(kind, perm)}>{label}{cur(kind === "read") === perm && <span className="ck"><I.Check /></span>}</button>;
                return (<>
                  <div className="cm-h">Công cụ chỉ đọc</div>
                  {opt("read", "allow", "Tự dùng")}{opt("read", "ask", "Hỏi trước")}
                  <hr />
                  <div className="cm-h">Công cụ thay đổi dữ liệu</div>
                  {opt("write", "ask", "Hỏi trước")}{opt("write", "allow", "Tự dùng")}{opt("write", "block", "Chặn")}
                </>);
              })()}
            </div>
          )}
        </Menu>
  );
  const plus = (
    <div ref={ref}>
      <input ref={fileIn} type="file" accept={UPLOAD_ACCEPT} multiple hidden onChange={pick} />
      <button ref={plusBtn} className="icon-btn" onClick={() => (menu ? setMenu(false) : openPlus())} aria-label="Thêm"
        aria-haspopup="menu" aria-expanded={menu}><I.Plus /></button>
        {place.sheet ? createPortal(
          // Nằm ngoài DOM của ô soạn nên bấm trong tấm không bị tính là bấm ra ngoài (FLOATING). Sự kiện React vẫn nổi
          // lên ô soạn: chặn lại, không thì chạm lớp che là ô soạn nhận tiêu điểm và bật bàn phím ảo.
          <div className="plus-root" {...{ [FLOATING]: "" }} onMouseDown={(e) => e.stopPropagation()}>
            <Fade show={menu} ms={140}>
              <div className="plus-scrim" aria-hidden onClick={() => { setMenu(false); setSub(null); }} />
            </Fade>
            {plusMenu}
          </div>, document.body) : plusMenu}
        {dsOpen && <DesignStylePop open onClose={closeDs} onPick={setDchip} files={files} brief={v} say={say}
          anchor={ref} />}
    </div>
  );

  // Đang chạy và ô trống: nút Dừng (data-stop: mũi tên không nổi lên như lúc nút gửi hiện ra). Nút chỉ là tấm mực,
  // không vòng màu nào quanh mép.
  const stopping = busy && !(v.trim() && p.onSteer);
  const sendBtn = (
    <button className="send" data-stop={stopping || undefined} disabled={!busy && !canSend}
      onClick={busy ? (stopping ? onStop : () => submit()) : () => submit()}
      aria-label={busy ? (stopping ? "Dừng" : "Gửi thêm") : "Gửi"}>
      {busy ? <I.M icon={stopping ? "Stop" : "Arrow"} /> : dock ? <I.M icon="Enter" /> : <I.M icon="Arrow" />}
    </button>
  );
  const micBtn = <MicPicker say={say} rec={rec} onMic={mic} />;
  const modelPicker = <ModelPicker model={model} setModel={setModel} />;
  // Thẻ = chip skill đã chọn + tệp đính kèm, theo đúng thứ tự đó. Quá CHIP_LIMIT thẻ: dải một hàng chỉ hiện CHIP_LIMIT thẻ rồi "+N".
  const cards = [
    ...(dchip ? [<DesignChipCard key="sty-chip" chip={dchip} onRemove={() => setDchip(null)} />] : []),
    ...picks.map((k) => <span key={"pk-" + k.id} className="pick-chip">{k.id.startsWith("lib-") ? <I.Plugins size={16} /> : <I.Scroll size={16} />}<span className="cv-ell" data-notr>{k.label}</span><button className="icon-btn" aria-label={`Bỏ skill ${k.label}`} onClick={() => setPicks(picks.filter((x) => x.id !== k.id))}><I.X size={12} /></button></span>),
    ...files.map((f, i) => <FileCard key={"fc-" + f + i} name={f} fid={getStatus(f)?.id} onOpen={() => fm.show(f, getStatus(f)?.id)} onContextMenu={(e) => fm.open(e, f, undefined, getStatus(f)?.id)} onRemove={() => { if (!heldElsewhere(f, draftKey)) abortFile(f); setFiles(files.filter((_, j) => j !== i)); }} />),
  ];
  // U2: dải một hàng chỉ dựng những thẻ hiện trọn được rồi "+N" ở mép phải, bấm thì trải lưới (ui/attachstrip.tsx, dùng chung với Synchro Code).
  const strip = cards.length > 0
    && <AttachStrip cards={cards} open={chipsOpen} setOpen={setChipsOpen} lead={fm.node} />;
  const chips = strip;
  // Thư mục kết nối với đoạn chat: hàng riêng ngay dưới ô soạn tin (chỉ trong app).
  const folderBar = deskChat
    ? <FolderBar chat={deskChat} folders={deskFolders} say={say} inc={!!p.deskInc} /> : null;

  if (dock)
    return (<>
      <div className="composer" style={{ flexWrap: "wrap" }} onMouseDown={boxDown}>
        {chips && <div style={{ width: "100%" }}>{chips}</div>}
        {slashMenu}
        {deskWatch}
        {atMenu}
        {plus}
        <textarea ref={ta} rows={1} aria-label="Tin nhắn cho Synchro" value={v} placeholder={ph}
          onChange={(e) => typed(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onKeyDown={keys} onPaste={paste} onBlur={() => setAt(null)} style={{ flex: 1 }} />
        {p.extra}
        {micBtn}
        {!canSend && !busy && p.onVoice ? <button className="icon-btn vm-open" data-tip="Trò chuyện bằng giọng nói" onClick={p.onVoice} aria-label="Trò chuyện bằng giọng nói"><I.Wave /></button> : sendBtn}
      </div>
      {folderBar}
    </>);

  return (<>
    <div className="composer" onMouseDown={boxDown}>
      {chips}
      {slashMenu}
      {deskWatch}
      {atMenu}
      <textarea ref={ta} rows={1} aria-label="Tin nhắn cho Synchro" value={v} placeholder={ph}
        onChange={(e) => typed(e.target.value, e.target.selectionStart ?? e.target.value.length)}
        onKeyDown={keys} onPaste={paste} onFocus={() => setFoc(true)}
        onBlur={() => { setFoc(false); setAt(null); }} autoFocus={!p.focusPlaceholder} />
      <div className="comp-row">
        {plus}
        <div className="model">
          {modelPicker}
          {micBtn}
          {canSend ? sendBtn : <button className="icon-btn vm-open" data-tip="Trò chuyện bằng giọng nói" onClick={p.onVoice ?? mic} aria-label="Trò chuyện bằng giọng nói"><I.Wave /></button>}
        </div>
      </div>
    </div>
    {folderBar}
  </>);
});

// Lời chào và tên gọi tách riêng: lời chào dịch theo giao diện, tên giữ nguyên. Tên gọi là chữ cuối của tên rút gọn
// như ở thanh bên ("Lâm Tùng" -> "Tùng"); chữ cuối của cả họ tên thì ra "nghiệm" viết thường, hay "Tra" của
// "Lan Kiểm Tra" trong khi thanh bên ghi "Lan".
function greeting(call: string): [string, string] {
  const n = callName(call);
  const h = new Date().getHours();
  if (h < 5) return ["Khuya rồi, bạn chưa ngủ à?", ""];
  if (h < 11) return ["Chào buổi sáng", n];
  if (h < 14) return ["Chào buổi trưa", n];
  if (h < 18) return ["Chiều tốt lành", n];
  return ["Tối rồi, mọi thứ thế nào?", ""];
}

// Lời chào hiện từng chữ: mỗi chữ nổi lên từ mờ (synchro-ds.css, .sy-word). Chỉ sáu chữ đầu của cả dòng được làm mờ
// (filter là hoạt ảnh đắt, ngoại lệ chỉ cho tới sáu chữ): chữ thứ bảy trở đi (lời chào dài cộng tên gọi nhiều chữ) chỉ
// nổi lên (.nb). Dấu cách vẫn là nút chữ thật giữa các chữ, nên FitLine đo và xuống dòng như cũ. Chữ đã dịch bằng tr
// và đánh dấu data-notr: bộ dịch cả trang dịch từng nút chữ, cắt thành từng chữ thì nó không còn thấy cả câu để dịch.
// Khóa theo chính chữ: chữ đổi (lời chào nạp xong, đổi ngôn ngữ) thì chữ mới hiện lại từ đầu.
const BLUR_WORDS = 6;
function Words({ text, from = 0 }: { text: string; from?: number }) {
  return text.split(" ").filter(Boolean).map((w, i) => (
    <Fragment key={`${i}-${w}`}>{i > 0 && " "}
      <span className={`sy-word${from + i >= BLUR_WORDS ? " nb" : ""}`} data-notr
        style={{ "--i": Math.min(from + i, BLUR_WORDS - 1) } as React.CSSProperties}>{w}</span></Fragment>));
}

// Lời chào luôn một dòng như khung chờ lúc mở app (.boot-greet một dòng, ui/skeleton.tsx): câu dài (lời chào lúc khuya, bản tiếng Anh, tên dài)
// ở màn hẹp thu nhỏ cỡ chữ cho vừa thay vì xuống hai dòng, giữ nguyên chiều cao dòng, nên lời chào và ô soạn tin không xê dịch so với khung chờ.
// Trước đây từ 0 giờ tới 5 giờ, ở 375px "Khuya rồi, bạn chưa ngủ à?" xuống hai dòng: lời chào lệch 15px, ô soạn tin bị đẩy xuống.
// Đo lại khi khung đổi bề rộng (ResizeObserver trên cả chữ lẫn khung) và khi chữ đổi: bộ dịch đổi chữ sau khi vẽ, đổi ngôn ngữ, đổi tên gọi.
// Chữ đã thu nhỏ (nowrap) thì đổi sang câu dài hơn không làm hộp đổi cỡ (.greet-t là mục flex min-width:0, chữ chỉ tràn bên trong), ResizeObserver
// không báo: theo dõi chính nút chữ bằng một MutationObserver nhỏ chỉ trên span này. Không dùng domwatch: thêm loại characterData ở đó thì lúc đổi
// ngôn ngữ bộ dịch nhận lại bản ghi do chính lần dịch cả trang của nó ghi ra. Vừa sẵn thì không đổi gì.
function FitLine({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current, box = el?.parentElement;
    if (!el || !box) return;
    const fit = () => {
      const st = el.style;
      st.fontSize = ""; st.lineHeight = ""; st.whiteSpace = "nowrap";
      const cs = getComputedStyle(el), right = box.getBoundingClientRect().right - (parseFloat(getComputedStyle(box).paddingRight) || 0);
      const avail = right - el.getBoundingClientRect().left, need = el.scrollWidth, fs = parseFloat(cs.fontSize);
      if (need <= avail + 0.5 || !fs || avail <= 0) { st.whiteSpace = ""; return; }
      const size = Math.floor(((fs * avail) / need) * 2) / 2;
      // Quá dài (tên rất dài): thu nhỏ quá thì khó đọc, để xuống dòng như trước.
      if (size < fs * 0.6) { st.whiteSpace = ""; return; }
      st.lineHeight = cs.lineHeight;
      st.fontSize = `${size}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el); ro.observe(box);
    const mo = new MutationObserver(fit);
    mo.observe(el, { subtree: true, childList: true, characterData: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  return <span ref={ref} className={className}>{children}</span>;
}

/** Nút đi kèm dòng thông báo (ví dụ "Mở đoạn chat" khi Autopilot xong một việc). */
type ToastAct = { label: string; run: () => void };
/** n: số thứ tự lần báo (báo lại cùng một câu vẫn là lần mới, tính giờ lại); ms: thời gian hiện. */
type ToastMsg = { text: string; act?: ToastAct; ms: number; n: number };
// Câu cũ lùi ra sau rồi tan trong khoảng này (--sy-dur-3 của hoạt ảnh .toast.back).
const TOAST_BACK_MS = 420;
function Toast({ msg, onDone }: { msg: ToastMsg; onDone: () => void }) {
  const [shown, setShown] = useState(msg);
  const [back, setBack] = useState<ToastMsg | null>(null);
  const [out, setOut] = useState(false);
  const [hold, setHold] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const wait = useUnderMenu(box, !!shown.text && !out);
  // Câu mới thay câu đang hiện: câu cũ lùi ra sau (.toast.back) để người đọc thấy có câu mới; cùng câu thì chỉ tính
  // giờ lại. Con trỏ đang nằm trên thông báo cũ không giữ thông báo mới (pointerleave không tới khi phần tử bị gỡ).
  if (msg.text && msg.n !== shown.n) {
    if (shown.text && !out && shown.text !== msg.text) setBack(shown);
    setShown(msg); setOut(false); setHold(false);
  }
  useEffect(() => {
    if (msg.text) return;
    setOut(true);
    const t = setTimeout(() => setShown((s) => ({ ...s, text: "" })), 180);
    return () => clearTimeout(t);
  }, [msg.text]);
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setBack(null), TOAST_BACK_MS);
    return () => clearTimeout(t);
  }, [back]);
  // Tự ẩn sau ms. Rê chuột lên thông báo có nút thì dừng đếm (vạch thời gian cũng dừng, CSS) để kịp bấm.
  const left = useRef(0);
  useEffect(() => { left.current = shown.ms; }, [shown.n, shown.ms]);
  useEffect(() => {
    if (!shown.text || out || hold || wait) return;
    const t0 = Date.now(), t = setTimeout(onDone, left.current);
    return () => { clearTimeout(t); left.current -= Date.now() - t0; };
  }, [shown.n, shown.text, out, hold, wait, onDone]);
  if (typeof document === "undefined" || (!shown.text && !back)) return null;
  const a = shown.act;
  // Gắn vào cuối <body>, trên mọi lớp phủ: thông báo (vd. lỗi kết nối connector) không bị hộp đang mở che mất.
  return createPortal(<>
    {back && <div className="toast back" key={`b${back.n}`} aria-hidden><span>{back.text}</span></div>}
    {shown.text && (
      <div ref={box} className={`toast ${a ? "act" : ""} ${out ? "out" : ""} ${wait ? "wait" : ""}`} key={shown.text}
        role="status"
        onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)}>
        <span>{shown.text}</span>
        {a && <button type="button" className="btn" onClick={() => { a.run(); onDone(); }}>{a.label}</button>}
        <span className="sy-timer" key={shown.n} aria-hidden
          style={{ "--t": `${shown.ms}ms` } as React.CSSProperties} />
      </div>
    )}
  </>, document.body);
}

// Phần cần cả danh sách hay nội dung đoạn chat (trang dự án, bảng lệnh ⌘K, hộp chia sẻ, chế độ giọng nói) tự đăng ký kho, chỉ trong lúc đang
// mở: Home không đăng ký danh sách đoạn chat nên mẩu chữ đang chảy không vẽ lại cả trang (blueprint B2 bước 7).
function ProjectsFor(p: Omit<React.ComponentProps<typeof ProjectsPage>, "chats">) { const chats = useChats(); return <ProjectsPage {...p} chats={chats} />; }
function ProjectFor(p: Omit<React.ComponentProps<typeof ProjectPage>, "chats">) { const chats = useChats(); return <ProjectPage {...p} chats={chats} />; }
function PaletteFor(p: Omit<React.ComponentProps<typeof CommandPalette>, "chats">) {
  const chats = useChats();
  const visible = useMemo(() => chats.filter((c) => !c.inc), [chats]);
  return <CommandPalette {...p} chats={visible} />;
}
function ShareFor(p: Omit<React.ComponentProps<typeof ShareModal>, "chat">) { const chat = useChatStore(selectCurChat); return chat ? <ShareModal {...p} chat={chat} /> : null; }
// Câu trả lời mới nhất của đoạn chat đang mở: chế độ giọng nói đọc nó (chỉ đăng ký khi đang mở chế độ này).
function VoiceFor(p: Omit<React.ComponentProps<typeof VoiceMode>, "reply">) {
  const lastAi = useChatStore((s) => selectCurChat(s)?.msgs.filter((m) => m.role === "ai").at(-1));
  return <VoiceMode {...p} reply={lastAi ? { text: lastAi.failed ? tr(chatError(lastAi.err).text) : stripAppliedNotes(lastAi.text), time: lastAi.time ?? 0 } : null} />;
}
// Dải cảnh báo trình duyệt hết chỗ: tự đăng ký trạng thái đồng bộ (đổi sau mỗi lần đẩy lên máy chủ), không làm Home vẽ lại.
function SyncWarn({ onExport }: { onExport: () => void }) {
  const st = useSyncStatus();
  if (!st.risk) return null;
  return <div className="sync-warn" role="alert" ref={toastBelow}><I.InfoCircle size={16} /><span>{tr("Trình duyệt đã hết chỗ và máy chủ chưa nhận được bản mới nhất của")} {st.pending + st.tooBig} {tr("mục. Đừng đóng trang trước khi xuất dữ liệu.")}</span><button className="btn" onClick={onExport}>{tr("Xuất dữ liệu")}</button></div>;
}

export default function Home({ boot }: { boot?: BootData | null }) {
  countRender("Home");
  // Giữ khung chờ tới khi từ điển của ngôn ngữ đang dùng về (tải riêng từng thứ tiếng, i18n.tsx): không nháy chữ sai ngôn ngữ.
  // langVer: đổi ngôn ngữ thì tăng, cho deps của phần tử đã memo có chữ tr() (khối soạn tin ở đáy đoạn chat).
  const langVer = useLangVer(), langReady = langVer > 0;
  // Gói khởi động dựng sẵn ở máy chủ (app/page.tsx, blueprint A3): dùng một lần lúc mở trang thay cho /api/auth/me và các lệnh hỏi đầu.
  // Đã biết tài khoản ngay lúc hydrate: bắt đầu hỏi đoạn chat mới song song, không chờ trang dựng xong (chatsync.ts prefetchChats).
  const bootRef = useRef(boot ?? null);
  // Kho đã gieo từ gói khởi động (uid, lúc gieo): lần hỏi đầu của danh sách model / khả năng bỏ qua (xem các hiệu ứng refreshModels, loadCaps).
  const bootSeeded = useRef<{ uid: string; at: number; models: boolean; caps: boolean } | null>(null);
  const seededNow = (uid: string, k: "models" | "caps") => { const sd = bootSeeded.current; return !!sd && sd.uid === uid && sd[k] && Date.now() - sd.at < 10_000; };
  // Hỏi đoạn chat sớm, cài đặt hiển thị trên <html>, gợi ý / khung nổi / khả năng truy cập (homehooks.ts).
  usePageSetup(boot);
  // Họ tên và tên gọi đã lưu (Cài đặt → Tài khoản). Không có tên mặc định của ai: chưa có thì lấy từ tên tài khoản (xem name / call bên dưới).
  const [namePref, setName] = usePref("name", "");
  const [, setAcct] = usePref("acct", "");
  const [callPref, setCall] = usePref("call", "");
  const [, setWork] = usePref("work", "");
  const [ins, setIns] = usePref("ins", "");
  const [notif] = usePref("notif", [false, true, true, true]);
  const { caps } = useCaps();
  // Artifact đang viết: tự mở khung xem ở mọi trang (khung đoạn chat chỉ gắn ở trang chat), như trước khi tách Thread.tsx.
  useLiveArtFollow(!!caps.art);
  const [vlang] = usePref("vlang", "Vietnamese");
  usePref("uilang", "vi");
  const [vspeed] = usePref("vspeed", "Normal");
  const [vvoice] = usePref("vvoice", "");
  const [breakH] = usePref("breakH", "–");
  const [breakM] = usePref("breakM", "–");
  const [qdays] = usePref<number[]>("qdays", []);
  const [qtimes] = usePref<Record<number, [string, string]>>("qtimes", {});
  type Gc = { title: string; text: string; ok: string; fn: () => void; safe?: boolean };
  const [gc, setGc] = useState<Gc | null>(null);
  const [view, setViewNow] = useState<View>("new");
  // Đổi không gian có cảnh chuyển khi ui/motion.ts đã nạp (motionhook.ts). So với không gian vừa xin (chưa chắc
  // đã vẽ): hai lần đổi liền nhau trong một nhịp không mở hai cảnh chuyển, xin lại đúng không gian đang có thì không
  // chuyển cảnh.
  const wantView = useRef<View>("new");
  const setView = useCallback((v: View) => {
    const swap = motionHook.swap, same = v === wantView.current;
    wantView.current = v;
    if (swap && !same) swap("space", () => setViewNow(v));
    else setViewNow(v);
  }, []);
  // Mỗi lần React vẽ xong: cảnh chuyển đang chờ trang mới thì chụp được rồi.
  useLayoutEffect(() => { motionHook.ready?.(); });
  const [open, setOpen] = useState(true);
  const openRef = useRef(open);
  openRef.current = open;
  // Màn hình hẹp (điện thoại): thanh bên là ngăn kéo trượt đè lên nội dung, mặc định đóng, chọn mục xong tự đóng.
  const narrow = () => typeof window !== "undefined" && window.matchMedia(NARROW).matches;
  // drawerSeen: trước nhịp này "open" chỉ là giá trị khởi tạo (true) chưa từng hiện ra ở điện thoại; không có nó thì
  // lớp phủ mờ dần ngay lúc trang nạp dù ngăn kéo chưa bao giờ mở.
  const [drawerSeen, setDrawerSeen] = useState(false);
  useEffect(() => { if (narrow()) setOpen(false); setDrawerSeen(true); }, []);
  // Lớp phủ của ngăn kéo còn lại thêm một nhịp trượt ra (--sy-dur-drawer-out 380ms) để mờ dần cùng lúc ngăn kéo.
  const scrim = useLinger(open && drawerSeen ? true : null, 380);
  // Ngăn kéo điện thoại mở là một hộp thoại: trang phía sau inert (Tab không rơi xuống dưới lớp phủ) và tiêu điểm vào
  // ngăn kéo (nút mở ở thanh trên vừa biến mất, không thì tiêu điểm rơi về <body>).
  const drawer = open && drawerSeen && narrow();
  useEffect(() => {
    if (!drawer) return;
    const side = document.querySelector<HTMLElement>(".app>aside.sidebar");
    if (!side || side.contains(document.activeElement)) return;
    side.querySelector<HTMLElement>(".side-mark")?.focus({ preventScroll: true });
  }, [drawer]);
  // Khung trang hẹp lại dưới 860px khi bảng đoạn chat đang mở (kéo nhỏ cửa sổ, hay Synchro Desktop mở khung Terminal /
  // Tệp bên phải): bảng thành bảng nổi có lớp phủ che cả ô soạn tin. Tự thu lại; rộng ra thì mở lại như trước.
  const sideNarrow = useRef(false);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const onChange = () => {
      if (mq.matches && openRef.current) { sideNarrow.current = true; setOpen(false); }
      else if (!mq.matches && sideNarrow.current) { sideNarrow.current = false; setOpen(true); }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => startWarmPing(), []);
  // Đoạn chat, dự án, đoạn chat đang mở, lượt đang chạy, tin chờ gửi nằm ở kho ui/chatstore.client.ts (blueprint B2).
  // Các hàm đặt giá trị dùng như setState của React và không bao giờ đổi, nên lấy thẳng từ kho. Home đọc qua useChatState (cùng nhịp vẽ với useState).
  // Home không đăng ký cả danh sách đoạn chat (blueprint B2 bước 7): mẩu chữ đang chảy chỉ vẽ lại khung đoạn chat (Thread.tsx).
  // Home cần gì về đoạn chat đang mở thì lấy phần không có tin nhắn (meta); hàm xử lý đọc bản mới nhất từ kho lúc chạy (chatsRef, curChat).
  const projects = useChatState((s) => s.projects);
  const cur = useChatState((s) => s.cur);
  const meta = useChatState(selectChatMeta, sameFields);
  const { setChats, setProjects, setCur, setRunning, setQueued, setBusy: setBusyOf, patch } = useChatStore.getState();
  const chatsRef = useMemo(() => ({ get current() { return useChatStore.getState().chats; } }), []);
  const curChat = () => selectCurChat(useChatStore.getState());
  // Home gắn lại sau khi đã gỡ khỏi trang: kho về trạng thái ban đầu như useState trước đây, không mang theo dấu "đang chạy", đoạn chat đang mở
  // của lần trước. Chỉ lần gắn thật (ref mới): Fast Refresh khi sửa mã và lần chạy hiệu ứng thứ hai của StrictMode giữ ref nên không xóa gì,
  // như useState được giữ. Đặt trước mọi hiệu ứng ghi vào kho (khởi động, tải đoạn chat đã lưu).
  const freshMount = useRef(true);
  useEffect(() => { if (!freshMount.current) return; freshMount.current = false; useChatStore.getState().reset(); resetUi(); }, []);
  const curRef = useRef(cur);
  curRef.current = cur;
  // Công cụ connector đang chờ người dùng duyệt: thẻ hiện cuối cuộc trò chuyện đang trả lời.
  const [approval, setApproval] = useState<{ chat: number | null; calls: ApprovalCall[]; resolve: (d: ApprovalAnswer) => void } | null>(null);
  const approvalRef = useRef(approval);
  approvalRef.current = approval;
  // Bảng lệnh ⌘K và hộp thoại cần mở tức thì: tải sẵn khi trang đã rảnh.
  useEffect(() => {
    const t = setTimeout(() => { CommandPalette.preload(); Confirm.preload(); }, 4000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    setApprover((calls, conv) => new Promise((resolve) => {
      const chat = conv !== undefined && Number.isFinite(Number(conv)) ? Number(conv) : curRef.current;
      setApproval({ chat, calls, resolve });
      // Dòng đang làm nói đúng việc đang chờ; lượt chạy tiếp thì máy chủ báo việc mới và dòng tự đổi.
      if (chat !== null) {
        patch(chat, (ms) => ms.map((m, i) => (i === ms.length - 1 && m.role === "ai" && !m.done
          ? { ...m, prog: "Đang chờ bạn duyệt" } : m)));
      }
    }));
    return () => setApprover(null);
  }, [patch]);
  const [curProj, setCurProj] = useState<number | null>(null);
  // Dự án chọn từ khung soạn trước khi gửi tin đầu tiên của đoạn chat mới.
  const [nextProj, setNextProj] = useState<number | undefined>(undefined);
  // Đoạn chat đang có câu trả lời chạy (lượt chạy ở máy chủ, theo dõi qua SSE). Chuyển sang mục khác (Speech, Code…), mở đoạn chat khác
  // hay đoạn chat mới đều không dừng nó: câu trả lời vẫn chạy và hiện đủ khi quay lại; chỉ nút Dừng mới hủy.
  const running = useChatState((s) => s.running);
  // busy: đoạn chat đang mở có câu trả lời đang chạy (ô soạn tin thành "Nhắn thêm", nút Dừng…).
  const busy = view === "chat" && cur !== null && running.has(cur);
  const viewRef = useRef(view);
  viewRef.current = view;
  const fm = useFileMenu((m) => say(m));
  const [modal, setModal] = useState<null | "settings" | "lang" | "proj" | "search" | "share" | "upgrade" | "keys" | "logout" | "upload">(null);
  const [userMenu, setUserMenu] = useState(false);
  // Cài đặt Synchro Code: không hỏi lúc mở trang (blueprint A3.5). Hỏi khi mở Code, hoặc lúc trang đã rảnh nếu máy này có phiên Code
  // (đồng bộ danh sách phiên, trạng thái đang chạy ở thanh bên vẫn như trước).
  const [cpWant, setCpWant] = useState(false);
  const cpPage = useCodePrefs(cpWant);
  // Độ rộng khung hội thoại (Cài đặt → Chung → Giao diện): áp cho khung chat và Synchro Code.
  const [tw] = usePref<"narrow" | "medium" | "wide">("threadWidth", "medium");
  useEffect(() => { document.documentElement.dataset.tw = tw; }, [tw]);
  const [spTool, setSpTool] = usePref<SpeechTool>("spTool", "home");
  const [spOpen, setSpOpen] = usePref("spOpen", false);
  // Rời Speech sang mục khác thì tự thu gọn danh sách công cụ.
  useEffect(() => { if (view !== "speech") setSpOpen(false); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const [delId, setDelId] = useState<number | null>(null);
  const delInc = useChatState((st) => delId !== null && !!st.chats.find((c) => c.id === delId)?.inc);
  const [delArts, setDelArts] = useState(false);
  const [delProj, setDelProj] = useState<number | null>(null);
  const [theme, setThemeS] = useState("light");
  const [banner, setBanner] = useState(true);
  const [tab, setTab] = useState(0);
  const [tplMode, setTplMode] = useState<TplKey | null>(null);
  const [toast, setToast] = useState<ToastMsg>({ text: "", ms: 0, n: 0 });
  const [model, setModel] = useState("");
  const models = useModels();
  const [settingsTab, setSettingsTab] = useState("General");
  const [incog, setIncog] = useState(false);
  // Tệp đang chờ gửi của từng nơi soạn tin (draft.ts); files, setFiles là của nơi đang mở.
  const [filesBy, setFilesBy] = useState<Record<string, string[]>>({});
  const draftAt = useRef("new");
  // Trang không có ô soạn (Artifacts…): tệp thả vào thuộc về ô soạn gần nhất, nếu nơi đó còn.
  const lastDraft = () => {
    const k = draftAt.current;
    const there = projects.some((p) => `p${p.id}` === k) || chatsRef.current.some((c) => String(c.id) === k);
    return there ? k : "new";
  };
  const draftKey = view === "chat" && cur !== null ? String(cur) : view === "project" ? `p${curProj}`
    : view === "new" || view === "chat" ? "new" : lastDraft();
  draftAt.current = draftKey;
  const files = filesBy[draftKey] ?? NO_FILES;
  const setFiles = useCallback((f: React.SetStateAction<string[]>, key = draftAt.current) => setFilesBy((m) =>
    ({ ...m, [key]: typeof f === "function" ? f(m[key] ?? NO_FILES) : f })), []);
  const [prefill, setPrefill] = useState<Prefill>({ t: "", n: 0 });
  const [greet, setGreet] = useState<[string, string]>(["", ""]);
  const [copied, setCopied] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [me, setMe] = useState<AuthUser | null | undefined>(undefined);
  const name = namePref.trim() || me?.profile.fullName?.trim() || me?.name || "";
  const call = callPref.trim() || me?.profile.nickname?.trim() || shortName(name);
  // Màn chờ lúc mở app: mở thẳng một đoạn chat (#c=…) thì vùng chính chờ dạng tin nhắn thay vì lời chào (đặt sau khi gắn để khớp bản dựng ở máy chủ).
  const [bootChat, setBootChat] = useState(false);
  useEffect(() => { if (/^#c=/.test(location.hash)) setBootChat(true); }, []);
  // Đã qua màn chờ: bỏ dấu "mở thẳng đoạn chat" của lệnh trong <head> (layout.tsx), lần màn chờ sau (đổi tài khoản…) theo bootChat.
  useEffect(() => { if (me !== undefined) document.documentElement.removeAttribute("data-boot-chat"); }, [me]);
  const [providers, setProviders] = useState<Providers>();
  const [signupOpen, setSignupOpen] = useState(true);
  // Máy chủ chưa có khóa ElevenLabs: thành viên không thấy mục Speech (không có gì để dùng, và họ không thêm khóa được); quản trị viên vẫn thấy để biết phải thêm khóa.
  const [authLeaving, setAuthLeaving] = useState(false);
  // Phim giới thiệu cho tài khoản mới (ui/introfilm.tsx): giữ màn đăng nhập tới khi phim phủ kín màn hình. Vào app (từ phim hoặc từ lời
  // chào khi đăng nhập lại): logo bay về chỗ, trang chủ lắp lại quanh đó (ui/handoff.ts); reveal giấu logo thật của app tới khi bản sao
  // bay tới — "film": cả chữ "synchro" ở đầu thanh bên (chữ của khung cuối phim bay về đó), "login": chỉ biểu tượng cạnh lời chào.
  const [intro, setIntro] = useState(false);
  const [authHold, setAuthHold] = useState(false);
  const [reveal, setReveal] = useState<"" | "film" | "login">("");
  // Hồ sơ trên máy chủ là nguồn chính; các ô trong Cài đặt → Tài khoản đọc từ đây.
  const syncProfile = (u: AuthUser) => {
    setAcct(u.email);
    if (u.profile.fullName) setName(u.profile.fullName);
    const c = u.profile.nickname || callName(u.profile.fullName ?? "");
    if (c) setCall(c);
    if (u.profile.occupation) setWork(u.profile.occupation);
    // Hướng dẫn cho Synchro trước đây chỉ lưu trong trình duyệt (model không nhận được): đưa lên máy chủ một lần cho tài khoản này.
    const local = (() => { try { return String(JSON.parse(ls.get("p:ins") || '""') ?? ""); } catch { return ""; } })();
    if (!u.profile.instructions && local.trim() && !ls.get("p:insSynced")) {
      fetch("/api/auth/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instructions: local }) })
        .then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.user) { ls.set("p:insSynced", "true"); setMe(j.user); } }).catch(() => {});
    } else {
      ls.set("p:insSynced", "true");
      setIns(u.profile.instructions ?? "");
    }
  };
  const flushDirtyRef = useRef<() => void>(() => {});
  // Dự án, model đã chọn… của tài khoản đang dùng (localStorage đã tách theo tài khoản).
  const loadPrefs = () => {
    try {
      setProjects(JSON.parse(ls.get("projects") || "[]"));
      setModel(legacyModel(ls.get("model") ?? "") ?? "");
      setBanner(ls.get("banner") !== "0");
    } catch {}
  };
  // Đoạn chat của tài khoản: kho của thiết bị (IndexedDB, ui/chatload.ts), đọc bất đồng bộ; thanh bên hiện khung chờ tới khi có chỉ mục.
  // Đoạn chat tạo trong lúc chờ (gửi tin ngay khi mở trang) được giữ, xếp trên các đoạn đã lưu. Xong thì loaded, rồi đọc dần thân ở nền.
  const startChats = (uid: string) => {
    void loadChats(uid, openWant.current !== null ? [openWant.current] : []).then((list) => {
      if (!list || userScope() !== uid) return;
      setChats((cs) => { if (!cs.length) return list; const have = new Set(list.map((c) => c.id)); const extra = cs.filter((c) => !have.has(c.id)); return extra.length ? [...extra, ...list] : list; });
      setLoaded(true);
      void hydrateAll();
    });
  };
  // Chuyển sang vùng dữ liệu của tài khoản u: mỗi tài khoản có chat, dự án, cài đặt, ảnh đại diện riêng.
  const enterAccount = (u: AuthUser) => {
    if (userScope() === u.id) return;
    flushDirtyRef.current();
    setUserScope(u.id);
    if (u.isAdmin) adoptLegacyData(u.id);
    reloadPrefs();
    resetCodePrefs(); clearJsonCache();
    // Không để đoạn chat của tài khoản trước hiện lại trong lúc đọc kho của tài khoản này.
    setChats([]); setLoaded(false);
    loadPrefs();
    startChats(u.id);
    setCur(null); setView("new");
  };
  // Mở app: gói khởi động hoặc /api/auth/me, tự thử lại khi chưa kết nối được; phiên hết hạn khi đang mở (homehooks.ts useBoot).
  const { bootErr, retry: bootRetry, expired, setExpired } = useBoot({ boot: bootRef.current, me, setMe, apply: (j, b) => {
    setProviders(j.providers); setSignupOpen(j.signupOpen !== false);
    if (j.user) {
      enterAccount(j.user);
      // Gieo các kho của trang từ gói khởi động (sau enterAccount: kho nào cũng theo vùng dữ liệu của tài khoản đang mở).
      if (b) { bootSeeded.current = { uid: j.user.id, at: Date.now(), models: seedModels(b.models), caps: seedCaps(b.caps) }; seedMeta(b.studios); seedInboxCount(b.inboxCount); seedCodePrefs(b.codePrefs); }
      syncProfile(j.user);
    }
    // Lần thử lại về sau khi khách vừa đăng nhập xong ở màn hình đăng nhập: không ghi đè.
    setMe((m) => (m && !j.user ? m : j.user));
  } });
  const [editProj, setEditProj] = useState<number | null>(null);
  const toastN = useRef(0);
  const userRef = useRef<HTMLDivElement>(null);

  const say = useCallback((m: string, act?: ToastAct) => {
    // Câu dài (lời giải thích lỗi kết nối) cần nhiều thời gian đọc hơn; có nút thì để lâu hơn cho kịp bấm.
    const ms = Math.min(10_000, Math.max(act ? 8000 : 2400, m.length * 55));
    setToast({ text: m, act, ms, n: ++toastN.current });
  }, []);
  const hideToast = useCallback(() => setToast((t) => ({ ...t, text: "" })), []);
  // Quay về từ trang đăng nhập connector (trình duyệt chặn cửa sổ bật lên): mở Cài đặt đúng tab và báo kết quả.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const tab = q.get("settings");
    if (!tab) return;
    setSettingsTab(tab);
    setModal("settings");
    // Lý do cụ thể (đã hủy, tài khoản đó gắn với người khác…) nói rõ hơn câu chung trong msg.
    const err = q.get("auth_error"), msg = q.get("msg");
    if (err) say(authErrorText(err));
    else if (msg) say(msg);
    history.replaceState(null, "", location.pathname);
  }, [say]);
  // Thêm Google, GitHub, Apple bị hỏng sau khi trình duyệt đã quên lượt đó là lượt nào: máy chủ trả về như một lần đăng
  // nhập lỗi. Chưa đăng nhập thì màn đăng nhập tự đọc mã này; đã đăng nhập thì nói ở đây và mở lại mục Tài khoản.
  useEffect(() => {
    const u = new URL(location.href), err = u.searchParams.get("auth_error");
    if (!me || !err) return;
    u.searchParams.delete("auth_error");
    history.replaceState(null, "", u.pathname + u.search + u.hash);
    setSettingsTab("Account");
    setModal("settings");
    say(authErrorText(err));
  }, [me, say]);

  // Mở trang chưa biết tài khoản (khách, chưa có gói khởi động): dữ liệu của vùng "anon". Đã vào tài khoản (enterAccount chạy trước, trong
  // useBoot) thì đoạn chat đang được đọc từ kho, loaded bật khi xong.
  useEffect(() => {
    if (userScope() === "anon") {
      try { setChats(JSON.parse(ls.get("chats") || "[]")); } catch {}
      loadPrefs();
      setLoaded(true);
    }
    setThemeS(localStorage.getItem("theme") || "light");
    setGreet(greeting(call));
  }, []);
  useEffect(() => { if (loaded) setGreet(greeting(call)); }, [call, loaded]);
  useEffect(() => { setActiveModel(model); }, [model]);
  // Đổi model hoặc nỗ lực: khởi động sẵn đúng lựa chọn mới (chạy sau khi nỗ lực đã được hạ theo giới hạn).
  const [effortPick] = usePref("effort", "auto");
  useEffect(() => { if (me) warmChoice(); }, [model, effortPick, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Danh sách model đổi (quản trị viên thêm khóa, đổi quyền) → chọn lại model hợp lệ.
  // Lần đầu sau gói khởi động: danh sách model và khả năng đã gieo, không hỏi lại (bootSeeded); các lần sau như cũ.
  useEffect(() => { if (me && !seededNow(me.id, "models")) refreshModels(); }, [me]);
  useEffect(() => { if (me && !seededNow(me.id, "caps")) loadCaps(); }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === "code") toCode(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  // Phông nền chỉ sau khung app, không sau màn hình đăng nhập hay khung chờ (homehooks.ts).
  useBackdrop(!!me && !me.needsProfile && langReady);
  // Cài đặt Code thường đã gieo từ gói khởi động (đồng bộ phiên chạy ngay, kể cả thiết bị mới chưa có phiên nào). Không có gói (dựng lỗi,
  // tài khoản vừa đăng nhập ở màn đăng nhập): tự tải sau 5 giây dù máy này đã có phiên Code hay chưa, để phiên của thiết bị khác vẫn về.
  useEffect(() => { if (!me) return; const t = setTimeout(() => setCpWant(true), 5000); return () => clearTimeout(t); }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!models.loaded) return;
    const f = fitModel(model, models);
    if (f === model) return;
    // Model đã chọn tay bị hãng gỡ, hoặc dòng của nó đã có bản mới hơn (không còn ở bộ chọn): báo một lần đã chuyển sang bản mới nhất cùng dòng
    // (lựa chọn mới được lưu nên không báo lại).
    const rep = models.replaced?.[model];
    if (rep && rep.to === f) {
      const to = modelName(f);
      setMoved({ was: rep.name, text: rep.why === "old"
        ? `${rep.name} đã có bản mới hơn nên Synchro đã chuyển sang ${to}`
        : `${rep.name} không còn dùng được nên Synchro đã chuyển sang ${to}` });
    }
    setModel(f);
  }, [models, model]);
  // Đoạn chat đang xem đã có dòng nói chính model đó được thay (metaNotice): không báo nổi thêm. Lượt đang chạy thì
  // chờ xong mới biết.
  const [moved, setMoved] = useState<{ was: string; text: string } | null>(null);
  // Đã báo nổi rồi thì thôi: tên các model đã báo gỡ, các dòng dưới câu trả lời đã nói ở nơi khác (doneAway).
  const told = useRef({ was: [] as string[], lines: [] as string[] });
  useEffect(() => {
    if (!moved || busy) return;
    const msgs = viewRef.current === "chat" ? curChat()?.msgs ?? [] : [];
    const last = [...msgs].reverse().find((m) => m.role === "ai");
    if (![last?.notice?.text, ...told.current.lines].some((l) => saysGone(l, moved.was))) {
      say(moved.text);
      told.current.was.push(moved.was);
    }
    setMoved(null);
  }, [moved, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const need = VIEW_NEEDS[view];
    if (me && need && !me.perms.features[need]) setView("new");
  }, [me, view]);
  /** Tính năng đang khóa chỉ vì chưa xác minh email: mục của nó vẫn hiện, kèm ổ khóa. */
  const gated = (f: Feature) => !!me?.verifyGated?.includes(f);
  /** Được dùng tính năng f không. Không thì nói lý do: mời xác minh email, hoặc quản trị viên đã tắt. */
  const allow = useEvent((f: Feature): boolean => {
    if (!me || me.perms.features[f] !== false) return true;
    if (!gated(f)) say("Quản trị viên chưa cho phép tài khoản của bạn dùng tính năng này.");
    else setGc({
      title: tf("Xác minh email để dùng {name}", { name: gatedName(f) }), safe: true, ok: "Gửi lại thư",
      text: "Mở thư Synchro đã gửi tới email của bạn rồi bấm nút xác minh. Chưa thấy thư thì gửi lại.",
      fn: () => void resendVerify().then((sent) => say(sent ? "Đã gửi. Hãy xem hộp thư và mục Spam."
        : "Chưa gửi được. Hãy thử lại sau, hoặc nhờ quản trị viên.")),
    });
    return false;
  });
  useEffect(() => setAttachGate(() => allow("files")), [allow]);
  // Xóa bộ não (Cài đặt → Bộ não): quên luôn bộ nhớ của các dự án (lưu trong trình duyệt).
  useEffect(() => {
    const forget = () => setProjects((ps) => ps.map((p) => (p.mem?.length ? { ...p, mem: [] } : p)));
    window.addEventListener("synchro:forget", forget);
    return () => window.removeEventListener("synchro:forget", forget);
  }, []);
  // Ảnh dựng nền (G4) vừa về hay không dựng được: khung xem trước / thẻ ảnh phát sự kiện (artdoc.ts noteGenSettled), báo một dòng (W23-2).
  useEffect(() => {
    const on = (e: Event) => say((e as CustomEvent<{ ok?: boolean }>).detail?.ok ? tr("Ảnh dựng nền đã xong và đã thay vào artifact.") : tr("Không dựng được ảnh nền; artifact vẫn giữ khung giữ chỗ."));
    window.addEventListener(GEN_IMG_EVENT, on);
    return () => window.removeEventListener(GEN_IMG_EVENT, on);
  }, [say]);
  // Thẻ "chưa tạo được ảnh" trong nhật ký làm việc: mở thẳng Cài đặt → Providers.
  useEffect(() => {
    const open = () => { setSettingsTab("Providers"); setModal("settings"); };
    window.addEventListener("synchro:providers", open);
    return () => window.removeEventListener("synchro:providers", open);
  }, []);
  const retryRef = useRef<(avoid?: string) => void>(() => {});
  // Thẻ đếm ngược của connector bị giới hạn tốc độ: hết giờ, nút "Thử lại ngay" gửi lại tin vừa rồi của đoạn chat đang mở.
  useEffect(() => {
    const again = () => retryRef.current();
    window.addEventListener("synchro:retry", again);
    return () => window.removeEventListener("synchro:retry", again);
  }, []);
  // Đoạn chat và dự án theo tài khoản: đồng bộ với máy chủ, chuyển dần từ trình duyệt (chatsync.ts).
  const chatSync = useChatSync({ uid: me?.id ?? null, loaded, running, setChats, setProjects });
  const chatSyncRef = useRef(chatSync);
  chatSyncRef.current = chatSync;
  // Lưu đoạn chat: gộp ghi, không ghi toàn bộ lịch sử mỗi khung hình lúc chữ đang chảy. Có tin mới, lượt chạy mới thì ghi gần như ngay
  // (tải lại trang vẫn nối được vào lượt đó); đang chảy chữ thì vài giây một lần; xong lượt, rời trang thì ghi ngay.
  const saveT = useRef<{ t: ReturnType<typeof setTimeout>; at: number } | null>(null);
  const savedSig = useRef("");
  const saveSig = () => `${chatsRef.current.length}:${chatsRef.current.reduce((n, c) => n + c.msgs.length, 0)}:${runs.current.size}`;
  const flushChats = useCallback(() => {
    if (saveT.current) clearTimeout(saveT.current.t);
    saveT.current = null;
    savedSig.current = saveSig();
    chatSyncRef.current?.saveChats(chatsRef.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const flushDirty = useCallback(() => { if (saveT.current) flushChats(); }, [flushChats]);
  flushDirtyRef.current = flushDirty;
  // Theo dõi kho thay cho hiệu ứng [chats] (Home không vẽ lại theo từng mẩu chữ nữa): mỗi lần danh sách đổi thì hẹn lần ghi như trước.
  useEffect(() => {
    if (!loaded) return;
    const schedule = () => {
      const d = saveSig() !== savedSig.current ? 300 : useChatStore.getState().running.size ? 5000 : 800, at = Date.now() + d;
      if (saveT.current && saveT.current.at <= at) return;
      if (saveT.current) clearTimeout(saveT.current.t);
      saveT.current = { t: setTimeout(flushChats, d), at };
    };
    schedule();
    return useChatStore.subscribe((st, prev) => { if (st.chats !== prev.chats) schedule(); });
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nhóm Orchestra của các đoạn chat cho danh sách việc sau này (orchflows.ts): tệp đó chỉ nạp khi có nhóm đầu tiên.
  useEffect(() => {
    let sig = "";
    const scan = (list: Chat[]) => {
      const hits = list.flatMap((c) => (c.msgs ?? []).slice(-8)
        .flatMap((m) => (m.orch ? [[c.id, m.orch, !m.done] as const] : [])));
      const key = ([c, s, live]: (typeof hits)[number]) => `${c}${s.started}${s.phase}${s.ended}${live}${
        s.tasks.map((t) => t.status)}`;
      const next = hits.map(key).join();
      if (next === sig) return;
      sig = next;
      if (hits.length) {
        void import("./orchflows").then((f) => {
          for (const [c, s, live] of hits) f.noteFlow(`chat-${c}-${s.started}`, { chat: String(c), state: s, live });
        }, (e: Error) => console.warn("[orchflows] chưa nạp được:", e.message));
      }
    };
    scan(useChatStore.getState().chats);
    return useChatStore.subscribe((st, prev) => { if (st.chats !== prev.chats) scan(st.chats); });
  }, []);
  const runN = running.size, lastRunN = useRef(runN);
  useEffect(() => { if (runN < lastRunN.current) flushDirty(); lastRunN.current = runN; }, [runN, flushDirty]);
  const wasRunning = useRef<ReadonlySet<number>>(running);
  useEffect(() => {
    const id = curRef.current;
    if (id !== null && viewRef.current === "chat" && wasRunning.current.has(id) && !running.has(id)) {
      const m = chatsRef.current.find((c) => c.id === id)?.msgs.at(-1);
      if (m?.role === "ai") setSayAt(m.failed ? tr("Câu trả lời chưa hoàn thành") : m.stopped ? tr("Đã dừng · giữ lại phần đã viết") : `${tr("Câu trả lời đã hoàn tất.")} ${m.text.replace(/```[\s\S]*?(```|$)|<artifact[\s\S]*?(<\/artifact>|$)/g, " ").replace(/[*_`#>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 200)}`);
    }
    wasRunning.current = running;
  }, [running]);
  // Rời trang / ẩn tab: ghi nhật ký nhỏ các đoạn chưa lưu xong (giao dịch IndexedDB có thể bị hủy cùng trang, chatload.ts) rồi lưu ngay.
  useEffect(() => {
    const leave = () => { writeJournal(); flushDirty(); };
    const hide = () => { if (document.visibilityState === "hidden") leave(); };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("pagehide", leave); document.removeEventListener("visibilitychange", hide); };
  }, [flushDirty]);
  useEffect(() => {
    if (!loaded) return;
    chatSync.saveProjects(projects);
    ls.set("model", model);
    ls.set("banner", banner ? "1" : "0");
  }, [projects, model, banner, loaded]);

  const setTheme = (t: string) => {
    localStorage.setItem("theme", t);
    const r = document.documentElement;
    const next = t === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;
    // Đổi trạng thái cùng lúc với thuộc tính: màu thanh trình duyệt (hiệu ứng theo theme ở dưới) đọc thuộc tính này.
    const apply = () => { setThemeS(t); r.dataset.theme = next; };
    // Giao diện mới loang ra từ chỗ bấm khi ui/motion.ts đã nạp; không đổi màu thì không có gì để chuyển.
    if (motionHook.swap && r.dataset.theme !== next) motionHook.swap("theme", apply);
    else apply();
  };
  // Màu thanh trình duyệt / thanh trạng thái điện thoại theo giao diện đang dùng trong app (Carbon / Ivory của bộ nhận diện).
  useEffect(() => {
    const dark = document.documentElement.dataset.theme === "dark";
    document.querySelectorAll('meta[name="theme-color"]')
      .forEach((m) => m.setAttribute("content", dark ? "#121212" : "#FFFFFF"));
  }, [theme]);

  // Đoạn chat đang mở nằm trong địa chỉ trang (#c=<mã>, không tới máy chủ): F5 mở lại đúng đoạn đó, kể cả khi câu trả lời còn đang chạy (lượt tự nối lại bên dưới).
  // Trước đây tải lại luôn về trang chủ, trông như mất câu trả lời nên người dùng gửi lại và tốn hạn mức. Đoạn chat ẩn danh không ghi vào địa chỉ.
  const openWant = useRef<number | null>(typeof location === "undefined" ? null : Number(/^#c=(\d{1,16})$/.exec(location.hash)?.[1] ?? 0) || null);
  // Chỉ trong lúc chờ đoạn chat của #c= (lúc mở app): Home theo danh sách đoạn chat để thử lại mỗi lần danh sách đổi; xong thì thôi theo.
  const waitChats = useChatState((s) => (openWant.current === null ? null : s.chats));
  useEffect(() => {
    const id = openWant.current;
    if (id === null || !loaded || !me) return;
    // Người dùng đã tự đi nơi khác trong lúc chờ.
    if (view !== "new" || cur !== null) { openWant.current = null; return; }
    if (chatsRef.current.some((c) => c.id === id && !c.inc)) { openWant.current = null; setCur(id); setView("chat"); return; }
    // Chưa có ở trình duyệt này: đợi đồng bộ về một lúc (thiết bị mới), không có thì thôi.
    const t = setTimeout(() => { if (openWant.current === id) { openWant.current = null; history.replaceState(null, "", location.pathname + location.search); } }, 8000);
    return () => clearTimeout(t);
  }, [waitChats, loaded, me, view, cur]); // eslint-disable-line react-hooks/exhaustive-deps
  // U6: mục bị tắt theo quyền (feature flags) coi như địa chỉ lạ — không ghi vào #v= và không mở khi gặp link #v= đó.
  const viewAllowed = useCallback((v: View): boolean => {
    if (!me) return true; // chưa biết quyền: cho qua, lớp bảo vệ ở trên sẽ chỉnh lại khi biết
    const need = VIEW_NEEDS[v];
    return v === "artifacts" ? caps.art !== false : !need || me.perms.features[need] !== false;
  }, [me, caps.art]);
  // Địa chỉ mà trạng thái hiện tại nên có: Cài đặt (#s=) ưu tiên, rồi đoạn chat không ẩn danh (#c=), rồi mục (#v=).
  const curHash = (): string => {
    if (modal === "settings") return settingsHash(settingsTab);
    if (view === "chat" && cur !== null && meta && !meta.inc) return `#c=${cur}`;
    const h = HASH_VIEW[view];
    return h && viewAllowed(view) ? viewHash(h, view === "project" ? curProj : null) : "";
  };
  // Địa chỉ của mục Dự án: đúng dự án đó, hoặc danh sách khi dự án không còn (đã xóa, liên kết của tài khoản khác).
  const projectsRef = useRef(projects); projectsRef.current = projects;
  const openProjects = (id: number | null) => {
    const has = id !== null && projectsRef.current.some((p) => p.id === id);
    setCurProj(has ? id : null); setView(has ? "project" : "projects");
  };
  // Áp địa chỉ lúc mở app (deep-link), chỉ sau khi đoạn chat + dự án đã tải (loaded) để mở đúng; #v= cần biết quyền (me).
  const [bootDone, setBootDone] = useState(false);
  useEffect(() => {
    if (bootDone || !loaded) return;
    const h = typeof location === "undefined" ? "" : location.hash;
    if (/^#c=/.test(h)) { setBootDone(true); return; } // openWant lo phần đoạn chat ở trên
    const moved = /^#s=/.test(h) ? settingsRedirect(h.slice(3)) : null;
    if (moved) { location.replace(moved); return; }
    if (/^#s=/.test(h)) { setSettingsTab(decodeSettingsTab(h.slice(3))); setModal("settings"); setBootDone(true); return; } // mục lạ: Settings tự về General
    const mv = readViewHash(h);
    if (mv) {
      if (!me) return; // chờ biết quyền
      const v = VIEW_OF_HASH[mv.view];
      if (v && viewAllowed(v)) { if (v === "projects") openProjects(mv.project); else setView(v); }
      else if (v && VIEW_NEEDS[v]) allow(VIEW_NEEDS[v]);
      setBootDone(true); return;
    }
    setBootDone(true);
  }, [loaded, me, bootDone, viewAllowed]);
  // Trạng thái → địa chỉ: đổi mục / mở đoạn chat = một mục lịch sử (pushState) để Back quay lại trang trước.
  // Mở Cài đặt cũng push (Back đóng Cài đặt, về lại đoạn chat); đổi mục trong Cài đặt chỉ replace; đóng Cài đặt về trang đã mở nó thì
  // history.back() để bỏ mục #s= vừa thêm. Lần ghi đầu sau khi mở app thì replace (địa chỉ lạ không ở lại trong lịch sử). Xem hashnav.ts.
  const settingsFrom = useRef<string | null>(null); // địa chỉ trước khi mở Cài đặt, chỉ khi chính app đã push mục #s=
  const firstSync = useRef(true);
  useEffect(() => {
    if (!loaded || !bootDone || openWant.current !== null) return;
    const want = curHash(), cur = location.hash;
    const step = hashStep(cur, want, settingsFrom.current, firstSync.current);
    firstSync.current = false;
    if (step === "none") return;
    if (!want.startsWith("#s=")) settingsFrom.current = null;
    if (step === "back") { history.back(); return; } // popstate về đúng địa chỉ want, trạng thái đã khớp
    const url = location.pathname + location.search + want;
    if (want.startsWith("#s=") && !cur.startsWith("#s=")) pageBehind.hash = cur;
    if (step === "push") { if (want.startsWith("#s=")) settingsFrom.current = cur; history.pushState(null, "", url); }
    else history.replaceState(null, "", url);
  }, [view, cur, curProj, meta?.inc, modal, settingsTab, loaded, bootDone, me, caps.art]); // eslint-disable-line react-hooks/exhaustive-deps
  // Địa chỉ → trạng thái: nút Back / Forward (popstate). Đóng Cài đặt khi địa chỉ không còn là #s=.
  useEffect(() => {
    const onPop = () => {
      const h = location.hash;
      const moved = /^#s=/.test(h) ? settingsRedirect(h.slice(3)) : null;
      if (moved) { location.assign(moved); return; }
      if (/^#s=/.test(h)) { setSettingsTab(decodeSettingsTab(h.slice(3))); setModal("settings"); return; }
      settingsFrom.current = null; // đã rời mục #s= bằng Back / Forward
      setModal((m) => (m === "settings" ? null : m));
      if (/^#c=/.test(h)) { const id = Number(/^#c=(\d{1,16})$/.exec(h)?.[1] ?? 0) || null; if (id !== null && chatsRef.current.some((c) => c.id === id && !c.inc)) { setCur(id); setView("chat"); } return; }
      const mv = readViewHash(h);
      if (mv) {
        const v = VIEW_OF_HASH[mv.view];
        if (v && viewAllowed(v)) { setCur(null); if (v === "projects") openProjects(mv.project); else { setCurProj(null); setView(v); } }
        else if (v && VIEW_NEEDS[v]) allow(VIEW_NEEDS[v]);
        // Địa chỉ cũ (#v=inbox) bấm khi đang ở đúng trang đó: view không đổi nên hiệu ứng ghi địa chỉ không chạy lại,
        // phải tự đổi sang địa chỉ mới ở đây.
        const canon = v && HASH_VIEW[v];
        if (canon && canon !== mv.view) history.replaceState(history.state, "", `#v=${canon}`);
        return;
      }
      setCur(null); setView("new"); // địa chỉ trống: về trang Mới
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [viewAllowed]);
  // Đoạn chat đang chờ bạn duyệt công cụ: ở ngoài đoạn chat đó vẫn phải thấy, quá 10 phút không trả lời thì công cụ bị từ chối và model làm tiếp.
  // So bằng chuỗi mã (selectNeedKey): chữ đang chảy không đổi chuỗi nên Home không vẽ lại.
  const needKey = useChatState(selectNeedKey);
  const needYou = useMemo(() => {
    const out = new Set<number>(needKey ? needKey.split(",").map(Number) : []);
    if (approval?.chat !== null && approval?.chat !== undefined) out.add(approval.chat);
    return out;
  }, [needKey, approval]);
  const needSeen = useRef<ReadonlySet<number>>(new Set());
  // Lời báo cho trình đọc màn hình: câu trả lời xong, cần duyệt. Nằm ngoài chữ đang chảy nên không đọc từng chữ.
  const [sayAt, setSayAt] = useState("");
  // Đổi đoạn chat / trang: bỏ lời báo của đoạn trước, để vùng trạng thái không còn giữ câu trả lời cũ (trình đọc màn hình đọc lại khi duyệt trang).
  useEffect(() => { setSayAt(""); }, [cur, view]);
  useEffect(() => {
    const fresh = [...needYou].filter((id) => !needSeen.current.has(id));
    needSeen.current = needYou;
    for (const id of fresh) {
      const c = chatsRef.current.find((x) => x.id === id), name = c?.title ?? "Synchro";
      const open = viewRef.current === "chat" && curRef.current === id;
      setSayAt(`${tr("Đang chờ bạn duyệt")}: ${name}`);
      if (document.hidden && notif[0] && typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("Synchro", { body: `${tr("Đang chờ bạn duyệt")}: ${name}`, tag: `ask-${id}` });
      else if (!open && !document.hidden) say(`${tr("Đang chờ bạn duyệt")}: ${name}`);
    }
  }, [needYou]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tiêu đề thẻ trình duyệt theo màn hình đang xem: nhiều thẻ vẫn phân biệt được, trình đọc màn hình có tín hiệu đổi trang. Đoạn chat ẩn danh không lộ tên lên thẻ.
  const VIEW_TITLE: Partial<Record<View, string>> = {
    projects: "Dự án", project: "Dự án", artifacts: "Artifacts", customize: "Kho kỹ năng", code: "Code",
    speech: "Speech", autopilot: "Autopilot", brain: "Bộ não",
  };
  const tabName = view === "chat" ? (meta && !meta.inc ? meta.title : "") : tr(VIEW_TITLE[view] ?? "");
  useEffect(() => {
    const n = needYou.size;
    document.title = `${n ? `(${n}) ` : ""}${tabName ? `${tabName} · ` : ""}Synchro`;
  }, [needYou.size, tabName]);
  // Khung bên cạnh đoạn chat (artifact, tệp, trình duyệt) nằm ở usePanelUi: khung đoạn chat (Thread.tsx) vẽ và báo lại khung nào đang mở.
  const { setArtSel, setFileSel, setBrwFor, setListFor, setBrwPrefer, setArtFull } = usePanelUi.getState();
  const panel = usePanelUi((s) => s.panel), prodN = usePanelUi((s) => s.prodN), artFull = usePanelUi((s) => s.artFull), brwFor = usePanelUi((s) => s.brwFor);
  const tasksOn = usePanelUi((s) => s.tasksOn);
  // Trình duyệt cạnh đoạn chat (như khung trình duyệt của Synchro Code): nút quả địa cầu ở đầu mọi đoạn chat mở / đóng khung;
  // khung tự mở khi Synchro bắt đầu dùng trình duyệt (của Synchro, hoặc Chrome của bạn qua tiện ích), và đoạn chat đó được đánh
  // dấu (chấm trên nút quả địa cầu). brwFor: đoạn chat đang mở khung.
  const [brw, setBrw] = useState<BrwState | null>(null);
  // Trạng thái trình duyệt chỉ cần cho nút / khung trình duyệt ở đoạn chat đang mở: không hỏi lúc mở trang (blueprint A3.5), hỏi một lần
  // cho mỗi tài khoản khi lần đầu mở một đoạn chat hay khi khung trình duyệt được mở.
  const brwAsked = useRef("");
  const needBrw = view === "chat" || brwFor !== null;
  useEffect(() => {
    if (!me || !needBrw || brwAsked.current === me.id) return;
    brwAsked.current = me.id;
    fetch("/api/browser").then((r) => (r.ok ? r.json() : null)).then((j) => j && setBrw(j)).catch(() => { brwAsked.current = ""; });
  }, [me?.id, needBrw]); // eslint-disable-line react-hooks/exhaustive-deps
  // Synchro vừa bắt đầu làm ở trình duyệt nào (của Synchro / Chrome của bạn): khung trình duyệt chuyển sang đó.
  const openBrowser = (ev: RunEv, chatId: number) => {
    if (ev.kind !== "ui" || !ev.text.startsWith("browser")) return;
    setBrwPrefer((p) => ({ v: ev.text === "browser:user" ? "user" : "synchro", n: (p?.n ?? 0) + 1 }));
    setChats((cs) => cs.map((c) => (c.id === chatId && !c.browser ? { ...c, browser: true } : c)));
    // Câu trả lời đang chạy ở nền (người dùng xem đoạn chat khác): không đóng khung đang mở của họ; quay lại thì mở bằng nút trình duyệt.
    if (chatId !== curRef.current) return;
    setArtSel(null); setFileSel(null); setListFor(null); setBrwFor(chatId);
  };
  const brwOk = !!(brw?.available || brw?.ext?.allowed);
  const panelOpen = view === "chat" && panel !== null;
  const brwShow = view === "chat" && panel === "brw";
  const listOpen = panelOpen && (panel === "tasks" || panel === "files");
  // Danh sách việc / tệp không có nút mở rộng: mở nó từ khung đang mở hết cột chat thì về bề rộng của danh sách.
  useEffect(() => { if (!panelOpen || listOpen) setArtFull(false); }, [panelOpen, listOpen, setArtFull]);
  // Laptop: khung xem mở cạnh chat thì ô soạn tin từng bị ép còn vài chục px. Tự thu bảng đoạn chat (thanh điều hướng vẫn còn) cho đủ chỗ, đóng khung thì mở lại.
  const sideAuto = useRef(false);
  useEffect(() => {
    if (narrow()) return;
    // Danh sách việc / tệp chỉ rộng 360px: từ 1200px vẫn đủ chỗ cho bảng đoạn chat.
    if (panelOpen && open && window.innerWidth < (listOpen ? 1200 : 1360)) { sideAuto.current = true; setOpen(false); }
    else if (!panelOpen && sideAuto.current) { sideAuto.current = false; setOpen(true); }
  }, [panelOpen, listOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Theo từng đoạn chat: mã lượt chạy ở máy chủ, và số thế hệ của lần theo dõi hiện tại (Dừng hay chạy lại thì số cũ hết hiệu lực,
  // mọi cập nhật đến muộn của lần trước bị bỏ qua).
  const runs = useRef(new Map<number, string>());
  const gens = useRef(new Map<number, number>());
  const genSeq = useRef(0);
  // Tin nhắn gửi trong lúc đang chạy: "steer" đang chờ ghép vào lượt, "later" gửi thành lượt mới khi xong.
  const queued = useChatState((s) => s.queued);
  const fidsOf = (files: string[]): Record<string, string> =>
    Object.fromEntries(files.flatMap((n) => { const x = getStatus(n)?.id; return x ? [[n, x]] : []; }));
  const onSteer = async (text: string, later: boolean, files: string[] = [], pick?: Msg["pick"]) => {
    const chatId = cur;
    if (chatId === null) return;
    const qid = Date.now() + Math.random();
    const mode = later || !runs.current.get(chatId) ? "later" : "steer";
    const extra = { ...(files.length ? { files, fids: fidsOf(files) } : {}), ...(pick?.length ? { pick } : {}) };
    const set = (p: Partial<ChatQueued>) => setQueued((q) => q.map((x) => (x.id === qid ? { ...x, ...p } : x)));
    setQueued((q) => [...q, { id: qid, chat: chatId, text, mode, ...extra, ...(later ? { meant: true } : {}) }]);
    let bad = false;
    if (files.length) {
      // Tệp tải lên xong thì nhớ mã ngay: tải lại trang trước khi gửi vẫn còn đủ tệp.
      bad = (await readyFiles(files)).errors.length > 0;
      set({ fids: fidsOf(files) });
    }
    // Trong lúc tệp tải lên, lượt có thể đã xong hay bị dừng: tin đã được gửi hoặc đã về ô soạn, không gửi lần nữa.
    if (mode === "later" || !useChatStore.getState().queued.some((x) => x.id === qid && x.mode === "steer")) return;
    const run = runs.current.get(chatId);
    const meta = files.length || pick?.length ? { ...extra, id: qid, fids: fidsOf(files) } : undefined;
    const r = bad || !run ? { queued: false, why: bad ? "file" as const : undefined } : await steerRun(run, text, meta);
    if (r.queued) { if (r.late) set({ late: true }); return; }
    set({ mode: "later" });
    if (r.why) say(tr(STEER_WHY[r.why]));
  };
  // Người dùng bấm Dừng khi còn tin nhắn thêm chưa tới model: tin quay về ô soạn tin thành bản nháp, không tự gửi thành
  // lượt mới. Dừng là ý muốn thôi việc đang làm; trước đây tin chờ được gửi đi ngay sau đó và Synchro lại chạy tiếp.
  // Đoạn chat không đang mở lúc máy chủ trả lời (bấm Dừng rồi chuyển đoạn chat): bản nháp chờ tới khi mở lại đoạn đó.
  // Mọi mã lượt trang này đã theo dõi (đang chạy, đã xong, đã dừng): không nối lại lần hai.
  const known = useRef(new Set<string>());
  const toDraft = (id: number, left: string[], metas: (SteerMeta | null)[] = []) => {
    const own = useChatStore.getState().queued.filter((x) => x.chat === id && x.mode === "steer");
    const items = [...own, ...metas];
    const texts = [...own.map((x) => x.text), ...left]
      .filter((t, k, all) => t.trim() && t !== FILES_ONLY && all.indexOf(t) === k);
    setQueued((qs) => qs.filter((x) => !(x.chat === id && x.mode === "steer")));
    // Đoạn chat đã xóa, hay ẩn danh đã đóng: không còn ô soạn nào của nó để giữ lại.
    const c = chatsRef.current.find((x) => x.id === id);
    if (!c) return;
    // Tệp do thiết bị khác tải lên không có thẻ ở trang này để gắn lại.
    const files = items.flatMap((x) => x?.files ?? []).filter((n) => getStatus(n));
    const here = viewRef.current === "chat" && curRef.current === id, was = here ? null : draftOf(String(id));
    const picks = [...(was?.pick ?? []), ...items.flatMap((x) => x?.pick ?? [])];
    if (!texts.length && !files.length) return;
    const t = [was?.t, ...texts].filter(Boolean).join("\n\n");
    const pick = picks.filter((k, i) => picks.findIndex((x) => x.id === k.id) === i);
    if (files.length) setFiles((f) => [...new Set([...f, ...files])], String(id));
    if (!here) return keepText(String(id), { t, pick }, !!c.inc);
    setPrefill((p) => ({ t, n: p.n + 1, pick, add: true }));
    say(tr("Đã dừng. Tin nhắn thêm chưa gửi được giữ lại trong ô soạn tin."));
  };
  // Model đã nhận tin nhắn thêm của đoạn chat này (lượt đang gửi và lượt nối lại đều đi qua đây).
  const onSteered = (id: number, ev: RunEv) => {
    if (ev.kind === "added") {
      const a = addedOf(ev);
      if (!a) return;
      patch(id, (ms) => withAdded(ms, a));
      setQueued((q) => q.filter((x) => x.id !== a.id));
      return;
    }
    patch(id, (ms) => addSteer(ms, ev));
    setQueued((q) => steered(q, id, ev.text));
  };
  // Bản của máy chủ của một đoạn chat, đọc riêng (không đổi gì ở trang). null: không hỏi được.
  const serverMsgs = async (id: number): Promise<Msg[] | null> => {
    try {
      const j = await (await fetch(`/api/chats?keys=chat:${id}`, { cache: "no-store" })).json();
      const d = (j.items as { id: string; data: string | null }[]).find((x) => x.id === String(id))?.data;
      return d ? (JSON.parse(d) as Chat).msgs : null;
    } catch (e) { console.warn("[chat] chưa đọc được bản trên máy chủ", e); return null; }
  };
  // Xin máy chủ được gửi thay một tin nhắn thêm chưa đọc của lượt run: chỉ một nơi được true. Không hỏi được (mạng,
  // lượt không còn) thì vẫn gửi: thà trùng một lượt còn hơn mất tin.
  const claimSteer = async (run: string | undefined, text: string) => {
    if (!run) return true;
    try {
      const r = await fetch(`/api/runs/${encodeURIComponent(run)}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claim: text }),
      });
      if (r.ok) return !!((await r.json()) as { claimed?: boolean }).claimed;
      console.warn("[chat] máy chủ không trả lời việc nhận gửi thay tin nhắn thêm", r.status);
    } catch (e) { console.warn("[chat] chưa hỏi được máy chủ ai gửi thay tin nhắn thêm", e); }
    return true;
  };
  // Lượt đã xong, left: tin nhắn thêm model không kịp đọc. Tin gửi từ trang này thành lượt tiếp theo; người dùng đã
  // bấm Dừng (ở đây hay ở thiết bị khác) thì về ô soạn. Tin không có trong hàng chờ ở đây là do thẻ / thiết bị khác
  // gửi vào: nơi đó tự gửi nó, nên chờ một lúc rồi chỉ gửi thay nếu nơi đó đã đóng. Nhiều nơi cùng xem thì chỉ nơi
  // xin được máy chủ trước gửi (run: mã lượt vừa xong).
  const STRAY_WAIT = 8000;
  const steersDone = (
    id: number, left: string[], stopped: boolean, run?: string, metas: (SteerMeta | null)[] = [],
  ) => {
    if (stopped) { toDraft(id, left, metas); return; }
    const stray = strayTexts(useChatStore.getState().queued, id, left);
    setQueued((q) => steersLater(q, id));
    // Tin của chính trang này: báo máy chủ là đã có nơi gửi, để nơi khác đang xem khỏi gửi thay.
    const own = [...left];
    for (const t of stray) own.splice(own.indexOf(t), 1);
    for (const t of own) if (t.trim()) void claimSteer(run, t);
    if (!stray.length) return;
    const uid = userScope(), from = Date.now() - 60_000;
    setTimeout(() => void serverMsgs(id).then((theirs) => {
      if (userScope() !== uid) return;
      const c = chatsRef.current.find((x) => x.id === id);
      const sent = [...(c?.msgs ?? []), ...(theirs ?? [])].filter((m) => m.role === "user" && m.time > from);
      const add = stray.filter((t) => !sent.some((m) => m.text === t));
      if (!c || !add.length) return;
      void Promise.all(add.map((t) => claimSteer(run, t))).then((got) => {
        const mineNow = add.filter((_, k) => got[k]);
        if (!mineNow.length || userScope() !== uid) return;
        const late = mineNow
          .map((text) => ({
            ...metas[left.indexOf(text)], id: Date.now() + Math.random(), chat: id, text, mode: "later" as const,
          }));
        setQueued((q) => [...q, ...late]);
      });
    }), STRAY_WAIT);
  };
  // Dừng câu trả lời của một đoạn chat (mặc định: đoạn đang mở). user = false: câu trả lời vừa hiện xong, chỉ dọn trạng thái.
  // Mặc định (nút Dừng, xóa đoạn chat): hủy luôn lượt ở máy chủ để không tốn thêm token, phần đã viết được giữ lại và đánh dấu đã dừng
  // (lượt sau model biết câu trả lời này chưa hoàn chỉnh). Chuyển mục hay đổi đoạn chat không gọi hàm này.
  const stop = (user: unknown = true, id: number | null = curRef.current) => {
    if (id === null) return;
    if (approvalRef.current && approvalRef.current.chat === id) { approvalRef.current.resolve({ decisions: {} }); setApproval(null); }
    gens.current.delete(id);
    setBusyOf(id, false);
    const run = runs.current.get(id);
    if (user !== false) {
      setQueued((q) => holdLater(q, id));
      // Máy chủ trả lời việc hủy kèm các tin model chưa đọc (steersDone gom hết về ô soạn). Lượt chưa kịp bắt đầu thì
      // không có câu trả lời đó.
      if (run) cancelRun(run); else toDraft(id, []);
    }
    runs.current.delete(id);
    patch(id, (ms) => ms.map((m) => (m.done ? m : { ...m, done: true, prog: undefined, ...(user !== false && m.role === "ai" ? { stopped: true, run: undefined, dur: Date.now() - m.time } : {}) })));
  };
  const capsRef = useRef(caps);
  capsRef.current = caps;
  const [artRefresh, setArtRefresh] = useState(0);
  const [artQ, setArtQ] = useState("");
  const [czTab, setCzTab] = useState<CzTab>("hub");
  // Plugin gắn với các nút studio (Thiết kế / Trình bày / Tài liệu): tên và số skill để hiện trên nút.
  const studios = useStudios(!!me);
  const openPlugins = () => { setCzTab("hub"); setView("customize"); };
  const projsRef = useRef<Project[]>([]);
  projsRef.current = projects;
  // Máy chủ vừa mở một lượt cho đoạn chat. Đã bấm Dừng trong lúc yêu cầu còn trên đường: hủy lượt đó, không gắn mã
  // vào tin (gắn thì lần mở sau lại nối vào một lượt người dùng đã dừng).
  const newRun = (id: number, run: string, gen: number) => {
    known.current.add(run);
    if (gens.current.get(id) === gen) { runs.current.set(id, run); return true; }
    if (userScope() !== "anon") cancelRun(run);
    return false;
  };
  // Lượt tiếp theo của cùng câu trả lời (chạy tiếp sau khi duyệt công cụ) đếm bước lại từ đầu: bỏ số bước đã thấy của
  // lượt trước, không thì các bước đầu và tin nhắn thêm của lượt mới bị coi là đã có.
  const withRun = (m: Msg, run: string): Msg => ({ ...m, run, ...(m.run && m.run !== run ? { seq: undefined } : {}) });
  const workOf = (x?: Msg) => (x?.role === "ai" ? { parts: x.parts, plan: x.plan, orch: x.orch, seq: x.seq } : {});
  // avoid: "Chạy lại bằng model khác" dưới câu trả lời của chế độ Tự động — lượt này vẫn Tự động nhưng tránh model đó. Truyền theo lượt, không qua biến dùng chung:
  // lượt dừng sớm (tệp đính kèm không đọc được) không được để lại model cần tránh cho tin nhắn sau, ở đoạn chat khác.
  // rejected: thẻ tệp báo lỗi của lượt này (tên, loại, lý do): máy chủ báo cho model để câu trả lời nói rõ tệp nào không đọc được và vì sao.
  // started: gọi khi máy chủ đã nhận lượt (runTurn bỏ dấu "đang chuẩn bị gửi").
  const streamReply = async (
    id: number, text: string, hist?: LLMMsg[], pid?: number, studio?: Chat["studio"], picked?: string[],
    avoid?: string, rejected?: Rejected[], started?: () => void,
  ) => {
    const gen = ++genSeq.current;
    gens.current.set(id, gen);
    setBusyOf(id, true);
    const t0 = Date.now();
    // Lần theo dõi này còn hiệu lực (chưa bị Dừng, chưa có lượt mới của cùng đoạn chat).
    const mine = () => gens.current.get(id) === gen;
    const meta: Partial<RunMeta> = {};
    const pr = pid !== undefined ? projsRef.current.find((x) => x.id === pid) : undefined;
    const history = (hist ?? [{ role: "user" as const, content: text }]).slice(-HISTORY_LIMIT);
    const system = pr ? buildSystemPrompt(pr, text) : "Bạn là một trợ lý AI hữu ích.";
    let reply: string;
    let usedSk: string[] = [], usedTl: string[] = [], libs: LibUse[] = [], via: string | null = null, viaTask: string | undefined;
    let outs: Msg["outs"] = [], trace: Msg["trace"] = [], cancelled = false, failed = false, said = "", notice: Msg["notice"], webs: Msg["webs"] = [];
    // Chữ đến theo thời gian thực, gộp lại vẽ khoảng 20 lần mỗi giây (deltaSink).
    const sink = deltaSink(mine, (t) => patch(id, (ms) => (ms.length && ms[ms.length - 1].role === "ai" ? [...ms.slice(0, -1), { ...ms[ms.length - 1], text: t, prog: undefined }] : ms)));
    const onDelta = sink.push;
    // Bước của lượt: lời dẫn (chuyển từ chữ đang viết sang nhật ký), công cụ, kết quả, danh sách việc; tin nhắn thêm đã ghép
    // thì đóng phần trả lời trước, hiện tin người dùng, phần tiếp theo của lượt nằm ở câu trả lời mới bên dưới.
    const onEvent = (ev: RunEv) => {
      if (!mine()) return;
      openBrowser(ev, id);
      if (ev.kind === "steer" || ev.kind === "added") { onSteered(id, ev); return; }
      if (ev.kind === "say") sink.drop();
      patch(id, (ms) => (ms.length && ms[ms.length - 1].role === "ai" ? [...ms.slice(0, -1), { ...ms[ms.length - 1], ...applyEvent(ms[ms.length - 1], ev), ...(ev.kind === "say" ? { text: "" } : {}) }] : ms));
    };
    try {
      // Skill hai câu trả lời gần nhất đã dùng: lượt tiếp nối (sửa, thêm, đổi) đọc lại để giữ cùng phong cách.
      const recentSkills = [...new Set((chatsRef.current.find((c) => c.id === id)?.msgs ?? []).filter((m) => m.role === "ai" && (m.skills?.length || m.libs?.length)).slice(-2)
        .flatMap((m) => [...(m.libs ?? []).flatMap((l) => l.skills), ...(m.skills ?? [])]))];
      // Lượt chạy bền: máy chủ trả lời ở nền; mã lượt lưu vào tin nhắn để tải lại trang vẫn nhận được kết quả.
      const lastMsg = (f: (m: Msg) => Msg) => patch(id, (ms) => (ms.length && ms[ms.length - 1].role === "ai" ? [...ms.slice(0, -1), f(ms[ms.length - 1])] : ms));
      // Synchro Desktop đã kết nối: máy chủ đưa công cụ của máy (tệp, terminal, ứng dụng) vào lượt này. Thư mục đã
      // kết nối được quét lại trước, để model biết tệp nào mới, đã sửa, đã xóa từ lượt trước. Đoạn chat ẩn danh: thư
      // mục chỉ quét trên máy, không gửi gì lên máy chủ.
      await deskSync(String(id), !!chatsRef.current.find((c) => c.id === id)?.inc);
      const deskT = await deskTurn(String(id));
      reply = await callLLM(system, history, 1500, undefined, true, { project: pid, conv: id, studio: studio ?? chatsRef.current.find((c) => c.id === id)?.studio, recentSkills, pickedSkills: picked,
        live: mine,
        onRun: (run) => { if (newRun(id, run, gen)) { started?.(); lastMsg((m) => withRun(m, run)); } },
        onProgress: (prog) => { if (mine()) lastMsg((m) => ({ ...m, prog })); }, onDelta, onEvent, meta,
        // Model của câu trả lời trước: người dùng chê ("làm lại", "sai rồi") thì chế độ Tự động đổi sang model khác.
        extra: { ...mixExtra(chatsRef.current.find((c) => c.id === id)),
          incognito: !!chatsRef.current.find((c) => c.id === id)?.inc,
          prevModel: [...(chatsRef.current.find((c) => c.id === id)?.msgs ?? [])].reverse()
            .find((m) => m.role === "ai" && m.done && m.via)?.via,
          // histTotal: số tin thật trước khi cắt còn HISTORY_LIMIT (để nối tiếp phiên CLI); tz: múi giờ của người dùng cho dòng giờ hiện tại.
          histTotal: hist?.length ?? 1, ...(hist && hist.length > HISTORY_LIMIT ? { olderDigest: olderDigest(hist.slice(0, -HISTORY_LIMIT)) } : {}), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(avoid ? { avoidModel: avoid } : {}), ...(rejected?.length ? { rejected } : {}),
          // Chip "Kiểu: …" của đoạn chat: máy chủ dùng phong cách đó làm mẫu cho sản phẩm thiết kế.
          designStyle: designStyleFor(id),
          // pjFull: trình duyệt có đủ dữ liệu dự án nên lời nhắc trên là bản đúng; dự án chỉ là bản rút gọn (stub) thì máy chủ tự thêm hướng dẫn dự án.
          ...(pr && !pr.stub ? { pjFull: true } : {}), ...(deskT ? { desktop: deskT } : {}) } });
      // Lượt xong: dòng "tệp mới" của hàng thư mục theo đúng máy chủ (tắt khi model đã được báo).
      deskAfterTurn(String(id));
      webs = meta.webs ?? [];
      // Tự động đã chuyển sang model khác vì model đầu lỗi / quá tải: giữ lời báo dưới câu trả lời (thanh thông báo chỉ hiện một lúc).
      // Tự động chạy bằng khóa API chung (có gói mà không dùng gói): giữ dòng nói lượt này tính vào hạn mức chi phí API.
      notice = metaNotice(meta);
      const used = meta.skills ?? [];
      libs = meta.libs ?? [];
      // Skill nằm trong thư viện đã hiện ở chip thư viện; mục "studio-…" / "lib-…" chỉ là mục lục, không hiện riêng.
      const inLib = new Set(libs.flatMap((l) => [l.key, ...l.skills]));
      usedSk = [...new Set(used.filter((u) => u.kind === "skill" && !inLib.has(u.name)).map((u) => u.name))];
      usedTl = [...new Set(used.filter((u) => u.kind === "tool").map((u) => u.name))];
      outs = meta.files ?? [];
      via = meta.route ?? null;
      viaTask = meta.routeTask;
      trace = meta.trace ?? [];
      cancelled = !!meta.cancelled;
      // Tin nhắn thêm tới khi model đã ở bước trả lời cuối: gửi thành lượt tiếp theo ngay khi xong (không mất tin).
      // Người dùng đã bấm Dừng: tin đó về ô soạn tin, không tự gửi.
      steersDone(id, meta.steer ?? [], !mine() || cancelled, runs.current.get(id), meta.steerMeta);
    } catch (e) {
      // Lượt lỗi vẫn trả các tin nhắn thêm model chưa đọc: bỏ qua thì tin do thẻ khác hay thiết bị khác gửi vào
      // mất hẳn.
      const lost = e instanceof LLMError ? e.data : undefined;
      steersDone(id, unreadSteers(lost), !mine(), runs.current.get(id), unreadMeta(lost));
      if (mine() && await answeredElsewhere(id, e)) { sink.cancel(); return; }
      // Máy chủ trả lời kèm lý do (kể cả lỗi của gói / model, mã 5xx): hiện đúng lý do; chỉ khi không có lý do mới báo chung chung.
      failed = true;
      // Lỗi mạng của trình duyệt (ui/session.ts đã đổi thành câu đọc được): nói là mất kết nối, không đổ cho model.
      said = e instanceof LLMError && e.message && !/^(LLM|Run|Lỗi) \d+$/.test(e.message) ? e.message
        : e instanceof TypeError && e.cause ? e.message : GENERIC_ERR;
      // Lỗi giữa chừng (hết hạn mức, treo…): chữ đã viết, tệp đã tạo vẫn giữ; lời báo lỗi hiện riêng bên dưới.
      const d = e instanceof LLMError ? e.data : {};
      const kept = typeof d.text === "string" && d.text.trim() ? d.text : "";
      reply = kept || said;
      notice = noticeOf(d, kept ? said : "", me?.isAdmin);
      if (Array.isArray(d.files)) outs = d.files as Msg["outs"];
      if (Array.isArray(d.trace)) trace = d.trace as Msg["trace"];
      if (Array.isArray(d.webSources)) webs = d.webSources as Msg["webs"];
      // Gói subscription hết hạn mức hoặc phiên đăng nhập hỏng: hỏi người dùng có chuyển sang khóa API của cùng hãng không (không tự chuyển).
      if (e instanceof LLMError && (e.data.planLimit || e.data.relogin) && typeof e.data.apiModel === "string") {
        const retry = () => { patch(id, (m) => [...m.slice(0, -1), { role: "ai", text: "", time: Date.now() }]); streamReply(id, text, hist, pid, studio, picked, avoid, rejected); };
        setTimeout(() => askPlanSwitch(e.data, retry), 300);
      }
    }
    sink.cancel();
    // Người dùng đã bấm Dừng: máy chủ trả phần đã viết và dấu vết (công cụ bị dừng ghi cancelled_by_user) — lưu lại cho lượt sau.
    if (!mine()) {
      const pend = sink.pending();
      if (cancelled) patch(id, (ms) => ms.map((m, k) => (k === ms.length - 1 && m.role === "ai" && m.stopped ? { ...m, text: m.text || reply || pend || "", trace: trace?.length ? trace : m.trace, outs: outs?.length ? outs : m.outs } : m)));
      return;
    }
    // Lượt lỗi: hiện thẻ lỗi ngay (không giả lập gõ chữ), giữ phần đã viết và nhật ký làm việc; không tính là câu trả lời xong.
    if (failed) {
      const partial = notice?.partial ? reply : sink.pending();
      patch(id, (m) => [...m.slice(0, -1), { ...workOf(m[m.length - 1]), role: "ai", text: partial ?? m[m.length - 1]?.text ?? "", failed: true, err: said, notice, done: true, time: Date.now(), dur: Date.now() - t0, outs: outs?.length ? outs : undefined, trace: trace?.length ? trace : undefined, webs: webs?.length ? webs : undefined }]);
      stop(false, id);
      doneAway(id, true);
      return;
    }
    // Đã dùng hướng dẫn cá nhân / ngữ cảnh dự án: chỉ đặt cờ để hiện chip trung tính dưới câu trả lời. Mọi câu trả lời thật đều truyền theo thời gian thực
    // (lượt chạy bền qua waitRun/pollRun), nên KHÔNG xét "streamed" — nếu không chip cá nhân không bao giờ hiện; chỉ cần lượt xong và không bị Dừng.
    // Không bao giờ ghép nội dung hướng dẫn vào chữ câu trả lời: dòng ghi chú kèm 90 ký tự đầu của hướng dẫn từng lộ hướng dẫn cá nhân trong lịch sử, bản chia sẻ, bản xuất.
    const insApplied = !cancelled && !!ins.trim();
    const pjApplied = !cancelled && !!pr && !!(projectBrief(pr) || pr.mem?.[0] || getRelevantContext(pr, text).length);
    // Câu trả lời đã đầy đủ thì hiện ngay (trước đây câu không truyền theo thời gian thực phải chờ 1,6 giây rồi mới gõ dần từng chữ).
    patch(id, (m) => [...m.slice(0, -1), { ...workOf(m[m.length - 1]), role: "ai", text: reply, done: true, ...(insApplied ? { insApplied } : {}), ...(pjApplied ? { pjApplied } : {}), time: Date.now(), dur: Date.now() - t0, skills: usedSk.length ? usedSk : undefined, libs: libs.length ? libs : undefined, tools: usedTl.length ? usedTl : undefined, outs: outs?.length ? outs : undefined, ...(notice ? { notice } : {}), via: via ?? undefined, viaTask: via ? viaTask : undefined, webs: webs?.length ? webs : undefined, trace: trace?.length ? trace : undefined, stopped: cancelled || undefined }]);
    finishReply(id, reply, pr, history, via, notice?.text);
  };
  // Hỏi Có / Không trước khi dùng khóa API dùng chung thay cho gói đã hết hạn mức. Đồng ý: nhóm model của hãng đó chuyển sang model API
  // (tới khi gói hồi lại), chọn model tương đương và gửi lại lượt vừa lỗi. Không đồng ý: giữ nguyên gói.
  const askPlanSwitch = (d: Record<string, unknown>, retry: () => void) => {
    const cli = String(d.planLimit ?? d.relogin), api = String(d.apiModel), apiName = typeof d.apiModelName === "string" ? d.apiModelName : modelName(api);
    const name = ({ claude: "Claude", codex: "ChatGPT", agy: "Gemini", grok: "Grok" } as Record<string, string>)[cli] ?? cli;
    const at = typeof d.resetsAt === "number" ? resetClock(d.resetsAt, getLang()) : "";
    setGc({
      title: d.relogin ? tf("Gói {name} cần đăng nhập lại", { name }) : tf("Gói {name} đã hết hạn mức", { name }),
      text: at
        ? tf("Chuyển sang khóa API {name} dùng chung ({api}) cho tới khi gói hồi lại ({at})? Tin nhắn vừa rồi sẽ được gửi lại bằng khóa API. Chọn Hủy để giữ nguyên gói.", { name, api: apiName, at })
        : tf("Chuyển sang khóa API {name} dùng chung ({api}) cho tới khi gói dùng lại được? Tin nhắn vừa rồi sẽ được gửi lại bằng khóa API. Chọn Hủy để giữ nguyên gói.", { name, api: apiName }),
      ok: trc("Dùng khóa API", "gói hết hạn mức"),
      safe: true,
      fn: async () => {
        await fetch(`/api/engines/${cli}/use-api`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: true }) }).catch(() => null);
        await refreshModels();
        setActiveModel(api); setModel(api);
        retry();
      },
    });
  };
  // Câu trả lời đã hiện xong: lưu artifact (bản đầy đủ, đã áp các bản sửa), thông báo, rút trí nhớ dự án.
  // Artifact trong câu trả lời vừa xong: lưu bản đầy đủ (đã áp các bản sửa) lên máy chủ, rồi nhờ hội đồng phản biện đọc lại
  // các sản phẩm quan trọng ở nền (code, trang web, ứng dụng React) bằng model của hãng khác.
  const afterArtifacts = (id: number, reply: string, gen = "", question = "", byUser = false) => {
    const c = chatsRef.current.find((x) => x.id === id);
    if (!capsRef.current.art || !hasArtifacts(reply) || !c || c.inc) return;
    const st = new Map<string, ArtVersion>();
    for (const m of c.msgs) if (m.role === "ai" && m.text !== reply) for (const sg of splitArtifacts(m.text)) if (sg.kind === "art") st.set(sg.art.ident, resolveArt(st.get(sg.art.ident), sg.art));
    const full = splitArtifacts(reply).flatMap((sg): ArtBlock[] => { if (sg.kind !== "art") return []; const r = resolveArt(st.get(sg.art.ident), sg.art); st.set(sg.art.ident, r); return r.fix?.failed.length ? [] : [{ ident: r.ident, title: r.title, type: r.type, lang: r.lang, content: r.content, complete: r.complete }]; });
    if (full.length) saveArtifacts(String(id), full).then(() => setArtRefresh((n) => n + 1));
    // Phản biện tự động chạy trên gói của người dùng (mỗi lần một lượt tính vào hạn mức): một lần cho mỗi artifact được viết lại trọn trong câu
    // trả lời này, bản cuối cùng của nó. Bản sửa nhỏ model tự viết (mode="patch") không tự phản biện lại; người dùng vẫn bấm được.
    // byUser: người dùng vừa bấm "Áp dụng sửa" / đổi phong cách: phản biện lại để xác nhận bản sửa.
    const whole = new Set(splitArtifacts(reply).flatMap((sg) => (sg.kind === "art" && (byUser || !sg.art.patch) ? [sg.art.ident] : [])));
    const last = new Map(full.filter((a) => whole.has(a.ident)).map((a) => [a.ident, a]));
    if (capsRef.current.crit) for (const a of last.values()) if (important(a)) runCritic(id, a, gen, question, true);
  };
  const runCritic = (id: number, a: ArtBlock, gen = "", question = "", auto = false) => {
    const key = criticKey(a.ident, a.content);
    // Giữ kết quả của 30 phiên bản gần nhất trong đoạn chat.
    const put = (e: CriticEntry) => setChats((cs) => cs.map((c) => (c.id !== id ? c : { ...c, critic: Object.fromEntries([...Object.entries(c.critic ?? {}).filter(([k]) => k !== key).sort((x, y) => y[1].at - x[1].at).slice(0, 29), [key, e]]) })));
    put({ status: "run", findings: [], by: [], at: Date.now() });
    fetch("/api/critic", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: a.title, type: a.type, lang: a.lang, content: a.content, model: gen, question: question.slice(0, 1500), auto, ui: getLang() }) })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        // Máy chủ bỏ qua lần tự chạy này: không có kết quả nào để hiện, càng không phải dấu "Ổn".
        if (r.ok && j.skipped) { setChats((cs) => cs.map((c) => (c.id !== id || !c.critic ? c : { ...c, critic: Object.fromEntries(Object.entries(c.critic).filter(([k]) => k !== key)) }))); return; }
        put(r.ok ? { status: "done", findings: Array.isArray(j.findings) ? j.findings : [], by: Array.isArray(j.by) ? j.by : [], at: Date.now() } : { status: "error", findings: [], by: [], at: Date.now(), error: j.error || tr("Hội đồng phản biện chưa trả lời được.") });
      })
      .catch(() => put({ status: "error", findings: [], by: [], at: Date.now(), error: tr("Không kết nối được tới máy chủ.") }));
  };
  // Áp dụng sửa: thêm một cặp tin (yêu cầu + bản sửa SEARCH/REPLACE) vào đoạn chat, thành phiên bản mới của artifact ngay,
  // không cần gọi model; lượt sau model cũng thấy bản sửa này trong lịch sử.
  const applyFix = (id: number, a: { ident: string; title: string; content: string }, f: Finding) => {
    const p = fixPatch(a.content, f);
    if (!p) { say(tr("Không áp được bản sửa này. Hãy nhờ Synchro sửa trong khung chat.")); return; }
    const where = f.line_start === f.line_end ? `${tr("dòng")} ${f.line_start}` : `${tr("dòng")} ${f.line_start}–${f.line_end}`;
    const now = Date.now();
    const ai = `${tr("Đã áp dụng bản sửa của hội đồng phản biện")}: ${f.title}.\n\n<artifact identifier="${a.ident}" mode="patch">\n${p}\n</artifact>`;
    patch(id, (m) => [...m, { role: "user", text: `${tr("Áp dụng sửa")} “${f.title}” (${a.title}, ${where})`, time: now }, { role: "ai", text: ai, done: true, time: now }]);
    setArtSel({ chat: id, ident: a.ident, v: 0, follow: true });
    say(tr("Đã áp dụng bản sửa, tạo phiên bản mới"));
    setTimeout(() => afterArtifacts(id, ai, "", "", true), 0);
  };
  // Đổi phong cách artifact không gọi model: một cặp tin (yêu cầu + bản sửa data-sx-preset) thành phiên bản mới, lượt sau model thấy phong cách mới trong lịch sử.
  // Bộ thiết kế (artkit, designpresets: hơn 100 KB) chỉ tải khi bấm đổi phong cách, không nằm trong phần tải đầu (blueprint B3.2).
  const restyle = async (id: number, a: { ident: string; title: string; content: string }, preset: string) => {
    const [{ restylePatch }, { presetOf }] = await Promise.all([import("../shared/artkit"), import("../shared/designpresets")]);
    const p = restylePatch(a.content, preset);
    if (!p) return;
    const now = Date.now(), label = tr(presetOf(preset)?.name ?? preset);
    const ai = `${tr("Đã đổi phong cách sang")} ${label}.\n\n<artifact identifier="${a.ident}" mode="patch">\n${p}\n</artifact>`;
    patch(id, (m) => [...m, { role: "user", text: `${tr("Đổi phong cách")} “${a.title}” → ${label}`, time: now }, { role: "ai", text: ai, done: true, time: now }]);
    setArtSel({ chat: id, ident: a.ident, v: 0, follow: true });
    setTimeout(() => afterArtifacts(id, ai, "", "", true), 0);
  };
  // Tự đặt tên đoạn chat theo nội dung (như Claude): sau câu trả lời đầu tiên; tin đầu chỉ là lời chào thì đặt lại sau tin thứ ba.
  // Người dùng đã tự đổi tên thì giữ nguyên; force: người dùng bấm "Đặt tên tự động".
  const titling = useRef(new Set<number>());
  const autoTitle = (id: number, force = false) => {
    const c = chatsRef.current.find((x) => x.id === id);
    if (!c || c.inc || titling.current.has(id) || (c.named && !force)) return;
    const users = c.msgs.filter((m) => m.role === "user" && !m.steer && m.text.trim());
    const n = users.length;
    if (!n || (!force && c.titled !== undefined && !(c.titled < 3 && n >= 3 && vagueMsg(users[0].text)))) return;
    titling.current.add(id);
    const messages = c.msgs.filter((m) => m.text.trim() && !m.failed && (m.role === "user" || m.done)).slice(0, 6).map((m) => ({ role: m.role === "ai" ? "assistant" : "user", text: m.text.slice(0, 4000) }));
    fetch("/api/title", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages }) })
      .then(async (r) => { const j = await r.json().catch(() => null); return r.ok && typeof j?.title === "string" ? (j.title as string) : ""; })
      .catch(() => "")
      .then((t) => {
        // Đặt tên hỏng (máy chủ bận, model lỗi) thì chưa đánh dấu là đã đặt: câu trả lời sau thử lại, không để đoạn chat mãi không tên.
        setChats((cs) => cs.map((x) => (x.id !== id || !t ? x : { ...x, titled: n, ...(force || !x.named ? { title: t, named: undefined } : {}) })));
        if (force && !t) say("Chưa đặt được tên tự động. Thử lại sau.");
      })
      .finally(() => titling.current.delete(id));
  };
  const finishReply = (id: number, reply: string, pr: Project | undefined, history: LLMMsg[], via?: string | null,
    note?: string) => {
    stop(false, id);
    doneAway(id, false, note);
    setTimeout(() => autoTitle(id), 300);
    const q = [...history].reverse().find((m) => m.role === "user");
    afterArtifacts(id, reply, via || (model !== AUTO ? model : ""), typeof q?.content === "string" ? q.content : "");
    if (notif[0] && document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("Synchro", { body: tr("Câu trả lời đã hoàn tất.") });
    if (pr && history.filter((m) => m.role === "user").length % MEMORY_EVERY_N_USER_MSGS === 0) {
      const full: LLMMsg[] = [...history, { role: "assistant", content: reply }];
      extractMemory(projsRef.current.find((x) => x.id === pr.id) ?? pr, full).then((items) => {
        if (!items.length) return;
        setProjects((ps) => ps.map((x) => (x.id === pr.id ? { ...x, mem: [...(x.mem ?? []), ...items.filter((c) => !(x.mem ?? []).some((m) => m.content === c)).map((c, k) => ({ id: Date.now() + k, content: c }))] } : x)));
      });
    }
  };
  // Mở ứng dụng nội bộ khi chưa đăng nhập: /apps/<id> chuyển về đây kèm ?next=, đăng nhập xong thì quay lại đúng ứng dụng.
  // Đăng nhập Synchro Desktop qua trình duyệt (/desktop/signin?h=…) cũng quay lại đúng trang hỏi đồng ý.
  useEffect(() => {
    if (!me) return;
    const n = new URLSearchParams(location.search).get("next");
    if (n && /^\/(apps\/[\w-]{1,40}|desktop\/signin\?h=[\w-]{10,40})$/.test(n)) location.replace(n);
  }, [me]);
  // Câu trả lời xong khi người dùng đang ở mục khác hoặc đoạn chat khác: báo một dòng để họ biết quay lại xem.
  // note: dòng dưới câu trả lời (đã đổi model…) mà họ chưa thấy.
  const doneAway = (id: number, failed = false, note = "") => {
    if (viewRef.current === "chat" && curRef.current === id) return;
    const c = chatsRef.current.find((x) => x.id === id);
    if (!c || document.hidden) return;
    const what = failed ? tf("Câu trả lời trong “{title}” gặp lỗi", { title: c.title })
      : tf("Synchro đã trả lời xong “{title}”", { title: c.title });
    if (told.current.was.some((w) => saysGone(note, w))) return say(what);
    if (note) told.current.lines.push(note);
    say(note ? `${what}. ${tr(note)}` : what);
  };
  // Câu trả lời còn đang chạy ở máy chủ mà trang này không theo dõi (vừa mở lại trang, hay thiết bị khác vừa gửi và
  // đồng bộ về): nối vào lượt đó, hiện bước đang làm, nhận kết quả khi xong. here: lượt có từ lúc mở trang (của chính
  // máy này).
  const attachChat = (c: Chat, first: string, here: boolean) => {
    let rid = first;
    const t0 = c.msgs[c.msgs.length - 1].time ?? Date.now();
    const set = (f: (m: Msg) => Msg) => patch(c.id, (ms) =>
      (ms.length && ms[ms.length - 1].run === rid ? [...ms.slice(0, -1), f(ms[ms.length - 1])] : ms));
    const gen = ++genSeq.current;
    gens.current.set(c.id, gen);
    newRun(c.id, rid, gen);
    setBusyOf(c.id, true);
    set((m) => ({ ...m, done: false }));
    const mine = () => gens.current.get(c.id) === gen;
    const meta: Partial<RunMeta> = {};
    // Chữ của lượt nối lại cũng gộp như lượt đang gửi (trước đây mỗi mẩu chữ dựng lại cả trang).
    const sink = deltaSink(mine, (text) => set((m) => ({ ...m, text, prog: undefined })));
    const onEvent = (ev: RunEv) => {
      if (!mine()) return;
      openBrowser(ev, c.id);
      if (ev.kind === "steer" || ev.kind === "added") { onSteered(c.id, ev); return; }
      if (ev.kind === "say") sink.drop();
      set((m) => ({ ...m, ...applyEvent(m, ev), ...(ev.kind === "say" ? { text: "" } : {}) }));
    };
    // Duyệt công cụ xong thì máy chủ chạy tiếp bằng một lượt mới: tin giữ mã lượt mới, để Dừng đúng lượt và tải lại
    // trang lần nữa vẫn nối được.
    const onRun = (run: string) => { if (newRun(c.id, run, gen)) { set((m) => withRun(m, run)); rid = run; } };
    attachRun(rid, { conv: c.id, meta, onRun, onEvent, onDelta: (text) => { if (mine()) sink.push(text); },
      onProgress: (prog) => { if (mine()) set((m) => ({ ...m, prog })); } }).then((text) => {
      sink.cancel();
      const used = meta.skills ?? [], libs = meta.libs ?? [], outs = meta.files ?? [], trace = meta.trace ?? [];
      const stopped = !!meta.cancelled;
      steersDone(c.id, meta.steer ?? [], !mine() || stopped, rid, meta.steerMeta);
      // Người dùng bấm Dừng trong lúc chờ: tin đã đánh dấu dừng, chỉ giữ thêm phần máy chủ trả về. Chữ chưa kịp vẽ
      // (sink.pending(), cancel() không xóa): dự phòng khi tin chưa có chữ và máy chủ không trả lại phần đã viết.
      if (!mine()) {
        const pend = sink.pending();
        const keep = (m: Msg): Msg =>
          ({ ...m, text: m.text || text || pend || "", trace: trace.length ? trace : m.trace });
        if (stopped) {
          patch(c.id, (ms) => ms.map((m, k) => (k === ms.length - 1 && m.role === "ai" && m.stopped ? keep(m) : m)));
        }
        return;
      }
      const inLib = new Set(libs.flatMap((l) => [l.key, ...l.skills]));
      const sk = [...new Set(used.filter((u) => u.kind === "skill" && !inLib.has(u.name)).map((u) => u.name))];
      const tl = [...new Set(used.filter((u) => u.kind === "tool").map((u) => u.name))];
      const via = meta.route ?? null;
      const some = <T,>(l?: T[]) => (l?.length ? l : undefined);
      set((m) => ({ ...m, text, done: true, prog: undefined, run: undefined, time: Date.now(), dur: Date.now() - t0,
        skills: some(sk), libs: some(libs), tools: some(tl), outs: some(outs), trace: some(trace),
        webs: some(meta.webs), notice: metaNotice(meta),
        via: via ?? undefined, viaTask: via ? meta.routeTask : undefined, stopped: stopped || undefined }));
      stop(false, c.id);
      // Lượt của thiết bị khác: nơi gửi tự báo và tự đặt tên, ở đây chỉ đặt tên thay khi nơi đó đã đóng.
      if (here) doneAway(c.id, false, metaNotice(meta)?.text);
      setTimeout(() => autoTitle(c.id), here ? 300 : STRAY_WAIT);
    }, async (e) => {
      sink.cancel();
      const lost = e instanceof LLMError ? e.data : undefined;
      steersDone(c.id, unreadSteers(lost), !mine(), rid, unreadMeta(lost));
      if (!mine() || (await answeredElsewhere(c.id, e))) return;
      const said = e instanceof LLMError && e.message ? e.message : GENERIC_ERR;
      const d = e instanceof LLMError ? e.data : {};
      const kept = typeof d.text === "string" && d.text.trim() ? d.text : "";
      // Lỗi mạng / lỗi không kèm chữ: giữ mẩu chữ chưa kịp vẽ (mới hơn m.text; ở tab nền có khi là cả câu vì
      // requestAnimationFrame không chạy).
      const pend = sink.pending();
      set((m) => ({ ...m, done: true, prog: undefined, run: undefined, failed: true, err: said,
        text: kept || pend || m.text, notice: noticeOf(d, kept ? said : "", me?.isAdmin),
        ...(Array.isArray(d.files) && d.files.length ? { outs: d.files as Msg["outs"] } : {}),
        ...(Array.isArray(d.trace) && d.trace.length ? { trace: d.trace as Msg["trace"] } : {}) }));
      stop(false, c.id);
    });
  };
  // Thẻ duyệt hiện ở mọi thiết bị đang xem lượt đó, ai trả lời trước thì lượt đi tiếp ở nơi đó. Ở đây: thôi theo dõi,
  // lấy bản của máy chủ; bản đó mang mã lượt mới thì trang nối vào như với mọi lượt của thiết bị khác.
  const answeredElsewhere = async (id: number, e?: unknown): Promise<boolean> => {
    if (e !== undefined && !(e instanceof LLMError && e.status === 410)) return false;
    const gen = gens.current.get(id), theirs = await serverMsgs(id);
    const msgs = movedOn(chatsRef.current.find((c) => c.id === id)?.msgs ?? [], theirs ?? undefined, known.current);
    if (!msgs || gens.current.get(id) !== gen) return false;
    gens.current.delete(id);
    runs.current.delete(id);
    setBusyOf(id, false);
    if (approvalRef.current?.chat === id) { approvalRef.current.resolve({ decisions: {} }); setApproval(null); }
    patch(id, () => msgs);
    return true;
  };
  useEffect(() => {
    const id = approval?.chat;
    if (id === null || id === undefined) return;
    const t = setInterval(() => { if (!document.hidden) void answeredElsewhere(id); }, 5000);
    return () => clearInterval(t);
  }, [approval]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lần quét đầu sau khi đọc xong kho của máy, rồi mỗi khi danh sách đoạn chat đổi (bản đồng bộ về, thân đọc xong
  // sau). Hoãn một nhịp: lúc gửi tin, tin được thêm vào kho trước khi đoạn chat được đánh dấu đang chạy.
  const resumed = useRef<string | null>(null);
  const uid = me?.id;
  useEffect(() => {
    if (!loaded || !uid || userScope() !== uid) return;
    let dead: Set<string> = new Set(), t: ReturnType<typeof setTimeout> | null = null, off = false;
    const scan = (here: boolean) => {
      t = null;
      const { chats, running: on } = useChatStore.getState();
      for (const c of chats) {
        if (on.has(c.id)) continue;
        const run = runToJoin(c, known.current), bad = run ? null : failBare(c, dead);
        if (run) attachChat(c, run, here);
        else if (bad) patch(c.id, () => bad);
      }
    };
    const soon = () => { t ??= setTimeout(() => scan(false), 0); };
    const first = resumed.current !== uid;
    if (first) {
      resumed.current = uid;
      known.current.clear();
      scan(true);
      // Sau khi các lượt còn chạy đã được đánh dấu: tin chờ của đoạn chat đó không được gửi sớm thành lượt song song.
      // Tin nhắn thêm mà lượt không còn chạy thì gửi thành lượt mới.
      const { chats, running: on } = useChatStore.getState();
      const back = readQueue(uid, chats).map((q) => (on.has(q.chat) ? q : { ...q, mode: "later" as const }));
      if (back.length) setQueued((q) => [...back, ...q]);
    }
    // Trang cũ vừa đóng có khi nhả khóa chậm vài giây: xem lại một lần.
    const look = () => void deadWaits(uid).then((d) => {
      if (off || !d.size) return;
      dead = d;
      scan(false);
      dropWaits(uid, d, useChatStore.getState().chats);
    });
    look();
    const again = setTimeout(look, 4000);
    const stopSub = useChatStore.subscribe((st, pv) => {
      if (st.chats !== pv.chats) soon();
      if (st.queued !== pv.queued && userScope() === uid) keepQueue(uid, st.queued, st.chats);
    });
    return () => { off = true; stopSub(); clearTimeout(again); if (t) clearTimeout(t); };
  }, [loaded, uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const [undoTurn, setUndoTurn] = useState<{ chat: number; msgs: Msg[]; compact: Chat["compact"]; n: number } | null>(null);
  // fresh: luôn mở đoạn chat mới (nhập nhanh của Synchro Desktop). draft: khóa nháp mà thư mục đã được cấp theo.
  type SendOpts = { fresh?: boolean; draft?: string };
  const send = (t: string, f: string[] = [], pick?: { id: string; label: string }[], o: SendOpts = {}) => {
    if (busy) return;
    setUndoTurn(null);
    const was = view === "chat" ? curChat() : undefined;
    if (was?.stub) return say(was.local ? "Đang mở đoạn chat, hãy thử lại sau giây lát" : "Đoạn chat đang tải từ máy chủ, hãy thử lại sau giây lát");
    stickToBottom();
    const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
    const pm = (x: string) => { const [t, ap] = x.split(" "); const [h, m] = t.split(":").map(Number); return ((h % 12) + (ap === "PM" ? 12 : 0)) * 60 + m; };
    const quiet = (d: number) => { const w = qtimes[d]; if (!w || !qdays.includes(d)) return false; const a = pm(w[0]), b = pm(w[1]); return a > b ? mins >= a : mins >= a && mins < b; };
    if (quiet(now.getDay()) || (mins < 12 * 60 && quiet((now.getDay() + 6) % 7))) say("Đang trong giờ yên tĩnh bạn đã đặt — hãy cân nhắc nghỉ ngơi");
    const tp = tplMode ? TPLS.find((x) => x.k === tplMode) : undefined;
    const msgs: Msg[] = [{ role: "user", text: t, files: f.length ? f : undefined, pick, time: Date.now(), sys: tp?.sys ?? (view === "project" ? proj?.ins : undefined) }, { role: "ai", text: "", time: Date.now() }];
    let id = cur;
    // Dự án của lượt này. Đoạn chat mới (kể cả chọn dự án ở khung soạn của trang chủ): lấy đúng dự án vừa gán, không tìm trong chatsRef — đoạn chat mới
    // chưa có ở đó cho tới lần vẽ sau, nên câu đầu từng đi không kèm dự án (không có hướng dẫn dự án, còn đi đường nhanh).
    let pid: number | undefined;
    if (o.fresh || view !== "chat" || id === null) {
      id = Date.now();
      const nid = id;
      // Thư mục gắn trước tin đầu (khóa nháp) đi theo đoạn chat vừa có id.
      if (desk()) {
        deskRebind(o.draft ?? deskDraft, String(nid));
        if (!o.draft) setDeskDraft(newDraftKey());
      }
      const np = nextProj ?? (view === "project" ? curProj ?? undefined : undefined);
      pid = np;
      setChats((cs) => [{ id: nid, title: roughTitle(t), msgs, inc: incog || undefined, project: np, studio: tp ? STUDIO_OF[tp.k] : undefined }, ...cs]);
      // Chip "Kiểu: …" đặt ở ô soạn của trang chủ thuộc về đoạn chat vừa tạo này, không về đoạn chat nào mở sau.
      adoptNewChip(nid);
      setNextProj(undefined);
      setCur(id);
      setView("chat");
    } else {
      const eid = id;
      pid = chatsRef.current.find((c) => c.id === eid)?.project;
      patch(id, (m) => [...m, ...msgs]);
      // Nhắn tiếp vào đoạn đã lưu trữ: nó lại là việc đang làm, về danh sách.
      useChatStore.getState().archiveChats([eid], false);
    }
    // Chỉ các tệp vừa gửi: tin gửi từ nút gợi ý hay ứng dụng máy tính không động tới thẻ đang chờ trong ô soạn.
    setFiles((o) => o.filter((n) => !f.includes(n)));
    setTplMode(null);
    setPrefill({ t: "", n: 0 });
    // Tin trước lượt này: đọc từ đoạn chat lấy TRƯỚC khi thêm tin mới (chatsRef đọc thẳng kho, đã có tin vừa thêm).
    const prior = id !== null && view === "chat" && !o.fresh ? (was?.msgs ?? []) : [];
    // Lịch sử theo chuẩn Synchro (history.ts): kèm dấu vết công cụ, đánh dấu câu trả lời bị dừng, bỏ phần đã nén.
    const hist: LLMMsg[] = [...chatHistory(prior, chatsRef.current.find((c) => c.id === id)?.compact), { role: "user", content: t }];
    runTurn(id, t, f, hist, pid, tp ? STUDIO_OF[tp.k] : undefined, pick?.map((x) => x.id));
  };
  // Chạy một lượt: đọc các tệp đính kèm chưa có trên máy chủ rồi gọi model (gửi mới, thử lại, sửa tin đã gửi).
  const runTurn = (id: number, t: string, f: string[], hist: LLMMsg[], pid?: number, studio?: Chat["studio"], picked?: string[], avoid?: string) => {
    // Từ lúc này đoạn chat đã bận (nút Dừng hiện, tin gửi thêm xếp hàng), không đợi tải và đọc tệp xong. Trước đây
    // trong lúc đó gửi thêm một tin là mở lượt thứ hai song song, hai câu trả lời ghi lẫn vào nhau.
    const gen = ++genSeq.current;
    let at = gen; // thế hệ hiện tại của lượt này (streamReply nhận thế hệ mới)
    gens.current.set(id, gen);
    setBusyOf(id, true);
    const chat = chatsRef.current.find((c) => c.id === id), n = chat?.msgs.length ?? 0;
    const asked = chat?.msgs[n - 2]?.time;
    const free = chat && !chat.inc && n ? holdWait(userScope(), id, chat.msgs[n - 1].time) : () => {};
    const fail = (err: string) => {
      free();
      patch(id, (m) => [...m.slice(0, -1), { role: "ai", text: "", failed: true, err, time: Date.now(), done: true }]);
      stop(false, id);
      doneAway(id, true);
    };
    fileContext(f, t).then(({ blocks, errors, rejected, failed }) => {
      errors.forEach((m) => say(m));
      // Nhớ mã tệp trên máy chủ: các lượt sau (kể cả khi chế độ Tự động đổi model) gửi lại tệp này cùng lịch sử. Nhớ
      // cả khi đã bấm Dừng, để "Thử lại" còn tệp.
      const fids = fidsOf(f);
      if (Object.keys(fids).length) {
        const add = (m: Msg) => ({ ...m, fids: { ...m.fids, ...fids } });
        patch(id, (ms) => ms.map((m) => (m.role === "user" && m.time === asked ? add(m) : m)));
      }
      // Người dùng đã bấm Dừng (hay xóa đoạn chat) trong lúc chờ tệp.
      if (gens.current.get(id) !== gen) { free(); return; }
      // Không lấy được nội dung các tệp đọc được: báo ngay trong khung trả lời, không hỏi model như thể tin nhắn không có tệp.
      // Tệp bị từ chối (thẻ báo lỗi) thì vẫn gửi lượt, kèm danh sách để model nói rõ tệp nào không đọc được và vì sao.
      if (failed) return fail(errors[errors.length - 1] ?? "Không lấy được nội dung tệp đính kèm. Hãy gửi lại.");
      if (blocks.length) { const c = hist[hist.length - 1].content; hist[hist.length - 1] = { role: "user", content: [...(Array.isArray(c) ? c : [{ type: "text" as const, text: t || "Hãy xem các tệp đính kèm." }]), ...blocks] }; }
      else if (rejected.length && !t.trim()) hist[hist.length - 1] = { role: "user", content: "Hãy xem các tệp đính kèm." };
      const turn = streamReply(id, t, hist, pid, studio, picked, avoid, rejected, free);
      at = gens.current.get(id) ?? gen;
      return turn.finally(free);
    }).catch((e: unknown) => {
      console.error("[chat] không gửi được lượt", e);
      free();
      // Lượt nào còn dấu bận thì phải được đóng lại, không thì đoạn chat kẹt ở "đang trả lời" mãi.
      if (gens.current.get(id) === at) fail(GENERIC_ERR);
    });
  };
  // Gửi lại tin thứ k của đoạn chat (u: nội dung tin đó, đã sửa hoặc không): bỏ mọi tin sau nó, lượt mới giữ nguyên tệp và skill đã chọn.
  // Số tin đổi nên máy chủ tự mở phiên CLI mới kèm lịch sử (subs.ts, so số lượt) thay vì nối vào phiên cũ.
  const resend = (c: Chat, k: number, u: Msg, avoid?: string) => {
    stickToBottom();
    const upto = [...c.msgs.slice(0, k), u];
    const compact = c.compact && c.compact.upto <= k ? c.compact : undefined;
    // Sửa tin hay thử lại đều thay các tin phía sau: giữ bản cũ để khôi phục được, tới khi gửi tin mới.
    const lost = c.msgs.slice(k + 1).filter((m) => !m.failed && m.text.trim());
    setUndoTurn(lost.length ? { chat: c.id, msgs: c.msgs, compact: c.compact, n: lost.length } : null);
    setChats((cs) => cs.map((x) => (x.id === c.id ? { ...x, compact, msgs: [...upto, { role: "ai", text: "", time: Date.now() }] } : x)));
    runTurn(c.id, u.text, (u.files ?? []).filter((n) => !u.fids?.[n]), chatHistory(upto, compact), c.project, c.studio, u.pick?.map((x) => x.id), avoid);
  };
  // Rẽ nhánh đoạn chat từ một câu trả lời: chép các tin tới đó sang đoạn chat mới (cùng dự án, chế độ), mở đoạn chat mới để hỏi tiếp theo hướng khác.
  // Không chép mã lượt đang chạy, kết quả hội đồng phản biện hay bản nén ngữ cảnh: nhánh mới gửi lại đủ lịch sử ở lượt đầu.
  const fork = (i: number) => {
    const c = curChat();
    if (!c || c.inc || c.stub) return;
    const id = Date.now();
    const msgs = c.msgs.slice(0, i + 1).map((m) => ({ ...m, run: undefined, prog: undefined, done: true }));
    const title = tf("{title} · nhánh", { title: c.title });
    setChats((cs) => [{ id, title, named: true, msgs, project: c.project, studio: c.studio, mixer: c.mixer, pins: c.pins }, ...cs]);
    setUndoTurn(null);
    setCur(id);
    setView("chat");
    say("Đã rẽ nhánh thành đoạn chat mới, đoạn chat gốc giữ nguyên");
  };
  const undoLost = () => {
    const u = undoTurn;
    if (!u) return;
    setUndoTurn(null);
    if (running.has(u.chat)) stop(true, u.chat);
    setChats((cs) => cs.map((x) => (x.id === u.chat ? { ...x, msgs: u.msgs, compact: u.compact } : x)));
  };
  // Thử lại sau lượt lỗi đã làm được một phần (bị ngắt vì hết hạn mức giữa lúc tra cứu…): giữ lượt đó trong lịch sử (phần đã viết, dấu vết công cụ)
  // và làm tiếp, không vứt đi rồi làm lại từ đầu. "Chạy lại bằng model khác" (avoid) vẫn là chạy lại từ đầu.
  const retry = (avoid?: string) => {
    const chat = curChat();
    if (!chat || busy) return;
    if (!avoid && continuable(chat.msgs[chat.msgs.length - 1])) { send(tr("Tiếp tục từ chỗ đang dở")); return; }
    const k = chat.msgs.map((m) => m.role).lastIndexOf("user");
    if (k >= 0) resend(chat, k, chat.msgs[k], avoid);
  };
  retryRef.current = retry;
  // Đổi model bằng một lần bấm sau khi lượt lỗi. Đã có phần làm dở thì làm tiếp (dấu vết công cụ nằm trong lịch sử, model mới biết việc nào đã xong),
  // chưa có gì thì gửi lại đúng tin vừa rồi. Đang để Tự động thì giữ Tự động: máy chủ đã biết model nào đang nghỉ.
  const switchModel = (key: string) => {
    if (!curChat() || busy) return;
    if (model !== AUTO) { setActiveModel(key); setModel(key); }
    retry();
  };
  const copy = (key: string, text: string) => {
    void copySay(text, say, "Đã sao chép").then((ok) => {
      if (!ok) return;
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    });
  };
  // Đọc to câu trả lời bằng giọng ElevenLabs (giọng chọn ở Cài đặt → Giọng nói); chưa có ElevenLabs thì dùng giọng của trình duyệt.
  const aiSpeak = useRef<Speaking | null>(null);
  const stopSpeak = () => { aiSpeak.current?.stop(); aiSpeak.current = null; stopBrowserRead(); };
  const speak = async (key: string, text: string) => {
    if (speaking === key) { stopSpeak(); setSpeaking(null); return; }
    stopSpeak();
    setSpeaking(key);
    // Không đọc mã nguồn artifact, khối code và ký hiệu Markdown; câu trả lời chỉ có sản phẩm thì nói rõ thay vì im lặng.
    const parts = toSpeech(text), clean = parts.join(" ");
    if (!clean) { setSpeaking(null); return say("Câu trả lời này chỉ có sản phẩm, không có chữ để đọc"); }
    const browserRead = (list: string[]) => {
      // Đọc bằng đúng ngôn ngữ của câu trả lời (có dấu tiếng Việt thì giọng Việt), không ép theo cài đặt. Đọc từng đoạn: trình duyệt hay dừng giữa chừng với đoạn dài.
      const pref = VOICE_LANG[vlang] ?? "vi-VN", lang = VI.test(clean) ? "vi-VN" : pref.startsWith("vi") ? "en-US" : pref;
      const off = () => setSpeaking((k) => (k === key ? null : k));
      // Máy không có giọng, giọng lỗi: dừng và báo một lần, không kẹt ở trạng thái đang đọc.
      readBrowser(list, { lang, rate: VOICE_RATE[vspeed] ?? 1, onEnd: off, onFail: (m) => { off(); say(m); }, onNote: say });
    };
    const ai = await speakAI(clean, { voice: vvoice, speed: elSpeed(VOICE_RATE[vspeed] ?? 1) });
    if (ai) {
      aiSpeak.current = ai;
      void ai.done.then((ok) => {
        if (aiSpeak.current === ai) aiSpeak.current = null;
        // Giọng AI dừng giữa chừng (hết hạn mức, hết credit, mất mạng): đọc nốt bằng giọng của trình duyệt, không dừng như đã đọc xong.
        const rest = ok ? "" : ai.rest();
        if (rest) { say(aiVoiceNote() || "Giọng AI dừng giữa chừng, Synchro đọc nốt bằng giọng của trình duyệt"); browserRead(toSpeech(rest)); return; }
        setSpeaking((k) => (k === key ? null : k));
      });
      return;
    }
    const why = aiVoiceNote();
    if (why) say(why);
    browserRead(parts);
  };
  const like = (i: number, v: 1 | -1) => {
    const chat = curChat();
    if (!chat) return;
    const m = chat.msgs[i], next = m?.like === v ? undefined : v;
    patch(chat.id, (ms) => ms.map((x, j) => (j === i ? { ...x, like: next } : x)));
    // Điểm cho các skill và thư viện câu trả lời đã dùng; Kho kỹ năng cộng điểm để chỉ ra skill hay bị chê.
    const used = [...(m?.skills ?? []), ...(m?.libs ?? []).flatMap((l) => l.skills)];
    if (m && used.length) fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ msg: `${chat.id}:${m.time}`, skills: used, value: next ?? 0 }) }).catch(() => {});
    if (next) say("Cảm ơn phản hồi của bạn");
  };

  const [focusN, setFocusN] = useState(0);
  // Synchro Desktop: khóa nháp của đoạn chat chưa gửi tin đầu, để thư mục gắn sớm vẫn đi theo đoạn chat
  // (ui/desktop/bridge.ts).
  const [deskDraft, setDeskDraft] = useState(newDraftKey);
  const goNew = () => {
    setFocusN((n) => n + 1);
    stopSpeak(); setSpeaking(null);
    // Đoạn chat ẩn danh đóng là hết, cả phần đang soạn dở.
    dropQueued(chatsRef.current.filter((c) => c.inc).map((c) => c.id));
    setChats((cs) => cs.filter((c) => !c.inc));
    // Mỗi lần bật chỉ cho một đoạn chat: để nguyên thì các đoạn chat sau mất hết mà không ai được báo.
    setIncog(false);
    setView("new"); setCur(null); setTplMode(null); setPrefill({ t: "", n: 0 });
  };
  // Mở một đoạn chat đã lưu cũng là rời chế độ ẩn danh.
  const inSaved = view === "chat" && !!meta && !meta.inc;
  useEffect(() => { if (inSaved) setIncog(false); }, [inSaved]);
  // Xóa đoạn chat thì tin đang chờ gửi và tin đang soạn dở của nó cũng bỏ.
  const dropQueued = (ids: number[]) => {
    dropChatDrafts(ids);
    setFilesBy((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !ids.includes(Number(k)))));
    setQueued((q) => (q.some((x) => ids.includes(x.chat)) ? q.filter((x) => !ids.includes(x.chat)) : q));
  };
  const goCustom = () => { setCzTab("hub"); setView("customize"); };
  const removeChat = (id: number) => {
    if (running.has(id)) stop(true, id);
    dropQueued([id]);
    setChats((cs) => cs.filter((c) => c.id !== id));
    chatSync.forget("chat", [id]);
    if (cur === id) goNew();
  };
  // Đoạn chat đang mở vừa bị xóa ở thiết bị khác.
  const curGone = useChatState((st) => st.cur !== null && !st.chats.some((c) => c.id === st.cur));
  useEffect(() => { if (curGone && loaded && view === "chat" && cur !== null) { setCur(null); setView("new"); } }, [curGone]); // eslint-disable-line react-hooks/exhaustive-deps
  const { togglePin, setChatTags, archiveChats } = useChatStore.getState();
  const filterTag = (t: string | null) => { useSideUi.getState().setTagFilter(t); if (t) setOpen(true); };

  // Phím tắt toàn trang, bấm ra ngoài thì đóng menu (homehooks.ts useShortcuts).
  const palSeed = useShortcuts({ searchOpen: modal === "search", isOpen: () => openRef.current, narrow, setOpen, goNew: () => goNewRef.current(), userRef, closeUserMenu: () => setUserMenu(false),
    openSearch: () => setModal("search"), openKeys: () => setModal("keys"), openSettings: () => { setSettingsTab("General"); setModal("settings"); },
    escape: () => { setGc(null); setModal(null); setDelId(null); setDelProj(null); setUserMenu(false); } });
  const goNewRef = useRef(goNew);
  goNewRef.current = goNew;
  // Thẻ hỏi lại (```ask): lựa chọn của người dùng thành tin nhắn tiếp theo.
  const sendRef = useRef<(t: string) => void>(() => {});
  sendRef.current = (t) => send(t);
  useEffect(() => { const h = (e: Event) => { const t = (e as CustomEvent<string>).detail; if (t) sendRef.current(t); }; window.addEventListener(ASK_EVENT, h); return () => window.removeEventListener(ASK_EVENT, h); }, []);

  // Kéo thả tệp vào trang (homehooks.ts useDragDrop).
  const drag = useDragDrop(say, files, setFiles, () => setModal((m) => (m === "upload" ? null : m)));

  // Mục trên thanh điều hướng: gọi như một hàm trả về JSX (không phải component định nghĩa lại mỗi lần vẽ), nên bấm vào không dựng lại
  // cả mục; biểu tượng cố định, không đổi hình khi rê / bấm. on: Speech chỉ sáng khi đang ở trang chủ Speech (công cụ
  // con đang mở thì công cụ đó sáng, không phải cả hai).
  const nav = ({ v, icon, label, badge, onPick, on }: {
    v: View; icon: React.ReactNode; label: string; badge?: number; onPick?: () => void; on?: boolean;
  }) => {
    const need = VIEW_NEEDS[v], locked = !!need && gated(need);
    const act = on ?? (view === v || (v === "projects" && view === "project"));
    return (
      <button key={v} data-nav={v} onPointerEnter={() => PRELOAD[v]?.()} onFocus={() => PRELOAD[v]?.()}
        aria-current={act ? "page" : undefined} className={`nav-item ${act ? "active" : ""}`}
        title={locked ? NEED_VERIFY : undefined}
        onClick={() => {
          if (need && !allow(need)) return;
          setView(v); if (v === "projects") setCurProj(null); onPick?.();
        }}>
        {icon}<span className="nav-l">{label}</span>
        {locked && <span className="nav-lock"><I.Lock size={14} /></span>}
        {badge
          ? <span className="nav-badge" aria-label={`${badge} kết quả chưa đọc`}>{badge > 99 ? "99+" : badge}</span>
          : null}
      </button>
    );
  };
  const [voiceOn, setVoiceOn] = useState(false);
  // Bộ não: mở từ Cài đặt → Bộ não (kèm ghi chú cần mở), và tự nạp dần các đoạn chat cũ của trình duyệt này lên bộ não.
  const [brainAt, setBrainAt] = useState<string | null>(null);
  useEffect(() => {
    const h = (e: Event) => { const t = (e as CustomEvent).detail?.title as string | null; setModal(null); setView("brain"); setBrainAt(t ?? null); };
    window.addEventListener("synchro:brain", h);
    return () => window.removeEventListener("synchro:brain", h);
  }, []);
  useBrainSync(!!me);
  // Mở một mục mới của Autopilot: kết quả xong có đoạn chat thì mở thẳng đoạn chat (đánh dấu đã đọc) để hỏi tiếp, còn
  // lại (lỗi, đề xuất, thông báo) thì mở trang Autopilot.
  const openFresh = (x: Fresh) => {
    if (x.chat !== undefined && x.status === "done" && !x.proposals) {
      openAsChat(x.title, "", x.chat);
      const body = JSON.stringify({ read: [x.run] });
      void fetch("/api/autopilot", { method: "POST", headers: { "content-type": "application/json" }, body })
        .then(() => window.dispatchEvent(new Event(INBOX_CHANGED)))
        // Không đánh dấu được thì dòng chỉ còn chấm chưa đọc trong Autopilot; đoạn chat vẫn mở.
        .catch((e) => console.warn("[autopilot] chưa đánh dấu đã đọc", e));
    } else setView("autopilot");
  };
  // Autopilot xong một việc (hay có thông báo mới) khi người dùng đang mở app ở chỗ khác: báo một dòng có nút mở (trang
  // Autopilot đang mở thì đã thấy ngay trên danh sách). Tab đang ẩn: thông báo của hệ thống, bấm vào cũng mở như vậy.
  const inboxN = useInboxCount(!!me, (x) => {
    if (viewRef.current === "autopilot") return;
    const v = { title: x.kind === "notice" ? trKey(x.title) : x.title };
    const msg = x.kind === "notice" ? tf("Thông báo mới: “{title}”", v)
      : x.proposals ? tf("Autopilot: “{title}” có đề xuất chờ bạn duyệt", v)
      : x.status === "error" ? tf("Autopilot gặp lỗi khi chạy “{title}”", v)
      : tf("Autopilot đã xong “{title}”", v);
    const chat = x.chat !== undefined && x.status === "done" && !x.proposals;
    say(msg, { label: chat ? tr("Mở đoạn chat") : trc("Mở Autopilot", "autopilot"), run: () => openFresh(x) });
  }, (x) => openFresh(x));
  const goConnectors = useEvent(() => {
    if (allow("connectors")) { setCzTab("connectors"); setView("customize"); }
  });
  // Bảng lệnh ⌘K: lệnh nhanh và cách mở từng loại kết quả.
  const paletteCmds: PaletteCmd[] = [
    { id: "new", label: "Đoạn chat mới", icon: <I.Plus size={16} />, keys: "⇧⌘O", hay: "new chat tao moi", run: goNew },
    { id: "autopilot", label: "Autopilot", icon: <I.Autopilot size={16} />, run: () => setView("autopilot"),
      hay: "autopilot hop thu inbox tac vu nen lich hen cron ket qua tu dong" },
    { id: "hub", label: "Kho kỹ năng", icon: <I.Plugins size={16} />, hay: "skill hub plugin thu vien", run: goCustom },
    { id: "connectors", label: "Connectors", icon: <I.Connectors size={16} />, hay: "connectors mcp ket noi", run: goConnectors },
    ...(caps.art !== false ? [{ id: "artifacts", label: "Artifacts", icon: <I.Shapes size={16} />, hay: "ung dung apps", run: () => setView("artifacts") }] : []),
    // Mục quản trị viên đã tắt thì không có lệnh; chỉ khóa vì chưa xác minh email thì bấm vào được mời xác minh.
    ...(viewAllowed("speech") || gated("speech") ? [{ id: "speech", label: "Speech", icon: <I.Speech size={16} />,
      hay: "speech giong noi doc van ban thanh tieng am thanh tts voice long tieng",
      run: () => { if (allow("speech")) { setSpTool("home"); setView("speech"); } } }] : []),
    ...(viewAllowed("code") || gated("code") ? [{ id: "code", label: codeSpaceName(), icon: <I.Code size={16} />,
      hay: "levitate code lap trinh viet ma repo", run: () => { if (allow("code")) toCode(); } }] : []),
    // Cùng icon với mục Dự án ở thanh bên và menu "+".
    { id: "projects", label: "Dự án", icon: <I.Layers size={16} />, hay: "projects",
      run: () => { setCurProj(null); setView("projects"); } },
    { id: "brain", label: "Bộ não", icon: <I.Brain size={16} />, hay: "brain bo nao ghi chu notes graph do thi",
      run: () => setView("brain") },
    { id: "settings", label: "Cài đặt", icon: <I.Gear size={16} />, keys: "⇧⌘,", hay: "settings",
      run: () => { setSettingsTab("General"); setModal("settings"); } },
    { id: "theme", label: theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối", icon: theme === "dark" ? <I.M icon="Sun" size={16} /> : <I.M icon="Moon" size={16} />, hay: "theme dark light toi sang", run: () => setTheme(theme === "dark" ? "light" : "dark") },
    { id: "sidebar", label: "Ẩn / hiện thanh bên", icon: <I.Panel size={16} />, keys: "⌘.", hay: "sidebar", run: () => setOpen((o) => !o) },
    { id: "keys", label: "Phím tắt", icon: <I.Keyboard size={16} />, keys: "⌘/", hay: "shortcuts", run: () => setModal("keys") },
  ];
  const paletteGo: PaletteGo = {
    chat: (id) => { setCur(id); setView("chat"); },
    artifact: (conv, title) => { const c = chatsRef.current.find((x) => String(x.id) === conv); if (c) { setCur(c.id); setView("chat"); } else { setTab(0); setArtQ(title); setView("artifacts"); } },
    app: (id) => window.open(`/apps/${id}`, "_blank", "noopener"),
    skillHub: (q) => { if (q) { try { sessionStorage.setItem("hub-q", q); } catch {} } goCustom(); if (q) window.dispatchEvent(new CustomEvent(HUB_SEARCH, { detail: q })); },
    project: (id) => { setCurProj(id); setView("project"); },
    brain: (title) => window.dispatchEvent(new CustomEvent("synchro:brain", { detail: { title } })),
    autopilot: () => setView("autopilot"),
    tag: (t) => filterTag(t),
  };
  // Mở kết quả của Autopilot để hỏi tiếp. chat: đoạn chat máy chủ đã tạo cho kết quả; máy này chưa đồng bộ về thì xin
  // máy chủ đúng đoạn đó và chờ tối đa 8 giây. Kết quả cũ (trước khi có đoạn chat kết quả) hay chờ không được thì dựng
  // đoạn chat mới từ chữ của kết quả.
  // art: mở luôn khung xem artifact này (bấm thẻ artifact trong kết quả).
  const openAsChat = (title: string, text: string, chat?: number, art?: string) => {
    const has = (id: number) => chatsRef.current.some((c) => c.id === id);
    const show = (id: number) => {
      setCur(id); setView("chat");
      if (art) { setFileSel(null); setArtSel({ chat: id, ident: art, v: 0, follow: true }); }
    };
    const local = () => {
      if (!text) return say("Đoạn chat kết quả chưa về máy này, hãy thử lại sau giây lát");
      const id = Date.now();
      const msgs: Msg[] = [{ role: "user", text: title, time: id }, { role: "ai", text, done: true, time: id }];
      setChats((cs) => [{ id, title: title.slice(0, 40), msgs }, ...cs]);
      show(id);
    };
    if (chat === undefined) return local();
    if (has(chat)) return show(chat);
    needChats([chat]);
    const t0 = Date.now();
    const wait = setInterval(() => {
      if (has(chat)) { clearInterval(wait); show(chat); }
      else if (Date.now() - t0 > 8000) { clearInterval(wait); local(); }
    }, 250);
  };
  // Gửi tiếp một tin vào đoạn chat có sẵn (tin "gửi sau khi xong"), kể cả khi người dùng đang ở mục khác hay đoạn chat khác.
  const followUp = (q: ChatQueued) => {
    const id = q.chat, c = chatsRef.current.find((x) => x.id === id);
    if (!c) return;
    if (id === curRef.current) stickToBottom();
    const u: Msg = { role: "user", text: q.text, time: Date.now(), pick: q.pick,
      files: q.files?.length ? q.files : undefined,
      fids: q.fids && Object.keys(q.fids).length ? q.fids : undefined };
    patch(id, (m) => [...m, u, { role: "ai", text: "", time: Date.now() }]);
    // Tệp đã có mã trên máy chủ đi theo lịch sử (như "Thử lại"); tệp còn đang tải lên thì runTurn chờ.
    const wait = (q.files ?? []).filter((n) => !q.fids?.[n]);
    runTurn(id, q.text, wait, chatHistory([...c.msgs, u], c.compact), c.project, c.studio, q.pick?.map((x) => x.id));
  };
  // Lượt của một đoạn chat xong: gửi lần lượt các tin đã xếp hàng của đoạn chat đó.
  useEffect(() => {
    const pick = () => nextQueued(queued, chatsRef.current, useChatStore.getState().running, known.current);
    if (!queued.some((q) => q.mode === "later" && !running.has(q.chat))) return;
    // Thân đoạn chat chưa đọc xong (vừa tải lại trang) thì đợi nó về.
    const far = queued.map((q) => chatsRef.current.find((c) => c.id === q.chat)).filter((c) => c?.stub && !c.local);
    if (far.length) needChats(far.map((c) => c!.id));
    const t = setInterval(() => {
      const next = pick();
      if (!next) return;
      clearInterval(t);
      setQueued((q) => q.filter((x) => x.id !== next.id));
      followUp(next);
    }, 250);
    return () => clearInterval(t);
  }, [running, queued]); // eslint-disable-line react-hooks/exhaustive-deps
  // Prop của ô soạn tin (Composer đã memo): hàm qua useEvent, danh sách dự án chỉ dựng lại khi dự án đổi, còn lại là giá trị đơn / state,
  // nên lúc chữ đang chảy ô soạn tin không vẽ lại; chỉ vẽ khi bắt đầu / xong lượt (busy) hay khi chính các giá trị này đổi.
  const projPick = useMemo(() => projects.filter((x) => !x.archived).map((x) => ({ id: x.id, name: x.name })), [projects]);
  const onSend = useEvent(send), onSteerE = useEvent(onSteer), onStop = useEvent(stop), goCustomE = useEvent(goCustom);
  const goNewE = useEvent(() => goNew());
  const openUpload = useEvent(() => { if (allow("files")) setModal("upload"); });
  const onVoice = useEvent(() => { stopSpeak(); setSpeaking(null); setVoiceOn(true); });
  const onProject = useEvent((pid: number | undefined) => {
    if (!projects.length) { setModal("proj"); return; }
    const name = projects.find((x) => x.id === pid)?.name;
    const chat = view === "chat" ? curChat() : undefined;
    if (chat) { setChats((cs) => cs.map((x) => (x.id === chat.id ? { ...x, project: pid } : x))); say(pid ? `Đã thêm vào "${name}"` : "Đã gỡ khỏi dự án"); }
    else { setNextProj(pid); say(pid ? `Đoạn chat mới sẽ nằm trong "${name}"` : "Đoạn chat mới không thuộc dự án nào"); }
  });
  const focusKey = `${view}:${cur}:${focusN}:${tplMode}`;
  const project = view === "chat" && meta ? meta.project : nextProj ?? (view === "project" ? curProj ?? undefined : undefined);
  // Cùng một đối tượng khi các giá trị không đổi: khối soạn tin ở đáy đoạn chat là phần tử đã memo (dock), khung đoạn chat (memo) nhận lại đúng nó.
  const deskChat = view === "chat" && cur !== null ? String(cur) : deskDraft;
  const deskInc = view === "chat" && cur !== null ? !!meta?.inc : incog;
  // Cùng điều kiện với send(): ngoài màn đoạn chat, lượt gửi luôn tạo đoạn chat mới, nên chip thuộc khóa "new".
  const chatKey = view !== "chat" || cur === null ? "new" : String(cur);
  const waiting = !!approval && approval.chat === cur;
  const composerProps = useMemo(() => ({
    draftKey, focusKey, onSend, busy, onSteer: onSteerE, onStop, say, prefill, files, setFiles, model, setModel,
    goCustom: goCustomE, goConnectors, openUpload, onVoice, projects: projPick, project, onProject, chatKey, deskChat,
    deskInc, onNewChat: goNewE, waiting,
    // Các hàm là useEvent (ổn định), không cần nằm trong danh sách phụ thuộc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [draftKey, focusKey, busy, prefill, files, model, projPick, project, chatKey, deskChat, deskInc, waiting]);
  useEffect(() => {
    if (!me) return;
    const { by, lost } = keptFiles();
    setFilesBy((m) => ({ ...by, ...m }));
    if (lost.length) {
      say(tf("Chưa tải lên xong nên không giữ lại được: {list}. Hãy đính kèm lại.", { list: lost.join(", ") }));
    }
  }, [me?.id, say]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const [k, names] of Object.entries(filesBy)) {
      // Trang Mới và trang dự án: tin sắp gửi mở đoạn chat mới theo công tắc ẩn danh đang bật.
      const chat = chatsRef.current.find((c) => String(c.id) === k);
      keepFiles(k, names, k === "new" || k.startsWith("p") ? incog : !!chat?.inc);
    }
  }, [filesBy, incog, chatsRef]);
  const inDesk = useDesk();
  // Code, Speech và Bộ não tự vẽ đầu trang của chúng, không có thanh trên chung.
  const hasTop = view !== "code" && view !== "speech" && view !== "brain";
  const titleMenu = useSideUi((st) => st.titleMenu), pickTag = useSideUi((st) => st.pickTag);
  const { setTitleMenu, setPickTag, setChatMenu, setRenaming } = useSideUi.getState();
  const toggleChatMenu = (at: "title" | "more") => {
    setTitleMenu(titleMenu === at ? false : at); setPickTag(false); setChatMenu(null);
  };
  const tagsAll = useTagsAll();
  // Menu của đoạn chat: cùng các mục ở tên trên thanh trên và ở nút Tùy chọn của thanh công cụ. Ở nút Tùy chọn có thêm
  // các nút mà màn hẹp không đủ chỗ (.wb-over, workbar.css chỉ hiện khi nút tương ứng đang ẩn). Thanh công cụ nằm ngoài
  // bộ dịch của trang (data-notr) nên từng nhãn dịch bằng tr().
  const chatMenuOf = (at: "title" | "more", c: ChatMeta) => {
    const go = (f: () => void) => () => { setTitleMenu(false); f(); };
    return (
      <Menu open={titleMenu === at} className="down"
        style={{ top: 36, [at === "title" ? "left" : "right"]: 0, width: pickTag ? 240 : 200 }}>
        {pickTag ? <TagPicker tags={cleanTags(c.tags)} all={tagsAll} onChange={(t) => setChatTags(c.id, t)}
          onBack={() => setPickTag(false)} /> : <>
          {at === "more" && <>
            <button className="menu-item wb-over" onClick={go(() => togglePanel(c.id, "tasks"))}>
              <I.ListChecks />{tr("Danh sách việc")}{tasksOn && <span className="sc wb-live" aria-hidden />}</button>
            <button className="menu-item wb-over" onClick={go(() => togglePanel(c.id, "files"))}>
              <I.Folder />{tr("Tệp trong đoạn chat")}</button>
            {prodN > 0 && <button className="menu-item wb-over wb-over-prod" onClick={go(openLastProduct)}>
              <I.Eye />{tr("Sản phẩm")}<span className="sc">{prodN}</span></button>}
            {!c.inc && <button className="menu-item wb-over wb-over-share" onClick={go(() => setModal("share"))}>
              <I.Icon name="Connect" />{tr("Chia sẻ")}</button>}
            <hr className="wb-over wb-over-share" />
          </>}
          {/* Đoạn chat ẩn danh không nằm trong danh sách và không được lưu: ghim, đổi tên, gắn thẻ không có chỗ hiện. */}
          {!c.inc && <><button className="menu-item" onClick={go(() => togglePin(c.id))}>
            <I.M icon={c.pinned ? "PinOff" : "Pin"} />{tr(c.pinned ? "Bỏ ghim" : "Ghim")}</button>
          <button className="menu-item" onClick={go(() => { setRenaming(c.id); setOpen(true); })}>
            <I.Pencil />{tr("Đổi tên")}</button>
          <button className="menu-item" onClick={() => setPickTag(true)}>
            <I.Icon name="Tag" />{tr("Gắn thẻ")}{c.tags?.length
            ? <span className="sc tag-n">{c.tags.length}</span>
            : <span className="sc"><I.ChevronR size={16} /></span>}</button>
          <button className="menu-item" onClick={go(() => autoTitle(c.id, true))}>
            <I.Sparkle />{tr("Đặt tên tự động")}</button>
          <button className="menu-item" onClick={go(() => {
            archiveChats([c.id], !c.archived);
            say(c.archived ? tr("Đã đưa đoạn chat về danh sách") : tr("Đã lưu trữ đoạn chat"));
          })}><I.Archive />{tr(c.archived ? "Bỏ lưu trữ" : "Lưu trữ")}</button>
          <hr /></>}
          <button className="menu-item del" onClick={go(() => setDelId(c.id))}><I.Trash />{tr("Xóa")}</button>
        </>}
      </Menu>
    );
  };
  // Một thanh công cụ cho mọi thanh trên (chung, Code, Speech, Bộ não), luôn ở cuối thanh: nút của trang chỉ có ở
  // thanh trên chung, khung của máy Mac chỉ có trong app (ui/workbar.tsx).
  const pageTools: PageTools = {
    incognito: view === "new" ? { on: incog, toggle: () => {
      setIncog(!incog);
      say(incog ? "Đã tắt chế độ ẩn danh" : "Chế độ ẩn danh: không lưu vào lịch sử, không vào Bộ não");
    } } : undefined,
    products: view === "chat" && prodN > 0 ? { n: prodN, open: () => openLastProduct(), hidden: panelOpen } : undefined,
    browser: view === "chat" && meta && brwOk ? { open: brwShow, used: !!meta.browser,
      toggle: () => togglePanel(meta.id, "brw") } : undefined,
    tasks: view === "chat" && meta ? { open: panelOpen && panel === "tasks", on: tasksOn,
      toggle: () => togglePanel(meta.id, "tasks") } : undefined,
    files: view === "chat" && meta ? { open: panelOpen && panel === "files",
      toggle: () => togglePanel(meta.id, "files") } : undefined,
    more: view === "chat" && meta ? { open: titleMenu === "more", toggle: () => toggleChatMenu("more"),
      menu: chatMenuOf("more", meta) } : undefined,
    share: view === "chat" && !meta?.inc ? () => setModal("share") : undefined,
    code: me && (me.perms.features.code !== false || gated("code")) ? () => { if (allow("code")) toCode(); }
      : undefined,
    codeLocked: gated("code"),
  };
  // Speech và Bộ não tự vẽ thanh trên nhưng vẫn có viên Levitate ở góc phải như mọi trang khác của Synchro.
  const workbar = <WorkBar after={!!inDesk} page={{ code: pageTools.code }} />;
  // Lùi / Tới của app ở đầu thanh trên khi cửa sổ toàn màn hình (không còn hàng trên cùng của app).
  const lead = inDesk ? <DeskNavInline /> : null;
  // Dải nhắc: dưới thanh trên của màn, đẩy nội dung xuống (Code, Speech, Bộ não tự đặt dưới thanh trên của chúng).
  const notice = <>
    <OfflineBar />
    <VerifyBanner me={me ?? null} onChange={setMe} />
    <SyncWarn onExport={() => void exportData()} />
  </>;
  // Nhập nhanh (⌥Space) và menu gốc của app gửi nội dung vào đây (qua DeskHost): đính kèm vào tin đang soạn, hoặc mở
  // đoạn chat mới rồi gửi.
  const onDeskCompose = (c: Composed) => {
    const r = c.files.length ? attachFiles(c.send ? [] : files, c.files, say) : null;
    // Chưa được dùng tệp (lý do đã báo): chữ nằm lại ô soạn, không gửi tin thiếu tệp.
    if (r && !r.keys.length) { if (c.text) setPrefill((p) => ({ t: c.text, n: p.n + 1 })); return; }
    if (!c.send) {
      if (r) setFiles((o) => addKeys(o, r.keys, say));
      if (c.folder) say(tf("Synchro làm việc được trong thư mục {name}", { name: c.folder }));
      return;
    }
    // "Sửa lỗi này" ở khung Xcode: gửi vào đúng đoạn chat đang mở, không mở đoạn mới.
    if (view === "chat" && cur !== null && c.chat === String(cur)) {
      if (busy) void onSteer(c.text, false); else send(c.text);
      return;
    }
    goNew();
    sendFresh.current = { text: c.text || "Xem tệp đính kèm", keys: r?.keys ?? [], draft: c.chat };
  };
  const sendFresh = useRef<{ text: string; keys: string[]; draft?: string } | null>(null);
  // Gửi sau khi goNew đã vẽ xong trang chủ (send đọc view / cur của lần vẽ hiện tại).
  useEffect(() => {
    const q = sendFresh.current;
    if (!q || view !== "new" || cur !== null) return;
    sendFresh.current = null;
    send(q.text, q.keys, undefined, { fresh: true, draft: q.draft });
  });
  // Bàn trộn ngữ cảnh trong ô soạn tin ở đoạn chat: phần tử chỉ dựng lại khi đổi đoạn chat hay bắt đầu / xong lượt; DockMixer tự đọc đoạn chat từ kho.
  const chatId = meta?.id;
  const dockMixer = useMemo(() => (chatId === undefined ? null : <DockMixer chatId={chatId} busy={busy} say={say} />), [chatId, busy, say]);
  // Lượt hỏi đáp từ Eleven Realtime được lưu vào đoạn chat như tin nhắn thường.
  const voiceTurn = (u: string, a: string) => {
    const now = Date.now();
    const msgs: Msg[] = [{ role: "user", text: u || "(Câu hỏi bằng giọng nói)", time: now }, { role: "ai", text: a, time: now, done: true }];
    if (view === "chat" && cur !== null) patch(cur, (m) => [...m, ...msgs]);
    else {
      setChats((cs) => [{ id: now, title: (u || a).slice(0, 40), msgs, inc: incog || undefined }, ...cs]);
      setCur(now); setView("chat");
    }
  };
  const pill = false && (
    <div className="plan-pill">Gói Free · <a onClick={() => setModal("upgrade")}>Nâng cấp</a>{view === "chat" && <button aria-label={tr("Đóng")} onClick={() => setBanner(false)} style={{ display: "grid", marginLeft: 2 }}><I.X size={14} /></button>}</div>
  );
  const proj = projects.find((x) => x.id === curProj);
  const patchProj = (id: number, f: Partial<Project>) => setProjects((ps) => ps.map((x) => (x.id === id ? { ...x, ...f, upd: Date.now() } : x)));

  useEffect(() => {
    const total = (breakH === "–" ? 0 : parseInt(breakH) * 60) + (breakM === "–" ? 0 : parseInt(breakM));
    if (!total) return;
    const t = setInterval(() => { say(`Bạn đã dùng Synchro một lúc rồi — nghỉ giải lao ${total >= 60 ? total / 60 + " giờ" : total + " phút"} nhé`); }, total * 60000);
    return () => clearInterval(t);
  }, [breakH, breakM, say]);

  // Xuất đủ nội dung: đọc hết thân còn trong kho trước (bản rút gọn local chưa có tin nhắn); đoạn vẫn không đọc được thì bỏ ra và báo.
  const exportData = useEvent(async () => {
    const { chats: out, missing } = await chatsForExport();
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), profile: { name, call, instructions: ins }, projects, chats: out }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "synchro-data-export.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(missing ? tf("Đã xuất dữ liệu, nhưng tệp thiếu nội dung của {n} đoạn chat (chưa đọc được trên thiết bị này). Tải lại trang rồi xuất lại.", { n: missing }) : "Đã xuất dữ liệu");
  });
  // Đăng xuất kèm xóa dữ liệu trên máy: tắt micro rồi đưa lời chép, lời thoại chưa lưu vào lịch sử Speech trước.
  const keepSpeech = () => {
    releaseMics("signout");
    return import("./speech/keep").then((m) => m.flushSpeech())
      .catch((e: Error) => { console.warn("[speech] chưa đưa được lời chép lên máy chủ:", e.message); return 1; });
  };
  // Xóa phiên trên máy chủ. Mặc định dữ liệu của tài khoản vẫn được giữ trên thiết bị (đã tách theo tài khoản) cho lần đăng nhập sau;
  // clear (hộp đăng xuất: "Xóa dữ liệu trên thiết bị này") xóa mọi khóa u:<uid>:* sau khi đã đẩy lên máy chủ (LogoutConfirm), đăng nhập lại thì tải về.
  const logout = (clear = false) => {
    const uid = userScope();
    // Trước khi đổi vùng lưu: lời đang chép dở phải nằm lại đúng tài khoản này.
    releaseMics("signout");
    fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    flushDirty();
    // Đóng kho đoạn chat (xóa thiết bị: đóng ngay vì cơ sở dữ liệu sắp bị xóa và mọi thứ đã lên máy chủ; không thì chờ lần lưu vừa rồi xong).
    void closeChats(clear);
    dropChatDrafts(Object.keys(filesBy));
    setUserScope(null); reloadPrefs(); resetCodePrefs(); clearJsonCache();
    dropDrafts(uid); // chữ đang gõ dở trong Cài đặt, báo lỗi, Bộ não, Speech: không để lại cho người dùng máy kế tiếp
    if (clear) clearAccountData(uid);
    // Thôi theo dõi các câu trả lời đang chạy (không hủy ở máy chủ: đăng nhập lại thì trang nối vào lượt đó như khi tải lại).
    gens.current.clear(); runs.current.clear(); setRunning(new Set()); resumed.current = null; setQueued([]);
    approvalRef.current?.resolve({ decisions: {} }); setApproval(null);
    setChats([]); setProjects([]); setBanner(true); setModal(null); goNew(); setMe(null);
    // Ô soạn ở trang Mới vẫn gắn dưới màn hình đăng nhập: chữ và tệp trong đó cũng phải đi.
    setFilesBy({}); setPrefill((p) => ({ t: "", n: p.n + 1, pick: [] }));
  };
  // Phiên hết hạn: màn hình đăng nhập phủ lên và app bên dưới không bấm được, nên không được để micro chạy ngầm ở đó.
  useEffect(() => { if (expired) releaseMics("signout"); }, [expired]);
  // Giá trị của AppCtx: các hàm ổn định (useEvent), chỉ đổi khi tài khoản đổi; hơn 50 chỗ dùng useApp() không vẽ lại theo từng mẩu chữ đang chảy.
  const logoutEv = useEvent(logout);
  const wipe = useEvent((what: "all" | "chats") => { if (saveT.current) { clearTimeout(saveT.current.t); saveT.current = null; } void wipeChats(); dropQueued(chatsRef.current.map((c) => c.id)); if (what === "all") ls.clear(); else ["chats", "projects", "model", "banner"].forEach((k) => ls.remove(k)); chatSync.wipeAll(chatsRef.current.filter((c) => !c.inc).map((c) => c.id), projects.map((p) => p.id)); setChats([]); setProjects([]); setBanner(true); goNew(); });
  const api = useMemo(() => ({
    say, exportData,
    upgrade: () => setModal("upgrade"),
    openSettings: (t?: string) => { setSettingsTab(t ?? "General"); setModal("settings"); },
    goCode: () => { setModal(null); toCode(); },
    close: () => setModal(null),
    ask: (t: string) => { setModal(null); setTimeout(() => { goNewRef.current(); setPrefill((p) => ({ t: tr(t), n: p.n + 1 })); }, 180); },
    confirm: (title: string, text: string, ok: string, fn: () => void, o?: { safe?: boolean }) =>
      setGc({ title, text, ok, fn, safe: o?.safe }),
    wipe, allow, me: me ?? null, setMe, logout: logoutEv,
  }), [me]); // eslint-disable-line react-hooks/exhaustive-deps

  // Thanh bên và khung đoạn chat là component memo (Sidebar.tsx, Thread.tsx): nhận một ref hàm luôn trỏ tới bản mới nhất của Home
  // (gán mỗi lần vẽ như rowCx trước đây, chỉ đọc lúc bấm), nên hàm dựng lại mỗi lần vẽ không làm chúng vẽ lại.
  const sideHx = useRef<SideActs>(null!);
  sideHx.current = {
    goNew, openSearch: () => setModal("search"), setView, setCurProj, patchProj, setDelId, setDelProj, setEditProj,
    confirm: setGc, say, stop: (id) => stop(true, id),
    forget: (ids) => { dropQueued(ids); chatSync.forget("chat", ids); },
  };
  // Mở nơi một việc đang chạy (khung Danh sách việc): đoạn chat, phiên Levitate hay Autopilot.
  const openWhere = (where: string) => {
    if (where.startsWith("autopilot:")) { setView("autopilot"); return; }
    if (where.startsWith("code:")) { toCode(Number(where.slice(5)) || null); return; }
    const c = chatsRef.current.find((x) => String(x.id) === where);
    if (c) { setCur(c.id); setView("chat"); } else say("Đoạn chat này không còn nữa");
  };
  const threadHx = useRef<ThreadActs>(null!);
  threadHx.current = {
    say, fm, openPlugins, openProviders: () => { setSettingsTab("Providers"); setModal("settings"); }, send: (t) => send(t), copy, speak, like, retry, switchModel, fork, resend,
    stop: () => stop(), undoLost, approvalDone: (a) => {
      const chat = approvalRef.current?.chat;
      approvalRef.current?.resolve(a); setApproval(null);
      if (chat) patch(chat, (ms) => ms.map((m, i) => (i === ms.length - 1 && !m.done ? { ...m, prog: undefined } : m)));
    }, runCritic, applyFix, restyle,
    openWhere,
  };
  const altModels = models.providers.flatMap((p) => p.models).filter((x) => allowsModel(models.allowed, x.key)).length > 1;
  // Khối soạn tin ở đáy đoạn chat: phần tử dựng ở đây (chế độ studio, tin chờ gửi, ô soạn tin, dòng ghi chú) và chỉ dựng lại khi chính các giá trị
  // này đổi; khung đoạn chat nhận đúng phần tử cũ nên ô soạn tin không vẽ lại khi chữ đang chảy.
  const studio = meta?.studio;
  const queuedLater = useMemo(() => queued.filter((q) => q.chat === chatId && q.mode === "later")
    .map((q) => (q.files?.length ? { ...q, text: `${q.text} · ${q.files.join(", ")}` } : q)), [queued, chatId]);
  // Sửa tin chờ gửi: tin rời hàng chờ và về ô soạn cùng tệp, skill đã chọn; chữ đang gõ dở trong ô vẫn còn.
  const editQueued = useEvent((qid: number) => {
    const q = useChatStore.getState().queued.find((x) => x.id === qid);
    if (!q) return;
    setQueued((l) => l.filter((x) => x.id !== qid));
    const back = (q.files ?? []).filter((n) => getStatus(n));
    if (back.length) setFiles((f) => [...new Set([...f, ...back])], String(q.chat));
    setPrefill((p) => ({ t: q.text === FILES_ONLY ? "" : q.text, n: p.n + 1, pick: q.pick ?? [], add: true }));
  });
  const dock = useMemo(() => (chatId === undefined ? null : <>
    {studio && (() => { const k = (Object.keys(STUDIO_OF) as TplKey[]).find((x) => STUDIO_OF[x] === studio)!; return (
      <div className="dock-mode"><span className={`mode-tag sm mt-${k}`}>{TPLS.find((x) => x.k === k)!.label}<button className="mode-x" aria-label="Bỏ chế độ" data-tip="Bỏ chế độ, để Synchro tự chọn"
        onClick={() => { setChats((cs) => cs.map((c) => (c.id === chatId ? { ...c, studio: undefined } : c))); say("Đã bỏ chế độ. Synchro sẽ tự chọn thư viện skill phù hợp."); }}><I.X size={12} /></button></span></div>); })()}
    <QueueChips items={queuedLater} onCancel={(qid) => setQueued((q) => q.filter((x) => x.id !== qid))}
      onEdit={editQueued} />
    <Composer key={draftKey} {...composerProps} dock extra={dockMixer} />
    <div className="disclaimer dock-note"><span>Synchro là AI và có thể mắc lỗi. Vui lòng kiểm tra kỹ các câu trả lời.</span><ModelPicker model={model} setModel={setModel} /><UsageRing model={model} onDetails={() => { setSettingsTab("Usage"); setModal("settings"); }} /></div>
  </>), [chatId, studio, queuedLater, composerProps, dockMixer, model, langVer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chưa biết đã đăng nhập chưa: người đã đăng nhập lần trước thấy ngay khung app (html[data-sess], layout.tsx), người mới thấy nền trống rồi tới màn hình đăng nhập.
  if (me === undefined || !langReady) return <div className="boot" aria-busy={!bootErr}><BootSkeleton chat={bootChat} />
    {bootErr && <div className="boot-err" role="alert"><Mark size={26} /><b>{tr("Chưa kết nối được tới Synchro")}</b><p>{tr("Đoạn chat và phần bạn đang gõ vẫn còn. Synchro đang tự thử lại.")}</p><button className="btn dark" onClick={() => bootRetry()}>{tr("Thử lại")}</button></div>}</div>;
  // Màn hình đăng nhập phủ lên app: khi xong, app hiện ngay bên dưới và màn hình này tan dần (authLeaving).
  const needProfile = !!me?.needsProfile;
  const authEl = !me || needProfile || authLeaving || authHold || expired ? (
    <AuthComponent key="auth" brandName="Synchro" signupOpen={signupOpen} logo={<Lockup height={22} intro className="lk-hover" />} providers={providers} mode={needProfile ? "profile" : "auth"} user={expired ? null : me} leaving={authLeaving} again={expired} notice={expired ? tr("Phiên đăng nhập đã hết hạn. Đăng nhập lại để dùng tiếp, phần đang làm vẫn được giữ.") : undefined}
      toFilm={intro} onReveal={() => setReveal("login")}
      onDone={(u, kind) => {
        setExpired(false);
        enterAccount(u); syncProfile(u); setMe(u);
        if (u.needsProfile) return;
        if (wantsIntro(u, kind)) { setAuthHold(true); setIntro(true); } else setAuthLeaving(true);
      }} onLeft={() => { setAuthLeaving(false); setReveal(""); }} onSignOut={() => { setExpired(false); logout(); }} />
  ) : null;
  if (!me || needProfile) return <>{null}{authEl}</>;

  return (<>
    <AppCtx.Provider value={api}>
      <ConnLoginWatcher say={say} />
    <a className="skip-link" inert={expired} href="#main" onClick={(e) => { e.preventDefault(); const el = document.querySelector<HTMLElement>("#main textarea") ?? document.querySelector<HTMLElement>("#main"); el?.focus(); }}>Đến nội dung chính</a>
    {/* Phiên hết hạn: màn hình đăng nhập phủ lên trên, bên dưới không nhận tiêu điểm, phím hay trình đọc màn hình (trước đây chữ gõ vẫn rơi vào ô soạn tin bị che). */}
    <div inert={expired} className={`app${reveal ? ` app-reveal reveal-${reveal}` : ""}`}>
      {inDesk && <DeskHost chat={deskChat} theme={theme} say={say} onCompose={onDeskCompose} />}
      {/* Một thanh bên duy nhất (tấm kính nổi): logo và chữ synchro, mục điều hướng, danh sách đoạn chat, tài khoản.
          Thu gọn là ẩn cả tấm; mở lại bằng logo ở thanh trên của trang. Điện thoại và cửa sổ ≤ 860px: tấm là ngăn kéo
          nổi trên lớp phủ, chọn một mục thì tự đóng. */}
      <aside className={`sidebar ${open ? "" : "closed"}`} aria-label="Điều hướng và đoạn chat" inert={!open}
        onClickCapture={(e) => {
        // Bấm vào một mục khác (không thuộc nhóm Speech) thì thu gọn danh sách công cụ Speech.
        const t = e.target as HTMLElement;
        if (spOpen && t.closest(".nav-item,.chat-item,.user,.icon-btn") && !t.closest(".nav-row,.nav-sub")) setSpOpen(false);
        // Điện thoại: chọn bất cứ gì trong ngăn kéo (mục, đoạn chat, tìm kiếm, mục mở hộp thoại của menu tài khoản) thì
        // đóng ngăn kéo, để hộp thoại / trang vừa mở không nằm trên một ngăn kéo còn mở.
        if (narrow() && t.closest(".nav-item,.chat-item,.side-search,.usermenu .menu-item")
          && !t.closest(".nav-row > .nav-side, .chat-item .icon-btn, .chat-item input, [data-bk]")) {
          setTimeout(() => setOpen(false), 0);
        }
      }}>
        <div className="side-top">
          {/* Logo: rê chuột thì thành nút thu thanh bên (cùng chỗ với nút mở lại ở thanh trên của trang). */}
          {/* Không có gợi ý nổi: gợi ý đè lên chữ synchro ngay bên cạnh; icon thanh bên khi rê chuột đã nói rõ
              việc. */}
          <button className="side-mark" aria-label="Đóng thanh bên" aria-expanded={open}
            onClick={() => {
              // Tấm đóng thì thành inert: đưa tiêu điểm sang nút mở lại ở thanh trên, không để rơi về <body>.
              setOpen(false);
              const back = () => document.querySelector<HTMLElement>(".side-toggle")?.focus({ preventScroll: true });
              requestAnimationFrame(back);
            }}>
            <span className="sm-logo"><Mark size={18} /></span><span className="sm-panel"><I.Panel size={18} /></span>
          </button>
          {/* Chữ synchro mở đoạn chat mới; onClick chặn điều hướng, href chỉ để mở tab mới / chép liên kết. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- điều hướng do onClick (goNew) đảm nhận */}
          <a className="side-brand" href="/" onClick={(e) => { e.preventDefault(); goNew(); }} aria-label="Synchro">
            <Wordmark height={17} />
          </a>
        </div>
        <nav className="nav" aria-label="Điều hướng">
          <button className={`nav-item nav-new ${view === "new" ? "active" : ""}`}
            aria-current={view === "new" ? "page" : undefined} onClick={goNew}>
            <span className="plus"><I.Plus size={14} /></span>
            <span className="nav-l">Mới</span><span className="sc-hint">⇧⌘O</span>
          </button>
          {me?.perms.features.projects !== false && <div className="nav-row">
            {nav({ v: "projects", icon: <I.Layers />, label: "Dự án" })}
            <button className="nav-side nav-plus" onClick={() => setModal("proj")} aria-label="Dự án mới"
              data-tip="Dự án mới"><I.Plus size={14} /></button>
          </div>}
          {caps.art !== false && nav({ v: "artifacts", icon: <I.Shapes />, label: "Artifacts" })}
          {nav({ v: "autopilot", icon: <I.Autopilot />, label: "Autopilot", badge: inboxN })}
          {gated("speech") && nav({ v: "speech", icon: <I.Speech />, label: "Speech" })}
          {me?.perms.features.speech !== false && <>
            <div className="nav-row">
              {nav({
                v: "speech", icon: <I.Speech />, label: "Speech",
                on: view === "speech" && (spTool === "home" || !spOpen), onPick: () => setSpTool("home"),
              })}
              <button className={`nav-side nav-chev ${spOpen ? "open" : ""}`} aria-expanded={spOpen}
                aria-label={spOpen ? "Thu gọn công cụ Speech" : "Mở công cụ Speech"}
                onClick={() => setSpOpen(!spOpen)}><I.ChevronR size={14} /></button>
            </div>
            <SpeechFold open={spOpen} tool={view === "speech" ? spTool : null}
              pick={(k) => { setView("speech"); setSpTool(k); }} />
          </>}
          {me?.perms.features.skills !== false && nav({ v: "customize", icon: <I.Plugins />, label: "Kho kỹ năng" })}
        </nav>
        <Sidebar view={view} cur={cur} curProj={curProj} approvalChat={approval?.chat ?? null} hx={sideHx} />
        <div className="side-bottom">
          <div ref={userRef} className="side-user">
            <button className="user" onClick={() => setUserMenu(!userMenu)} aria-haspopup="menu"
              aria-expanded={userMenu} title={name} data-notr>
              <Avatar name={name} /><span className="user-n" data-notr>{shortName(name)}</span><I.Chevron size={14} />
            </button>
            <Menu open={!!(userMenu)} style={{ bottom: 52, left: 12, right: 12 }} className="usermenu">
              <div className="um-head"><Avatar name={name} /><span><b data-notr>{shortName(name)}</b><em data-notr>{me.email}</em></span></div>
              <hr />
              <button className="menu-item"
                onClick={() => { setSettingsTab("General"); setModal("settings"); setUserMenu(false); }}>
                <I.Gear />Cài đặt<span className="sc kbd-hint">⇧⌘,</span></button>
              <button className="menu-item" onClick={() => { setModal("lang"); setUserMenu(false); }}><I.Globe />Ngôn ngữ</button>
              {/* Bộ não không nằm trên thanh bên: mở từ đây, ⌘K, Cài đặt → Bộ não hoặc địa chỉ #v=brain. Điện thoại:
                  đóng ngăn kéo như khi chọn một mục điều hướng, không thì ngăn kéo che Bộ não vừa mở. */}
              <button className="menu-item" data-nav="brain" onClick={() => {
                setView("brain"); setUserMenu(false); if (narrow()) setOpen(false);
              }}>
                <I.Brain />Bộ não
              </button>
              <hr />
              <button className="menu-item get-apps"
                onClick={() => { window.open("/download", "_blank", "noopener"); setUserMenu(false); }}>
                <I.Download />Tải ứng dụng
              </button>
              {/* Màn cảm ứng không có bàn phím: không có mục Phím tắt, không có gợi ý phím (kbd-only / kbd-hint,
                  globals.css). */}
              <button className="menu-item kbd-only" onClick={() => { setModal("keys"); setUserMenu(false); }}>
                <I.Keyboard />Phím tắt<span className="sc kbd-hint">⌘/</span></button>
              <hr />
              <button className="menu-item" onClick={() => { setModal("logout"); setUserMenu(false); }}><I.Out />Đăng xuất</button>
            </Menu>
          </div>
          <button className="icon-btn side-search" onClick={() => setModal("search")} aria-label="Tìm kiếm"
            data-tip="⌘K">
            <I.Search size={16} />
          </button>
        </div>
      </aside>
      {scrim.value && <div className={scrim.closing ? "side-scrim-out" : "side-scrim"} onClick={() => setOpen(false)}
        aria-hidden />}

      <main id="main" tabIndex={-1} inert={drawer}
        className={`main${panelOpen ? ` has-art${listOpen ? " has-list" : artFull ? " art-full" : ""}` : ""}`}>
        <div className="sr-only" role="status" aria-live="polite" data-notr>{sayAt}</div>
        {hasTop && <div className="topbar">
          <div className="left">
            {lead}
            {!open && <SideToggle onClick={() => setOpen(true)} />}
            {view === "chat" && meta && (
              <div className="title-wrap" style={{ position: "relative" }}>
                <button className="sel" style={{ fontSize: 14 }} aria-haspopup="menu"
                  aria-expanded={titleMenu === "title"} onClick={() => toggleChatMenu("title")}>
                  <span className="sel-t" data-notr>{meta.title}</span><I.Chevron size={14} /></button>
                {chatMenuOf("title", meta)}
              </div>
            )}
            {view === "chat" && meta?.inc && <span className="tag-chip more" style={{ gap: 5 }}
              data-tip={tr("Đoạn chat ẩn danh sẽ không được lưu vào lịch sử")}>
              <I.Ghost size={14} />{tr("Ẩn danh")}</span>}
            {view === "chat" && meta ? <TagChips tags={cleanTags(meta.tags)} onPick={filterTag}
              onOpen={() => { setChatMenu(null); setTitleMenu("title"); setPickTag(true); }} /> : null}
          </div>
          {(view === "new" || view === "chat") && pill}
          <div className="right">
            <WorkBar page={pageTools} />
          </div>
        </div>}
        {hasTop && notice}

        {view === "new" && (
          <div className="hero" key={String(incog)}>
            <div className="hero-col">
            <div className="hero-date" data-notr>{new Date().toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })}</div>
            <h1 className="greeting">{incog && <I.Ghost size={26} />}<FitLine className="greet-t">{incog
              ? <Words text={tr("Đoạn chat ẩn danh")} />
              : <><Words text={tr(greet[0]) + (greet[1] ? "," : "")} />{greet[1]
                && <>{" "}<Words text={greet[1]} from={greet[0].split(" ").length} /></>}</>}</FitLine></h1>
            {models.loaded && !models.providers.length && (!model || modelsSettled()) && (
              <section className="ob-card" aria-labelledby="ob-t">
                <b id="ob-t">Kết nối gói AI của bạn để bắt đầu</b>
                <p>Synchro chạy bằng chính tài khoản AI của bạn. ChatGPT, Gemini và Grok dùng được cả tài khoản miễn phí, Claude cần gói Pro hoặc Max. Đăng nhập một tài khoản là chat được ngay, tin bạn đã gõ dưới đây vẫn được giữ.</p>
                <div className="ob-row">
                  {([["anthropic", "Claude"], ["openai", "ChatGPT"], ["google", "Gemini"], ["xai", "Grok"]] as const).map(([id, n]) => <button key={id} className="btn" data-notr onClick={() => { try { sessionStorage.setItem("pv-open", id); } catch {} setSettingsTab("Providers"); setModal("settings"); }}><BrandLogo id={id} size={16} />{n}</button>)}
                </div>
              </section>
            )}
            <Composer key={draftKey} {...composerProps} placeholder={tplMode ? TPLS.find((x) => x.k === tplMode)?.ph : undefined} />
            {!tplMode && !incog && caps.art !== false && (
              <div className="hero-quick" aria-label="Bắt đầu nhanh">
                {TPLS.map((t) => { const Ic = t.k === "doc" ? I.Article : t.k === "slides" ? I.Slides : I.PenNib; return (
                  <button key={t.k} className="hero-chip" onClick={() => setTplMode(t.k)}><Ic size={16} /><span>{t.name}</span></button>); })}
                {models.providers.some((p) => p.plan && IMAGE_PLANS.has(p.plan.cli)) && <button className="hero-chip" data-tip="Tạo ảnh chụp, tranh, logo, poster bằng gói đã đăng nhập" onClick={() => setPrefill((p) => ({ t: tf("Tạo ảnh {what}", { what: "" }), n: p.n + 1 }))}><I.Image size={16} /><span>Tạo ảnh</span></button>}
              </div>
            )}
            {tplMode && !incog && (() => { const t = TPLS.find((x) => x.k === tplMode)!; return (
              <div className="modewrap" key={tplMode}>
                <div className="modebar">
                  <span className={`mode-tag mt-${t.k}`}>{t.label}<button className="mode-x" onClick={() => setTplMode(null)} aria-label="Bỏ chế độ" data-tip="Bỏ chế độ, để Synchro tự chọn"><I.X size={12} /></button></span>
                  {/* Thư viện skill của studio: bấm để xem / cài plugin. */}
                  {studios[STUDIO_OF[t.k]] ? <button className="mode-sys" onClick={openPlugins} title={studios[STUDIO_OF[t.k]]!.name}><I.Plugins size={16} />Thư viện {fmtCount(studios[STUDIO_OF[t.k]]!.skills)} skill</button>
                    : <button className="mode-sys" onClick={openPlugins}><I.Plugins size={16} />Cài thư viện {t.k === "doc" ? "tài liệu" : t.k === "slides" ? "trình bày" : "thiết kế"}</button>}
                </div>
                <div className="starters">
                  {STARTERS[t.k].map((x) => (
                    <button key={x.t} className={`starter mt-${t.k}`} onClick={() => setPrefill((p) => ({ t: tr(x.p), n: p.n + 1 }))}><b>{x.t}</b><span>{x.d}</span></button>
                  ))}
                </div>
              </div>); })()}
            {incog ? <p className="muted hero-note">Đoạn chat ẩn danh sẽ không được lưu vào lịch sử</p> : null}
            </div>
          </div>
        )}

        {view === "chat" && meta && <ChatThread busy={busy} copied={copied} speaking={speaking} model={model} altModels={altModels} undoFor={undoTurn?.chat ?? null} approval={approval} brw={brw} dock={dock} hx={threadHx} />}

        <Boundary resetKey={`${view}-${curProj}`}>
        {view === "projects" && (
          <ProjectsFor projects={projects} say={say} onNew={() => setModal("proj")} onOpen={(id) => { setCurProj(id); setView("project"); }} patch={patchProj} onEdit={(id) => setEditProj(id)} onDelete={(id) => setDelProj(id)}
            onDeleteMany={(ids) => { const del = new Set(ids); setProjects((ps) => ps.filter((x) => !del.has(x.id))); chatSync.forget("project", ids); setChats((cs) => cs.map((c) => (c.project !== undefined && del.has(c.project) ? { ...c, project: undefined } : c))); if (curProj !== null && del.has(curProj)) setCurProj(null); }} />
        )}

        {view === "project" && proj && (
          <ProjectFor proj={proj} say={say} patch={patchProj} onBack={() => setView("projects")} onOpenChat={(id) => { setCur(id); setView("chat"); }} onEdit={() => setEditProj(proj.id)} onDelete={() => setDelProj(proj.id)}
            onChats={(ids, op) => {
              const set = new Set(ids);
              if (op === "delete") {
                for (const x of ids) if (running.has(x)) stop(true, x);
                dropQueued(ids);
                chatSync.forget("chat", ids);
              }
              setChats((cs) => (op === "delete" ? cs.filter((c) => !set.has(c.id))
                : cs.map((c) => (set.has(c.id) ? { ...c, project: undefined } : c))));
              if (op === "delete" && cur !== null && set.has(cur)) setCur(null);
            }}
            composer={<Composer key={draftKey} {...composerProps} placeholder="Hôm nay tôi có thể giúp gì cho bạn?" focusPlaceholder="Nhập / để dùng Skills" />} />
        )}

        {view === "artifacts" && (
          <div className="page ds-page ds-art"><div className="page-in">
            <header className="ds-head">
              <div className="ds-head-t"><h1>Artifacts</h1><p>Tài liệu, trang trình bày, thiết kế và ứng dụng bạn làm cùng Synchro.</p></div>
              <label className="ds-search"><I.Search size={16} /><input placeholder="Tìm artifact" value={artQ} onChange={(e) => setArtQ(e.target.value)} />{artQ && <button className="ds-clear" aria-label="Xóa" onClick={() => setArtQ("")}><I.X size={14} /></button>}</label>
            </header>
            <Studio items={TPLS.map((t) => ({ k: t.k, name: t.name, desc: t.desc, lib: studios[STUDIO_OF[t.k]] ?? null }))} onCreate={(k) => { setTplMode(k); setView("new"); }} />
            <div className="ds-bar">
              <div className="ds-seg" role="tablist">
                {["Tất cả", "Của bạn", "Ứng dụng"].map((t, i) => <button key={t} role="tab" aria-selected={tab === i}
                  className={tab === i ? "on" : ""} onClick={() => setTab(i)}>{t}</button>)}
              </div>
            </div>
            {tab === 2 ? <AppsGallery q={artQ} say={say} /> : <ArtifactsGallery tab={tab} q={artQ} ai={caps.ai}
              say={say} refreshKey={artRefresh}
              onOpenChat={(conv) => { const c = chatsRef.current.find((x) => String(x.id) === conv); if (!c) return false; setCur(c.id); setView("chat"); return true; }} />}
          </div></div>
        )}

        {view === "autopilot" && <AutopilotPage say={say} model={model} onOpenChat={openAsChat} />}
        {view === "customize" && <CustomizePage tab={czTab} setTab={setCzTab} connectors={<ConnectorsPanel />} feats={{ skills: me?.perms.features.skills !== false, connectors: me?.perms.features.connectors !== false }} />}
        {view === "brain" && <BrainWorkspace workbar={workbar} lead={lead} notice={notice} initial={brainAt}
          onInitial={() => setBrainAt(null)} sideOpen={open} onSide={() => setOpen(true)} />}
        {view === "speech" && <SpeechView workbar={workbar} lead={lead} notice={notice} say={say} tool={spTool}
          setTool={setSpTool} sideOpen={open} onSide={() => setOpen(true)} />}
        </Boundary>
      </main>

      {drag && <div className="drop"><div className="drop-in"><div className="drop-ic"><I.Image size={24} /><I.Copy size={24} /><I.Folder size={24} /></div><span>Thả tệp vào đây</span></div></div>}
      <Toast msg={toast} onDone={hideToast} />
      {voiceOn && <VoiceFor onClose={() => setVoiceOn(false)} onAsk={(t) => send(t)} onTurn={voiceTurn} busy={busy} rate={VOICE_RATE[vspeed] ?? 1} voice={vvoice} say={say} />}
      <Fade show={!!(modal === "settings")}><Settings initial={settingsTab} onTab={setSettingsTab} onClose={() => setModal(null)} theme={theme} setTheme={setTheme} /></Fade>
      <Fade show={!!(modal === "lang")}><LangModal onClose={() => setModal(null)} /></Fade>
      <Fade show={!!(modal === "search")}>
        <PaletteFor projects={projects} cmds={paletteCmds} go={paletteGo} seed={palSeed}
          onClose={() => setModal(null)} />
      </Fade>
      <Fade show={!!(modal === "share" && meta)}>{meta ? <ShareFor onClose={() => setModal(null)} say={say} /> : <></>}</Fade>
      {fm.node}
      <Fade show={!!(modal === "upload")}>
        <UploadModal
          say={say}
          onConverted={(f, md) => {
            const r = attachFiles(files, [f], say);
            saveDoc(r.keys[0], md);
            setFiles((o) => addKeys(o, r.keys, say));
            setModal(null);
            say(r.note ?? `Đã chuyển thành ${f.name}`);
          }}
          onClose={() => setModal(null)}
          onFiles={(f) => {
            const r = attachFiles(files, f, say);
            setFiles((o) => addKeys(o, r.keys, say));
            setModal(null);
            say(r.note ?? `Đã thêm ${f.length} tệp`);
          }}
        />
      </Fade>
      <Fade show={!!(modal === "upgrade")}><UpgradeModal onClose={() => setModal(null)} say={say} /></Fade>
      <Fade show={!!(modal === "keys")}><ShortcutsModal onClose={() => setModal(null)} /></Fade>
      <Fade show={!!(modal === "logout")}><LogoutConfirm localOnly={modal === "logout" && !cpPage?.sync ? ls.keys().filter((k) => k.startsWith("codeS:")).length : 0}
        flush={async () => {
          flushDirty();
          const a = await chatSync.flush() + await keepSpeech();
          if (!cpPage?.sync) return a;
          const codeIds = ls.keys().filter((k) => k.startsWith("codeS:")).map((k) => Number(k.slice(6)));
          return a + await flushAllNow(codeIds.filter((n) => Number.isFinite(n)));
        }}
        onCancel={() => setModal(null)} onOk={(clear) => { setModal(null); logout(clear); }} /></Fade>
      <Fade show={!!(delId !== null)}><Confirm title="Xóa đoạn chat?" text={delInc ? "Đoạn chat ẩn danh này mất ngay khi xóa, không có bản nào khác." : "Đoạn chat sẽ bị xóa khỏi mọi thiết bị, cùng với lịch sử phiên của model, ghi chú trong Bộ não, liên kết chia sẻ, và tệp chỉ đoạn chat này dùng. Bản đã có trong sao lưu của máy chủ mất đi theo vòng xoay, tối đa khoảng 5 tuần. Không hoàn tác được."} ok="Xóa" onCancel={() => { setDelId(null); setDelArts(false); }} onOk={() => { if (delId !== null) { if (delArts) void fetch(`/api/artifacts?conv=${delId}`, { method: "DELETE" }).catch(() => {}); removeChat(delId); } setDelId(null); setDelArts(false); say("Đã xóa đoạn chat"); }}>{!delInc && <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "0 0 16px", fontSize: 14 }}><input type="checkbox" checked={delArts} onChange={(e) => setDelArts(e.target.checked)} />Xóa cả artifact của đoạn chat này (nếu không, chúng vẫn ở trang Artifacts)</label>}</Confirm></Fade>
      <Fade show={!!(delProj !== null)}><Confirm title="Xóa dự án?" text="Dự án sẽ bị xóa. Các đoạn chat bên trong vẫn được giữ lại." ok="Xóa" onCancel={() => setDelProj(null)} onOk={() => { setProjects((ps) => ps.filter((x) => x.id !== delProj)); if (delProj !== null) chatSync.forget("project", [delProj]); setChats((cs) => cs.map((c) => (c.project === delProj ? { ...c, project: undefined } : c))); setDelProj(null); say("Đã xóa dự án"); }} /></Fade>
      <Fade show={!!(modal === "proj")}><ProjectModal onClose={() => setModal(null)} onCreate={(n, d) => { const id = Date.now(); setProjects([{ id, name: n, desc: d, upd: id, pinned: true }, ...projects]); setModal(null); setCurProj(id); setView("project"); say("Đã tạo dự án"); }} /></Fade>
      <Fade show={editProj !== null}><ProjectModal title="Chỉnh sửa dự án" ok="Lưu" init={projects.find((x) => x.id === editProj)} onClose={() => setEditProj(null)} onCreate={(n, d) => { if (editProj !== null) patchProj(editProj, { name: n, desc: d }); setEditProj(null); say("Đã cập nhật dự án"); }} /></Fade>
      <Fade show={!!gc}>
        <Confirm title={gc?.title ?? ""} text={gc?.text ?? ""} ok={gc?.ok ?? ""} safe={gc?.safe}
          onCancel={() => setGc(null)} onOk={() => { gc?.fn(); setGc(null); }} />
      </Fade>
    </div>
    </AppCtx.Provider>
    {authEl}
    {intro && me && <IntroFilm uid={me.id} onCovered={() => setAuthHold(false)} onReveal={() => setReveal("film")}
      onDone={() => { setReveal(""); setIntro(false); }} />}
  </>);
}
