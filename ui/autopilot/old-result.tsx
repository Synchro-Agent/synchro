"use client";
// Một kết quả mở ra: chữ kết quả, tiến độ, nhật ký, đề xuất của lần chạy.
import { useCallback, useEffect, useMemo, useState } from "react";
import { splitArtifacts } from "../../shared/artifacts";
import { isDeck } from "../../shared/artdoc";
import { parseOrch } from "../../shared/orchestra";
import { canRunAgain, failInfo, isExpired, TOO_OLD } from "../../shared/taskerr";
import { artState } from "../../shared/vfs";
import { apiFetch, statusText } from "../apierr";
import { ArtifactCard } from "../artifactcard";
import { tr } from "../i18n";
import * as I from "../icons";
import { lazyView } from "../lazy";
import { Markdown } from "../md";
import { modelName } from "../models";
import { noteFlow } from "../orchflows";
import { Spinner } from "../spinner";
import { useApp } from "../store";
import { api } from "./api";
import { ProposalCard } from "./old-proposal";
import { LOG_KINDS, RunSteer, StopButton } from "./old-run";
import { foreign, noticeText, SignIn } from "./state";
import { when } from "./time";
import type { Item, OpenChat, Proposal, RunEv, Task } from "./types";
// Sơ đồ tổ chức của Orchestra: chỉ lần chạy chia việc cho nhiều model mới cần.
const OrchestraCard = lazyView(() => import("../orchestra").then((m) => m.OrchestraCard), null);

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
export const excerpt = (t: string) => {
  const s = t.replace(/<artifact[\s\S]*?<\/artifact>/g, "").replace(/[#*_`>|]/g, "").replace(/\s+/g, " ").trim();
  return s.length > 160 ? `${s.slice(0, 160).trimEnd()}…` : s;
};
type BodyProps = {
  x: Item; task?: Task; say: (m: string) => void; onOpenChat: OpenChat; onRetry: (t: Task) => void; reload: () => void;
  onStop: (run: string) => Promise<void>;
};
export function ResultBody({ x, task, say, onOpenChat, onRetry, reload, onStop }: BodyProps) {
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
