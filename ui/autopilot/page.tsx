"use client";
import "../styles/autopilot.css";
// Autopilot: việc Synchro tự làm khi người dùng đi vắng, chạy trên máy chủ theo lịch hay chạy ngay, kể cả khi đã đóng
// tab. Trang trả lời theo thứ tự: việc gì cần tôi, tìm được gì, sắp tới là gì. Hai góc nhìn: "Hôm nay" (đường ngày,
// danh sách kết quả) và "Mọi việc" (mỗi việc một làn giờ). Bấm dòng nào thì khung đọc bên phải mở thứ đó
// (reader.tsx); màn hẹp thì khung đọc phủ lên danh sách.
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useBulk } from "../bulk";
import { tr, trc, useLangVer } from "../i18n";
import * as I from "../icons";
import { fold } from "../listbox";
import { SideToggle } from "../sidetoggle";
import { useApp } from "../store";
import { useEvent } from "../useevent";
import { useActs } from "./acts";
import { useAutopilot, useOneRun } from "./api";
import { Board, BoardBar } from "./board";
import { DayLine, HALF, ticksOf, useNow, type Range } from "./dayline";
import { daysOf, Decided, Failed, Feed, isLive, matches, Skeleton } from "./feed";
import { useFlip } from "./flip";
import { useKeys } from "./keys";
import { FilterMenu, ListMenu } from "./menus";
import { needsOf, waiting } from "./needs";
import { FirstRun } from "./new";
import { PanePlace } from "./pane";
import { Reader } from "./reader";
import { Foot, Said } from "./said";
import { PickBar } from "./select";
import { usePhone, useWidth } from "./size";
import { trailSel, useTrail } from "./trail";
import type { Need, OpenChat, Sel, Task } from "./types";

/** Bảng rộng chừng này trở lên thì khung đọc đứng cạnh danh sách. */
const SPLIT = { today: 860, jobs: 1000 };
/** Cột kết quả và công tắc của bảng việc chỉ có khi danh sách còn chừng này. */
const WIDE = 860, JOB_COL = 540, EDGES = 22, MANY = 24, DECIDED_MAX = 20;
/** Trục giờ cần dữ liệu trước và sau lúc này chừng này giờ. Ngày: đủ từ 0 giờ hôm nay để đếm số lần đã chạy. */
const HOURS = { day: 24, week: 96 };
/** auto: trang tự mở, không phải người dùng; màn hẹp lại thì không phủ lên danh sách. */
type Opened = { sel: NonNullable<Sel>; auto?: boolean };
/** Phần tử thật sự cuộn: ở điện thoại cả trang "Hôm nay" cuộn cùng danh sách. */
const scroller = (l: HTMLElement | null) => (l && getComputedStyle(l).overflowY === "visible"
  ? l.closest<HTMLElement>(".au-panel") : l);

export function AutopilotPage({ say, onOpenChat, workbar, lead, notice, sideOpen = true, onSide, at, onAt }: {
  say: (m: string) => void; onOpenChat: OpenChat;
  /** Thanh công cụ chung, nút Lùi / Tới của app máy tính, dải nhắc: trang tự đặt vào đầu trang của mình. */
  workbar?: ReactNode; lead?: ReactNode; notice?: ReactNode; sideOpen?: boolean; onSide?: () => void;
  /** Mã lượt hay mã việc cần mở ngay (từ thông báo, bảng lệnh, danh sách việc). */
  at?: string | null; onAt?: () => void;
}) {
  const { openSettings } = useApp(), phone = usePhone(), now = useNow(), lang = useLangVer();
  const [box, width] = useWidth<HTMLDivElement>(), panel = phone ? width : width - EDGES;
  const [view, setView] = useState<"today" | "jobs">("today"), [range, setRange] = useState<Range>("day");
  const [open, setOpen] = useState<Opened | null>(() => { const sel = trailSel(); return sel && { sel }; });
  const [filter, setFilter] = useState("");
  const [find, setFind] = useState<string | null>(null), q = useDeferredValue(fold((find ?? "").trim()));
  const [allNeeds, setAllNeeds] = useState(false), [allComing, setAllComing] = useState(false);
  const [days, setDays] = useState(2), [olderBusy, setOlderBusy] = useState(false);
  const ap = useAutopilot(HOURS[view === "jobs" ? range : "day"]);
  const split = panel >= SPLIT[view], opened = open && (split || !open.auto) ? open.sel : null;
  const cover = !!opened && !split, only = !!filter || !!q;

  const tasks = useMemo(() => ap.tasks.data?.tasks ?? [], [ap.tasks.data]);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const proposals = useMemo(() => ap.props.data?.proposals ?? [], [ap.props.data]);
  const all = useMemo(() => {
    const first = ap.page.data?.items ?? [], have = new Set(first.map((x) => x.run));
    return [...first, ...ap.older.filter((x) => !have.has(x.run))];
  }, [ap.page.data, ap.older]);
  // Mục vừa quyết rời danh sách ngay, không đợi máy chủ trả danh sách mới.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const needs = useMemo(() => needsOf({ tasks, proposals, stuck: ap.page.data?.stuck ?? [] })
    .filter((n) => !gone.has(n.id)),
  // lang: chữ của mục nằm trong danh sách đã tính, đổi ngôn ngữ thì tính lại.
  [tasks, proposals, ap.page.data, gone, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const asked = useMemo(() => new Set(needs.map((n) => n.id)), [needs]);
  const known = !!ap.tasks.data && !!ap.props.data && !!ap.page.data;
  const settledLoad = [ap.tasks, ap.props, ap.page].every((l) => l.data || l.err);

  // Khung đọc
  const list = useRef<HTMLDivElement>(null), dim = useRef<((task: string | null) => void) | null>(null);
  const moved = useFlip(list), focus = useRef<"" | "title" | "row">(""), row = useRef(""), top = useRef(0);
  const trail = useTrail(!split, (sel) => {
    if (sel && "id" in sel) row.current = sel.id;
    setOpen(sel && { sel });
  });
  const go = (s: Sel, key = false, swap = false) => {
    // Lần chưa xong còn nằm trong "Cần bạn" thì mở như một mục cần quyết: có vị trí, có Bỏ qua.
    const sel = s?.k === "run" && needs.some((n) => n.id === s.id) ? { k: "need" as const, id: s.id } : s;
    if (!cover) top.current = scroller(list.current)?.scrollTop ?? 0;
    if (sel && "id" in sel) row.current = sel.id;
    focus.current = sel ? (key ? "title" : "") : key ? "row" : "";
    setOpen(sel && { sel });
    if (sel) trail.opened(sel, swap); else trail.closed();
  };
  const auto = () => {
    const need = needs.find((n) => !n.busy), ready = all.filter((x) => !isLive(x) && x.status !== "error");
    const x = ready.find((r) => !r.read) ?? ready[0];
    const sel: Sel = need ? { k: "need", id: need.id } : x ? { k: "run", id: x.run, at: x.at } : null;
    focus.current = "";
    setOpen(sel && { sel, auto: true });
  };
  useLayoutEffect(() => {
    // Danh sách vẽ lại sau khi khung đọc thôi phủ lên: về đúng chỗ đang xem.
    if (!cover) { const s = scroller(list.current); if (s && top.current) s.scrollTop = top.current; }
  }, [cover]);
  useEffect(() => {
    const to = focus.current;
    focus.current = "";
    const el = to === "title" ? box.current?.querySelector<HTMLElement>(".au-read h2[tabindex]")
      : to === "row" ? list.current?.querySelector<HTMLElement>(`[data-go$=":${CSS.escape(row.current)}"]`) : null;
    el?.focus({ preventScroll: to === "title" });
  }, [open, box]);
  // Vào trang: mở sẵn thứ đáng xem nhất, chỉ khi khung đọc đứng cạnh danh sách.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !settledLoad || !width) return;
    arrived.current = true;
    if (split && !open && !at) auto();
  });
  useEffect(() => {
    if (!at || !ap.tasks.data) return;
    const t = byId.get(at), live = t?.last?.status === "running" ? t.last.run : "";
    setFilter(""); setFind(null);
    go(t && !live ? { k: "job", id: t.id } : { k: "run", id: live || at });
    onAt?.();
  }, [at, ap.tasks.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const runId = opened?.k === "run" ? opened.id : null;
  const { item: run, again } = useOneRun(runId, useMemo(() => all.find((x) => x.run === runId), [all, runId]));

  const show = (v: "today" | "jobs", sel?: Sel) => {
    setView(v); bulkRuns.exit(); bulkJobs.exit(); top.current = 0;
    if (sel) { setOpen({ sel }); trail.opened(sel, true); return; }
    trail.closed();
    if (sel === undefined && v === "today" && panel >= SPLIT.today) auto(); else setOpen(null);
  };
  const { act, sending, read, runActs, jobActs } = useActs({ ap, say, needs, view, split, onOpenChat, moved, setGone,
    go, show, opened, setFilter: (f) => { setFilter(f); setFind(null); top.current = 0; } });
  // Mở kết quả là đã đọc. Lần chưa xong còn trong "Cần bạn" thì không: nó ở lại tới khi bấm Bỏ qua hay có lần chạy mới.
  const seen = run && !run.read && !isLive(run) && !asked.has(run.run) ? run.run : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (seen) void read([seen], true, true); }, [seen]);

  // Danh sách của "Hôm nay"
  const hits = useMemo(() => all.filter((x) => (!filter || (filter === "new" ? !x.read && !isLive(x)
    : filter === "bad" ? x.status === "error" : x.task === filter)) && matches(q, x.title, x.text)
    // Việc cần bạn đã đứng ở nhóm riêng phía trên; chỉ hiện lại khi đang lọc.
    && (!!filter || !asked.has(x.run))), [all, filter, q, asked]);
  const past = useMemo(() => hits.filter((x) => !isLive(x)), [hits]), live = hits.filter(isLive);
  const bulkRuns = useBulk(past, (x) => x.run);
  const byDay = useMemo(() => daysOf(past, only || bulkRuns.on), [past, only, bulkRuns.on]);
  const shownDays = only || bulkRuns.on ? byDay : byDay.slice(0, days);
  const coming = useMemo(() => ticksOf(tasks, ap.view.data, now, now + HALF, now).filter((t) => t.st === "next"),
    [tasks, ap.view.data, now]);
  const wanted = useMemo(() => needs.filter((n) => matches(q, n.title, n.line, n.task?.title)), [needs, q]);
  const jobs = useMemo(() => tasks.filter((t) => matches(q, t.title, t.prompt)), [tasks, q]);
  const bulkJobs = useBulk(jobs, (t) => t.id);
  const decided = proposals.filter((p) => p.status !== "pending" && p.status !== "running").slice(0, DECIDED_MAX);
  // Việc đang lọc vừa bị xóa: bỏ lọc, không để danh sách trống mà không rõ vì sao.
  const lost = !!filter && !["new", "bad", "decided"].includes(filter) && !!ap.tasks.data && !byId.has(filter);
  useEffect(() => { if (lost) setFilter(""); }, [lost]);
  const older = async () => {
    const last = all.filter((x) => x.status !== "waiting").at(-1);
    if (byDay.length > shownDays.length) { setDays(days + 1); if (byDay.length > days + 1 || !ap.more) return; }
    if (!last || !ap.more) return;
    setOlderBusy(true);
    try { await ap.loadOlder(last.at); setDays(days + 1); } catch (e) { say(tr((e as Error).message)); }
    setOlderBusy(false);
  };

  // Chưa có việc và kết quả nào: cả trang là ô giao việc.
  const fresh = known && !tasks.length && !all.length && !needs.length && !ap.more;
  const needAct = (n: Need, a: "run" | "login") => {
    if (a === "login") openSettings?.("Providers"); else if (n.task) void act.run(n.task);
  };
  const flip = useEvent((t: Task) => void act.flip(t));
  const openJob = useEvent((t: Task, e: React.MouseEvent | React.KeyboardEvent) => {
    if (bulkJobs.on) bulkJobs.toggle(t, e); else go({ k: "job", id: t.id }, e.detail === 0);
  });
  const pickNew = () => { bulkRuns.exit(); bulkJobs.exit(); go({ k: "new" }); };
  const rows = () => [...list.current?.querySelectorAll<HTMLElement>("[data-go]") ?? []];
  useKeys({
    move: (step) => {
      const l = rows();
      if (!l.length || bulkRuns.on || bulkJobs.on) return;
      const mine = l.findIndex((e) => e.classList.contains("on")), next = l[mine < 0 ? 0 : mine + step];
      if (!next) return;
      const [, k, id] = /^(\w+):(.*)$/.exec(next.dataset.go!)!, x = all.find((r) => r.run === id);
      go(k === "run" ? { k, id, at: x?.at } : { k: k as "need" | "job", id });
      next.scrollIntoView({ block: "nearest" });
      next.focus({ preventScroll: true });
    },
    turn: (step) => box.current?.querySelector<HTMLButtonElement>(`[data-step=${step < 0 ? "prev" : "next"}]:enabled`)
      ?.click(),
    add: () => { if (!fresh) pickNew(); }, find: () => { if (!fresh && find === null) setFind(""); },
    close: () => {
      if (find !== null) { setFind(null); return true; }
      if (!opened) return false;
      go(null, true);
      return true;
    },
  });

  // Khung đọc đang mở việc này, hay một lần chạy hay mục cần quyết của nó: dòng của việc vẫn sáng.
  const shownJob = (opened?.k === "job" ? opened.id : opened?.k === "run" ? run?.task
    : opened?.k === "need" ? needs.find((n) => n.id === opened.id)?.task?.id : "") ?? "";
  const wide = view === "jobs" && panel - (opened && split ? JOB_COL : 0) >= WIDE;
  const noChrome = (t?: Task) => !!t && t.browser === "user" && t.engine === "chat" && !t.wait_since
    && !!ap.chrome?.allowed && !ap.chrome.connected;
  const name = filter === "new" ? trc("Chưa đọc", "autopilot") : filter === "bad" ? trc("Chưa xong", "autopilot")
    : filter ? byId.get(filter)?.title ?? "" : "";
  const tools = <span className="au-gt"><FilterMenu filter={filter} tasks={tasks} onPick={(f) => {
    setFilter(f); setFind(null); top.current = 0;
  }} /><ListMenu unread={all.some((x) => !x.read && !isLive(x) && !asked.has(x.run))} phone={phone}
    onReadAll={() => void read("all")} onDecided={() => setFilter("decided")}
    onPick={() => { go(null); bulkRuns.start(); }} /></span>;
  const reader = opened && <PanePlace.Provider value={!split ? "cover"
    : view === "today" && opened.k !== "new" ? "fixed" : "side"}>
    <Reader key={`${opened.k} ${"id" in opened ? opened.id : ""} ${"part" in opened ? opened.part : ""}`} sel={opened}
      data={{ items: all, tasks, needs, proposals, sending, run: runId ? run : undefined, again }} act={act}
      onSel={(s) => go(s)} /></PanePlace.Provider>;
  const tab = (v: "today" | "jobs", label: string) => <button type="button" role="tab" aria-selected={view === v}
    className={view === v ? "on" : ""} onClick={() => { if (view !== v) show(v); }}>{label}</button>;
  // Không danh sách nào về được: cả tấm chỉ nói một điều, không chừa cột đọc trống bên cạnh.
  const down = view === "today" && !opened && settledLoad && !ap.page.data && (!ap.props.data || !ap.tasks.data);
  const cls = ["au-panel au-in", view, down && "lost", cover && "cover", opened && "det",
    view === "jobs" && !wide && "nar", tasks.length > MANY && "many"].filter(Boolean).join(" ");

  return <div className="au" ref={box} data-split={split || undefined} data-open={cover || undefined}>
    <header className="au-top">
      <div className="au-brand">{lead}{!sideOpen && onSide && <SideToggle onClick={onSide} />}
        <h1 data-notr>Autopilot</h1></div>
      {!fresh && <div className="ds-seg" role="tablist" aria-label="Autopilot">{tab("today", tr("Hôm nay"))}
        {tab("jobs", trc("Mọi việc", "autopilot"))}</div>}
      <span className="au-gap" />
      {!fresh && (find === null
        ? <button type="button" className="icon-btn" aria-label={tr("Tìm")} data-tip={`${tr("Tìm")}  /`}
          onClick={() => setFind("")}><I.Search size={18} /></button>
        : <label className="au-find"><I.Search size={16} /><input autoFocus value={find} aria-label={tr("Tìm")}
          placeholder={tr("Tên việc hay nội dung kết quả")} onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setFind(null); } }} />
          <button type="button" className="icon-btn" aria-label={tr("Đóng")} onClick={() => setFind(null)}>
            <I.X size={14} /></button></label>)}
      {!fresh && <button type="button" className="btn dark" aria-label={trc("Việc mới", "autopilot")}
        data-tip={`${trc("Việc mới", "autopilot")}  N`} onClick={pickNew}><I.Plus size={16} />
        <span>{trc("Việc mới", "autopilot")}</span></button>}
      {workbar}
    </header>
    {notice}
    <div key={view} className={cls}>
      {fresh ? <div className="au-first"><FirstRun say={say} onMade={act.made} /></div> : <>
        {view === "today" && !cover && !down && <div className="au-band">
          <Said n={known ? waiting(needs) : null} failed={settledLoad} view={ap.view.data} />
          {ap.view.data && ap.tasks.data && <DayLine tasks={tasks} view={ap.view.data} now={now} low={!split} bind={dim}
            sel={opened && "id" in opened ? opened.id : undefined} onGo={(s) => go(s)} />}</div>}
        <div className="au-cols">
          {!cover && <section className="au-list" aria-label={view === "today" ? tr("Hôm nay")
            : trc("Mọi việc", "autopilot")}>
            {view === "jobs" && <BoardBar n={ap.tasks.data ? tasks.length : null} range={range} setRange={setRange}
              bulk={bulkJobs} />}
            {/* key: các dòng chỉ vẽ lại khi dữ liệu của chính nó đổi, nên đổi ngôn ngữ thì dựng lại cả danh sách. */}
            <div key={lang} className="au-ls" ref={list} onPointerLeave={() => dim.current?.(null)}
              onPointerOver={(e) => {
                if (e.pointerType !== "mouse") return;
                dim.current?.((e.target as HTMLElement).closest<HTMLElement>("[data-j]")?.dataset.j ?? null);
              }}>
              {view === "jobs" ? (ap.tasks.data
                ? tasks.length ? <Board tasks={jobs} needs={needs} view={ap.view.data} now={now} range={range}
                  wide={wide} bulk={bulkJobs} sel={shownJob} onFlip={flip}
                  onOpen={openJob} />
                  : <div className="au-st"><b>{trc("Chưa có việc nào", "autopilot")}</b>
                    <p>{trc("Bấm Việc mới để giao việc đầu tiên.", "autopilot")}</p></div>
                : ap.tasks.err ? <Failed title={tr("Chưa tải được danh sách việc")} retry={() => void ap.load()} />
                  : <Skeleton n={11} />)
                : filter === "decided" ? <Decided list={decided} sel={opened?.k === "need" ? opened.id : ""} onOpen={go}
                  onClose={() => setFilter("")} />
                : !settledLoad ? <Skeleton n={9} />
                : <Feed needs={wanted} live={live} coming={coming} days={shownDays} tasks={byId} now={now}
                  sel={opened && "id" in opened ? opened.id : ""} bulk={bulkRuns} sending={sending} noChrome={noChrome}
                  phone={phone} only={only} name={name} allNeeds={allNeeds} allComing={allComing}
                  tools={bulkRuns.on ? null : tools} failed={!ap.page.data}
                  needsFailed={!ap.props.data || !ap.tasks.data}
                  older={byDay.length > shownDays.length || ap.more} olderBusy={olderBusy} onOpen={go}
                  onNeedAct={needAct}
                  onAllNeeds={() => { moved(); setAllNeeds(true); }} onOlder={() => void older()}
                  onAllComing={() => { moved(); setAllComing(!allComing); }} onClear={() => setFilter("")}
                  onRetry={() => void ap.load()} />}
            </div>
            {view === "today" && bulkRuns.on ? <PickBar b={bulkRuns} acts={runActs} />
              : view === "jobs" && bulkJobs.on ? <PickBar b={bulkJobs} acts={jobActs} />
              : <Foot tasks={tasks} chrome={ap.chrome} caps={ap.caps} />}
          </section>}
          {(split ? (view === "today" && !down) || opened : cover) && <section
            className="au-read" aria-label={tr("Xem")}>
            {reader ?? (settledLoad && all.length + needs.length > 0 && <div className="au-st">
              <b>{tr("Chọn một dòng để xem")}</b><p>{tr("Hoặc dùng phím mũi tên lên, xuống.")}</p></div>)}</section>}
        </div></>}
    </div>
  </div>;
}
