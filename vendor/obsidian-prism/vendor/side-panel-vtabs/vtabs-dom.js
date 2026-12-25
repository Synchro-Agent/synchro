// Obsidian Prism - Right Side Panel Vertical Tabs DOM Discovery, Layout, Cleanup & Mutation Guards (vtabs-dom.js)
// @host-compat: 选择器统一收口至 src/compat/host-selectors.cjs (HOST_INTERACTION_SELECTORS)
(function (G) {
  'use strict';

  function init(ns) {
    const {
      HOST_SEL, STYLE_ID, NARROW_WIDTH_PX, MAX_ANCESTOR_STEPS, TOP_INSET_CLUSTER_SEL,
      ALL_MARK_ATTRS, VTABS_SWEEP_SEL, OWNED_NODE_SEL, OWNED_CLOSEST_SEL,
      ACTION_TID_RE, ATTR_TOP_CLUSTER, ATTR_TOP_CLUSTER_ROW,
      safe, ga, ha, ra, qs, qa, tagU, isEl, clsOf, removeCssVar, removeEl,
    } = ns;
    const hostSel = HOST_SEL || {};
    const drawerOrMobSel = `${hostSel.auxDrawerPopup}, ${hostSel.sidePanelMobileLayout}`;
    const convOrSidebarSel = `${hostSel.conversationView}, ${hostSel.sidebarSplit}`;
    const stripOrBodySel = `${hostSel.sidePanelStrip}, ${hostSel.sidePanelBody}`;
    const specialSurfaceSel = `${hostSel.sidePanelStrip}, ${hostSel.browserHoleContainer}`;

    // skip 三态（Set / Array / 单节点）统一遍历判别，消除两份重复的盒尺寸/排除辅助
    function eachSkip(skip, probe) {
      if (skip instanceof Set || Array.isArray(skip)) { for (const s of skip) if (s && probe(s)) return true; return false; }
      return Boolean(skip) && probe(skip);
    }

    function isExcluded(el, skip) {
      if (!el || !skip) return false;
      return eachSkip(skip, (s) => el === s || Boolean(s.contains?.(el)));
    }

    function isOrContainsAny(el, skip) {
      if (!el || !skip) return false;
      return eachSkip(skip, (s) => el === s || Boolean(el.contains?.(s)));
    }

    function getBtnHint(btn) {
      const base = `${ga(btn, 'aria-label') || ''} ${ga(btn, 'title') || ''} ${ga(btn, 'data-testid') || ''} ${clsOf(btn)}`;
      const ic = qs(btn, 'svg, img, [data-icon], [class*="pin"], [class*="codicon"]');
      return ic ? `${base} ${ga(ic, 'aria-label') || ''} ${ga(ic, 'data-icon') || ''} ${ga(ic, 'data-testid') || ''} ${clsOf(ic)}` : base;
    }

    function isElVisible(el) {
      if (!isEl(el) || el.isConnected === false) return false;
      if (el.hidden === true || ha(el, 'hidden') || el.classList?.contains?.('hidden')) return false;
      if (String(el.style?.display || '').trim().toLowerCase() === 'none') return false;
      if (String(el.style?.visibility || '').trim().toLowerCase() === 'hidden') return false;
      return true;
    }

    function isTreeVisible(el, doc) {
      if (!isElVisible(el)) return false;
      const stop = doc?.documentElement || null;
      let cur = el.parentElement;
      for (let d = 0; cur && cur !== stop && d < 48; d++, cur = cur.parentElement) {
        if (!isElVisible(cur)) return false;
      }
      return true;
    }

    function isOwnNode(node) {
      if (!node) return false;
      const el = isEl(node) ? node : node.parentElement;
      if (!el) return false;
      if (ha(el, 'data-ag-owned') || el.id === STYLE_ID) return true;
      const cl = el.classList;
      if (
        cl?.contains?.('ag-cs-vtabs-head') || cl?.contains?.('ag-cs-vtabs-toggle') ||
        cl?.contains?.('ag-cs-vtabs-sash') || cl?.contains?.('ag-cs-vtabs-sash-line') ||
        cl?.contains?.('ag-cs-vtabs-glide-bar') || cl?.contains?.('ag-cs-vtabs-ord') ||
        cl?.contains?.('ag-cs-vtabs-sem-icon') || cl?.contains?.('ag-cs-vtabs-dup-badge') ||
        cl?.contains?.('ag-cs-vtabs-ctx-menu')
      ) return true;
      return Boolean(el.closest?.(OWNED_CLOSEST_SEL));
    }

    function getTabId(tab, skip) {
      if (!tab) return '';
      const direct = String(ga(tab, 'data-tab-id') || '').trim();
      if (direct) return direct;
      const inner = qa(tab, '[data-tab-id]');
      for (let i = 0; i < inner.length; i++) {
        const n = inner[i];
        if (isOwnNode(n) || isExcluded(n, skip)) continue;
        const v = String(ga(n, 'data-tab-id') || '').trim();
        if (v) return v;
      }
      return String(ga(tab, 'id') || '').trim();
    }

    function checkExplicitTabActiveAttr(el) {
      if (!el) return null;
      const ariaSel = ga(el, 'aria-selected');
      if (ariaSel === 'true') return true;
      if (ariaSel === 'false') return false;
      const dataActive = ga(el, 'data-active');
      if (dataActive === 'true') return true;
      if (dataActive === 'false') return false;
      const dataState = ga(el, 'data-state');
      if (dataState === 'active') return true;
      if (dataState === 'inactive') return false;
      return null;
    }

    function isTabActive(tab, stripActiveTabId, reduxActiveTabId, tabId, skip) {
      if (!tab) return false;
      const ownExplicit = checkExplicitTabActiveAttr(tab);
      if (ownExplicit !== null) return ownExplicit;
      const roleTabs = qa(tab, '[role="tab"]');
      for (let i = 0; i < roleTabs.length; i++) {
        const rt = roleTabs[i];
        if (isOwnNode(rt) || isExcluded(rt, skip)) continue;
        const childExplicit = checkExplicitTabActiveAttr(rt);
        if (childExplicit !== null) return childExplicit;
      }
      const effTabId = tabId || getTabId(tab, skip);
      if (effTabId && stripActiveTabId) return effTabId === stripActiveTabId;
      if (effTabId && reduxActiveTabId) return effTabId === reduxActiveTabId;
      const cls = clsOf(tab);
      const hasBgSec = Boolean(tab.classList?.contains?.('bg-secondary') || /(?:^|\s)bg-secondary(?:\s|$)/.test(cls));
      const hasBgTrans = Boolean(tab.classList?.contains?.('bg-transparent') || /(?:^|\s)bg-transparent(?:\s|$)/.test(cls));
      return hasBgSec && !hasBgTrans;
    }

    // @host-compat: mobile-layout / aux-drawer-popup / data-has-drawer-browser-hole yield
    function isMobileOrDrawerActive(doc, strip, body) {
      if (!doc) return false;
      if (ga(doc.body, 'data-has-drawer-browser-hole') === 'true') return true;
      const mobEls = qa(doc, hostSel.sidePanelMobileLayout);
      for (let i = 0; i < mobEls.length; i++) if (isTreeVisible(mobEls[i], doc)) return true;
      const backdrops = qa(doc, hostSel.auxDrawerBackdrop);
      for (let i = 0; i < backdrops.length; i++) if (isTreeVisible(backdrops[i], doc)) return true;
      if (strip?.closest?.(drawerOrMobSel)) return true;
      if (body?.closest?.(drawerOrMobSel)) return true;
      return false;
    }

    // @host-compat: reject shell / aux-pane-split / sidebar-split left / conversation-view
    function isForbiddenHost(cand, doc) {
      if (!isEl(cand) || cand === doc.body || cand === doc.documentElement) return true;
      if (cand.matches?.(`${hostSel.agyShell}, ${hostSel.auxDrawerPopup}`) || cand.classList?.contains?.('agy-shell') || cand.classList?.contains?.('aux-drawer-popup')) return true;
      const tid = ga(cand, 'data-testid');
      if (tid === 'aux-pane-split' || tid === 'mobile-layout' || tid === 'sidebar-split' || tid === 'conversation-view') return true;
      if (cand.closest?.(`aside, ${hostSel.conversationView}`)) return true;
      const sbSplit = cand.closest?.(hostSel.sidebarSplit);
      if (sbSplit) {
        const leftPane = sbSplit.firstElementChild || sbSplit.children?.[0] || null;
        if (leftPane && (cand === leftPane || leftPane.contains?.(cand))) return true;
      }
      return Boolean(qs(cand, convOrSidebarSel));
    }

    function resolveBranchSlot(ancestor, descendant, maxSteps) {
      let cur = descendant;
      const chain = [];
      for (let steps = 1; cur && cur.parentElement && steps <= maxSteps; steps++) {
        if (cur.parentElement === ancestor) return { slot: cur, steps, wraps: chain };
        if (cur !== descendant) chain.push(cur);
        cur = cur.parentElement;
      }
      return null;
    }

    // @host-compat: native tab selectors .agy-aux-tab / [role="tab"]
    function findNativeTabs(strip) {
      if (!strip) return [];
      const raw = qa(strip, hostSel.sidePanelNativeTabs);
      if (!raw.length) return [];
      const valid = [];
      const validSet = new Set();
      for (let i = 0; i < raw.length; i++) {
        const el = raw[i];
        if (!isElVisible(el) || isOwnNode(el)) continue;
        valid.push(el);
        validSet.add(el);
      }
      if (valid.length <= 1) return valid;
      return valid.filter((el) => {
        for (let p = el.parentElement; p && p !== strip; p = p.parentElement) {
          if (validSet.has(p)) return false;
        }
        return true;
      });
    }

    // @host-compat: discover paired [data-side-panel-strip] & [data-side-panel-body]
    function discoverSidePanel(doc) {
      if (!doc || isMobileOrDrawerActive(doc, null, null)) return null;
      const strips = qa(doc, hostSel.sidePanelStrip);
      const bodies = qa(doc, hostSel.sidePanelBody);
      if (!strips.length || !bodies.length) return null;
      const visibleBodies = bodies.filter((b) => isTreeVisible(b, doc) && !isOwnNode(b));
      if (!visibleBodies.length) return null;

      for (let s = 0; s < strips.length; s++) {
        const strip = strips[s];
        if (!isTreeVisible(strip, doc) || isOwnNode(strip) || isMobileOrDrawerActive(doc, strip, null)) continue;
        const tabs = findNativeTabs(strip);
        if (tabs.length < 1) continue;
        let cand = strip.parentElement;
        for (let steps = 1; cand && steps <= MAX_ANCESTOR_STEPS; steps++, cand = cand.parentElement) {
          if (isForbiddenHost(cand, doc)) break;
          const stripBranch = resolveBranchSlot(cand, strip, MAX_ANCESTOR_STEPS);
          if (!stripBranch) continue;
          for (let b = 0; b < visibleBodies.length; b++) {
            const body = visibleBodies[b];
            if (body === strip || strip.contains?.(body) || body.contains?.(strip)) continue;
            if (isMobileOrDrawerActive(doc, strip, body)) continue;
            const bodyBranch = resolveBranchSlot(cand, body, MAX_ANCESTOR_STEPS);
            if (bodyBranch && stripBranch.slot !== bodyBranch.slot) {
              return { host: cand, strip, body, tabs, stripSlot: stripBranch.slot, stripWraps: stripBranch.wraps, bodySlot: bodyBranch.slot };
            }
          }
        }
      }
      return null;
    }

    function findTabListContainer(strip, tabs) {
      if (!strip || !tabs.length) return strip;
      for (let cur = tabs[0].parentElement; cur && cur !== strip; cur = cur.parentElement) {
        let allInside = true;
        for (let i = 1; i < tabs.length; i++) {
          if (!cur.contains?.(tabs[i])) { allInside = false; break; }
        }
        if (allInside) return cur;
      }
      return strip;
    }

    function isActionSibling(el) {
      if (!isEl(el) || isOwnNode(el)) return false;
      const tag = tagU(el);
      const role = ga(el, 'role');
      if (tag === 'BUTTON' || role === 'button' || role === 'toolbar') return true;
      const tid = ga(el, 'data-testid') || '';
      if (tid && ACTION_TID_RE.test(tid)) return true;
      return Boolean(qs(el, 'button, [role="button"]'));
    }

    function stampStripTopology(strip, tabs, tabParent, isFlat, stamp) {
      const tabSet = new Set(tabs);
      if (isFlat) {
        stamp(strip, 'data-ag-vtabs-flat');
        const kids = strip.children || [];
        for (let i = 0; i < kids.length; i++) {
          const ch = kids[i];
          if (tabSet.has(ch) || isOwnNode(ch) || tabs.some((t) => ch.contains?.(t))) continue;
          if (isActionSibling(ch)) stamp(ch, 'data-ag-vtabs-actions');
        }
        return;
      }
      stamp(tabParent, 'data-ag-vtabs-list');
      let cur = tabParent.parentElement;
      let tabBranchChild = tabParent;
      while (cur && cur !== strip) {
        stamp(cur, 'data-ag-vtabs-wrap');
        const wrapKids = cur.children || [];
        for (let i = 0; i < wrapKids.length; i++) {
          const sib = wrapKids[i];
          if (sib === tabBranchChild || sib.contains?.(tabParent) || isOwnNode(sib)) continue;
          if (isActionSibling(sib)) stamp(sib, 'data-ag-vtabs-actions');
        }
        tabBranchChild = cur;
        cur = cur.parentElement;
      }
      const stripKids = strip.children || [];
      for (let i = 0; i < stripKids.length; i++) {
        const ch = stripKids[i];
        if (ch === tabBranchChild || ch.contains?.(tabParent) || isOwnNode(ch)) continue;
        if (isActionSibling(ch)) stamp(ch, 'data-ag-vtabs-actions');
      }
    }

    // @host-compat: detect WebContentsView browser hole on body/host/ancestors/panelBody
    function detectBrowserHole(doc, host, body) {
      return Boolean(
        ga(doc?.body, 'data-has-browser-hole') === 'true' ||
        ga(host, 'data-has-browser-hole') === 'true' ||
        host?.closest?.(hostSel.browserHoleContainer) ||
        ga(body, 'data-has-browser-hole') === 'true' ||
        qs(body, hostSel.browserHoleContainer)
      );
    }

    // @host-compat: RC-3 resolve z-50 top-right host cluster inside .agy-inset-shell
    function resolveHostTopRightCluster(host, doc) {
      const empty = { present: false, el: null, rowEls: [], count: 0 };
      if (!host) return empty;
      const shell = (host.matches?.(hostSel.agyInsetShell) || host.classList?.contains?.('agy-inset-shell'))
        ? host
        : host.closest?.(hostSel.agyInsetShell) || null;
      if (!shell) return empty;
      const raw = qa(shell, TOP_INSET_CLUSTER_SEL);
      const btns = [];
      for (let i = 0; i < raw.length; i++) {
        const b = raw[i];
        if (isOwnNode(b) || !isTreeVisible(b, doc) || b.closest?.(hostSel.sidePanelBody)) continue;
        btns.push(b);
      }
      if (!btns.length) return empty;
      let common = btns[0].parentElement || null;
      if (btns.length > 1) {
        while (common && common !== shell) {
          let all = true;
          for (let i = 1; i < btns.length; i++) if (!common.contains?.(btns[i])) { all = false; break; }
          if (all) break;
          common = common.parentElement;
        }
      }
      let clusterEl = null;
      const rowEls = [];
      let cur = common;
      while (cur && cur !== shell) {
        if (cur === host || cur.contains?.(host) || host.contains?.(cur) || qs(cur, stripOrBodySel)) break;
        if (clusterEl) rowEls.push(clusterEl);
        clusterEl = cur;
        cur = cur.parentElement;
      }
      return { present: true, el: clusterEl, rowEls, count: btns.length };
    }

    function hasHostTopRightCluster(host, doc) {
      return resolveHostTopRightCluster(host, doc).present;
    }

    // 盒尺寸读数收口：rect 优先、client 兜底，>0 才采信（width / height 共用同一条判别链）
    function readElementBoxSize(el, rectKey, clientKey) {
      if (!el) return 0;
      const rectVal = Number(safe(() => el.getBoundingClientRect?.()?.[rectKey]));
      if (Number.isFinite(rectVal) && rectVal > 0) return rectVal;
      const clientVal = Number(el[clientKey]);
      return Number.isFinite(clientVal) && clientVal > 0 ? clientVal : 0;
    }

    function readElementBoxWidth(el) {
      return readElementBoxSize(el, 'width', 'clientWidth');
    }

    function readElementBoxHeight(el) {
      return readElementBoxSize(el, 'height', 'clientHeight');
    }
    // @host-compat: resolve read-only ResizeObserver clip target (.agy-sheet / [data-split-sized] parent / aux-pane-split)
    function findClipTarget(host) {
      if (!host) return null;
      const splitParent = host.closest?.(hostSel.splitSized)?.parentElement || null;
      if (splitParent && splitParent !== host) return splitParent;
      const sheet = host.closest?.(hostSel.agySheet) || null;
      if (sheet && sheet !== host) return sheet;
      const auxSplit = host.closest?.(hostSel.auxPaneSplit) || null;
      return auxSplit && auxSplit !== host ? auxSplit : null;
    }

    // @host-compat: detect Pinned Prism Dock sibling squeeze inside .agy-sheet
    function detectDockSheetYieldSqueeze(doc, win, host, measuredHostWidth) {
      const yieldOn = ga(doc?.documentElement, 'data-ag-dock-sheet-yield') === '1';
      if (!yieldOn) return { yieldOn: false, squeezed: false };
      const sheetEl = host?.closest?.(hostSel.agySheet) || qs(doc, hostSel.agySheet);
      const dockEl = (sheetEl ? qs(sheetEl, hostSel.pinnedDockHost) : null) || qs(doc, hostSel.pinnedDockHost);
      const measuredDockW = readElementBoxWidth(dockEl);
      const dockW = measuredDockW > 0 ? measuredDockW : 420;
      const sheetW = readElementBoxWidth(sheetEl);
      const winW = Number(win?.innerWidth) || 0;
      const hostW = typeof measuredHostWidth === 'number' && Number.isFinite(measuredHostWidth) ? measuredHostWidth : 0;
      const squeezed = Boolean(
        (hostW > 0 && hostW < NARROW_WIDTH_PX) ||
        hostW <= 0 ||
        (sheetW > 0 && sheetW - dockW < 880) ||
        (winW > 0 && winW - dockW < 960)
      );
      return { yieldOn: true, squeezed };
    }

    function readResizeEntryWidth(entry) {
      if (!entry) return -1;
      for (let i = 0; i < 2; i++) {
        const raw = entry[i === 0 ? 'borderBoxSize' : 'contentBoxSize'];
        const box = Array.isArray(raw) ? raw[0] : raw;
        if (box && typeof box.inlineSize === 'number' && Number.isFinite(box.inlineSize)) return box.inlineSize;
      }
      const w = entry.contentRect?.width;
      return typeof w === 'number' && Number.isFinite(w) ? w : -1;
    }

    function stripNodeVtabsAttrs(el, styleMutSet) {
      if (!el) return;
      if (ga(el, 'data-ag-vtabs-title') === '1') { ra(el, 'title'); ra(el, 'data-ag-vtabs-title'); }
      if (ha(el, 'data-ag-vtabs-host') || ha(el, 'data-ag-vtabs-strip') || ha(el, 'data-ag-vtabs-top-inset') || ha(el, ATTR_TOP_CLUSTER) || ha(el, ATTR_TOP_CLUSTER_ROW)) {
        if (removeCssVar(el, '--ag-vtabs-w') && styleMutSet) styleMutSet.add(el);
        if (removeCssVar(el, '--ag-vtabs-top-inset') && styleMutSet) styleMutSet.add(el);
        if (removeCssVar(el, '--ag-vtabs-hover-w') && styleMutSet) styleMutSet.add(el);
      }
      for (let i = 0; i < ALL_MARK_ATTRS.length; i++) if (ha(el, ALL_MARK_ATTRS[i])) ra(el, ALL_MARK_ATTRS[i]);
    }

    function cleanupOrphanDom(doc) {
      if (!doc) return;
      removeEl(doc.getElementById?.(STYLE_ID) || qs(doc, '#' + STYLE_ID));
      qa(doc, OWNED_NODE_SEL).forEach(removeEl);
      qa(doc, VTABS_SWEEP_SEL).forEach((el) => stripNodeVtabsAttrs(el, null));
    }

    function createStyleManager(ctx) {
      let styleEl = null;
      function ensureStyleInjected() {
        const doc = ctx.doc;
        if (!doc) return;
        const css = ctx.resolveCssText();
        const target = doc.head || doc.documentElement || doc.body;
        if (!target) return;
        let el = styleEl && styleEl.isConnected !== false ? styleEl : doc.getElementById?.(STYLE_ID) || qs(doc, '#' + STYLE_ID);
        if (!el) {
          el = doc.createElement('style');
          el.id = STYLE_ID;
          ns.markOwned(el, false);
          el.textContent = css;
          target.appendChild(el);
        } else {
          ns.markOwned(el, false);
          if (css && el.textContent !== css) el.textContent = css;
          if (el.isConnected === false) target.appendChild(el);
        }
        styleEl = el;
      }
      function removeStyleTag() {
        if (styleEl) { removeEl(styleEl); styleEl = null; }
        const orphan = ctx.doc?.getElementById?.(STYLE_ID) || qs(ctx.doc, '#' + STYLE_ID);
        if (orphan) removeEl(orphan);
      }
      return { ensureStyleInjected, removeStyleTag, hasStyleEl: () => Boolean(styleEl) };
    }

    function nodeHasSpecialSurface(node) {
      if (!isEl(node)) return false;
      if (node.matches?.(specialSurfaceSel)) return true;
      return Boolean(qs(node, specialSurfaceSel));
    }

    function isRelevantMutation(records, ownTitles, ownStyles, state) {
      if (!Array.isArray(records) || records.length === 0) return true;
      const { boundStrip, boundStripSlot, toggleHeadEl, sashEl } = state;
      for (let i = 0; i < records.length; i++) {
        const m = records[i];
        if (!m) continue;
        const tgt = m.target;
        if (tgt && isOwnNode(tgt)) continue;
        if (m.type === 'characterData') {
          const parentEl = isEl(tgt) ? tgt : tgt?.parentElement;
          if (parentEl && !isOwnNode(parentEl) && ((boundStrip && boundStrip.contains?.(parentEl)) || parentEl.closest?.(hostSel.sidePanelStrip))) return true;
          continue;
        }
        if (m.type === 'attributes') {
          const name = m.attributeName || '';
          if (name.startsWith('data-ag-vtabs-') || name === 'data-ag-cs-resizing') continue;
          if (name === 'title' && ownTitles?.has(tgt)) continue;
          if (name === 'style' && ownStyles?.has(tgt)) continue;
          if (name !== 'data-has-browser-hole' && name !== 'data-has-drawer-browser-hole' && tgt?.closest?.(hostSel.conversationView)) continue;
          return true;
        }
        if (m.type === 'childList') {
          const added = m.addedNodes ? Array.from(m.addedNodes) : [];
          const removed = m.removedNodes ? Array.from(m.removedNodes) : [];
          if (
            tgt?.closest?.(hostSel.conversationView) &&
            !qs(tgt, hostSel.sidePanelStrip) && !qs(tgt, hostSel.browserHoleContainer) &&
            !added.some(nodeHasSpecialSurface) && !removed.some(nodeHasSpecialSurface)
          ) continue;
          if (added.some((n) => !isOwnNode(n)) || removed.some((n) => !isOwnNode(n))) return true;
          if (
            (boundStrip && tgt === boundStrip && toggleHeadEl && removed.includes(toggleHeadEl)) ||
            ((tgt === boundStrip || (boundStripSlot && tgt === boundStripSlot)) && sashEl && removed.includes(sashEl))
          ) return true;
          continue;
        }
        return true;
      }
      return false;
    }

    Object.assign(ns, {
      isExcluded, isOrContainsAny, getBtnHint,
      isElVisible, isTreeVisible, isOwnNode, getTabId, checkExplicitTabActiveAttr, isTabActive,
      isMobileOrDrawerActive, isForbiddenHost, resolveBranchSlot, findNativeTabs, discoverSidePanel,
      findTabListContainer, isActionSibling, stampStripTopology, detectBrowserHole,
      resolveHostTopRightCluster, hasHostTopRightCluster, readElementBoxWidth, readElementBoxHeight,
      findClipTarget, detectDockSheetYieldSqueeze, readResizeEntryWidth, stripNodeVtabsAttrs,
      cleanupOrphanDom, createStyleManager, nodeHasSpecialSurface, isRelevantMutation,
    });
  }

  if (typeof __vtabsInit === 'function') __vtabsInit(init);
  else if (typeof module === 'object' && module && module.exports) module.exports = init;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
