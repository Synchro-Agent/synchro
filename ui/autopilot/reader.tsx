"use client";
import "../styles/autopilot-job.css";
// Khung bên phải của Autopilot: chọn đúng khung cho thứ đang mở (việc, việc mới, mục cần quyết, lần đang chạy hay
// chưa xong).
import { useEffect, useRef, useState } from "react";
import { canRunAgain } from "../../shared/taskerr";
import { tf, tr } from "../i18n";
import { useApp } from "../store";
import { api } from "./api";
import { whenAt } from "./clock";
import { useRuns } from "./history";
import { JobPane } from "./job";
import type { MarkState } from "./marks";
import { JobMenu, RunMenu } from "./menus";
import { LoginPane, ProposalPane, WaitPane } from "./need";
import { NewPane } from "./new";
import { Pane } from "./pane";
import { Ask, Asks, Fold, type Go } from "./parts";
import { RunPane } from "./run";
import type { Act, Item, Need, ReadData, Sel, Task } from "./types";

export type ReaderProps = { sel: NonNullable<Sel>; data: ReadData; act: Act; onSel: (s: Sel) => void };
type Shown = Omit<ReaderProps, "sel"> & { go: Go; onClose: () => void };

const waits = (t?: Task): t is Task & { wait_since: number } => !!t?.wait_since;
const needMark = (n: Need): MarkState => (n.kind === "chrome" ? "wait" : n.kind === "error" ? "error" : "ask");

/** Lịch sử của một việc, tải lại khi có lần chạy mới hay lần đang chạy vừa xong. */
const useTaskRuns = (t?: Task, limit?: number) => (
  useRuns(t?.id ?? "", t ? `${t.runs} ${t.last?.run} ${t.last?.status}` : "", limit));
const FEW = 30, MOST = 100;

/** Việc cần Chrome của người dùng mà Chrome chưa kết nối. Chưa hỏi được thì không nhắc gì. */
function useNoChrome(t: Task) {
  const [off, setOff] = useState(false), needs = t.browser === "user" && t.engine === "chat";
  useEffect(() => {
    if (!needs) { setOff(false); return; }
    let stop = false;
    api<{ allowed: boolean; connected: boolean }>("GET", "/api/browser/ext").then((j) => {
      if (!stop) setOff(j.allowed && !j.connected);
    }).catch((e) => console.warn("[autopilot] chưa biết Chrome có kết nối không", e));
    return () => { stop = true; };
  }, [needs, t.wait_since]);
  return off;
}

function JobView({ t, part, data, act, go, onSel, onClose }: Shown & { t: Task; part?: "model" }) {
  const [limit, setLimit] = useState(FEW), runs = useTaskRuns(t, limit), noChrome = useNoChrome(t), { openSettings } = useApp();
  const mine = data.needs.filter((n) => n.p?.task === t.id || n.task?.id === t.id
    || !!n.tasks?.some((x) => x.id === t.id));
  const past = data.proposals.filter((p) => p.task === t.id && ["done", "rejected"].includes(p.status));
  const ask = mine.length ? mine.map((n) => <Ask key={n.id} st={needMark(n)} title={n.kind === "error" ? tr("Lần chạy gần nhất chưa xong") : n.title}
    label={tr("Xem")} sub={n.kind === "chrome" ? undefined : n.kind === "error" ? n.line : tf("Chờ bạn từ {t}", { t: whenAt(n.at) })} onGo={() => onSel({ k: "need", id: n.id })} />)
    : noChrome && <Ask st="wait" title={tr("Cần Chrome của bạn, lúc này chưa kết nối")} label={tr("Cài đặt Chrome")}
      onGo={() => openSettings?.("Extension")} />;
  return <JobPane t={t} runs={runs} ask={ask} part={part} sending={data.sending.has(t.id)} say={act.say}
    onRun={() => void act.run(t)} onStop={act.stop} onFlip={() => void act.flip(t)} onSaved={act.reload}
    onOpen={(r) => (r.chat ? act.openChat({ run: r.run, task: t.id, title: t.title, at: r.at, read: !!r.read,
      status: r.status ?? "done", text: "", chat: r.chat }) : go.run(r.run, r.at))}
    onMore={limit < MOST && (runs?.length ?? 0) >= limit ? () => setLimit(MOST) : undefined}
    decided={past.length > 0 && <Fold label={tr("Bạn đã quyết")} n={past.length}>
      <Asks asks={past.slice(0, MOST)} go={go} /></Fold>} onClose={onClose} menu={<JobMenu t={t} act={act} />} />;
}

function RunView({ x, need, pos, data, act, go, onClose }: Shown & { x: Item; need?: Need; pos?: React.ReactNode }) {
  const task = data.tasks.find((t) => t.id === x.task), runs = useTaskRuns(task);
  const menu = <RunMenu x={x} act={act} />;
  // Bỏ qua một lần chưa xong là đã xem nó: đánh dấu đã đọc thì nó rời "Cần bạn".
  const skip = need && (async () => { if (await act.read([x.run])) act.settled(need.id); });
  return <RunPane x={x} task={task} runs={runs} asks={data.proposals.filter((p) => p.run === x.run)} say={act.say}
    go={go} reload={act.reload} menu={menu} pos={pos} onClose={onClose} onRetry={act.run} onStop={act.stop}
    onSkip={skip} again={!!task && canRunAgain(x)} onChat={(art) => act.openChat(x, art)} />;
}

function NeedView({ id, need: cur, ...p }: Shown & { id: string; need?: Need }) {
  // Vừa bấm chạy lại thì danh sách mới về trước khi lượt mới mở ra: giữ nguyên nội dung cũ tới lúc đó.
  const held = useRef(cur);
  if (cur) held.current = cur;
  const old = held.current, need = cur ?? (old?.task && p.data.sending.has(old.task.id) ? old : undefined);
  const { data, act, go, onClose } = p, i = data.needs.findIndex((n) => n.id === id);
  const pos = i >= 0 && data.needs.length > 1 && <span className="au-pos au-num">
    {tf("{i} trên {n}", { i: i + 1, n: data.needs.length })}</span>;
  const common = { say: act.say, go, pos, onClose, onDone: (run?: string) => act.settled(id, run), 
    onFail: () => void act.reload() };
  // Đã quyết thì mục rời danh sách "Cần bạn" nhưng nội dung và kết quả vẫn mở ra xem được.
  const prop = need?.p ?? data.proposals.find((x) => x.id === id);
  if (prop) return <ProposalPane {...common} p={prop} task={data.tasks.find((t) => t.id === prop.task)} />;
  if (need?.kind === "login") return <LoginPane {...common} name={need.plan ?? ""} tasks={need.tasks ?? []} />;
  if (need && waits(need.task)) return <WaitPane {...common} t={need.task} />;
  if (need?.item) return <RunView {...p} x={need.item} need={need} pos={pos} />;
  return <Pane onClose={onClose} title={tr("Mục này đã xử lý xong")} />;
}

export function Reader({ sel, data, act, onSel }: ReaderProps) {
  const go: Go = {
    job: (id, part) => onSel({ k: "job", id, ...(part ? { part } : {}) }),
    run: (id, at) => onSel({ k: "run", id, ...(at ? { at } : {}) }), need: (id) => onSel({ k: "need", id }),
  };
  const p = { data, act, onSel, go, onClose: () => onSel(null) };
  if (sel.k === "new") return <NewPane say={act.say} onMade={act.made} onClose={p.onClose} />;
  if (sel.k === "need") return <NeedView {...p} id={sel.id} need={data.needs.find((n) => n.id === sel.id)} />;
  if (sel.k === "job") {
    const t = data.tasks.find((x) => x.id === sel.id);
    return t ? <JobView {...p} t={t} part={sel.part} /> : <Pane onClose={p.onClose} title={tr("Việc này không còn")}
      meta={tr("Việc có thể đã bị xóa ở máy khác.")} />;
  }
  if (data.run) return <RunView {...p} x={data.run} />;
  if (data.again) {
    return <Pane onClose={p.onClose} title={tr("Chưa tải được lần chạy này")}
      foot={<button type="button" className="btn dark" onClick={data.again}>{tr("Thử lại")}</button>} />;
  }
  return data.run === null ? <Pane onClose={p.onClose} title={tr("Lần chạy này không còn")}
    meta={tr("Việc của nó có thể đã bị xóa. Đoạn chat kết quả vẫn ở danh sách đoạn chat.")} />
    : <Pane onClose={p.onClose} title=""><div className="au-sk" aria-busy><i /><i /><i /></div></Pane>;
}
