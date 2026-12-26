"use client";
import "./styles/skills.css";
// Autopilot (trước đây là Hộp thư): giao việc bằng câu thường → Synchro lên kế hoạch (tên, lịch, trình duyệt, hướng dẫn
// chi tiết), người dùng xem / sửa rồi tạo. Việc chạy trên máy chủ ngay hoặc theo lịch (một lần vào lúc hẹn, mỗi N giờ,
// mỗi ngày, mỗi tuần, cron), kể cả khi người dùng đóng tab hay gập máy, như một lượt chat thường đủ công cụ; xong thì
// kết quả thành một đoạn chat để hỏi tiếp. Ba mục: Kết quả (theo ngày, tiến độ đang chạy, nhật ký), Cần duyệt (đề xuất:
// tạo skill, hành động, trang web, công cụ — duyệt là Synchro làm), Việc tự động (lịch, tạm dừng / chạy tiếp, chạy
// ngay, sửa, xóa).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, statusText } from "./apierr";
import * as I from "./icons";
import { getLang, tf, tr, trc, trKey } from "./i18n";
import { isForeign } from "../shared/chaterror";
import { canRerun, canRunAgain, failInfo, failLine, isExpired, TOO_OLD } from "../shared/taskerr";
import { INBOX_CHANGED, useInboxCount } from "./inboxcount";
export { INBOX_CHANGED, useInboxCount };
import { Markdown } from "./md";
import { splitArtifacts } from "../shared/artifacts";
import { artState } from "../shared/vfs";
import { ArtifactCard } from "./artifactcard";
import { isDeck } from "../shared/artdoc";
import { AUTO, modelName, useModels } from "./models";
import { allowsModel, codeViewOnly } from "../shared/catalog";
import { useApp, usePref } from "./store";
import { ScopeChoice, useIsAdmin, type Scope } from "./skillsui";
import { TimePick } from "./timepick";
import { Dropdown } from "./listbox";
import { BulkBar, BulkButton, BulkCheck, bulkRow, each, useBulk, type BulkAct } from "./bulk";
import { PageBar, usePage } from "./pager";
import { Spinner } from "./spinner";
import { lazyView } from "./lazy";
import { parseOrch, type OrchState } from "../shared/orchestra";
import { noteFlow } from "./orchflows";
import { Tick } from "./worklog";
import { keepDraft, readDraft, useTextDraft } from "./formdraft";
import { resendVerify } from "./verify";
import { maxW } from "./breakpoints";
// Sơ đồ tổ chức của Orchestra: chỉ lần chạy chia việc cho nhiều model mới cần.
const OrchestraCard = lazyView(() => import("./orchestra").then((m) => m.OrchestraCard), null);

type Schedule = {
  kind: "once" | "hourly" | "daily" | "weekdays" | "weekly" | "cron"; time?: string; weekday?: number; every?: number;
  at?: string; cron?: string; tz: string;
};
type BrowserPref = "auto" | "synchro" | "user";
type Engine = "chat" | "code";
type Last = { run: string; status: string; at: number; chat?: number } | null;
type Task = {
  id: string; title: string; prompt: string; schedule: Schedule; model: string | null; enabled: boolean;
  next_run_at: number | null; last_run_at: number | null; created_at: number; runs: number; browser: BrowserPref;
  memory: boolean; email: boolean; wait_since: number | null; retries: number; last: Last; pending: number;
  engine: Engine; sid: string | null; relogin: string | null;
};
// chat: đoạn chat máy chủ đã tạo cho kết quả (mở ra hỏi tiếp được).
type Item = {
  run: string; task: string; title: string; at: number; read: boolean; status: string; text: string; error?: string;
  kind?: "task" | "notice" | "action"; link?: string; note?: string; model?: string; proposals?: number;
  waiting?: number; chat?: number; orch?: OrchState; relogin?: boolean;
};
/** Mở kết quả thành đoạn chat: chat = đoạn chat máy chủ đã tạo; chưa có (kết quả cũ) thì dựng đoạn chat mới từ chữ
 *  của kết quả. */
export type OpenChat = (title: string, text: string, chat?: number, art?: string) => void;
type Proposal = { id: string; task: string | null; taskTitle: string | null; run: string | null; kind: "skill" | "action" | "site" | "tool"; title: string; summary: string; payload: Record<string, unknown>; status: "pending" | "running" | "done" | "failed" | "rejected"; result: string | null; at: number; decidedAt: number | null };
type Plan = { title: string; prompt: string; schedule: Schedule; browser: BrowserPref; engine: Engine; approvals: string[]; needs: string[] };
type RunEv = { seq: number; at: number; kind: string; text: string };

const api = async <T,>(method: string, url: string, body?: unknown): Promise<T> => {
  const r = await apiFetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || statusText(r.status));
  return j as T;
};
/** Dừng một lượt đang chạy của Autopilot; lượt kết thúc ngay với phần đã làm được. */
const stopRun = (run: string) => api<{ cancelled: boolean }>("DELETE", `/api/runs/${run}`);
// Loại lịch ở form: "at" là việc một lần vào lúc đã hẹn (máy chủ lưu kind "once" kèm at), tách riêng khỏi "Một lần,
// chạy ngay".
type Kind = Schedule["kind"] | "at";
const KINDS: [Kind, string][] = [
  ["once", "Một lần, chạy ngay"], ["at", "Một lần, vào lúc đã hẹn"], ["hourly", "Mỗi vài giờ"], ["daily", "Mỗi ngày"],
  ["weekdays", "Thứ Hai – thứ Sáu"], ["weekly", "Mỗi tuần"], ["cron", "Tùy chỉnh (cron)"],
];
// Kế hoạch có at trống: việc một lần vào một lúc Synchro chưa rõ, form mở với ô ngày trống để người dùng chọn.
const kindOf = (s?: Schedule): Kind => (!s ? "daily" : s.kind === "once" && s.at !== undefined ? "at" : s.kind);
const DAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
// "2026-11-30T08:00" → "08:00 30/11/2026".
const atText = (at: string) => `${at.slice(11)} ${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(0, 4)}`;
export const scheduleText = (s: Schedule) => s.kind === "once"
  ? (s.at ? `${tr("Một lần lúc")} ${atText(s.at)}` : tr("Một lần"))
  : s.kind === "hourly" ? (s.every && s.every > 1 ? `${tr("Mỗi")} ${s.every} ${tr("giờ")}` : tr("Mỗi giờ"))
  : s.kind === "cron" ? `Cron ${s.cron ?? ""}`
  : s.kind === "daily" ? `${tr("Mỗi ngày lúc")} ${s.time}`
  : s.kind === "weekdays" ? `${tr("Thứ Hai – thứ Sáu lúc")} ${s.time}`
  : `${tr(DAYS[s.weekday ?? 1])} ${tr("hằng tuần lúc")} ${s.time}`;
// Múi giờ hay dùng cho ô chọn múi giờ (cộng múi giờ của trình duyệt và của việc đang sửa nếu khác).
const DEFAULT_TZ = "Asia/Ho_Chi_Minh";
const ZONES = [
  DEFAULT_TZ, "Asia/Bangkok", "Asia/Singapore", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney",
  "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "UTC",
];
// Thông báo của máy chủ lưu chữ tiếng Việt cố định: hiện theo ngôn ngữ giao diện khi chữ đó có trong từ điển.
const noticeText = (x: { kind?: string }, s: string) => (x.kind === "notice" ? trKey(s) : s);
/** Máy chủ giữ tối đa chừng này chữ của một kết quả (server/tasks.ts keepResult): dài hơn thì artifact cuối bị cắt. */
const KEPT_TEXT = 60_000;
/** Chữ kết quả như trong đoạn chat: mỗi artifact một thẻ, bấm là mở đoạn chat kết quả cùng khung xem artifact đó. Riêng
 *  tài liệu Markdown hiện thẳng như văn bản để đọc ngay tại đây. */
function ResultText({ text, say, onArt }: { text: string; say: (m: string) => void; onArt: (ident: string) => void }) {
  const segs = useMemo(() => splitArtifacts(text), [text]);
  const arts = useMemo(() => artState([text]), [text]);
  const cut = text.length >= KEPT_TEXT;
  return <div className="mdx">{segs.map((sg, i) => {
    if (sg.kind === "text") return <Markdown key={i} text={sg.text} say={say} />;
    const id = sg.art.ident, first = segs.findIndex((g) => g.kind === "art" && g.art.ident === id) === i;
    const art = arts.get(id);
    if (!first || !art) return null;
    if (art.type === "markdown") return <Markdown key={i} text={art.content} say={say} />;
    // Bản lưu bị cắt không có nghĩa là model viết dở: đoạn chat kết quả vẫn giữ bản đầy đủ.
    return <ArtifactCard key={i} art={cut ? { ...art, complete: true } : art} version={art.v} total={art.v}
      active={false} live={false} fix={art.fix} onOpen={() => onArt(id)} />;
  })}</div>;
}
const z = (n: number) => String(n).padStart(2, "0");
// "14:05" trong hôm nay, "14:05 · 26/10" các ngày khác.
const when = (t: number) => { const d = new Date(t), hm = `${z(d.getHours())}:${z(d.getMinutes())}`; return d.toDateString() === new Date().toDateString() ? hm : `${hm} · ${z(d.getDate())}/${z(d.getMonth() + 1)}`; };
const dayOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayLabel = (t: number) => { const today = dayOf(Date.now()); return t === today ? tr("Hôm nay") : t === today - 86_400_000 ? tr("Hôm qua") : `${tr(DAYS[new Date(t).getDay()])}, ${z(new Date(t).getDate())}/${z(new Date(t).getMonth() + 1)}`; };
// Bản trình bày (slide HTML) trong kết quả một lượt: mỗi identifier một nút "Tải PowerPoint" (G4.6, xuất ở máy chủ qua /api/artifacts/pptx —
// kết quả việc tự động không vào kho artifact và không có khung xem để xuất ngay trong trình duyệt). Bản vá dùng chung identifier với bản đầy đủ.
const decksIn = (text: string) => [...new Map(splitArtifacts(text).flatMap((sg) => (sg.kind === "art" && !sg.art.patch && sg.art.complete && isDeck(sg.art) ? [[sg.art.ident, sg.art.title] as const] : []))).entries()].map(([ident, title]) => ({ ident, title }));
/** Xuất một bản trình bày trong kết quả lượt thành .pptx ở máy chủ rồi tải về (lỗi: câu tiếng Việt của máy chủ, nơi gọi dịch bằng tr). */
async function downloadPptx(run: string, ident: string) {
  const r = await apiFetch("/api/artifacts/pptx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ run, identifier: ident }) });
  if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; throw new Error(j.error || statusText(r.status)); }
  const blob = await r.blob();
  const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "presentation.pptx";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
// Cắt ở 160 ký tự thì thêm "…": trên màn rộng dòng cắt vẫn vừa khung nên text-overflow của CSS không vẽ dấu, chữ
// dừng giữa từ.
const excerpt = (t: string) => {
  const s = t.replace(/<artifact[\s\S]*?<\/artifact>/g, "").replace(/[#*_`>|]/g, "").replace(/\s+/g, " ").trim();
  return s.length > 160 ? `${s.slice(0, 160).trimEnd()}…` : s;
};
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Múi giờ mặc định của form việc mới: múi giờ người dùng chọn lần trước (cài đặt theo tài khoản, mọi thiết bị dùng
 *  chung), chưa chọn bao giờ thì Asia/Ho_Chi_Minh. Bộ lên kế hoạch cũng tính giờ theo múi giờ này. */
const formZone = (last: string) => last || DEFAULT_TZ;

// Việc mẫu: người dùng bấm để điền ô giao việc rồi sửa cho đúng ý mình.
const EXAMPLES = [
  { label: "Giá cổ phiếu mỗi sáng", text: "Thứ Hai đến thứ Sáu lúc 8h30 sáng, tra giá cổ phiếu FPT và VNM (giá đóng cửa hôm trước, khối lượng, tin mới), phân tích xu hướng và đưa ra gợi ý giao dịch kèm lý do và rủi ro" },
  { label: "Repo GitHub hay → skill", text: "Mỗi ngày lúc 7h sáng, lên GitHub tìm những repo mới có ý tưởng hay, tốt, đột phá ở mọi lĩnh vực, phân tích từng repo và chuyển repo đáng giá nhất thành skill (hỏi tôi trước khi tạo skill)" },
  { label: "Bản tin AI buổi sáng", text: "Mỗi ngày 7h sáng tóm tắt 5 tin công nghệ và AI quan trọng nhất trong 24 giờ qua, mỗi tin một đoạn ngắn kèm nguồn" },
  { label: "Theo dõi giá sản phẩm", text: "Mỗi 6 giờ kiểm tra giá iPhone 17 Pro 256GB ở các nhà bán lẻ lớn tại Việt Nam, so với lần trước và báo rõ nơi nào đang rẻ nhất" },
] as const;
const BROWSERS: { id: BrowserPref; label: string; hint: string }[] = [
  { id: "auto", label: "Tự chọn", hint: "Trình duyệt của Synchro trên máy chủ (chạy được cả khi máy bạn tắt); Chrome của bạn khi cần tài khoản bạn đã đăng nhập và Chrome đang mở." },
  { id: "synchro", label: "Trình duyệt của Synchro", hint: "Luôn chạy trên máy chủ, không đụng tới Chrome của bạn." },
  { id: "user", label: "Chrome của bạn", hint: "Dùng tài khoản bạn đã đăng nhập. Đến giờ mà Chrome đang tắt thì chờ bạn mở lại (tối đa 12 giờ) rồi mới chạy." },
];
// Cách làm: lượt chat đủ công cụ, hay Synchro Code trong workspace riêng của việc (repo, lệnh, pull request).
const ENGINES: { id: Engine; label: string; hint: string }[] = [
  { id: "chat", label: "Tra cứu & xử lý", hint: "Tìm web, trình duyệt, Chrome của bạn, connector, skill, chạy code. Hợp với báo cáo, phân tích, theo dõi, soạn nội dung." },
  { id: "code", label: "Levitate", hint: "Làm trong workspace riêng, giữ lại giữa các lần chạy: sửa tệp, chạy lệnh, git, mở pull request trên repo của bạn." },
];
// Khả năng việc tự động hay cần (tên như ở Cài đặt → Khả năng).
const CAPS: [string, string][] = [["browse", "Browser control"], ["code", "Code execution and file creation"], ["net", "Allow network egress"]];
const KIND_ICON = {
  skill: <I.Sparkle size={16} />, action: <I.Rocket size={16} />, site: <I.Globe size={16} />,
  tool: <I.Wrench size={16} />,
};
const KIND_LABEL = { skill: "Tạo skill", action: "Việc cần làm", site: "Cho phép trang web", tool: "Dùng công cụ" };
const APPROVE = { skill: "Tạo skill", action: "Cho phép làm", site: "Cho phép trang này", tool: "Cho phép chạy" };

const changed = () => window.dispatchEvent(new Event(INBOX_CHANGED));

// ---------------------------------------------------------------- tạo / sửa việc tự động
function ModelPick({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  const m = useModels();
  // Model chỉ Synchro Code thấy (codeViewOnly) không ở đây: việc tự động bằng chat giữ danh sách như bộ chọn của chat,
  // việc chạy bằng Code để Tự động chọn được cả model đó.
  const groups = m.providers.map((p) => ({ name: p.name, models: p.models
    .filter((x) => allowsModel(m.allowed, x.key) && !codeViewOnly(p.kind, x)) })).filter((g) => g.models.length);
  return (
    <Dropdown block label="Model" value={value} onChange={onChange} options={[
      { value: AUTO, label: "Tự động: chọn model hợp với việc, lỗi thì chuyển model khác" },
      ...groups.flatMap((g) => g.models.map((x) => ({ value: x.key, label: x.name, group: g.name, notr: true }))),
      ...(value !== AUTO && !groups.some((g) => g.models.some((x) => x.key === value)) ? [{ value, label: modelName(value), notr: true }] : []),
    ]} />
  );
}

// Ngày theo giờ máy, dạng "YYYY-MM-DD": mặc định của việc một lần vào lúc đã hẹn là ngày mai, sớm nhất là hôm nay.
const dayStr = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
const tomorrow = () => dayStr(Date.now() + 86_400_000);
// Đoạn nhiều câu dịch từng câu (từ điển tra theo cả câu), rồi ghép lại bằng một khoảng trắng.
const trs = (...l: string[]) => l.map((x) => tr(x)).join(" ");
const PROMPT_HINT = [
  "Viết như khi nhắn cho Synchro.",
  "Mọi thứ chat làm được đều dùng được ở đây: connector, skill, web, chạy code, artifact, ảnh, tệp.",
];
const EMAIL_HINT = "Ngoài thông báo trong Synchro, gửi tóm tắt kết quả tới email của bạn (tối đa 48 thư mỗi ngày).";
/** Email chưa xác minh thì thư không bao giờ được gửi: công tắc tắt, kèm nút gửi lại thư xác minh. */
function VerifyFirst({ say }: { say: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    say(tr(await resendVerify() ? "Đã gửi thư xác minh. Hãy mở hộp thư của bạn." : "Chưa gửi được thư xác minh. Thử lại sau."));
    setBusy(false);
  };
  return <p className="tk-note"><I.InfoCircle size={14} /><span>{tr("Email của bạn chưa xác minh nên chưa gửi thư được.")}{" "}
    <button type="button" className="lnk" disabled={busy} onClick={() => void send()}>{tr("Gửi thư xác minh")}</button>
  </span></p>;
}
const CRON_HELP = [
  "Năm trường: phút giờ ngày tháng thứ (0 = Chủ nhật).",
  "Ví dụ 0 9 1 * * là 9:00 ngày 1 hằng tháng; 30 8,17 * * 1-5 là 8:30 và 17:30 từ thứ Hai tới thứ Sáu.",
  "Mỗi giờ chạy tối đa một lần.",
];
type EditorProps = {
  init?: Task | null; plan?: Plan | null; onClose: () => void; onSaved: (t: Task, ran: boolean) => void;
  say: (m: string) => void;
};
/** Phần đang gõ dở của form việc (ui/formdraft.ts). */
type TaskDraft = {
  title: string; prompt: string; kind: Kind; time: string; day: string; cron: string; weekday: number; every: number;
  zone: string; browser: BrowserPref; engine: Engine; model: string; memory: boolean; email: boolean;
};
export function TaskEditor(p: EditorProps) {
  // Bấm ra ngoài hay nút X thì phần đang gõ còn nguyên cho lần mở sau; Hủy là bỏ thật. Kế hoạch của Synchro dùng chung
  // chỗ với việc mới: lỡ đóng thì bấm Tự đặt là thấy lại.
  const name = p.init ? `task:${p.init.id}` : "task:new";
  const [round, setRound] = useState(0);
  const drop = () => keepDraft(name, null);
  return <TaskForm key={round} {...p} name={name} plan={round ? null : p.plan}
    onDrop={() => { drop(); setRound(round + 1); }} />;
}
function TaskForm({ init, plan, onClose, onSaved, say, name, onDrop }: EditorProps & { name: string; onDrop: () => void }) {
  const src = init ?? plan;
  const [kept] = useState(() => (plan ? null : readDraft<TaskDraft>(name)));
  const [title, setTitle] = useState(kept?.title ?? src?.title ?? "");
  const [prompt, setPrompt] = useState(kept?.prompt ?? src?.prompt ?? "");
  const [kind, setKind] = useState<Kind>(kept?.kind ?? kindOf(src?.schedule));
  const [time, setTime] = useState(kept?.time ?? (src?.schedule.time || src?.schedule.at?.slice(11) || "08:00"));
  const [day, setDay] = useState(kept?.day ?? src?.schedule.at?.slice(0, 10) ?? tomorrow());
  const [cron, setCron] = useState(kept?.cron ?? src?.schedule.cron ?? "0 8 * * 1-5");
  const [weekday, setWeekday] = useState(kept?.weekday ?? src?.schedule.weekday ?? 1);
  const [every, setEvery] = useState(kept?.every ?? src?.schedule.every ?? 1);
  // Múi giờ: của việc đang sửa; kế hoạch của Synchro thì đúng múi giờ bộ lên kế hoạch đã dùng để tính giờ hẹn (Composer
  // gửi formZone), nếu không "9h sáng mai" bị lưu thành 9:00 ở múi giờ khác; việc mới thì formZone.
  const [lastTz, setLastTz] = usePref("autopilotTz", "");
  const [zone, setZone] = useState(kept?.zone ?? src?.schedule.tz ?? formZone(lastTz));
  const [browser, setBrowser] = useState<BrowserPref>(kept?.browser ?? src?.browser ?? "auto");
  const me = useApp().me;
  const codeOk = !!me?.perms.features.code;
  // Quản trị viên tắt "Your Chrome": không chọn được Chrome của bạn (việc đã đặt sẵn thì chạy bằng trình duyệt của Synchro).
  const chromeOk = me?.perms.features.chrome !== false;
  const [engine, setEngine] = useState<Engine>(codeOk ? kept?.engine ?? src?.engine ?? "chat" : "chat");
  const [model, setModel] = useState(kept?.model ?? init?.model ?? AUTO);
  const [memory, setMemory] = useState(kept?.memory ?? init?.memory ?? true);
  const mailOk = me?.emailVerified !== false;
  const [email, setEmail] = useState((kept?.email ?? init?.email ?? false) && (mailOk || !!init?.email));
  // Giữ phần đang gõ khi khác với lúc mở form; kế hoạch của Synchro thì giữ ngay từ đầu, vì chưa lưu ở đâu cả.
  const now = JSON.stringify({ title, prompt, kind, time, day, cron, weekday, every, zone, browser, engine, model,
    memory, email } satisfies TaskDraft);
  const [first] = useState(now);
  useEffect(() => { if (plan || now !== first) keepDraft(name, JSON.parse(now)); }, [name, now, first, plan]);
  const [busy, setBusy] = useState<"" | "save" | "run">("");
  const here = tz(), mine = tr("múi giờ của máy này");
  const zones = [...new Set([zone, here, ...ZONES].filter(Boolean))];
  // Ngày đã hẹn từ trước có thể đã qua (việc chạy xong, hay đang chờ Chrome từ hôm qua): không đổi ngày thì vẫn lưu
  // được tên, trình duyệt…; chọn ngày khác thì sớm nhất là hôm nay.
  const minDay = init?.schedule.at?.slice(0, 10) === day ? undefined : dayStr(Date.now());
  const save = async (andRun: boolean) => {
    // Không dùng required của trình duyệt: lời nhắc của nó theo ngôn ngữ của máy, không theo ngôn ngữ của Synchro.
    if (kind === "at" && !(day && time)) { say(tr("Hãy chọn ngày và giờ chạy.")); return; }
    setBusy(andRun ? "run" : "save");
    const schedule = {
      kind: kind === "at" ? "once" : kind, time, weekday, every, tz: zone,
      ...(kind === "at" ? { at: `${day}T${time}` } : {}), ...(kind === "cron" ? { cron } : {}),
    };
    const body = { title, prompt, schedule, browser, model, memory, engine, email, lang: getLang() };
    try {
      const { task } = init ? await api<{ task: Task }>("PATCH", `/api/tasks/${init.id}`, body) : await api<{ task: Task }>("POST", "/api/tasks", body);
      setLastTz(zone); keepDraft(name, null);
      let ran = false;
      if (andRun && kind !== "once") { await api("POST", `/api/tasks/${task.id}/run`).then(() => { ran = true; }, (e) => say((e as Error).message)); }
      say(init ? tr("Đã lưu việc của Autopilot") : kind === "once" ? tr("Đã giao, Synchro bắt đầu trong vòng một phút")
        : ran ? tr("Đã tạo và đang chạy thử, xong sẽ có thông báo") : tr("Đã lên lịch cho Autopilot"));
      onSaved(task, ran || kind === "once");
    } catch (e) { say((e as Error).message); setBusy(""); }
  };
  return (
    <div className="overlay" style={{ zIndex: "var(--z-overlay)" }} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal tk-modal" onSubmit={(e) => { e.preventDefault(); save(false); }}>
        <button type="button" className="icon-btn" style={{ position: "absolute", top: 12, right: 12 }} onClick={onClose} aria-label="Đóng"><I.X size={16} /></button>
        <h2>{tr(init ? "Sửa việc của Autopilot" : plan ? "Kế hoạch của Synchro" : "Việc mới cho Autopilot")}</h2>
        <div className="tk-mbody">
        <p className="d">{init ? tr("Đổi lịch, trình duyệt hay hướng dẫn; lần chạy tới dùng ngay bản mới.")
          : tr("Xem lại và sửa nếu cần. Synchro chạy việc này trên máy chủ, kể cả khi bạn đóng tab hay gập máy.")}</p>
        {kept && <p className="tk-note"><I.Pencil size={14} /><span>{tr("Đã mở lại phần bạn đang gõ dở.")}{" "}
          <button type="button" className="lnk" onClick={onDrop}>{tr("Bỏ phần này")}</button></span></p>}
        <label className="tk-l">{tr("Tên")}<input className="field" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Ví dụ: Giá cổ phiếu mỗi sáng")} data-notr /></label>
        <div className="tk-sch">
          <div className="tk-l">{tr("Lịch chạy")}
            <Dropdown<Kind> block label="Lịch chạy" className="tk-kind" value={kind} onChange={setKind}
              options={KINDS} />
          </div>
          {kind === "hourly" && <div className="tk-l">{tr("Cách nhau")}<Dropdown<number> block label="Cách nhau" className="tk-every" value={every} onChange={setEvery} options={[1, 2, 3, 4, 6, 8, 12].map((n) => ({ value: n, label: `${n} ${tr("giờ")}`, notr: true }))} /></div>}
          {kind === "weekly" && <div className="tk-l">{tr("Vào")}<Dropdown<number> block label="Vào" className="tk-day" value={weekday} onChange={setWeekday} options={DAYS.map((d, i) => [i, d] as const)} /></div>}
          {kind === "at" && <label className="tk-l">{tr("Ngày")}
            <input className="field tk-date" type="date" value={day} min={minDay} aria-required
              onChange={(e) => setDay(e.target.value)} aria-label={tr("Ngày")} />
          </label>}
          {(kind === "daily" || kind === "weekdays" || kind === "weekly" || kind === "at")
            && <div className="tk-l">{tr("Lúc")}<TimePick value={time} onChange={setTime} /></div>}
          {kind === "cron" && <label className="tk-l tk-cron">{tr("Biểu thức cron")}
            <input className="field mono" value={cron} maxLength={120} spellCheck={false}
              onChange={(e) => setCron(e.target.value)} placeholder="0 8 * * 1-5" data-notr />
          </label>}
        </div>
        {kind === "cron" && <p className="tk-tz">{trs(...CRON_HELP)}</p>}
        <div className="tk-l tk-zone">{trc("Múi giờ", "autopilot")}
          <Dropdown<string> block label={trc("Múi giờ", "autopilot")} value={zone} onChange={setZone}
            options={zones.map((x) => ({ value: x, label: x === here ? `${x} · ${mine}` : x, notr: x !== here }))} />
        </div>
        {codeOk && <div className="tk-l">{tr("Cách làm")}
          <div className="tk-br two" role="radiogroup">{ENGINES.map((b) => (
            <button type="button" key={b.id} role="radio" aria-checked={engine === b.id} className={engine === b.id ? "on" : ""} onClick={() => setEngine(b.id)}><b>{tr(b.label)}</b><span>{tr(b.hint)}</span></button>
          ))}</div>
        </div>}
        {engine === "chat" ? <div className="tk-l">{tr("Trình duyệt")}
          <div className="tk-br" role="radiogroup">{BROWSERS.map((b) => (
            <button type="button" key={b.id} role="radio" aria-checked={browser === b.id} className={browser === b.id ? "on" : ""} disabled={b.id === "user" && !chromeOk} onClick={() => setBrowser(b.id)}><b>{tr(b.label)}</b><span>{tr(b.hint)}</span></button>
          ))}</div>
          {!chromeOk && <p className="tk-tz">{tr(browser === "user" ? "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn: việc này sẽ chạy bằng trình duyệt của Synchro." : "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn.")}</p>}
        </div> : <p className="tk-tz">{trs(
          "Levitate dùng trình duyệt của Synchro trên máy chủ khi cần mở web.",
          "Lệnh cần duyệt (khi tắt chế độ Tự động trong Cài đặt của Levitate) thành đề xuất ở mục Cần duyệt.",
        )}</p>}
        <label className="tk-l">{tr("Model")}<ModelPick value={model} onChange={setModel} /></label>
        <label className="tk-l">{tr("Hướng dẫn chi tiết cho Synchro")}
          <textarea className="field" value={prompt} maxLength={8000} rows={7} placeholder={trs(...PROMPT_HINT)}
            data-notr
            onChange={(e) => setPrompt(e.target.value)} />
        </label>
        {plan && (plan.approvals.length > 0 || plan.needs.length > 0) && <div className="tk-notes">
          {plan.approvals.length > 0 && <div><b>{tr("Synchro sẽ hỏi bạn trước khi")}</b><ul>{plan.approvals.map((a) => <li key={a} data-notr>{a}</li>)}</ul></div>}
          {plan.needs.length > 0 && <div><b>{tr("Cần có để chạy tốt")}</b><ul>{plan.needs.map((a) => <li key={a} data-notr>{a}</li>)}</ul></div>}
        </div>}
        <label className="tk-mem"><button type="button" className={`toggle ${memory ? "on" : ""}`} role="switch" aria-checked={memory} aria-label="Nhớ kết quả các lần trước" onClick={() => setMemory(!memory)} /><span><b>{tr("Nhớ kết quả các lần trước")}</b>{tr("So sánh với lần trước, không báo hay đề xuất lại điều đã có.")}</span></label>
        <label className="tk-mem">
          <button type="button" className={`toggle ${email ? "on" : ""}`} role="switch" aria-checked={email}
            aria-label="Gửi email khi xong" disabled={!mailOk && !email} onClick={() => setEmail(!email)} />
          <span><b>{tr("Gửi email khi xong")}</b>{tr(EMAIL_HINT)}</span>
        </label>
        {!mailOk && <VerifyFirst say={say} />}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" disabled={!!busy}
            onClick={() => { keepDraft(name, null); onClose(); }}>{tr("Hủy")}</button>
          {!init && kind !== "once" && kind !== "at" && (
            <button type="button" className="btn" disabled={!!busy || !title.trim() || !prompt.trim()}
              onClick={() => save(true)}>
              {busy === "run" ? <Spinner className="art-spin sm" /> : <I.Play size={14} />}{tr("Tạo và chạy thử ngay")}
            </button>
          )}
          <button className="btn dark" disabled={!!busy || !title.trim() || !prompt.trim()}>
            {busy === "save" ? <Spinner className="art-spin sm" /> : null}
            {init ? tr("Lưu") : kind === "once" ? tr("Chạy ngay")
              : kind === "at" ? trc("Hẹn giờ", "autopilot") : tr("Lên lịch")}
          </button>
        </div>
      </form>
    </div>
  );
}

// Ô giao việc: câu thường → kế hoạch (máy chủ hỏi model nhanh), mở thẻ kế hoạch để xem / sửa rồi tạo.
function Composer({ onPlan, onManual, say }: { onPlan: (p: Plan) => void; onManual: () => void; say: (m: string) => void }) {
  const [text, setText] = useTextDraft("autopilot-ask", "");
  const [busy, setBusy] = useState(false);
  const [lastTz] = usePref("autopilotTz", "");
  const go = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      // Cùng múi giờ form sẽ lưu (TaskEditor), để "9h sáng mai" của bộ lên kế hoạch chạy đúng giờ đã nói.
      const { plan, model } = await api<{ plan: Plan; model: string | null }>("POST", "/api/tasks/plan",
        { text, tz: formZone(lastTz) });
      onPlan(plan); setText("");
      // Không model nào trả lời: lịch trong form chỉ là phỏng đoán từ câu đã viết.
      if (!model) say(tr("Chưa lên được kế hoạch chi tiết. Hãy kiểm tra lịch chạy trước khi tạo."));
    }
    catch (e) { say((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="tk-comp">
      <textarea value={text} rows={2} maxLength={4000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }}
        placeholder={tr(matchMedia(maxW("sm")).matches ? "Ví dụ: 8h sáng tra giá cổ phiếu FPT"
          : "Giao việc cho Synchro, ví dụ: mỗi sáng 8h tra giá cổ phiếu FPT, phân tích và gợi ý giao dịch")} aria-label={tr("Giao việc cho Synchro")} data-notr />
      <div className="tk-comp-bar">
        <div className="tk-ex">{EXAMPLES.map((x) => <button key={x.label} type="button" className="chip" onClick={() => setText(tr(x.text))}>{tr(x.label)}</button>)}</div>
        <button type="button" className="btn ghost" onClick={onManual}>{tr("Tự đặt")}</button>
        <button type="button" className="btn dark" disabled={!text.trim() || busy} onClick={go}>{busy
          ? <Spinner className="art-spin sm" /> : <I.Sparkle size={16} />}{busy ? tr("Đang lên kế hoạch…")
          : tr("Lên kế hoạch")}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- đề xuất chờ duyệt
function ProposalCard({ p, say, onDone }: { p: Proposal; say: (m: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState<"" | "approve" | "reject">("");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  // Skill đề xuất: tạo cho riêng mình hay đưa vào Thư viện cho mọi người (chỉ quản trị viên).
  const admin = useIsAdmin();
  const [scope, setScope] = useState<Scope>("me");
  const pl = p.payload as { name?: string; description?: string; skill_md?: string; files?: { path: string }[]; instructions?: string; source?: string; host?: string; url?: string; connector?: string; tool?: string; input?: unknown };
  const decide = async (decision: "approve" | "reject") => {
    setBusy(decision);
    const edits = p.kind === "skill" ? { ...(draft === null ? {} : { skill_md: draft }), ...(scope === "org" ? { scope } : {}) } : draft === null ? undefined : { instructions: draft };
    try {
      const r = await api<{ proposal: Proposal }>("POST", "/api/autopilot/proposals", { id: p.id, decision, edits });
      const why = tr((r.proposal.result ?? "").slice(0, 160));
      say(r.proposal.status === "failed" ? tf("Đã cho phép nhưng công cụ báo lỗi: {why}", { why })
        : decision === "reject" ? tr("Đã bỏ qua đề xuất")
        : p.kind === "skill" ? tr(scope === "org" ? "Đã tạo skill và thêm vào thư viện cho mọi người" : "Đã tạo skill")
        : p.kind === "action" ? tr("Synchro đang làm việc đã duyệt, xong sẽ có thông báo") : tr("Đã cho phép"));
      changed(); onDone();
    } catch (e) { say((e as Error).message); onDone(); }
    setBusy("");
  };
  const err = p.status === "pending" && p.result?.startsWith("Lỗi:") ? p.result : null;
  const body = p.kind === "skill" ? pl.skill_md ?? "" : p.kind === "action" ? pl.instructions ?? "" : "";
  return (
    <div className={`tk-prop ${p.status}`}>
      <div className="tk-prop-h">
        <span className={`tk-prop-ic ${p.kind}`}>{KIND_ICON[p.kind]}</span>
        <span className="tk-t"><b data-notr>{p.title}</b><em>{tr(KIND_LABEL[p.kind])}{p.taskTitle ? <> · <span data-notr>{p.taskTitle}</span></> : null} · {when(p.at)}</em></span>
        {p.status !== "pending" && <span className={`tk-st ${p.status}`}>{p.status === "done" ? tr("Đã duyệt") : p.status === "rejected" ? tr("Đã bỏ qua") : p.status === "running" ? tr("Đang làm") : tr("Lỗi")}</span>}
      </div>
      {p.kind === "skill" && pl.description && <p className="tk-prop-d" data-notr>{pl.description}</p>}
      {p.kind === "site" ? <p className="tk-prop-d">{tr("Việc tự động cần mở trang này nhưng trang chưa có trong danh sách trang được phép.")} <span data-notr>{pl.url || pl.host}</span></p>
        : p.kind === "tool" ? <p className="tk-prop-d">{tr("Công cụ này đang để chế độ hỏi trước mỗi lần dùng. Tham số:")} <code data-notr>{p.summary}</code></p>
        : <div className="mdx tk-prop-s"><Markdown text={p.summary} say={say} /></div>}
      {pl.source && <a className="tk-src" href={pl.source} target="_blank" rel="noopener noreferrer" data-notr><I.External size={12} />{pl.source.replace(/^https?:\/\//, "").slice(0, 80)}</a>}
      {(p.kind === "skill" || p.kind === "action") && p.status === "pending" && <>
        <button type="button" className={`tk-more ${open ? "on" : ""}`} onClick={() => setOpen(!open)}><I.Chevron size={12} />{p.kind === "skill" ? tr("Xem và sửa SKILL.md") : tr("Xem và sửa việc Synchro sẽ làm")}{pl.files?.length ? ` · ${pl.files.length} ${tr("tệp kèm theo")}` : ""}</button>
        {open && <textarea className="field mono tk-prop-md" aria-label={p.kind === "skill" ? tr("Xem và sửa SKILL.md") : tr("Xem và sửa việc Synchro sẽ làm")} value={draft ?? body} onChange={(e) => setDraft(e.target.value)} rows={12} spellCheck={false} data-notr />}
      </>}
      {err && <div className="sk-err"><span data-notr>{trKey(err)}</span></div>}
      {p.kind === "skill" && p.status === "pending" && <ScopeChoice value={scope} onChange={setScope} admin={admin} disabled={!!busy} />}
      {p.status !== "pending" && p.result && <p className="tk-prop-r" data-notr>{trKey(p.result).slice(0, 600)}</p>}
      {p.status === "pending" && <div className="tk-acts">
        <button className="btn dark" disabled={!!busy} onClick={() => decide("approve")}>{busy === "approve"
          ? <Spinner className="art-spin sm" /> : <I.Check size={14} />}{tr(APPROVE[p.kind])}</button>
        <button className="btn" disabled={!!busy} onClick={() => decide("reject")}>{tr("Bỏ qua")}</button>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- một kết quả (mở ra xem chi tiết, tiến độ, nhật ký, đề xuất của lần chạy)
const LOG_KINDS = new Set(["tool", "note", "step", "say", "ui", "steer"]);
/** Nhắn thêm cho việc đang chạy nền: tin được thêm vào việc đang làm (model đọc ở bước kế tiếp), không dừng việc. */
function RunSteer({ run, say, onSent }: { run: string; say: (m: string) => void; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const j = await api<{ queued: boolean }>("POST", `/api/runs/${run}`, { text: t });
      if (j.queued) { setText(""); say(tr("Đã thêm vào việc đang làm")); onSent(); }
      else say(tr("Việc này vừa chạy xong nên tin chưa được thêm. Hãy mở đoạn chat để hỏi tiếp."));
    } catch (e) {
      say(tr((e as Error).message));
    } finally { setBusy(false); }
  };
  return (
    <form className="tk-steer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <input className="field" value={text} maxLength={20_000} onChange={(e) => setText(e.target.value)}
        placeholder={tr("Thêm thông tin cho việc đang làm…")} aria-label={tr("Thêm thông tin cho việc đang làm")}
        data-notr />
      <button className="btn" type="submit" disabled={!text.trim() || busy} aria-busy={busy}>
        {busy ? <Spinner className="art-spin sm" /> : <I.Plus size={16} />}{tr("Thêm vào việc")}
      </button>
    </form>
  );
}
function StopButton({ run, onStop }: { run: string; onStop: (run: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const stop = () => { setBusy(true); void onStop(run).finally(() => setBusy(false)); };
  return <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={stop}>
    {busy ? <Spinner className="art-spin sm" /> : <I.Stop size={14} />}{tr("Dừng")}</button>;
}
// Lỗi nguyên văn tiếng Anh của hãng trên giao diện tiếng Việt (hay ngược lại): câu chung, nguyên văn để ở phần chi tiết (như thẻ lỗi của chat).
const foreign = (s: string) => isForeign(s, tr(s), getLang());
/** Lý do lỗi một dòng cho dòng kết quả (đã dịch). */
const failReason = (raw?: string) => failLine(tr(failInfo(raw, foreign).text));
/** Gói bị hãng từ chối đăng nhập: mở đúng chỗ đăng nhập lại. */
function SignIn({ dark, sm }: { dark?: boolean; sm?: boolean }) {
  const { openSettings } = useApp();
  return <button type="button" className={`btn${dark ? " dark" : ""}${sm ? " sm tk-signin" : ""}`}
    onClick={() => openSettings?.("Providers")}>{tr("Đăng nhập lại")}</button>;
}
type BodyProps = {
  x: Item; task?: Task; say: (m: string) => void; onOpenChat: OpenChat; onRetry: (t: Task) => void; reload: () => void;
  onStop: (run: string) => Promise<void>;
};
function ResultBody({ x, task, say, onOpenChat, onRetry, reload, onStop }: BodyProps) {
  const [events, setEvents] = useState<RunEv[] | null>(null);
  const [props, setProps] = useState<Proposal[]>([]);
  const [log, setLog] = useState(false);
  const [pptx, setPptx] = useState<string | null>(null);
  const { openSettings } = useApp();
  const decks = useMemo(() => (x.status === "done" && !x.error ? decksIn(x.text) : []), [x.status, x.error, x.text]);
  const getPptx = async (ident: string) => {
    if (pptx) return;
    setPptx(ident); say(tr("Đang dựng tệp PowerPoint…"));
    try { await downloadPptx(x.run, ident); say(tr("Đã tải tệp PowerPoint")); } catch (e) { say(tr((e as Error).message)); } finally { setPptx(null); }
  };
  const real = x.kind !== "notice" && x.status !== "waiting";
  // Nhật ký và đề xuất chỉ là phần thêm của kết quả (chữ kết quả đã có sẵn): không tải được thì ghi nhật ký và để
  // trống; lượt đang chạy thì 3 giây sau tự hỏi lại.
  const miss = useCallback(
    (what: string) => (e: unknown) => console.warn(`[autopilot] chưa tải được ${what}`, x.run, e), [x.run]);
  useEffect(() => {
    if (!real) return;
    let stop = false;
    const load = () => {
      api<{ run: { events: RunEv[]; status: string } }>("GET", `/api/runs/${x.run}?json=1`).then((j) => {
        if (stop) return;
        setEvents(j.run.events);
        if (j.run.status !== "running" && x.status === "running") reload();
      }).catch(miss("events"));
      if (x.proposals) {
        api<{ proposals: Proposal[] }>("GET", `/api/autopilot/proposals?run=${x.run}`)
          .then((j) => { if (!stop) setProps(j.proposals); }).catch(miss("proposals"));
      }
    };
    load();
    const t = x.status === "running" ? setInterval(load, 3000) : null;
    return () => { stop = true; if (t) clearInterval(t); };
  }, [x.run, x.status, x.proposals, real, reload, miss]);
  const steps = (events ?? []).filter((e) => LOG_KINDS.has(e.kind) && !(e.kind === "ui"));
  const lastStep = [...steps].reverse().find((e) => e.kind !== "say");
  // Orchestra: lúc đang chạy lấy bản chụp mới nhất từ sự kiện của lần chạy, xong thì bản đã lưu cùng kết quả.
  const lastOrch = [...(events ?? [])].reverse().find((e) => e.kind === "orch");
  const orch = x.orch ?? (lastOrch ? parseOrch(lastOrch.text) : null);
  const live = x.status === "running";
  useEffect(() => {
    if (orch) noteFlow(`run-${x.run}`, { chat: `autopilot:${x.run}`, state: orch, live });
  }, [orch, x.run, live]);
  return (
    <div className="tk-body">
      {x.note && <p className="tk-note"><I.InfoCircle size={14} />
        <span data-notr>{x.note.split("\n").map((t) => tr(t)).join(" ")}</span></p>}
      {orch && <OrchestraCard s={orch} live={x.status === "running"} />}
      {x.status === "waiting" ? <div className="tk-run"><I.Clock size={16} />{tr("Đến giờ chạy nhưng Chrome của bạn đang tắt. Synchro chạy ngay khi Chrome kết nối lại, hoặc sau 12 giờ thì chạy bằng trình duyệt của Synchro.")}</div>
        : x.status === "running" ? <div className="tk-run"><Spinner className="art-spin sm" />{lastStep
          ? <span data-notr>{tr(lastStep.text)}</span>
          : <span>{tr("Synchro đang chạy việc này trên máy chủ")}</span>}</div>
        : isExpired(x) ? <p className="tk-note"><I.Clock size={14} /><span>{tr(TOO_OLD)}</span></p>
        : x.status === "error" || x.error ? ((e) => <div className="sk-err tk-err"><span data-notr>{tr(e.text)}</span>{e.detail && <details><summary>{tr("Chi tiết kỹ thuật")}</summary><code data-notr>{e.detail}</code></details>}</div>)(failInfo(x.error, foreign))
        : <>
          {x.status === "stopped"
            && <p className="tk-note"><I.Stop size={14} /><span>{tr("Bạn đã dừng việc này.")}</span></p>}
          {x.text && <ResultText text={noticeText(x, x.text)} say={say}
            onArt={(ident) => onOpenChat(x.title, x.text, x.chat, ident)} />}
        </>}
      {real && x.status === "running" && <RunSteer run={x.run} say={say} onSent={() => setLog(true)} />}
      {props.length > 0 && <div className="tk-props-in"><b>{tr("Đề xuất của lần chạy này")}</b>{props.map((p) => (
        <ProposalCard key={p.id} p={p} say={say} onDone={() => {
          reload();
          api<{ proposals: Proposal[] }>("GET", `/api/autopilot/proposals?run=${x.run}`)
            .then((j) => setProps(j.proposals)).catch(miss("proposals"));
        }} />
      ))}</div>}
      {log && steps.length > 0 && <ol className="tk-log">{steps.map((e) => <li key={e.seq} className={e.kind}><span>{when(e.at).split(" ·")[0]}</span><span data-notr>{e.text}</span></li>)}</ol>}
      {x.kind !== "notice" && x.status !== "waiting" && <div className="tk-acts">
        {x.status === "done" && <button className={`btn ${x.chat ? "dark" : ""}`}
          onClick={() => onOpenChat(x.title, x.text, x.chat)}>
          <I.Chat2 size={16} />{tr(x.chat ? "Mở đoạn chat để hỏi tiếp" : "Mở thành đoạn chat")}
        </button>}
        {decks.map((d) => <button key={d.ident} className="btn" disabled={!!pptx} aria-busy={pptx === d.ident} title={d.title} onClick={() => getPptx(d.ident)}>
          {pptx === d.ident ? <Spinner className="art-spin sm" />
            : <I.Download size={16} />}{tr("Tải PowerPoint")}{decks.length > 1
            && <span className="tk-deck" data-notr>{d.title}</span>}</button>)}
        {x.status === "running" && <StopButton run={x.run} onStop={onStop} />}
        {x.relogin && <SignIn dark />}
        {task && canRunAgain(x)
          && <button className="btn" onClick={() => onRetry(task)}><I.Retry size={16} />{tr("Chạy lại")}</button>}
        {steps.length > 0 && <button className="btn ghost" onClick={() => setLog(!log)}><I.List size={16} />{log ? tr("Ẩn nhật ký") : `${tr("Nhật ký")} (${steps.length})`}</button>}
        {x.model && <span className="tk-model" data-notr>{modelName(x.model)}</span>}
      </div>}
      {x.kind === "notice" && x.link?.startsWith("settings:") && <div className="tk-acts">
        {/đăng nhập lại gói/.test(x.title) ? <SignIn dark />
          : <button className="btn" onClick={() => openSettings?.(x.link!.slice(9))}>
            <I.Gear size={16} />{tr("Mở Cài đặt")}</button>}</div>}
      {x.kind === "notice" && x.link?.startsWith("app:") && <div className="tk-acts"><a className="btn" href={`/apps/${encodeURIComponent(x.link.slice(4))}#comments`} target="_blank" rel="noopener"><I.Chat2 size={16} />{tr("Mở bình luận")}</a></div>}
    </div>
  );
}

// ---------------------------------------------------------------- trang Autopilot
/** Lần chạy tới theo múi giờ của việc (cùng múi giờ với nhãn lịch "Mỗi ngày lúc 08:00"), kèm tên múi giờ khi khác múi
 *  giờ của máy này, để thẻ việc không ghi "08:00 · lần tới 02:00". */
function nextText(zone: string, t: number) {
  if (zone === tz()) return when(t);
  try {
    const f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    const p = (x: number) => Object.fromEntries(f.formatToParts(new Date(x)).map((q) => [q.type, q.value]));
    const a = p(t), now = p(Date.now());
    const day = a.day === now.day && a.month === now.month ? "" : ` · ${a.day}/${a.month}`;
    return `${a.hour}:${a.minute}${day} (${zone})`;
  } catch (e) {
    // Múi giờ máy chủ đã nhận nhưng trình duyệt này không biết: hiện theo giờ máy này và ghi rõ múi giờ đó.
    console.warn("[autopilot] múi giờ lạ", zone, e);
    return `${when(t)} (${tz()})`;
  }
}
// Việc một lần đã đến hạn mà đang chờ Chrome thì vẫn đang bật: tắt nó là thôi chờ.
const isOn = (t: Task) => t.enabled || !!t.wait_since;
// Trạng thái sau lịch trên thẻ việc: đang chờ Chrome, lần chạy tới, việc một lần đã chạy, hay đang tạm dừng.
const jobState = (t: Task) => t.relogin ? ` · ${tf("tạm dừng: gói {name} cần đăng nhập lại", { name: t.relogin })}`
  : t.wait_since ? ` · ${tr("đang chờ Chrome")}`
  : t.enabled && t.next_run_at ? ` · ${tr("lần tới")} ${nextText(t.schedule.tz, t.next_run_at)}`
  : !t.enabled && t.schedule.kind === "once" && t.last ? ` · ${trc("đã chạy", "autopilot")}`
  : !t.enabled ? ` · ${tr("đang tạm dừng")}` : "";
const LoadErr = ({ title, err, retry }: { title: string; err: string; retry: () => void }) => <div className="err-box" role="alert"><b>{title}</b><span>{tr(err)}</span><button className="btn" onClick={retry}>{tr("Thử lại")}</button></div>;
export function AutopilotPage({ say, onOpenChat }: { say: (m: string) => void; model?: string; onOpenChat: OpenChat }) {
  const app = useApp();
  const { openSettings } = app;
  const [tab, setTab] = useState<"results" | "approve" | "jobs">("results");
  const [items, setItems] = useState<Item[] | null>(null);
  // Trang cũ hơn đã mở bằng "Xem kết quả cũ hơn"; trang đầu vẫn tự làm mới.
  const [older, setOlder] = useState<Item[]>([]);
  const [more, setMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [props, setProps] = useState<Proposal[] | null>(null);
  const [chrome, setChrome] = useState<{ allowed: boolean; connected: boolean; devices: unknown[] } | null>(null);
  const [caps, setCaps] = useState<{ caps: Record<string, boolean>; locks: Record<string, string> } | null>(null);
  const [picked, setFilter] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ task?: Task; plan?: Plan } | "new" | null>(null);
  const older_ = useRef(0);
  // Mỗi tab tải riêng: lỗi của tab nào hiện ở tab đó kèm nút thử lại, không quay mãi.
  const [loadErr, setLoadErr] = useState("");
  const [tasksErr, setTasksErr] = useState("");
  const [propsErr, setPropsErr] = useState("");
  const load = useCallback(() => {
    setLoadErr(""); setTasksErr(""); setPropsErr("");
    api<{ items: Item[]; more: boolean }>("GET", "/api/autopilot").then((j) => {
      setItems(j.items); setMore((m) => (older_.current ? m : j.more));
    }).catch((e) => setLoadErr(e.message));
    api<{ tasks: Task[] }>("GET", "/api/tasks").then((j) => setTasks(j.tasks)).catch((e) => setTasksErr(e.message));
    api<{ proposals: Proposal[] }>("GET", "/api/autopilot/proposals?all=1").then((j) => setProps(j.proposals))
      .catch((e) => setPropsErr(e.message));
  }, [say]);
  useEffect(() => {
    load();
    api<{ allowed: boolean; connected: boolean; devices: unknown[] }>("GET", "/api/browser/ext").then(setChrome).catch(() => {});
    api<{ caps: Record<string, boolean>; locks: Record<string, string> }>("GET", "/api/caps").then(setCaps).catch(() => {});
    // Tab ẩn thì thôi hỏi; quay lại tab thì cập nhật ngay.
    const t = setInterval(() => { if (!document.hidden) load(); }, 15_000);
    const vis = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [load]);
  const loadMore = async () => {
    const list = all, last = list.filter((x) => x.status !== "waiting").at(-1);
    if (!last || moreBusy) return;
    setMoreBusy(true);
    try {
      const j = await api<{ items: Item[]; more: boolean }>("GET", `/api/autopilot?before=${last.at}`);
      older_.current++;
      setOlder((o) => [...o, ...j.items]);
      setMore(j.more);
    } catch (e) { say((e as Error).message); }
    setMoreBusy(false);
  };
  const read = async (ids: string[] | "all") => {
    // Đánh dấu đã đọc không được (mất mạng) thì lần tải lại bên dưới trả về đúng trạng thái trên máy chủ; chỉ ghi
    // nhật ký, không làm phiền người dùng vì một chấm chưa đọc.
    await api("POST", "/api/autopilot", { read: ids })
      .catch((e) => console.warn("[autopilot] chưa đánh dấu đã đọc", e));
    setOlder((o) => o.map((x) => (ids === "all" || ids.includes(x.run) ? { ...x, read: true } : x)));
    changed(); load();
  };
  const toggle = (x: Item) => { setOpen(open === x.run ? null : x.run); if (!x.read && x.status !== "running" && x.status !== "waiting") read([x.run]); };
  // Nút "Chạy lại" ngay trên dòng lỗi: chạy lại việc đó, khóa nút tới khi máy chủ nhận lệnh.
  const [rerun, setRerun] = useState<string | null>(null);
  const rerunRow = async (x: Item) => { const t = byId.get(x.task); if (!t || rerun) return; setRerun(x.run); try { await runNow(t); } finally { setRerun(null); } };
  // Việc đang gửi lệnh Chạy ngay: khóa nút tới khi máy chủ trả lời, bấm đúp không gửi hai lệnh.
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const sent = useRef(new Set<string>());
  const mark = (id: string, on: boolean) => {
    if (on) sent.current.add(id); else sent.current.delete(id);
    setSending(new Set(sent.current));
  };
  const runNow = async (t: Task) => {
    if (sent.current.has(t.id)) return;
    mark(t.id, true);
    try {
      const { already } = await api<{ already?: boolean }>("POST", `/api/tasks/${t.id}/run`);
      say(tr(already ? "Việc này đang chạy rồi" : "Đang chạy trên máy chủ, xong sẽ có thông báo"));
      setTab("results"); load();
    } catch (e) { say((e as Error).message); } finally { mark(t.id, false); }
  };
  const stop = async (run: string) => {
    // cancelled: false là lượt vừa tự xong trước khi bấm tới: tải lại là thấy kết quả.
    try { if ((await stopRun(run)).cancelled) say(tr("Đã dừng")); } catch (e) { say(tr((e as Error).message)); }
    load();
  };
  const setOn = async (t: Task) => {
    try { await api("PATCH", `/api/tasks/${t.id}`, { enabled: !isOn(t) }); load(); }
    catch (e) { say((e as Error).message); }
  };
  const del = (t: Task) => app.confirm(tr("Xóa việc tự động này?"),
    trs(...(t.last?.status === "running" ? ["Lượt đang chạy của việc này dừng lại."] : []),
      "Kết quả cũ trong Autopilot cũng bị xóa. Đoạn chat kết quả vẫn giữ."), tr("Xóa"), () => {
      void api("DELETE", `/api/tasks/${t.id}`).then(() => { say(tr("Đã xóa việc tự động")); load(); })
        .catch((e) => say((e as Error).message));
    });
  // Việc đang lọc vừa bị xóa (ở đây hay ở thiết bị khác): bỏ lọc, không để danh sách trống mà ô lọc đã biến mất.
  const filter = tasks && !tasks.some((t) => t.id === picked) ? "" : picked;
  const byId = useMemo(() => new Map((tasks ?? []).map((t) => [t.id, t])), [tasks]);
  const all = useMemo(() => { const first = items ?? [], have = new Set(first.map((x) => x.run)); return [...first, ...older.filter((x) => !have.has(x.run))]; }, [items, older]);
  const unread = all.filter((x) => !x.read && x.status !== "running" && x.status !== "waiting").length;
  const pending = (props ?? []).filter((p) => p.status === "pending");
  const decided = (props ?? []).filter((p) => p.status !== "pending").slice(0, 20);
  const shown = all.filter((x) => !filter || x.task === filter);
  // Chọn hàng loạt: kết quả (đã đọc / chưa đọc / gỡ khỏi Autopilot) và việc tự động (chạy ngay, bật / tắt lịch, xóa).
  const live = (x: Item) => x.status === "running" || x.status === "waiting";
  const bkR = useBulk(shown, (x) => x.run);
  // Dòng đang mở: lý do lỗi và nút Chạy lại nằm ở phần mở ra, dòng không lặp lại chúng.
  const unfolded = (x: Item) => open === x.run && !bkR.on;
  const bkJ = useBulk(tasks ?? [], (t) => t.id);
  const resActs: BulkAct<Item>[] = [
    { id: "read", label: tr("Đánh dấu đã đọc"), icon: <I.Check size={14} />, when: (l) => l.some((x) => !x.read && !live(x)), run: (l) => read(l.filter((x) => !live(x)).map((x) => x.run)) },
    { id: "unread", label: tr("Đánh dấu chưa đọc"), icon: <I.Inbox size={16} />, when: (l) => l.some((x) => x.read),
      run: async (l) => {
        await api("POST", "/api/autopilot", { unread: l.map((x) => x.run) });
        const ids = new Set(l.map((x) => x.run));
        setOlder((o) => o.map((x) => (ids.has(x.run) ? { ...x, read: false } : x))); changed(); load();
      } },
    { id: "rm", label: tr("Gỡ khỏi Autopilot"), icon: <I.Trash size={16} />, danger: true,
      when: (l) => l.some((x) => !live(x)),
      confirm: (l) => ({
        title: `${tr("Gỡ")} ${l.filter((x) => !live(x)).length} ${tr("kết quả khỏi Autopilot?")}`, ok: tr("Gỡ"),
        text: trs(
          "Chỉ gỡ khỏi danh sách Kết quả; việc tự động, lịch chạy và đoạn chat kết quả giữ nguyên.",
          "Kết quả đang chạy được giữ lại.",
        ),
      }),
      run: async (l) => {
        const ids = l.filter((x) => !live(x)).map((x) => x.run);
        await api("POST", "/api/autopilot", { remove: ids });
        setOlder((o) => o.filter((x) => !ids.includes(x.run))); changed(); load(); say(tr("Đã gỡ khỏi Autopilot"));
      } },
  ];
  const jobActs: BulkAct<Task>[] = [
    { id: "run", label: tr("Chạy ngay"), icon: <I.Play size={14} />, run: async (l) => {
      await each(l, (t) => api("POST", `/api/tasks/${t.id}/run`), load);
      say(tr("Đang chạy trên máy chủ, xong sẽ có thông báo")); setTab("results");
    } },
    { id: "on", label: tr("Chạy tiếp theo lịch"), icon: <I.Power size={16} />, when: (l) => l.some((t) => !isOn(t)),
      run: async (l) => {
        await each(l.filter((t) => !isOn(t)), (t) => api("PATCH", `/api/tasks/${t.id}`, { enabled: true }), load);
      } },
    { id: "off", label: tr("Tạm dừng"), icon: <I.Pause size={14} />, when: (l) => l.some(isOn),
      run: async (l) => {
        await each(l.filter(isOn), (t) => api("PATCH", `/api/tasks/${t.id}`, { enabled: false }), load);
      } },
    { id: "del", label: tr("Xóa"), icon: <I.Trash size={16} />, danger: true,
      confirm: (l) => ({
        title: `${tr("Xóa")} ${l.length} ${tr("việc tự động?")}`, ok: tr("Xóa"),
        text: tr("Kết quả cũ của các việc này trong Autopilot cũng bị xóa. Đoạn chat kết quả vẫn giữ."),
      }),
      run: async (l) => { await each(l, (t) => api("DELETE", `/api/tasks/${t.id}`), load); say(tr("Đã xóa việc tự động")); } },
  ];
  const pgR = usePage(shown, 15, filter);
  const pgJ = usePage(tasks ?? [], 10);
  const groups = useMemo(() => { const m = new Map<number, Item[]>(); for (const x of pgR.items) { const d = dayOf(x.at); m.set(d, [...(m.get(d) ?? []), x]); } return [...m.entries()]; }, [pgR.items]);
  const active = (tasks ?? []).filter((t) => t.enabled).length;
  const needsChrome = (tasks ?? []).some((t) => t.enabled && t.browser === "user");
  // Khả năng đang tắt trong Cài đặt → Khả năng (người dùng tự tắt, không phải quản trị viên khóa): việc tự động cũng không dùng được.
  const off = caps ? CAPS.filter(([k]) => !caps.caps[k] && !caps.locks[k] && (k !== "net" || caps.caps.code)).map(([, label]) => tr(label)) : [];
  // Chỉ mỗi điều khiển trình duyệt đang tắt: công tắc đó ở mục Extension.
  const offAt = off.length === 1 && !caps?.caps.browse ? "Extension" : "Capabilities";
  return (
    <div className="page ds-page tk-page"><div className="page-in tk">
      <header className="ds-head tk-top">
        <div className="ds-head-t">
          <h1 data-notr>Autopilot</h1>
          <p>{trs(
            "Giao việc hoặc lên lịch, Synchro tự làm kể cả khi bạn tắt tab hay gập máy.",
            "Xong là có thông báo, kết quả thành đoạn chat để bạn hỏi tiếp.",
          )}</p>
        </div>
      </header>
      <Composer say={say} onPlan={(plan) => setEdit({ plan })} onManual={() => setEdit("new")} />
      <div className="tk-status">
        <span className="tk-pill ok"><i />{active ? `${active} ${tr("việc đang chạy theo lịch trên máy chủ")}` : tr("Máy chủ Synchro sẵn sàng chạy việc của bạn")}</span>
        {off.length > 0 && <button type="button" className="tk-pill warn" onClick={() => openSettings?.(offAt)}
          data-tip="Việc tự động không dùng được những khả năng đang tắt. Bấm để mở Cài đặt."><i />{tr("Đang tắt")}: {off.join(", ")}</button>}
        {chrome?.allowed && <button type="button" className={`tk-pill ${chrome.connected ? "ok" : needsChrome ? "warn" : ""}`} onClick={() => openSettings?.("Extension")} data-tip={chrome.connected ? "Việc cần tài khoản của bạn chạy được trên Chrome của bạn" : "Mở Chrome có cài tiện ích Synchro để việc cần tài khoản của bạn chạy được"}>
          <i />{chrome.connected ? tr("Chrome của bạn đang kết nối") : chrome.devices.length ? tr("Chrome của bạn chưa kết nối") : tr("Chưa cài tiện ích Synchro cho Chrome")}
        </button>}
      </div>
      <div className="tk-tabs ds-bar">
        <div className="ds-seg pl-seg" role="tablist">
          <button role="tab" aria-selected={tab === "results"} className={tab === "results" ? "on" : ""} onClick={() => setTab("results")}>{tr("Kết quả")}{unread > 0 && <i className="tk-badge">{unread}</i>}</button>
          <button role="tab" aria-selected={tab === "approve"} className={tab === "approve" ? "on" : ""} onClick={() => setTab("approve")}>{tr("Cần duyệt")}{pending.length > 0 && <i className="tk-badge warn">{pending.length}</i>}</button>
          <button role="tab" aria-selected={tab === "jobs"} className={tab === "jobs" ? "on" : ""} onClick={() => setTab("jobs")}>{tr("Việc tự động")}{(tasks?.length ?? 0) > 0 && <i className="tk-count">{tasks!.length}</i>}</button>
        </div>
        {tab === "results" && ((tasks?.length ?? 0) > 1 || filter) && <Dropdown className="tk-filter" label="Lọc theo việc" align="end" minWidth={220} value={filter} onChange={setFilter} options={[{ value: "", label: "Mọi việc" }, ...(tasks ?? []).map((t) => ({ value: t.id, label: t.title, notr: true }))]} />}
        {tab === "results" && unread > 0 && !bkR.on && <button className="btn" onClick={() => read("all")}>{tr("Đánh dấu đã đọc hết")}</button>}
        {tab === "results" && <BulkButton b={bkR} />}
        {tab === "jobs" && <BulkButton b={bkJ} />}
      </div>

      {tab === "results" && (items === null ? (loadErr
        ? <LoadErr title={tr("Chưa tải được Autopilot")} err={loadErr} retry={load} />
        : <div className="empty"><Spinner className="art-spin" /></div>) : !shown.length && filter ? (
        <div className="apps-empty"><I.Inbox size={22} /><b>{tr("Việc này chưa có kết quả nào ở đây")}</b>
          <div className="tk-acts">{more && <button className="btn" disabled={moreBusy} onClick={loadMore}>
            {moreBusy ? <Spinner className="art-spin sm" /> : null}{tr("Xem kết quả cũ hơn")}</button>}
          <button className="btn" onClick={() => setFilter("")}>{tr("Xem mọi việc")}</button></div></div>
      ) : !shown.length ? (
        <div className="apps-empty"><I.Inbox size={22} /><b>{tr("Chưa có kết quả nào")}</b><span>{trs(
          "Giao một việc ở ô phía trên (ví dụ giá cổ phiếu mỗi sáng, repo GitHub hay mỗi ngày).",
          "Synchro tự chạy, kết quả hiện ở đây và thành đoạn chat để bạn hỏi tiếp.",
        )}</span></div>
      ) : (
        <div className="tk-feed">{groups.map(([d, list]) => (
          <section key={d}><h3 className="tk-day">{dayLabel(d)}</h3>
            <div className="tk-list">{list.map((x) => (
              <div key={x.run} className={`tk-item ${x.read ? "" : "unread"} ${open === x.run ? "open" : ""} ${x.status === "error" ? "failed" : ""}`} {...bulkRow(bkR, x)}>
                <div className="tk-line">
                <button className="tk-row" onClick={() => toggle(x)} aria-expanded={open === x.run}>
                  {bkR.on ? <BulkCheck on={bkR.has(x)} />
                    : <span className={`tk-dot ${x.status}${(x.waiting ?? 0) > 0 ? " ask" : ""}`}>
                      {x.status === "done" && !x.read && !(x.waiting ?? 0) && <Tick />}</span>}
                  <span className="tk-t"><b data-notr>{noticeText(x, x.title)}</b><em>{x.status === "stopped" ? tr("Đã dừng")
                    : x.status === "running" ? tr("Đang chạy trên máy chủ…") : x.status === "waiting" ? tr("Đang chờ Chrome của bạn kết nối") : isExpired(x) ? tr("Kết quả đã quá cũ, không còn lưu") : x.status === "error"
                      ? <span className="tk-why" data-notr>{tr("Lỗi")}{unfolded(x) ? "" : `: ${failReason(x.error)}`}</span>
                      : ((t) => (t ? <span data-notr>{t}</span> : tr("Xong")))(excerpt(noticeText(x, x.text)))}</em></span>
                  {(x.waiting ?? 0) > 0
                    ? <span className="tk-chip warn">{x.waiting} {tr("chờ duyệt")}</span>
                    : (x.proposals ?? 0) > 0 && <span className="tk-chip">{x.proposals} {tr("đề xuất")}</span>}
                  {x.kind === "action" && <span className="tk-chip">{tr("Đã duyệt")}</span>}
                  <span className="tk-when">{when(x.at).split(" ·")[0]}</span>
                </button>
                {!bkR.on && !unfolded(x) && canRerun(x, all, byId.has(x.task)) && (x.relogin ? <SignIn sm /> : <button type="button" className="btn sm tk-rerun" disabled={rerun === x.run} aria-busy={rerun === x.run} onClick={() => rerunRow(x)} aria-label={`${tr("Chạy lại")}: ${x.title}`} data-tip="Chạy lại">
                  {rerun === x.run ? <Spinner className="art-spin sm" />
                    : <I.Retry size={14} />}<span>{tr("Chạy lại")}</span></button>)}
                </div>
                {unfolded(x) && <ResultBody x={x} task={byId.get(x.task)} say={say}
                  onOpenChat={onOpenChat} onRetry={runNow} reload={load} onStop={stop} />}
              </div>
            ))}</div>
          </section>
        ))}<PageBar pg={pgR} />{more
          && <div className="tk-more"><button className="btn" disabled={moreBusy} onClick={loadMore}>{moreBusy
          ? <Spinner className="art-spin sm" />
          : null}{tr("Xem kết quả cũ hơn")}</button></div>}<BulkBar b={bkR} acts={resActs} noun="kết quả" /></div>
      ))}

      {tab === "approve" && (props === null ? (propsErr
        ? <LoadErr title={tr("Chưa tải được danh sách cần duyệt")} err={propsErr} retry={load} />
        : <div className="empty"><Spinner className="art-spin" /></div>) : !pending.length && !decided.length ? (
        <div className="apps-empty"><I.ShieldCheck size={22} /><b>{tr("Không có gì cần duyệt")}</b><span>{tr("Việc cần bạn đồng ý (tạo skill, gửi tin, mở trang web mới…) Synchro không tự làm mà gửi vào đây. Bạn chỉ việc duyệt.")}</span></div>
      ) : (
        <div className="tk-props">
          {pending.map((p) => <ProposalCard key={p.id} p={p} say={say} onDone={load} />)}
          {!pending.length && <p className="tk-empty-line"><I.Check size={14} />{tr("Đã duyệt hết. Đề xuất mới sẽ hiện ở đây.")}</p>}
          {decided.length > 0 && <><h3 className="tk-day">{tr("Đã xử lý gần đây")}</h3>{decided.map((p) => <ProposalCard key={p.id} p={p} say={say} onDone={load} />)}</>}
        </div>
      ))}

      {tab === "jobs" && (tasks === null ? (tasksErr
        ? <LoadErr title={tr("Chưa tải được danh sách việc tự động")} err={tasksErr} retry={load} />
        : <div className="empty"><Spinner className="art-spin" /></div>) : !tasks.length ? (
        <div className="apps-empty"><I.Clock size={22} /><b>{tr("Chưa có việc tự động nào")}</b><span>{tr("Giao việc ở ô phía trên, Synchro lên kế hoạch để bạn xem lại trước khi tạo.")}</span></div>
      ) : (
        <div className="tk-jobs">{pgJ.items.map((t) => (
          <div key={t.id} className={`tk-job ${isOn(t) || t.relogin ? "" : "off"}`} {...bulkRow(bkJ, t)}>
            <div className="tk-job-h">
              {bkJ.on && <BulkCheck on={bkJ.has(t)} />}
              <span className="tk-t"><b data-notr>{t.title}</b><em>{scheduleText(t.schedule)}{jobState(t)}</em></span>
              <button className={`toggle ${isOn(t) ? "on" : ""}`} role="switch" aria-checked={isOn(t)}
                aria-label="Chạy theo lịch"
                data-tip={isOn(t) ? "Tạm dừng" : "Chạy tiếp theo lịch"} onClick={() => setOn(t)} />
            </div>
            <div className="tk-job-m">
              {t.engine === "code" ? <span className="tk-chip"><I.Code size={12} />Levitate</span> : <span className="tk-chip"><I.Globe size={12} />{tr(BROWSERS.find((b) => b.id === t.browser)?.label ?? "Tự chọn")}</span>}
              <span className="tk-chip" data-notr>{!t.model || t.model === AUTO ? tr(modelName(AUTO)) : modelName(t.model)}</span>
              <span className="tk-chip">{t.runs} {t.runs === 1 ? trc("lần chạy", "một lần") : tr("lần chạy")}</span>
              {t.last && <span className={`tk-chip ${t.last.status === "error" ? "bad" : ""}`}>{t.last.status === "running" ? tr("Đang chạy") : t.last.status === "error" ? tr("Lần gần nhất lỗi") : `${tr("Lần gần nhất")} ${when(t.last.at)}`}</span>}
              {t.pending > 0 && <button type="button" className="tk-chip warn" onClick={() => setTab("approve")}>{t.pending} {tr("chờ duyệt")}</button>}
            </div>
            <p className="tk-job-p" data-notr>{t.prompt.slice(0, 220)}{t.prompt.length > 220 ? "…" : ""}</p>
            {!bkJ.on && <div className="tk-acts">
              {t.last?.status === "running" ? <StopButton run={t.last.run} onStop={stop} />
                : <button className="btn" disabled={sending.has(t.id)} aria-busy={sending.has(t.id)}
                  onClick={() => runNow(t)}>{sending.has(t.id) ? <Spinner className="art-spin sm" />
                    : <I.Play size={14} />}{tr("Chạy ngay")}</button>}
              {t.relogin && <SignIn dark />}
              {t.last?.chat ? <button className="btn" onClick={() => onOpenChat(t.title, "", t.last!.chat)}>
                <I.Chat2 size={16} />{tr("Mở kết quả gần nhất")}
              </button> : null}
              <button className="btn" onClick={() => { setFilter(t.id); setTab("results"); }}><I.Inbox size={16} />{tr("Xem kết quả")}</button>
              <button className="btn ghost" onClick={() => setEdit({ task: t })}><I.Pencil size={16} />{tr("Sửa")}</button>
              <button className="icon-btn" aria-label="Xóa việc tự động" data-tip="Xóa việc tự động" onClick={() => del(t)}><I.Trash size={16} /></button>
            </div>}
          </div>
        ))}<PageBar pg={pgJ} /><BulkBar b={bkJ} acts={jobActs} noun="việc" /></div>
      ))}
      {edit && <TaskEditor init={edit === "new" ? null : edit.task ?? null} plan={edit === "new" ? null : edit.plan ?? null} say={say} onClose={() => setEdit(null)}
        onSaved={(_t, ran) => { setEdit(null); load(); setTab(ran ? "results" : edit !== "new" && edit.task ? tab : "jobs"); }} />}
    </div></div>
  );
}
