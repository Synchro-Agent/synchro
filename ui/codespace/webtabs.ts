"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thẻ trang web của khung bên phải, theo hợp đồng mà Obsidian Prism (omni-client.js) tìm ở chủ nhà:
//   - một giá trị context có openUrlInBrowserPane(url, { preferredTabId, targetTreeId }) và getTargetTreeId();
//   - nhánh `sidePanel` của kho trạng thái: khung của từng hội thoại, các thẻ (nội dung là customView "browser" với
//     địa chỉ và tên trang trong serializedInputs), thẻ đang chọn; Prism đặt tên thẻ và chọn lại thẻ đã mở bằng các
//     hành động sidePanel/setContent, sidePanel/setActiveTab, sidePanel/setSidePanelOpen.
// Nhánh kho này là nơi giữ thẻ thật; PaneHost (panes.tsx) vẽ từ nó. Chỉ trang xem tệp Omni (cùng origin) thành thẻ ở
// đây. Trang web khác mở ở Trình duyệt của workspace, nơi Levitate xem mọi trang web (kể cả localhost của workspace);
// không có workspace thì mở thẻ mới của trình duyệt người dùng.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { cascadeOf } from "../../shared/prismid";

type Inputs = { tabId?: string; initialUrl?: string; entryUrl?: string; pageTitle?: string };
type SideTab = {
  id: string; content: { type: string; customView?: { customPaneKey?: string; serializedInputs?: string } };
};
type SidePane = { isOpen: boolean; activeTabId: string | null; tabs: SideTab[] };
export type SidePanel = {
  conversationPanes: Record<string, SidePane>; newConversationPanes: Record<string, SidePane>; homePane: SidePane;
};
type TreeId = { kind: string; cascadeId?: string };
type Action = { type?: string; payload?: Record<string, unknown> };
export type WebTab = { id: string; url: string; title: string };

const EMPTY: SidePane = { isOpen: false, activeTabId: null, tabs: [] };
const OMNI = "/api/code/prism/omni/";
const inputsOf = (t: SideTab): Inputs => {
  try { return JSON.parse(t.content.customView?.serializedInputs ?? "{}") as Inputs; }
  catch (e) { console.warn("[code-space] thẻ web có dữ liệu hỏng", e); return {}; }
};
/** Địa chỉ của trang xem tệp Omni trên chính origin này; null với mọi địa chỉ khác. */
function viewerUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    return u.origin === location.origin && u.pathname.startsWith(OMNI) && u.pathname.endsWith("/viewer") ? raw : null;
  } catch (e) { console.info("[code-space] địa chỉ không đọc được", (e as Error).message); return null; }
}
const paneOf = (s: SidePanel, tree: TreeId | undefined): SidePane | undefined =>
  (tree?.kind === "cascadeId" ? s.conversationPanes[tree.cascadeId ?? ""] : undefined);

/** Trạng thái mới sau một hành động sidePanel/*; hành động không hiểu thì trả lại đúng đối tượng cũ, như reducer của
 *  redux, vì Prism so hai đối tượng để biết chủ nhà có nhận hay không. */
export function reduceSidePanel(s: SidePanel, a: Action): SidePanel {
  const p = a.payload ?? {}, tree = p.treeId as TreeId | undefined;
  if (tree?.kind !== "cascadeId" || !tree.cascadeId) return s;
  const cid = tree.cascadeId, pane = paneOf(s, tree) ?? EMPTY;
  const put = (next: SidePane): SidePanel => ({ ...s, conversationPanes: { ...s.conversationPanes, [cid]: next } });
  const tabId = typeof p.tabId === "string" ? p.tabId : "";
  if (a.type === "sidePanel/setContent") {
    const content = p.content as SideTab["content"] | undefined;
    if (!tabId || content?.type !== "customView" || content.customView?.customPaneKey !== "browser") return s;
    const tab: SideTab = { id: tabId, content };
    if (!viewerUrl(inputsOf(tab).initialUrl)) return s;
    const tabs = pane.tabs.some((t) => t.id === tabId) ? pane.tabs.map((t) => (t.id === tabId ? tab : t))
      : [...pane.tabs, tab];
    return put({ tabs, isOpen: true, activeTabId: p.background === true ? pane.activeTabId ?? tabId : tabId });
  }
  if (a.type === "sidePanel/setActiveTab") {
    if (pane.activeTabId === tabId || !pane.tabs.some((t) => t.id === tabId)) return s;
    return put({ ...pane, isOpen: true, activeTabId: tabId });
  }
  if (a.type === "sidePanel/setSidePanelOpen") {
    if (!pane.tabs.length || pane.isOpen === Boolean(p.isOpen)) return s;
    return put({ ...pane, isOpen: Boolean(p.isOpen) });
  }
  return s;
}

/** Bỏ một thẻ; thẻ đang chọn bị bỏ thì chọn thẻ bên cạnh. */
export function closeSideTab(s: SidePanel, cid: string, id: string): SidePanel {
  const pane = s.conversationPanes[cid];
  const i = pane?.tabs.findIndex((t) => t.id === id) ?? -1;
  if (!pane || i < 0) return s;
  const tabs = pane.tabs.filter((t) => t.id !== id);
  const activeTabId = pane.activeTabId === id ? (tabs[i] ?? tabs[i - 1])?.id ?? null : pane.activeTabId;
  const next: SidePane = { tabs, activeTabId, isOpen: tabs.length > 0 && pane.isOpen };
  return { ...s, conversationPanes: { ...s.conversationPanes, [cid]: next } };
}

export type BrowserHost = {
  isBrowserPaneAvailable: boolean;
  getTargetTreeId: () => TreeId;
  openUrlInBrowserPane: (url: string, o?: { preferredTabId?: string; targetTreeId?: TreeId }) => boolean;
};
export type SideStore = {
  get: () => SidePanel; subscribe: (f: () => void) => () => void; dispatch: (a: unknown) => void;
};

/** Các thẻ web của phiên đang mở. show: mở khung bên phải ở thẻ web; openPage: mở một trang web thường. */
export function useWebTabs(sid: number | null, o: { show: () => void; openPage: (url: string) => void }) {
  const live = useRef({ ...o, sid });
  useEffect(() => { live.current = { ...o, sid }; });
  const side = useRef<SidePanel>({ conversationPanes: {}, newConversationPanes: {}, homePane: EMPTY });
  const subs = useRef(new Set<() => void>());
  const seq = useRef(0);
  const set = useCallback((next: SidePanel) => {
    if (next === side.current) return;
    side.current = next;
    for (const f of [...subs.current]) f();
  }, []);
  const store = useMemo<SideStore>(() => ({
    get: () => side.current,
    subscribe: (f) => { subs.current.add(f); return () => { subs.current.delete(f); }; },
    dispatch: (a) => {
      const act = a as Action | null;
      if (typeof act?.type !== "string" || !act.type.startsWith("sidePanel/")) return;
      const before = side.current;
      set(reduceSidePanel(before, act));
      const tree = act.payload?.treeId as TreeId | undefined, id = live.current.sid;
      const mine = id !== null && tree?.cascadeId === cascadeOf(id) && paneOf(side.current, tree)?.isOpen;
      if (mine && side.current !== before) live.current.show();
    },
  }), [set]);
  const browser = useMemo<BrowserHost>(() => ({
    isBrowserPaneAvailable: true,
    getTargetTreeId: () => (live.current.sid === null ? { kind: "home" }
      : { kind: "cascadeId", cascadeId: cascadeOf(live.current.sid) }),
    openUrlInBrowserPane: (raw, x = {}) => {
      const url = viewerUrl(raw), id = live.current.sid;
      if (!url || id === null) {
        if (!/^https?:\/\//i.test(String(raw)) || viewerUrl(raw)) return false;
        live.current.openPage(String(raw));
        return true;
      }
      const treeId = { kind: "cascadeId", cascadeId: cascadeOf(id) };
      const tabId = x.preferredTabId || `browser__${++seq.current}`;
      const old = paneOf(side.current, treeId)?.tabs.find((t) => t.id === tabId);
      const title = old ? inputsOf(old).pageTitle : undefined;
      const serializedInputs = JSON.stringify({ tabId, initialUrl: url, entryUrl: url,
        ...(title ? { pageTitle: title } : {}) });
      store.dispatch({ type: "sidePanel/setContent", payload: { treeId, tabId,
        content: { type: "customView", customView: { customPaneKey: "browser", serializedInputs } } } });
      // Thẻ đã mở sẵn với đúng địa chỉ này: kho không đổi gì đáng vẽ, vẫn đưa khung ra trước.
      live.current.show();
      return true;
    },
  }), [store]);
  const snap = useSyncExternalStore(store.subscribe, store.get, store.get);
  const cid = sid === null ? "" : cascadeOf(sid), pane = snap.conversationPanes[cid];
  const tabs = useMemo<WebTab[]>(() => (pane?.tabs ?? []).map((t) => {
    const i = inputsOf(t);
    return { id: t.id, url: i.initialUrl ?? "", title: i.pageTitle ?? "" };
  }), [pane]);
  return {
    store, browser, tabs, act: pane?.activeTabId ?? null,
    pick: (id: string) => {
      set(reduceSidePanel(side.current, { type: "sidePanel/setActiveTab",
        payload: { treeId: { kind: "cascadeId", cascadeId: cid }, tabId: id } }));
      o.show();
    },
    close: (id: string) => set(closeSideTab(side.current, cid, id)),
  };
}
export type WebTabs = ReturnType<typeof useWebTabs>;
