"use client";
// Nhật ký của một lần chạy (giữ 7 ngày): đang chạy thì hỏi lại đều đặn, xong rồi thì tải một lần.
import { useEffect, useMemo, useRef, useState } from "react";
import { parseOrch } from "../../shared/orchestra";
import { noteFlow } from "../orchflows";
import { api } from "./api";
import type { Item, RunEv } from "./types";

const EVERY = 3000;

/** onEnd: lần chạy vừa xong, danh sách nên tải lại. */
export function useRunLog(x: Pick<Item, "run" | "status">, onEnd: () => void): RunEv[] | null {
  const [got, setGot] = useState<{ run: string; events: RunEv[] } | null>(null), live = x.status === "running";
  // Trang vẽ lại thì hàm báo xong là hàm mới: giữ ở ref để không phải bắt đầu hỏi lại từ đầu.
  const ended = useRef(onEnd);
  useEffect(() => { ended.current = onEnd; });
  useEffect(() => {
    let stop = false, busy = false, all: RunEv[] = [];
    const load = async () => {
      if (busy || (live && document.hidden)) return;
      busy = true;
      try {
        const { run } = await api<{ run: { events: RunEv[]; status: string } }>("GET",
          `/api/runs/${x.run}?json=1&after=${all.at(-1)?.seq ?? 0}`);
        if (stop) return;
        all = [...all, ...run.events];
        setGot({ run: x.run, events: all });
        if (live && run.status !== "running") ended.current();
      } catch (e) {
        // Nhật ký chỉ là phần thêm, chữ kết quả đã có sẵn: không tải được thì để trống. Đang chạy thì lát nữa hỏi lại.
        console.warn("[autopilot] chưa tải được nhật ký", x.run, e);
        if (!stop && !live) setGot({ run: x.run, events: [] });
      } finally { busy = false; }
    };
    void load();
    if (!live) return () => { stop = true; };
    const t = setInterval(() => void load(), EVERY), back = () => void load();
    document.addEventListener("visibilitychange", back);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [x.run, live]);
  return got?.run === x.run ? got.events : null;
}

/** Nhóm Orchestra của lần chạy: đang chạy thì bản chụp mới nhất trong nhật ký, xong thì bản đã lưu cùng kết quả. */
export function useRunOrch(x: Item, events: RunEv[] | null) {
  const last = events?.findLast((e) => e.kind === "orch")?.text, live = x.status === "running";
  const orch = useMemo(() => x.orch ?? (last ? parseOrch(last) : null), [x.orch, last]);
  useEffect(() => {
    if (orch) noteFlow(`run-${x.run}`, { chat: `autopilot:${x.run}`, state: orch, live });
  }, [orch, x.run, live]);
  return orch;
}
