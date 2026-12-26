"use client";
// Khung bên của đoạn chat mở từ thanh công cụ: "Danh sách việc" (việc của đoạn chat này, rồi mọi nhóm Orchestra và
// đoạn chat khác đang chạy của tài khoản) và "Tệp trong đoạn chat" (Synchro tạo, bạn đã gửi). Hẹp hơn khung xem
// trước vì chỉ là danh sách; nạp chậm cùng CSS riêng khi mở lần đầu.
import "./styles/sessionpanel.css";
import { useEffect, useRef } from "react";
import * as I from "./icons";
import { tf, tr, trc } from "./i18n";
import { isDeck } from "./artifactui";
import { useChatStore } from "./chatstore.client";
import { codeSpaceName } from "./spacename";
import { FILE_KIND, fileKind } from "./fileicon";
import { fileLabel, type Product } from "./filepreview";
import { OrchestraCard } from "./orchestra";
import { useOrchFlows, type OrchFlow } from "./orchflows";
import { maxW } from "./breakpoints";
import type { Chat } from "./store";
import { doing, PlanCard, WorkStatus, stepsOf } from "./worklog";
import { ART_LABEL } from "../shared/artifacts";
import { PHASE_LABEL } from "../shared/orchestra";

export type SessionKind = "tasks" | "files";
type Props = {
  kind: SessionKind; chat: Chat; products: Product[]; onClose: () => void;
  /** Mở nơi một việc đang chạy: "<mã đoạn chat>", "code:<phiên>", "autopilot:<việc>". */
  openWhere: (where: string) => void;
  /** Xem và tải tệp đã gửi (ui/filemenu.tsx). */
  showFile: (name: string, fid?: string) => void;
};

export function SessionPanel(p: Props) {
  const title = p.kind === "tasks" ? tr("Danh sách việc") : tr("Tệp trong đoạn chat");
  // Điện thoại: khung phủ kín màn hình, tiêu điểm vào khung thay vì ở lại nút nằm bên dưới nó. Chờ menu Tùy chọn đóng
  // xong (menu trả tiêu điểm về nút của nó).
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!window.matchMedia(maxW("drawer")).matches) return;
    const t = setTimeout(() => ref.current?.focus({ preventScroll: true }), 160);
    return () => clearTimeout(t);
  }, [p.kind]);
  useEffect(() => coverPage(ref.current!), []);
  const close = () => {
    p.onClose();
    if (!window.matchMedia(maxW("drawer")).matches) return;
    // Trả tiêu điểm về nút đã mở khung (hàng trên hẹp thì nó nằm trong menu Tùy chọn), sau khi trang bên dưới mở lại.
    setTimeout(() => {
      const at = ["more", p.kind === "tasks" ? "tasks" : "chat-files"]
        .map((id) => document.querySelector<HTMLElement>(`.workbar [data-wb="${id}"]`));
      (at[1]?.getClientRects().length ? at[1] : at[0])?.focus({ preventScroll: true });
    }, 60);
  };
  // Esc đóng khung phủ kín màn hình; hộp thoại, menu mở bên trên thì tự nhận Esc trước.
  const onKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    if (!window.matchMedia(maxW("drawer")).matches) return;
    e.preventDefault();
    close();
  };
  return (
    <aside ref={ref} tabIndex={-1} className="art-panel ses-panel" aria-label={title} data-notr onKeyDown={onKey}>
      <header className="ses-head">
        <b>{title}</b>
        <button type="button" className="icon-btn" onClick={close} aria-label={tr("Đóng")} data-tip={tr("Đóng")}>
          <I.X size={16} />
        </button>
      </header>
      <div className="ses-body">
        {p.kind === "tasks" ? <Tasks {...p} /> : <Files {...p} />}
      </div>
    </aside>
  );
}

/**
 * Khung phủ kín màn hình: phần trang bên dưới ngừng nhận tiêu điểm (Tab, trình đọc màn hình) cho tới khi khung đóng
 * hoặc cửa sổ rộng ra. Chừa thông báo và hộp thoại, chúng nằm trên khung; thanh bên tự khóa khi đóng (ui/home.tsx).
 */
function coverPage(panel: HTMLElement) {
  const mq = window.matchMedia(maxW("drawer"));
  let off: HTMLElement[] = [];
  const sync = () => {
    for (const e of off) e.inert = false;
    off = [];
    if (!mq.matches) return;
    for (let n = panel; n.parentElement && n !== document.body; n = n.parentElement) {
      for (const s of Array.from(n.parentElement.children)) {
        if (s === n || !(s instanceof HTMLElement) || s.inert) continue;
        if (s.matches(".sidebar,.toast,.overlay,[role=status],[aria-live]")) continue;
        s.inert = true;
        off.push(s);
      }
    }
  };
  sync();
  mq.addEventListener("change", sync);
  return () => {
    mq.removeEventListener("change", sync);
    for (const e of off) e.inert = false;
  };
}

const Empty = ({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) => (
  <div className="ses-empty">{icon}<b>{title}</b><p>{text}</p></div>
);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="ses-sec" aria-label={title}><h2>{title}</h2>{children}</section>
);

function Tasks({ chat, openWhere }: Props) {
  const flows = useOrchFlows();
  const running = useChatStore((s) => s.running), chats = useChatStore((s) => s.chats);
  const me = String(chat.id), tail = chat.msgs.at(-1);
  // Lượt đang trả lời đứng trước; không có thì lượt gần nhất từng chia việc hay lập danh sách.
  const busy = tail?.role === "ai" && !tail.done;
  const turn = busy ? tail : [...chat.msgs].reverse().find((m) => m.role === "ai" && (m.orch || m.plan?.length));
  const away = (f: OrchFlow) => f.chat !== me;
  const active = flows.active.filter(away), recent = flows.recent.filter(away).slice(0, 8);
  const inFlow = new Set(active.map((f) => f.chat));
  const others = chats.filter((c) => running.has(c.id) && c.id !== chat.id && !inFlow.has(String(c.id)));
  if (!turn && !active.length && !others.length && !recent.length) {
    return <Empty icon={<I.ListChecks size={22} />} title={tr("Chưa có việc nào")}
      text={tr("Khi Synchro chia một yêu cầu thành nhiều bước, tiến độ của từng bước hiện ở đây.")} />;
  }
  return <>
    {turn && (
      <Section title={tr("Đoạn chat này")}>
        {turn.orch && <OrchestraCard s={turn.orch} live={!!busy} />}
        {turn.plan?.length ? <PlanCard plan={turn.plan} live={!!busy} /> : null}
        {busy && <WorkStatus label={doing(turn)} since={turn.time} steps={stepsOf(turn.parts)}
          tokens={turn.tok} />}
      </Section>
    )}
    {active.length + others.length > 0 && (
      <Section title={tr("Đang chạy nơi khác")}>
        {active.map((f) => <Flow key={f.id} f={f} live open={openWhere} />)}
        {others.map((c) => (
          <button key={c.id} type="button" className="ses-row" onClick={() => openWhere(String(c.id))}>
            <span className="ses-dot run" aria-hidden="true" />
            <span className="ses-t"><b>{c.title}</b><span>{tr("Đang trả lời")}</span></span>
          </button>
        ))}
      </Section>
    )}
    {recent.length > 0 && (
      <Section title={trc("Vừa xong", "việc")}>
        {recent.map((f) => <Flow key={f.id} f={f} open={openWhere} />)}
      </Section>
    )}
  </>;
}

const placeOf = (chat: string) => (chat.startsWith("code:") ? codeSpaceName() : chat.startsWith("autopilot:")
  ? "Autopilot" : trc("Đoạn chat", "nơi chạy"));

function Flow({ f, live, open }: { f: OrchFlow; live?: boolean; open: (where: string) => void }) {
  const done = f.dots.filter((d) => d === "done").length;
  const dot = f.phase === "failed" ? "fail" : f.phase === "approval" ? "hold" : live ? "run" : "";
  return (
    <button type="button" className="ses-row" data-flow={f.id} onClick={() => open(f.chat)}>
      <span className={`ses-dot ${dot}`} aria-hidden="true" />
      <span className="ses-t">
        <b>{f.title || tr("Việc của nhóm")}</b>
        <span>{placeOf(f.chat)} · {tr(PHASE_LABEL[f.phase])}
          {f.dots.length > 0 && ` · ${tf("{done}/{total} việc", { done, total: f.dots.length })}`}</span>
      </span>
    </button>
  );
}

function Files({ chat, products, showFile }: Props) {
  // Cùng một tệp gửi lại nhiều lần chỉ hiện một dòng (mã tệp trên máy chủ; tin cũ không có mã thì theo tên).
  const sent = new Map<string, { name: string; fid?: string }>();
  for (const m of chat.msgs) {
    for (const name of m.files ?? []) sent.set(m.fids?.[name] ?? name, { name, fid: m.fids?.[name] });
  }
  if (!products.length && !sent.size) {
    return <Empty icon={<I.Folder size={22} />} title={tr("Đoạn chat chưa có tệp")}
      text={tr("Tệp bạn gửi và tệp Synchro tạo trong đoạn chat này sẽ hiện ở đây.")} />;
  }
  return <>
    {products.length > 0 && (
      <Section title={tr("Synchro đã tạo")}>
        {[...products].reverse().map((p) => {
          const deck = !!p.type && isDeck({ type: p.type, content: p.content ?? "" });
          const kind = p.file ? fileLabel(p.file) : tr(deck ? "Bản trình bày" : ART_LABEL[p.type!]);
          return <Row key={p.key} name={p.title} ext={p.file?.name} sub={kind} open={p.open}
            href={p.file && `/api/outputs/${p.file.id}`} />;
        })}
      </Section>
    )}
    {sent.size > 0 && (
      <Section title={tr("Bạn đã gửi")}>
        {[...sent.entries()].reverse().map(([k, f]) => (
          <Row key={k} name={f.name} ext={f.name} sub={tr(FILE_KIND[fileKind(f.name).ext] ?? "Tệp")}
            open={() => showFile(f.name, f.fid)}
            href={f.fid && `/api/files/mine?download=${encodeURIComponent(f.fid)}`} />
        ))}
      </Section>
    )}
  </>;
}

/** Một tệp: bấm cả dòng để xem, nút cuối dòng để tải về (artifact tải từ khung xem của nó). ext: tên có đuôi tệp. */
function Row({ name, ext, sub, open, href }: {
  name: string; ext?: string; sub: string; open: () => void; href?: string;
}) {
  const k = ext ? fileKind(ext) : null;
  return (
    <div className="ses-file">
      <button type="button" className="ses-row" onClick={open} title={name}>
        {k ? <span className="out-badge sm" style={{ background: k.color }} aria-hidden="true">{k.label}</span>
          : <span className="ses-art" aria-hidden="true"><I.Shapes size={16} /></span>}
        <span className="ses-t"><b>{name}</b><span>{sub}</span></span>
      </button>
      {href && (
        <a className="icon-btn" href={href} download={name} aria-label={`${tr("Tải về")} ${name}`}
          data-tip={tr("Tải về")}>
          <I.Download size={16} />
        </a>
      )}
    </div>
  );
}
