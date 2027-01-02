"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dòng trạng thái khi agent đang điều khiển máy hay Chrome. Trong trang nó đứng sau ô soạn (Prism cần ô soạn là con đầu
// của dock); CSS đưa nó lên trên. Ruột chỉ tải khi thật sự có việc như thế.
import type { AStep, ToolStep } from "../../agentui";
import { lazyView } from "../../lazy";
import type { SpaceCtx } from "../frame/spacectx";
import { isMacStep, isWebStep } from "./steps";

type P = { c: SpaceCtx; step: ToolStep };
const MacBar = lazyView<P>(() => import("./livebars").then((m) => m.MacBar), null);
const WebBar = lazyView<P>(() => import("./livebars").then((m) => m.WebBar), null);

export const lastStep = (steps?: AStep[]): ToolStep | null =>
  steps?.findLast((s): s is ToolStep => s.k === "tool") ?? null;

export function LiveBar({ c }: { c: SpaceCtx }) {
  const step = c.busy ? c.step : null;
  if (!step) return null;
  if (isMacStep(step)) return c.desk ? <MacBar c={c} step={step} /> : null;
  return isWebStep(step) ? <WebBar key={c.sid} c={c} step={step} /> : null;
}
