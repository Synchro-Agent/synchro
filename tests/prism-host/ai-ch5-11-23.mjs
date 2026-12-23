// Thẻ AI của Prism Dock và ba tính năng dùng hồ sơ AI của người dùng, trên hai trang: dịch khối suy nghĩ (Ch5), gợi ý
// câu nhắn tiếp trong ô soạn (Ch11), viết lại câu nhắn (Ch23). Chạy: PRISM_SUITE=ai node tests/prism-host/run.mjs
//
// Cả hai bên gọi cùng một nhà cung cấp giả trên loopback (tests/lib/fixture-llm.mjs, cổng 3391), nên chữ trả về giống
// nhau. Daemon gốc trên PC gọi được loopback sẵn; máy chủ Synchro giả lập phải chạy với SYNCHRO_PRISM_LOCAL_PORTS=3391
// (server/prismnet.mjs). Hồ sơ được nhập bằng chuột và phím thật trên chính biểu mẫu của Dock.
import { ENHANCED, fixtureLlm, KEY, MODELS, SUGGESTION, THOUGHT_VI } from "../lib/fixture-llm.mjs";
import { sleep } from "../prism-ref/lib.mjs";
import { clearComposer, clickOn, conversation, EDITOR, ESC, focusComposer, J, openNewSession, RUNNING, sendTurn,
  setPrism, shot, submit } from "./enhancer-lib.mjs";
import { cfgOf, clickDock, closeOverlays, dockCall, dockTab, inDock, setModule, SHIFT } from "./stage-lib.mjs";

const LLM_PORT = 3391, NAME = "Nhà cung cấp thử";
const CTRL = 2;
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
let llm = null;
const provider = async () => (llm ??= await fixtureLlm(LLM_PORT));

/** Gõ chữ thật vào một ô của Dock: bấm ô, chọn hết, gõ. */
async function typeDock(tab, sel, text) {
  await clickDock(tab, sel);
  await tab.P("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65,
    modifiers: 4, commands: ["selectAll"] });
  await tab.P("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65,
    modifiers: 4 });
  await tab.P("Input.insertText", { text });
  await tab.ev(`${inDock(sel)}?.blur()`);
  await sleep(300);
}
const field = (f) => `[data-testid="prism-ai-profile-editor"] [data-dock-field="${f}"]`;
const ITEM = inDock(".dock-profile-item");
const FEATURE = (f) => `[data-dock-feature="${f}"]`;

/** Đưa tab về trạng thái mục AI cần: tiếng Việt, mô-đun AI bật. */
async function ready(tab) {
  await provider();
  const lang = await setPrism(tab, "language", "vi");
  const mod = await setModule(tab, "ai", true);
  return lang && mod;
}

const profilesOf = async (tab) => {
  const st = await dockCall(tab, "llm-state");
  return st?.profiles ?? st?.state?.profiles ?? [];
};

/** Bảo đảm có hồ sơ (mục này có thể chạy một mình qua PRISM_CHECKS). */
async function withProfile(tab) {
  await ready(tab);
  const old = await profilesOf(tab);
  if (old.some((p) => p.hasApiKey)) return;
  // Lần chạy trước kết thúc bằng "xóa mọi khóa": hồ sơ còn lại không dùng được nữa.
  for (const p of old) await dockCall(tab, "llm-delete-profile", { id: p.id });
  const r = await dockCall(tab, "llm-validate-and-save", { profile: { name: NAME, protocol: "openai-compat",
    baseUrl: llm.base, apiKey: KEY, defaultModel: MODELS[0], timeoutMs: 8000, useProxy: false } });
  if (!r?.ok) throw new Error("không lưu được hồ sơ: " + J(r));
}

/** Mở Dock ở thẻ AI và đợi hồ sơ về: bấm một tính năng trước lúc đó thì Dock tưởng chưa có hồ sơ và mở biểu mẫu. */
async function openAi(tab) {
  await dockTab(tab, "ai");
  if (!(await tab.until(`!!${ITEM}`, 20000))) throw new Error("thẻ AI không hiện hồ sơ đã lưu");
  await sleep(400);
}

/** Chọn model Claude của máy giả lập ở ô soạn của /code: kịch bản có khối suy nghĩ chỉ có ở API đó. */
async function pickClaude(tab) {
  const row = `[...document.querySelectorAll('[data-testid="model-selector-effort-group-row"]`
    + `[data-key^="anthropic/"]')].find((e) => e.getAttribute("aria-disabled") !== "true")`;
  await clickOn(tab, tid("cs-mode-trigger"), "chế độ");
  await clickOn(tab, tid("cs-mode-code"), "chế độ Code");
  await clickOn(tab, tid("model-selector-trigger"), "bộ chọn model");
  if (!(await tab.until(`!!(${row})`, 15000))) throw new Error("không có model Claude giả lập");
  await clickOn(tab, row, "Claude");
  await tab.key(...ESC);
  await sleep(300);
}

/** Kiểu xem của luồng trên /code (menu ⋮). */
async function viewAs(tab, label) {
  await clickOn(tab, tid("cs-more-button"), "menu phiên");
  const item = `[...document.querySelectorAll('[data-testid="context-menu-popup"] [role^="menuitem"]')]
    .find((e) => e.textContent.includes(${J(label)}))`;
  await tab.until(`!!(${item})`, 5000);
  await clickOn(tab, item, label);
  await sleep(400);
}

// Khối suy nghĩ của lượt cuối: nút mở và thân ngay sau nó, cùng hình ở hai chủ nhà.
const TRIGGER = `[...document.querySelectorAll('button[data-testid="thinking-collapsible-trigger"]')].at(-1)`;
const PANEL = `${TRIGGER}?.nextElementSibling`;
const OVERLAY = `${PANEL}?.querySelector('.ag-prism-thought-overlay')`;
const THOUGHT = `(() => { const p = ${PANEL}, o = ${OVERLAY}; if (!p || !o) return null;
  const body = o.firstElementChild, vis = (e) => !!e && e.getClientRects().length > 0;
  const raw = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let source = false;
  for (let n = raw.nextNode(); n; n = raw.nextNode()) {
    if (o.contains(n) || !n.nodeValue.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const b = r.getBoundingClientRect();
    if (b.width > 2 && b.height > 2 && n.parentElement.checkVisibility({ opacityProperty: true,
      visibilityProperty: true }) && getComputedStyle(n.parentElement).fontSize !== '0px') source = true;
  }
  return { ready: p.getAttribute('data-op-zh-ready'), failed: p.getAttribute('data-op-zh-failed'),
    bilingual: p.getAttribute('data-op-bilingual'), raw: p.getAttribute('data-op-show-raw'),
    text: body?.innerText.replace(/\\s+/g, ' ').trim() ?? '', shown: vis(body), source,
    retranslate: vis(o.querySelector('[data-testid="thought-retranslate-btn"]')),
    toggle: o.querySelector('.ag-prism-thought-raw-toggle')?.textContent ?? '' }; })()`;

const GHOST = tid("prism-ghost-overlay");
const EDITOR_TEXT = `(${EDITOR})?.innerText.replace(/\\u00a0/g, ' ').trim() ?? ''`;

/** Một lượt chạy xong rồi agent đứng yên, như người dùng thấy: /code gửi câu thật; replica gửi câu qua ô soạn của nó
 *  rồi bật và tắt "đang chạy" bằng công tắc mô phỏng của chính nó. */
async function finishedTurn(tab, text) {
  if (tab.side === "code") return sendTurn(tab, text);
  await submit(tab, text);
  const chip = `document.querySelector('[data-sim-action="toggle-streaming"]')`;
  await tab.ev(`${chip}.click()`);
  if (!(await tab.until(RUNNING, 5000))) throw new Error("replica không vào trạng thái đang chạy");
  await sleep(700);
  await tab.ev(`${chip}.click()`);
  await tab.until(`!${RUNNING}`, 5000);
}

const PE = (k) => tid(`prism-prompt-enhancer-${k}`);
const shownPe = (k) => `!!(${PE(k)} && !${PE(k)}.hidden && ${PE(k)}.getClientRects().length)`;

export const AI_CHECKS = [
  { upstream: "llm-profiles-service", name: "Thẻ AI: nhập hồ sơ, lấy danh sách model, lưu, khóa bị che",
    async run(tab) {
      const on = await ready(tab);
      const before = (await provider()).calls.length;
      // Hồ sơ còn lại của lần chạy trước (dữ liệu giả lập của /code không xóa giữa hai lần chạy).
      for (const p of await profilesOf(tab)) await dockCall(tab, "llm-delete-profile", { id: p.id });
      await dockTab(tab, "ai");
      const empty = await tab.ev(`!!${inDock('[data-dock-action="llm-add-profile"]')} && !${ITEM}`);
      await shot(tab, "dock-ai-empty");
      await clickDock(tab, '[data-dock-action="llm-add-profile"]');
      await typeDock(tab, field("name"), NAME);
      await typeDock(tab, field("baseUrl"), llm.base);
      // Khóa sai trước: lỗi của chính Prism, không lưu gì.
      await typeDock(tab, field("apiKey"), "sk-sai-0000000000000000");
      await clickDock(tab, '[data-dock-action="llm-validate-and-save"]');
      const bad = Boolean(await tab.until(`!!${inDock('[data-testid="prism-ai-editor-error"] .dock-human-error,'
        + '[data-testid="prism-ai-editor-error"] [role="alert"]')}`, 20000));
      await shot(tab, "dock-ai-key-error");
      await typeDock(tab, field("apiKey"), KEY);
      await clickDock(tab, '[data-dock-action="llm-fetch-models"]');
      const models = await tab.until(`(() => { const s = ${inDock('[data-testid="prism-ai-model-select"]')};
        const v = s ? [...s.options].map((o) => o.value).filter(Boolean) : [];
        return v.length ? v : null; })()`, 20000);
      const mask = await tab.ev(`${inDock('[data-testid="prism-ai-key-mask"]')}?.textContent`);
      await typeDock(tab, field("defaultModel"), MODELS[0]);
      await shot(tab, "dock-ai-profile-form");
      await clickDock(tab, '[data-dock-action="llm-validate-and-save"]');
      const saved = Boolean(await tab.until(`!!${ITEM}`, 20000));
      await sleep(600);
      const item = await tab.ev(`(() => { const e = ${ITEM}; return e && { name: e.querySelector('strong').textContent,
        key: e.querySelector('.dock-badge-key').textContent, url: e.querySelector('.dock-mono').textContent,
        model: e.querySelector('.dock-badge-subtle')?.textContent }; })()`);
      const leak = await tab.ev(`${inDock("*")}?.getRootNode().innerHTML.includes(${J(KEY)})`);
      const top = () => tab.ev(`${ITEM}?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await top();
      await sleep(500);
      await shot(tab, "dock-ai-profiles", { narrow: true, prep: top });
      await closeOverlays(tab);
      const used = [...new Set(llm.calls.slice(before).map((c) => c.kind))].sort();
      const same = { on, empty, bad, models, mask, saved, item, leak, used };
      return { ok: on && empty && bad && J(models) === J(MODELS) && saved && item?.name === NAME && !leak
        && !item.key.includes(KEY.slice(8)) && used.includes("denied") && used.includes("models"), same };
    } },

  { upstream: "thought-translator", name: "Dịch suy nghĩ bằng hồ sơ AI: nhập vai, xem bản gốc, song ngữ, tắt",
    async run(tab) {
      await withProfile(tab);
      await openAi(tab);
      await clickDock(tab, '[data-testid="prism-dock-thoughtTranslate-ai"]');
      const mode = Boolean(await tab.until(`window.__agPrism.getState().cfg.thoughtTranslate === 'ai'
        && !!${inDock('[data-testid="prism-dock-thoughtView-immersive"]')}`, 20000));
      await sleep(800);
      await shot(tab, "dock-ai-features", { prep: null });
      await closeOverlays(tab);
      if (tab.side === "code") {
        await openNewSession(tab);
        await pickClaude(tab);
        const steps = [{ tool: "bash", args: { command: "echo xong", description: "In một dòng" } }];
        await sendTurn(tab, `In thử một dòng rồi giải thích từng bước #think-en #seq=${J(steps)}`);
        // Levitate ẩn suy nghĩ ở kiểu xem Bình thường; người dùng chọn kiểu xem Suy nghĩ để thấy chúng.
        await viewAs(tab, "Suy nghĩ");
        // Khung Terminal tự mở khi agent chạy lệnh, và ở khung điện thoại nó phủ cả hội thoại.
        const close = `document.querySelector('.cs-pane-tools [data-testid="toggle-aux-sidebar"]')`;
        if (await tab.ev(`!!${close}`)) await clickOn(tab, close, "đóng khung bên phải");
      } else {
        await conversation(tab);
        // Trang replica nạp lại thì chạy bằng cấu hình mặc định (tiếng Trung) cho tới khi nhận cấu hình của daemon.
        if (!(await tab.until(`document.documentElement.getAttribute('data-ag-cs-lang') === 'vi'`, 20000))) {
          await setPrism(tab, "language", "en");
          await setPrism(tab, "language", "vi");
        }
        await submit(tab, "Re-read the request before touching any file");
        await clickOn(tab, `[...document.querySelectorAll('[data-testid="worked-for-collapsible"]')].at(-1)`,
          "Worked for");
        // Trang mô phỏng để chữ suy nghĩ đứng trần; style.css của Prism ẩn bản gốc theo phần tử con, như ở chủ nhà
        // thật.
        await tab.ev(`[...(${PANEL}?.childNodes ?? [])].forEach((n) => { if (n.nodeType !== 3) return;
          const d = document.createElement('div'); n.replaceWith(d); d.append(n); })`);
      }
      if (!(await tab.ev(`${TRIGGER}?.getAttribute('aria-expanded') === 'true' && !!${PANEL}`))) {
        await clickOn(tab, TRIGGER, "khối suy nghĩ");
      }
      const done = Boolean(await tab.until(`(${THOUGHT})?.ready === '1'`, 30000));
      await sleep(600);
      // Khối dựng trước khi trang nhận cấu hình ngôn ngữ mang nhãn cũ cho tới lượt đồng bộ kế tiếp; quá 5 giây mà nhãn
      // vẫn cũ thì phần so hai bên báo lỗi.
      await tab.until(`!/[\\u3400-\\u9fff]/.test((${THOUGHT})?.toggle ?? '')`, 20000);
      const immersive = await tab.ev(THOUGHT);
      const centre = () => tab.ev(`${TRIGGER}?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await centre();
      await sleep(500);
      await shot(tab, "thought-immersive", { narrow: true, prep: centre });
      await clickOn(tab, `${OVERLAY}.querySelector('.ag-prism-thought-raw-toggle')`, "xem bản gốc");
      await sleep(400);
      const raw = await tab.ev(THOUGHT);
      await clickOn(tab, `${OVERLAY}.querySelector('.ag-prism-thought-raw-toggle')`, "xem bản dịch");
      await openAi(tab);
      await clickDock(tab, '[data-testid="prism-dock-thoughtView-bilingual"]');
      await tab.until(`window.__agPrism.getState().cfg.thoughtView === 'bilingual'`, 20000);
      await closeOverlays(tab);
      await tab.until(`(${THOUGHT})?.bilingual === '1'`, 8000);
      const bilingual = await tab.ev(THOUGHT);
      await tab.ev(`${TRIGGER}?.scrollIntoView({ block: 'center' })`);
      await sleep(400);
      await shot(tab, "thought-bilingual");
      await openAi(tab);
      await clickDock(tab, '[data-testid="prism-dock-thoughtView-immersive"]');
      await tab.until(`window.__agPrism.getState().cfg.thoughtView === 'immersive'`, 20000);
      await clickDock(tab, '[data-testid="prism-dock-thoughtTranslate-off"]');
      const off = Boolean(await tab.until(`window.__agPrism.getState().cfg.thoughtTranslate === 'off'
        && !document.querySelector('.ag-prism-thought-overlay')`, 20000));
      await closeOverlays(tab);
      const restored = await tab.ev(`${PANEL}?.innerText.trim().length > 0`);
      const same = { mode, done, immersive, raw, bilingual, off, restored };
      const vi = THOUGHT_VI.replace(/\s+/g, " ");
      return { ok: mode && done && immersive?.text === vi && immersive.shown && !immersive.source && raw?.source
        && bilingual?.source && bilingual.shown && off && restored, same };
    } },

  { upstream: "prompt-suggester", name: "Gợi ý câu nhắn: Tab nhận, Shift+Tab không nhận, Ctrl+Backspace, Esc",
    async run(tab) {
      await withProfile(tab);
      await openAi(tab);
      const SW = `${FEATURE("suggester")} [data-dock-action="toggle-suggester"]`;
      if ((await tab.ev(`${inDock(SW)}?.getAttribute('aria-checked')`)) !== "true") await clickDock(tab, SW);
      const on = Boolean(await tab.until(`${inDock(SW)}?.getAttribute('aria-checked') === 'true'
        && document.documentElement.hasAttribute('data-ag-prism-suggester')`, 20000));
      await closeOverlays(tab);
      await conversation(tab);
      await finishedTurn(tab, "Sửa lỗi rồi chạy kiểm thử");
      const seen = Boolean(await tab.until(`!!${GHOST}`, 30000));
      await sleep(400);
      const ghost = await tab.ev(`(() => { const o = ${GHOST}; if (!o) return null;
        const b = o.querySelector('[data-testid="prism-ghost-accept-btn"]'), e = ${EDITOR}.getBoundingClientRect();
        const r = o.getBoundingClientRect();
        return { text: o.textContent.includes(${J(SUGGESTION)}), kbd: b?.textContent ?? '', aria: b?.ariaLabel ?? '',
          inside: r.left >= e.left - 24 && r.right <= e.right + 24 && r.top >= e.top - 12 && r.bottom <= e.bottom + 60,
        }; })()`);
      // Chữ gợi ý mờ của ô trống phải nhường chỗ cho câu gợi ý (replica vẽ chữ mờ bằng ::before nên Prism không
      // ẩn được).
      const clear = tab.side !== "code" || await tab.ev(`(() => { const p = ${EDITOR}.parentElement.querySelector('p');
        return !!p && getComputedStyle(p).visibility === 'hidden'; })()`);
      await shot(tab, "suggester-ghost", { narrow: true });
      await clickOn(tab, EDITOR, "ô soạn");
      await sleep(300);
      // Shift+Tab là phím của chủ nhà: Prism không nhận gợi ý.
      await tab.key("Tab", "Tab", 9, SHIFT);
      await sleep(400);
      const shiftTab = await tab.ev(EDITOR_TEXT);
      await clickOn(tab, EDITOR, "ô soạn");
      await tab.until(`!!${GHOST}`, 5000);
      await tab.key("Tab", "Tab", 9);
      await sleep(500);
      const tabbed = { text: await tab.ev(EDITOR_TEXT), ghost: await tab.ev(`!!${GHOST}`) };
      await shot(tab, "suggester-accepted");
      // Ctrl+Backspace xóa từng từ (lệnh deleteWordBackward của phím tắt); ô trống lại thì gợi ý hiện lại.
      let presses = 0;
      while (presses < 12 && (await tab.ev(`(${EDITOR_TEXT}).length > 0`))) {
        await tab.P("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace",
          windowsVirtualKeyCode: 8, modifiers: CTRL, commands: ["deleteWordBackward"] });
        await tab.P("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace",
          windowsVirtualKeyCode: 8, modifiers: CTRL });
        presses++;
        await sleep(120);
      }
      const back = Boolean(await tab.until(`!!${GHOST}`, 5000));
      await shot(tab, "suggester-ghost-restored");
      await tab.key(...ESC);
      await sleep(400);
      const esc = await tab.ev(`!${GHOST} && (${EDITOR_TEXT}) === ''`);
      await openAi(tab);
      await clickDock(tab, SW);
      const off = Boolean(await tab.until(`!document.documentElement.hasAttribute('data-ag-prism-suggester')`, 20000));
      await closeOverlays(tab);
      const same = { on, seen, ghost, shiftTab, tabbed, presses, back, esc, off };
      return { ok: on && seen && clear && ghost?.text && ghost.inside && shiftTab === "" && tabbed.text === SUGGESTION
        && !tabbed.ghost && back && esc && off, same };
    } },

  { upstream: "prompt-enhancer", name: "Viết lại câu nhắn: thay thẳng, khôi phục, bảng xem trước khi mất phần cần giữ",
    async run(tab) {
      await withProfile(tab);
      await openAi(tab);
      const SW = `${FEATURE("promptEnhancer")} [data-dock-action="toggle-prompt-enhancer"]`;
      if ((await tab.ev(`${inDock(SW)}?.getAttribute('aria-checked')`)) !== "true") await clickDock(tab, SW);
      const on = Boolean(await tab.until(`window.__agPrism.getState().cfg.promptEnhancer === 'on'`, 20000));
      await closeOverlays(tab);
      await conversation(tab);
      const mounted = Boolean(await tab.until(shownPe("btn"), 20000));
      const label = await tab.ev(`${PE("btn")}?.textContent.trim()`);
      const write = async (text) => {
        await clearComposer(tab);
        await focusComposer(tab);
        await tab.P("Input.insertText", { text });
        await sleep(400);
      };
      const draft = "sửa lỗi trang đăng nhập trong src/login.ts rồi chạy npm test";
      const NORM = `(${EDITOR_TEXT}).replace(/\\s+/g, ' ')`;
      const want = J(ENHANCED.replace(/\s+/g, " "));
      await write(draft);
      await shot(tab, "prompt-enhancer-button", { narrow: true });
      await clickOn(tab, PE("btn"), "nút viết lại");
      // Dòng trạng thái tự ẩn sau 4,5 giây: đọc ngay khi nó hiện.
      const status = await tab.until(`(() => { const t = ${PE("status")}?.textContent; return t || null; })()`, 20000);
      const replaced = Boolean(await tab.until(`${NORM} === ${want}`, 4000));
      await sleep(300);
      await shot(tab, "prompt-enhancer-replaced", { narrow: true });
      // /code: dòng trạng thái và nút Khôi phục nằm gọn trong ô soạn, nút + và tên model vẫn còn đủ chỗ.
      const inCard = () => tab.ev(`(() => { const box = (e) => e.getBoundingClientRect();
        const card = box(document.querySelector('.surface-composer-card'));
        const all = [${PE("status")}, ${PE("restore")}, ${PE("btn")}, ${tid("cs-plus-button")},
          ${tid("model-selector-trigger")}].map(box);
        return { ok: all.every((r) => r.width > 24 && r.left >= card.left && r.right <= card.right && r.top >= card.top
          && r.bottom <= card.bottom), card: [card.left, card.right], all: all.map((r) => [r.left, r.right]) }; })()`);
      const room = tab.side === "code" ? await inCard() : { ok: true };
      const canRestore = await tab.ev(shownPe("restore"));
      await clickOn(tab, PE("restore"), "khôi phục");
      // Ô soạn của replica không phải Lexical, innerText của nó đếm dòng trống hai lần nên Prism tưởng người dùng đã
      // sửa tay và giữ nguyên chữ; ô soạn của Levitate đưa chữ đúng như chủ nhà thật nên khôi phục được.
      const kept = "Bản nháp đã được sửa tay";
      const restored = Boolean(await tab.until(tab.side === "code" ? `(${EDITOR_TEXT}) === ${J(draft)}`
        : `${PE("status")}?.textContent.startsWith(${J(kept)})`, 8000));
      // Cờ --dry-run không có trong bản viết lại: Prism không thay thẳng mà mở bảng xem trước kèm lời nhắc.
      const risky = draft + " --dry-run";
      await write(risky);
      await clickOn(tab, PE("btn"), "nút viết lại");
      const open = Boolean(await tab.until(shownPe("panel"), 20000));
      await sleep(500);
      const panel = await tab.ev(`(() => { const p = ${PE("panel")}; if (!p) return null; const q = (k) =>
        p.querySelector('[data-testid="prism-prompt-enhancer-' + k + '"]'); const r = p.getBoundingClientRect();
        return { title: p.querySelector('h3').textContent, notice: q('notice').textContent,
          text: q('content').textContent === ${J(ENHANCED)}, buttons: ['copy', 'edit', 'retry', 'cancel', 'replace']
            .map((k) => q(k).textContent), width: Math.round(r.width),
          centred: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2 }; })()`);
      await shot(tab, "prompt-enhancer-panel", { narrow: true });
      await clickOn(tab, PE("tab-original"), "thẻ Bản gốc");
      const original = await tab.ev(`${PE("content")}.textContent === ${J(risky)}`);
      await clickOn(tab, PE("tab-enhanced"), "thẻ Bản viết lại");
      await clickOn(tab, PE("replace"), "Thay");
      const applied = Boolean(await tab.until(`!${PE("panel")} && ${NORM} === ${want}`, 8000));
      await clearComposer(tab);
      await openAi(tab);
      await clickDock(tab, SW);
      const off = Boolean(await tab.until(`window.__agPrism.getState().cfg.promptEnhancer === 'off'
        && !${PE("btn")}`, 20000));
      await closeOverlays(tab);
      const same = { on, mounted, label, replaced, status, canRestore, restored, open, panel, original, applied, off };
      return { ok: on && mounted && replaced && room.ok && canRestore && restored && open && panel?.text && panel.notice
        && panel.centred && original && applied && off, same, room };
    } },

  { upstream: "host-settings-bridge", name: "Thẻ đồng bộ hiện suy nghĩ: mở mục Giao diện của chủ nhà, bật tắt được",
    async run(tab) {
      await ready(tab); await closeOverlays(tab);
      await dockTab(tab, "ai");
      const btn = '[data-testid="prism-ai-open-native-appearance"]';
      const offered = Boolean(await tab.until(`!!${inDock(btn)}`, 20000));
      await tab.ev(`${inDock('[data-dock-group="host-thinking-bridge"]')}?.scrollIntoView({ block: 'center' })`);
      await sleep(500);
      await shot(tab, "dock-ai-host-bridge");
      await clickDock(tab, btn);
      const there = Boolean(await tab.until(`!!document.querySelector('[role="dialog"] [data-testid*="appearance" i]')`,
        15000));
      await sleep(1200);
      let moved = true, seen = null;
      if (tab.side === "code") {
        // Chủ nhà của replica không có công tắc này; ở /code Prism đọc và bấm được nó khi hộp thoại đang mở.
        const on = `document.querySelector('[data-testid="show-thinking-toggle"]')?.getAttribute('aria-checked')`;
        // Khóa cài đặt mang tiền tố tài khoản.
        const pref = `JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) =>
          k.endsWith('p:codeThinking')) ?? '') ?? 'null')`;
        seen = [await tab.ev(on), (await dockCall(tab, "host-bridge-toggle-thinking", { nextVal: true }))?.checked,
          await tab.ev(pref)];
        await shot(tab, "host-show-thinking", { narrow: true });
        const off = await dockCall(tab, "host-bridge-toggle-thinking", { nextVal: false });
        seen.push(off?.checked, await tab.ev(pref));
        moved = J(seen) === J(["false", true, true, false, false]);
      }
      await tab.key(...ESC); await sleep(400);
      await closeOverlays(tab);
      // Replica: Dock nuốt luôn lần bấm của Prism nên hộp thoại chưa mở, phải bấm lần nữa; /code mở được ngay.
      return { ok: offered && there === (tab.side === "code") && moved, same: { offered }, there, seen };
    } },

  { upstream: "llm-profiles-service", name: "Xóa hồ sơ, hoàn tác, xóa mọi khóa, tắt mô-đun AI",
    async run(tab) {
      // Hồ sơ mới, chưa gắn với tính năng nào. Xóa hồ sơ đang được dùng thì daemon phát cấu hình mới làm thẻ AI dựng
      // lại trước khi có trả lời, và Dock bỏ luôn thông báo có nút Hoàn tác: ở replica cũng vậy.
      await ready(tab);
      for (const p of await profilesOf(tab)) await dockCall(tab, "llm-delete-profile", { id: p.id });
      await setPrism(tab, "thoughtTranslate", "off");
      await withProfile(tab);
      await openAi(tab);
      const n0 = await tab.ev(`${inDock("*")}.getRootNode().querySelectorAll('.dock-profile-item').length`);
      await clickDock(tab, '[data-dock-action="llm-delete-profile"]');
      const gone = Boolean(await tab.until(`!${ITEM}`, 15000));
      const undo = `[...(${inDock("*")}?.getRootNode().querySelectorAll('button') ?? []),
        ...document.querySelectorAll('button')].find((b) => /^(Hoàn tác|Undo)$/.test(b.textContent.trim()))`;
      const offered = Boolean(await tab.until(`!!(${undo})`, 4000));
      await shot(tab, "dock-ai-undo-delete");
      await clickOn(tab, undo, "Hoàn tác");
      const back = Boolean(await tab.until(`!!${ITEM}`, 15000));
      await dockCall(tab, "ai-clear-keys");
      const keys = (await profilesOf(tab)).map((p) => Boolean(p.hasApiKey));
      await closeOverlays(tab);
      const off = await setModule(tab, "ai", false);
      const cfg = await cfgOf(tab);
      const same = { n0, gone, offered, back, keys, off, features: cfg.features?.ai,
        left: await tab.ev(`!!(${GHOST} || ${PE("btn")} || document.querySelector('.ag-prism-thought-overlay'))`) };
      return { ok: n0 === 1 && gone && offered && back && keys.length === 1 && !keys[0] && off && !same.left, same };
    } },
];

/** Phần của các bộ test upstream không chạy được hay không so được trên trang web, kèm lý do. */
export const AI_NA = [
  { upstream: "llm-profiles-service", why: "mô hình chạy trên máy của người dùng (http://localhost:11434…): trên web,"
    + " daemon chạy ở máy chủ Synchro nên localhost là máy chủ, không phải máy người dùng; Prism báo không kết nối"
    + " được. Máy chủ một người dùng mở cổng bằng SYNCHRO_PRISM_LOCAL_PORTS" },
  { upstream: "v107-beta2-thought-proxy", why: "proxy hệ thống: upstream đọc proxy của máy đang chạy daemon (scutil /"
    + " registry), trên web đó là máy chủ và lệnh đọc bị chặn nên coi như không có proxy; proxy người dùng nhập tay vẫn"
    + " dùng được nếu nằm ngoài mạng nội bộ" },
  { upstream: "machine-translate-fallback", why: "dịch máy gọi dịch vụ dịch công cộng ngoài Internet: lần so này chặn"
    + " mạng ngoài ở cả hai bên nên chỉ chạy bộ test upstream, không có ảnh cặp" },
];
