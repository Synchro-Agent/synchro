// Service worker của tiện ích Synchro: giữ hai kết nối tới máy chủ Synchro, một cho web và một cho Synchro Desktop
// (links.js), chạy thao tác trên trình duyệt (control.js),
// trả lời cửa sổ bật lên (popup.js), hiện logo Synchro trên thanh công cụ theo theme và huy hiệu (mất kết nối / Synchro đang điều khiển).
import { SERVER } from "./config.js";
import { createControl } from "./control.js";
import { t } from "./i18n.js";
import { normServer } from "./link.js";
import { createLinks, migrateStore, SLOTS } from "./links.js";

const kv = chrome.storage.local;
let server = SERVER; // địa chỉ gợi ý ở ô ghép nối: lần ghép nối gần nhất, không thì máy chủ mà bản tải về này gắn sẵn

// Tên trình duyệt để người dùng nhận ra trong Synchro (Cài đặt → Khả năng → Trình duyệt của bạn).
function device() {
  const ua = navigator.userAgentData;
  const brands = (ua?.brands ?? []).map((b) => b.brand);
  const browser = navigator.brave ? "Brave" : brands.find((b) => /Edge/.test(b)) ? "Microsoft Edge" : brands.find((b) => /Opera/.test(b)) ? "Opera" : brands.find((b) => /Chrome/.test(b)) ? "Google Chrome" : "Chromium";
  const os = ua?.platform || (/Mac/.test(navigator.userAgent) ? "macOS" : /Win/.test(navigator.userAgent) ? "Windows" : "Linux");
  const version = (ua?.brands ?? []).find((b) => /Chrome|Edge|Chromium/.test(b.brand))?.version ?? "";
  return { name: `${browser} · ${os}`, browser, version, ext: chrome.runtime.getManifest().version };
}

// acting: Synchro đang giữ tab nào đó (kể cả lúc model nghĩ giữa hai thao tác). seen: trạng thái lần báo gần nhất.
let acting = false, seen = "", theme = "light";
function badge() {
  const st = Object.values(links.state()).filter((l) => l.paired);
  // Một trong hai kết nối đang mất là đáng báo, dù kết nối kia vẫn chạy: nơi đó có thể đang ghép với tài khoản khác.
  const lost = st.some((l) => l.state === "offline"), on = st.some((l) => l.state === "online");
  chrome.action.setBadgeText({ text: acting ? "●" : lost ? "!" : "" });
  // Bộ nhận diện v4: không màu nhấn. Đang điều khiển: huy hiệu màu mực (Carbon trên thanh sáng, Ivory trên thanh tối); mất kết nối: Graphite.
  const dark = theme === "dark";
  chrome.action.setBadgeBackgroundColor({ color: acting ? (dark ? "#EEECE5" : "#111210") : dark ? "#5C5D56" : "#85867E" });
  chrome.action.setBadgeTextColor?.({ color: acting && dark ? "#111210" : "#EEECE5" });
  const say = acting ? "acting" : !st.length ? "pair" : lost ? "offline" : on ? "online" : "connecting";
  chrome.action.setTitle({ title: `Synchro · ${t(say)}` });
}

// Logo Synchro trên thanh công cụ theo theme sáng / tối của trình duyệt: mark Carbon trên thanh sáng, mark Ivory trên thanh tối.
// Service worker không đọc được theme, nên tài liệu ẩn theme.html đọc rồi báo về; nhớ lại lựa chọn gần nhất.
const icon = (t) => ({ 16: `icons/toolbar-${t}-16.png`, 24: `icons/toolbar-${t}-24.png`, 32: `icons/toolbar-${t}-32.png` });
function setTheme(dark) {
  const t = dark ? "dark" : "light";
  if (t === theme) return;
  theme = t;
  chrome.action.setIcon({ path: icon(t) }).catch(() => {});
  chrome.storage.local.set({ theme: t });
  badge();
}
async function watchTheme() {
  try {
    if (!chrome.offscreen || (await chrome.offscreen.hasDocument?.())) return;
    await chrome.offscreen.createDocument({ url: "theme.html", reasons: ["MATCH_MEDIA"], justification: "Đổi logo Synchro trên thanh công cụ theo giao diện sáng / tối của trình duyệt." });
  } catch {}
}
watchTheme();

const changed = () => {
  badge();
  // Cửa sổ tiện ích đang đóng thì không có ai nhận: bình thường.
  chrome.runtime.sendMessage({ op: "changed" }).catch(() => {});
};
const control = createControl(chrome, {
  origins: () => [...links.origins(), server],
  notify: (m, slot) => links.send(m, slot),
  account: (slot) => links.account(slot),
  onStatus: (s) => {
    const now = JSON.stringify(Object.values(s.lanes).map((l) => [l.acting, l.paused, l.tab, l.attached.length > 0]));
    if (now === seen) return;
    seen = now;
    acting = s.acting || s.attached.length > 0;
    changed();
  },
  onShared: (ids) => chrome.storage.session.set({ shared: ids }).catch((e) => console.debug("Synchro:", e?.message)),
  save: (v) => chrome.storage.session.set({ ctl: v }).catch((e) => console.debug("Synchro:", e?.message)),
});
const links = createLinks({
  kv, control, device, onState: changed, texts: { revoked: t("revoked"), busy: t("pairing") },
});
kv.get(["theme"]).then((c) => { if (c.theme === "dark") setTheme(true); });

// Service worker vừa chạy (lần đầu, hay Chrome tắt rồi đánh thức): chuyển khóa của bản cũ, lấy lại phạm vi, tab đã chia
// sẻ và việc đang dở, rồi mới kết nối. Mọi sự kiện bên dưới đợi xong đoạn này, để không ai đọc thấy "chưa ghép nối"
// giữa chừng.
const boot = (async () => {
  // Ổ đĩa đầy hay kho lưu lỗi: vẫn chạy tiếp với những gì đọc được, lần khởi động sau thử lại.
  await migrateStore(kv).catch((e) => console.error("Synchro: chưa chuyển được kết nối cũ:", e?.message));
  const c = await kv.get(["server", "scope"]);
  if (c.server) server = c.server;
  if (c.scope) control.setScope(c.scope);
  const s = await chrome.storage.session.get(["shared", "ctl"]).catch(() => ({}));
  for (const id of s.shared ?? []) control.share(id, true);
  // Không đợi: gỡ dải còn sót trên từng tab có thể lâu, kết nối thì cần sớm.
  control.restore(s.ctl).catch((e) => console.debug("Synchro:", e?.message));
  await links.start();
  badge();
})().catch((e) => console.error("Synchro: không khởi động được:", e?.message));

const ALARM = "synchro-link";
const setAlarm = () => chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
chrome.runtime.onStartup.addListener(() => { boot.then(() => links.reconnect()); watchTheme(); });
chrome.runtime.onInstalled.addListener(() => { boot.then(() => links.reconnect()); setAlarm(); });
chrome.alarms.get(ALARM).then((a) => { if (!a || a.periodInMinutes !== 0.5) setAlarm(); });
// Dự phòng: 30 giây kiểm tra một lần, kết nối nào mất thì nối lại (báo thức cũng đánh thức service worker nếu Chrome đã
// tắt nó).
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) boot.then(() => links.reconnect()); });

// Cửa sổ bật lên: { op, slot?, lane? }. Không ghi lane: mọi làn.
async function popup(m) {
  await boot;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  let paired;
  switch (m.op) {
    case "pair": {
      const s = normServer(m.server || server);
      if (!s) return { error: t("badServer") };
      try { paired = await links.pair(s, m.code, m.slot); }
      catch (e) { return { error: e.status === 0 ? t("unreachable") : e.message }; }
      server = s;
      await kv.set({ server: s });
      break;
    }
    case "unpair": if (SLOTS.includes(m.slot)) await links.forget(m.slot); break;
    case "scope":
      control.setScope(m.scope);
      await kv.set({ scope: control.scope() });
      links.broadcast({ t: "status", scope: control.scope() });
      break;
    // Tab đang hiện trong cửa sổ tiện ích, không phải tab đang mở lúc này: Synchro có thể vừa chuyển tab.
    case "share": if (m.tab ?? tab?.id) await control.share(m.tab ?? tab.id, !!m.on); break;
    case "stop": await control.stop("user", m.lane); break;
    case "pause": control.pause(true, m.lane); break;
    case "resume": control.pause(false, m.lane); break;
    case "reconnect": links.reconnect(m.slot); break;
  }
  const st = control.status();
  // live: lượt còn mở (đang giữ tab), kể cả lúc model nghĩ giữa hai thao tác. Kèm tab mỗi làn đang làm, để cửa sổ tiện
  // ích ghi "Đang làm trên: …".
  const lanes = Object.fromEntries(await Promise.all(Object.entries(st.lanes).map(async ([id, l]) => {
    const live = l.acting || l.attached.length > 0;
    const at = (live || l.paused) && Number(l.tab) ? await chrome.tabs.get(Number(l.tab)).catch(() => null) : null;
    return [id, { live, paused: l.paused, actTab: at ? { title: at.title, url: at.url } : null }];
  })));
  return {
    links: links.state(), lanes, server, scope: control.scope(), pairedSlot: paired?.slot ?? null,
    tab: tab ? {
      id: tab.id, title: tab.title, url: tab.url, shared: control.isShared(tab.id), by: control.openedBy(tab.id),
    } : null,
  };
}
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.op === "theme") { setTheme(!!m.dark); return false; }
  if (m?.op === "changed") return false;
  popup(m).then(reply, (e) => reply({ error: String(e?.message ?? e) }));
  return true;
});
