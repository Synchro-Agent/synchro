"use client";
import "../styles/skills.css";
import "../styles/autopilot.css";
// Autopilot (trước đây là Hộp thư): giao việc bằng câu thường → Synchro lên kế hoạch (tên, lịch, trình duyệt, hướng dẫn
// chi tiết), người dùng xem / sửa rồi tạo. Việc chạy trên máy chủ ngay hoặc theo lịch (một lần vào lúc hẹn, mỗi N giờ,
// mỗi ngày, mỗi tuần, cron), kể cả khi người dùng đóng tab hay gập máy, như một lượt chat thường đủ công cụ; xong thì
// kết quả thành một đoạn chat để hỏi tiếp. Ba mục: Kết quả (theo ngày, tiến độ đang chạy, nhật ký), Cần duyệt (đề xuất:
// tạo skill, hành động, trang web, công cụ — duyệt là Synchro làm), Việc tự động (lịch, tạm dừng / chạy tiếp, chạy
// ngay, sửa, xóa).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canRerun, isExpired } from "../../shared/taskerr";
import { BulkBar, BulkButton, BulkCheck, bulkRow, each, useBulk, type BulkAct } from "../bulk";
import { tr, trc } from "../i18n";
import * as I from "../icons";
import { Dropdown } from "../listbox";
import { AUTO, modelName } from "../models";
import { PageBar, usePage } from "../pager";
import { Spinner } from "../spinner";
import { useApp } from "../store";
import { Tick } from "../worklog";
import { api, changed, stopRun } from "./api";
import { BROWSERS, Composer, TaskEditor } from "./old-editor";
import { ProposalCard } from "./old-proposal";
import { excerpt, ResultBody } from "./old-result";
import { StopButton } from "./old-run";
import { CAPS, failReason, isOn, jobState, LoadErr, noticeText, SignIn, trs } from "./state";
import { dayLabel, dayOf, scheduleText, when } from "./time";
import type { Item, OpenChat, Plan, Proposal, Task } from "./types";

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
