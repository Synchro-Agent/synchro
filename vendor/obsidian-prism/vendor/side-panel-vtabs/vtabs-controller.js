// Obsidian Prism - Right Side Panel Vertical Tabs Controller & Singleton Entry (vtabs-controller.js)
(function (G) {
  'use strict';

  function initController(ns) {
    const {
      STORAGE_COLLAPSED_KEY, STORAGE_WIDTH_KEY, STORAGE_HOVER_EXPAND_KEY, NARROW_WIDTH_PX,
      COLLAPSED_WIDTH_PX, MIN_EXPANDED_WIDTH_PX, MAX_EXPANDED_WIDTH_PX,
      ATTR_HOVER_EXPANDED, VTABS_SWEEP_SEL, OWNED_NODE_SEL,
      safe, isFn, clampNum, ga, ha, sa, ra, setAttrIfChanged, qa,
      setCssVar, removeCssVar, parseStoredWidth, computeMaxExpandedWidth, removeEl,
      isPerfBlurFreezeMode, createObserverAndEventManager, createVtabsEnvRuntime, createVtabsSingletonFacade,
      getTabId, isTabActive, discoverSidePanel, findTabListContainer, stampStripTopology,
      extractTextExcluding, detectCloseButton, detectTabAuxActions, detectCloseWrapNodes, detectTabPinned,
      classifyFromDom, detectBrowserHole, detectDockSheetYieldSqueeze,
      resolveHostTopRightCluster, stripNodeVtabsAttrs, createStyleManager, syncRenderedTabMarks, clearAllTrackedHiddenNativeIcons,
      isRelevantMutation, resolveReadOnlyReduxContext, matchReduxTab, classifyFromReduxTab,
      extractSideQuestionCascadeId, createHostSubscriptionManager,
      createSashAndToggleManager, createDualTargetResizeManager, createCollapsedUxManager, syncTopClusterChrome, createVtabsMotionManager,
    } = ns;

    function createSidePanelVerticalTabsController(opts = {}) {
      const win = opts.win || (typeof window !== 'undefined' ? window : G);
      const doc = opts.doc || win?.document || (typeof document !== 'undefined' ? document : null);
      const storage = opts.storage !== undefined ? opts.storage : safe(() => win?.localStorage) || safe(() => G.localStorage) || null;
      const explicitCssText = typeof opts.cssText === 'string' ? opts.cssText : null;

      const readStoredCollapsed = () => safe(() => storage?.getItem?.(STORAGE_COLLAPSED_KEY)) === '1';
      const writeStoredCollapsed = (val) => { safe(() => storage?.setItem?.(STORAGE_COLLAPSED_KEY, val ? '1' : '0')); };
      const readStoredWidth = () => parseStoredWidth(safe(() => storage?.getItem?.(STORAGE_WIDTH_KEY)));
      const writeStoredWidth = (px) => {
        safe(() => storage?.setItem?.(STORAGE_WIDTH_KEY, String(Math.round(clampNum(px, MIN_EXPANDED_WIDTH_PX, MAX_EXPANDED_WIDTH_PX)))));
      };
      // 「悬停窄栏时自动展开」默认开启，仅当 localStorage 显式存 '0' 时为 false
      const readStoredHoverExpand = () => safe(() => storage?.getItem?.(STORAGE_HOVER_EXPAND_KEY)) !== '0';
      const writeStoredHoverExpand = (val) => { safe(() => storage?.setItem?.(STORAGE_HOVER_EXPAND_KEY, val ? '1' : '0')); };

      let destroyed = false, enabled = false;
      let userCollapsed = readStoredCollapsed(), userExpandedWidth = readStoredWidth(), hoverAutoExpand = readStoredHoverExpand();
      let autoCollapsed = false, dockSqueezed = false, narrowWidth = 0, tabCount = 0;
      let hasBrowserHole = false, lastEffectiveCollapsed = false, lastEffectiveWidth = 0, initCloseSettled = false;
      let internalMutating = false, unbinding = false;
      let activeTitleMutSet = null, activeStyleMutSet = null;
      let boundHost = null, boundStrip = null, boundStripSlot = null, boundBody = null, lastTopClusterEl = null, ownedRootAttr = false;

      let prevMarked = new Map();
      const touchedNodes = new Set(), titleStamped = new Set();
      let lastCascadeId = '', lastTabKeySet = new Set(), lastTabElSet = new Set();

      const env = createVtabsEnvRuntime({
        doc, win, explicitCssText,
        getLangOpt: isFn(opts.getLang) ? opts.getLang : null,
        getConfigOpt: isFn(opts.getConfig) ? opts.getConfig : null,
        isDestroyed: () => destroyed,
      });
      const { getReqRaf, setT, clrT, cancelScheduled, resolveLang, resolveMotionTier, resolveCssText, resolveEnabled, dispatchHoleResizeNow, scheduleHoleResize } = env;

      const writeCssVarTracked = (el, name, val) => { if (setCssVar(el, name, val)) activeStyleMutSet?.add(el); };
      const clearCssVarTracked = (el, name) => { if (removeCssVar(el, name)) activeStyleMutSet?.add(el); };

      function recordMark(map, el, attr) {
        if (!el) return;
        let set = map.get(el);
        if (!set) { set = new Set(); map.set(el, set); }
        set.add(attr);
        touchedNodes.add(el);
      }

      function evaluateAutoCollapse(host, width) {
        const effW = typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : 0;
        const dockSqueeze = detectDockSheetYieldSqueeze(doc, win, host, effW);
        const nextDockSqueezed = Boolean(dockSqueeze.squeezed);
        const nextAuto = Boolean((effW > 0 && effW < NARROW_WIDTH_PX) || nextDockSqueezed);
        return { effW, nextAuto, nextDockSqueezed };
      }

      const obsMgr = createObserverAndEventManager({
        doc, win, storage, getReqRaf, setT, cancelScheduled,
        isActive: () => !destroyed && enabled,
        isInternalMutating: () => internalMutating,
        getBoundHost: () => boundHost,
        scanAndSync: () => scanAndSync(),
        onDockYieldChange: () => syncDockYieldState(),
        isRelevantMutation: (records, ownTitles, ownStyles) => isRelevantMutation(records, ownTitles, ownStyles, {
          boundStrip, boundStripSlot, toggleHeadEl: sashMgr.getToggleHeadEl(), sashEl: sashMgr.getSashEl(),
        }),
        handleStorageChange: (ev, key, isClear) => {
          let changed = false;
          if (isClear || key === STORAGE_COLLAPSED_KEY) {
            const nextC = ev && key === STORAGE_COLLAPSED_KEY && 'newValue' in ev ? ev.newValue === '1' : readStoredCollapsed();
            if (nextC !== userCollapsed) { userCollapsed = nextC; changed = true; }
          }
          if (isClear || key === STORAGE_WIDTH_KEY) {
            const nextW = ev && key === STORAGE_WIDTH_KEY && 'newValue' in ev ? parseStoredWidth(ev.newValue) : readStoredWidth();
            if (nextW !== userExpandedWidth) { userExpandedWidth = nextW; changed = true; }
          }
          if (isClear || key === STORAGE_HOVER_EXPAND_KEY) {
            const nextH = ev && key === STORAGE_HOVER_EXPAND_KEY && 'newValue' in ev ? ev.newValue !== '0' : readStoredHoverExpand();
            if (nextH !== hoverAutoExpand) { hoverAutoExpand = nextH; collapsedUxMgr?.onAutoExpandSettingChanged(hoverAutoExpand); changed = true; }
          }
          if (changed) applyCollapseState(false, false, false);
        },
      });

      const hostSubs = createHostSubscriptionManager({
        doc,
        isActive: () => !destroyed && enabled,
        getBoundStrip: () => boundStrip,
        scheduleSync: () => obsMgr.scheduleSync(),
      });

      const motionMgr = createVtabsMotionManager({
        doc, win, setT, clrT,
        isDestroyed: () => destroyed,
        isDragging: () => sashMgr.isDragging(),
        getBoundStrip: () => boundStrip,
        runInternalMut: (fn) => runInternalMut(fn),
        recordPrevMark: (el, attr) => recordMark(prevMarked, el, attr),
        deletePrevMark: (el, attr) => prevMarked.get(el)?.delete(attr),
      });

      const resizeMgr = createDualTargetResizeManager({
        doc, win, getReqRaf, setT, cancelScheduled,
        isDestroyed: () => destroyed, isActive: () => !destroyed && enabled,
        isDispatchingHoleResize: () => env.isDispatchingHoleResize(),
        getBoundHost: () => boundHost, getNarrowWidth: () => narrowWidth,
        setInitialWidthState: (w, nextAuto, nextDockSqueezed) => { narrowWidth = w; autoCollapsed = Boolean(nextAuto); dockSqueezed = Boolean(nextDockSqueezed); },
        scheduleSync: () => obsMgr.scheduleSync(),
        applyWidth: (w, allowZero) => applyWidth(w, allowZero),
      });

      const sashMgr = createSashAndToggleManager({
        doc, win, getReqRaf, cancelScheduled,
        isDestroyed: () => destroyed, isUnbinding: () => unbinding,
        isActive: () => !destroyed && enabled, isAutoCollapsed: () => autoCollapsed,
        isDockYieldSqueezed: (w) => detectDockSheetYieldSqueeze(doc, win, boundHost, w).squeezed,
        getBoundHost: () => boundHost, getBoundStrip: () => boundStrip, getBoundBody: () => boundBody,
        getHasBrowserHole: () => hasBrowserHole,
        getUserState: () => ({ userCollapsed, userExpandedWidth }),
        setUserState: (c, w) => { userCollapsed = Boolean(c); userExpandedWidth = w; },
        setNarrowWidth: (w) => { narrowWidth = w; },
        measureHostWidth: () => resizeMgr.measureHostWidthForDrag(),
        computeEffectiveWidth: (w) => computeEffectiveWidth(w),
        applyWidth: (w, allowZero) => applyWidth(w, allowZero),
        applyCollapseState: (f, s, sup) => applyCollapseState(f, s, sup),
        onBeforeManualToggle: () => collapsedUxMgr.onBeforeManualToggle(),
        toggleHoverAutoExpand: () => toggleHoverAutoExpand(),
        toggleCollapsed: () => toggleCollapsed(), resolveLang: () => resolveLang(),
        writeStoredCollapsed, writeStoredWidth,
        cancelGlideSession: () => motionMgr.cancelGlideSession(),
        cancelResizeSched: () => env.cancelHoleResize(),
        dispatchHoleResizeNow: () => dispatchHoleResizeNow(),
        runInternalMut: (fn) => runInternalMut(fn),
        recordPrevMark: (el, attr) => recordMark(prevMarked, el, attr),
        deletePrevMark: (el, attr) => prevMarked.get(el)?.delete(attr),
      });

      const collapsedUxMgr = createCollapsedUxManager({
        doc, win, setT, clrT,
        isActive: () => !destroyed && enabled, isDestroyed: () => destroyed,
        isEffectiveCollapsed: () => Boolean(autoCollapsed || userCollapsed),
        isAutoCollapsed: () => autoCollapsed, isSashDragging: () => sashMgr.isDragging(),
        isHoverAutoExpandEnabled: () => hoverAutoExpand,
        toggleHoverAutoExpand: () => toggleHoverAutoExpand(),
        resolveLang: () => resolveLang(),
        getReqRaf, cancelScheduled,
        getUserExpandedWidth: () => userExpandedWidth, getNarrowWidth: () => narrowWidth,
        measureHostWidth: () => resizeMgr.measureHostWidthForDrag(),
        getBoundHost: () => boundHost, getBoundStrip: () => boundStrip, getTopClusterEl: () => lastTopClusterEl,
        runInternalMut: (fn) => runInternalMut(fn),
        recordPrevMark: (el, attr) => recordMark(prevMarked, el, attr),
        deletePrevMark: (el, attr) => prevMarked.get(el)?.delete(attr),
        writeCssVarTracked, clearCssVarTracked,
        onHoverStateChanged: () => applyCollapseState(hasBrowserHole, false, false),
      });

      const styleMgr = createStyleManager({ doc, resolveCssText });

      function computeEffectiveWidth(hostWidth = narrowWidth) {
        if (autoCollapsed || userCollapsed) {
          return collapsedUxMgr?.isHoverExpanded() ? collapsedUxMgr.computeHoverWidth(hostWidth) : COLLAPSED_WIDTH_PX;
        }
        return Math.round(clampNum(userExpandedWidth, MIN_EXPANDED_WIDTH_PX, computeMaxExpandedWidth(hostWidth)));
      }


      function runInternalMut(fn) {
        const prev = internalMutating;
        internalMutating = true;
        if (!prev) { activeTitleMutSet = new Set(); activeStyleMutSet = new Set(); }
        let missed = false;
        try {
          return fn();
        } finally {
          if (!prev) {
            const ownTitles = activeTitleMutSet;
            const ownStyles = activeStyleMutSet;
            activeTitleMutSet = null;
            activeStyleMutSet = null;
            const drained = obsMgr.drainAllPending();
            internalMutating = false;
            if (!unbinding && enabled && !destroyed && drained.length) {
              const rel = isRelevantMutation(drained, ownTitles, ownStyles, {
                boundStrip, boundStripSlot, toggleHeadEl: sashMgr.getToggleHeadEl(), sashEl: sashMgr.getSashEl(),
              });
              if (rel) missed = true;
            }
          }
          if (missed) {
            if (doc?.hidden === true) obsMgr.markPendingHidden();
            else obsMgr.scheduleSync();
          }
        }
      }

      function applyTopClusterChrome(cluster, effectiveCollapsed, hoverExpanded, effW, markEl, unmarkEl) {
        lastTopClusterEl = syncTopClusterChrome(
          boundStrip, cluster, effectiveCollapsed, hoverExpanded, effW, hasBrowserHole,
          lastTopClusterEl, prevMarked, activeStyleMutSet, recordMark,
          writeCssVarTracked, clearCssVarTracked, markEl, unmarkEl
        );
        collapsedUxMgr.syncTopClusterTarget(lastTopClusterEl);
      }

      function applyCollapseState(forceNotifyHole, syncResizeNow, suppressHoleNotify) {
        const effectiveCollapsed = Boolean(autoCollapsed || userCollapsed);
        const hoverExpanded = Boolean(effectiveCollapsed && collapsedUxMgr.isHoverExpanded());
        const maxW = computeMaxExpandedWidth(narrowWidth);
        const effW = computeEffectiveWidth(narrowWidth);
        const collapsedChanged = effectiveCollapsed !== lastEffectiveCollapsed;
        const widthChanged = effW !== lastEffectiveWidth;
        lastEffectiveCollapsed = effectiveCollapsed;
        lastEffectiveWidth = effW;

        if (collapsedChanged || widthChanged) motionMgr.cancelGlideSession();
        if (!boundHost || !boundStrip) return;
        hasBrowserHole = detectBrowserHole(doc, boundHost, boundBody);
        const cluster = resolveHostTopRightCluster(boundHost, doc);

        runInternalMut(() => {
          for (const el of [boundHost, boundStrip]) {
            writeCssVarTracked(el, '--ag-vtabs-w', `${effW}px`);
            if (hoverExpanded) writeCssVarTracked(el, '--ag-vtabs-hover-w', `${effW}px`);
            else clearCssVarTracked(el, '--ag-vtabs-hover-w');
            for (const [flag, attr] of [
              [effectiveCollapsed, 'data-ag-vtabs-collapsed'],
              [autoCollapsed, 'data-ag-vtabs-auto-collapsed'],
              [dockSqueezed, 'data-ag-vtabs-dock-yield'],
              [hasBrowserHole, 'data-ag-vtabs-hole'],
              [hoverExpanded, ATTR_HOVER_EXPANDED],
            ]) {
              if (flag) { setAttrIfChanged(el, attr, '1'); recordMark(prevMarked, el, attr); }
              else { if (ha(el, attr)) ra(el, attr); prevMarked.get(el)?.delete(attr); }
            }
          }
          applyTopClusterChrome(cluster, effectiveCollapsed, hoverExpanded, effW);
          sashMgr.syncToggleChrome(effectiveCollapsed, autoCollapsed);
          sashMgr.syncSashChrome(effW, maxW);
        });

        if (!suppressHoleNotify && (collapsedChanged || widthChanged || forceNotifyHole) && hasBrowserHole) {
          if (syncResizeNow) dispatchHoleResizeNow();
          else scheduleHoleResize();
        }
      }

      function applyWidth(width, allowZero = false) {
        if (typeof width !== 'number' || !Number.isFinite(width)) return;
        if (width <= 0 && !allowZero) return;
        if (width > 0) narrowWidth = width;
        else if (allowZero) narrowWidth = width >= 0 ? width : 0;
        const { nextAuto, nextDockSqueezed } = evaluateAutoCollapse(boundHost, narrowWidth);
        const autoChanged = nextAuto !== autoCollapsed;
        const dockChanged = nextDockSqueezed !== dockSqueezed;
        autoCollapsed = nextAuto;
        dockSqueezed = nextDockSqueezed;
        if (autoCollapsed && sashMgr.isDragging()) sashMgr.finishDrag(false);
        collapsedUxMgr.syncState();
        const nextEffW = computeEffectiveWidth(narrowWidth);
        if (
          autoChanged ||
          dockChanged ||
          Boolean(autoCollapsed || userCollapsed) !== lastEffectiveCollapsed ||
          nextEffW !== lastEffectiveWidth
        ) {
          applyCollapseState(false, false, false);
        }
      }

      function syncDockYieldState() {
        if (destroyed || !enabled || !boundHost || !boundStrip) return;
        const effW = resizeMgr.getEffectiveWidth();
        applyWidth(effW, true);
      }

      function unbindPanel(forceSweep) {
        const hadBound = Boolean(boundHost || boundStrip || boundBody);
        const hadHole = Boolean(boundHost && (hasBrowserHole || detectBrowserHole(doc, boundHost, boundBody)));
        if (
          !forceSweep && !hadBound && !styleMgr.hasStyleEl() && !sashMgr.getToggleHeadEl() && !sashMgr.getSashEl() &&
          !sashMgr.hasDragState() && !motionMgr.hasTimersOrState() && !resizeMgr.hasActiveRo() &&
          !obsMgr.hasStripTextMo() && touchedNodes.size === 0 && titleStamped.size === 0 && !hostSubs.hasActiveSubscriptions()
        ) {
          hostSubs.teardownAll();
          hostSubs.invalidate();
          return;
        }
        sashMgr.finishDrag(false);
        collapsedUxMgr.detach();
        // 卸载收口：清掉追踪表中全部被隐藏的原生图标标记（含已脱离文档的旧 SVG）
        clearAllTrackedHiddenNativeIcons?.();
        resizeMgr.disconnectRo();
        obsMgr.disconnectStripTextObserver();
        hostSubs.teardownAll();
        hostSubs.invalidate();
        const prevUnbinding = unbinding;
        unbinding = true;
        try {
          runInternalMut(() => {
            motionMgr.clearAllCausticsAndReady();
            motionMgr.unmountGlideBar();
            sashMgr.unmountSash();
            sashMgr.unmountToggle();
            styleMgr.removeStyleTag();
            // 合并 touchedNodes / titleStamped / 全局 sweep 三处重叠属性清理循环（去重后单趟）
            const swept = new Set(touchedNodes);
            for (const el of titleStamped) swept.add(el);
            if (doc && (forceSweep || hadBound)) for (const el of qa(doc, VTABS_SWEEP_SEL)) swept.add(el);
            for (const el of swept) stripNodeVtabsAttrs(el, activeStyleMutSet);
            prevMarked.clear();
            touchedNodes.clear();
            titleStamped.clear();
            if (doc && (forceSweep || hadBound)) qa(doc, OWNED_NODE_SEL).forEach(removeEl);
          });
        } finally { unbinding = prevUnbinding; }
        boundHost = boundStrip = boundStripSlot = boundBody = lastTopClusterEl = null;
        motionMgr.resetForUnbind();
        lastCascadeId = '';
        lastTabKeySet = new Set();
        lastTabElSet = new Set();
        tabCount = 0;
        autoCollapsed = false;
        dockSqueezed = false;
        narrowWidth = 0;
        hasBrowserHole = false;
        lastEffectiveCollapsed = false;
        lastEffectiveWidth = 0;
        initCloseSettled = false;
        if (hadHole) dispatchHoleResizeNow();
      }

      function deactivate(forceSweep) {
        obsMgr.clearPending();
        obsMgr.cancelSync();
        env.cancelHoleResize();
        resizeMgr.cancelWinResize();
        obsMgr.disconnectObservers();
        obsMgr.bindStorageListener(false);
        obsMgr.bindVisibilityListener(false);
        resizeMgr.bindWinResizeListener(false);
        unbindPanel(forceSweep);
        if (ownedRootAttr && doc?.documentElement) {
          runInternalMut(() => {
            if (ga(doc.documentElement, 'data-ag-cs-side-panel-vertical-tabs') === 'on') {
              ra(doc.documentElement, 'data-ag-cs-side-panel-vertical-tabs');
            }
          });
          ownedRootAttr = false;
        }
      }

      function scanAndSync() {
        if (destroyed) return getState();
        obsMgr.clearPending();
        if (!enabled || !doc || !resolveEnabled(undefined) || (explicitCssText === null && !resolveCssText())) {
          unbindPanel(false);
          return getState();
        }
        obsMgr.ensureObservers();
        const found = discoverSidePanel(doc);
        if (!found) { unbindPanel(false); return getState(); }

        const { host, strip, body, tabs, stripSlot, stripWraps, bodySlot } = found;
        const wasMounted = Boolean(boundHost && boundStrip && boundBody);
        const prevHasBrowserHole = hasBrowserHole;
        const hostChanged = host !== boundHost;
        const stripChanged = strip !== boundStrip;

        if (hostChanged || stripChanged) hostSubs.invalidate();
        if (stripChanged) { sashMgr.unmountToggle(); sashMgr.unmountSash(); motionMgr.unmountGlideBar(); }

        boundHost = host;
        boundStrip = strip;
        boundStripSlot = stripSlot || null;
        boundBody = body;
        tabCount = tabs.length;

        resizeMgr.attachRo(host);
        obsMgr.attachStripTextObserver(strip);
        collapsedUxMgr.attach(host, strip);

        const evaluated = evaluateAutoCollapse(host, resizeMgr.getEffectiveWidth());
        narrowWidth = evaluated.effW;
        autoCollapsed = evaluated.nextAuto;
        dockSqueezed = evaluated.nextDockSqueezed;
        if (autoCollapsed && sashMgr.isDragging()) sashMgr.finishDrag(false);
        collapsedUxMgr.syncState();

        hasBrowserHole = detectBrowserHole(doc, host, body);
        const effectiveCollapsed = Boolean(autoCollapsed || userCollapsed);
        const hoverExpanded = Boolean(effectiveCollapsed && collapsedUxMgr.isHoverExpanded());
        const maxW = computeMaxExpandedWidth(narrowWidth);
        const effW = computeEffectiveWidth(narrowWidth);
        const collapsedChanged = effectiveCollapsed !== lastEffectiveCollapsed;
        const widthChanged = effW !== lastEffectiveWidth;
        lastEffectiveCollapsed = effectiveCollapsed;
        lastEffectiveWidth = effW;

        const motionTier = resolveMotionTier();
        const blurFrozen = isPerfBlurFreezeMode(doc);
        const isResizing = ga(doc?.documentElement, 'data-ag-cs-resizing') === '1';

        const { store: reduxStore, agentMgr } = hostSubs.getCachedHostContext(strip);
        const reduxCtx = resolveReadOnlyReduxContext(doc, win, strip, reduxStore);
        const { state: reduxState, cascadeId, reduxTabs } = reduxCtx;
        const stripActiveTabId = String(ga(strip, 'data-active-tab-id') || '').trim();
        const reduxActiveTabId = String(safe(() => reduxCtx?.pane?.activeTabId || reduxCtx?.pane?.selectedTabId) || '').trim();

        const tabInfos = [];
        const catTotals = Object.create(null);
        const claimedReduxTabs = new Set();
        const activeBtwSqIds = new Set();
        const runningBtwSqIds = new Set();
        const currentScopeKeys = new Set();
        const currentRunKeys = new Set();
        const currentTabEls = new Set();
        let nextActiveTab = null;
        let nextActiveCloseBtn = null;
        let nextActiveStableId = '';
        let nextActiveCanClose = false;

        for (let i = 0; i < tabs.length; i++) {
          const tab = tabs[i];
          const closeBtn = detectCloseButton(tab);
          const { auxBtns, actionNodes } = detectTabAuxActions(tab, closeBtn);
          const skipNodes = closeBtn ? [closeBtn, ...actionNodes] : actionNodes;
          const visibleText = extractTextExcluding(tab, skipNodes);
          const tabId = getTabId(tab, skipNodes);
          const matchedRedux = matchReduxTab(tab, i, visibleText, tabs.length, reduxTabs, claimedReduxTabs, tabId, skipNodes);
          const cat = classifyFromReduxTab(matchedRedux) || classifyFromDom(tab, skipNodes, visibleText, tabId);
          catTotals[cat] = (catTotals[cat] || 0) + 1;
          const sqCascadeId = cat === 'btw' ? extractSideQuestionCascadeId(matchedRedux, tabId) : '';
          if (sqCascadeId) activeBtwSqIds.add(sqCascadeId);
          const stableId = String(tabId || safe(() => matchedRedux?.id || matchedRedux?.tabId) || '').trim();
          const runKey = stableId || tab;
          const active = isTabActive(tab, stripActiveTabId, reduxActiveTabId, tabId, closeBtn);
          const pinned = detectTabPinned(tab, matchedRedux, closeBtn, auxBtns);
          const closeWraps = detectCloseWrapNodes(tab, closeBtn, pinned);
          if (active && !nextActiveTab) {
            nextActiveTab = tab;
            nextActiveCloseBtn = closeBtn;
            nextActiveStableId = stableId;
            nextActiveCanClose = Boolean(!pinned && closeBtn);
          }
          currentScopeKeys.add(stableId || `${cat}:${visibleText}:${i}`);
          currentRunKeys.add(runKey);
          currentTabEls.add(tab);
          tabInfos.push({ tab, closeBtn, actionNodes, skipNodes, visibleText, matchedRedux, cat, sqCascadeId, stableId, runKey, active, pinned, closeWraps });        }

        collapsedUxMgr.onActiveTabChanged(nextActiveTab, nextActiveStableId, !initCloseSettled, nextActiveCanClose);
        if (nextActiveTab) initCloseSettled = true;

        let scopeChanged = !wasMounted || hostChanged || stripChanged || Boolean(cascadeId && lastCascadeId && cascadeId !== lastCascadeId);
        if (!scopeChanged && lastTabKeySet.size > 0 && currentScopeKeys.size > 0) {
          let keyOverlap = false;
          for (const k of currentScopeKeys) if (lastTabKeySet.has(k)) { keyOverlap = true; break; }
          let elOverlap = false;
          for (const el of currentTabEls) if (lastTabElSet.has(el)) { elOverlap = true; break; }
          if (!keyOverlap && !elOverlap) scopeChanged = true;
        }

        const tabParent = findTabListContainer(strip, tabs);
        const isFlat = tabParent === strip;
        const glideContainer = isFlat ? strip : tabParent;
        const glideSession = motionMgr.getGlideSession();

        if (scopeChanged) {
          motionMgr.resetForScopeChange();
        } else if (
          glideSession &&
          ((motionTier !== 'ultra' && motionTier !== 'standard') || blurFrozen || isResizing || sashMgr.isDragging() || doc?.hidden === true || collapsedChanged || widthChanged || glideSession.container !== glideContainer)
        ) {
          motionMgr.cancelGlideSession();
        }
        lastCascadeId = cascadeId;
        lastTabKeySet = currentScopeKeys;
        lastTabElSet = currentTabEls;

        const nextMarked = new Map();
        const stamp = (el, attr, val = '1') => { if (!el) return; setAttrIfChanged(el, attr, val); recordMark(nextMarked, el, attr); };
        const prevActiveBeforeSync = motionMgr.getPrevActiveTab();
        const cluster = resolveHostTopRightCluster(host, doc);

        runInternalMut(() => {
          const rootEl = doc?.documentElement;
          if (rootEl && ga(rootEl, 'data-ag-cs-side-panel-vertical-tabs') !== 'on') {
            sa(rootEl, 'data-ag-cs-side-panel-vertical-tabs', 'on');
            ownedRootAttr = true;
          }
          styleMgr.ensureStyleInjected();
          stamp(host, 'data-ag-vtabs-host');
          stamp(strip, 'data-ag-vtabs-strip');
          stamp(body, 'data-ag-vtabs-body');
          writeCssVarTracked(host, '--ag-vtabs-w', `${effW}px`);
          writeCssVarTracked(strip, '--ag-vtabs-w', `${effW}px`);
          if (hoverExpanded) { writeCssVarTracked(host, '--ag-vtabs-hover-w', `${effW}px`); writeCssVarTracked(strip, '--ag-vtabs-hover-w', `${effW}px`); }
          else { clearCssVarTracked(host, '--ag-vtabs-hover-w'); clearCssVarTracked(strip, '--ag-vtabs-hover-w'); }

          if (stripSlot && stripSlot !== strip) stamp(stripSlot, 'data-ag-vtabs-strip-slot');
          if (Array.isArray(stripWraps)) for (let i = 0; i < stripWraps.length; i++) stamp(stripWraps[i], 'data-ag-vtabs-strip-wrap');
          if (bodySlot && bodySlot !== body) stamp(bodySlot, 'data-ag-vtabs-body-slot');

          if (effectiveCollapsed) { stamp(host, 'data-ag-vtabs-collapsed'); stamp(strip, 'data-ag-vtabs-collapsed'); }
          if (autoCollapsed) { stamp(host, 'data-ag-vtabs-auto-collapsed'); stamp(strip, 'data-ag-vtabs-auto-collapsed'); }
          if (dockSqueezed) { stamp(host, 'data-ag-vtabs-dock-yield'); stamp(strip, 'data-ag-vtabs-dock-yield'); }
          if (hasBrowserHole) { stamp(host, 'data-ag-vtabs-hole'); stamp(strip, 'data-ag-vtabs-hole'); }
          if (hoverExpanded) { stamp(host, ATTR_HOVER_EXPANDED); stamp(strip, ATTR_HOVER_EXPANDED); }
          applyTopClusterChrome(cluster, effectiveCollapsed, hoverExpanded, effW, stamp, (n, a) => nextMarked.get(n)?.delete(a));
          if (sashMgr.isDragging()) { stamp(host, 'data-ag-vtabs-dragging'); stamp(strip, 'data-ag-vtabs-dragging'); }
          const curGlide = motionMgr.getGlideSession();
          if (curGlide && curGlide.container === glideContainer) stamp(glideContainer, 'data-ag-vtabs-gliding');

          stampStripTopology(strip, tabs, tabParent, isFlat, stamp);

          syncRenderedTabMarks(
            doc, body, agentMgr, hostSubs, motionMgr, collapsedUxMgr,
            tabInfos, catTotals, reduxState, motionTier, blurFrozen, runningBtwSqIds,
            currentRunKeys, currentTabEls, stamp, nextMarked, prevMarked, titleStamped,
            activeTitleMutSet, clearCssVarTracked, touchedNodes
          );
          prevMarked = nextMarked;

          sashMgr.ensureToggleMounted(strip, effectiveCollapsed);
          sashMgr.ensureSashMounted(strip, isFlat, stripSlot);
          motionMgr.ensureGlideBarMounted(glideContainer);
          sashMgr.syncToggleChrome(effectiveCollapsed, autoCollapsed);
          sashMgr.syncSashChrome(effW, maxW);
        });

        hostSubs.syncBtwLiveSubscriptions(agentMgr, reduxStore, reduxState, activeBtwSqIds, runningBtwSqIds);

        if (!scopeChanged && prevActiveBeforeSync && nextActiveTab && prevActiveBeforeSync !== nextActiveTab) {
          motionMgr.triggerActiveTabMotion(prevActiveBeforeSync, nextActiveTab, tabs, glideContainer, nextActiveCloseBtn, motionTier, blurFrozen, isResizing, effectiveCollapsed);
        }
        motionMgr.setPrevActiveTab(nextActiveTab);

        if (hasBrowserHole && (!wasMounted || hostChanged || stripChanged || collapsedChanged || widthChanged || !prevHasBrowserHole)) {
          scheduleHoleResize();
        }
        return getState();
      }

      function getState() {
        const toggleHeadEl = sashMgr.getToggleHeadEl();
        const mounted = Boolean(!destroyed && boundHost && boundStrip && boundBody && toggleHeadEl && toggleHeadEl.isConnected !== false);
        const active = Boolean(enabled && !destroyed && boundHost && boundStrip && boundBody);
        return {
          active, mounted,
          collapsed: active ? Boolean(autoCollapsed || userCollapsed) : false,
          userCollapsed: Boolean(userCollapsed),
          autoCollapsed: active ? Boolean(autoCollapsed) : false,
          dockYieldAutoCollapsed: Boolean(active && dockSqueezed),
          hoverAutoExpand: Boolean(hoverAutoExpand),
          hoverExpanded: Boolean(active && (autoCollapsed || userCollapsed) && collapsedUxMgr.isHoverExpanded()),
          narrowWidth: active ? narrowWidth : 0,
          expandedWidth: userExpandedWidth,
          effectiveWidth: active ? computeEffectiveWidth(narrowWidth) : 0,
          dragging: Boolean(active && sashMgr.isDragging()),
          tabCount: active ? tabCount : 0,
          hasBrowserHole: active ? Boolean(hasBrowserHole) : false,
          lang: resolveLang(),
        };
      }

      function setCollapsed(nextVal) {
        if (destroyed || autoCollapsed) return getState();
        userCollapsed = Boolean(nextVal);
        writeStoredCollapsed(userCollapsed);
        if (!userCollapsed) collapsedUxMgr.clearHoverExpand(true);
        applyCollapseState(false, false, false);
        return getState();
      }

      function toggleCollapsed() {
        return destroyed || autoCollapsed ? getState() : setCollapsed(!userCollapsed);
      }

      function setHoverAutoExpand(nextVal) {
        if (destroyed) return getState();
        hoverAutoExpand = Boolean(nextVal);
        writeStoredHoverExpand(hoverAutoExpand);
        collapsedUxMgr.onAutoExpandSettingChanged(hoverAutoExpand);
        applyCollapseState(false, false, false);
        return getState();
      }

      function toggleHoverAutoExpand() {
        return destroyed ? getState() : setHoverAutoExpand(!hoverAutoExpand);
      }

      function setExpandedWidth(px) {
        if (destroyed) return getState();
        const n = Number(px);
        if (!Number.isFinite(n)) return getState();
        const clamped = Math.round(clampNum(n, MIN_EXPANDED_WIDTH_PX, MAX_EXPANDED_WIDTH_PX));
        userExpandedWidth = clamped;
        writeStoredWidth(clamped);
        if (boundHost && boundStrip) applyCollapseState(false, false, false);
        return getState();
      }

      function sync(cfg) {
        if (destroyed) return getState();
        enabled = resolveEnabled(cfg);
        if (!enabled) { deactivate(false); return getState(); }
        if (safe(() => isFn(storage?.getItem))) {
          userCollapsed = readStoredCollapsed();
          userExpandedWidth = readStoredWidth();
          hoverAutoExpand = readStoredHoverExpand();
          collapsedUxMgr.onAutoExpandSettingChanged(hoverAutoExpand);
        }
        obsMgr.bindStorageListener(true);
        obsMgr.bindVisibilityListener(true);
        resizeMgr.bindWinResizeListener(true);
        obsMgr.ensureObservers();
        return scanAndSync();
      }

      function refresh() {
        if (destroyed) return getState();
        enabled = resolveEnabled(undefined);
        if (!enabled) { deactivate(false); return getState(); }
        return scanAndSync();
      }

      function destroy() {
        if (destroyed) return;
        destroyed = true;
        enabled = false;
        collapsedUxMgr.destroy();
        deactivate(true);
        // 兜底：即使 unbindPanel 提前 return，也保证卸载后连已脱离文档的旧原生 SVG 都不留脏标记
        clearAllTrackedHiddenNativeIcons?.();
        env.resetCfg();
      }

      return { sync, setCollapsed, toggleCollapsed, setHoverAutoExpand, toggleHoverAutoExpand, setExpandedWidth, refresh, destroy, getState };
    }

    return createVtabsSingletonFacade(ns, createSidePanelVerticalTabsController);
  }

  if (typeof __vtabsInit === 'function') {
    __vtabsInit(initController);
  } else if (typeof module === 'object' && module && module.exports) {
    const ns = {};
    require('./vtabs-constants.js')(ns);
    require('./vtabs-dom.js')(ns);
    require('./vtabs-dom-actions.js')(ns);
    require('./vtabs-fiber.js')(ns);
    require('./vtabs-sash.js')(ns);
    require('./vtabs-collapsed-ux.js')(ns);
    require('./vtabs-motion.js')(ns);
    module.exports = initController(ns);
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
