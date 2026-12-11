// Ch26 Host Media Reclaim Engine (non-destructive static large image decoding='async' guardian, off = 0 B)
(function (root, factory) {
const api = factory();
if (root) root.__agPrismHostMediaReclaimFactory = api;
if (typeof window !== 'undefined' && window && window !== root) window.__agPrismHostMediaReclaimFactory = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
'use strict';

const ATTR_OFFLOADED = 'data-ag-hp-media-offloaded', CONV_VIEW_SEL = '[data-testid="conversation-view"]';
const TRANSPARENT_1PX_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const LARGE_DATA_SRC_LEN = 120000, LARGE_PIXEL_AREA = 360000;
const GIF_RE = /^data:image\/gif\b|\.gif(?:[?#]|$)/i, DATA_IMG_RE = /^data:image\//i;
const ATTR_FILTER = ['src', 'srcset', 'class', 'alt', 'data-agy-ema-rendered', 'data-agy-ema-file'];

const isFn = (v) => typeof v === 'function';
const safe = (fn) => { try { return fn(); } catch {} };
const isEnabledCfg = (cfg) => !cfg || (cfg.hostPerf !== 'off' && cfg.hostPerf !== false);
const ga = (n, k) => (n && isFn(n.getAttribute) ? n.getAttribute(k) : null);
const sa = (n, k, v) => { if (n && isFn(n.setAttribute)) safe(() => n.setAttribute(k, v)); };
const ra = (n, k) => { if (n && isFn(n.removeAttribute)) safe(() => n.removeAttribute(k)); };
const hasAttr = (n, k) => (n && isFn(n.hasAttribute) ? Boolean(safe(() => n.hasAttribute(k))) : ga(n, k) !== null);
const qs = (n, s) => safe(() => (n && isFn(n.querySelector) ? n.querySelector(s) : null)) || null;
const qsa = (n, s) => safe(() => { const l = n && isFn(n.querySelectorAll) ? n.querySelectorAll(s) : null; return l ? Array.from(l) : []; }) || [];
const isImg = (n) => Boolean(n && (!n.nodeType || n.nodeType === 1) && String(n.tagName || '').toUpperCase() === 'IMG');
const readSrc = (img) => (img ? (ga(img, 'src') || (typeof img.src === 'string' ? img.src : '')) : '');
const natSize = (img) => [Number(img.naturalWidth) || 0, Number(img.naturalHeight) || 0];

const hasClass = (el, cls) => {
if (!el) return false;
if (el.classList && isFn(el.classList.contains) && el.classList.contains(cls)) return true;
const raw = typeof el.className === 'string' ? el.className : (ga(el, 'class') || '');
return raw ? raw.split(/\s+/).includes(cls) : false;
};

const isInConvView = (el) => {
if (!el || el.isConnected === false) return false;
if (isFn(el.closest)) return Boolean(el.closest(CONV_VIEW_SEL));
for (let c = el, i = 0; c && i < 32; c = c.parentElement || c.parentNode, i++) if (ga(c, 'data-testid') === 'conversation-view') return true;
return false;
};

const isResponsive = (img) => (
hasAttr(img, 'srcset') || (typeof img.srcset === 'string' && Boolean(img.srcset.trim())) ||
(isFn(img.closest) ? Boolean(img.closest('picture')) : String(img.parentElement?.tagName || '').toUpperCase() === 'PICTURE')
);

const isStickerImg = (img) => {
if (!img) return false;
if (hasClass(img, 'agy-ema-sticker')) return true;
if (hasAttr(img, 'data-agy-ema-rendered') || hasAttr(img, 'data-agy-ema-file')) return true;
const alt = ga(img, 'alt') ?? (typeof img.alt === 'string' ? img.alt : '');
return String(alt || '').trim().toLowerCase().startsWith('ema:');
};

function isTargetMediaImg(img) {
if (!isImg(img) || img.isConnected === false || !isInConvView(img) || isResponsive(img) || isStickerImg(img)) return false;
if (img.complete === false) return false;
const [nw, nh] = natSize(img);
if (nw <= 0) return false;
const src = readSrc(img);
if (!src || src === TRANSPARENT_1PX_GIF || GIF_RE.test(src)) return false;
return (DATA_IMG_RE.test(src) && src.length >= LARGE_DATA_SRC_LEN) || (nw * nh >= LARGE_PIXEL_AREA);
}

function mountHostMediaReclaim(opts) {
const o = opts && typeof opts === 'object' ? opts : {};
const doc = o.doc || (typeof document !== 'undefined' ? document : null);
const win = o.root || (typeof window !== 'undefined' ? window : globalThis);
const state = { status: 'active' };

let lastConvView = null, domBusUnsub = null, fallbackMo = null, loadBound = false;
const origDecodingMap = new WeakMap(), trackedImgs = new Set(), hintedImgs = new Set();

const eachImg = (node, fn) => { if (isImg(node)) fn(node); else for (const img of qsa(node, 'img')) fn(img); };
const isAsyncDecoding = (img) => ga(img, 'decoding') === 'async' || img.decoding === 'async';

function applyDecodingHint(img) {
if (!img || isAsyncDecoding(img)) return;
if (!origDecodingMap.has(img)) {
const hadAttr = hasAttr(img, 'decoding');
const attrVal = hadAttr ? ga(img, 'decoding') : null;
const propVal = typeof img.decoding === 'string' ? img.decoding : undefined;
origDecodingMap.set(img, { hadAttr, attrVal, propVal });
}
safe(() => { if (img.decoding !== 'async') img.decoding = 'async'; });
sa(img, 'decoding', 'async');
hintedImgs.add(img);
}

function restoreDecodingHint(img) {
if (!img) return;
const orig = origDecodingMap.get(img);
if (orig) {
if (orig.hadAttr) sa(img, 'decoding', orig.attrVal != null ? orig.attrVal : '');
else ra(img, 'decoding');
safe(() => {
if (orig.propVal !== undefined) img.decoding = orig.propVal;
else if (Object.prototype.hasOwnProperty.call(img, 'decoding')) delete img.decoding;
});
origDecodingMap.delete(img);
}
hintedImgs.delete(img);
}

function untrackImg(img) {
if (!img) return;
restoreDecodingHint(img);
trackedImgs.delete(img);
}

function trackImg(img) {
if (!img) return;
if (hasAttr(img, ATTR_OFFLOADED)) ra(img, ATTR_OFFLOADED);
if (!isTargetMediaImg(img)) { untrackImg(img); return; }
trackedImgs.add(img);
applyDecodingHint(img);
}

function scanNow() {
if (state.status !== 'active' || !doc) return getStatus();
for (const node of qsa(doc, `[${ATTR_OFFLOADED}]`)) ra(node, ATTR_OFFLOADED);
const cv = qs(doc, CONV_VIEW_SEL);
lastConvView = cv;
const liveImgs = new Set(cv ? qsa(cv, 'img') : []);
for (const prev of [...trackedImgs]) {
if (!liveImgs.has(prev) || prev.isConnected === false || !isTargetMediaImg(prev)) untrackImg(prev);
}
for (const img of liveImgs) trackImg(img);
return getStatus();
}

function onIntersect(entries) {
if (state.status !== 'active' || !Array.isArray(entries)) return;
for (let i = 0; i < entries.length; i++) {
const img = entries[i] && entries[i].target;
if (!img) continue;
if (img.isConnected === false) untrackImg(img);
else trackImg(img);
}
}

const onImgLoad = (ev) => {
if (state.status !== 'active') return;
const t = ev && ev.target;
if (isImg(t)) trackImg(t);
};

const handleMutations = (recs) => {
if (state.status !== 'active' || !Array.isArray(recs)) return;
let needRescan = false;
for (let i = 0; i < recs.length; i++) {
const m = recs[i];
if (!m) continue;
if (m.type === 'childList') {
for (let j = 0; m.removedNodes && j < m.removedNodes.length; j++) { const n = m.removedNodes[j]; if (n === lastConvView) needRescan = true; eachImg(n, untrackImg); }
for (let j = 0; m.addedNodes && j < m.addedNodes.length; j++) { const n = m.addedNodes[j]; if (!n || n.isConnected === false) continue; if (!isImg(n) && (ga(n, 'data-testid') === 'conversation-view' || qs(n, CONV_VIEW_SEL))) needRescan = true; eachImg(n, trackImg); }
} else if (m.type === 'attributes' && isImg(m.target)) {
trackImg(m.target);
}
}
if (needRescan) scanNow();
};

function attachObservers() {
if (state.status !== 'active' || !doc) return;
if (!loadBound) { loadBound = true; safe(() => { doc.addEventListener?.('load', onImgLoad, true); }); }
const bus = win && win.__agPrismDomBus;
if (!domBusUnsub && bus && isFn(bus.subscribe)) {
safe(() => { domBusUnsub = bus.subscribe('host-media-reclaim', handleMutations, { doc, win, priority: 'low', throttleMs: 80, observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: ATTR_FILTER } }); });
} else if (!domBusUnsub && !fallbackMo) {
const MO = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
const parent = qs(doc, CONV_VIEW_SEL)?.parentElement || doc.body || doc.documentElement;
if (isFn(MO) && parent) safe(() => { fallbackMo = new MO(handleMutations); fallbackMo.observe(parent, { childList: true, subtree: true, attributes: true, attributeFilter: ATTR_FILTER }); });
}
}

function detachObservers() {
if (domBusUnsub) { safe(domBusUnsub); domBusUnsub = null; }
if (fallbackMo) { safe(() => fallbackMo.disconnect?.()); fallbackMo = null; }
if (loadBound) { loadBound = false; safe(() => { doc?.removeEventListener?.('load', onImgLoad, true); }); }
}

function destroy() {
if (state.status === 'destroyed') return getStatus();
state.status = 'destroyed';
detachObservers();
for (const img of [...hintedImgs]) restoreDecodingHint(img);
for (const img of [...trackedImgs]) restoreDecodingHint(img);
for (const node of qsa(doc, `[${ATTR_OFFLOADED}]`)) ra(node, ATTR_OFFLOADED);
trackedImgs.clear();
hintedImgs.clear();
lastConvView = null;
return getStatus();
}

function sync(nextCfg) {
const cfg = nextCfg && typeof nextCfg === 'object' ? nextCfg : {};
if (!isEnabledCfg(cfg)) return destroy();
state.status = 'active';
attachObservers();
return scanNow();
}

function getStatus() { return { status: state.status, observedCount: trackedImgs.size, reclaimedCount: 0, hintedCount: hintedImgs.size, hidden: Boolean(doc?.hidden) }; }
function getDebugState() { return { destroyed: state.status === 'destroyed', hasIo: false, ioRoot: null, hasDomBus: Boolean(domBusUnsub), hasFallbackMo: Boolean(fallbackMo), ...getStatus() }; }

if (!isEnabledCfg(o.config)) destroy(); else sync(o.config || {});
return { sync, destroy, scanNow, getStatus, getDebugState, _onIntersect: onIntersect };
}

return { ATTR_OFFLOADED, TRANSPARENT_1PX_GIF, isTargetMediaImg, mountHostMediaReclaim };
});
