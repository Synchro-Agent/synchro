// Trạng thái chụp Home Studio (home-studio-panel.js của Prism trên trang chủ phiên mới), dùng chung cho replica gốc và
// /code của Levitate: tổng quan, thẻ Models, thẻ Quotas, chế độ mở rộng, và tài khoản chưa có bản ghi nào.
// Thẻ và nút mở rộng được bấm bằng tọa độ thật của nút Prism vẽ (data-tab, data-ag-hs-expand). Mỗi trạng thái trả số
// liệu Prism đang hiện (data-stat) để so với bản ghi của Synchro trong tests/prism-host/home-studio-*.mjs.
import { sleep } from "./lib.mjs";
import { fixtureScript } from "./home-fixture.mjs";

// Bộ đệm mức dùng Prism giữ trong trình duyệt (home-studio-storage.js) chung cho mọi tab replica cùng nguồn: xóa trước
// khi trang chạy để số trên ảnh chỉ đến từ dịch vụ hội thoại của tab này. IndexedDB mở sau một lần xóa cùng tên luôn
// đợi lần xóa đó xong.
export const CLEAR_USAGE_CACHE = `(() => {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.indexOf('ag-prism:trajRollup') === 0) localStorage.removeItem(k);
    }
    indexedDB.deleteDatabase('ag-prism-usage-v1');
  } catch (e) { console.warn('[prism-ref] không xóa được bộ đệm mức dùng', e); }
})();`;

/** Số liệu Home Studio đang hiện: giá trị từng ô data-stat, thẻ đang chọn, có mở rộng không, còn khung chờ không. */
export const HOME_BRIEF = `(() => {
  const stats = {};
  for (const c of document.querySelectorAll('[data-stat]')) {
    const v = c.querySelector('[class$="stat-value"]');
    const s = c.querySelector('[class$="stat-sub"]');
    stats[c.getAttribute('data-stat')] = { value: (v?.textContent || '').trim(), sub: (s?.textContent || '').trim() };
  }
  const tab = document.querySelector('[data-tab][data-active]');
  const exp = document.querySelector('[data-ag-hs-expand]');
  return { stats, tab: tab?.getAttribute('data-tab') ?? null, expanded: exp?.getAttribute('aria-expanded') ?? null,
    skeleton: !!document.querySelector('[data-stat][data-skeleton]'),
    quotas: [...document.querySelectorAll('[data-quota-kind]')].map((q) => (q.innerText || '').replace(/\\s+/g, ' ')),
    models: [...document.querySelectorAll('.ag-cs-home-model')].map((m) => (m.innerText || '')
      .replace(/\\s+/g, ' ')).filter(Boolean).slice(0, 12) };
})()`;

/** Đợi Home Studio có số (hết khung chờ); với want.sessions, đợi đúng số phiên đó. */
export async function homeReady(tab, want = {}, ms = 120000) {
  const sess = want.sessions == null ? "true" : `(document.querySelector('[data-stat="sessions"] [class$="stat-value"]')
    ?.textContent || '').trim() === ${JSON.stringify(String(want.sessions))}`;
  const ok = await tab.until(`!!document.querySelector('[data-stat]')
    && !document.querySelector('[data-stat][data-skeleton]') && ${sess}`, ms);
  await sleep(1500);
  return Boolean(ok);
}

const at = (tab, sel) => tab.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null;
  e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
async function press(tab, sel, what) {
  const p = await at(tab, sel);
  if (!p) throw new Error("không thấy để bấm: " + what);
  await tab.click(p[0], p[1]);
  await sleep(1200);
  await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1430, y: 890 });
  await sleep(600);
}

/** Cuộn trang chủ /code về đầu thì tiêu đề có nằm trọn trong khung không (null ở replica, chỉ /code có khung này). */
const TITLE_REACHABLE = `(() => {
  const box = document.querySelector('.cs-home-col'), h = box?.querySelector('.cs-greet');
  if (!h) return null;
  box.scrollTop = 0;
  return h.getBoundingClientRect().top >= box.getBoundingClientRect().top; })()`;

/** Bước trên Home Studio đã có số: đổi thẻ hoặc mở rộng. */
export const HOME_STEPS = {
  "home-studio-overview": async () => ({}),
  "home-studio-models": async (tab) => { await press(tab, '[data-tab="models"]', "thẻ Models"); return {}; },
  "home-studio-quotas": async (tab) => {
    await press(tab, '[data-tab="quotas"]', "thẻ Quotas");
    await tab.until(`!!document.querySelector('[data-quota-kind]')`, 30000);
    await sleep(1200);
    return {};
  },
  // Chế độ mở rộng nhớ trong trình duyệt (readExpandedPref): trạng thái sau khi chụp thu gọn lại để các ảnh sau không
  // bắt đầu ở chế độ mở rộng.
  "home-studio-expanded": Object.assign(async (tab) => {
    await press(tab, "[data-ag-hs-expand]", "nút mở rộng Home Studio");
    await sleep(1500);
    return { titleReachable: await tab.ev(TITLE_REACHABLE) };
  }, { after: async (tab) => { await press(tab, "[data-ag-hs-expand]", "nút thu gọn Home Studio"); return {}; } }),
};

/** Script đầu tài liệu cho tab replica: bộ đệm sạch, và (trừ trạng thái trống) dịch vụ hội thoại từ bản chụp. */
export const replicaPreload = (snap) => CLEAR_USAGE_CACHE + (snap ? "\n" + fixtureScript(snap) : "");
