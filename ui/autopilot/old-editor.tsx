"use client";
// Tạo và sửa việc của Autopilot: ô giao việc và form đầy đủ.
import { useEffect, useState } from "react";
import { allowsModel, codeViewOnly } from "../../shared/catalog";
import { maxW } from "../breakpoints";
import { keepDraft, readDraft, useTextDraft } from "../formdraft";
import { getLang, tr, trc } from "../i18n";
import * as I from "../icons";
import { Dropdown } from "../listbox";
import { AUTO, modelName, useModels } from "../models";
import { Spinner } from "../spinner";
import { useApp, usePref } from "../store";
import { TimePick } from "../timepick";
import { resendVerify } from "../verify";
import { api } from "./api";
import { trs } from "./state";
import { DAYS, dayStr, formZone, KINDS, kindOf, tomorrow, tz, ZONES, type Kind } from "./time";
import type { BrowserPref, Engine, Plan, Task } from "./types";

// Việc mẫu: người dùng bấm để điền ô giao việc rồi sửa cho đúng ý mình.
const EXAMPLES = [
  { label: "Giá cổ phiếu mỗi sáng", text: "Thứ Hai đến thứ Sáu lúc 8h30 sáng, tra giá cổ phiếu FPT và VNM (giá đóng cửa hôm trước, khối lượng, tin mới), phân tích xu hướng và đưa ra gợi ý giao dịch kèm lý do và rủi ro" },
  { label: "Repo GitHub hay → skill", text: "Mỗi ngày lúc 7h sáng, lên GitHub tìm những repo mới có ý tưởng hay, tốt, đột phá ở mọi lĩnh vực, phân tích từng repo và chuyển repo đáng giá nhất thành skill (hỏi tôi trước khi tạo skill)" },
  { label: "Bản tin AI buổi sáng", text: "Mỗi ngày 7h sáng tóm tắt 5 tin công nghệ và AI quan trọng nhất trong 24 giờ qua, mỗi tin một đoạn ngắn kèm nguồn" },
  { label: "Theo dõi giá sản phẩm", text: "Mỗi 6 giờ kiểm tra giá iPhone 17 Pro 256GB ở các nhà bán lẻ lớn tại Việt Nam, so với lần trước và báo rõ nơi nào đang rẻ nhất" },
] as const;
export const BROWSERS: { id: BrowserPref; label: string; hint: string }[] = [
  { id: "auto", label: "Tự chọn", hint: "Trình duyệt của Synchro trên máy chủ (chạy được cả khi máy bạn tắt); Chrome của bạn khi cần tài khoản bạn đã đăng nhập và Chrome đang mở." },
  { id: "synchro", label: "Trình duyệt của Synchro", hint: "Luôn chạy trên máy chủ, không đụng tới Chrome của bạn." },
  { id: "user", label: "Chrome của bạn", hint: "Dùng tài khoản bạn đã đăng nhập. Đến giờ mà Chrome đang tắt thì chờ bạn mở lại (tối đa 12 giờ) rồi mới chạy." },
];
// Cách làm: lượt chat đủ công cụ, hay Synchro Code trong workspace riêng của việc (repo, lệnh, pull request).
const ENGINES: { id: Engine; label: string; hint: string }[] = [
  { id: "chat", label: "Tra cứu & xử lý", hint: "Tìm web, trình duyệt, Chrome của bạn, connector, skill, chạy code. Hợp với báo cáo, phân tích, theo dõi, soạn nội dung." },
  { id: "code", label: "Levitate", hint: "Làm trong workspace riêng, giữ lại giữa các lần chạy: sửa tệp, chạy lệnh, git, mở pull request trên repo của bạn." },
];
export function ModelPick({ value, onChange }: { value: string; onChange: (k: string) => void }) {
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
export function Composer({ onPlan, onManual, say }: { onPlan: (p: Plan) => void; onManual: () => void; say: (m: string) => void }) {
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
