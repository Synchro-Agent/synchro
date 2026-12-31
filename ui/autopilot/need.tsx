"use client";
// Việc cần người dùng quyết: đề xuất bốn loại, việc đang chờ Chrome, gói phải đăng nhập lại.
import { useState, type ReactNode } from "react";
import { tf, tr, trc, trKey } from "../i18n";
import * as I from "../icons";
import { Markdown } from "../md";
import { AUTO, modelName } from "../models";
import { useIsAdmin, type Scope } from "../skillsui";
import { Spinner } from "../spinner";
import { useApp } from "../store";
import { api } from "./api";
import { dur, hm, whenAt } from "./clock";
import { askTitle, HeldBody, heldState, heldWords } from "./held";
import { Pane } from "./pane";
import { Facts, JobLink, Send, type Go } from "./parts";
import { SignIn } from "./state";
import { scheduleText } from "./time";
import type { Proposal, Task } from "./types";
import type { HeldCall } from "../../shared/sendcard";

type Common = {
  say: (m: string) => void; go: Go;
  /** Vị trí trong danh sách cần quyết ("1 trên 5"). */
  pos?: ReactNode; onClose?: () => void;
  /** Đã xử lý xong mục này. run: lượt vừa bắt đầu vì quyết định đó, nên mở nó thay vì mục kế. */
  onDone: (run?: string) => void;
  /** Chưa làm được (mất mạng, SKILL.md sai, thiết bị khác vừa quyết): ở lại mục này để không mất phần đang sửa, chỉ
   *  tải lại cho đúng với máy chủ. */
  onFail: () => void;
};

// Vừa quyết xong thì mục kế mở ra đúng chỗ con trỏ đang đứng: trong khoảng này không nhận quyết định nào nữa, bấm đúp
// không duyệt nhầm mục tiếp theo.
const CALM_MS = 400;
let calmUntil = 0;
const calm = () => performance.now() < calmUntil;
const settled = () => { calmUntil = performance.now() + CALM_MS; };

type Payload = {
  description?: string; skill_md?: string; files?: { path: string }[]; instructions?: string; source?: string;
  host?: string; url?: string; connector?: string; tool?: string; input?: Record<string, unknown>;
  run?: string; act?: boolean;
};
const YES = { skill: "Tạo skill", action: "Cho phép làm", site: "Cho phép trang này" };
const TOLD = {
  skill: "Đã tạo skill", action: "Đã cho phép, Synchro đang làm", site: "Đã cho phép trang này",
};
const CONS = {
  action: "Chỉ làm đúng lần này, đúng như dưới đây.",
  site: "Đồng ý thì mọi việc của bạn mở được trang này từ lần chạy tới.",
  // Bấm hay gõ trên trang có thể chính là gửi: nói thẳng là không tách được.
  act: "Đồng ý thì riêng việc này bấm và gõ được trên trang này từ lần chạy tới.",
  acts: "Synchro không phân biệt được nút nào là nút gửi, nên đồng ý cũng là cho việc này gửi và đăng ở đây.",
  unsure: "Mở ứng dụng nhận xem đã có chưa rồi hãy bấm lại, để không gửi hai lần.",
};
const STATE: Record<Proposal["status"], string> = {
  pending: "", running: "Synchro đang làm", done: "Đã duyệt", rejected: "Đã bỏ qua",
  failed: "Đã cho phép nhưng công cụ báo lỗi", unsure: "Không rõ đã làm xong chưa",
};
const bare = (url = "") => url.replace(/^https?:\/\//, "");

function Fold({ label, value, mono, onEdit }: {
  label: string; value: string; mono?: boolean; onEdit?: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return <section className={`auj-trust${open ? " open" : ""}`}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><I.Pencil size={16} />
      <span className="auj-tt">{label}</span><I.Chevron size={14} /></button>
    {open && <textarea className={`field auj-src${mono ? " mono" : ""}`} rows={mono ? 12 : 6} spellCheck={!mono}
      aria-label={label} value={value} readOnly={!onEdit} data-notr onChange={(e) => onEdit?.(e.target.value)} />}
  </section>;
}

/** Một đề xuất. Đang chờ thì có hai nút; đã quyết thì chỉ còn nội dung và kết quả. */
export function ProposalPane({ p, task, say, go, pos, onClose, onDone, onFail }: Common
  & { p: Proposal; task?: Task }) {
  const pl = p.payload as Payload, admin = useIsAdmin();
  const text = (p.kind === "skill" ? pl.skill_md : pl.instructions) ?? "";
  const [draft, setDraft] = useState(text), [scope, setScope] = useState<Scope>("me");
  const [busy, setBusy] = useState<"" | "approve" | "reject">("");
  // Lời gọi bị khóa gửi giữ lại: chữ của nút, và bản người dùng đang sửa (null: chưa sửa gì).
  const held = p.kind === "tool" ? p.payload as HeldCall : null, word = held && heldWords(held);
  const [input, setInput] = useState<Record<string, unknown> | null>(null), [editing, setEditing] = useState(false);
  const open = ["pending", "failed", "unsure"].includes(p.status), again = p.status === "failed" || !!p.result;
  const decide = async (decision: "approve" | "reject") => {
    if (busy || calm()) return;
    setBusy(decision);
    const edits = p.kind === "skill" ? { skill_md: draft, ...(scope === "org" ? { scope } : {}) }
      : p.kind === "action" ? { instructions: draft } : held && input ? { input } : undefined;
    try {
      const { proposal, run } = await api<{ proposal: Proposal; run?: string }>("POST", "/api/autopilot/proposals",
        { id: p.id, decision, edits, seen: p.decidedAt });
      settled();
      if (held && !["done", "rejected"].includes(proposal.status)) {
        // Chưa đi, không rõ, hay nội dung vừa đổi: ở lại đúng mục này với bản máy chủ vừa ghi.
        say(proposal.status === "pending" ? tr(proposal.result ?? "") : heldState(proposal));
        setInput(null); setEditing(false); setBusy("");
        onFail();
        return;
      }
      if (proposal.status === "failed") {
        say(tf("Đã cho phép nhưng công cụ báo lỗi: {error}", { error: tr((proposal.result ?? "").slice(0, 160)) }));
        setBusy("");
        onFail();
        return;
      }
      if (!run) say(held ? heldState(proposal) : tr(decision === "reject" ? "Đã bỏ qua"
        : TOLD[p.kind as keyof typeof TOLD]));
      onDone(run);
    } catch (e) { say(tr((e as Error).message)); setBusy(""); onFail(); }
  };
  const result = p.result && (p.status !== "pending" || held || p.result.startsWith("Lỗi:")) ? trKey(p.result) : "";
  const asked = tf(p.kind === "skill" ? "đề xuất lúc {t}" : "xin phép lúc {t}", { t: whenAt(p.at) });
  const rows: [string, ReactNode][] = p.kind === "skill" ? [
    ...(pl.source ? [[trc("Nguồn", "autopilot"), <a key="s" className="auj-lk" href={pl.source} target="_blank"
      rel="noopener noreferrer"
      data-notr>{bare(pl.source)}</a>] as [string, ReactNode]] : []),
    ...(pl.files?.length ? [[tr("Tệp kèm theo"), <span key="f" data-notr>
      {pl.files.map((f) => f.path).join(", ")}</span>] as [string, ReactNode]] : []),
    ...(admin && open ? [[tr("Ai dùng được"), <div key="w" className="auj-chs" role="radiogroup"
      aria-label={tr("Ai dùng được")}>
      {([["me", tr("Chỉ mình tôi")], ["org", trc("Mọi người", "autopilot")]] as const).map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={scope === k} className={scope === k ? "on" : ""}
          disabled={!!busy} onClick={() => setScope(k)}>{l}</button>))}</div>] as [string, ReactNode]] : []),
  ] : p.kind === "site" ? [[trc("Trang web", "autopilot"), <span key="u" data-notr>{bare(pl.url || pl.host)}</span>]]
    : [];
  return <Pane onClose={onClose} acts={pos} title={askTitle(p)}
    over={p.taskTitle ? <><JobLink task={task} title={p.taskTitle} go={go} />
      <span className="when">, {asked}</span></> : asked}
    foot={open ? <>
      <button type="button" className="btn dark" disabled={!!busy || ((p.kind === "skill" || p.kind === "action")
        && !draft.trim())} aria-busy={busy === "approve"} onClick={() => void decide("approve")}>
        {busy === "approve" ? <Spinner className="art-spin sm" /> : again && !held && <I.Retry size={16} />}
        {word ? p.status === "pending" ? word.yes : word.again
          : tr(again ? "Thử lại" : YES[p.kind as keyof typeof YES])}</button>
      {held && held.via !== "git" && <button type="button" className="btn" disabled={!!busy}
        onClick={() => { setEditing(!editing); if (editing) setInput(null); }}>
        {editing ? trc("Bỏ sửa", "autopilot") : trc("Sửa", "autopilot")}</button>}
      <button type="button" className="btn" disabled={!!busy} aria-busy={busy === "reject"}
        onClick={() => void decide("reject")}>{busy === "reject" && <Spinner className="art-spin sm" />}
        {held ? trc("Bỏ", "autopilot") : tr("Bỏ qua")}</button>
    </> : undefined}>
    {p.status !== "pending" && <p className={`auj-note${open ? " bad" : ""}`}>
      {p.status === "running" && <Spinner className="art-spin sm" />}{held ? heldState(p) : tr(STATE[p.status])}</p>}
    {p.status === "unsure" && <p className="auj-cons">{tr(CONS.unsure)}</p>}
    {result && <p className={`auj-cons${open ? " bad" : ""}`} data-notr>{result.slice(0, 600)}</p>}
    {p.kind === "skill" ? pl.description && (p.summary === pl.description || !p.summary?.startsWith(pl.description))
      && <p className="auj-cons" data-notr>{pl.description}</p>
      : open && !held && <p className="auj-cons">{tr(p.kind === "site" ? pl.act ? CONS.act : CONS.site : CONS.action)}
        {pl.act && <>{" "}{tr(CONS.acts)}</>}</p>}
    {(p.kind === "action" || (p.kind === "skill" && p.summary !== pl.description)) && p.summary
      && <article className="mdx auj-md auj-box"><Markdown text={p.summary} say={say} /></article>}
    {held ? <HeldBody call={held} input={input ?? pl.input ?? {}} onEdit={editing && open ? setInput : undefined} />
      : <Facts rows={rows} />}
    {p.kind === "skill" && <Fold mono value={draft}
      label={open ? tr("Xem và sửa SKILL.md") : trc("Xem SKILL.md", "autopilot")}
      onEdit={open ? setDraft : undefined} />}
    {p.kind === "action" && <Fold label={tr(open ? "Xem và sửa việc Synchro sẽ làm" : "Xem việc Synchro đã nhận")}
      value={draft} onEdit={open ? setDraft : undefined} />}
  </Pane>;
}

/** Đến giờ mà Chrome của người dùng đang tắt. */
const WAIT_MS = 12 * 3600_000;
export function WaitPane({ t, say, go, pos, onClose, onDone, onFail }: Common & { t: Task & { wait_since: number } }) {
  const { openSettings } = useApp(), waited = Date.now() - t.wait_since;
  const act = async (body: { without: "chrome" } | { skip: true }) => {
    if (calm()) return;
    try {
      const { run } = await api<{ run?: string }>("POST", `/api/tasks/${t.id}/run`, body);
      settled();
      onDone(run);
    } catch (e) { say(tr((e as Error).message)); onFail(); }
  };
  return <Pane onClose={onClose} over={<JobLink task={t} title={t.title} go={go} />} title={tr("Chờ Chrome của bạn")}
    acts={pos} meta={tf("Đến giờ lúc {t} nhưng Chrome của bạn đang tắt", { t: whenAt(t.wait_since) })}
    foot={<>
      <Send dark label={tr("Chạy luôn, không cần Chrome")} onSend={() => act({ without: "chrome" })} />
      <Send label={tr("Bỏ lần này")} onSend={() => act({ skip: true })} />
      <span className="au-gap" />
      <button type="button" className="btn ghost" onClick={() => openSettings?.("Extension")}>
        {tr("Cài đặt Chrome")}</button>
    </>}>
    <p className="auj-cons">
      {tr("Mở Chrome có cài tiện ích Synchro, việc này tự chạy ngay. Bạn không phải bấm gì thêm.")}</p>
    <section className="auj-wait"><div aria-hidden>
      <i style={{ transform: `scaleX(${Math.min(1, waited / WAIT_MS)})` }} /></div>
      <p><span>{tf("Đã chờ {t}", { t: dur(waited) })}</span><span>
        {tf("{t} thì chạy bằng trình duyệt của Synchro", { t: hm(t.wait_since + WAIT_MS) })}</span></p></section>
  </Pane>;
}

const ON_ITS_OWN = {
  one: "Đăng nhập lại là việc này tự chạy tiếp theo lịch. Hoặc đổi sang Tự động để Synchro dùng gói khác của bạn.",
  many: "Đăng nhập lại là các việc này tự chạy tiếp theo lịch. Hoặc đổi sang Tự động để Synchro dùng gói khác của bạn.",
};
/** Một gói phải đăng nhập lại; mọi việc ghim model của gói đó đang tạm dừng. */
export function LoginPane({ name, tasks, say, go, pos, onClose, onDone, onFail }: Common
  & { name: string; tasks: Task[] }) {
  const one = tasks.length === 1 ? tasks[0] : null;
  const auto = async () => {
    if (calm()) return;
    try {
      for (const t of tasks) await api("PATCH", `/api/tasks/${t.id}`, { model: AUTO });
      settled(); say(tr("Đã đổi sang Tự động"));
      onDone();
    } catch (e) { say(tr((e as Error).message)); onFail(); }
  };
  return <Pane onClose={onClose} acts={pos} title={tf("Gói {name} cần đăng nhập lại", { name })}
    over={one && <JobLink task={one} title={one.title} go={go} />}
    meta={tr("Hãng đã từ chối phiên đăng nhập hai lần liền")}
    foot={<><SignIn dark /><Send label={tr("Đổi sang Tự động")} onSend={auto} /></>}>
    <p className="auj-cons">{tr(one ? ON_ITS_OWN.one : ON_ITS_OWN.many)}
    </p>
    {one ? <Facts rows={[[trc("Khi nào", "autopilot"), <span key="w" data-notr>{scheduleText(one.schedule)}</span>],
      ["Model", <span key="m" data-notr>{modelName(one.model ?? AUTO)}</span>]]} />
      : <Facts rows={tasks.map((t) => [scheduleText(t.schedule),
        <JobLink key={t.id} task={t} title={t.title} go={go} />])} />}
  </Pane>;
}
