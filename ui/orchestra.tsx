"use client";
// Thẻ Workflow của Orchestra trong một lượt trả lời: mỗi nhóm đang làm việc là một thẻ gọn gồm tên việc, một dòng
// "Workflow · N agent · thời gian" (N là số thành viên trên sơ đồ, gồm cả trưởng nhóm), và hàng ô vuông nhỏ (mỗi nhánh
// một ô, ô cuối là bước trưởng nhóm viết câu trả lời: xám là xong, xanh là đang chạy, ô rỗng là đang chờ, đỏ là lỗi,
// ô có chấm giữa là đã dừng, viền xanh là chờ người dùng duyệt). Mũi tên mở phần chi tiết: ai giữ vai nào, model nào
// làm nhánh nào, nhật ký của nhóm. Dùng chung cho khung chat, Synchro Code và kết quả của Autopilot.
import "./styles/orchestra.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as I from "./icons";
import { tf, tr, trc } from "./i18n";
import { serverNow } from "./clock";
import { ORCH_ROLES, PHASE_LABEL, type OrchMember, type OrchState, type OrchTaskView } from "../shared/orchestra";
import {
  cellOf, dur, gotText, leadCell, logLine, mark, phaseText, role, said, settled, tok, tokens, type Status,
} from "./orchtext";

function Dot({ status }: { status: Status }) {
  if (status === "done") return <span className="orc-dot ok" aria-hidden="true"><I.Check size={10} /></span>;
  if (status === "failed" || status === "fail") {
    return <span className="orc-dot bad" aria-hidden="true"><I.X size={10} /></span>;
  }
  const busy = status === "working" || status === "run" || status === "redo";
  return <span className={`orc-dot ${busy ? "run" : status === "skip" ? "skip" : "idle"}`} aria-hidden="true" />;
}
function Member({ m }: { m: OrchMember }) {
  return (
    <div className={`orc-m ${m.role} ${m.status}`} role="listitem"
      aria-label={`${role(m.role)}: ${m.name}, ${said(m.status)}`}>
      <Dot status={m.status} />
      <span className="orc-m-t">
        <small>{role(m.role)}</small>
        <b data-notr>{m.name}</b>
      </span>
      {m.tokens > 0 && <em data-notr>≈{tok(m.tokens)}</em>}
    </div>
  );
}

function TaskRow({ t, title }: { t: OrchTaskView; title: string }) {
  const got = gotText([t]);
  return (
    <div className={`orc-t ${t.status}${t.conflict ? " conflict" : ""}`} role="listitem">
      <Dot status={t.status} />
      <div className="orc-t-b">
        <div className="orc-t-h">
          <span className="orc-t-n" data-notr>{title}</span>
          {t.redo && <span className="orc-tag">{trc("Đã làm lại", "Orchestra")}</span>}
          {t.conflict && <span className="orc-tag warn">{trc("Xung đột", "Orchestra")}</span>}
          {t.unapplied && <span className="orc-tag warn">{trc("Chưa áp", "Orchestra")}</span>}
        </div>
        <div className="orc-t-m">
          <span>{role(t.role)}</span>
          {/* via: gói từ chối model được giao, nhánh chạy bằng model thường cùng hãng của khóa API. */}
          <span data-notr>{t.via ? `${t.name} → ${t.via}` : t.name}</span>
          {got && <span className="orc-got" data-notr>{got}</span>}
          {/* Đã có số dữ kiện, số ảnh thì số token không nói thêm gì mà đẩy dòng xuống hàng trên điện thoại. */}
          {t.tokens > 0 && !got && <span data-notr>{tokens(t.tokens)}</span>}
          {t.ms && t.ms >= 1000 ? <span data-notr>{dur(t.ms)}</span> : null}
          {t.status === "skip" || t.status === "fail" ? <span>{said(t.status)}</span> : null}
        </div>
        {t.note && (t.status === "fail" || t.status === "skip" || t.status === "redo" || t.redo || t.conflict
          || t.unapplied)
          ? <p className="orc-t-note" data-notr>{tr(t.note)}</p> : null}
      </div>
    </div>
  );
}

/**
 * live: lượt đang chạy (thời gian chạy tiếp từng giây, ô đang chạy nhấp nháy nhẹ). Thẻ luôn gọn; mũi tên mở chi tiết
 * (sơ đồ nhóm, phân công, nhật ký), người dùng mở thì giữ mở.
 */
export function OrchestraCard({ s: raw, live }: { s: OrchState; live: boolean }) {
  const s = settled(raw, live);
  const [open, setOpen] = useState(false);
  // Giờ theo đồng hồ máy chủ (mốc của bản chụp do máy chủ ghi): máy lệch giờ vẫn đếm đúng thời gian của nhóm.
  const [now, setNow] = useState(() => serverNow());
  const ticking = live && !s.ended && !s.paused;
  // Đồng hồ chỉ chạy khi nhóm còn làm: thẻ đã xong hay đang chờ duyệt không vẽ lại mỗi giây.
  useEffect(() => {
    if (!ticking) return;
    setNow(serverNow());
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const log = s.log ?? [];
  // Nhật ký mới nhất ở cuối: đang chạy thì cuộn theo dòng mới, trừ khi người xem đã cuộn lên đọc dòng cũ.
  const logRef = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [log.length, open]);
  if (s.off) {
    return s.why === "noplan" ? <p className="orc-off">
      {tr("Orchestra chưa chia được việc lần này nên một model làm trọn câu trả lời.")}</p> : null;
  }
  const total = s.tasks.length, done = s.tasks.filter((t) => t.status === "done").length;
  const lead = leadCell(s, live);
  const ending = live && (s.phase === "done" || s.phase === "failed");
  const phase = ending ? trc("Đang hoàn tất", "Orchestra")
    : !live && (s.phase === "final" || s.phase === "review") ? tr(PHASE_LABEL.done) : phaseText(s);
  const last = Math.max(s.started, ...log.map((l) => l.at));
  const elapsed = dur((s.ended ?? s.paused ?? (live ? Math.max(now, s.started) : last)) - s.started);
  // Giai đoạn cần thấy ngay cả khi thẻ đang gọn: nhóm đã dừng, hay đang chờ người dùng duyệt.
  // Nhóm chuẩn bị chất liệu: thêm việc trưởng nhóm đang làm và những gì đã mang về.
  const side = s.kind === "material", got = side ? gotText(s.tasks) : "";
  const flag = s.phase === "stopped" || s.phase === "approval" ? tr(PHASE_LABEL[s.phase])
    : side && live && !ending ? phase : "";
  const title = s.title || tr("Việc của nhóm");
  // Tên nhánh của nhóm chất liệu do Synchro đặt (dịch được); tên nhánh khác là chữ của trưởng nhóm.
  const byId = new Map(s.tasks.map((t) => [t.id, side ? tr(t.title) : t.title]));
  const name = (id?: string) => (id ? byId.get(id) ?? id : "");
  const rows = ORCH_ROLES.map((r) => ({ r, list: s.members.filter((m) => m.role === r) })).filter((x) => x.list.length);
  // Số agent là số thành viên trên sơ đồ (một model nhận nhiều nhánh vẫn là một thành viên), cùng số với phần chi tiết.
  const agents = s.members.length;
  return (
    <section className={`orc${open ? " open" : ""}${live ? " live" : ""}`} aria-label="Orchestra">
      <button type="button" className="orc-h" aria-expanded={open} onClick={() => setOpen(!open)}
        aria-label={[title, phase, tf("{n} agent", { n: agents }), tf("{done}/{total} việc", { done, total })]
          .join(". ")}>
        <span className="orc-top">
          <span className="orc-ti" data-notr>{title}</span>
          <I.ChevronR size={14} />
        </span>
        <span className="orc-sub">
          <span data-notr>Workflow</span>
          <span data-notr>{tf("{n} agent", { n: agents })}</span>
          <span data-notr>{elapsed}</span>
          {flag ? <span className={`orc-flag ${s.phase}`} data-notr>{flag}</span> : null}
          {got ? <span data-notr>{got}</span> : null}
        </span>
        <span className="orc-cells" aria-hidden="true">
          {s.tasks.map((t) => <i key={t.id} className={`orc-c ${cellOf(t)}`} />)}
          <i className={`orc-c lead ${lead}`} />
        </span>
      </button>
      {open && (
        <div className="orc-b">
          <div className="orc-ph">
            <span>{phase}</span>
            <span data-notr>{tf("{done}/{total} việc", { done, total })}</span>
            {s.tokens ? <span data-notr>{tokens(s.tokens)}</span> : null}
          </div>
          <div className="orc-chart" role="list" aria-label={tr("Sơ đồ nhóm")}>
            {rows.map(({ r, list }) => (
              <div key={r} className={`orc-row ${r}`} role="presentation">
                {list.map((m) => <Member key={`${m.role}-${m.model}`} m={m} />)}
              </div>
            ))}
          </div>
          {s.picked && (
            <div className="orc-sec">
              {tf("{m} dẫn nhóm vì là model của lượt này; model mạnh hơn chỉ duyệt hoặc nhận phần quá sức nó",
                { m: s.members.find((m) => m.role === "boss")?.name ?? "" })}
            </div>
          )}
          {total > 0 && (
            <div className="orc-tasks" role="list" aria-label={tr("Phân công việc")}>
              <div className="orc-sec">{tr("Phân công việc")}</div>
              {s.tasks.map((t) => <TaskRow key={t.id} t={t} title={name(t.id)} />)}
            </div>
          )}
          {log.length > 0 && (
            <div className="orc-log" aria-label={tr("Nhật ký của nhóm")}>
              <div className="orc-sec">{tr("Nhật ký của nhóm")}</div>
              <ol ref={logRef} onScroll={(e) => {
                const el = e.currentTarget;
                stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
              }}>
                {log.map((l, k) => (
                  <li key={k} className={l.k}>
                    <time data-notr>{mark(l.at - s.started)}</time>
                    <span data-notr>{logLine(l, name)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
export default OrchestraCard;
