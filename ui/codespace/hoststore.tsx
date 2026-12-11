"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Kho trạng thái và các tầng React mà Obsidian Prism đọc ở cửa sổ chủ nhà, theo đúng hình dạng của workbench/replica.js:
// - kho kiểu redux (prop `store` có getState/subscribe trên cây React): ui-runtime.js đi ngược fiber từ khung hội thoại,
//   ô soạn, hàng phiên để lấy tên người dùng, phiên đang mở và phiên nào đang chạy (vầng sáng, linh vật, hạn mức);
// - bốn tầng của bảng chọn model (bảng, popover, hội thoại, toàn cục) cho thanh mức nỗ lực và bảng chọn model của Prism.
// Mọi giá trị lấy từ dữ liệu sẵn có của Levitate (người dùng, phiên, danh sách model đã có); không thêm việc mới nào.
import { createContext, useEffect, useMemo, useRef } from "react";

type Summary = { status: number; notFullyIdle: boolean; hasActivity: boolean; hasError: boolean;
  hasRunningSubagents: boolean };
export type HostState = {
  userStatus: { name: string; email: string };
  conversation: { convoState: { type: "active"; cascadeId: string } | { type: "none" } };
  trajectorySummaries: { summaries: Record<string, Summary> };
};
export type HostStoreApi = {
  getState: () => HostState; subscribe: (f: () => void) => () => void; dispatch: (a: unknown) => unknown;
};

// Mã trạng thái lượt của chủ nhà gốc mà ui-runtime.js so: 2 đang chạy, 1 rảnh.
const RUNNING = 2, IDLE = 1;

/** Dựng trạng thái từ người dùng, phiên đang mở và các phiên đang chạy. */
export function hostState(me: { name?: string | null; email?: string | null } | null, sid: number | null,
  running: number[], busy: boolean, team: boolean): HostState {
  const summaries: Record<string, Summary> = {};
  const put = (id: number, run: boolean, sub: boolean) => {
    summaries[String(id)] = { status: run ? RUNNING : IDLE, notFullyIdle: run, hasActivity: run, hasError: false,
      hasRunningSubagents: sub };
  };
  for (const id of running) put(id, true, false);
  if (sid !== null) put(sid, busy || running.includes(sid), busy && team);
  return {
    userStatus: { name: me?.name ?? "", email: me?.email ?? "" },
    conversation: { convoState: sid !== null ? { type: "active", cascadeId: String(sid) } : { type: "none" } },
    trajectorySummaries: { summaries },
  };
}

/** Kho ổn định suốt đời trang; trạng thái mới thì báo cho người đăng ký (Prism tự gom nhịp báo). */
export function useHostStore(state: HostState): HostStoreApi {
  const cur = useRef(state);
  const subs = useRef(new Set<() => void>());
  const store = useMemo<HostStoreApi>(() => ({
    getState: () => cur.current,
    subscribe: (f) => { subs.current.add(f); return () => { subs.current.delete(f); }; },
    // Chủ nhà không nhận hành động nào từ Prism qua kho: trả lại nguyên hành động như redux khi không có reducer khớp.
    dispatch: (a) => a,
  }), []);
  useEffect(() => {
    cur.current = state;
    for (const f of [...subs.current]) {
      try { f(); } catch (e) { console.warn("[code-space] người nghe kho trạng thái lỗi", e); }
    }
  }, [state]);
  return store;
}

/** Tầng mang prop `store` như Provider của react-redux ở chủ nhà gốc (Prism tìm prop này trên fiber). */
export function HostStore({ children }: { store: HostStoreApi; children: React.ReactNode }) {
  return <>{children}</>;
}

// ---------------------------------------------------------------- bảng chọn model

export type ModelOpt = { label: string; model: string; effort: string; key: string; isOrchestrator: false };
type PanelValue = {
  effortIndex: Map<string, ModelOpt[]>; modelOptions: ModelOpt[]; selectedModel: ModelOpt | null;
  orchestratorPlanners: ModelOpt[]; orchestratorDefaultPlanner: null; orchestratorPlannerIndex: Map<string, ModelOpt[]>;
  groups: never[];
};
const PanelCtx = createContext<PanelValue | null>(null);
const GlobalCtx = createContext<object | null>(null);
// Tên mức theo nhãn của chủ nhà gốc ("Tên (high)"); "extra" của Synchro là "xhigh" của chủ nhà.
const EFF: Record<string, string> = { low: "low", medium: "medium", high: "high", extra: "xhigh", max: "max" };
const BACK: Record<string, string> = { low: "low", medium: "medium", high: "high", xhigh: "extra", max: "max" };

function ConvLayer({ children }: { conversationId: string; placement: string; children: React.ReactNode }) {
  return <>{children}</>;
}
function PopLayer({ children }: {
  open: boolean; setIsOpen: (v: boolean) => void; setSelectedModel: (m: unknown) => void; modelOptions: ModelOpt[];
  selectedModel: ModelOpt | null; children: React.ReactNode;
}) {
  return <>{children}</>;
}

/** Bốn tầng quanh model-selector-panel (bảng → popover → hội thoại → toàn cục, như replica.js). models: các model
 *  đang hiện trong bảng cùng các mức nỗ lực của nó; pick đổi model và mức bằng đúng hàm chọn của bảng Levitate. */
export function ModelFiber({ models, model, effort, sid, open, setOpen, pick, children }: {
  models: { key: string; name: string; efforts: readonly string[] }[]; model: string; effort: string;
  sid: number | null; open: boolean; setOpen: (v: boolean) => void; pick: (key: string, effort: string) => void;
  children: React.ReactNode;
}) {
  const { options, index } = useMemo(() => {
    const options: ModelOpt[] = [];
    const index = new Map<string, ModelOpt[]>();
    for (const m of models) {
      const group = m.efforts.filter((e) => EFF[e]).map((e) => ({
        label: `${m.name} (${EFF[e]})`, model: `${m.key}-${EFF[e]}`, effort: EFF[e], key: m.key,
        isOrchestrator: false as const,
      }));
      options.push(...group);
      index.set(m.name, group);
      for (const o of group) index.set(o.label, group);
    }
    return { options, index };
  }, [models]);
  const selected = useMemo(() => {
    const g = options.filter((o) => o.key === model);
    return g.find((o) => o.effort === EFF[effort]) ?? g.find((o) => o.effort === "medium") ?? g[0] ?? null;
  }, [options, model, effort]);
  const choose = useMemo(() => (m: unknown) => {
    const label = typeof m === "string" ? m : (m as { label?: string } | null)?.label;
    const o = options.find((x) => x.label === label);
    if (o) pick(o.key, BACK[o.effort] ?? "medium");
  }, [options, pick]);
  const panel = useMemo<PanelValue>(() => ({
    effortIndex: index, modelOptions: options, selectedModel: selected, orchestratorPlanners: [],
    orchestratorDefaultPlanner: null, orchestratorPlannerIndex: new Map(), groups: [],
  }), [index, options, selected]);
  const global = useMemo(() => ({
    setModelConfigByLabelForConversation: (_cid: string, label: string) => choose(label),
    modelOptions: options, orchestratorPlanners: [], orchestratorDefaultPlanner: null,
    orchestratorPlannerIndex: new Map(),
  }), [choose, options]);
  return (
    <GlobalCtx value={global}>
      <ConvLayer conversationId={sid !== null ? String(sid) : ""} placement="top-start">
        <PopLayer open={open} setIsOpen={setOpen} setSelectedModel={choose} modelOptions={options}
          selectedModel={selected}>
          <PanelCtx value={panel}>{children}</PanelCtx>
        </PopLayer>
      </ConvLayer>
    </GlobalCtx>
  );
}
