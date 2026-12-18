"use client";
// Các công cụ Speech ở thanh bên (chỉ hiện khi đang ở mục Speech): tách khỏi trang chủ để danh mục công cụ (speech/data.ts, hơn 30 KB)
// chỉ tải khi mở Speech, không nằm trong phần tải đầu (blueprint B3.3).
import { useLayoutEffect } from "react";
import { TOOL_ICON } from "./toolicons";
import { TOOLS, toolOn, type SpeechTool } from "../../shared/speech/data";
import { usePlanFailed, type Plan } from "./client";

export function SpeechSideTools({ plan, tool, pick, onShown }: {
  plan: Plan | null; tool: SpeechTool; pick: (t: SpeechTool) => void;
  /** Các hàng đã vào trang (trước khi vẽ): nhóm ở thanh bên trải ra từ lúc này. */
  onShown?: () => void;
}) {
  // Chờ cả gói Speech: chưa có gói thì chưa biết công cụ nào bật, danh sách còn rỗng và các hàng sẽ hiện sau.
  const failed = usePlanFailed();
  useLayoutEffect(() => { if (plan || failed) onShown?.(); }, [plan, failed, onShown]);
  return <>{TOOLS.filter((t) => t.k !== "home" && toolOn(plan, t.k)).map((t) => { const Ic = TOOL_ICON[t.k]; return <button key={t.k} data-nav={`sp-${t.k}`} className={`nav-item ${tool === t.k ? "active" : ""}`} onClick={() => pick(t.k)}><Ic size={16} />{t.label}</button>; })}</>;
}
