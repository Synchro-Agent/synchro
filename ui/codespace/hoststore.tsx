"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Kho trạng thái và các tầng React mà Obsidian Prism đọc ở cửa sổ chủ nhà, theo đúng hình dạng của workbench/replica.js:
// - kho kiểu redux (prop `store` có getState/subscribe trên cây React): ui-runtime.js đi ngược fiber từ khung hội thoại,
//   ô soạn, hàng phiên để lấy tên người dùng, phiên đang mở và phiên nào đang chạy (vầng sáng, linh vật, hạn mức);
// - đối tượng dịch vụ hội thoại (getUserStatus, getAllCascadeTrajectories, getCascadeTrajectory,
//   retrieveUserQuotaSummary) trên một Provider của cây React, như chủ nhà gốc: renderer-rpc-adapter.mjs và
//   home-studio-panel.js của Prism tìm nó để đọc bản ghi mức dùng; mỗi phương thức hỏi /api/code/prism/ls
//   (server/prismls.ts dựng từ bản ghi lượt chạy của Synchro);
// - nhánh `sidePanel` của kho và context openUrlInBrowserPane: khung bên phải mà trang xem tệp Omni của Prism mở thẻ
//   trong đó (ui/codespace/webtabs.ts);
// - bốn tầng của bảng chọn model (bảng, popover, hội thoại, toàn cục) bọc cả nút chọn lẫn bảng, cho thanh mức nỗ lực
//   và bảng tuần hoàn của Prism (bảng tuần hoàn đọc danh sách model từ chính nút chọn).
// Mã hội thoại Prism thấy là GUID suy ra từ mã phiên (shared/prismid.ts), vì Prism bỏ qua mọi mã không phải GUID.
// Mọi giá trị lấy từ dữ liệu sẵn có của Levitate (người dùng, phiên, danh sách model đã có); không thêm việc mới nào.
import { createContext, use, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { cascadeOf } from "../../shared/prismid";
import type { BrowserHost, SidePanel, SideStore } from "./webtabs";

type Summary = { status: number; notFullyIdle: boolean; hasActivity: boolean; hasError: boolean;
  hasRunningSubagents: boolean };
export type HostState = {
  userStatus: { name: string; email: string };
  conversation: { convoState: { type: "active"; cascadeId: string } | { type: "none" } };
  trajectorySummaries: { summaries: Record<string, Summary> };
};
export type HostStoreApi = {
  getState: () => HostState & { sidePanel: SidePanel }; subscribe: (f: () => void) => () => void;
  dispatch: (a: unknown) => unknown;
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
export function useHostStore(state: HostState, side: SideStore): HostStoreApi {
  const cur = useRef(state);
  const subs = useRef(new Set<() => void>());
  const store = useMemo<HostStoreApi>(() => {
    // Cùng một đối tượng khi không gì đổi: Prism so getState() trước và sau một hành động.
    let merged: { of: HostState; side: SidePanel; v: HostState & { sidePanel: SidePanel } } | null = null;
    return {
      getState: () => {
        const of = cur.current, sp = side.get();
        if (merged?.of !== of || merged.side !== sp) merged = { of, side: sp, v: { ...of, sidePanel: sp } };
        return merged.v;
      },
      subscribe: (f) => {
        subs.current.add(f);
        const off = side.subscribe(f);
        return () => { subs.current.delete(f); off(); };
      },
      // Chỉ nhánh sidePanel nhận hành động; hành động khác trả lại nguyên như redux khi không có reducer khớp.
      dispatch: (a) => { side.dispatch(a); return a; },
    };
  }, [side]);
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
// Prism đọc giá trị này trên fiber của Provider (omni-client.js: discoverHostBridge).
const BrowserCtx = createContext<BrowserHost | null>(null);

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
 *  của dịch vụ hội thoại và của khung mở trang web. */
export function HostStore({ browser, children }: {
  store: HostStoreApi; browser: BrowserHost; children: React.ReactNode;
}) {
  return <LsCtx value={HOST_LS}><BrowserCtx value={browser}><LsUser>{children}</LsUser></BrowserCtx></LsCtx>;
}

// ---------------------------------------------------------------- bảng chọn model

export type ModelOpt = {
  label: string; model: string; value: string; effort: string; key: string; isOrchestrator: boolean;
};
// Hàng Orchestra của bảng chọn: như lựa chọn "Orchestrator" của chủ nhà gốc (nhãn có chữ Orchestrator, Prism nhận ra
// bằng nhãn). Nhãn là mã Prism đọc, không phải chữ hiện cho người dùng (bảng chọn ghi "Orchestra"), nên không qua bản
// dịch.
const ORCH_ID = { id: "Orchestrator" } as const;
const TEAM: ModelOpt = {
  label: ORCH_ID.id, model: "levitate-orchestra", value: "levitate-orchestra", effort: "", key: "",
  isOrchestrator: true,
};
// Lựa chọn trưởng nhóm đang dùng của hàng Orchestra, như orchestratorPick của chủ nhà gốc: model là lựa chọn đang
// chọn, select đổi trưởng nhóm (và mức của nó) bằng đúng hàm chọn trưởng nhóm của bảng Levitate.
type OrchPick = { model: ModelOpt | null; select: (value: unknown, opt?: unknown) => void };
type PanelValue = {
  effortIndex: Map<string, ModelOpt[]>; modelOptions: ModelOpt[]; selectedModel: ModelOpt | null;
  orchestratorPlanners: ModelOpt[]; orchestratorDefaultPlanner: ModelOpt | null;
  orchestratorPlannerIndex: Map<string, ModelOpt[]>; orchestratorPick: OrchPick | null; groups: never[];
};
const PanelCtx = createContext<PanelValue | null>(null);
const GlobalCtx = createContext<object | null>(null);
// Tên mức theo nhãn của chủ nhà gốc ("Tên (high)"); "extra" của Synchro là "xhigh" của chủ nhà.
const EFF: Record<string, string> = {
  minimal: "minimal", low: "low", medium: "medium", high: "high", extra: "xhigh", max: "max",
};
const BACK: Record<string, string> = Object.fromEntries(Object.entries(EFF).map(([ours, host]) => [host, ours]));

type FiberModel = { key: string; name: string; efforts: readonly string[] };

/** Các lựa chọn "Tên (mức)" của từng model như danh sách lựa chọn của chủ nhà gốc, và bảng tra theo tên / nhãn. */
function optionsOf(models: FiberModel[], orch: boolean) {
  const options: ModelOpt[] = [];
  const index = new Map<string, ModelOpt[]>();
  for (const m of models) {
    const group = m.efforts.filter((e) => EFF[e]).map((e) => ({
      label: `${m.name} (${EFF[e]})`, model: `${m.key}-${EFF[e]}`, value: `${m.key}-${EFF[e]}`, effort: EFF[e],
      key: m.key, isOrchestrator: orch,
    }));
    options.push(...group);
    index.set(m.name, group);
    for (const o of group) index.set(o.label, group);
  }
  return { options, index };
}
const pickIn = (opts: ModelOpt[], key: string, effort: string) => {
  const g = opts.filter((o) => o.key === key);
  return g.find((o) => o.effort === EFF[effort]) ?? g.find((o) => o.effort === "medium") ?? g[0] ?? null;
};

function ConvLayer({ children }: { conversationId: string; placement: string; children: React.ReactNode }) {
  return <>{children}</>;
}
function PopLayer({ children }: {
  open: boolean; setIsOpen: (v: boolean) => void; setSelectedModel: (m: unknown) => void; modelOptions: ModelOpt[];
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

/** Một đối tượng cố định cho suốt đời thành phần, nội dung thay bằng giá trị mới sau mỗi lần vẽ (useLayoutEffect: chỉ
 *  giá trị đã vẽ xong). Cây React của Levitate sâu hơn 80 tầng tính từ nút chọn, quá giới hạn Prism đi ngược để biết
 *  fiber gắn trên nút là bản hiện hành hay bản thay thế (getReactFiber), nên sau khi vẽ lại Prism có thể đọc bản cũ.
 *  Cả hai bản cùng trỏ tới đối tượng cố định này nên vẫn đọc được lựa chọn hiện tại. */
function useLive<T extends object>(fresh: T): T {
  const box = useRef<T | null>(null);
  if (!box.current) box.current = { ...fresh };
  useLayoutEffect(() => { Object.assign(box.current as T, fresh); });
  return box.current;
}
/** Mảng cố định, phần tử thay tại chỗ sau mỗi lần vẽ (cùng lý do với useLive). */
function useLiveArray<T>(fresh: T[]): T[] {
  const box = useRef<T[] | null>(null);
  if (!box.current) box.current = [...fresh];
  useLayoutEffect(() => { (box.current as T[]).splice(0, (box.current as T[]).length, ...fresh); });
  return box.current;
}

/** Bốn tầng quanh nút chọn model và bảng chọn (bảng → popover → hội thoại → toàn cục, như replica.js), bọc cả nút chọn
 *  như cây React của chủ nhà gốc: thanh mức nỗ lực, bảng tuần hoàn và huy hiệu phím nhỏ của Prism đi ngược fiber từ
 *  chính nút chọn. models: các model đang hiện trong bảng cùng các mức nỗ lực của nó; leads: các model được làm trưởng
 *  nhóm Orchestra (hàng trong menu con của hàng Orchestra); pick / pickLead / pickTeam là đúng các hàm chọn của bảng
 *  Levitate. */
export function ModelFiber({ models, leads, model, effort, sid, open, setOpen, pick, team, pickTeam, pickLead,
  children }: {
  models: FiberModel[]; leads: FiberModel[]; model: string; effort: string;
  sid: number | null; open: boolean; setOpen: (v: boolean) => void;
  pick: (key: string, effort: string, keepOpen: boolean) => void;
  team: boolean; pickTeam: (keepOpen: boolean) => void;
  pickLead: (key: string, effort: string, keepOpen: boolean) => void; children: React.ReactNode;
}) {
  const { options, index } = useMemo(() => {
    const o = optionsOf(models, false);
    return { options: [...o.options, TEAM], index: o.index };
  }, [models]);
  const planners = useMemo(() => optionsOf(leads, true), [leads]);
  const selected = useMemo(() => (team ? TEAM : pickIn(options, model, effort)), [options, model, effort, team]);
  // Trưởng nhóm đang dùng: model đang chọn khi Orchestra bật (bảng Levitate giữ trưởng nhóm ở model đang chọn), không
  // thì trưởng nhóm mặc định của hàng Orchestra (model viết code đầu tiên, như hàng Orchestra hiện khi chưa chọn).
  const lead = useMemo(() => {
    const def = planners.options.length ? pickIn(planners.options, planners.options[0].key, "medium") : null;
    const cur = team ? pickIn(planners.options, model, effort) : null;
    return { def, cur: cur ?? def };
  }, [planners, team, model, effort]);
  // Prism gọi hàm chọn của chủ nhà khi kéo thanh mức hay bấm một hàng model; bảng giữ mở trừ khi Prism báo đóng
  // (keepOpen === false), như khi chủ nhà gốc chọn mà không đóng bảng.
  const choose = useMemo(() => (m: unknown, keepOpen = true) => {
    const label = typeof m === "string" ? m : (m as { label?: string } | null)?.label;
    if (label === TEAM.label) return pickTeam(keepOpen !== false);
    const o = options.find((x) => x.label === label);
    if (o) pick(o.key, BACK[o.effort] ?? "medium", keepOpen !== false);
  }, [options, pick, pickTeam]);
  // Prism truyền value của lựa chọn (hay chính lựa chọn); chọn trưởng nhóm giữ bảng mở như menu con của chủ nhà.
  const selectLead = (value: unknown, opt?: unknown) => {
    const want = (opt as ModelOpt | undefined)?.value ?? value;
    const o = planners.options.find((x) => x.value === want || x.label === want || x.model === want);
    if (o) pickLead(o.key, BACK[o.effort] ?? "medium", true);
  };
  const leadRef = useRef(selectLead);
  useLayoutEffect(() => { leadRef.current = selectLead; });
  const livePick = useLive<OrchPick>({ model: lead.cur, select: (v, o) => leadRef.current(v, o) });
  const orchPick = planners.options.length ? livePick : null;
  // Lựa chọn đang dùng chỉ nằm ở tầng bảng (đối tượng cố định, xem useLive); tầng popover không mang selectedModel vì
  // props của nó là đối tượng mới mỗi lần vẽ và Prism đọc tầng popover trước tầng bảng.
  const liveOptions = useLiveArray(options);
  const panel = useLive<PanelValue>({
    effortIndex: index, modelOptions: liveOptions, selectedModel: selected, orchestratorPlanners: planners.options,
    orchestratorDefaultPlanner: lead.def, orchestratorPlannerIndex: planners.index, orchestratorPick: orchPick,
    groups: [],
  });
  const chooseRef = useRef(choose);
  useLayoutEffect(() => { chooseRef.current = choose; });
  const global = useLive({
    // Thứ tự tham số như chủ nhà gốc: nhãn, mã hội thoại, có giữ bảng mở không.
    setModelConfigByLabelForConversation: (label: string, _cid?: string, keepOpen?: boolean) =>
      chooseRef.current(label, keepOpen),
    modelOptions: liveOptions, orchestratorPlanners: planners.options, orchestratorDefaultPlanner: lead.def,
    orchestratorPlannerIndex: planners.index,
  });
  const setSelected = useMemo(() => (m: unknown) => chooseRef.current(m, false), []);
  return (
    <GlobalCtx value={global}>
      <ConvLayer conversationId={sid !== null ? cascadeOf(sid) : ""} placement="top-start">
        <PopLayer open={open} setIsOpen={setOpen} setSelectedModel={setSelected} modelOptions={liveOptions}>
          <PanelCtx value={panel}>{children}</PanelCtx>
        </PopLayer>
      </ConvLayer>
    </GlobalCtx>
  );
}
