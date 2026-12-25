// Read-only /btw & side-panel cascadeId resolver (Ch13)
(function (root, factory) {
  const api = factory(root);
  if (root) root.__agCsSideQuestionCid = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agCsSideQuestionCid = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
'use strict';
const GUID_RE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const TAB_RE = /^side[_-]?question__([0-9a-f-]{36})$/i;
const tid = (id) => `[data-testid="${id}"]`;
const SQ = tid('side-question-panel'), CV = tid('conversation-view'), AUX = tid('aux-pane-split');
const BODY = '[data-side-panel-body]', CID = 'data-cascade-id', TAB_ATTR = 'data-tab-id', STORE_KEY = '__agPrismSqStoreRef';
const SIDE_CONTAINER_SEL = 'side-question-panel,side-question-conversation,side-question-tab-conversation,side-question-tab-content,side-question-tab-composer,subagent-tab-conversation,subagent-tab-content,subagent-tab-composer'.split(',').map(tid).join(',') + `,${BODY},[data-side-panel-focus-scope="true"]`;
const attr = (el, k) => el?.getAttribute?.(k) || '', qs = (el, s) => el?.querySelector?.(s) || null;
const qsa = (el, s) => [...(el?.querySelectorAll?.(s) || [])], cl = (el, s) => el?.closest?.(s) || null;
const trim = (v) => (typeof v === 'string' ? v.trim() : ''), isStore = (v) => typeof v?.getState === 'function';
const asGuid = (v) => { const s = trim(v); return GUID_RE.test(s) ? s : null; };
const hasCls = (el, c) => !!(el?.classList?.contains?.(c) || ` ${el?.className || ''} `.includes(` ${c} `));
const isSidePanelNode = (n) => { try { return !!cl(n, SIDE_CONTAINER_SEL); } catch { return false; } };
const viewCid = (el) => asGuid(attr(el, CID) || attr(qs(el, `[${CID}]`), CID));

function visible(el) {
  for (let c = el, i = 0; c && i < 16; c = c.parentElement, i++)
    if (c.isConnected === false || c.hidden || c.hasAttribute?.('hidden') || attr(c, 'aria-hidden') === 'true' || hasCls(c, 'hidden') || c.style?.display === 'none' || c.style?.visibility === 'hidden') return false;
  return !!el;
}
function getFiber(el) {
  const r = el && typeof el === 'object' && el[Object.keys(el).find((k) => /^__react(?:Fiber|Container)\$/.test(k))];
  return r && typeof r === 'object' ? r.current || r.stateNode?.current || r : null;
}
function fiberStore(f) {
  const s = f?.memoizedProps?.store || f?.memoizedProps?.value?.store || f?.pendingProps?.store || f?.pendingProps?.value?.store;
  if (isStore(s)) return s;
  for (let c = f?.dependencies?.firstContext, i = 0; c && i < 16; c = c.next, i++) if (isStore(c.memoizedValue?.store)) return c.memoizedValue.store;
}
function saveStore(win, store, missAt) {
  if (win) try { Object.defineProperty(win, STORE_KEY, { value: store ? { r: typeof WeakRef < 'u' ? new WeakRef(store) : store, t: Date.now() } : { missAt }, configurable: true, writable: true }); } catch {}
}

function resolveImpl(node, win, doc) {
  const box = cl(node, SIDE_CONTAINER_SEL);
  if (!box) return;
  doc ||= node.ownerDocument || win?.document || (typeof document < 'u' ? document : null);
  win ||= doc?.defaultView || (typeof window < 'u' ? window : root);
  const body = cl(box, BODY) || box, sqPanel = cl(node, SQ), anc = cl(node, `[${CID}]`);
  const tabBox = cl(node, `${SQ},${tid('side-question-tab-content')},${tid('subagent-tab-content')}`);
  const domVal = (el) => el && visible(el) && !cl(el, CV) && asGuid(attr(el, CID));
  const domCid =
    (anc && (anc === body || anc === box || body.contains?.(anc)) && domVal(anc)) ||
    (tabBox || sqPanel ? qsa(tabBox || sqPanel, `[${CID}]`).map(domVal).find(Boolean) : null);
  if (domCid) return domCid;
  const mainCidOf = (state) => {
    const split = viewCid(qs(cl(box, `[data-tiling-pane],${AUX}`), CV));
    if (split) return split;
    const layout = state?.multiConvoLayout, focus = layout?.focusedPaneId;
    let first = asGuid(focus);
    for (const q = layout?.rootNode ? [layout.rootNode] : []; q.length; ) {
      const it = q.pop(), cid = asGuid(it?.cascadeId);
      if (cid && (it.id === focus || cid === focus)) return cid;
      if (!first && cid) first = cid;
      if (it?.children && q.length < 128) q.push(...it.children);
    }
    const hit = first || asGuid((win?.location?.href || win?.location?.pathname || '').match(/\/c\/([0-9a-f-]{36})/i)?.[1]);
    if (hit) return hit;
    const views = new Set(qsa(doc, CV).map(viewCid).filter(Boolean));
    return views.size === 1 ? [...views][0] : null;
  };
  let mainCid;
  for (let f = getFiber(sqPanel) || getFiber(tabBox) || getFiber(box), i = 0; f && i < 48; f = f.return, i++) {
    const dom = f.stateNode?.nodeType === 1 ? f.stateNode : null;
    if (dom && (dom.matches?.(`${AUX},${CV}`) || (dom !== body && !body.contains?.(dom)))) break;
    const st = fiberStore(f);
    if (st) saveStore(win, st);
    for (const p of [f.memoizedProps, f.pendingProps]) {
      const sq = p?.sideQuestionView || p?.content?.sideQuestionView;
      const hit = asGuid(sq?.cascadeId || p?.subagentId || p?.childConversationId);
      if (hit) return hit;
      const cid = asGuid(p?.cascadeId);
      if (cid) {
        const ref = asGuid(p?.parentCascadeId || p?.parentConversationId) || (mainCid ??= mainCidOf(null) || '');
        if (ref && ref.toLowerCase() !== cid.toLowerCase()) return cid;
      }
    }
    if (dom === body) break;
  }
  const strips = qsa(cl(box, AUX) || doc, '[data-side-panel-strip]').filter(visible);
  const strip = strips.find((el) => body.parentElement?.contains?.(el)) || strips[0];
  if (strip) {
    const pickTab = (sel, noTrans) => {
      for (const el of qsa(strip, sel)) {
        if (!visible(el) || (noTrans && hasCls(el, 'bg-transparent'))) continue;
        const tab = cl(el, `[${TAB_ATTR}],[id^="side_question__"],[id^="side-question__"]`) || qs(el, `[${TAB_ATTR}]`);
        const id = trim(tab && strip.contains?.(tab) ? attr(tab, TAB_ATTR) || attr(tab, 'id') : attr(el, 'id'));
        if (id) return id;
      }
    };
    const stripCid = asGuid((pickTab('[aria-selected="true"],[data-active="true"],[data-state="active"]') || trim(attr(strip, 'data-active-tab-id')) || pickTab('.bg-secondary', true) || '').match(TAB_RE)?.[1]);
    if (stripCid) return stripCid;
  }
  const now = Date.now(), cache = win?.[STORE_KEY];
  let store = [win?.__agPrismStoreRef, root?.__agPrismStoreRef, cache]
    .map((r) => r?.r && (!r.t || now - r.t < 15000) ? (r.r.deref?.() ?? r.r) : null).find(isStore);
  if (!store && !(cache?.missAt && now - cache.missAt < 5000)) {
    const seen = new WeakSet(), queue = [box, doc?.getElementById?.('root') || doc?.body].map(getFiber).filter(Boolean);
    for (const f of queue) {
      if (seen.has(f)) continue;
      seen.add(f);
      if ((store = fiberStore(f))) break;
      for (const nx of [f.return, f.child, f.sibling]) if (nx && !seen.has(nx) && queue.length < 400) queue.push(nx);
    }
    saveStore(win, store, store ? 0 : now);
  }
  const state = store?.getState?.();
  if (!state || typeof state !== 'object') return;
  const slice = state.sidePanelV2 || state.sidePanel, curMain = mainCidOf(state);
  if (slice) {
    const panes = slice.conversationPanes || {};
    const open = Object.values(panes).filter((p) => p?.tabs?.length && p.isOpen !== false);
    const proj = /[?&]project=([^&#]+)/.exec(win?.location?.search || '')?.[1];
    const pane = (curMain && (panes[curMain] || panes[curMain.toLowerCase()])) || (proj && slice.newConversationPanes?.[proj]) || (open.length === 1 ? open[0] : null) || slice.homePane || slice;
    const tabs = Array.isArray(pane?.tabs) ? pane.tabs : [], actId = trim(pane?.activeTabId);
    const tab = actId ? tabs.find((t) => t?.id === actId || t?.tabId === actId) : tabs.length === 1 ? tabs[0] : null;
    const ct = tab?.content, sq = ct?.sideQuestionView || tab?.sideQuestionView;
    const type = String(ct?.type || tab?.type || ''), tabId = trim(tab?.id || tab?.tabId || actId);
    if (sq || type === 'sideQuestionView' || /^side[_-]?question__/i.test(tabId)) {
      if (/^draft$/i.test(trim(sq?.cascadeId))) return null;
      const hit = asGuid(sq?.cascadeId) || asGuid(tabId.match(TAB_RE)?.[1]);
      if (hit) return hit;
      if (/^side[_-]?question__draft$/i.test(tabId)) return null;
    }
    if (/subagent/i.test(type + attr(box, 'data-testid'))) {
      const subHit = asGuid(ct?.subagentView?.cascadeId || tab?.subagentId);
      if (subHit) return subHit;
    }
  }
  const sqMap = state.sideQuestion?.states, sqSt = curMain && sqMap && (sqMap[curMain] || sqMap[curMain.toLowerCase()]);
  const sqCid = trim(sqSt?.cascadeId);
  return sqCid && !/^draft$/i.test(sqCid) ? asGuid(sqCid) : null;
}

const resolveSideCascadeId = (node, win, doc) => { try { return resolveImpl(node, win, doc) || null; } catch { return null; } };
return { SIDE_CONTAINER_SEL, STORE_CACHE_KEY: STORE_KEY, isSidePanelNode, resolveSideCascadeId };
});
