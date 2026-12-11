// Obsidian Prism - Right Side Panel Vertical Tabs Tab Anatomy, Actions, Pins & Owned Icons (vtabs-dom-actions.js)
// @host-compat: 选择器统一收口至 src/compat/host-selectors.cjs (HOST_INTERACTION_SELECTORS)
(function (G) {
  'use strict';

  function init(ns) {
    const {
      HOST_SEL, ATTR_ACTION, ATTR_PINNED, ATTR_CLOSE_WRAP, ATTR_CLOSE_READY, ATTR_TOP_CLUSTER,
      ATTR_ROLE, ATTR_DUP_ORD, ATTR_NATIVE_ICON_HIDDEN, ATTR_RUNNING, TONE_SLOTS, BASE_TONE_SLOTS,
      SUBAGENT_TAB_ID_RE, PLAIN_FILE_EXT_RE, ROLE_DIRECTOR_RE, ROLE_AUDIT_RE, ROLE_ENG_RE,
      CLOSE_HINT_RE, UNPIN_HINT_RE, PIN_HINT_RE, NON_CLOSE_BTN_RE, CLOSE_GLYPH_RE, LABEL_HINT_RE, META_HINT_RE,
      CAT_BTW_RE, CAT_BTW_ICON_RE, CAT_BROWSER_RE, CAT_BROWSER_ICON_RE, CAT_DIFF_RE,
      CAT_DIFF_ICON_RE, CAT_TERM_RE, CAT_TERM_ICON_RE, CAT_DOC_RE, CAT_DOC_ICON_RE,
      CAT_PLUGIN_RE, CAT_PLUGIN_ICON_RE,
      isFn, ga, ha, sa, ra, setAttrIfChanged, qs, qa, tagU, isEl, clsOf, markOwned, ownedEl, removeEl, svgEl, svgRoot,
      isExcluded, isOrContainsAny, getBtnHint, isOwnNode, getTabId,
    } = ns;
    const hostSel = HOST_SEL || {};
    const tabTriggerSel = hostSel.sidePanelTabTrigger;

    const PIN_CLASS_RE = /\b(?:pinned|sticky|sticky-normal|sticky-compact|sticky-shrink|is-pinned)\b/i;

    function extractTextExcluding(node, skip) {
      if (!node || isExcluded(node, skip) || isOwnNode(node)) return '';
      if (node.nodeType === 3) return String(node.nodeValue ?? node.data ?? '');
      if (!isEl(node)) return '';
      const tag = tagU(node);
      if (tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') return '';
      const cn = node.childNodes;
      if (cn && cn.length > 0) {
        let out = '';
        for (let i = 0; i < cn.length; i++) {
          const child = cn[i];
          if (!child || isExcluded(child, skip) || isOwnNode(child)) continue;
          const part = extractTextExcluding(child, skip);
          if (!part) continue;
          if (child.nodeType === 3) out += part;
          else { if (out && !/\s$/.test(out) && !/^\s/.test(part)) out += ' '; out += part; }
        }
        return out.replace(/\s+/g, ' ').trim();
      }
      return String(node.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function detectCloseButton(tab) {
      const btns = qa(tab, 'button, [role="button"]').filter((b) => b !== tab && !isOwnNode(b) && ga(b, 'role') !== 'tab');
      if (!btns.length) return null;
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        const hint = getBtnHint(b);
        if (CLOSE_HINT_RE.test(hint)) return b;
        const txt = String(b.textContent || '').trim();
        if (txt && CLOSE_GLYPH_RE.test(txt)) return b;
      }
      const last = btns[btns.length - 1];
      const lastHint = getBtnHint(last);
      if (NON_CLOSE_BTN_RE.test(lastHint) || PIN_HINT_RE.test(lastHint) || UNPIN_HINT_RE.test(lastHint) || ha(last, 'data-tab-id') || qs(last, tabTriggerSel)) return null;
      const lastText = extractTextExcluding(last, null);
      if (lastText.length > 1 && !CLOSE_GLYPH_RE.test(lastText)) return null;
      const wrapsLabel = qa(last, 'span, div, p, label').some((el) => {
        const t = extractTextExcluding(el, null);
        return t.length > 1 && !CLOSE_GLYPH_RE.test(t);
      });
      if (wrapsLabel || extractTextExcluding(tab, last).length === 0) return null;
      return last;
    }

    function detectTabAuxActions(tab, closeBtn) {
      const auxBtns = [];
      const actionSet = new Set();
      const btns = qa(tab, 'button, [role="button"]');
      const hasTrigger = ga(tab, 'role') === 'tab' || ha(tab, 'data-tab-id') || Boolean(qs(tab, tabTriggerSel));

      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (!b || b === tab || b === closeBtn || isOwnNode(b)) continue;
        if (ga(b, 'role') === 'tab' || ha(b, 'data-tab-id') || qs(b, tabTriggerSel)) continue;
        const hint = getBtnHint(b);
        let isAux = UNPIN_HINT_RE.test(hint) || PIN_HINT_RE.test(hint) || NON_CLOSE_BTN_RE.test(hint);
        if (!isAux && hasTrigger) {
          const bTxt = extractTextExcluding(b, null);
          const wrapsLabel = qa(b, 'span, div, p, label').some((el) => extractTextExcluding(el, null).length > 1);
          if (!wrapsLabel && !CLOSE_GLYPH_RE.test(bTxt) && bTxt.length <= 1 && (qs(b, 'svg, img') || bTxt.length === 1) && extractTextExcluding(tab, b).length > 0) {
            isAux = true;
          }
        }
        if (isAux) { auxBtns.push(b); actionSet.add(b); }
      }

      const combined = closeBtn ? [closeBtn, ...auxBtns] : auxBtns;
      for (let i = 0; i < combined.length; i++) {
        let cur = combined[i]?.parentElement;
        while (cur && cur !== tab) {
          if (isOwnNode(cur) || ga(cur, 'role') === 'tab' || ha(cur, 'data-tab-id') || qs(cur, tabTriggerSel)) break;
          if (extractTextExcluding(cur, combined) !== '') break;
          const icons = qa(cur, 'svg, img');
          let outerIcon = false;
          for (let k = 0; k < icons.length; k++) {
            if (!isOwnNode(icons[k]) && !isExcluded(icons[k], combined)) { outerIcon = true; break; }
          }
          if (outerIcon) break;
          actionSet.add(cur);
          cur = cur.parentElement;
        }
      }
      return { auxBtns, actionNodes: Array.from(actionSet) };
    }

    function detectCloseWrapNodes(tab, closeBtn, pinned) {
      if (pinned || !tab || !closeBtn) return [];
      const wraps = [];
      let cur = closeBtn.parentElement;
      while (cur && cur !== tab) {
        if (isOwnNode(cur) || ga(cur, 'role') === 'tab' || ha(cur, 'data-tab-id') || qs(cur, tabTriggerSel)) break;
        wraps.push(cur);
        cur = cur.parentElement;
      }
      return wraps;
    }

    function hasPinTrueAttr(el) {
      if (!el) return false;
      return (
        ga(el, 'data-pinned') === 'true' || ga(el, 'data-pinned') === '1' ||
        ga(el, 'data-is-pinned') === 'true' || ga(el, 'data-is-pinned') === '1' ||
        ga(el, 'data-sticky') === 'true' || ga(el, 'data-sticky') === '1' ||
        PIN_CLASS_RE.test(clsOf(el))
      );
    }

    function detectTabPinned(tab, matchedRedux, closeBtn, auxBtns) {
      if (matchedRedux && typeof matchedRedux === 'object' && (matchedRedux.pinned === true || matchedRedux.isPinned === true || matchedRedux.sticky === true)) {
        return true;
      }
      if (hasPinTrueAttr(tab)) return true;
      const triggers = qa(tab, tabTriggerSel);
      for (let i = 0; i < triggers.length; i++) {
        if (!isOwnNode(triggers[i]) && (hasPinTrueAttr(triggers[i]) || ga(triggers[i], 'aria-pressed') === 'true')) return true;
      }
      if (qs(tab, '.codicon-pinned, [data-pinned="true"], [data-is-pinned="true"]')) return true;
      if (Array.isArray(auxBtns)) {
        for (let i = 0; i < auxBtns.length; i++) {
          const b = auxBtns[i];
          const hint = getBtnHint(b);
          if (UNPIN_HINT_RE.test(hint) || /\bcodicon-pinned\b/i.test(hint)) return true;
          if (!PIN_HINT_RE.test(hint)) continue;
          if (ga(b, 'aria-pressed') === 'true' || ga(b, 'data-pinned') === 'true' || ga(b, 'data-state') === 'on' || ga(b, 'data-state') === 'active' || ga(b, 'data-active') === 'true') return true;
          if (ga(b, 'aria-pressed') === 'false' || ga(b, 'data-pinned') === 'false' || ga(b, 'data-state') === 'off' || ga(b, 'data-active') === 'false') continue;
          if (!closeBtn && !b.closest?.(hostSel.auxTabHoverActions)) return true;
        }
      }
      return false;
    }

    function hasNonCloseIcon(tab, skip) {
      const icons = qa(tab, 'svg, img');
      for (let i = 0; i < icons.length; i++) {
        const ic = icons[i];
        if (isOwnNode(ic) || isExcluded(ic, skip)) continue;
        return true;
      }
      return false;
    }

    // 语义图标锚点：始终解析到原生图标本体（svg / img），而非 [data-ag-vtabs-icon="1"] 包裹容器。
    // 否则二次同步时容器已带标，会把语义图标插到容器外侧（与被隐藏的原生图标不同父）造成漂移。
    function findTabIconTarget(tab, skip) {
      const icons = qa(tab, 'svg, img');
      for (let i = 0; i < icons.length; i++) {
        const ic = icons[i];
        if (isOwnNode(ic) || isExcluded(ic, skip)) continue;
        return ic;
      }
      const wrapped = qs(tab, '[data-ag-vtabs-icon="1"]');
      return wrapped && !isOwnNode(wrapped) ? wrapped : null;
    }

    function containsIconOrButton(el, skip) {
      if (!isEl(el)) return false;
      const tag = tagU(el);
      if (tag === 'SVG' || tag === 'IMG' || tag === 'BUTTON' || ga(el, 'role') === 'button' || ga(el, 'role') === 'tab') return true;
      if (isOrContainsAny(el, skip)) return true;
      return Boolean(qs(el, 'svg, img, button, [role="button"], [role="tab"]'));
    }

    function isPureIconWrapper(el, skip) {
      if (!isEl(el) || isOwnNode(el) || isExcluded(el, skip)) return false;
      if (isOrContainsAny(el, skip)) return false;
      const tag = tagU(el);
      const role = ga(el, 'role');
      if (tag === 'SVG' || tag === 'IMG' || tag === 'BUTTON' || role === 'button' || role === 'tab') return false;
      if (qs(el, 'button, [role="button"], [role="tab"]') || !qs(el, 'svg, img')) return false;
      return extractTextExcluding(el, skip) === '';
    }

    function inspectTabElements(tab, skip) {
      const labelCandidates = [];
      const iconWrappers = [];
      const walk = (parent, depth) => {
        const kids = parent?.children || [];
        for (let i = 0; i < kids.length; i++) {
          const ch = kids[i];
          if (!isEl(ch) || isOwnNode(ch) || isExcluded(ch, skip)) continue;
          const tag = tagU(ch);
          if (tag === 'SVG' || tag === 'IMG') continue;
          if (isPureIconWrapper(ch, skip)) { iconWrappers.push(ch); continue; }
          const role = ga(ch, 'role');
          if (tag === 'BUTTON' || role === 'button') {
            if (role === 'tab' || ha(ch, 'data-tab-id')) { if (depth < 6) walk(ch, depth + 1); continue; }
            const btnTxt = extractTextExcluding(ch, skip);
            if (btnTxt && !CLOSE_GLYPH_RE.test(btnTxt)) {
              if (ch.children?.length > 0 && depth < 6) walk(ch, depth + 1);
              else if (!qs(ch, 'svg, img') && btnTxt.length > 1) labelCandidates.push({ el: ch, score: btnTxt.length * 10 - depth });
            }
            continue;
          }
          if (containsIconOrButton(ch, skip)) { if (depth < 6) walk(ch, depth + 1); continue; }
          const txt = extractTextExcluding(ch, skip);
          if (!txt) continue;
          const hint = `${clsOf(ch)} ${ga(ch, 'data-testid') || ''}`;
          const score = txt.length * 10 + (LABEL_HINT_RE.test(hint) ? 50 : 0) - (META_HINT_RE.test(hint) ? 80 : 0) - (ga(ch, 'aria-hidden') === 'true' ? 500 : 0) - depth;
          labelCandidates.push({ el: ch, score });
        }
      };
      walk(tab, 0);
      let labelEl = null;
      let bestScore = -Infinity;
      for (let i = 0; i < labelCandidates.length; i++) {
        if (labelCandidates[i].score > bestScore) { bestScore = labelCandidates[i].score; labelEl = labelCandidates[i].el; }
      }
      const metaEls = [];
      for (let i = 0; i < labelCandidates.length; i++) if (labelCandidates[i].el !== labelEl) metaEls.push(labelCandidates[i].el);
      return { labelEl, metaEls, iconWrappers };
    }

    function collectIconHints(tab, skip) {
      const hints = [];
      const nodes = qa(tab, 'svg, img, [data-host-icon], [data-icon], [data-ag-vtabs-icon="1"]');
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (isOwnNode(n) || isExcluded(n, skip)) continue;
        for (const v of [ga(n, 'data-host-icon'), ga(n, 'data-icon'), ga(n, 'aria-label'), clsOf(n)]) {
          if (v) hints.push(v);
        }
      }
      return hints.join(' ');
    }

    function classifyFromDom(tab, skip, visibleText, tabId) {
      const effTabId = tabId || getTabId(tab, skip);
      const combined = `${ga(tab, 'data-testid') || ''} ${ga(tab, 'aria-label') || ''} ${effTabId} ${ga(tab, 'id') || ''} ${visibleText || ''}`.trim();
      const iconHints = collectIconHints(tab, skip);
      if (CAT_BTW_RE.test(combined) || CAT_BTW_ICON_RE.test(iconHints)) return 'btw';
      // 真实子代理标签（subagent_convo__* / subagent-* / swarm-*）最高优先级锁定 plugin，
      // 绝不被标题里的 diff/审查/文档/npm 等字样抢占退回宿主双圆图标
      if (SUBAGENT_TAB_ID_RE.test(effTabId) && !PLAIN_FILE_EXT_RE.test(effTabId)) return 'plugin';
      if (CAT_BROWSER_RE.test(combined) || CAT_BROWSER_ICON_RE.test(iconHints)) return 'browser';
      if (CAT_DIFF_RE.test(combined) || CAT_DIFF_ICON_RE.test(iconHints)) return 'diff';
      if (CAT_TERM_RE.test(combined) || CAT_TERM_ICON_RE.test(iconHints)) return 'term';
      if (CAT_DOC_RE.test(combined) || CAT_DOC_ICON_RE.test(iconHints)) return 'doc';
      if (CAT_PLUGIN_RE.test(combined) || CAT_PLUGIN_ICON_RE.test(iconHints)) return 'plugin';
      return 'other';
    }

    function upsertOrdChip(doc, tab, ord) {
      const existing = qa(tab, '.ag-cs-vtabs-ord');
      let chip = existing[0] || null;
      for (let i = 1; i < existing.length; i++) removeEl(existing[i]);
      const txt = `#${ord}`;
      if (!chip) {
        chip = ownedEl(doc, 'span');
        chip.className = 'ag-cs-vtabs-ord';
        sa(chip, 'aria-hidden', 'true');
        chip.textContent = txt;
        tab.appendChild(chip);
      } else {
        markOwned(chip, false);
        if (chip.textContent !== txt) chip.textContent = txt;
        const kids = tab.children || [];
        if (kids[kids.length - 1] !== chip) tab.appendChild(chip);
      }
    }

    function removeOrdChips(tab) {
      qa(tab, '.ag-cs-vtabs-ord').forEach(removeEl);
    }

    // 唯一折叠/展开键：双折箭 + 极细停靠轨道线（严禁任何 <rect> 外框，避免与宿主方框按钮混淆）
    const TOGGLE_ICON_SPEC = {
      expanded: {
        rail: { x1: '13.5', y1: '3.5', x2: '13.5', y2: '12.5', opacity: '0.72' },
        arrows: ['3 4.5 6.5 8 3 11.5', '7.5 4.5 11 8 7.5 11.5'],
      },
      collapsed: {
        rail: { x1: '2.5', y1: '3.5', x2: '2.5', y2: '12.5', opacity: '0.72' },
        arrows: ['8.5 4.5 5 8 8.5 11.5', '13 4.5 9.5 8 13 11.5'],
      },
    };

    function buildToggleIcon(doc, collapsed) {
      if (!doc || !isFn(doc.createElementNS)) {
        const sp = doc.createElement('span');
        sa(sp, 'aria-hidden', 'true');
        return { svg: sp, rail: null, arrows: [] };
      }
      const spec = collapsed ? TOGGLE_ICON_SPEC.collapsed : TOGGLE_ICON_SPEC.expanded;
      const svg = svgRoot(doc, 15);
      const rail = svgEl(doc, 'line', spec.rail);
      svg.appendChild(rail);
      const arrows = [];
      for (let i = 0; i < spec.arrows.length; i++) {
        const pl = svgEl(doc, 'polyline', { points: spec.arrows[i] });
        svg.appendChild(pl);
        arrows.push(pl);
      }
      return { svg, rail, arrows };
    }

    function syncToggleIconState(icon, collapsed) {
      if (!icon || !icon.rail || !icon.arrows || !icon.arrows.length) return;
      const spec = collapsed ? TOGGLE_ICON_SPEC.collapsed : TOGGLE_ICON_SPEC.expanded;
      const keys = Object.keys(spec.rail);
      for (let i = 0; i < keys.length; i++) sa(icon.rail, keys[i], spec.rail[keys[i]]);
      for (let i = 0; i < icon.arrows.length && i < spec.arrows.length; i++) sa(icon.arrows[i], 'points', spec.arrows[i]);
    }

    // 4 类极简线性角色图标（15x15 / viewBox 0 0 16 16 / stroke currentColor 1.5 / fill none）
    // director = 几何棱镜菱形（切面横线），15px/14px 下一眼辨识「视觉导演」，绝不撞脸警示三角
    const ROLE_ICON_SPECS = {
      director: [['path', { d: 'M8 1.8 L13.4 8 L8 14.2 L2.6 8 Z' }], ['line', { x1: '2.6', y1: '8', x2: '13.4', y2: '8', opacity: '0.48' }]],
      audit: [['path', { d: 'M8 1.8 L13 3.8 V7.9 C13 11 10.9 13.2 8 14.2 C5.1 13.2 3 11 3 7.9 V3.8 Z' }], ['polyline', { points: '5.8 7.9 7.4 9.5 10.3 6.4' }]],
      eng: [['polyline', { points: '5.6 4.6 2.4 8 5.6 11.4' }], ['polyline', { points: '10.4 4.6 13.6 8 10.4 11.4' }], ['line', { x1: '8.9', y1: '3.4', x2: '7.1', y2: '12.6' }]],
      agent: [['circle', { cx: '8', cy: '8', r: '1.9' }], ['path', { d: 'M2.6 8 C4.4 5 6.2 3.9 8 3.9 C9.8 3.9 11.6 5 13.4 8 C11.6 11 9.8 12.1 8 12.1 C6.2 12.1 4.4 11 2.6 8 Z', opacity: '0.62' }]],
    };

    function buildRoleIcon(doc, role) {
      if (!doc || !isFn(doc.createElementNS)) return null;
      const spec = ROLE_ICON_SPECS[role] || ROLE_ICON_SPECS.agent;
      const svg = svgRoot(doc, 15);
      for (let i = 0; i < spec.length; i++) svg.appendChild(svgEl(doc, spec[i][0], spec[i][1]));
      return svg;
    }

    // 仅真子代理才分派语义角色：
    // 1) 常规类别（doc/diff/file/term/browser/btw）与标题/ID 含常见代码/文档扩展名的普通文件标签一律强制跳过；
    // 2) ID 未命中子代理前缀时，仅当 cat 为 plugin/other 且标题明确含子代理/Swarm 语义才分派，
    //    绝不因通用 plugin 类别就无条件替换普通扩展/MCP 插件标签的原生图标。
    const SUBAGENT_TITLE_RE = /swarm\s*worker|\bswarm\b|subagent|子代理/i;
    const REGULAR_CATS = new Set(['doc', 'diff', 'file', 'term', 'browser', 'btw']);
    // 已确认子代理 ID 时，角色关键词分派前先剔除带扩展名的文件名片段（如 ui-runtime.js），
    // 避免 \bui\b 之类关键词被文件名误触发
    const FILE_TOKEN_STRIP_RE = new RegExp(`\\S*${PLAIN_FILE_EXT_RE.source}`, 'gi');
    function resolveSubagentRole(tab, skip, visibleText, cat, tabId, matchedRedux) {
      const idText = String(tabId || getTabId(tab, skip) || '');
      const fullText = [visibleText, ga(tab, 'title'), ga(tab, 'aria-label'), matchedRedux?.title, matchedRedux?.label].filter(Boolean).join(' ');
      const idHit = SUBAGENT_TAB_ID_RE.test(idText) && !PLAIN_FILE_EXT_RE.test(idText);
      if (!idHit) {
        if (REGULAR_CATS.has(cat)) return '';
        if (PLAIN_FILE_EXT_RE.test(fullText) || PLAIN_FILE_EXT_RE.test(idText)) return '';
        if (!((cat === 'plugin' || cat === 'other') && SUBAGENT_TITLE_RE.test(fullText))) return '';
        return ROLE_DIRECTOR_RE.test(fullText) ? 'director' : ROLE_AUDIT_RE.test(fullText) ? 'audit' : ROLE_ENG_RE.test(fullText) ? 'eng' : 'agent';
      }
      const hay = `${fullText.replace(FILE_TOKEN_STRIP_RE, ' ')} ${idText}`;
      return ROLE_DIRECTOR_RE.test(hay) ? 'director' : ROLE_AUDIT_RE.test(hay) ? 'audit' : ROLE_ENG_RE.test(hay) ? 'eng' : 'agent';
    }

    // 每标签被隐藏的原生图标引用追踪：WeakMap(tab -> 节点) + 活跃集合（供卸载时连已脱离文档的旧 SVG 一并清标）
    let hiddenNativeByTab = new WeakMap();
    const trackedHiddenNodes = new Set();

    function untrackHiddenNative(tab) {
      const prevNode = tab ? hiddenNativeByTab.get(tab) : null;
      if (!prevNode) return;
      if (ha(prevNode, ATTR_NATIVE_ICON_HIDDEN)) ra(prevNode, ATTR_NATIVE_ICON_HIDDEN);
      hiddenNativeByTab.delete(tab);
      trackedHiddenNodes.delete(prevNode);
    }

    function trackHiddenNative(tab, node) {
      if (!tab || !node) return;
      hiddenNativeByTab.set(tab, node);
      trackedHiddenNodes.add(node);
    }

    // 卸载 / destroy 收口：遍历活跃集合清除隐藏标记（含已被宿主替换、脱离文档的旧原生 SVG），随后清空追踪表
    function clearAllTrackedHiddenNativeIcons() {
      for (const node of trackedHiddenNodes) {
        if (node && ha(node, ATTR_NATIVE_ICON_HIDDEN)) ra(node, ATTR_NATIVE_ICON_HIDDEN);
      }
      trackedHiddenNodes.clear();
      hiddenNativeByTab = new WeakMap();
    }

    function removeSemIcon(tab) {
      if (!tab) return;
      qa(tab, '.ag-cs-vtabs-sem-icon').forEach(removeEl);
      qa(tab, `[${ATTR_NATIVE_ICON_HIDDEN}="1"]`).forEach((n) => { ra(n, ATTR_NATIVE_ICON_HIDDEN); trackedHiddenNodes.delete(n); });
      // 即使该 SVG 已脱离 tab / DOM，也必须按追踪表清掉旧记录
      untrackHiddenNative(tab);
      if (ha(tab, ATTR_ROLE)) ra(tab, ATTR_ROLE);
    }

    function upsertSemIcon(doc, tab, role, iconTarget) {
      if (!doc || !tab || !role || !iconTarget || !iconTarget.parentNode) { removeSemIcon(tab); return; }
      // 切换 / 重新绑定图标目标前，先清掉该 tab 旧记录（含已被宿主替换脱离文档的旧 SVG 节点）上的隐藏标记
      untrackHiddenNative(tab);
      const existing = qa(tab, '.ag-cs-vtabs-sem-icon');
      let wrap = existing.find((n) => ga(n, ATTR_ROLE) === role) || null;
      existing.forEach((n) => { if (n !== wrap) removeEl(n); });
      if (!wrap) {
        wrap = ownedEl(doc, 'span');
        wrap.className = 'ag-cs-vtabs-sem-icon';
        sa(wrap, 'aria-hidden', 'true');
        sa(wrap, ATTR_ROLE, role);
      }
      if (!qs(wrap, 'svg')) {
        const icon = buildRoleIcon(doc, role);
        if (!icon) { removeEl(wrap); return; }
        wrap.appendChild(icon);
      }
      // 锚点始终取原生图标本体（svg / img），保证语义图标与被隐藏的原生图标同父、落在同一个图标盒子里
      const parent = iconTarget.parentNode;
      if (wrap.parentNode !== parent || wrap.nextSibling !== iconTarget) {
        if (wrap.parentNode) removeEl(wrap);
        parent.insertBefore?.(wrap, iconTarget);
      }
      // 仅当语义图标成功构造并插入父节点后，才给新 iconTarget 打标并登记进追踪表
      if (wrap.parentNode !== parent) return;
      setAttrIfChanged(iconTarget, ATTR_NATIVE_ICON_HIDDEN, '1');
      trackHiddenNative(tab, iconTarget);
      setAttrIfChanged(tab, ATTR_ROLE, role);
    }

    // ord > 0 表示该组存在撞脸（count >= 2），此时组内全部成员（含第 1 个）都要打标 1/2/3
    function syncDupBadge(doc, tab, ord) {
      const badges = qa(tab, '.ag-cs-vtabs-dup-badge');
      if (!(ord >= 1)) {
        badges.forEach(removeEl);
        if (ha(tab, ATTR_DUP_ORD)) ra(tab, ATTR_DUP_ORD);
        return;
      }
      const txt = String(ord);
      const badge = badges[0] || ownedEl(doc, 'span');
      badges.forEach((n) => { if (n !== badge) removeEl(n); });
      if (!badge.parentNode) {
        badge.className = 'ag-cs-vtabs-dup-badge';
        sa(badge, 'aria-hidden', 'true');
        tab.appendChild(badge);
      }
      if (badge.textContent !== txt) badge.textContent = txt;
      setAttrIfChanged(tab, ATTR_DUP_ORD, txt);
    }

    function syncRenderedTabMarks(
      doc, body, agentMgr, hostSubs, motionMgr, collapsedUxMgr,
      tabInfos, catTotals, reduxState, motionTier, blurFrozen, runningBtwSqIds,
      currentRunKeys, currentTabEls, stamp, nextMarked, prevMarked, titleStamped,
      activeTitleMutSet, clearCssVarTracked, touchedNodes
    ) {
      const nextTitleNodes = new Set();
      const groupSeen = Object.create(null);
      const groupTotals = Object.create(null);
      const nextRoleTabs = new Set();

      // Pass 1：语义角色图标 + 组内序号 + 色条档位分配（groupKey 唯一标识分组，sem:<role> 或 cat:<cat>）
      for (let i = 0; i < tabInfos.length; i++) {
        const info = tabInfos[i];
        const { tab, skipNodes, visibleText, cat, stableId, matchedRedux } = info;
        const role = resolveSubagentRole(tab, skipNodes, visibleText, cat, stableId, matchedRedux);
        const groupKey = role ? `sem:${role}` : `cat:${cat}`;
        info.role = role;
        info.groupKey = groupKey;
        if (role) nextRoleTabs.add(tab);
        info.groupOrd = (groupSeen[groupKey] || 0) + 1;
        groupSeen[groupKey] = info.groupOrd;
        groupTotals[groupKey] = (groupTotals[groupKey] || 0) + 1;
        info.iconTarget = role ? findTabIconTarget(tab, skipNodes) : null;
        // 仅子代理/插件类走 6 档冷暖棱镜色盘，其余 6 类维持 4 档（CSS 侧同样只给 plugin 声明 p4/p5）
        info.tone = (info.groupOrd - 1) % (cat === 'plugin' || role ? TONE_SLOTS : BASE_TONE_SLOTS);
      }

      for (let i = 0; i < tabInfos.length; i++) {
        const info = tabInfos[i];
        const { tab, closeBtn, actionNodes, skipNodes, visibleText, cat, sqCascadeId, active, pinned, closeWraps, role, groupKey, groupOrd, tone } = info;
        stamp(tab, 'data-ag-vtabs-tab');
        if (active) {
          stamp(tab, 'data-ag-vtabs-active');
          if (!pinned && closeBtn && collapsedUxMgr.isTabCloseReady(tab)) stamp(tab, ATTR_CLOSE_READY);
        }
        if (pinned) stamp(tab, ATTR_PINNED);
        if (closeBtn) stamp(closeBtn, 'data-ag-vtabs-close');
        for (let j = 0; j < actionNodes.length; j++) stamp(actionNodes[j], ATTR_ACTION);
        for (let j = 0; j < closeWraps.length; j++) stamp(closeWraps[j], ATTR_CLOSE_WRAP);
        if (!hasNonCloseIcon(tab, skipNodes)) stamp(tab, 'data-ag-vtabs-no-icon');

        const { labelEl, metaEls, iconWrappers } = inspectTabElements(tab, skipNodes);
        if (labelEl) stamp(labelEl, 'data-ag-vtabs-label');
        for (let j = 0; j < metaEls.length; j++) stamp(metaEls[j], 'data-ag-vtabs-meta');
        for (let j = 0; j < iconWrappers.length; j++) stamp(iconWrappers[j], 'data-ag-vtabs-icon');

        if (role) upsertSemIcon(doc, tab, role, info.iconTarget);
        else removeSemIcon(tab);

        stamp(tab, 'data-ag-vtabs-cat', cat);
        stamp(tab, 'data-ag-vtabs-tone', String(tone));
        if (catTotals[cat] >= 2) { stamp(tab, 'data-ag-vtabs-ord', String(groupOrd)); upsertOrdChip(doc, tab, groupOrd); }
        else removeOrdChips(tab);
        syncDupBadge(doc, tab, groupTotals[groupKey] >= 2 ? groupOrd : 0);
        if (role) stamp(tab, ATTR_ROLE, role);
        else if (ha(tab, ATTR_ROLE)) ra(tab, ATTR_ROLE);

        const curTitle = ga(tab, 'title');
        const prismOwnedTitle = ga(tab, 'data-ag-vtabs-title') === '1';
        if (prismOwnedTitle || curTitle === null || curTitle === '') {
          if (visibleText) {
            if (curTitle !== visibleText) { sa(tab, 'title', visibleText); activeTitleMutSet?.add(tab); }
            stamp(tab, 'data-ag-vtabs-title');
            titleStamped.add(tab);
            nextTitleNodes.add(tab);
          } else if (prismOwnedTitle) {
            ra(tab, 'title'); activeTitleMutSet?.add(tab); ra(tab, 'data-ag-vtabs-title'); titleStamped.delete(tab);
          }
        }

        motionMgr.processTabBtwState(info, { reduxState, body, agentMgr, subProv: hostSubs.getBtwSubProvider(sqCascadeId), motionTier, blurFrozen, runningBtwSqIds });
        if (motionMgr.isTabCaustic(tab)) stamp(tab, 'data-ag-vtabs-caustic');
        if (motionMgr.isTabReady(tab) && !active) stamp(tab, 'data-ag-vtabs-ready');
      }

      motionMgr.pruneStaleTabState(currentRunKeys, currentTabEls);

      for (const [el, oldAttrs] of prevMarked.entries()) {
        const curAttrs = nextMarked.get(el);
        for (const attr of oldAttrs) {
          if (!curAttrs || !curAttrs.has(attr)) {
            if (attr === 'data-ag-vtabs-title' && ga(el, 'data-ag-vtabs-title') === '1') {
              ra(el, 'title'); activeTitleMutSet?.add(el); ra(el, 'data-ag-vtabs-title'); titleStamped.delete(el);
            } else if (ha(el, attr)) ra(el, attr);
          }
        }
        if (!curAttrs) {
          removeOrdChips(el);
          removeSemIcon(el);
          syncDupBadge(doc, el, 0);
          if (ha(el, ATTR_RUNNING)) ra(el, ATTR_RUNNING);
          if (oldAttrs.has('data-ag-vtabs-host') || oldAttrs.has('data-ag-vtabs-strip') || oldAttrs.has('data-ag-vtabs-top-inset') || oldAttrs.has(ATTR_TOP_CLUSTER)) {
            clearCssVarTracked(el, '--ag-vtabs-w');
            clearCssVarTracked(el, '--ag-vtabs-top-inset');
            clearCssVarTracked(el, '--ag-vtabs-hover-w');
          }
          touchedNodes.delete(el);
        }
      }
      // 语义图标安全覆盖复原：角色消失或标签移除时 100% 恢复原生 SVG 可见性。
      // 真实宿主中 <svg> 外层常被 <span>/<div> 包裹，必须向上定位到所属标签，不能只看直接父节点。
      for (const el of qa(doc, '.ag-cs-vtabs-sem-icon')) {
        const ownerTab = el.closest?.('[data-ag-vtabs-tab="1"]') || el.parentElement;
        if (!ownerTab || !nextRoleTabs.has(ownerTab)) removeSemIcon(ownerTab || el.parentElement);
      }
      for (const el of Array.from(titleStamped)) {
        if (!nextTitleNodes.has(el)) {
          if (ga(el, 'data-ag-vtabs-title') === '1') { ra(el, 'title'); activeTitleMutSet?.add(el); ra(el, 'data-ag-vtabs-title'); }
          titleStamped.delete(el);
        }
      }
    }

    Object.assign(ns, {
      extractTextExcluding, detectCloseButton, detectTabAuxActions, detectCloseWrapNodes,
      hasPinTrueAttr, detectTabPinned, hasNonCloseIcon, findTabIconTarget, containsIconOrButton,
      isPureIconWrapper, inspectTabElements, collectIconHints, classifyFromDom,
      upsertOrdChip, removeOrdChips, buildToggleIcon, syncToggleIconState, buildRoleIcon,
      resolveSubagentRole, upsertSemIcon, removeSemIcon, clearAllTrackedHiddenNativeIcons, syncDupBadge, syncRenderedTabMarks,
    });
  }

  if (typeof __vtabsInit === 'function') __vtabsInit(init);
  else if (typeof module === 'object' && module && module.exports) module.exports = init;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
