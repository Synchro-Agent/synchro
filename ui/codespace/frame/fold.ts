// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Lượt đã xong gói lại một dòng: "17 tệp đã đổi · 10 việc đã xong". Lượt dừng, hỏng hay còn dở thì phần đó đứng đầu dòng
// và các hàng chưa xong ở lại bên dưới. Phần thuần (không React): mọi thứ suy từ các bước đã lưu nên tải lại trang vẫn
// thấy đúng như vậy.
import type { AStep, ToolStep } from "../../agentui";
import type { PlanItem } from "../../../shared/types/agent";
import { hasCard } from "../powers/questions";

export type FileSum = { path: string; add: number; del: number };
/** Tệp đã sửa trong lượt, gộp theo đường dẫn, giữ thứ tự sửa đầu tiên. */
export function filesOf(steps: AStep[]): FileSum[] {
  const m = new Map<string, FileSum>();
  for (const s of steps) if (s.k === "tool" && s.diff && s.ok !== false) {
    const f = m.get(s.diff.path) ?? { path: s.diff.path, add: 0, del: 0 };
    m.set(s.diff.path, { ...f, add: f.add + s.diff.add, del: f.del + s.diff.del });
  }
  return [...m.values()];
}
export const sumOf = (fs: FileSum[]) => fs.reduce((a, f) => ({ add: a.add + f.add, del: a.del + f.del }),
  { add: 0, del: 0 });

// Công cụ chỉ để xem, và lệnh chỉ để dò: báo lỗi là "không thấy", không phải một việc hỏng.
const LOOK = /^(read_|list_|grep|search|glob|load_skill|browser_(read|console|screenshot)|fs_(read|list|search)|code_)/;
const PROBE = new Set(["grep", "rg", "ls", "cat", "test", "[", "which", "find", "head", "tail", "diff", "command", "stat",
  "file", "pgrep", "lsof", "curl", "type"]);
const words = (cmd: string) => {
  // Bỏ "cd …&&" và biến môi trường đứng trước: "cd app && CI=1 npm test" là lệnh npm test.
  const last = cmd.trim().split(/\s*(?:&&|;|\n)\s*/).filter((x) => x && !/^(cd|export|set|source)\b/.test(x)).at(-1);
  return (last ?? "").split(/\s+/).filter((w) => !/^[A-Za-z_]\w*=/.test(w));
};
const cmdOf = (t: ToolStep) => {
  const c = t.input.command ?? t.input.cmd;
  return typeof c === "string" ? c : null;
};
/** Hai bước cùng khóa là hai lần làm cùng một việc: chạy lại cùng lệnh, sửa lại cùng tệp. */
const keyOf = (t: ToolStep) => {
  const c = cmdOf(t);
  if (c !== null) return `$ ${words(c).slice(0, 2).join(" ")}`;
  const p = t.diff?.path ?? t.input.path;
  return typeof p === "string" ? `${t.name.replace(/^(write|edit)_/, "")} ${p}` : t.name;
};
/** Bước hỏng mà về sau không có lần làm lại nào thành công. */
export function failedOf(steps: AStep[]): ToolStep[] {
  const tools = steps.filter((s): s is ToolStep => s.k === "tool" && !hasCard(s.name));
  return tools.filter((t, i) => {
    if (t.ok !== false || LOOK.test(t.name)) return false;
    const c = cmdOf(t);
    if (c !== null && PROBE.has(words(c)[0] ?? "")) return false;
    const k = keyOf(t);
    return !tools.slice(i + 1).some((u) => u.ok === true && keyOf(u) === k);
  });
}

/** Danh sách việc lúc đang làm: việc đang làm và hai việc kế tiếp; phần trước đó gói vào số đếm.
 *  Danh sách chỉ có ba việc thì hiện cả. */
export function planWindow(plan: PlanItem[]): { from: number; items: PlanItem[]; done: number } {
  const done = plan.filter((p) => p.status === "completed").length;
  if (plan.length <= 3) return { from: 0, items: plan, done };
  let from = plan.findIndex((p) => p.status === "in_progress");
  if (from < 0) from = plan.findIndex((p) => p.status !== "completed");
  if (from < 0) from = Math.max(0, plan.length - 1);
  return { from, items: plan.slice(from, from + 3), done };
}

/** Phần của nhóm Orchestra trong dòng gọn; bad: có nhánh hỏng hay chưa xong. */
export type TeamPart = { text: string; bad: boolean };
export type Fold = {
  files: FileSum[]; failed: ToolStep[]; left: PlanItem[]; done: number; total: number;
  /** Có phần hỏng hay dở dang: phần đó nói trước và ở lại dưới dòng gọn. */
  bad: boolean;
};
export function foldOf(p: { steps: AStep[]; plan?: PlanItem[]; team?: TeamPart | null }): Fold {
  const files = filesOf(p.steps), failed = failedOf(p.steps), plan = p.plan ?? [];
  const left = plan.filter((x) => x.status !== "completed");
  return { files, failed, left, done: plan.length - left.length, total: plan.length,
    bad: failed.length > 0 || left.length > 0 || !!p.team?.bad };
}
type Tf = (s: string, o: Record<string, string | number>) => string;
/** Các mẩu của dòng gọn theo thứ tự; rỗng thì lượt không có dòng nào. */
export function foldText(f: Fold, team: TeamPart | null, tf: Tf): string[] {
  const failed = f.failed.length ? tf("{n} bước lỗi", { n: f.failed.length }) : "";
  const files = f.files.length ? tf("{n} tệp đã đổi", { n: f.files.length }) : "";
  const plan = !f.total ? "" : f.left.length ? tf("{done}/{total} việc", { done: f.done, total: f.total })
    : tf("{n} việc đã xong", { n: f.total });
  const parts = f.bad
    ? [failed, team?.bad ? team.text : "", f.left.length ? plan : "", files, f.left.length ? "" : plan,
      team && !team.bad ? team.text : ""]
    : [files, plan, team?.text ?? ""];
  return parts.filter(Boolean);
}
/** Số hàng tệp hiện khi mở dòng gọn; dài hơn thì có nút "Hiện thêm". */
export const FILE_ROWS = 8;
/** Số hàng hỏng hay dở dang ở lại dưới dòng gọn mà không cần bấm. */
export const REST_ROWS = 6;
