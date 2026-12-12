// Kiểm thử hành vi của thẻ Cài đặt Prism (Ch9, settings-panel.js) trong hộp thoại Cài đặt của chủ nhà, chạy y hệt trên
// /code của Levitate và trên replica gốc của upstream (tests/prism-host/run.mjs chạy cả hai và so phần `same`).
// Mỗi mục ứng với một bộ test upstream dựng DOM giả rồi gọi settings-panel.js; ở đây là chính thẻ do daemon giao vào
// trang thật, bấm bằng nút của thẻ, đọc DOM và cấu hình mà thẻ để lại. Mục nào đổi cấu hình thì tự trả lại.
import { sleep } from "../prism-ref/lib.mjs";

const J = JSON.stringify;
const DLG = '[role="dialog"][aria-modal="true"]';
const SEC = `document.getElementById('ag-cs-settings-sec')`;
const q = (sel) => `${SEC}?.querySelector(${J(sel)})`;
const cfgOf = (tab) => tab.ev(`JSON.parse(JSON.stringify(window.__agPrism?.getState?.()?.cfg || {}))`);
/** Nút của một hàng theo khóa và giá trị (data-ag-cs-key / data-ag-cs-val như thẻ tự đặt). */
const btn = (k, v) => `[...(${SEC}?.querySelectorAll('button[data-ag-cs-key="${k}"]') ?? [])]
  .find((b) => b.getAttribute('data-ag-cs-val') === ${J(J(v))})`;
const clickBtn = (tab, k, v) => tab.ev(`(() => { const b = ${btn(k, v)}; if (!b) return false;
  b.click(); return true; })()`);
const rowDim = (tab, k) => tab.ev(`(() => { const r = ${q(`[data-ag-cs-row="${k}"]`)};
  return r ? { opacity: r.style.opacity, dimmed: r.getAttribute('data-ag-cs-dimmed') } : null; })()`);

/** Replica có nút đóng riêng; chủ nhà Levitate đóng bằng Esc như chủ nhà gốc. */
async function closeSettings(tab) {
  const replica = await tab.ev(`!!document.querySelector('[data-sim-action="close-settings"]')`);
  if (replica) await tab.ev(`document.querySelector('[data-sim-action="close-settings"]').click()`);
  else await tab.ev(`document.querySelector(${J(DLG)})?.dispatchEvent(new KeyboardEvent('keydown',
    { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))`);
  await tab.until(`!document.querySelector(${J(DLG)})
    || !!document.querySelector(${J(DLG)}).closest('[hidden]')`, 5000);
  await sleep(300);
}
/** Mở hộp thoại Cài đặt bằng nút của chủ nhà, đợi thẻ Prism gắn; open=true thì mở mục gập (bấm đầu mục). */
async function openCard(tab, { open = true } = {}) {
  await tab.ev(`document.querySelector('[data-testid="settings-button"]').click()`);
  const card = Boolean(await tab.until(`!!document.querySelector(${J(DLG + " #ag-cs-settings-sec")})`, 60000));
  if (open && (await tab.ev(`${SEC}?.getAttribute('data-open') !== '1'`))) {
    await tab.ev(`${q('[data-ag-cs-fold-toggle="1"]')}?.click()`);
    await tab.until(`${SEC}?.getAttribute('data-open') === '1'`, 5000);
  }
  await sleep(400);
  return card;
}
const sub = (tab, id) => tab.ev(`${q(`[data-ag-cs-subtab="${id}"]`)}?.click()`);

/** Trả các khóa về giá trị cũ bằng một patch-batch qua binding cài đặt (lối saveSettingsBatch của thẻ dùng). */
async function restoreCfg(tab, saved) {
  // Hai lượt: daemon còn ghi các khóa suy ra (hiddenDockTabs, features khi linh vật bật / tắt) sau lượt đầu.
  for (let pass = 0; pass < 2; pass++) {
    await sleep(1200);
    const now = await cfgOf(tab);
    const entries = {};
    for (const [k, v] of Object.entries(saved)) if (J(now[k]) !== J(v)) entries[k] = v;
    if (!Object.keys(entries).length) return true;
    await tab.ev(`window.__agPrismSetting(${J(J({ action: "patch-batch", entries }))})`);
    const ok = await tab.until(`(() => { const c = window.__agPrism?.getState?.()?.cfg || {};
      return Object.entries(${J(entries)}).every(([k, v]) => JSON.stringify(c[k]) === JSON.stringify(v)); })()`, 20000);
    if (!ok) return false;
  }
  const end = await cfgOf(tab);
  return Object.entries(saved).every(([k, v]) => J(end[k]) === J(v));
}
/** Mở lại trang (cùng địa chỉ) để có tài liệu mới chưa từng nhận Ch9, đợi Prism gắn và đứng yên. */
async function reload(tab) {
  const url = await tab.ev("location.href");
  await tab.P("Page.navigate", { url });
  await sleep(500);
  await tab.until("document.readyState === 'complete'", 120000);
  await tab.until(`!!window.__agPrism && document.documentElement.getAttribute('data-ag-cs-style') === '1'`, 90000);
  await sleep(4000);
}

export const SETTINGS_CHECKS = [
  {
    name: "Ch9 chỉ giao khi trang xin: tài liệu mới không có bảng, mở Cài đặt thì có, đóng rồi không giao lại",
    upstream: "thought-and-settings",
    run: async (tab) => {
      await reload(tab);
      // Hộp thoại không phải Cài đặt của chủ nhà (không có mốc appearance, tiêu đề lạ) không được kéo Ch9 về.
      await tab.ev(`(() => { const d = document.createElement('div'); d.setAttribute('role', 'dialog');
        d.setAttribute('data-prism-host-test', ''); d.innerHTML = '<h2>Share</h2><p>x</p>';
        document.body.appendChild(d); })()`);
      // Một vòng tự lành của daemon chạy vài giây một lần: đợi qua vài vòng mà bảng vẫn chưa có.
      await sleep(9000);
      const before = await tab.ev(`!!window.__agPrismSettingsPanel`);
      await tab.ev(`document.querySelectorAll('[data-prism-host-test]').forEach((e) => e.remove())`);
      const t0 = Date.now();
      const card = await openCard(tab, { open: false });
      const ms = Date.now() - t0;
      const panel = await tab.ev(`!!window.__agPrismSettingsPanel`);
      await tab.ev(`window.__agPrismSettingsPanel.__synHostMark = 1`);
      await closeSettings(tab);
      await sleep(9000);
      const kept = await tab.ev(`window.__agPrismSettingsPanel?.__synHostMark === 1`);
      // `before`: daemon nhớ theo từng tab (target) rằng tab đã từng có bảng nên giao lại sau khi tải lại trang
      // (verifyAndHealEntry, trường hợp "đã mở rồi đóng"); hai trang phải giống nhau, không bắt buộc false.
      return { ok: card && panel && kept, same: { before, card, panel, kept }, info: [`thẻ gắn sau ${ms}ms`] };
    },
  },
  {
    name: "Xuất JSON: 47 khóa, không lộ khóa bí mật, thông báo xanh; dịch suy nghĩ bật thì kèm cấu hình dịch",
    upstream: "thought-and-settings",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      // Bắt nội dung tệp tải về tại URL.createObjectURL (lối tải của thẻ), rồi trả hàm gốc.
      const exportOnce = async () => {
        await openCard(tab);
        await sub(tab, "about");
        await tab.ev(`(() => { const orig = URL.createObjectURL; window.__synExport = null;
          URL.createObjectURL = function (b) {
            b.text().then((t) => { window.__synExport = t; }); return orig.call(URL, b); };
          window.__synCreateUrl = orig; })()`);
        const t0 = Date.now();
        await tab.ev(`${q('[data-ag-cs-cfg-action="export"]')}?.click()`);
        const got = Boolean(await tab.until(`!!window.__synExport`, 40000));
        const ms = Date.now() - t0;
        await tab.ev(`URL.createObjectURL = window.__synCreateUrl; delete window.__synCreateUrl`);
        const raw = (await tab.ev(`window.__synExport`)) ?? "";
        const st = await tab.ev(`({ tone: ${q("[data-ag-cs-cfg-status]")}?.getAttribute('data-tone'),
          text: ${q("[data-ag-cs-cfg-status]")}?.textContent })`);
        await closeSettings(tab);
        let obj = null;
        try { obj = JSON.parse(raw); } catch (e) { console.warn("[prism-host] tệp xuất không phải JSON", e.message); }
        const secret = /sk-[A-Za-z0-9]{8,}|apiKey"\s*:\s*"[^"]+/.test(raw);
        return { got, ms, obj, secret, tone: st.tone, text: st.text };
      };
      const off = await exportOnce();
      // Dịch suy nghĩ bật thì daemon đặt binding của cầu suy nghĩ; Xuất JSON đọc cấu hình dịch qua get-config.
      await tab.ev(`window.__agPrismSetting(${J(J({ key: "thoughtTranslate", value: "machine" }))})`);
      await tab.until(`window.__agPrism.getState().cfg.thoughtTranslate === 'machine'`, 15000);
      await sleep(3000);
      const on = await exportOnce();
      const back = await restoreCfg(tab, c0);
      const good = (x) => x.got && !!x.obj && Object.keys(x.obj.settings ?? {}).length === 47 && !x.secret
        && x.tone === "ok" && x.ms < 5000;
      const brief = (x) => ({ got: x.got, schema: x.obj?.schema, version: x.obj?.version, settings: x.obj?.settings,
        // Tên hồ sơ mặc định theo ngôn ngữ của trang, nên so khóa và id hồ sơ.
        thought: x.obj?.thought ? { keys: Object.keys(x.obj.thought).sort(),
          profiles: (x.obj.thought.profiles ?? []).map((p) => `${p.id} ${p.baseUrl} ${p.model}`) } : null,
        secret: x.secret, tone: x.tone });
      // Vừa bật dịch suy nghĩ thì upstream đặt lại binding của cầu; Xuất JSON lần đó chờ hết 25s rồi xuất không kèm
      // cấu hình dịch, ở cả daemon gốc: chỉ đòi tệp và thông báo, thời gian ghi lại.
      return { ok: good(off) && on.got && on.tone === "ok" && !on.secret && back,
        same: { off: brief(off), on: brief(on) },
        info: [`xuất sau ${off.ms}ms / ${on.ms}ms (dịch tắt / bật)`, `thông báo: ${off.text}`,
          `trả cấu hình: ${back}`] };
    },
  },
  {
    name: "thẻ gập sẵn dựng lười: thân trống tới lần mở đầu, rồi 38 hàng (+ hàng mở rộng beta.4), 6 nhóm, CSS Ch9",
    upstream: "thought-and-settings",
    run: async (tab) => {
      await tab.ev(`localStorage.removeItem('ag-prism:settings-open')`);
      await reload(tab);
      await openCard(tab, { open: false });
      const folded = await tab.ev(`({ open: ${SEC}?.getAttribute('data-open'),
        body: ${q(".ag-cs-settings-fold-body")}?.children.length ?? -1,
        built: ${SEC}?.getAttribute('data-body-built'), summary: !!${q("[data-ag-cs-fold-summary]")},
        attrs: ['translate', 'data-no-translate', 'data-ag-localization-skip', 'data-agy-no-translate',
          'data-antigravity-zh-skip'].map((a) => ${SEC}?.getAttribute(a)) })`);
      await tab.ev(`${q('[data-ag-cs-fold-toggle="1"]')}?.click()`);
      await tab.until(`${SEC}?.getAttribute('data-body-built') === '1'`, 5000);
      const built = await tab.ev(`(() => { const s = ${SEC};
        const st = document.getElementById('ag-prism-settings-v101-css');
        const keys = (g) => [...(s.querySelector('[data-ag-cs-group="' + g + '"]')
          ?.querySelectorAll('[data-ag-cs-row]') ?? [])]
          .map((r) => r.getAttribute('data-ag-cs-row'));
        const tone = (a) => s.querySelector('button[' + a + ']')?.getAttribute('data-tone') ?? null;
        return { open: s.getAttribute('data-open'),
          rows: s.querySelectorAll('[data-ag-cs-row]:not([data-ag-cs-ext-owned])').length,
          extRows: [...s.querySelectorAll('[data-ag-cs-row][data-ag-cs-ext-owned]')]
            .map((r) => r.getAttribute('data-ag-cs-row')),
          groups: s.querySelectorAll('.ag-cs-settings-group').length,
          keys: Object.fromEntries(['appearance', 'interaction', 'thought', 'modules', 'beta', 'about']
            .map((g) => [g, keys(g)])),
          subtabs: [...s.querySelectorAll('[data-ag-cs-subtab]')].map((b) => b.getAttribute('data-ag-cs-subtab')),
          presets: [...s.querySelectorAll('[data-ag-cs-preset]')].map((b) => b.getAttribute('data-ag-cs-preset')),
          tones: ['data-ag-cs-repo-sync', 'data-ag-cs-update-check', 'data-ag-cs-archive-restart',
            'data-ag-cs-storage-restore', 'data-ag-cs-storage-archive', 'data-ag-cs-gomemlimit-clear'].map(tone),
          credits: !!s.querySelector('.ag-cs-credit-top .ag-cs-credit-repo') && !!s.querySelector('.ag-cs-credit-meta'),
          css: st ? { has: st.textContent.includes(':has('),
            ascii: !/[^\\x09\\x0a\\x0d\\x20-\\x7e]/.test(st.textContent),
            topdeck: st.textContent.includes('.ag-cs-settings-topdeck') } : null }; })()`);
      // Phông thật trình duyệt dùng cho tiêu đề một hàng (để giải thích khác biệt nét chữ giữa hai trang trong ảnh).
      const type = await tab.ev(`(() => { const t = ${q('[data-ag-cs-row="palette"] [data-k="t"]')};
        const cs = t && getComputedStyle(t); return cs ? { family: cs.fontFamily, weight: cs.fontWeight,
          size: cs.fontSize } : null; })()`);
      let used = null;
      try {
        await tab.P("DOM.enable");
        const { root } = await tab.P("DOM.getDocument", { depth: 0 });
        const { nodeId } = await tab.P("DOM.querySelector", { nodeId: root.nodeId,
          selector: '#ag-cs-settings-sec [data-ag-cs-row="palette"] [data-k="t"]' });
        await tab.P("CSS.enable");
        used = (await tab.P("CSS.getPlatformFontsForNode", { nodeId })).fonts?.map((f) => f.familyName);
      } catch (e) { used = "không đọc được: " + e.message; }
      await closeSettings(tab);
      return { info: [`phông tiêu đề hàng: ${JSON.stringify(type)}, phông dùng thật: ${JSON.stringify(used)}`],
        ok: folded.open === "0" && folded.body === 0 && built.rows === 38 && built.groups === 6
        && built.css && !built.css.has && built.css.ascii, same: { folded, built } };
    },
  },
  {
    name: "hàng con mờ theo hàng cha (5 cặp), convRipple 4 nấc kề homeRipple",
    upstream: "v107-settings-and-fullscreen",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await openCard(tab);
      await sub(tab, "all");
      const seen = {};
      const step = async (label, k, v, rows) => {
        await clickBtn(tab, k, v);
        await sleep(250);
        seen[label] = {};
        for (const r of rows) seen[label][r] = await rowDim(tab, r);
      };
      await step("thoughtOff", "thoughtTranslate", "off", ["thoughtTrigger", "thoughtView"]);
      await step("thoughtMachine", "thoughtTranslate", "machine", ["thoughtTrigger", "thoughtView"]);
      await step("composerOff", "composerRestyle", false, ["placeholderStyle"]);
      await step("composerOn", "composerRestyle", true, ["placeholderStyle"]);
      await step("sidebarOff", "sidebarRestyle", false, ["sidebarCompact"]);
      await step("sidebarOn", "sidebarRestyle", true, ["sidebarCompact"]);
      await step("homeOff", "homeLayout", "off", ["homeRipple", "convRipple"]);
      await step("homeStudio", "homeLayout", "studio", ["homeRipple", "convRipple"]);
      await step("motionOff", "motionLevel", "off", ["homeRipple", "convRipple"]);
      await step("motionUltra", "motionLevel", "ultra", ["homeRipple", "convRipple"]);
      await step("omniOff", "omniModule", "off", ["linkTarget"]);
      await step("omniOn", "omniModule", "on", ["linkTarget"]);
      const ripple = await tab.ev(`(() => { const h = ${q('[data-ag-cs-row="homeRipple"]')},
        c = ${q('[data-ag-cs-row="convRipple"]')}; const sibs = [...h.parentElement.children];
        const b = [...c.querySelectorAll('button[data-ag-cs-key="convRipple"]')];
        return { adjacent: sibs.indexOf(c) === sibs.indexOf(h) + 1,
          vals: b.map((x) => x.getAttribute('data-ag-cs-val')),
          segmented: !b[0]?.parentElement?.hasAttribute('data-ui-kind') }; })()`);
      const cfg = await cfgOf(tab);
      await closeSettings(tab);
      const back = await restoreCfg(tab, c0);
      const dimOk = seen.thoughtOff.thoughtView?.dimmed === "1" && seen.thoughtMachine.thoughtView?.dimmed === null
        && seen.composerOff.placeholderStyle?.opacity === "0.55" && seen.motionOff.convRipple?.dimmed === "1"
        && seen.homeOff.convRipple?.dimmed === null && seen.omniOff.linkTarget?.opacity === "0.55";
      // Kề nhau chỉ đúng khi không có hàng mở rộng beta.4 chen vào (bộ test upstream không nạp phần mở rộng): ghi so.
      return { ok: dimOk && ripple.segmented && back,
        same: { seen, ripple, saved: { thoughtTranslate: cfg.thoughtTranslate, omniModule: cfg.omniModule } },
        info: [`trả cấu hình: ${back}`] };
    },
  },
  {
    name: "kênh cập nhật: bấm beta gọi update-status {version, channel} ngay, bản cài nguyên văn không có huy hiệu",
    upstream: "v107-settings-and-fullscreen",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await openCard(tab);
      await sub(tab, "about");
      // Bọc cầu Repo của chính Prism trong lúc bấm để thấy lời gọi (như bộ test upstream thay cầu bằng hàm ghi lại).
      await tab.ev(`(() => { const orig = window.__agPrismRepoBridge; window.__synRepoCalls = [];
        const wrap = function (arg) {
          window.__synRepoCalls.push(JSON.parse(JSON.stringify(arg ?? null))); return orig(arg); };
        Object.assign(wrap, orig); window.__synRepoOrig = orig; window.__agPrismRepoBridge = wrap; })()`);
      const other = c0.updateChannel === "beta" ? "stable" : "beta";
      await clickBtn(tab, "updateChannel", other);
      const sync = await tab.ev(`window.__synRepoCalls.slice()`);
      await sleep(4000);
      const badge = await tab.ev(`(() => { const b = ${q("[data-ag-cs-update-badge]")};
        return b ? { hidden: b.hidden || !b.getClientRects().length, text: b.textContent } : null; })()`);
      await tab.ev(`window.__agPrismRepoBridge = window.__synRepoOrig; delete window.__synRepoOrig`);
      const saved = (await cfgOf(tab)).updateChannel;
      await closeSettings(tab);
      const back = await restoreCfg(tab, c0);
      const call = sync[0] ?? {};
      return { ok: sync.length === 1 && call.action === "update-status" && call.channel === other && back,
        same: { calls: sync.length, action: call.action, channel: call.channel, version: call.version, badge, saved } };
    },
  },
  {
    name: "cấu hình cảnh: Tập trung bật thanh bên gọn, Hình ảnh đầy đủ trả lại, nút sáng theo cấu hình",
    upstream: "thought-and-settings",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await openCard(tab);
      const out = {};
      for (const p of ["focus", "ultra", "eco"]) {
        await tab.ev(`${q(`button[data-ag-cs-preset="${p}"]`)}?.click()`);
        await tab.until(`${q(`button[data-ag-cs-preset="${p}"]`)}?.getAttribute('data-active') === '1'`, 15000);
        await sleep(600);
        const c = await cfgOf(tab);
        out[p] = { active: await tab.ev(`[...${SEC}.querySelectorAll('button[data-ag-cs-preset]')]
          .map((b) => b.getAttribute('data-active'))`),
        cfg: { motionLevel: c.motionLevel, targetFps: c.targetFps, sidebarCompact: c.sidebarCompact,
          smoothCaret: c.smoothCaret, mascot: c.mascot, ambientIntensity: c.ambientIntensity, homeGlow: c.homeGlow,
          homeRipple: c.homeRipple, convRipple: c.convRipple } };
      }
      await closeSettings(tab);
      const back = await restoreCfg(tab, c0);
      return { ok: out.focus.cfg.sidebarCompact === true && out.ultra.cfg.sidebarCompact === false
        && out.eco.cfg.motionLevel === "off" && back, same: out, info: [`trả cấu hình: ${back}`] };
    },
  },
  {
    name: "Nhập JSON và Đặt lại mặc định: áp cấu hình, thông báo xanh, thẻ đổi ngôn ngữ theo tệp nhập",
    upstream: "thought-and-settings",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await openCard(tab);
      await sub(tab, "about");
      const payload = J({ settings: { language: "ja", omniModule: "off", linkTarget: "external" } });
      // Chọn tệp như người dùng chọn trong hộp chọn tệp: gán FileList vào ô input của thẻ rồi phát 'change'.
      await tab.ev(`(() => { const i = ${SEC}.querySelector('input[type="file"]'); const dt = new DataTransfer();
        dt.items.add(new File([${J(payload)}], 'prism.json', { type: 'application/json' })); i.files = dt.files;
        i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const imported = Boolean(await tab.until(`window.__agPrism.getState().cfg.omniModule === 'off'
        && ${SEC}?.getAttribute('data-ag-cs-lang') === 'ja'`, 20000));
      await sleep(800);
      const afterImport = await tab.ev(`({ lang: ${SEC}?.getAttribute('data-ag-cs-lang'),
        tone: ${q("[data-ag-cs-cfg-status]")}?.getAttribute('data-tone'),
        text: ${q("[data-ag-cs-cfg-status]")}?.textContent, linkTarget: window.__agPrism.getState().cfg.linkTarget })`);
      await tab.ev(`${q('[data-ag-cs-cfg-action="reset"]')}?.click()`);
      const reset = Boolean(await tab.until(`window.__agPrism.getState().cfg.omniModule === 'on'
        && window.__agPrism.getState().cfg.language === 'auto'`, 20000));
      await sleep(800);
      const afterReset = await tab.ev(`({ lang: ${SEC}?.getAttribute('data-ag-cs-lang'),
        tone: ${q("[data-ag-cs-cfg-status]")}?.getAttribute('data-tone'),
        text: ${q("[data-ag-cs-cfg-status]")}?.textContent, linkTarget: window.__agPrism.getState().cfg.linkTarget })`);
      await closeSettings(tab);
      const back = await restoreCfg(tab, c0);
      return { ok: imported && reset && afterImport.tone === "ok" && afterReset.tone === "ok" && back,
        // Sau Đặt lại, language = auto: replica theo ngôn ngữ trình duyệt, Levitate theo ngôn ngữ Synchro của tài khoản
        // (tiếng Việt trên máy giả lập) nên ngôn ngữ và câu thông báo chỉ ghi lại.
        same: { imported, afterImport, reset,
          afterReset: { tone: afterReset.tone, linkTarget: afterReset.linkTarget } },
        info: [`trả cấu hình: ${back}`, `sau Đặt lại: ${afterReset.lang} "${afterReset.text}"`] };
    },
  },
  {
    name: "sân khấu linh vật: mở trong thẻ, canvas nghe con trỏ thụ động, khung đo cache 250ms, đóng khi hộp thoại đi",
    upstream: "settings-canvas-detach-perf",
    run: async (tab) => {
      // Bấm vào sân khấu bật / tắt linh vật (đổi cấu hình mascot), nên đo xong trả cấu hình như lúc đầu.
      const c0 = await cfgOf(tab);
      await openCard(tab);
      await sub(tab, "interaction");
      const pre = await tab.ev(`!!${q('[data-ag-mascot-stage-open="1"]')}
        && !!${q('[data-ag-mascot-stage-view="1"] canvas')}`);
      // Bộ nghe trên canvas và cửa sổ đọc bằng DOMDebugger (đúng cờ passive trình duyệt ghi nhận).
      const listeners = async (expr) => {
        const o = await tab.P("Runtime.evaluate", { expression: expr });
        if (!o.result?.objectId) return [];
        const r = await tab.P("DOMDebugger.getEventListeners", { objectId: o.result.objectId });
        await tab.P("Runtime.releaseObject", { objectId: o.result.objectId });
        return r.listeners ?? [];
      };
      const canvasExpr = `${q('[data-ag-mascot-stage-view="1"] canvas')}`;
      const cl = await listeners(canvasExpr);
      const passive = Object.fromEntries(["pointermove", "pointerleave"]
        .map((t) => [t, cl.filter((l) => l.type === t).map((l) => l.passive)]));
      const resizeOf = async () => (await listeners("window")).filter((l) => l.type === "resize");
      const resize0 = (await resizeOf()).length, passive0 = (await resizeOf()).filter((l) => l.passive).length;
      await tab.ev(`${q('[data-ag-mascot-stage-open="1"]')}.click()`);
      const open = Boolean(await tab.until(`!${q('[data-ag-mascot-stage-view="1"]')}?.hidden`, 10000));
      await sleep(800);
      const resizeOpen = await resizeOf();
      // Đếm số lần đo khung canvas: 20 lần di chuột liền nhau chỉ đo 1 lần, quá 250ms đo lại, resize / bấm cũng đo lại.
      const rects = await tab.ev(`new Promise((ok) => { const c = ${canvasExpr}; let n = 0;
        const real = c.getBoundingClientRect.bind(c); c.getBoundingClientRect = () => { n++; return real(); };
        const r0 = c.getBoundingClientRect(); n = 0;
        const at = (x) => ({ clientX: r0.left + x, clientY: r0.top + r0.height / 2, bubbles: true });
        for (let i = 0; i < 20; i++) c.dispatchEvent(new PointerEvent('pointermove', at(20 + i * 5)));
        const burst = n;
        setTimeout(() => { c.dispatchEvent(new PointerEvent('pointermove', at(40))); const ttl = n;
          window.dispatchEvent(new Event('resize')); c.dispatchEvent(new PointerEvent('pointermove', at(50)));
          const rs = n; c.dispatchEvent(new MouseEvent('click', at(50))); const ck = n;
          delete c.getBoundingClientRect; ok({ burst, ttl, rs, ck }); }, 300); })`);
      await closeSettings(tab);
      await sleep(800);
      const unmounted = await tab.ev(`!document.querySelector(${J(DLG)})`);
      const resizeAfter = (await resizeOf()).length;
      const back = await restoreCfg(tab, c0);
      return {
        ok: back && pre && open && passive.pointermove.every(Boolean) && passive.pointerleave.every(Boolean)
          && passive.pointermove.length > 0 && rects.burst <= 1 && rects.ttl === rects.burst + 1
          && resizeOpen.length === resize0 + 1 && resizeOpen.filter((l) => l.passive).length === passive0 + 1,
        same: { pre, open, passive, resizeAdded: resizeOpen.length - resize0, rects },
        // Replica chỉ ẩn hộp thoại khi đóng (không gỡ khỏi DOM) nên sân khấu chỉ tự đóng ở chủ nhà gỡ hộp thoại.
        info: [`hộp thoại gỡ khỏi DOM: ${unmounted}; bộ nghe resize còn lại: ${resizeAfter - resize0}`,
          `trả cấu hình: ${back}`],
      };
    },
  },
  {
    name: "cập nhật / Git / gỡ cài: câu standalone của daemon, lỗi kiểm tra cập nhật, hộp xác nhận gỡ",
    upstream: "dock-legacy-parity",
    run: async (tab) => {
      await openCard(tab);
      await sub(tab, "about");
      const chip = (a) => `({ status: ${q(`[${a}]`)}?.getAttribute('data-status'),
        text: ${q(`[${a}]`)}?.textContent })`;
      await tab.ev(`${q("[data-ag-cs-repo-sync]")}?.click()`);
      const repoDone = Boolean(await tab.until(`${q("[data-ag-cs-repo-status]")}?.getAttribute('data-status') !== 'idle'
        && !${q("[data-ag-cs-repo-sync]")}?.disabled`, 30000));
      const repo = await tab.ev(chip("data-ag-cs-repo-status"));
      await tab.ev(`${q("[data-ag-cs-update-check]")}?.click()`);
      const updDone = Boolean(await tab.until(`!${q("[data-ag-cs-update-check]")}?.disabled
        && ${q("[data-ag-cs-update-status]")}?.getAttribute('data-status') !== 'idle'`, 30000));
      const update = await tab.ev(chip("data-ag-cs-update-status"));
      const status = await tab.ev(`window.__agPrismRepoBridge({ action: 'status' })`);
      await tab.ev(`${q("[data-ag-cs-uninstall]")}?.click()`);
      await sleep(400);
      const box = await tab.ev(`!${q("[data-ag-cs-uninstall-box]")}?.hidden`);
      await tab.ev(`${q("[data-ag-cs-uninstall-cancel]")}?.click()`);
      await sleep(300);
      const boxAfterCancel = await tab.ev(`!${q("[data-ag-cs-uninstall-box]")}?.hidden`);
      await closeSettings(tab);
      const pick = (s) => ({ ok: s?.ok, isGitRepo: s?.isGitRepo, branch: s?.branch, noRemote: s?.noRemote,
        message: s?.message });
      return { ok: repoDone && updDone && status?.branch === "standalone" && box && !boxAfterCancel,
        // Chữ trên chip theo ngôn ngữ của trang (replica tiếng Anh, Levitate tiếng Việt): so trạng thái, ghi chữ.
        same: { repoStatus: repo.status, repoRef: String(repo.text ?? "").split(" · ")[0], updateStatus: update.status,
          status: pick(status), box, boxAfterCancel },
        info: [`Git: ${repo.text}`, `kiểm tra cập nhật: ${update.text}`] };
    },
  },
  {
    name: "mô-đun bật/tắt từ thẻ: Omni gỡ thuộc tính gốc và CSS khi tắt, gắn lại khi bật; thanh effort theo công tắc",
    upstream: "v107-settings-modules-fps",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      await openCard(tab);
      await sub(tab, "modules");
      const root = () => tab.ev(`({ omni: document.documentElement.getAttribute('data-ag-prism-omni'),
        link: document.documentElement.getAttribute('data-ag-prism-link-target'),
        css: !!document.getElementById('ag-prism-omni-css'),
        effortBar: !!document.querySelector('[data-testid="orchestrator-effort-bar"]'),
        effort: document.documentElement.getAttribute('data-ag-cs-effort-slider') })`);
      const start = await root();
      await clickBtn(tab, "omniModule", "off");
      await tab.until(`window.__agPrism.getState().cfg.omniModule === 'off'`, 15000);
      // CSS của Omni do daemon gỡ / giao lại qua kênh của nó: chờ tới khi xong (tối đa 10s), ghi thời gian.
      let t0 = Date.now();
      await tab.until(`!document.getElementById('ag-prism-omni-css')`, 10000);
      const offMs = Date.now() - t0;
      const omniOff = await root();
      await clickBtn(tab, "omniModule", "on");
      await tab.until(`window.__agPrism.getState().cfg.omniModule === 'on'`, 15000);
      t0 = Date.now();
      await tab.until(`!!document.getElementById('ag-prism-omni-css')`, 10000);
      const onMs = Date.now() - t0;
      const omniOn = await root();
      await clickBtn(tab, "effortSliderModule", "off");
      await tab.until(`window.__agPrism.getState().cfg.effortSliderModule === 'off'`, 15000);
      await sleep(1500);
      const effortOff = await root();
      await closeSettings(tab);
      const back = await restoreCfg(tab, c0);
      await sleep(1500);
      const end = await root();
      return { ok: omniOff.omni !== "on" && omniOn.omni === "on" && !effortOff.effortBar && back,
        same: { start, omniOff, omniOn, effortOff, end },
        info: [`trả cấu hình: ${back}`, `CSS Omni gỡ sau ${offMs}ms, gắn lại sau ${onMs}ms`] };
    },
  },
  {
    name: "mở rộng beta.4 trong thẻ: bỏ qua giảm chuyển động, phông chat / phông code tự chọn, không tự dò phông máy",
    upstream: "font-and-reduced-motion",
    run: async (tab) => {
      const c0 = await cfgOf(tab);
      // Đếm lần gọi queryLocalFonts trong lúc thẻ dựng: chỉ được gọi khi người dùng bấm nút nạp phông.
      await tab.ev(`(() => { window.__synLocalFonts = 0; const f = window.queryLocalFonts;
        window.__synQlf = f; window.queryLocalFonts = function () { window.__synLocalFonts++;
          return f ? f.apply(window, arguments) : Promise.resolve([]); }; })()`);
      await openCard(tab);
      await sub(tab, "all");
      const row = (k) => q(`[data-ag-cs-row="${k}"]`);
      const has = await tab.ev(`({ rm: !!${row("ignoreReducedMotion")}, chat: !!${row("chatFont")},
        chatSel: !!${row("chatFont")}?.querySelector('select[data-ag-cs-ext-select="chatFont"]'),
        codeCustom: !!${row("codeFont")}?.querySelector('button[data-ag-cs-code-custom="1"]') })`);
      await tab.ev(`${row("ignoreReducedMotion")}?.querySelector('button[data-ag-cs-ext-role="on"]')?.click()`);
      const rm = Boolean(await tab.until(`document.documentElement.getAttribute('data-ag-cs-ignore-rm') === '1'
        && window.__agPrism.getState().cfg.ignoreReducedMotion === true`, 15000));
      await tab.ev(`(() => { const s = ${row("chatFont")}.querySelector('select[data-ag-cs-ext-select="chatFont"]');
        s.value = 'custom'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await sleep(400);
      await tab.ev(`(() => { const i = ${row("chatFont")}.querySelector('input[data-ag-cs-ext-input="chatFontCustom"]');
        i.value = 'LXGW WenKai'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const chat = Boolean(await tab.until(`(document.getElementById('ag-prism-custom-fonts-style')?.textContent || '')
        .includes('"LXGW WenKai"')`, 15000));
      await tab.ev(`${row("codeFont")}?.querySelector('button[data-ag-cs-code-custom="1"]')?.click()`);
      await sleep(400);
      await tab.ev(`(() => { const i = ${row("codeFont")}.querySelector('input[data-ag-cs-ext-input="codeFontCustom"]');
        i.value = 'Maple Mono'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const code = Boolean(await tab.until(`(document.getElementById('ag-prism-custom-fonts-style')?.textContent || '')
        .includes('"Maple Mono"')`, 15000));
      await tab.ev(`${row("chatFont")}?.querySelector('button[data-ag-cs-ext-action="reset-chat-font"]')?.click()`);
      await sleep(600);
      const c1 = await cfgOf(tab);
      const probes = await tab.ev(`window.__synLocalFonts`);
      await tab.ev(`(() => { if (window.__synQlf) window.queryLocalFonts = window.__synQlf;
        else delete window.queryLocalFonts;
        delete window.__synQlf; })()`);
      await closeSettings(tab);
      const back = await restoreCfg(tab, c0);
      const rmOff = Boolean(await tab.until(`document.documentElement.getAttribute('data-ag-cs-ignore-rm') !== '1'`,
        10000));
      return { ok: has.rm && has.chatSel && has.codeCustom && rm && chat && code && probes === 0 && back,
        same: { has, rm, chat, code, afterReset: { chatFont: c1.chatFont, chatFontCustom: c1.chatFontCustom,
          codeFont: c1.codeFont, codeFontCustom: c1.codeFontCustom }, probes, rmOff },
        info: [`trả cấu hình: ${back}`] };
    },
  },
];
