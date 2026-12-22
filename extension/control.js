// Lõi điều khiển của tiện ích Synchro: chạy thao tác browser_* trên Chrome / Edge / Brave của người dùng bằng chrome.debugger,
// dùng đúng mã thao tác của trình duyệt Synchro (act.js = workspace/browser-act.mjs). Dùng chung cho tiện ích thật (background.js)
// và tiện ích giả lập khi chạy dev:mock (tools/mock-extension.mjs, với lớp giả chrome.* trên Chrome thật).
// - Làn (lane): đoạn chat ở web, đoạn chat ở Synchro Desktop, và Autopilot (task) làm song song, mỗi làn một tab đang
//   dùng, một nhóm tab, một trạng thái Dừng / Tạm dừng. Tab làn này đang giữ thì làn kia không thấy và không đụng tới.
//   Một làn cho mỗi nơi dùng chứ không phải mỗi kết nối: Desktop đi nhờ kết nối của web vẫn làm trên tab riêng của
//   Desktop.
// - Phạm vi: "all" (mặc định, toàn quyền: mọi tab) hoặc "group" (chỉ nhóm tab "Synchro" mà Synchro tự mở và tab người dùng chia sẻ).
//   Không bao giờ điều khiển tab của chính Synchro (trang chat) và trang hệ thống của trình duyệt.
// - Tab Synchro mở nằm trong nhóm tab "Synchro"; mở trang mới thì dùng tab riêng, không đè lên tab người dùng đang xem.
// - Khi điều khiển: dải "Synchro đang điều khiển tab này" + nút Dừng trong trang; Dừng (trong trang, trong cửa sổ tiện ích, hoặc nút Hủy
//   trên thanh gỡ lỗi của Chrome) hủy thao tác đang chạy và mọi thao tác còn lại của lượt đó.
// - Hết lượt (máy chủ gửi release) hoặc rảnh 2 phút: gỡ dải điều khiển và ngắt chrome.debugger (thanh "đang gỡ lỗi" của Chrome biến mất).
// - Làm được khi cửa sổ Chrome ở nền hay thu nhỏ: không chuyển tab, không kéo cửa sổ lên trước (act.js giữ trang "đang hiện" khi cần).
// - Service worker bị Chrome tắt giữa chừng: o.save giữ tab đang làm, tab của Synchro (chrome.storage.session); lần chạy sau restore()
//   lấy lại và gỡ dải điều khiển còn sót.
import { BrowserError, createActor } from "./act.js";
import { overlayScript } from "./overlay.js";
import { strings } from "./i18n.js";

const STOPPED = 499;
const BY_USER = "Người dùng đã bấm Dừng trong Chrome.";
const IDLE_MS = 120_000;
// Người dùng bấm Tạm dừng: thao tác kế tiếp chờ tối đa chừng này rồi báo máy chủ "đang tạm dừng" (máy chủ hỏi lại, tối đa 15 phút),
// để không chạm giới hạn chờ 85 giây của mỗi thao tác.
const HOLD_MS = 60_000;
const LANES = ["web", "desktop", "task"];
const NAME = { web: "Web", desktop: "Desktop", task: "Autopilot" };
const groupOf = (id) => `Synchro · ${NAME[id]}`;
// Nhóm "Synchro" không ghi làn: tab người dùng chia sẻ, và tab do bản tiện ích trước mở. Làn nào cũng dùng được.
const GROUP = "Synchro";
// Tab đang do làn khác (hay công cụ gỡ lỗi khác) giữ. Khác 409 "chưa kết nối": máy chủ báo nguyên lời này cho model.
const HELD = 423;
// Trang không gắn chrome.debugger được (trang hệ thống, cửa hàng tiện ích).
const RESTRICTED = /^(chrome|edge|brave|opera|vivaldi|about|chrome-extension|moz-extension|devtools|view-source|chrome-search|chrome-untrusted):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|microsoftedge\.microsoft\.com\/addons)/i;
const BLANK = /^(about:blank|chrome:\/\/newtab|chrome:\/\/new-tab-page|edge:\/\/newtab|brave:\/\/newtab|chrome-search:\/\/local-ntp)/i;
// Trang KHÔNG BAO GIỜ điều khiển (dù ở phạm vi "all"): trình quản lý mật khẩu và ngân hàng / thanh toán — nơi nhạy cảm nhất, tránh thao
// tác nhầm hay rò rỉ. Danh sách best-effort theo host (không thể liệt kê mọi ngân hàng); người dùng vẫn tự thao tác được, chỉ Synchro không.
const SENSITIVE_HOST = /(^|\.)(1password\.com|lastpass\.com|bitwarden\.com|dashlane\.com|keepersecurity\.com|nordpass\.com|roboform\.com|enpass\.io|protonpass\.com|paypal\.com|coinbase\.com|binance\.com|chase\.com|bankofamerica\.com|wellsfargo\.com|citibank\.com|hsbc\.com|barclays\.co\.uk|vietcombank\.com\.vn|techcombank\.com\.vn|bidv\.com\.vn|vietinbank\.vn)$/i;
const isLocalHost = (host) => /^(localhost|127\.0\.0\.1|\[?::1\]?|::1)$/i.test(host) || /\.localhost$/i.test(host);
// Lý do từ chối một tab, hoặc "" nếu được phép: trang nhạy cảm, hay trang không mã hóa (http) không phải localhost.
function blockedReason(url) {
  let u; try { u = new URL(url); } catch { return ""; }
  const host = (u.hostname || "").toLowerCase();
  if ((u.protocol === "http:") && !isLocalHost(host)) return "http";
  if (SENSITIVE_HOST.test(host)) return "sensitive";
  return "";
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Tệp đã tải về đọc lại được cho model (browser_downloads op "read").
const MAX_READ = 15 * 1024 * 1024;
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
// Tên quyền của Synchro → chrome.contentSettings.
const SETTING = { notifications: "notifications", geolocation: "location", camera: "camera", microphone: "microphone", clipboard: "clipboard" };
const withTimeout = (p, ms, msg) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(msg)), ms); p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); }); });

export function createControl(chrome, o = {}) {
  // Địa chỉ Synchro của mọi kết nối (web và desktop có thể ghép với hai máy chủ khác nhau).
  const selves = () => (o.origins?.() ?? [o.server?.()]).filter(Boolean).flatMap((u) => {
    // Địa chỉ hỏng trong bộ nhớ thì không so được với tab nào: bỏ qua, các địa chỉ còn lại vẫn được giữ.
    try { return [new URL(u).origin]; } catch { return []; }
  });
  // Mặc định an toàn: "group" (chỉ tab Synchro tự mở + tab người dùng chia sẻ). Toàn quyền "all" phải do người dùng chọn rõ.
  let scope = o.scope === "all" ? "all" : "group";
  const shared = new Set(o.shared ?? []); // tab người dùng chia sẻ (phạm vi "group")
  const sessions = new Map(); // tabId -> phiên chrome.debugger (kèm lane: làn đang giữ tab)
  const claims = new Map(); // tabId -> { lane, p }: đang gắn chrome.debugger, chưa xong

  // ---------------------------------------------------------------- làn
  const lanes = new Map();
  function lane(id) {
    const k = LANES.includes(id) ? id : "web";
    if (!lanes.has(k)) {
      lanes.set(k, {
        id: k, S: { tab: "", viewers: new Set() },
        mine: new Set(), // tab Synchro tự mở cho làn này
        hint: "", idleT: 0, at: 0, busyAt: 0, lastTurn: "",
        via: "", // kết nối đã giao lệnh gần nhất: trạng thái của làn gửi về đúng kết nối đó
        halts: new Map(), haltAt: 0, // lượt đã bị bấm Dừng -> lúc bấm
        running: new Set(), // { no, turn } của các thao tác đang chạy (hai đoạn chat cùng nơi dùng chung một làn)
        paused: false, waiters: [], // Tạm dừng: các thao tác đang chờ người dùng bấm Tiếp tục
      });
    }
    return lanes.get(k);
  }
  const pickLanes = (id) => (id ? [lane(id)] : [...lanes.values()]);
  const tell = (L, m) => o.notify?.({ ...m, s: L.id }, L.via || (L.id === "task" ? "" : L.id));
  const held = (id) => new BrowserError(HELD, `Tab này đang được Synchro ${NAME[id]} dùng. Mở tab khác hoặc chờ xong.`);

  // ---------------------------------------------------------------- phiên chrome.debugger theo tab (giống lớp CDP của browser-core)
  // Sự kiện của phiên con (khung con khác nguồn) kèm src.sessionId.
  chrome.debugger.onEvent.addListener((src, method, params) => { const s = sessions.get(src.tabId); if (s) s.emit(method, params ?? {}, src.sessionId); });
  chrome.debugger.onDetach.addListener((src, reason) => {
    const s = sessions.get(src.tabId);
    if (!s) return;
    sessions.delete(src.tabId);
    s.closed = true; s.emit("close");
    // Người dùng bấm "Hủy" trên thanh "… đang gỡ lỗi trình duyệt này": coi như bấm Dừng.
    // Chrome gỡ tiện ích khỏi MỌI tab một lúc, không chỉ tab này: mọi làn đang giữ tab đều mất phiên, nên đều dừng.
    if (reason !== "canceled_by_user") return;
    for (const id of new Set([s.lane, ...[...sessions.values()].map((x) => x.lane)])) stop("user", id);
  });
  // Phông chữ của tiện ích (Be Vietnam Pro Medium, fonts/, chép khi đóng gói) gửi kèm dải điều khiển dạng base64: trang nạp bằng FontFace từ dữ liệu.
  // Không đọc được (vd. tiện ích giả lập không có chrome.runtime.getURL) thì dải dùng phông hệ thống, không bao giờ làm hỏng việc gắn vào tab.
  let fontP = null;
  const overlayFont = () => fontP ??= (async () => {
    try {
      const r = await fetch(chrome.runtime.getURL("fonts/BeVietnamPro-Medium.woff2"));
      if (!r.ok) return "";
      const u = new Uint8Array(await r.arrayBuffer()); let bin = "";
      for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(bin);
    } catch { return ""; }
  })();
  function session(tabId, laneId) {
    const subs = new Map();
    const raw = (method, params = {}, timeout = 20_000, sessionId) => withTimeout(chrome.debugger.sendCommand(sessionId ? { tabId, sessionId } : { tabId }, method, params), timeout, `${method}: quá thời gian`);
    const s = {
      tabId, lane: laneId, closed: false,
      emit(ev, p, sid) { for (const f of subs.get(ev) ?? []) { try { f(p, sid); } catch {} } },
      on(ev, f) { if (!subs.has(ev)) subs.set(ev, []); subs.get(ev).push(f); return () => subs.set(ev, (subs.get(ev) ?? []).filter((x) => x !== f)); },
      once(ev, ms) { return new Promise((res) => { const off = s.on(ev, (p) => { off(); clearTimeout(t); res(p); }); const t = setTimeout(() => { off(); res(null); }, ms); }); },
      async send(method, params = {}, timeout = 20_000, sid) {
        if (s.closed) throw new Error("Tab đã đóng hoặc Synchro đã thôi điều khiển tab này.");
        // Ngay trước cú bấm của Synchro: dải điều khiển tạm không nhận chuột (cú bấm không trúng nút Dừng). Không vẽ gì ở chỗ bấm (thao tác vô hình).
        if (method === "Input.dispatchMouseEvent" && (params.type === "mousePressed" || params.type === "mouseWheel")) await raw("Runtime.evaluate", { expression: "window.__synOverlay && window.__synOverlay.guard()" }, 3000).catch(() => {});
        return raw(method, params, timeout, sid);
      },
      close() {},
    };
    return s;
  }
  // Hai làn cùng nhắm một tab: giữ chỗ ngay ở đây, trước mọi lần chờ, nếu không cả hai cùng qua bước kiểm tra rồi cùng
  // gắn.
  function attach(L, tab) {
    const have = sessions.get(tab.id), claim = claims.get(tab.id);
    if (claim) { if (claim.lane !== L.id) throw held(claim.lane); return claim.p; }
    if (have && !have.closed) { if (have.lane !== L.id) throw held(have.lane); return have; }
    const c = { lane: L.id, p: null };
    claims.set(tab.id, c);
    c.p = attachNow(L, tab).finally(() => { if (claims.get(tab.id) === c) claims.delete(tab.id); });
    return c.p;
  }
  async function attachNow(L, tab) {
    if (BLANK.test(tab.url || tab.pendingUrl || "") && !/^about:blank/i.test(tab.url || "")) {
      // Trang tab mới của trình duyệt là trang hệ thống: đổi sang trang trống rồi mới gắn được.
      await chrome.tabs.update(tab.id, { url: "about:blank" });
      for (let i = 0; i < 20; i++) { await sleep(100); const t = await chrome.tabs.get(tab.id).catch(() => null); if (t && /^about:blank/.test(t.url || "")) break; }
    } else if (RESTRICTED.test(tab.url || "") && !/^about:/i.test(tab.url || "")) {
      throw new BrowserError(400, `Tab "${tab.title || tab.url}" là trang hệ thống của trình duyệt (${String(tab.url).split("?")[0]}), Synchro không thao tác được. Mở trang web khác (browser_navigate) hoặc chọn tab khác.`);
    }
    const bad = blockedReason(tab.url || tab.pendingUrl || "");
    if (bad === "sensitive") throw new BrowserError(400, `Tab "${tab.title || tab.url}" là trang nhạy cảm (ngân hàng / trình quản lý mật khẩu); Synchro không điều khiển để bảo vệ bạn. Hãy tự thao tác tại đó.`);
    if (bad === "http") throw new BrowserError(400, `Tab "${tab.title || tab.url}" dùng kết nối không mã hóa (http); Synchro chỉ điều khiển trang https (trừ localhost). Mở phiên bản https của trang.`);
    try { await chrome.debugger.attach({ tabId: tab.id }, "1.3"); }
    catch (e) {
      const m = String(e?.message ?? e);
      // "already attached" thường là phiên của chính tiện ích còn lại từ trước khi service worker khởi động lại: dùng
      // tiếp.
      if (!/already attached/i.test(m)) throw new BrowserError(HELD,
        `Không điều khiển được tab này: ${m}. Có thể một tiện ích khác đang gỡ lỗi tab; đóng công cụ đó rồi thử lại.`);
    }
    const s = session(tab.id, L.id);
    sessions.set(tab.id, s);
    save();
    // Bấm Dừng đúng lúc đang gắn: lần gỡ của stop() chưa thấy tab này, gỡ ngay ở đây.
    if (L.S.halt) { await detachAll(L); throw new BrowserError(STOPPED, L.S.halt); }
    // Chrome tiết kiệm bộ nhớ không được bỏ tab Synchro đang làm (trang tải lại, mất việc đang dở).
    chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {});
    await A.prepare(L.id, s);
    // Dải điều khiển trong trang (cả các trang mở sau trong tab này) và nút Dừng.
    const src = overlayScript(strings(), await overlayFont(), L.id);
    await s.send("Runtime.addBinding", { name: "__synchroStop" }).catch(() => {});
    // Nút trên dải: "pause" / "resume" (Tạm dừng / Tiếp tục), còn lại là Dừng.
    s.on("Runtime.bindingCalled", (p) => {
      if (p.name !== "__synchroStop") return;
      if (p.payload === "pause") pause(true, L.id);
      else if (p.payload === "resume") pause(false, L.id);
      else stop("user", L.id);
    });
    await s.send("Page.addScriptToEvaluateOnNewDocument", { source: src }).catch(() => {});
    await s.send("Runtime.evaluate", { expression: src }).catch(() => {});
    if (L.paused) await s.send("Runtime.evaluate",
      { expression: "window.__synOverlay && window.__synOverlay.paused(true)" }).catch(() => {});
    return s;
  }
  async function detachAll(L) {
    for (const [tabId, s] of [...sessions]) {
      if (s.lane !== L.id) continue;
      sessions.delete(tabId);
      s.closed = true;
      await chrome.debugger.sendCommand({ tabId }, "Runtime.evaluate", { expression: "window.__synOverlay && window.__synOverlay.remove()" }).catch(() => {});
      await chrome.debugger.detach({ tabId }).catch(() => {});
    }
  }

  // ---------------------------------------------------------------- tab trong phạm vi
  const isSelf = (url) => { try { return selves().includes(new URL(url).origin); } catch { return false; } };
  // Làn ghi trên nhóm tab: id của làn, "any" với nhóm "Synchro" chung, "" khi tab không nằm trong nhóm của Synchro.
  async function groupLane(tab) {
    if (tab.groupId == null || tab.groupId < 0 || !chrome.tabGroups) return "";
    const g = await chrome.tabGroups.get(tab.groupId).catch(() => null);
    if (!g?.title) return "";
    return g.title === GROUP ? "any" : LANES.find((id) => groupOf(id) === g.title) ?? "";
  }
  // Làn đang giữ tab, hoặc "": đang điều khiển, đang gắn, hay tab làn đó tự mở. Tab người dùng chia sẻ không của riêng
  // làn nào:
  // làn nào gắn vào trước thì giữ tới khi xong việc.
  function holder(tabId) {
    const s = sessions.get(tabId);
    if (s && !s.closed) return s.lane;
    const c = claims.get(tabId);
    if (c) return c.lane;
    for (const L of lanes.values()) if (L.mine.has(tabId)) return L.id;
    return "";
  }
  // Làn còn đang dở việc: có thao tác đang chạy, đang giữ tab, hay lượt chưa hết và mới làm trong hai phút qua.
  const busy = (id) => {
    const L = lanes.get(id);
    return !!L && (L.running.size > 0 || Date.now() - L.busyAt < IDLE_MS ||
      [...sessions.values()].some((s) => s.lane === id));
  };
  // Làn khác đang giữ tab này, hoặc "". Phạm vi "all" là mọi tab: tab làn kia mở mà lượt đã xong thì dùng được, nếu
  // không người dùng đang xem trang Desktop mở, hỏi "tóm tắt trang này" ở web lại không thấy. Phạm vi "group" thì mỗi
  // làn chỉ tab của mình.
  async function heldBy(L, tab) {
    const h = holder(tab.id) || (await groupLane(tab));
    if (!h || h === "any" || h === L.id) return "";
    return scope === "all" && !busy(h) ? "" : h;
  }
  async function allowed(L, tab) {
    if (!tab || isSelf(tab.url || tab.pendingUrl || "")) return false;
    // Trang nhạy cảm / không mã hóa: không bao giờ điều khiển, kể cả khi người dùng tự chia sẻ tab hay đang ở phạm vi "all".
    if (blockedReason(tab.url || tab.pendingUrl || "")) return false;
    if (await heldBy(L, tab)) return false;
    if (scope === "all" || L.mine.has(tab.id) || shared.has(tab.id)) return true;
    return !!(await groupLane(tab));
  }
  async function tabs(L) {
    const all = await chrome.tabs.query({});
    const out = [];
    for (const t of all) if (await allowed(L, t)) out.push(t);
    return out;
  }
  async function group(tabId, title) {
    if (!chrome.tabGroups || !chrome.tabs.group) return;
    try {
      const tab = await chrome.tabs.get(tabId);
      const [g] = await chrome.tabGroups.query({ windowId: tab.windowId, title });
      if (g) { await chrome.tabs.group({ groupId: g.id, tabIds: [tabId] }); return; }
      const id = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
      await chrome.tabGroups.update(id, { title, color: "orange" });
    } catch (e) {
      // Tab vừa đóng, hay người dùng đang kéo tab: nhóm chỉ để nhìn, việc điều khiển không phụ thuộc vào nó.
      console.debug("Synchro: không xếp được tab vào nhóm", e?.message);
    }
  }
  async function windowFor(L) {
    const cur = Number(L.S.tab) ? await chrome.tabs.get(Number(L.S.tab)).catch(() => null) : null;
    if (cur) return cur.windowId;
    const w = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
    return w?.id;
  }
  async function newTab(L, url) {
    const windowId = await windowFor(L);
    let tab;
    if (windowId != null) tab = await chrome.tabs.create({ url: url || "about:blank", active: true, windowId });
    // Chưa có cửa sổ nào: mở cửa sổ mới nhưng không giành focus của người dùng (họ đang làm việc ở ứng dụng khác).
    else { const w = await chrome.windows.create({ url: url || "about:blank", focused: false }); tab = w.tabs?.[0] ?? (await chrome.tabs.query({ windowId: w.id }))[0]; }
    L.mine.add(tab.id);
    save();
    await group(tab.id, groupOf(L.id));
    return tab;
  }
  // Tab đang dùng khi chưa chọn: mở trang mới → tab riêng của Synchro; đọc / chụp / bấm… → tab người dùng đang xem (toàn quyền),
  // hoặc tab Synchro / tab được chia sẻ gần nhất (phạm vi "group").
  async function pick(L) {
    const list = await tabs(L);
    if (L.hint !== "navigate") {
      if (scope === "all") {
        const w = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
        const act = list.find((t) => t.active && (w ? t.windowId === w.id : true) && !RESTRICTED.test(t.url || "") );
        if (act) return act;
      }
      const own = list.filter((t) => !RESTRICTED.test(t.url || "") || BLANK.test(t.url || "")).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
      if (own && scope === "group") return own;
    }
    const reuse = list.find((t) => L.mine.has(t.id));
    if (reuse) return reuse;
    return newTab(L, "about:blank");
  }

  // ---------------------------------------------------------------- thao tác (act.js), trạng thái gửi về Synchro
  const label = (ev) => String(ev.label ?? "").replace(/^https?:\/\//, "").slice(0, 80);
  // Tham số đầu của mọi hàm dưới đây là id của làn (act.js gọi là "người dùng").
  const A = createActor({
    state: (u) => lane(u).S,
    emit: (u, ev) => {
      const L = lane(u);
      if (ev.t !== "agent") return;
      if (ev.kind === "start" || ev.kind === "idle") { report(L); return; }
      const s = sessions.get(Number(L.S.tab));
      if (s && ev.label) s.send("Runtime.evaluate", { expression: `window.__synOverlay && window.__synOverlay.set(${JSON.stringify(label(ev))})` }, 3000).catch(() => {});
      tell(L, { t: "act", kind: ev.kind, label: String(ev.label ?? "").slice(0, 200) });
    },
    pages: async (u) => (await tabs(lane(u))).map((t) =>
      ({ id: String(t.id), title: t.title ?? "", url: t.url || t.pendingUrl || "" })),
    newTab: async (u, url) => String((await newTab(lane(u), url)).id),
    closeTab: (_u, id) => chrome.tabs.remove(Number(id)),
    activate: (_u, id) => chrome.tabs.update(Number(id), { active: true }).then(() => {}),
    switched: (u) => { report(lane(u)); },
    session: async (u) => {
      const L = lane(u), S = L.S;
      // Vừa bấm Dừng mà phần còn lại của thao tác cũ vẫn chạy nốt ở nền: đừng gắn lại vào tab người dùng vừa lấy lại.
      if (S.halt) throw new BrowserError(STOPPED, S.halt);
      let tab = Number(S.tab) ? await chrome.tabs.get(Number(S.tab)).catch(() => null) : null;
      if (await allowed(L, tab)) return attach(L, tab);
      // Tab do tiện ích tự chọn: làn kia vừa giữ mất nó trong lúc chọn thì chọn tab khác, không bắt model xử lý chuyện
      // này.
      for (let i = 0; ; i++) {
        tab = await pick(L);
        const h = holder(tab.id);
        if (h && h !== L.id && i < 3) continue;
        S.tab = String(tab.id);
        return attach(L, tab);
      }
    },
    // Chụp màn hình (chụp được cả tab ở nền, cửa sổ thu nhỏ: không chuyển tab của người dùng); tạm ẩn dải điều khiển để ảnh là trang thật.
    capture: async (_u, c, phase) => {
      if (phase === "start") {
        await c.send("Runtime.evaluate", { expression: "window.__synOverlay && window.__synOverlay.pause(true)" }, 3000).catch(() => {});
        await sleep(60);
      } else await c.send("Runtime.evaluate", { expression: "window.__synOverlay && window.__synOverlay.pause(false)" }, 3000).catch(() => {});
    },
    // Quyền của trang: như người dùng bấm Cho phép / Chặn trên hộp hỏi quyền của Chrome (cài đặt theo trang).
    permission: async (_u, { origin, name, setting }) => {
      const cs = chrome.contentSettings?.[SETTING[name]];
      if (!cs) throw new BrowserError(400, `Trình duyệt này chưa cho tiện ích đặt quyền "${name}".`);
      await cs.set({ primaryPattern: `${origin}/*`, setting });
    },
    // Đọc lại tệp đã tải về: lấy lại từ địa chỉ tải (kèm đăng nhập của trình duyệt); tệp blob: đọc trong trang đã tạo ra nó.
    readDownload: async (u, d) => {
      const [item] = (await chrome.downloads?.search({ id: d.id }).catch(() => [])) ?? [];
      if (!item) throw new BrowserError(404, `Không còn tệp "${d.name}" trong danh sách tải xuống của trình duyệt.`);
      if (item.fileSize > MAX_READ || item.totalBytes > MAX_READ) throw new BrowserError(413, `Tệp "${d.name}" lớn quá để đọc lại; tối đa ${MAX_READ / 1048576} MB.`);
      const url = item.finalUrl || item.url;
      const fail = () => new BrowserError(422, `Không đọc lại được "${d.name}" từ trình duyệt (tệp tạo ra từ biểu mẫu hay liên kết dùng một lần). Tệp đã lưu ở ${item.filename || "thư mục Tải xuống"}.`);
      if (/^blob:/i.test(url)) {
        const s = sessions.get(Number(lane(u).S.tab));
        if (!s) throw fail();
        const r = await s.send("Runtime.evaluate", { expression: `fetch(${JSON.stringify(url)}).then((r) => r.blob()).then((b) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1] || ""); f.onerror = no; f.readAsDataURL(b); }))`, awaitPromise: true, returnByValue: true }, 30_000).catch(() => null);
        if (!r?.result?.value && r?.result?.value !== "") throw fail();
        return { data: r.result.value, size: Math.floor(r.result.value.length * 0.75), mime: item.mime ?? "" };
      }
      const res = await fetch(url, { credentials: "include" }).catch(() => null);
      if (!res?.ok) throw fail();
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > MAX_READ) throw new BrowserError(413, `Tệp "${d.name}" lớn quá để đọc lại; tối đa ${MAX_READ / 1048576} MB.`);
      return { data: b64(buf), size: buf.length, mime: item.mime || res.headers.get("content-type") || "" };
    },
    allowFile: false, humanize: false, nativeDialogs: true, keepOne: false,
  });

  // page: { url, title } vừa đọc được từ trang (mới hơn chrome.tabs lúc trang vừa đổi).
  async function report(L, page) {
    tell(L, await laneStatus(L, page));
    o.onStatus?.(status());
    save();
  }
  async function laneStatus(L, page) {
    const tab = Number(L.S.tab) ? await chrome.tabs.get(Number(L.S.tab)).catch(() => null) : null;
    const list = await tabs(L).catch(() => []);
    const cur = tab ? { title: (page?.url && page.title) || tab.title || "", url: page?.url || tab.url || "" } : null;
    return { t: "status", scope, tab: cur, tabs: list.length, acting: L.S.acting > 0, paused: L.paused };
  }
  // Kết nối slot vừa mở: gửi lại trạng thái các làn đang báo về kết nối đó. Không gửi làn của kết nối kia: hai kết nối
  // có thể thuộc hai tài khoản, tên tab của bên này không được sang bên kia.
  async function resend(slot) {
    for (const L of lanes.values()) if ((L.via || L.id) === slot) await report(L);
  }
  // Giữ qua lần service worker khởi động lại: mỗi làn tab đang làm, các tab vừa dùng, tab Synchro mở; và các tab đang
  // gắn dải điều khiển.
  let saveT = 0;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => o.save?.({
      v: 2, attached: [...sessions.keys()],
      lanes: Object.fromEntries([...lanes.values()].map((L) =>
        [L.id, { tab: L.S.tab, hist: L.S.hist ?? [], mine: [...L.mine], via: L.via }])),
    }), 50);
  }
  async function restore(v) {
    if (!v || typeof v !== "object") return;
    // Bản tiện ích trước chỉ có một làn: đó là việc của web.
    const saved = v.lanes && typeof v.lanes === "object" ? v.lanes : { web: v };
    for (const id of LANES) {
      const x = saved[id];
      if (!x) continue;
      const L = lane(id), S = L.S;
      if (!S.tab && x.tab) S.tab = String(x.tab);
      if (!S.hist?.length && Array.isArray(x.hist)) S.hist = x.hist.map(String).slice(-20);
      if (!L.via && x.via) L.via = String(x.via);
      for (const t of x.mine ?? []) L.mine.add(Number(t));
    }
    // Dải "Synchro đang điều khiển" còn sót trên tab từ lần chạy trước (service worker bị tắt giữa chừng): gỡ đi.
    for (const tabId of (v.attached ?? []).map(Number)) {
      if (sessions.has(tabId)) continue;
      const rm = () => chrome.debugger.sendCommand({ tabId }, "Runtime.evaluate", { expression: "window.__synOverlay && window.__synOverlay.remove()" });
      try { await rm(); }
      catch {
        // Chrome đã tự gỡ phiên cũ: gắn lại một lát chỉ để bỏ dải. Không gắn được nữa (tab đã đóng) thì không còn gì để
        // gỡ.
        try { await chrome.debugger.attach({ tabId }, "1.3"); await rm().catch(() => {}); } catch { continue; }
      }
      if (!sessions.has(tabId) && !claims.has(tabId)) await chrome.debugger.detach({ tabId }).catch(() => {});
    }
    save();
  }
  const laneView = (L) => ({
    acting: L.S.acting > 0, paused: L.paused, tab: L.S.tab, halted: L.haltAt > 0,
    attached: [...sessions].filter(([, s]) => s.lane === L.id).map(([id]) => id),
  });
  // acting / paused / tab ở ngoài là của làn đáng chú ý nhất: đang làm, đang tạm dừng, rồi tới làn vừa dùng.
  function status() {
    const all = [...lanes.values()].sort((a, b) => b.at - a.at);
    const top = all.find((L) => L.S.acting > 0) ?? all.find((L) => L.paused) ?? all[0];
    return {
      scope, acting: all.some((L) => L.S.acting > 0), paused: all.some((L) => L.paused), tab: top?.S.tab ?? "",
      attached: [...sessions.keys()], shared: [...shared],
      lanes: Object.fromEntries(LANES.map((id) =>
        [id, laneView(lanes.get(id) ?? { id, S: { acting: 0, tab: "" }, haltAt: 0, paused: false })])),
    };
  }

  // Model chỉ thẳng một tab làn khác đang giữ (id thấy ở lượt trước, hay người dùng nói): báo rõ thay vì "không có tab
  // này", và nhất là không để op="close" rơi về tab đang dùng của chính làn này.
  async function checkTabs(L, a) {
    const list = a.action === "batch" ? (Array.isArray(a.actions) ? a.actions : []) : [a];
    for (const x of list) {
      if (x?.action !== "tabs" || (x.op !== "switch" && x.op !== "close") || !Number(x.id)) continue;
      const tab = await chrome.tabs.get(Number(x.id)).catch(() => null);
      const h = tab ? await heldBy(L, tab) : "";
      if (h) throw held(h);
    }
  }
  // Một thao tác từ máy chủ. Người dùng đã bấm Dừng trong lượt này thì từ chối mọi thao tác còn lại của lượt. via: kết
  // nối đã giao lệnh này.
  async function call(a, turn = "", laneId = "web", via = "") {
    const L = lane(laneId);
    if (turn ? L.halts.has(turn) : Date.now() - L.haltAt < 15_000) throw new BrowserError(STOPPED, BY_USER);
    // Làn chuyển sang kết nối khác: kết nối cũ không nhận tin nữa, báo nó làn đã nghỉ để Synchro không hiện mãi "đang
    // điều khiển".
    if (via && L.via && L.via !== via) tell(L, { t: "status", tab: null, acting: false, paused: false });
    if (via) L.via = via;
    if (!L.running.size) { L.haltAt = 0; L.S.halt = null; }
    clearTimeout(L.idleT);
    L.at = L.busyAt = Date.now();
    L.lastTurn = turn;
    L.hint = a.action === "batch" ? String(a.actions?.[0]?.action ?? "") : String(a.action ?? "");
    let r;
    const run = { turn, no: () => {} };
    L.running.add(run);
    try {
      r = await new Promise((ok, no) => {
        run.no = no;
        const go = () => checkTabs(L, a).then(() => A.tool(L.id, a)).then(ok, no);
        if (!L.paused) return go();
        // Đang tạm dừng: giữ thao tác tới khi người dùng bấm Tiếp tục; quá HOLD_MS thì báo máy chủ để hỏi lại (thao tác chưa chạy).
        const t = setTimeout(() => { L.waiters = L.waiters.filter((f) => f !== resume); ok({ paused: true }); },
          HOLD_MS);
        const resume = () => { clearTimeout(t); go(); };
        L.waiters.push(resume);
      });
      return r;
    } finally {
      // Đã bị Dừng thì làn coi như rảnh ngay; còn không thì lượt có thể làm tiếp.
      if (L.running.delete(run)) L.busyAt = Date.now();
      clearTimeout(L.idleT);
      L.idleT = setTimeout(() => release(L.id), IDLE_MS);
      report(L, r).catch(() => {});
    }
  }
  // Tạm dừng / Tiếp tục (dải trong trang, cửa sổ tiện ích): thao tác đang chạy làm nốt, thao tác kế tiếp chờ. Không ghi
  // làn: mọi làn.
  function pause(on, laneId) {
    for (const L of laneId ? [lane(laneId)] : LANES.map(lane)) {
      L.paused = !!on;
      for (const s of sessions.values()) {
        if (s.lane !== L.id) continue;
        const expression = `window.__synOverlay && window.__synOverlay.paused(${L.paused})`;
        s.send("Runtime.evaluate", { expression }).catch(() => {});
      }
      if (!L.paused) { const w = L.waiters; L.waiters = []; w.forEach((f) => f()); }
      report(L).catch(() => {});
    }
    return !!on;
  }
  // Dừng: từ người dùng (dải trong trang, cửa sổ tiện ích, nút Hủy của Chrome) hoặc từ Synchro (nút Dừng ở khung chat).
  // Không ghi làn: dừng mọi làn.
  async function stop(by = "user", laneId) {
    await Promise.all(pickLanes(laneId).map(async (L) => {
      L.paused = false; L.waiters = [];
      const at = Date.now(), runs = [...L.running];
      // Bấm Dừng đúng lúc giữa hai thao tác: không có gì đang chạy, nhưng thao tác kế tiếp của lượt vừa rồi cũng phải
      // bị từ chối.
      for (const turn of [L.lastTurn, ...runs.map((x) => x.turn)]) if (turn) L.halts.set(turn, at);
      while (L.halts.size > 50) L.halts.delete(L.halts.keys().next().value);
      L.haltAt = at; L.busyAt = 0;
      L.S.halt = BY_USER;
      for (const x of runs) x.no(new BrowserError(STOPPED,
        by === "user" ? BY_USER : "Đã dừng theo yêu cầu từ Synchro."));
      L.running.clear();
      if (by === "user") tell(L, { t: "stopped" });
      await detachAll(L);
      report(L).catch(() => {});
    }));
  }
  // Hết lượt: thôi điều khiển (gỡ dải, ngắt chrome.debugger); giữ tab đang dùng để lượt sau làm tiếp. Đoạn chat khác
  // cùng nơi đã dùng làn này rồi (turn khác lượt gần nhất) thì để yên, lượt đó tự kết thúc.
  async function release(laneId, turn = "") {
    for (const L of pickLanes(laneId)) {
      if (turn && L.lastTurn && L.lastTurn !== turn) continue;
      clearTimeout(L.idleT);
      if (L.S.acting > 0 || L.waiters.length) continue;
      L.paused = false; L.lastTurn = ""; L.busyAt = 0;
      await detachAll(L);
      report(L).catch(() => {});
    }
  }

  // Tab Synchro mở ra (trang mở tab mới, window.open) thuộc về làn đang giữ trang đó; tab đóng thì quên.
  chrome.tabs.onCreated?.addListener((t) => {
    const id = t.openerTabId == null ? "" : holder(t.openerTabId);
    if (!id) return;
    lane(id).mine.add(t.id);
    group(t.id, groupOf(id));
  });
  // Tab đang làm đóng (cửa sổ đăng nhập bật lên tự đóng): làm tiếp ở tab dùng trước đó.
  chrome.tabs.onRemoved?.addListener((id) => {
    const ss = sessions.get(id);
    if (ss) { ss.closed = true; ss.emit("close"); }
    shared.delete(id); sessions.delete(id);
    for (const L of lanes.values()) {
      L.mine.delete(id);
      if (Number(L.S.tab) === id) L.S.tab = [...(L.S.hist ?? [])].reverse().find((x) => Number(x) !== id) ?? "";
    }
    o.onShared?.([...shared]); save();
  });
  // Chrome đánh thức service worker khi tab đổi (kể cả lúc nó vừa bị tắt giữa việc dài): kết nối lại Synchro sớm, không đợi báo thức.
  chrome.tabs.onUpdated?.addListener(() => {});
  chrome.tabs.onActivated?.addListener(() => {});
  // Tệp tải về (thư mục Tải xuống của người dùng): báo lại cho model khi Synchro đang điều khiển. Chrome không nói tệp
  // do tab nào tải: hai làn cùng đang giữ tab thì tính cho làn có trang cùng tên miền với trang dẫn tới tệp, không rõ
  // thì làn vừa có lệnh.
  const dls = new Map(); // id tải xuống -> mục đang theo dõi
  const hostOf = (u) => { try { return new URL(u).host; } catch { return ""; } };
  async function downloadLane(d) {
    const on = [...new Set([...sessions.values()].map((s) => s.lane))].map(lane);
    const from = on.length > 1 ? hostOf(d.referrer || "") : "";
    for (const [tabId, s] of from ? sessions : []) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (tab && hostOf(tab.url) === from) return lane(s.lane);
    }
    return on.sort((a, b) => b.at - a.at)[0];
  }
  chrome.downloads?.onCreated?.addListener((d) => {
    if (!sessions.size) return;
    const x = {
      id: d.id, name: String(d.filename || d.url || "").split(/[\\/]/).pop(), url: d.url,
      ...(d.filename ? { path: d.filename } : {}), state: "inProgress",
    };
    dls.set(d.id, x);
    if (dls.size > 100) dls.delete(dls.keys().next().value);
    downloadLane(d).then((L) => {
      if (!L) return;
      L.S.downloads ??= [];
      L.S.downloads.unshift(x);
      L.S.downloads.length = Math.min(L.S.downloads.length, 30);
    });
  });
  chrome.downloads?.onChanged?.addListener((d) => {
    const x = dls.get(d.id);
    if (!x) return;
    if (d.filename?.current) { x.name = d.filename.current.split(/[\\/]/).pop(); x.path = d.filename.current; }
    if (d.state?.current === "complete") x.state = "completed";
    else if (d.state?.current === "interrupted") x.state = "canceled";
  });

  return {
    call, stop, pause, release, resend, status, restore,
    report: async (laneId) => { for (const L of pickLanes(laneId)) await report(L); },
    scope: () => scope,
    setScope(v) {
      scope = v === "all" ? "all" : "group";
      for (const L of lanes.values()) report(L).catch(() => {});
      return scope;
    },
    async share(tabId, on = true) {
      if (on) shared.add(tabId); else shared.delete(tabId);
      if (on) await group(tabId, GROUP);
      o.onShared?.([...shared]);
      for (const L of lanes.values()) report(L).catch(() => {});
    },
    isShared: (tabId) => shared.has(tabId) || [...lanes.values()].some((L) => L.mine.has(tabId)),
  };
}
