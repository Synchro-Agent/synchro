// Phần thuần (không React, không CSS) của thẻ Orchestra: số token, thời gian, trạng thái ô, bản chụp đã dừng, nhãn vai
// và câu nhật ký theo ngôn ngữ người xem. Dùng chung cho thẻ Workflow của trang chat (ui/orchestra.tsx) và thẻ nhóm của
// không gian Levitate (ui/codespace/team.tsx), để hai nơi đếm và kể như nhau mà Levitate không phải nạp CSS của thẻ
// chat.
import { tf, tr, trc } from "./i18n";
import {
  ORCH_LEAD_BUSY, ORCH_PLAN_REFUSED, PHASE_LABEL,
  type OrchLog, type OrchMember, type OrchRole, type OrchState, type OrchTaskView,
} from "../shared/orchestra";

export const tok = (n: number) =>
  (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
// "≈2.5k token" / "≈2.5k tokens": số nhiều tiếng Anh theo số thật (từ điển ghi hai dạng, tf chọn theo n).
export const tokens = (n: number) => tf("≈{k} token", { k: tok(n), n });
export const dur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};
// Mốc của dòng nhật ký tính từ lúc nhóm bắt đầu ("0:05"): đọc nhanh hơn giờ đồng hồ khi cả việc chỉ vài phút.
export const mark = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export type Status = OrchMember["status"] | OrchTaskView["status"];
// Trạng thái của một ô: xong, đang chạy, chờ, lỗi, bỏ qua, bản vá đụng nhánh khác / chưa vào workspace, đã dừng, chờ
// người dùng duyệt.
export type Cell = "done" | "run" | "wait" | "fail" | "skip" | "conflict" | "stop" | "hold";
export const cellOf = (t: OrchTaskView): Cell => (t.conflict || t.unapplied ? "conflict" : t.status === "redo" ? "run"
  : t.status);
/**
 * Ô cuối: bước trưởng nhóm (lập kế hoạch lúc đầu, rồi duyệt và viết câu trả lời): xanh khi trưởng nhóm đang chia việc
 * và từ lúc mọi nhánh xong, để hàng ô không đứng im như không ai làm gì. Lượt đã xong mà bản chụp chưa ghi xong thì coi
 * là xong.
 */
export const leadCell = (s: OrchState, live: boolean): Cell => {
  if (s.phase === "failed") return "fail";
  if (s.phase === "stopped") return "stop";
  if (s.phase === "approval") return "hold";
  if (s.phase === "done" || (!live && (s.phase === "final" || s.phase === "review"))) return "done";
  // Nhóm chuẩn bị chất liệu: trưởng nhóm thiết kế ngay từ đầu, không chờ nhánh nào.
  if (s.kind === "material") return "run";
  return s.phase === "final" || s.phase === "review" || s.phase === "plan" ? "run" : "wait";
};
/** Giai đoạn của nhóm, bằng chữ. Nhóm chuẩn bị chất liệu chạy song song nên nói việc trưởng nhóm đang làm. */
export const phaseText = (s: OrchState) => (s.kind === "material" && s.phase === "work" ? tr("Đang thiết kế")
  : s.kind === "material" && s.phase === "final" ? tr("Đang viết sản phẩm") : tr(PHASE_LABEL[s.phase]));
/** Số thật các nhánh đã mang về: "14 dữ kiện · 9 nguồn", "31 ảnh". Nhiều nhánh thì cộng lại. */
export function gotText(list: OrchTaskView[]): string {
  const sum = (k: "facts" | "sources" | "images") => list.reduce((n, t) => n + (t.got?.[k] ?? 0), 0);
  const facts = sum("facts"), sources = sum("sources"), images = sum("images");
  return [
    facts ? tf("{n} dữ kiện", { n: facts }) : "", sources ? tf("{n} nguồn", { n: sources }) : "",
    images ? tf("{n} ảnh", { n: images }) : "",
  ].filter(Boolean).join(" · ");
}
/**
 * Bản chụp của lượt đã kết thúc mà nhóm còn ghi "đang làm" (bản lưu trước khi máy chủ gửi bản chụp lúc dừng, hay lượt
 * đứt giữa chừng): vẽ như đã dừng, không để ô xanh "đang chạy" trên một lượt không còn chạy.
 */
export const settled = (s: OrchState, live: boolean): OrchState => {
  if (live || (s.phase !== "plan" && s.phase !== "work")) return s;
  const at = Math.max(s.started, ...(s.log ?? []).map((l) => l.at));
  const tasks = s.tasks.map((t): OrchTaskView => (t.status === "run" || t.status === "redo" || t.status === "wait"
    ? { ...t, status: "skip" } : t));
  // Thành viên cũng thôi "đang làm": sơ đồ không còn viền xanh trên một nhóm đã dừng.
  const members = s.members.map((m): OrchMember => (m.status === "working" ? { ...m, status: "idle" } : m));
  return { ...s, phase: "stopped", ended: at, tasks, members };
};

// Nhãn vai và trạng thái: chữ ngắn, dịch theo ngữ cảnh để không đụng nút cùng chữ ở chỗ khác. Gọi trc với chữ viết
// thẳng để bộ kiểm i18n thấy đủ từng khóa.
export const ROLE_UI: Record<OrchRole, () => string> = {
  boss: () => trc("Trưởng nhóm", "Orchestra"), manager: () => trc("Quản lý", "Orchestra"),
  staff: () => trc("Nhân viên", "Orchestra"), intern: () => trc("Thực tập", "Orchestra"),
};
export const waiting = () => trc("Đang chờ", "Orchestra"), working = () => trc("Đang làm", "Orchestra");
export const failed = () => trc("Lỗi", "Orchestra");
export const STATUS_UI: Record<Status, () => string> = {
  idle: waiting, working, done: () => trc("Đã xong", "Orchestra"), failed,
  wait: waiting, run: working, redo: () => trc("Đang làm lại", "Orchestra"), fail: failed,
  skip: () => trc("Bỏ qua", "Orchestra"),
};
export const role = (r: OrchRole) => ROLE_UI[r]();
export const said = (s: Status) => STATUS_UI[s]();

/** Một dòng nhật ký, viết theo ngôn ngữ của người xem; tên nhánh lấy từ kế hoạch. */
export function logLine(l: OrchLog, title: (id?: string) => string): string {
  const t = title(l.t), m = l.m ?? "", why = l.note ? tr(l.note) : "";
  switch (l.k) {
    case "assign": return tf("{t} đã giao cho {m}", { t, m });
    case "start": return tf("{m} bắt đầu {t}", { t, m });
    case "done": return tf("{m} đã xong {t}", { t, m });
    // Chỉ lời từ chối của gói có câu riêng; lý do của các lần đổi khác là chữ lỗi thô, đã hiện ở ghi chú của nhánh.
    case "alt": if (l.note === ORCH_LEAD_BUSY) return tf("{m} lên làm trưởng nhóm: người trước chưa chạy được", { m });
      return l.note === ORCH_PLAN_REFUSED ? tf("{t} chuyển sang {m}: gói chưa có agent / model này", { t, m })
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
