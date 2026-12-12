"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Kho trạng thái và các tầng React mà Obsidian Prism đọc ở cửa sổ chủ nhà, theo đúng hình dạng của workbench/replica.js:
// - kho kiểu redux (prop `store` có getState/subscribe trên cây React): ui-runtime.js đi ngược fiber từ khung hội thoại,
//   ô soạn, hàng phiên để lấy tên người dùng, phiên đang mở và phiên nào đang chạy (vầng sáng, linh vật, hạn mức);
// - đối tượng dịch vụ hội thoại (getUserStatus, getAllCascadeTrajectories, getCascadeTrajectory,
//   retrieveUserQuotaSummary) trên một Provider của cây React, như chủ nhà gốc: renderer-rpc-adapter.mjs và
//   home-studio-panel.js của Prism tìm nó để đọc bản ghi mức dùng; mỗi phương thức hỏi /api/code/prism/ls
//   (server/prismls.ts dựng từ bản ghi lượt chạy của Synchro);
// - bốn tầng của bảng chọn model (bảng, popover, hội thoại, toàn cục) cho thanh mức nỗ lực và bảng chọn model của Prism.
// Mã hội thoại Prism thấy là GUID suy ra từ mã phiên (shared/prismid.ts), vì Prism bỏ qua mọi mã không phải GUID.
// Mọi giá trị lấy từ dữ liệu sẵn có của Levitate (người dùng, phiên, danh sách model đã có); không thêm việc mới nào.
import { createContext, use, useEffect, useMemo, useRef } from "react";
import { cascadeOf } from "../../shared/prismid";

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
    summaries[cascadeOf(id)] = { status: run ? RUNNING : IDLE, notFullyIdle: run, hasActivity: run, hasError: false,
      hasRunningSubagents: sub };
  };
  for (const id of running) put(id, true, false);
  if (sid !== null) put(sid, busy || running.includes(sid), busy && team);
  return {
    userStatus: { name: me?.name ?? "", email: me?.email ?? "" },
    conversation: { convoState: sid !== null ? { type: "active", cascadeId: cascadeOf(sid) } : { type: "none" } },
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

// ---------------------------------------------------------------- dịch vụ hội thoại

type Json = Record<string, unknown>;
export type HostLs = {
  getUserStatus: (req?: Json) => Promise<Json>;
  getAllCascadeTrajectories: (req?: Json) => Promise<Json>;
  getCascadeTrajectory: (req: { cascadeId: string }) => Promise<Json>;
  retrieveUserQuotaSummary: (req?: Json) => Promise<Json>;
};
const LsCtx = createContext<HostLs | null>(null);

async function lsCall(method: string, body: Json): Promise<Json> {
  const r = await fetch("/api/code/prism/ls", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, body }), cache: "no-store" });
  // Như dịch vụ của chủ nhà gốc: lỗi là một promise bị từ chối, Prism tự bắt và hiện trạng thái chờ / thử lại.
  if (!r.ok) throw new Error(`${method}: ${r.status}`);
  return r.json() as Promise<Json>;
}
const HOST_LS: HostLs = {
  getUserStatus: (req = {}) => lsCall("getUserStatus", req),
  getAllCascadeTrajectories: (req = {}) => lsCall("getAllCascadeTrajectories", req),
  getCascadeTrajectory: (req) => lsCall("getCascadeTrajectory", req),
  retrieveUserQuotaSummary: (req = {}) => lsCall("retrieveUserQuotaSummary", req),
};

/** Tầng đọc dịch vụ hội thoại từ context, bọc mọi mốc Prism đi ngược fiber (ui-runtime.js ensureHooks đọc dịch vụ ở
 *  danh sách context của tổ tiên các mốc đó). */
function LsUser({ children }: { children: React.ReactNode }) {
  use(LsCtx);
  return <>{children}</>;
}

/** Tầng mang prop `store` như Provider của react-redux ở chủ nhà gốc (Prism tìm prop này trên fiber), cùng Provider
 *  của dịch vụ hội thoại. */
export function HostStore({ children }: { store: HostStoreApi; children: React.ReactNode }) {
  return <LsCtx value={HOST_LS}><LsUser>{children}</LsUser></LsCtx>;
}

// ---------------------------------------------------------------- bảng chọn model

export type ModelOpt = { label: string; model: string; effort: string; key: string; isOrchestrator: boolean };
// Hàng Orchestra của bảng chọn: như lựa chọn "Orchestrator" của chủ nhà gốc (nhãn có chữ Orchestrator, Prism nhận ra
// bằng nhãn), không có mức nỗ lực riêng nên thanh mức của Prism ẩn khi nó đang được chọn. Nhãn là mã Prism đọc, không
// phải chữ hiện cho người dùng (bảng chọn ghi "Orchestra"), nên không qua bản dịch.
const ORCH_ID = { id: "Orchestrator" } as const;
const TEAM: ModelOpt = {
  label: ORCH_ID.id, model: "levitate-orchestra", effort: "", key: "", isOrchestrator: true,
};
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
export function ModelFiber({ models, model, effort, sid, open, setOpen, pick, team, pickTeam, children }: {
  models: { key: string; name: string; efforts: readonly string[] }[]; model: string; effort: string;
  sid: number | null; open: boolean; setOpen: (v: boolean) => void;
  pick: (key: string, effort: string, keepOpen: boolean) => void;
  team: boolean; pickTeam: (keepOpen: boolean) => void; children: React.ReactNode;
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
    options.push(TEAM);
    return { options, index };
  }, [models]);
  const selected = useMemo(() => {
    if (team) return TEAM;
    const g = options.filter((o) => o.key === model);
    return g.find((o) => o.effort === EFF[effort]) ?? g.find((o) => o.effort === "medium") ?? g[0] ?? null;
  }, [options, model, effort, team]);
  // Prism gọi hàm chọn của chủ nhà khi kéo thanh mức hay bấm một hàng model; bảng giữ mở trừ khi Prism báo đóng
  // (keepOpen === false), như khi chủ nhà gốc chọn mà không đóng bảng.
  const choose = useMemo(() => (m: unknown, keepOpen = true) => {
    const label = typeof m === "string" ? m : (m as { label?: string } | null)?.label;
    if (label === TEAM.label) return pickTeam(keepOpen !== false);
    const o = options.find((x) => x.label === label);
    if (o) pick(o.key, BACK[o.effort] ?? "medium", keepOpen !== false);
  }, [options, pick, pickTeam]);
  const panel = useMemo<PanelValue>(() => ({
    effortIndex: index, modelOptions: options, selectedModel: selected, orchestratorPlanners: [],
    orchestratorDefaultPlanner: null, orchestratorPlannerIndex: new Map(), groups: [],
  }), [index, options, selected]);
  const global = useMemo(() => ({
    // Thứ tự tham số như chủ nhà gốc: nhãn, mã hội thoại, có giữ bảng mở không.
    setModelConfigByLabelForConversation: (label: string, _cid?: string, keepOpen?: boolean) =>
      choose(label, keepOpen),
    modelOptions: options, orchestratorPlanners: [], orchestratorDefaultPlanner: null,
    orchestratorPlannerIndex: new Map(),
  }), [choose, options]);
  return (
    <GlobalCtx value={global}>
      <ConvLayer conversationId={sid !== null ? cascadeOf(sid) : ""} placement="top-start">
        <PopLayer open={open} setIsOpen={setOpen} setSelectedModel={(m) => choose(m, false)} modelOptions={options}
          selectedModel={selected}>
          <PanelCtx value={panel}>{children}</PanelCtx>
        </PopLayer>
      </ConvLayer>
    </GlobalCtx>
  );
}
