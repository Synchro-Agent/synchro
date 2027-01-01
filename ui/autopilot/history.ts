"use client";
// Các lần chạy gần đây của một việc (GET /api/tasks/[id]/runs): lúc nào, xong hay chưa, mất bao lâu.
import { useEffect, useState } from "react";
import { api } from "./api";

export type RunLine = {
  run: string; at: number; end?: number; status: string; error?: string; read: boolean; chat?: number;
};
// Lật qua lại giữa các lần của một việc không phải chờ tải lại: giữ bản vừa tải trong lúc trang còn mở.
const kept = new Map<string, RunLine[]>();

/** Mới nhất trước. stamp: đổi khi việc có lần chạy mới hay một lần vừa xong. null: chưa tải xong. */
export function useRuns(task: string, stamp: string, limit = 30): RunLine[] | null {
  const [got, setGot] = useState<{ task: string; runs: RunLine[] } | null>(null);
  useEffect(() => {
    if (!task) return;
    let stop = false;
    api<{ runs: RunLine[] }>("GET", `/api/tasks/${task}/runs?limit=${limit}`).then((j) => {
      kept.set(task, j.runs);
      if (!stop) setGot({ task, runs: j.runs });
    }).catch((e) => {
      // Lịch sử chỉ là phần thêm: không tải được thì để trống, kết quả và tờ việc vẫn dùng được.
      console.warn("[autopilot] chưa tải được các lần chạy", task, e);
      if (!stop) setGot({ task, runs: kept.get(task) ?? [] });
    });
    return () => { stop = true; };
  }, [task, stamp, limit]);
  return got?.task === task ? got.runs : kept.get(task) ?? null;
}
