// Dạng dữ liệu của Autopilot như máy chủ trả về (server/tasks.ts).
import type { OrchState } from "../../shared/orchestra";

export type Schedule = {
  kind: "once" | "hourly" | "daily" | "weekdays" | "weekly" | "cron"; time?: string; weekday?: number; every?: number;
  at?: string; cron?: string; tz: string;
};
export type BrowserPref = "auto" | "synchro" | "user";
export type Engine = "chat" | "code";
export type Last = { run: string; status: string; at: number; chat?: number } | null;
export type Task = {
  id: string; title: string; prompt: string; schedule: Schedule; model: string | null; enabled: boolean;
  next_run_at: number | null; last_run_at: number | null; created_at: number; runs: number; browser: BrowserPref;
  memory: boolean; email: boolean; wait_since: number | null; retries: number; last: Last; pending: number;
  engine: Engine; sid: string | null; relogin: string | null;
};
// chat: đoạn chat máy chủ đã tạo cho kết quả (mở ra hỏi tiếp được).
export type Item = {
  run: string; task: string; title: string; at: number; read: boolean; status: string; text: string; error?: string;
  kind?: "task" | "notice" | "action"; link?: string; note?: string; model?: string; proposals?: number;
  waiting?: number; chat?: number; orch?: OrchState; relogin?: boolean;
};
/** Mở kết quả thành đoạn chat: chat = đoạn chat máy chủ đã tạo; chưa có (kết quả cũ) thì dựng đoạn chat mới từ chữ
 *  của kết quả. */
export type OpenChat = (title: string, text: string, chat?: number, art?: string) => void;
export type Proposal = { id: string; task: string | null; taskTitle: string | null; run: string | null; kind: "skill" | "action" | "site" | "tool"; title: string; summary: string; payload: Record<string, unknown>; status: "pending" | "running" | "done" | "failed" | "rejected"; result: string | null; at: number; decidedAt: number | null };
export type Plan = { title: string; prompt: string; schedule: Schedule; browser: BrowserPref; engine: Engine; approvals: string[]; needs: string[] };
export type RunEv = { seq: number; at: number; kind: string; text: string };
