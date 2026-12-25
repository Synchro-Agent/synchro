// Obsidian Prism — Smooth Middle-Click Autoscroll Controller (Windows Chromium Lockup Fix)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const INTERACTIVE_SEL =
    'a[href],area[href],button,input,textarea,select,option,[contenteditable=""],[contenteditable="true"],[role="button"],[role="tab"],[role="link"],[role="menuitem"],[role="option"],[role="switch"],[role="slider"],summary';
  const DEADZONE_PX = 8;
  const HOLD_DRAG_PX = 10;
  const HOLD_MAX_CLICK_MS = 260;
  const RETICLE_CLASS = 'ag-cs-mid-scroll-reticle';
  const isFn = (v) => typeof v === 'function';
  const M = Math;

  function isInteractiveTarget(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    if (el.isContentEditable) return true;
    return Boolean(isFn(el.closest) && el.closest(INTERACTIVE_SEL));
  }

  function findVerticalScrollContainer(startNode, doc, win) {
    let cur = startNode && startNode.nodeType === 1 ? startNode : startNode?.parentElement || null;
    const gcs = isFn(win?.getComputedStyle) ? win.getComputedStyle.bind(win) : null;
    while (cur && cur.nodeType === 1) {
      const sh = Number(cur.scrollHeight) || 0;
      const ch = Number(cur.clientHeight) || 0;
      if (sh > ch + 4) {
        let oy = '';
        if (gcs) {
          try { oy = String(gcs(cur)?.overflowY || '').toLowerCase(); } catch {}
        }
        const isRoot = cur === doc?.documentElement || cur === doc?.body;
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay' || (!gcs && !isRoot) || (isRoot && oy !== 'hidden' && oy !== 'clip')) {
          return cur;
        }
      }
      if (cur === doc?.body || cur === doc?.documentElement) break;
      cur = cur.parentElement;
    }
    return null;
  }

  function computeVelocityPxPerSec(dy) {
    const abs = M.abs(dy) - DEADZONE_PX;
    if (abs <= 0) return 0;
    const sign = dy > 0 ? 1 : -1;
    const speed = M.min(3200, abs * 4.2 + M.pow(abs, 1.55) * 0.42);
    return sign * speed;
  }

  function createMiddleAutoscrollController(options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const win = options.win || doc?.defaultView || (typeof window !== 'undefined' ? window : G);
    const nowFn = isFn(options.now) ? options.now : () => (typeof performance !== 'undefined' && isFn(performance.now) ? performance.now() : Date.now());
    const extDead = isFn(options.isDestroyed) ? options.isDestroyed : () => false;

    let destroyed = false;
    let active = false;
    let mode = ''; // 'pending' | 'hold' | 'cruise'
    let scrollEl = null;
    let anchorX = 0;
    let anchorY = 0;
    let curX = 0;
    let curY = 0;
    let downAt = 0;
    let rafId = 0;
    let lastTs = 0;
    let suppressAuxUntil = 0;
    let reticle = null;
    let upArrow = null;
    let dnArrow = null;
    let activeBound = false;

    const isDead = () => destroyed || extDead();
    const setGlobalFlag = (on) => {
      try { if (win) win.__agPrismMiddleScrollActive = Boolean(on); } catch {}
      try { if (G && G !== win) G.__agPrismMiddleScrollActive = Boolean(on); } catch {}
    };
    const cancelRaf = () => {
      if (rafId && isFn(win?.cancelAnimationFrame)) {
        try { win.cancelAnimationFrame(rafId); } catch {}
      }
      rafId = 0;
      lastTs = 0;
    };

    const isDarkSurface = () => {
      const h = doc?.documentElement;
      const t = h?.getAttribute?.('data-ag-cs-theme');
      if (t === 'light') return false;
      if (t === 'dark') return true;
      return !h?.classList?.contains?.('light');
    };

    const mountReticle = (x, y) => {
      if (!doc?.createElement || !doc?.body) return;
      unmountReticle();
      const dark = isDarkSurface();
      const ring = doc.createElement('div');
      ring.className = RETICLE_CLASS;
      ring.setAttribute('aria-hidden', 'true');
      ring.setAttribute('data-ag-owned', '1');
      ring.setAttribute('data-ag-no-i18n', '');
      ring.setAttribute('data-prism-ignore', '1');
      ring.style.cssText =
        `position:fixed;left:${M.round(x - 13)}px;top:${M.round(y - 13)}px;width:26px;height:26px;border-radius:999px;` +
        `pointer-events:none;z-index:2147483640;display:flex;flex-direction:column;align-items:center;justify-content:space-between;` +
        `padding:3px 0;box-sizing:border-box;backdrop-filter:blur(8px);` +
        (dark
          ? 'background:rgba(16,19,27,0.82);border:1px solid rgba(180,205,255,0.34);box-shadow:0 4px 16px rgba(0,0,0,0.48),inset 0 1px 0 rgba(255,255,255,0.16);'
          : 'background:rgba(248,250,254,0.88);border:1px solid rgba(15,23,42,0.22);box-shadow:0 4px 14px rgba(15,23,42,0.18),inset 0 1px 0 rgba(255,255,255,0.9);');
      const mkTick = (up) => {
        const t = doc.createElement('span');
        t.style.cssText =
          `width:0;height:0;border-left:3.5px solid transparent;border-right:3.5px solid transparent;opacity:0.42;transition:opacity 90ms ease;` +
          (up
            ? `border-bottom:4px solid ${dark ? '#d9e6ff' : '#1e293b'};`
            : `border-top:4px solid ${dark ? '#d9e6ff' : '#1e293b'};`);
        return t;
      };
      const dot = doc.createElement('span');
      dot.style.cssText = `width:4px;height:4px;border-radius:999px;background:${dark ? '#8ab4f8' : '#2563eb'};box-shadow:0 0 6px ${dark ? 'rgba(138,180,248,0.7)' : 'rgba(37,99,235,0.45)'};`;
      upArrow = mkTick(true);
      dnArrow = mkTick(false);
      ring.appendChild(upArrow);
      ring.appendChild(dot);
      ring.appendChild(dnArrow);
      doc.body.appendChild(ring);
      reticle = ring;
    };

    const unmountReticle = () => {
      try { reticle?.remove?.(); } catch {}
      reticle = upArrow = dnArrow = null;
    };

    const updateReticleDir = (dy) => {
      if (!upArrow || !dnArrow) return;
      upArrow.style.opacity = dy < -DEADZONE_PX ? '0.98' : '0.34';
      dnArrow.style.opacity = dy > DEADZONE_PX ? '0.98' : '0.34';
    };

    const scheduleStep = () => {
      if (!active || rafId || !isFn(win?.requestAnimationFrame)) return;
      rafId = win.requestAnimationFrame(step);
    };

    const stop = () => {
      if (!active && !activeBound && !reticle) return;
      active = false;
      mode = '';
      scrollEl = null;
      cancelRaf();
      setGlobalFlag(false);
      unmountReticle();
      toggleActiveListeners(false);
    };

    const step = (ts) => {
      rafId = 0;
      if (!active || isDead() || !scrollEl || scrollEl.isConnected === false) {
        stop();
        return;
      }
      const now = typeof ts === 'number' && ts > 0 ? ts : nowFn();
      const dt = lastTs > 0 ? M.min(0.05, M.max(0.004, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;
      const dy = curY - anchorY;
      updateReticleDir(dy);
      const vel = computeVelocityPxPerSec(dy);
      if (vel === 0) {
        lastTs = 0;
        return;
      }
      const nextTop = (Number(scrollEl.scrollTop) || 0) + vel * dt;
      const maxTop = M.max(0, (Number(scrollEl.scrollHeight) || 0) - (Number(scrollEl.clientHeight) || 0));
      scrollEl.scrollTop = M.max(0, M.min(maxTop, nextTop));
      scheduleStep();
    };

    const onActiveMove = (ev) => {
      if (!active || !ev) return;
      if ((mode === 'hold' || mode === 'pending') && typeof ev.buttons === 'number' && (ev.buttons & 4) === 0) {
        if (mode === 'hold' || nowFn() - downAt > HOLD_MAX_CLICK_MS) {
          stop();
          return;
        }
        mode = 'cruise';
      }
      if (typeof ev.clientX === 'number') curX = ev.clientX;
      if (typeof ev.clientY === 'number') curY = ev.clientY;
      const dy = curY - anchorY;
      if (mode === 'pending' && M.hypot(curX - anchorX, dy) >= HOLD_DRAG_PX) {
        mode = 'hold';
      }
      updateReticleDir(dy);
      if (M.abs(dy) > DEADZONE_PX) scheduleStep();
      else cancelRaf();
    };

    const onActiveUp = (ev) => {
      if (!active || !ev) return;
      if (ev.button !== undefined && ev.button !== 1) return;
      if (mode === 'hold' || nowFn() - downAt > HOLD_MAX_CLICK_MS) {
        suppressAuxUntil = nowFn() + 120;
        stop();
      } else if (mode === 'pending') {
        mode = 'cruise';
        suppressAuxUntil = nowFn() + 120;
      }
    };

    const onActiveKeyDown = (ev) => {
      if (!active || !ev) return;
      if (ev.key === 'Escape') {
        ev.preventDefault?.();
        stop();
      }
    };

    const onActiveWheel = () => { if (active) stop(); };
    const onActiveBlur = () => { if (active) stop(); };
    const onActiveVis = () => { if (active && doc?.hidden) stop(); };
    const onActiveCtxMenu = () => { if (active) stop(); };

    const toggleActiveListeners = (on) => {
      if (on === activeBound) return;
      activeBound = on;
      const m = on ? 'addEventListener' : 'removeEventListener';
      if (win?.[m]) {
        try {
          win[m]('pointermove', onActiveMove, true);
          win[m]('mousemove', onActiveMove, true);
          win[m]('pointerup', onActiveUp, true);
          win[m]('mouseup', onActiveUp, true);
          win[m]('wheel', onActiveWheel, true);
          win[m]('keydown', onActiveKeyDown, true);
          win[m]('blur', onActiveBlur);
          win[m]('contextmenu', onActiveCtxMenu, true);
        } catch {}
      }
      if (doc?.[m]) {
        try { doc[m]('visibilitychange', onActiveVis); } catch {}
      }
    };

    const onDocMouseDown = (ev) => {
      if (isDead() || !ev) return;
      if (active) {
        if (ev.button === 1) {
          ev.preventDefault?.();
          suppressAuxUntil = nowFn() + 120;
        }
        stop();
        return;
      }
      if (ev.button !== 1 || ev.defaultPrevented || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      if (isInteractiveTarget(ev.target)) return;
      const container = findVerticalScrollContainer(ev.target, doc, win);
      if (!container) return;
      ev.preventDefault?.();
      active = true;
      mode = 'pending';
      scrollEl = container;
      anchorX = curX = Number(ev.clientX) || 0;
      anchorY = curY = Number(ev.clientY) || 0;
      downAt = nowFn();
      setGlobalFlag(true);
      mountReticle(anchorX, anchorY);
      toggleActiveListeners(true);
    };

    const onDocAuxClick = (ev) => {
      if (!ev || ev.button !== 1) return;
      if (active || nowFn() <= suppressAuxUntil) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
      }
    };

    const entryHost = isFn(win?.addEventListener) ? win : doc;
    if (entryHost?.addEventListener) {
      try {
        entryHost.addEventListener('mousedown', onDocMouseDown, true);
        entryHost.addEventListener('auxclick', onDocAuxClick, true);
      } catch {}
    }

    const destroy = () => {
      if (destroyed) return;
      destroyed = true;
      stop();
      if (entryHost?.removeEventListener) {
        try {
          entryHost.removeEventListener('mousedown', onDocMouseDown, true);
          entryHost.removeEventListener('auxclick', onDocAuxClick, true);
        } catch {}
      }
    };

    return {
      stop,
      destroy,
      isActive: () => active,
      getState: () => ({ active, mode, anchorX, anchorY, curX, curY, hasReticle: Boolean(reticle) }),
    };
  }

  const api = {
    isInteractiveTarget,
    findVerticalScrollContainer,
    computeVelocityPxPerSec,
    createMiddleAutoscrollController,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.__agPrismMiddleAutoscroll = api;
  if (typeof window !== 'undefined' && window !== G) window.__agPrismMiddleAutoscroll = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
