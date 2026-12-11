// Trạng thái chụp theo tên cho hai trang: replica gốc của upstream (workbench/replica.html, cổng 3390) và /code của
// Levitate. Mỗi trạng thái là một hàm (tab, ctx) đưa trang tới đúng trạng thái đó bằng thao tác người dùng (bấm, phím);
// chỉ gọi API của Prism khi không có đường bấm tương đương, và khi đó ghi lại trong kết quả. Tên trạng thái dùng chung
// cho ảnh -goc và -levitate.
//
// Replica luôn mở với ?prism=1: nút "Prism 实时注入" của chính replica được bật (replica tự nạp /api/prism-inject.js
// với cfg mẫu của nó: zh-CN, motion ultra). Mỗi trạng thái mở một tab MỚI: daemon chỉ gắn vào tab mới ở lần quét kế
// tiếp, sau khi replica đã tự tiêm, nên payload của Antigravity với config.json của bản cài mới giao sau cùng và thắng
// (cùng cách Prism gắn vào một cửa sổ Antigravity đang mở). Nếu điều hướng trong tab cũ thì script đầu trang của daemon
// chạy trước và cfg mẫu của replica thắng. Ảnh chỉ chụp khi trang đã mang cfg của bộ tiêm thật (ctx.injectedCfg) và đã
// có Dock, để replica và Levitate được so trên cùng một cấu hình.
import { sleep, waitFor } from "./lib.mjs";

export const PRISM_READY = `!!(window.__agPrism || window.__agClaudeStyle)
  && document.documentElement.getAttribute('data-ag-cs-style') === '1'`;

const api = "(window.__agPrism || window.__agClaudeStyle)";
/** Tóm tắt trạng thái Prism trên trang để ghi kèm mỗi ảnh. */
export const PRISM_BRIEF = `(() => { const s = ${api}?.getState?.(); const c = (s && s.cfg) || {};
  return { attached: !!s, language: c.language, motionLevel: c.motionLevel, palette: c.palette,
    theme: document.documentElement.getAttribute('data-ag-cs-theme'),
    dock: !!window.__agPrismDock, dockOpen: !!window.__agPrismDock?.getState?.()?.open,
    settingsPanel: !!window.__agPrismSettingsPanel, homeStudio: !!window.__agPrismHomeStudioPanel }; })()`;

/** Tâm của phần tử đầu tiên khớp biểu thức JS (trả [x, y] hoặc null). */
export const centerOf = (tab, expr) => tab.ev(`(() => { const e = ${expr}; if (!e) return null;
  e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);

export async function clickExpr(tab, expr, what = expr) {
  const at = await centerOf(tab, expr);
  if (!at) throw new Error("không thấy để bấm: " + what);
  await tab.click(at[0], at[1]);
}

/** Đợi bộ tiêm thật giao xong: Dock có mặt và cfg trong trang trùng config.json của bộ tiêm (ngôn ngữ). */
export async function awaitInjector(tab, ctx, ms = 45000) {
  const want = JSON.stringify(ctx.injectedCfg?.language ?? "");
  return Boolean(await tab.until(`!!window.__agPrismDock && ${api}?.getState?.()?.cfg?.language === ${want}`, ms));
}

/** Đợi Prism gắn xong rồi đợi DOM đứng yên (MutationObserver đếm số thay đổi trong 600 ms). */
export async function settlePrism(tab, ms = 30000) {
  const ok = await tab.until(PRISM_READY, ms);
  await waitFor(() => tab.ev(`new Promise((ok) => { let n = 0;
    const mo = new MutationObserver((l) => { n += l.length; });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    setTimeout(() => { mo.disconnect(); ok(n < 8); }, 600); })`), 10000, { every: 50 });
  return Boolean(ok);
}

// Dock (Ch20) do daemon giao. Mở bằng phím của dock-shell.js (Alt+Shift+P); thẻ Appearance chọn bằng switchTab chỉ khi
// Dock mở ở thẻ khác (dock-shell nhớ thẻ cuối), vì bấm vào shadow root kín không làm được qua tọa độ ổn định.
async function openDockAppearance(tab) {
  const have = await tab.until("!!window.__agPrismDock", 20000);
  if (!have) return { dock: false, why: "bộ tiêm không giao Prism Dock (Ch20) trên trang này" };
  await tab.ev("document.activeElement?.blur?.()");
  await tab.key("P", "KeyP", 80, 1 | 8);
  const open = await tab.until("!!window.__agPrismDock.getState().open", 5000);
  let how = "phím Alt+Shift+P";
  const tabNow = await tab.ev("window.__agPrismDock.getState().activeTab || window.__agPrismDock.getState().tab || ''");
  if (open && tabNow !== "appearance") {
    await tab.ev("window.__agPrismDock.switchTab('appearance')");
    how += ` + switchTab('appearance') (đang ở '${tabNow}')`;
  }
  await sleep(1500);
  return { dock: true, open: Boolean(open), how };
}

// Trung tâm cài đặt của settings-panel.js gập sẵn (nhớ trạng thái trong localStorage); mở bằng cách bấm đầu mục gập.
async function unfold(tab) {
  const head = `document.querySelector('.ag-cs-settings-fold-head')`;
  if (!(await tab.ev(`!!${head}`))) return "không có trung tâm cài đặt của Prism trong hộp thoại";
  if (await tab.ev(`${head}.getAttribute('aria-expanded') !== 'true'`)) await clickExpr(tab, head, "đầu mục gập Prism");
  await sleep(1800);
  return await tab.ev(`${head}.getAttribute('aria-expanded')`);
}

// ── Replica gốc (workbench/replica.html) ─────────────────────────────────────────────────────────────────────────
const RB = "http://127.0.0.1:3390/";
// ctx.replicaTab(url) do bộ chạy cấp: tab mới đã mở url; bộ chạy chụp ctx.tab rồi đóng nó.
const replicaGo = async (ctx, qs) => {
  const tab = (ctx.tab = await ctx.replicaTab(RB + qs));
  await tab.P("Page.bringToFront");
  const prism = await settlePrism(tab);
  const injector = await awaitInjector(tab, ctx);
  await settlePrism(tab);
  return { prism, injectorCfg: injector };
};
async function openReplicaSettings(ctx) {
  const go = await replicaGo(ctx, "?prism=1");
  const tab = ctx.tab;
  await clickExpr(tab, `[...document.querySelectorAll('#ag-sidebar-pane button')]
    .find((b) => b.textContent.trim() === 'Settings')`, "nút Settings ở thanh bên");
  const shown = await tab.until("!document.getElementById('ag-settings-scrim')?.hidden", 5000);
  // settings-panel.js tự gắn vào hộp thoại (mốc h2 "外观"); đợi khối của nó xuất hiện trong hộp thoại.
  const mounted = await tab.until(`!!document.querySelector('#ag-settings-scrim [class*="ag-cs-"]')`, 20000);
  await sleep(1200);
  return { ...go, dialog: Boolean(shown), settingsPanelInDialog: Boolean(mounted) };
}

export const REPLICA = {
  "home-dark": (ctx) => replicaGo(ctx, "?view=home&prism=1"),
  "home-light": (ctx) => replicaGo(ctx, "?view=home&theme=light&prism=1"),
  // Nền sáng / tối của chủ nhà (class trên <body>), Prism ở themeOverride "auto" theo chủ nhà.
  "host-dark": (ctx) => replicaGo(ctx, "?view=home&prism=1"),
  "host-light": (ctx) => replicaGo(ctx, "?view=home&theme=light&prism=1"),
  // Bố cục điện thoại: ảnh -mobile (390x844) của trạng thái này là ảnh so; ảnh 1440x900 đi kèm như mọi trạng thái.
  "mobile-layout": (ctx) => replicaGo(ctx, "?view=home&prism=1"),
  "conversation-dark": (ctx) => replicaGo(ctx, "?prism=1"),
  // Hộp thoại Cài đặt vừa mở (trung tâm cài đặt của settings-panel.js gập như mặc định), rồi sau khi mở mục gập.
  "settings-dialog-open": (ctx) => openReplicaSettings(ctx),
  "settings-dialog-appearance": async (ctx) => ({ ...(await openReplicaSettings(ctx)),
    unfolded: await unfold(ctx.tab) }),
  "dock-open-appearance": async (ctx) => ({ ...(await replicaGo(ctx, "?prism=1")),
    ...(await openDockAppearance(ctx.tab)) }),
};

// ── /code của Levitate ───────────────────────────────────────────────────────────────────────────────────────────
const codeEditor = `document.querySelector('[data-testid="cs-editor"]')`;
const levitateGo = async (tab, ctx, theme, url = ctx.base + "/code") => {
  await tab.P("Page.bringToFront");
  await tab.P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
  await tab.navigate(url, `!!${codeEditor}`, 180000);
  // Nền chủ nhà theo cài đặt giao diện của Synchro (khóa "theme"), như người dùng chọn ở hộp thoại Cài đặt; đổi thì mở
  // lại trang để Prism khởi động trên đúng nền.
  if ((await tab.ev(`localStorage.getItem('theme')`)) !== theme) {
    await tab.ev(`localStorage.setItem('theme', ${JSON.stringify(theme)})`);
    await tab.navigate(url, `!!${codeEditor}`, 180000);
  }
  const prism = await settlePrism(tab);
  const injector = await awaitInjector(tab, ctx);
  await settlePrism(tab);
  return { prism, injectorCfg: injector };
};
async function openLevitateSettings(tab, ctx) {
  const go = await levitateGo(tab, ctx, "dark");
  await clickExpr(tab, `document.querySelector('[data-testid="settings-button"]')`, "settings-button");
  await sleep(2000);
  return {
    ...go,
    dialog: await tab.ev(`!!document.querySelector('[role="dialog"]')`),
    settingsPanelInDialog: await tab.ev(`!!document.querySelector('[role="dialog"] [class*="ag-cs-"]')`),
  };
}

export const LEVITATE = {
  "home-dark": (tab, ctx) => levitateGo(tab, ctx, "dark"),
  "home-light": (tab, ctx) => levitateGo(tab, ctx, "light"),
  "host-dark": (tab, ctx) => levitateGo(tab, ctx, "dark"),
  "host-light": (tab, ctx) => levitateGo(tab, ctx, "light"),
  "mobile-layout": (tab, ctx) => levitateGo(tab, ctx, "dark"),
  "conversation-dark": async (tab, ctx) => {
    if (ctx.convUrl) return levitateGo(tab, ctx, "dark", ctx.convUrl);
    const go = await levitateGo(tab, ctx, "dark");
    await clickExpr(tab, codeEditor, "ô soạn");
    await tab.P("Input.insertText", { text: "Viết hàm greet bằng TypeScript" });
    await sleep(250);
    await tab.key("Enter", "Enter", 13);
    const started = await tab.until(`!!document.querySelector('[data-testid="input-cancel-button"]')`, 30000);
    const done = await tab.until(`!document.querySelector('[data-testid="input-cancel-button"]')
      && !!document.querySelector('[data-testid="send-button"]')`, 180000);
    ctx.convUrl = await tab.ev("location.href");
    await settlePrism(tab);
    return { ...go, turnStarted: Boolean(started), turnDone: Boolean(done), url: ctx.convUrl };
  },
  "settings-dialog-open": (tab, ctx) => openLevitateSettings(tab, ctx),
  "settings-dialog-appearance": async (tab, ctx) => ({ ...(await openLevitateSettings(tab, ctx)),
    unfolded: await unfold(tab) }),
  "dock-open-appearance": async (tab, ctx) => ({ ...(await levitateGo(tab, ctx, "dark")),
    ...(await openDockAppearance(tab)) }),
};
