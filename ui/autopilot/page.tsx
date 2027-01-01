"use client";
import "../styles/autopilot.css";
// Autopilot: việc Synchro tự làm khi người dùng đi vắng, chạy trên máy chủ theo lịch hay chạy ngay, kể cả khi đã đóng
// tab. Trang này chỉ quản lý việc: danh sách việc bên trái, việc đang chọn bên phải (reader.tsx); màn hẹp thì khung
// bên phải phủ lên danh sách. Kết quả nằm ở danh sách đoạn chat (thẻ Autopilot), thông báo của Synchro ở nút chuông.
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useBulk } from "../bulk";
import { tr, trc, useLangVer } from "../i18n";
import * as I from "../icons";
import { fold } from "../listbox";
import { SideToggle } from "../sidetoggle";
import { useEvent } from "../useevent";
import { useActs } from "./acts";
import { useAutopilot, useOneRun } from "./api";
import { useFlip } from "./flip";
import { Foot } from "./foot";
import { useKeys } from "./keys";
import { asksOf, Failed, groupsOf, JobList, matches, Skeleton } from "./list";
import { needsOf } from "./needs";
import { FirstRun } from "./new";
import { PanePlace } from "./pane";
import { Reader } from "./reader";
import { PickBar } from "./select";
import { usePhone, useWidth } from "./size";
import { trailSel, useTrail } from "./trail";
import type { OpenChat, Sel, Task } from "./types";

/** Bảng rộng chừng này trở lên thì khung bên phải đứng cạnh danh sách. */
const SPLIT = 860, EDGES = 22;
/** auto: trang tự mở, không phải người dùng; màn hẹp lại thì không phủ lên danh sách. */
type Opened = { sel: NonNullable<Sel>; auto?: boolean };

export function AutopilotPage({ say, onOpenChat, onResults, workbar, lead, notice, sideOpen = true, onSide, at, onAt }: {
  say: (m: string) => void; onOpenChat: OpenChat;
  /** Mở danh sách đoạn chat ở thẻ Autopilot. */
  onResults: () => void;
  /** Thanh công cụ chung, nút Lùi / Tới của app máy tính, dải nhắc: trang tự đặt vào đầu trang của mình. */
  workbar?: ReactNode; lead?: ReactNode; notice?: ReactNode; sideOpen?: boolean; onSide?: () => void;
  /** Mã lượt hay mã việc cần mở ngay (từ thông báo, bảng lệnh, danh sách việc). */
  at?: string | null; onAt?: () => void;
}) {
  const phone = usePhone(), lang = useLangVer(), ap = useAutopilot();
  const [box, width] = useWidth<HTMLDivElement>(), split = (phone ? width : width - EDGES) >= SPLIT;
  const [open, setOpen] = useState<Opened | null>(() => { const sel = trailSel(); return sel && { sel }; });
  const [find, setFind] = useState<string | null>(null), q = useDeferredValue(fold((find ?? "").trim()));
  const opened = open && (split || !open.auto) ? open.sel : null, cover = !!opened && !split;

  const tasks = useMemo(() => ap.tasks.data?.tasks ?? [], [ap.tasks.data]);
  const proposals = useMemo(() => ap.props.data?.proposals ?? [], [ap.props.data]);
  const runs = useMemo(() => [...ap.page.data?.items ?? [], ...ap.page.data?.stuck ?? []], [ap.page.data]);
  // Mục vừa quyết rời danh sách ngay, không đợi máy chủ trả danh sách mới.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const needs = useMemo(() => needsOf({ tasks, proposals, stuck: ap.page.data?.stuck ?? [] })
    .filter((n) => !gone.has(n.id)),
  // lang: chữ của mục nằm trong danh sách đã tính, đổi ngôn ngữ thì tính lại.
  [tasks, proposals, ap.page.data, gone, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const settledLoad = [ap.tasks, ap.props, ap.page].every((l) => l.data || l.err);

  const shown = useMemo(() => tasks.filter((t) => matches(q, t.title, t.prompt)), [tasks, q]);
  const { asks, loose } = useMemo(() => asksOf(tasks, needs), [tasks, needs]);
  const groups = groupsOf(shown, asks, loose.filter((n) => matches(q, n.title, n.line)));
  const bulk = useBulk(shown, (t) => t.id);

  // Khung bên phải
  const list = useRef<HTMLDivElement>(null), moved = useFlip(list);
  const focus = useRef<"" | "title" | "row">(""), row = useRef(""), top = useRef(0);
  const trail = useTrail(!split, (sel) => {
    if (sel && "id" in sel) row.current = sel.id;
    setOpen(sel && { sel });
  });
  const go = (s: Sel, key = false, swap = false) => {
    // Lần chưa xong còn chờ người dùng thì mở như một mục cần quyết: có Bỏ qua.
    const sel = s?.k === "run" && needs.some((n) => n.id === s.id) ? { k: "need" as const, id: s.id } : s;
    if (!cover) top.current = list.current?.scrollTop ?? 0;
    if (sel && "id" in sel) row.current = sel.id;
    focus.current = sel ? (key ? "title" : "") : key ? "row" : "";
    setOpen(sel && { sel });
    if (sel) trail.opened(sel, swap); else trail.closed();
  };
  useLayoutEffect(() => {
    // Danh sách vẽ lại sau khi khung bên phải thôi phủ lên: về đúng chỗ đang xem.
    if (!cover && list.current && top.current) list.current.scrollTop = top.current;
  }, [cover]);
  useEffect(() => {
    const to = focus.current;
    focus.current = "";
    const el = to === "title" ? box.current?.querySelector<HTMLElement>(".au-read h2[tabindex]")
      : to === "row" ? list.current?.querySelector<HTMLElement>(`[data-go$=":${CSS.escape(row.current)}"]`) : null;
    el?.focus({ preventScroll: to === "title" });
  }, [open, box]);
  // Cột phải luôn có đó trên màn rộng: chưa chọn gì thì mở sẵn việc đầu danh sách.
  const first = groups[0]?.tasks[0]?.id ?? "";
  useEffect(() => {
    if (split && settledLoad && !open && !at && first) setOpen({ sel: { k: "job", id: first }, auto: true });
  }, [split, settledLoad, open, at, first]);
  useEffect(() => {
    if (!at || !ap.tasks.data) return;
    const t = tasks.find((x) => x.id === at), live = t?.last?.status === "running" ? t.last.run : "";
    setFind(null);
    go(t && !live ? { k: "job", id: t.id } : { k: "run", id: live || at });
    onAt?.();
  }, [at, ap.tasks.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const runId = opened?.k === "run" ? opened.id : null;
  const { item: run, again } = useOneRun(runId, useMemo(() => runs.find((x) => x.run === runId), [runs, runId]));

  const { act, sending, read, jobActs } = useActs({ ap, say, needs, onOpenChat, onResults, moved, setGone, go, opened });
  // Mở một lần chạy là đã xem nó. Kết quả có đoạn chat thì chưa: mở đoạn chat mới là đọc.
  const seen = run && !run.read && !run.chat && !["running", "waiting"].includes(run.status)
    && !needs.some((n) => n.id === run.run) ? run.run : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (seen) void read([seen], true); }, [seen]);

  // Chưa có việc nào: cả trang là ô giao việc.
  const fresh = !!ap.tasks.data && settledLoad && !tasks.length && !needs.length && opened?.k !== "run";
  const flip = useEvent((t: Task) => void act.flip(t));
  const openJob = useEvent((t: Task, e: React.MouseEvent) => {
    if (bulk.on) bulk.toggle(t, e); else go({ k: "job", id: t.id }, e.detail === 0);
  });
  const pickNew = () => { bulk.exit(); go({ k: "new" }); };
  useKeys({
    move: (step) => {
      const l = [...list.current?.querySelectorAll<HTMLElement>("[data-go]") ?? []];
      if (!l.length || bulk.on) return;
      const mine = l.findIndex((e) => e.classList.contains("on")), next = l[mine < 0 ? 0 : mine + step];
      if (!next) return;
      const [, k, id] = /^(\w+):(.*)$/.exec(next.dataset.go!)!;
      go({ k: k as "need" | "job", id });
      next.scrollIntoView({ block: "nearest" });
      next.focus({ preventScroll: true });
    },
    add: () => { if (!fresh) pickNew(); }, find: () => { if (!fresh && find === null) setFind(""); },
    close: () => {
      if (find !== null) { setFind(null); return true; }
      if (!opened || (split && opened.k === "job")) return false;
      go(null, true);
      return true;
    },
  });

  // Đang mở một lần chạy hay một mục cần quyết của việc nào thì dòng của việc đó vẫn sáng.
  const need = opened?.k === "need" ? needs.find((n) => n.id === opened.id) : undefined;
  const jobOn = (opened?.k === "job" ? opened.id : opened?.k === "run" ? run?.task
    : need ? need.task?.id ?? need.id : "") ?? "";
  // Mở từ nơi khác (thông báo, bảng lệnh) hay danh sách vừa xếp lại: dòng của việc đó phải nằm trong tầm nhìn.
  useEffect(() => {
    list.current?.querySelector(".au-row.on")?.scrollIntoView({ block: "nearest" });
  }, [jobOn, settledLoad]);
  const reader = opened && <PanePlace.Provider value={!split ? "cover" : opened.k === "new" ? "side" : "fixed"}>
    <Reader key={`${opened.k} ${"id" in opened ? opened.id : ""} ${"part" in opened ? opened.part : ""}`} sel={opened}
      data={{ items: runs, tasks, needs, proposals, sending, run: runId ? run : undefined, again }} act={act}
      onSel={(s) => go(s)} /></PanePlace.Provider>;
  const failed = !ap.tasks.data && !!ap.tasks.err;

  return <div className="au" ref={box} data-split={split || undefined} data-open={cover || undefined}>
    <header className="au-top">
      <div className="au-brand">{lead}{!sideOpen && onSide && <SideToggle onClick={onSide} />}
        <h1 data-notr>Autopilot</h1></div>
      <span className="au-gap" />
      {!fresh && (find === null
        ? <button type="button" className="icon-btn" aria-label={trc("Tìm việc", "autopilot")}
          data-tip={`${trc("Tìm việc", "autopilot")}  /`} onClick={() => setFind("")}><I.Search size={18} /></button>
        : <label className="au-find"><I.Search size={16} /><input autoFocus value={find}
          aria-label={trc("Tìm việc", "autopilot")} placeholder={trc("Tìm việc", "autopilot")}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setFind(null); } }} />
          <button type="button" className="icon-btn" aria-label={tr("Đóng")} onClick={() => setFind(null)}>
            <I.X size={14} /></button></label>)}
      {tasks.length > 1 && <button type="button" className="icon-btn" aria-label={tr("Chọn nhiều việc")}
        data-tip={tr("Chọn nhiều việc")} aria-pressed={bulk.on} onClick={() => (bulk.on ? bulk.exit() : bulk.start())}>
        <I.ListChecks size={18} /></button>}
      {!fresh && <button type="button" className="btn dark" aria-label={trc("Việc mới", "autopilot")}
        data-tip={`${trc("Việc mới", "autopilot")}  N`} onClick={pickNew}><I.Plus size={16} />
        <span>{trc("Việc mới", "autopilot")}</span></button>}
      {workbar}
    </header>
    {notice}
    <div className={`au-panel au-in${cover ? " cover" : ""}${failed && !opened ? " lost" : ""}`}>
      {fresh ? <div className="au-first"><FirstRun say={say} onMade={act.made} /></div> : <div className="au-cols">
        {!cover && <section className="au-list" aria-label={trc("Việc", "autopilot")}>
          {/* key: các dòng chỉ vẽ lại khi dữ liệu của chính nó đổi, nên đổi ngôn ngữ thì dựng lại cả danh sách. */}
          <div key={lang} className="au-ls" ref={list}>
            {failed ? <Failed retry={() => void ap.load()} /> : !ap.tasks.data || !settledLoad ? <Skeleton n={7} />
              : <JobList groups={groups} asks={asks} sel={bulk.on ? "" : jobOn} bulk={bulk} onOpen={openJob} onFlip={flip}
                onNeed={(n, key) => go({ k: "need", id: n.id }, key)} />}
          </div>
          {bulk.on ? <PickBar b={bulk} acts={jobActs} />
            : <Foot tasks={tasks} chrome={ap.chrome} caps={ap.caps} />}
        </section>}
        {(opened || (split && !failed)) && <section className="au-read" aria-label={tr("Xem")}>{reader}</section>}
      </div>}
    </div>
  </div>;
}
