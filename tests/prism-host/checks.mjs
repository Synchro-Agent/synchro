// Kiểm thử hành vi của Prism trong trang, chạy y hệt trên /code (daemon chạy trong máy chủ Synchro, giao qua đường
// truyền) và trên replica gốc của upstream (daemon thật nối bằng CDP). Mỗi mục ứng với một bộ test của upstream: thay
// vì
// đọc mã nguồn, mục đó gọi đúng API chạy trong trang mà bộ test kia khẳng định, rồi so kết quả hai bên.
//
// Mỗi mục: { name, upstream, run(tab) → { ok, same?, why? } }. `same` là phần kết quả phải trùng giữa hai trang (cùng
// mã Prism, cùng cấu hình bản cài mới); `ok` là khẳng định riêng của mục trên trang đó. Các mục đổi cấu hình (cuối
// danh sách) tự trả về giá trị cũ.
import { sleep } from "../prism-ref/lib.mjs";

const J = JSON.stringify;
const cfgOf = (tab) => tab.ev(`(window.__agPrism?.getState?.()?.cfg) || null`);
const html = (tab, attr) => tab.ev(`document.documentElement.getAttribute(${J(attr)})`);

/** Đổi một khóa qua binding cài đặt của Prism (lối các bảng của Prism dùng) và đợi trang nhận cấu hình mới. */
async function setting(tab, key, value, ms = 20000) {
  await tab.ev(`window.__agPrismSetting(${J(J({ key, value }))})`);
  return Boolean(await tab.until(`(window.__agPrism?.getState?.()?.cfg || {})[${J(key)}] === ${J(value)}`, ms));
}
/** Trả một khóa về giá trị cũ và giữ được: nút sáng/tối của Prism ghi cấu hình trễ, lần ghi đó có thể tới sau lần trả
 *  lại và để cấu hình của tài khoản giả lập ở giá trị thử (các lần chạy sau, kể cả ảnh chụp, bắt đầu từ đó). */
async function restore(tab, key, value) {
  for (let i = 0; i < 4; i++) {
    await setting(tab, key, value);
    await sleep(2500);
    if (await tab.ev(`(window.__agPrism?.getState?.()?.cfg || {})[${J(key)}] === ${J(value)}`)) return true;
  }
  return false;
}
/** Một hành động Dock qua cầu của chính Dock (dock-bridges.js: __agPrismDockBridge.call → __agPrismDockCall). */
const dock = (tab, action, payload = {}) => tab.ev(`window.__agPrismDockBridge.call(${J(action)}, ${J(payload)})`);
async function waitAttr(tab, attr, value, ms = 20000) {
  return Boolean(await tab.until(`document.documentElement.getAttribute(${J(attr)}) === ${J(value)}`, ms));
}

export const CHECKS = [
  {
    name: "phiên bản và API gốc của Prism", upstream: "v107-beta4-features",
    run: async (tab) => {
      const v = await tab.ev(`({ brand: __agPrism.brand, version: __agPrism.version, attr:
        document.documentElement.getAttribute('data-ag-prism'), api: Object.keys(__agPrism).sort() })`);
      return { ok: v.version === v.attr && !!v.brand, same: v };
    },
  },
  {
    name: "CSS của Ch1 qua bộ quản lý adoptedStyleSheets: tự lành, băm không đổi thì không dựng lại",
    upstream: "r2-css-and-issue107",
    run: async (tab) => {
      const r = await tab.ev(`(() => {
        const m = window.__agPrismCssMgr; if (!m) return { has: false };
        const before = document.adoptedStyleSheets.length;
        const hash = m.cssHash, keys = [...(m.activeKeys || [])].length;
        const sheets0 = document.adoptedStyleSheets.slice();
        m.sync();
        const unchanged = document.adoptedStyleSheets.length === sheets0.length
          && document.adoptedStyleSheets.every((s, i) => s === sheets0[i]);
        document.adoptedStyleSheets = [];
        m.sync();
        const healed = document.adoptedStyleSheets.length;
        return { has: true, mode: m.mode, singlePack: m.singlePack, hashLen: hash.length,
          keys, before, unchanged, healed };
      })()`);
      return { ok: r.has && r.before > 0 && r.unchanged && r.healed === r.before,
        same: { mode: r.mode, singlePack: r.singlePack, hashLen: r.hashLen, before: r.before, healed: r.healed } };
    },
  },
  {
    name: "DOM bus: đo trước ghi sau trong một khung, bí danh __agDomBus", upstream: "css-flatten-and-dom-bus",
    run: async (tab) => {
      const r = await tab.ev(`new Promise((ok) => {
        const b = window.__agPrismDomBus, seq = [];
        b.mutate(() => seq.push('w1')); b.measure(() => seq.push('r1'));
        b.mutate(() => seq.push('w2')); b.measure(() => seq.push('r2'));
        b.flushNow?.();
        setTimeout(() => ok({ alias: window.__agDomBus === b, seq, flatten: typeof __agPrism.flattenCss }), 120);
      })`);
      return { ok: r.alias && r.seq.indexOf("r2") < r.seq.indexOf("w1"), same: r };
    },
  },
  {
    name: "DOM bus: người nghe ném lỗi không chặn người nghe khác", upstream: "dom-bus-mo-isolation",
    run: async (tab) => {
      const r = await tab.ev(`new Promise((ok) => {
        const b = window.__agDomBus; let got = 0;
        const u1 = b.subscribe(() => { throw new Error('thử cô lập'); });
        const u2 = b.subscribe(() => { got++; });
        const el = document.createElement('div'); el.className = 'syn-prism-host-test';
        document.body.appendChild(el); el.setAttribute('data-x', '1'); el.remove();
        setTimeout(() => { try { u1?.(); u2?.(); } catch (e) { console.warn(e); } ok({ got: got > 0 }); }, 400);
      })`);
      return { ok: r.got, same: r };
    },
  },
  {
    name: "DOM bus v8: busy/streaming đặt và gỡ thuộc tính trên <html>", upstream: "r2-dom-bus-v8-and-issue105",
    run: async (tab) => {
      const r = await tab.ev(`new Promise((ok) => {
        const b = window.__agDomBus, h = document.documentElement;
        const idle = b.isBusy(); b.bumpBusy?.(); const busy = b.isBusy();
        // Đọc ngay: lớp diễn hoạt lúc trả lời (stream-choreography.js) đặt lại trạng thái thật (không có lượt nào chạy)
        // ở lần DOM đổi kế tiếp, có khi chỉ vài chục mili giây sau.
        b.setStreaming(true); const on = b.isStreaming();
        setTimeout(() => { const s1 = h.getAttribute(b.STREAM_ATTR); b.setStreaming(false);
          setTimeout(() => ok({ attrs: [b.BUSY_ATTR, b.STREAM_ATTR, b.PERF_MODE_ATTR], idle, busy, on, s1,
            s2: h.getAttribute(b.STREAM_ATTR), streaming: b.isStreaming() }), 200); }, 200);
      })`);
      return { ok: r.busy === true && r.on === true && r.streaming === false,
        same: { attrs: r.attrs, on: r.on, s1: r.s1, s2: r.s2 } };
    },
  },
  {
    name: "chặn reflow: đo kích thước qua bus, không ép bố cục", upstream: "runtime-bus-and-reflow-guards",
    run: async (tab) => {
      const r = await tab.ev(`new Promise((ok) => {
        const b = window.__agDomBus;
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;left:0;top:0;width:123px;height:45px';
        document.body.appendChild(el);
        const off = b.observeSize(el, () => {});
        setTimeout(() => { const s = b.getSize(el); off?.(); el.remove();
          ok({ w: Math.round(s?.width ?? s?.inlineSize ?? -1),
              h: Math.round(s?.height ?? s?.blockSize ?? -1) }); }, 300);
      })`);
      return { ok: r.w === 123 && r.h === 45, same: r };
    },
  },
  {
    name: "bậc phần cứng, chế độ hiệu năng tự động, trần DPR", upstream: "hardware-tier-and-gradient-cache",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const b = window.__agDomBus; return {
        low: b.detectLowEndHardware(), boot: b.resolveAutoBootPerfMode(), dpr: b.getAdaptiveDprCap(),
        attr: document.documentElement.getAttribute(b.PERF_MODE_ATTR), caps: typeof window.__agPrismPerfCaps }; })()`);
      return { ok: typeof r.low === "boolean" && !!r.attr, same: r };
    },
  },
  {
    name: "chuẩn hóa chế độ hiệu năng (giá trị lạ về mặc định)", upstream: "performance-mode-hardening",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const b = window.__agDomBus;
        return ['performance', 'balanced', 'quality', 'bogus', '', null]
          .map((v) => b.normalizePerformanceMode(v)); })()`);
      return { ok: Array.isArray(r) && r.length === 6, same: r };
    },
  },
  {
    name: "tiết kiệm pin", upstream: "battery-power-save",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const g = window.__agPrismBatteryPowerGuard;
        return { saving: g.isBatterySaving(),
        attr: document.documentElement.getAttribute(g.BATTERY_ATTR), names: [g.BATTERY_ATTR, g.EVENT_NAME] }; })()`);
      return { ok: typeof r.saving === "boolean", same: r };
    },
  },
  {
    name: "i18n: 9 ngôn ngữ + tiếng Việt, chuẩn hóa mã, thuộc tính lang", upstream: "i18n-zero-flash-and-cache",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const c = window.__agCsI18nCore; return { ids: [...c.SUPPORTED_LANG_IDS],
        norm: ['vi', 'zh', 'zh-TW', 'ja-JP', 'en-US', 'auto'].map((x) => c.normalizeLanguage(x)),
        lang: ['zh-CN', 'ja', 'en'].map((x) => c.htmlLangAttr(x)), cjk: c.isCjkLanguage('ko'),
        dur: c.formatDuration(65000, 'en') }; })()`);
      // 9 ngôn ngữ của Prism cộng gói tiếng Việt chủ dự án cho thêm (12/12).
      return { ok: r.ids.length === 10 && r.ids.includes("vi"), same: r };
    },
  },
  {
    name: "biểu tượng động", upstream: "motion-icons",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const a = window.__agAnimatedIcons; const n = a.ICON_NAMES;
        const names = Array.isArray(n) ? n : Object.keys(n);
        const svg = String(a.renderIcon(names[0]) || '');
        return { count: names.length, first: names[0], svg: svg.startsWith('<svg'),
          alias: a.resolveIconName(names[0]) }; })()`);
      return { ok: r.count > 0 && r.svg, same: r };
    },
  },
  {
    name: "bộ máy chuyển động: bậc chuyển động, lò xo", upstream: "motion-engine",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const m = window.__agMotionEngine; return { tier: m.getMotionTier(),
        reduced: m.prefersReducedMotion(), presets: Object.keys(m.SPRING_PRESETS).sort(),
        linear: String(m.springLinear(Object.values(m.SPRING_PRESETS)[0]) || '').slice(0, 80) }; })()`);
      return { ok: r.presets.length > 0, same: r };
    },
  },
  {
    name: "lõi gợn sóng: hàm số và bảng màu", upstream: "ripple-core",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const c = window.__agCsRippleCore; const q = (x) => Math.round(x * 1e6) / 1e6;
        return { tanh: [0, 0.5, 2].map((x) => q(c.fTanh(x))), noise: q(c.valueNoise(1.25, 2.5)),
          rgb: (() => { const o = [0, 0, 0]; c.spectrumRgb(0.3, o); return o.map(q); })(), glyphs: c.GLYPHS.length };
      })()`);
      return { ok: r.glyphs > 0, same: r };
    },
  },
  {
    name: "con trỏ nhập mượt", upstream: "smooth-caret",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const c = window.__agPrismSmoothCaret;
        return { snap: [1.3, 2.71, 0.49].map((x) => c.snapDevicePx(x)),
          ctl: typeof c.createSmoothCaretController }; })()`);
      return { ok: r.ctl === "function", same: r };
    },
  },
  {
    name: "giữ tiêu điểm ô soạn chặt", upstream: "strict-input-focus",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const f = window.__agPrismStrictInputFocus; return {
        sel: f.COMPOSER_CONTAINER_SELECTOR.length > 0,
        shortcut: [{ key: '/', ctrlKey: false }, { key: 'l', ctrlKey: true }, { key: 'a' }]
          .map((e) => Boolean(f.isExplicitFocusShortcut(e))) }; })()`);
      return { ok: r.sel, same: r };
    },
  },
  {
    name: "hợp đồng DOM của chủ nhà: các mốc Prism tìm ở màn chính", upstream: "host-compat-probe",
    run: async (tab) => {
      // Mốc có ở cả cửa sổ chủ nhà gốc lẫn Levitate ở màn phiên mới (danh sách đầy đủ và lý do các mốc vắng nằm ở báo
      // cáo collect-host-diff --snapshot).
      const ids = ["sidebar-split", "aux-pane-split", "settings-button",
        "new-conversation-button", "agent-input-box", "model-selector-trigger", "toggle-overview-panel",
        "toggle-aux-sidebar"];
      const r = await tab.ev(`(${J(ids)}).map((id) => [id, !!document.querySelector('[data-testid="' + id + '"]')])`);
      const editable = await tab.ev(`(() => { const b = document.querySelector('[data-testid="agent-input-box"]');
        return !!b?.querySelector('[contenteditable="true"]') || b?.getAttribute('contenteditable') === 'true'; })()`);
      return { ok: r.every(([, v]) => v) && editable, same: { present: r, editable } };
    },
  },
  {
    name: "Prism nhận sáng/tối từ class của chủ nhà trên <body> (themeOverride auto)",
    upstream: "light-mode-surface-craft",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await setting(tab, "themeOverride", "auto");
      const body0 = await tab.ev(`document.body.className`);
      const flip = (to) => tab.ev(`(() => { const b = document.body.classList;
        const D = ['dark', 'dark-theme', 'theme-dark'], L = ['light', 'light-theme', 'theme-light'];
        b.add('theme-standalone'); (${J(to)} === 'dark' ? L : D).forEach((c) => b.remove(c));
        (${J(to)} === 'dark' ? D : L).forEach((c) => b.add(c)); })()`);
      await flip("light");
      const light = await waitAttr(tab, "data-ag-cs-theme", "light");
      await flip("dark");
      const dark = await waitAttr(tab, "data-ag-cs-theme", "dark");
      await tab.ev(`document.body.className = ${J("")} + ${J(body0)}`);
      await setting(tab, "themeOverride", c0.themeOverride);
      return { ok: light && dark, same: { light, dark } };
    },
  },
  {
    name: "phím của Prism tới được Prism (chủ nhà không chặn)", upstream: "host-compat-and-i18n-guard",
    run: async (tab) => {
      // Mỗi phím ở bảng phím của Prism bắn vào ô soạn; người nghe ở window (pha bọt) phải nhận được, tức chủ nhà
      // không dừng lan truyền. Không đo việc Prism làm gì sau đó (mục riêng của từng kênh).
      const keys = [["P", { altKey: true, shiftKey: true }], ["/", { ctrlKey: true }], ["ArrowUp", { altKey: true }],
        ["ArrowDown", { altKey: true }], ["[", { ctrlKey: true }], ["Tab", { ctrlKey: true }],
        ["V", { altKey: true, shiftKey: true }]];
      const r = await tab.ev(`(() => {
        const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]')
          || document.querySelector('[data-testid="agent-input-box"]');
        const out = [];
        for (const [key, mods] of ${J(keys)}) {
          let seen = false; const f = (e) => { if (e.key === key) seen = true; };
          window.addEventListener('keydown', f);
          ed.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }));
          window.removeEventListener('keydown', f);
          out.push([key + ':' + Object.keys(mods).join('+'), seen]);
        }
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return out; })()`);
      return { ok: r.every(([, v]) => v), same: r };
    },
  },
  {
    name: "kho trạng thái chủ nhà qua fiber: tên người dùng, phiên đang mở", upstream: "v234-compat",
    run: async (tab) => {
      // ui-runtime.js đi ngược fiber từ ô soạn tìm prop store.getState (Provider kiểu redux). Replica không dựng kho
      // này (chỉ dựng fiber cho bảng chọn model), nên phần so là hình dạng khi có, phần khẳng định chỉ ở /code.
      const r = await tab.ev(`(() => {
        const el = document.querySelector('[data-testid="agent-input-box"]');
        const k = el && Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
        for (let f = k ? el[k] : null; f; f = f.return) {
          const s = f.memoizedProps?.store;
          if (s && typeof s.getState === 'function') { const st = s.getState();
            return { has: true, keys: Object.keys(st).sort(), sub: typeof s.subscribe,
              name: typeof st.userStatus?.name, convo: st.conversation?.convoState?.type }; }
        }
        return { has: false, host: location.port !== '3390' }; })()`);
      return { ok: r.has || !r.host, same: true, info: [JSON.stringify(r)] };
    },
  },
  {
    name: "viền lăng kính bằng canvas", upstream: "prism-rim-canvas",
    run: async (tab) => {
      const r = await tab.ev(`({ ctl: typeof window.__agPrismRimCanvas?.createPrismRimCanvasController,
        sync: typeof window.__agPrismRimSync })`);
      return { ok: r.ctl === "function", same: r };
    },
  },
  {
    name: "màu lớp phủ thanh tiêu đề", upstream: "titlebar-overlay-sync",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const t = window.__agPrismTitleBarOverlay;
        const p = t.parseOverlayRgb('rgb(10, 20, 30)');
        return { parsed: p, hex: p ? t.rgbToHex(p) : null }; })()`);
      return { ok: !!r.parsed, same: r };
    },
  },
  {
    name: "shader GPU biên dịch được", upstream: "r2-gpu-shaders-and-bugs",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const c = window.__agCsRippleCore;
        const gl = document.createElement('canvas').getContext('webgl2', { preserveDrawingBuffer: false });
        if (!gl) return { gl: false };
        const ok = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
          const r = gl.getShaderParameter(s, gl.COMPILE_STATUS); gl.deleteShader(s); return r; };
        return { gl: true, vert: ok(gl.VERTEX_SHADER, c.VERTEX_SHADER), frag: ok(gl.FRAGMENT_SHADER, c.FRAGMENT_SHADER),
          glowV: ok(gl.VERTEX_SHADER, c.GLOW_VERT_SHADER), glowF: ok(gl.FRAGMENT_SHADER, c.GLOW_FRAG_SHADER) }; })()`);
      return { ok: !r.gl || (r.vert && r.frag && r.glowV && r.glowF), same: r };
    },
  },
  {
    name: "pha lê: hệ số gần con trỏ", upstream: "v107-wave3-canvas-i18n-perf",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const c = window.__agCrystalPrismCore;
        return { radius: c.PROXIMITY_RADIUS_PX,
          f: [0, 40, 400].map((d) => Math.round(c.computeProximityFactor(d) * 1e4) / 1e4) };
      })()`);
      return { ok: typeof r.radius === "number", same: r };
    },
  },
  {
    name: "hiệu năng chủ nhà: trạng thái bộ quét", upstream: "v107-wave3-ui-perf",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const p = window.__agPrismHostPerf; const s = p.getStatus() || {};
        return { keys: Object.keys(s).sort(), hash: typeof p.__prismCodeHash,
          attr: document.documentElement.getAttribute('data-ag-host-perf') }; })()`);
      return { ok: r.attr === "1", same: r };
    },
  },
  {
    name: "Ch1: CSS và hiệu ứng mờ GPU có mặt", upstream: "channel1-reflow-and-gpu-blur",
    run: async (tab) => {
      // Băng cảnh báo dung lượng (ag-prism-storage-guard-css) chỉ có ở replica: daemon tham chiếu chạy bộ canh dung
      // lượng thư mục dữ liệu Antigravity trên máy; trên web không có thư mục đó nên không so mục này.
      const r = await tab.ev(`(() => ({ css: !!document.getElementById('ag-prism-css'),
        adopted: document.adoptedStyleSheets.length,
        ids: [...document.querySelectorAll('style[id^="ag-"]')].map((s) => s.id)
          .filter((id) => id !== 'ag-prism-storage-guard-css').sort() }))()`);
      return { ok: r.css, same: r };
    },
  },
  {
    name: "bản thân thiện bảo mật: không để lại thẻ script, binding là hàm native", upstream: "security-fe-slim",
    run: async (tab) => {
      const r = await tab.ev(`(() => { const nat = (n) => typeof window[n] === 'function'
        && /\\[native code\\]/.test(Function.prototype.toString.call(window[n]));
        let threw = ''; try { window.__agPrismRepoCall({}); }
          catch (e) { threw = (e && e.constructor && e.constructor.name)
          + ': ' + (e && e.message); }
        return { repoBridge: typeof window.__agPrismRepoBridge, native: ['__agPrismRepoCall', '__agPrismSetting',
          '__agPrismDockCall'].map(nat), nonStringThrows: threw,
          leftover: [...document.scripts].filter((s) => /__agPrism/.test(s.textContent || '')).length }; })()`);
      return { ok: r.native.every(Boolean) && r.leftover === 0, same: r };
    },
  },
  // ── Các mục đổi cấu hình (trả lại giá trị cũ) ───────────────────────────────────────────────────────────────────
  {
    name: "đổi themeOverride / palette / motionLevel qua __agPrismSetting", upstream: "channel-sync-fastpath",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      const steps = [];
      for (const [key, value, attr] of [["themeOverride", "light", "data-ag-cs-theme"],
        ["palette", "warm", "data-ag-cs-palette"], ["motionLevel", "subtle", "data-ag-cs-motion"]]) {
        const t0 = Date.now();
        const cfg = await setting(tab, key, value);
        const dom = await waitAttr(tab, attr, value);
        steps.push({ key, value, cfg, dom, attr: await html(tab, attr), ms: Date.now() - t0 });
      }
      for (const k of ["themeOverride", "palette", "motionLevel"]) await restore(tab, k, c0[k]);
      const back = await waitAttr(tab, "data-ag-cs-palette", c0.palette);
      return { ok: steps.every((s) => s.cfg && s.dom) && back,
        same: steps.map(({ key, value, cfg, dom, attr }) => ({ key, value, cfg, dom, attr })),
        info: steps.map((s) => `${s.key}=${s.value} ${s.ms}ms`) };
    },
  },
  {
    name: "đổi giao diện sáng/tối bằng nút của Prism", upstream: "v235-sidecar-theme-sync",
    run: async (tab) => {
      // Bắt đầu từ "dark" đặt rõ: ở "auto", Prism đọc nền sáng/tối từ lớp CSS của chủ nhà trên <html>/<body>, phần
      // đó thuộc hợp đồng DOM chủ nhà (bước sau), không thuộc đường truyền.
      const c0 = await cfgOf(tab);
      await setting(tab, "themeOverride", "dark");
      await waitAttr(tab, "data-ag-cs-theme", "dark");
      const before = await html(tab, "data-ag-cs-theme");
      await tab.ev(`window.__agPrismToggleTheme()`);
      const flipped = await tab.until(`document.documentElement.getAttribute('data-ag-cs-theme') !== ${J(before)}`,
          15000);
      const after = await html(tab, "data-ag-cs-theme");
      const saved = await tab.until(`(__agPrism.getState().cfg.themeOverride) === ${J(after)}`, 15000);
      const back = await restore(tab, "themeOverride", c0.themeOverride);
      return { ok: Boolean(flipped && saved && back), same: { before, after, saved: Boolean(saved) },
        info: [`trả lại ${c0.themeOverride}: ${back}`] };
    },
  },
  {
    name: "hộp thoại Cài đặt của chủ nhà: Prism gắn thẻ cài đặt dưới mục Giao diện, Esc đóng",
    upstream: "host-settings-bridge",
    // Đứng sau mục Ch1: replica chỉ ẩn hộp thoại khi đóng (vẫn trong DOM) nên CSS đầu thẻ cài đặt của Prism còn lại,
    // còn chủ nhà Levitate gỡ hộp thoại; đặt sớm hơn thì danh sách thẻ <style> của mục Ch1 lệch giữa hai trang.
    run: async (tab) => {
      await tab.ev(`document.querySelector('[data-testid="settings-button"]').click()`);
      const dlg = '[role="dialog"][aria-modal="true"]';
      const open = Boolean(await tab.until(`!!document.querySelector(${J(dlg + " div.p-6 > h2")})`, 15000));
      const shape = await tab.ev(`(() => { const p = document.querySelector(${J(dlg + " div.p-6")});
        return p ? [...p.children].map((e) => e.tagName + (e.classList.contains('space-y-2') ? '.space-y-2' : ''))
          .slice(0, 3) : []; })()`);
      // Thẻ của Prism (settings-panel.js) gắn vào thân khi Ch9 có mặt; trang xin kênh bằng request-settings-panel.
      const card = Boolean(await tab.until(`!!document.querySelector(${J(dlg + " #ag-cs-settings-sec")})`, 60000));
      await tab.ev(`document.querySelector(${J(dlg)}).dispatchEvent(new KeyboardEvent('keydown',
        { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))`);
      let closed = Boolean(await tab.until(`!document.querySelector(${J(dlg)})
        || document.querySelector(${J(dlg)}).closest('[hidden]')`, 3000));
      // Cửa sổ gốc của replica đóng bằng nút của nó (không nghe Esc); chủ nhà Levitate đóng bằng Esc như chủ nhà gốc.
      const esc = closed;
      if (!closed) {
        await tab.ev(`document.querySelector('[data-sim-action="close-settings"]')?.click()`);
        closed = Boolean(await tab.until(`!document.querySelector(${J(dlg)})
          || document.querySelector(${J(dlg)}).closest('[hidden]')`, 3000));
      }
      return { ok: open && card && closed, same: { open, shape, card, closed }, info: [`Esc đóng: ${esc}`] };
    },
  },
  {
    name: "mục khác của hộp thoại chủ nhà: thẻ Prism chỉ ở Giao diện, gắn lại khi quay về",
    upstream: "host-settings-bridge",
    // Replica có một mục thứ hai của chủ nhà (插件与 MCP 市场); ở Levitate là mục Phiên của Synchro.
    run: async (tab) => {
      const dlg = '[role="dialog"][aria-modal="true"]';
      const replica = Boolean(await tab.ev(`!!document.querySelector('[data-sim-settings-tab="plugins"]')`));
      const other = replica ? '[data-sim-settings-tab="plugins"]' : '[data-testid="cs-set-tab-sessions"]';
      const look = replica ? '[data-sim-settings-tab="appearance"]' : '[data-testid="settings-nav-item-Appearance"]';
      await tab.ev(`document.querySelector('[data-testid="settings-button"]').click()`);
      const card = Boolean(await tab.until(`!!document.querySelector(${J(dlg + " #ag-cs-settings-sec")})`, 60000));
      await tab.ev(`document.querySelector(${J(other)}).click()`);
      await sleep(1500);
      const onOther = await tab.ev(`!!document.querySelector(${J(dlg + " #ag-cs-settings-sec")})`);
      const anchorOnOther = await tab.ev(`!!document.querySelector(${J(dlg + " [data-prism-anchor]")})`);
      await tab.ev(`document.querySelector(${J(look)}).click()`);
      const back = Boolean(await tab.until(`!!document.querySelector(${J(dlg + " #ag-cs-settings-sec")})`, 30000));
      if (replica) await tab.ev(`document.querySelector('[data-sim-action="close-settings"]')?.click()`);
      else await tab.ev(`document.querySelector(${J(dlg)}).dispatchEvent(new KeyboardEvent('keydown',
        { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))`);
      await sleep(500);
      return { ok: card && !onOther && back, same: { card, onOther, anchorOnOther, back } };
    },
  },
  {
    name: "tự lành: bảng Cài đặt (Ch9) mất khi hộp thoại đang mở, Home Studio (Ch12) mất thì daemon giao lại",
    upstream: "inject-teardown-perf",
    run: async (tab) => {
      // Hộp thoại cài đặt của chủ nhà đang mở là điều kiện để daemon giữ Ch9 (đầu dò needsSettingsChannel); dùng một
      // hộp thoại trống như nhau ở hai trang.
      await tab.ev(`(() => { const d = document.createElement('div'); d.setAttribute('role', 'dialog');
        d.setAttribute('data-prism-host-test', ''); document.body.appendChild(d); })()`);
      await tab.ev(`window.__agPrismSetting(${J(J({ action: "request-settings-panel" }))})`);
      const panel = Boolean(await tab.until(`!!window.__agPrismSettingsPanel`, 30000));
      const home = await tab.ev(`({ api: !!window.__agPrismHomeStudioPanel,
          host: !!document.querySelector('.agy-home') })`);
      await tab.ev(`(() => { for (const k of ['__agPrismSettingsPanel', '__agPrismHomeStudioPanel',
          '__agHomeStudioPanel'])
        delete window[k]; })()`);
      const t0 = Date.now();
      const ch9 = Boolean(await tab.until(`!!window.__agPrismSettingsPanel`, 60000));
      const ch9ms = Date.now() - t0;
      const ch12 = Boolean(await tab.until(`!!(window.__agPrismHomeStudioPanel || window.__agHomeStudioPanel)`, 60000));
      await tab.ev(`document.querySelectorAll('[data-prism-host-test]').forEach((e) => e.remove())`);
      return { ok: panel && ch9 && ch12, same: { panel, homeApi: home.api, homeHost: home.host, ch9, ch12 },
        info: [`Ch9 sau ${ch9ms}ms, Ch12 sau ${Date.now() - t0}ms`] };
    },
  },
  {
    name: "đổi language: Ch9 dựng lại theo ngôn ngữ mới, chạy lại khi trang xin", upstream: "channel-sync-fastpath",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await tab.ev(`(() => { const d = document.createElement('div'); d.setAttribute('role', 'dialog');
        d.setAttribute('data-prism-host-test', ''); document.body.appendChild(d); })()`);
      await tab.ev(`window.__agPrismSetting(${J(J({ action: "request-settings-panel" }))})`);
      await tab.until(`!!window.__agPrismSettingsPanel`, 30000);
      await tab.ev(`window.__agPrismSettingsPanel.__synHostMark = 1`);
      const cfg = await setting(tab, "language", "ja");
      const lang = await waitAttr(tab, "data-ag-cs-lang", "ja");
      // Đường nhanh bỏ biểu thức Ch9 đã dựng khi language đổi; lần trang xin bảng tiếp theo nhận bản dựng mới.
      await tab.ev(`window.__agPrismSetting(${J(J({ action: "request-settings-panel" }))})`);
      const t0 = Date.now();
      const redelivered = Boolean(await tab.until(`!!window.__agPrismSettingsPanel
        && !window.__agPrismSettingsPanel.__synHostMark`, 8000));
      const ms = Date.now() - t0;
      const htmlLang = await tab.ev(`document.documentElement.getAttribute('lang')`);
      await setting(tab, "language", c0.language);
      await tab.ev(`document.querySelectorAll('[data-prism-host-test]').forEach((e) => e.remove())`);
      await sleep(1500);
      // Ở cả hai trang daemon chạy lại biểu thức Ch9 mới; bảng đang sống nhận ngôn ngữ mới tại chỗ (không thay đối
      // tượng) nên `replaced` phải trùng giữa hai trang, không bắt buộc true. lang của <html> là của chủ nhà: chỉ ghi.
      return { ok: cfg && lang, same: { cfg, lang, replaced: redelivered },
        info: [`Ch9: ${redelivered ? `thay sau ${ms}ms`
        : "cập nhật tại chỗ"}, html lang=${htmlLang}`] };
    },
  },
  {
    name: "Dock RPC qua __agPrismDockCall: cùng trả lời với daemon gốc", upstream: "prism-dock-rpc-and-migration",
    run: async (tab) => {
      const out = {};
      for (const a of ["get-state", "modules-catalog", "module-overhead", "host-bridge-spec", "snapshot-list",
        "dlc-state", "custom-css-status"]) {
        const r = await dock(tab, a);
        // Phần so được giữa hai bản cài mới: cờ, mã lỗi, các khóa; với get-state là cả cấu hình.
        out[a] = { ok: r?.ok, code: r?.code ?? null, keys: Object.keys(r ?? {}).sort(),
          ...(a === "get-state" ? { config: r?.config, dockWidthPx: r?.dockWidthPx } : {}),
          ...(a === "snapshot-list" ? { n: r?.snapshots?.length ?? null } : {}) };
      }
      return { ok: out["get-state"].ok === true && out["modules-catalog"].ok === true, same: out };
    },
  },
  {
    name: "Dock: payload quá PRISM_DOCK_MAX_PAYLOAD_BYTES bị bỏ, payload thường được trả", upstream: "security-daemon",
    run: async (tab) => {
      const r = await tab.ev(`new Promise((done) => {
        const seen = {}, prev = window.__agPrismDockResolve;
        window.__agPrismDockResolve = (id, v) => { if (id >= 990001 && id <= 990002) { seen[id] = v; return true; }
          return prev(id, v); };
        window.__agPrismDockCall(JSON.stringify({ id: 990001, action: 'get-state',
          payload: { pad: 'x'.repeat(128 * 1024) } }));
        window.__agPrismDockCall(JSON.stringify({ id: 990002, action: 'get-state', payload: {} }));
        setTimeout(() => { window.__agPrismDockResolve = prev;
          done({ big: Object.hasOwn(seen, 990001), small: seen[990002]?.ok === true }); }, 5000);
      })`);
      return { ok: r.big === false && r.small === true, same: r };
    },
  },
  {
    name: "Dock: hành động chỉ có trên máy trả lỗi của chính Prism, máy chủ không mở tiến trình",
    upstream: "module-lifecycle-and-dock-actions",
    run: async (tab) => {
      // Replica chạy daemon gốc trên máy thật: ở đó các hành động này mở Finder / trình soạn của máy, nên chỉ chạy
      // ở /code.
      if (!(await tab.ev("location.pathname.startsWith('/code')"))) {
        return { ok: true, same: null, info: ["bỏ qua ở replica"] };
      }
      const out = {};
      for (const [a, p] of [["open-archive-dir", {}], ["custom-css-open", {}], ["dlc-install", { id: "aurora" }],
        ["archive-and-restart", {}]]) {
        const r = await dock(tab, a, p);
        out[a] = { ok: r?.ok, code: r?.code ?? r?.error ?? null, human: typeof r?.humanError === "string" ? r.humanError
          : r?.humanError?.message ?? null };
      }
      const st = await tab.ev(`fetch('/api/code/prism?state=1').then((r) => r.json())`);
      const refused = st?.state?.daemon?.refused ?? null;
      const ok = Object.values(out).every((x) => x.ok === false && !!x.human) && !!refused;
      return { ok, same: null, info: [JSON.stringify(out).slice(0, 600), "từ chối: " + JSON.stringify(refused)] };
    },
  },
  {
    name: "gỡ Prism (destroy) rồi daemon tự giao lại Ch1", upstream: "inject-teardown-perf",
    run: async (tab) => {
      await tab.ev(`window.__agPrism.destroy()`);
      const gone = Boolean(await tab.until(`!document.documentElement.hasAttribute('data-ag-prism')`, 10000));
      const t0 = Date.now();
      const back = Boolean(await tab.until(`document.documentElement.hasAttribute('data-ag-prism')
          && !!window.__agPrism`,
        90000));
      return { ok: gone && back, same: { gone, back }, info: [`giao lại sau ${Date.now() - t0}ms`] };
    },
  },
];
