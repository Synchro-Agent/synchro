// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần tính của sơ đồ nhóm Orchestra trong Levitate: các giai đoạn theo thứ tự và tình trạng từng giai đoạn, phần nào
// đang chờ phần nào, và tách bản vá một phần đã nộp thành từng tệp. Không React, không gọi mạng.
import { ORCH_ENDED, type OrchState, type OrchTaskView } from "../../../shared/orchestra";
import { cellOf, leadCell, type Cell } from "../../orchtext";

export type PhaseKey = "plan" | "work" | "review" | "final";
export type Phase = { k: PhaseKey; cell: Cell };

/** Tình trạng của một phần trên thẻ: như ô của thẻ chung, thêm bản vá chưa vào dự án. */
export const partCell = (t: OrchTaskView): Cell => cellOf(t);
/** Phần còn cần người xem để ý sau khi nhóm xong: hỏng, bị bỏ, bản vá đụng nhau hay chưa vào dự án. */
export const partBad = (t: OrchTaskView) => ["fail", "skip", "conflict"].includes(cellOf(t));

/**
 * Các giai đoạn theo thứ tự thời gian. live: lượt còn chạy; hold: lượt đang chờ người dùng (duyệt, chọn phương án).
 * Nhóm chuẩn bị chất liệu không có bước chia việc hay duyệt: cả nhóm và trưởng nhóm làm song song.
 */
export function phasesOf(s: OrchState, live: boolean, hold = false): Phase[] {
  const lead = hold && leadCell(s, live) === "run" ? "hold" : leadCell(s, live);
  if (s.kind === "material") {
    const busy = s.tasks.some((t) => ["wait", "run"].includes(cellOf(t)));
    return [{ k: "work", cell: s.phase === "stopped" && busy ? "stop" : busy ? "run" : "done" },
      { k: "final", cell: lead }];
  }
  const ks: PhaseKey[] = ["plan", "work", "review", "final"];
  // Dừng hay hỏng: giai đoạn đang dở là giai đoạn đầu tiên chưa có dấu vết đã qua.
  const log = s.log ?? [], left = s.tasks.some((t) => t.status !== "done");
  const broke: PhaseKey = !s.tasks.length ? "plan" : log.some((l) => l.k === "final") ? "final"
    : log.some((l) => l.k === "review") && !left ? "review" : "work";
  const ended = s.phase === "stopped" || s.phase === "failed";
  const at = s.phase === "stopped" || s.phase === "failed" ? broke
    : s.phase === "approval" || s.phase === "done" ? "final" : s.phase;
  const i = ks.indexOf(at);
  // Cả nhóm đã làm qua mà còn phần hỏng hay chưa vào dự án thì không phải là xong trọn.
  const bad = s.tasks.filter(partBad).map(cellOf);
  const past = (k: PhaseKey): Cell => (k !== "work" || !bad.length ? "done"
    : bad.every((c) => c === "conflict") ? "conflict" : "fail");
  return ks.map((k, n) => ({ k, cell: n < i ? past(k) : n > i ? (ended ? "skip" : "wait")
    : k === "final" ? lead : ended ? (s.phase === "failed" ? "fail" : "stop") : live ? "run" : "done" }));
}

/** Ghi chú của hàng phiên khi cả nhóm đang làm (từ điển dịch lúc vẽ). */
export const TEAM_BUSY = "Nhóm đang làm";
/** Hàng của phiên theo nhóm: đang làm, chờ người dùng duyệt, hay nhóm đã nghỉ. */
export const teamRow = (s: OrchState): { state: "blocked" | null; reason: string | null } => (
  s.off || ORCH_ENDED.has(s.phase) ? { state: null, reason: null }
    : s.phase === "approval" ? { state: "blocked", reason: "Chờ bạn duyệt" } : { state: null, reason: TEAM_BUSY });

/** Tên các phần mà phần này còn phải chờ; rỗng khi nó không chờ ai. */
export function waitsFor(t: OrchTaskView, tasks: OrchTaskView[], title: (id: string) => string): string[] {
  if (t.status !== "wait") return [];
  const open = new Set(tasks.filter((x) => x.status === "wait" || x.status === "run" || x.status === "redo")
    .map((x) => x.id));
  return t.deps.filter((d) => open.has(d)).map(title);
}

export type PatchRow = { k: "add" | "del" | "at" | "ctx"; text: string };
export type PatchFile = { path: string; add: number; del: number; rows: PatchRow[] };
/** Tách bản vá (unified diff) thành từng tệp. */
export function patchFiles(diff: string): PatchFile[] {
  const out: PatchFile[] = [];
  let cur: PatchFile | null = null, from = "", inside = false;
  for (const l of diff.split("\n")) {
    if (!inside || /^(diff --git |--- (a\/|\/dev\/null))/.test(l)) {
      const a = /^--- (?:a\/)?(\S+)/.exec(l), b = /^\+\+\+ (?:b\/)?(\S+)/.exec(l);
      if (a) { from = a[1]; inside = false; continue; }
      if (b) {
        const path = b[1] === "/dev/null" ? from : b[1], had = out.find((f) => f.path === path);
        cur = had ?? { path, add: 0, del: 0, rows: [] };
        if (!had) out.push(cur);
        continue;
      }
    }
    if (l.startsWith("@@")) {
      inside = true; cur?.rows.push({ k: "at", text: l.replace(/^(@@[^@]*@@).*/, "$1") }); continue;
    }
    if (!cur || !inside || !l) continue;
    const k = l[0] === "+" ? "add" : l[0] === "-" ? "del" : l[0] === " " ? "ctx" : null;
    if (!k) { if (l[0] !== "\\") inside = false; continue; }
    if (k !== "ctx") cur[k]++;
    cur.rows.push({ k, text: l.slice(1) });
  }
  return out;
}
/** Chữ của phần đã nộp, bỏ các khối bản vá (bản vá vẽ riêng). */
export const withoutPatch = (text: string) => text.replace(/```(?:diff|patch)[^\n]*\n[\s\S]*?```/g, "").trim();
