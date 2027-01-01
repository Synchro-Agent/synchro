"use client";
// Các công cụ Speech ở thanh bên, xếp theo sáu việc như hàng trên của trang Speech. Tách khỏi trang chủ để danh sách tab
// và danh mục chỉ tải khi mở Speech, không nằm trong phần tải đầu.
import { useLayoutEffect } from "react";
import type { SpeechTool } from "../../shared/speech/data";
import { useLangVer } from "../i18n";
import { PhIcon } from "../phicon";
import { usePlanFailed, type Plan } from "./client";
import { useCatalog } from "./follow";
import { nameOf } from "./help";
import { setSub, useSubs } from "./place";
import { JOBS, openTabs, tabOf } from "./tabs";

export function SpeechSideTools({ plan, tool, pick, onShown }: {
  plan: Plan | null; tool: SpeechTool; pick: (t: SpeechTool) => void;
  /** Các hàng đã vào trang (trước khi vẽ): nhóm ở thanh bên trải ra từ lúc này. */
  onShown?: () => void;
}) {
  useLangVer();
  // Chờ cả gói Speech: chưa có gói thì chưa biết công cụ nào bật, các hàng sẽ đổi ngay sau khi hiện.
  const failed = usePlanFailed(), ready = !!plan || failed, tabs = openTabs(plan, useCatalog().more);
  const subs = useSubs(), open = tool === "home" ? undefined : tabOf(tabs, tool, subs[tool]);
  useLayoutEffect(() => { if (ready) onShown?.(); }, [ready, onShown]);
  if (!ready) return null;
  return <>{JOBS.map((j) => {
    const l = tabs.filter((t) => t.job === j.k);
    return l.length > 0 && <div key={j.k} role="group" aria-label={nameOf(j)}>
      <span className="nav-job" aria-hidden>{nameOf(j)}</span>
      {l.map((t) => <button key={t.k} data-nav={`sp-${t.k}`} className={`nav-item ${t === open ? "active" : ""}`}
        data-notr={t.tool === "more" || undefined} onClick={() => { if (t.sub) setSub(t.tool, t.sub); pick(t.tool); }}>
        <PhIcon ph={t.icon} size={16} />{nameOf(t)}</button>)}
    </div>;
  })}</>;
}
