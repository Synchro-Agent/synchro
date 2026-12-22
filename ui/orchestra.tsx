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
import {
  ORCH_PLAN_REFUSED, ORCH_ROLES, PHASE_LABEL, type OrchLog, type OrchMember, type OrchRole, type OrchState,
  type OrchTaskView,
} from "../shared/orchestra";

const tok = (n: number) =>
  (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
// "≈2.5k token" / "≈2.5k tokens": số nhiều tiếng Anh theo số thật (từ điển ghi hai dạng, tf chọn theo n).
const tokens = (n: number) => tf("≈{k} token", { k: tok(n), n });
const dur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};
// Mốc của dòng nhật ký tính từ lúc nhóm bắt đầu ("0:05"): đọc nhanh hơn giờ đồng hồ khi cả việc chỉ vài phút.
const mark = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

type Status = OrchMember["status"] | OrchTaskView["status"];
// Trạng thái của một ô: xong, đang chạy, chờ, lỗi, bỏ qua, bản vá đụng nhánh khác / chưa vào workspace, đã dừng, chờ
// người dùng duyệt.
type Cell = "done" | "run" | "wait" | "fail" | "skip" | "conflict" | "stop" | "hold";
const cellOf = (t: OrchTaskView): Cell => (t.conflict || t.unapplied ? "conflict" : t.status === "redo" ? "run"
  : t.status);
/**
 * Ô cuối: bước trưởng nhóm (lập kế hoạch lúc đầu, rồi duyệt và viết câu trả lời): xanh khi trưởng nhóm đang chia việc
 * và từ lúc mọi nhánh xong, để hàng ô không đứng im như không ai làm gì. Lượt đã xong mà bản chụp chưa ghi xong thì coi
 * là xong.
 */
const leadCell = (s: OrchState, live: boolean): Cell => {
  if (s.phase === "failed") return "fail";
  if (s.phase === "stopped") return "stop";
  if (s.phase === "approval") return "hold";
  if (s.phase === "done" || (!live && (s.phase === "final" || s.phase === "review"))) return "done";
  return s.phase === "final" || s.phase === "review" || s.phase === "plan" ? "run" : "wait";
};
/**
 * Bản chụp của lượt đã kết thúc mà nhóm còn ghi "đang làm" (bản lưu trước khi máy chủ gửi bản chụp lúc dừng, hay lượt
 * đứt giữa chừng): vẽ như đã dừng, không để ô xanh "đang chạy" trên một lượt không còn chạy.
 */
const settled = (s: OrchState, live: boolean): OrchState => {
  if (live || (s.phase !== "plan" && s.phase !== "work")) return s;
  const at = Math.max(s.started, ...(s.log ?? []).map((l) => l.at));
  const tasks = s.tasks.map((t): OrchTaskView => (t.status === "run" || t.status === "redo" || t.status === "wait"
    ? { ...t, status: "skip" } : t));
  // Thành viên cũng thôi "đang làm": sơ đồ không còn viền xanh trên một nhóm đã dừng.
  const members = s.members.map((m): OrchMember => (m.status === "working" ? { ...m, status: "idle" } : m));
  return { ...s, phase: "stopped", ended: at, tasks, members };
};

function Dot({ status }: { status: Status }) {
  if (status === "done") return <span className="orc-dot ok" aria-hidden="true"><I.Check size={10} /></span>;
  if (status === "failed" || status === "fail") {
    return <span className="orc-dot bad" aria-hidden="true"><I.X size={10} /></span>;
  }
  const busy = status === "working" || status === "run" || status === "redo";
  return <span className={`orc-dot ${busy ? "run" : status === "skip" ? "skip" : "idle"}`} aria-hidden="true" />;
}
// Nhãn vai và trạng thái: chữ ngắn, dịch theo ngữ cảnh để không đụng nút cùng chữ ở chỗ khác. Gọi trc với chữ viết
// thẳng để bộ kiểm i18n thấy đủ từng khóa.
const ROLE_UI: Record<OrchRole, () => string> = {
  boss: () => trc("Trưởng nhóm", "Orchestra"), manager: () => trc("Quản lý", "Orchestra"),
  staff: () => trc("Nhân viên", "Orchestra"), intern: () => trc("Thực tập", "Orchestra"),
};
const waiting = () => trc("Đang chờ", "Orchestra"), working = () => trc("Đang làm", "Orchestra");
const failed = () => trc("Lỗi", "Orchestra");
const STATUS_UI: Record<Status, () => string> = {
  idle: waiting, working, done: () => trc("Đã xong", "Orchestra"), failed,
  wait: waiting, run: working, redo: () => trc("Đang làm lại", "Orchestra"), fail: failed,
  skip: () => trc("Bỏ qua", "Orchestra"),
};
const role = (r: OrchRole) => ROLE_UI[r]();
const said = (s: Status) => STATUS_UI[s]();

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

function TaskRow({ t }: { t: OrchTaskView }) {
  return (
    <div className={`orc-t ${t.status}${t.conflict ? " conflict" : ""}`} role="listitem">
      <Dot status={t.status} />
      <div className="orc-t-b">
        <div className="orc-t-h">
          <span className="orc-t-n" data-notr>{t.title}</span>
          {t.redo && <span className="orc-tag">{trc("Đã làm lại", "Orchestra")}</span>}
          {t.conflict && <span className="orc-tag warn">{trc("Xung đột", "Orchestra")}</span>}
          {t.unapplied && <span className="orc-tag warn">{trc("Chưa áp", "Orchestra")}</span>}
        </div>
        <div className="orc-t-m">
          <span>{role(t.role)}</span>
          {/* via: gói từ chối model được giao, nhánh chạy bằng model thường cùng hãng của khóa API. */}
          <span data-notr>{t.via ? `${t.name} → ${t.via}` : t.name}</span>
          {t.tokens > 0 && <span data-notr>{tokens(t.tokens)}</span>}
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

/** Một dòng nhật ký, viết theo ngôn ngữ của người xem; tên nhánh lấy từ kế hoạch. */
function logLine(l: OrchLog, title: (id?: string) => string): string {
  const t = title(l.t), m = l.m ?? "", why = l.note ? tr(l.note) : "";
  switch (l.k) {
    case "assign": return tf("{t} đã giao cho {m}", { t, m });
    case "start": return tf("{m} bắt đầu {t}", { t, m });
    case "done": return tf("{m} đã xong {t}", { t, m });
    // Chỉ lời từ chối của gói có câu riêng; lý do của các lần đổi khác là chữ lỗi thô, đã hiện ở ghi chú của nhánh.
    case "alt": return l.note === ORCH_PLAN_REFUSED ? tf("{t} chuyển sang {m}: gói chưa có agent / model này", { t, m })
      : tf("{t} chuyển sang {m}", { t, m });
    case "redo": return tf("Quản lý trả lại {t}: {why}", { t, why });
    case "fail": return tf("{t} lỗi: {why}", { t, why });
    case "skip": return tf("{t} bỏ qua: {why}", { t, why });
    case "conflict": return `${t}: ${why}`;
    case "review": return tf("{m} duyệt kết quả", { m });
    case "final": return tf("{m} viết câu trả lời", { m });
    case "stop": return tr("Nhóm đã dừng");
    case "nocheck": return tf("Chưa kiểm được bản vá: {why}", { why });
    case "unapplied": return tf("{t}: bản vá chưa có trong workspace", { t });
    case "approval": return tr("Trưởng nhóm chờ bạn duyệt công cụ");
  }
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
  if (s.off) return null;
  const total = s.tasks.length, done = s.tasks.filter((t) => t.status === "done").length;
  const lead = leadCell(s, live);
  const ending = live && (s.phase === "done" || s.phase === "failed");
  const phase = ending ? trc("Đang hoàn tất", "Orchestra")
    : !live && (s.phase === "final" || s.phase === "review") ? tr(PHASE_LABEL.done) : tr(PHASE_LABEL[s.phase]);
  const last = Math.max(s.started, ...log.map((l) => l.at));
  const elapsed = dur((s.ended ?? s.paused ?? (live ? Math.max(now, s.started) : last)) - s.started);
  // Giai đoạn cần thấy ngay cả khi thẻ đang gọn: nhóm đã dừng, hay đang chờ người dùng duyệt.
  const flag = s.phase === "stopped" || s.phase === "approval" ? tr(PHASE_LABEL[s.phase]) : "";
  const title = s.title || tr("Việc của nhóm");
  const byId = new Map(s.tasks.map((t) => [t.id, t.title]));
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
              {s.tasks.map((t) => <TaskRow key={t.id} t={t} />)}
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
