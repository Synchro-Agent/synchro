// Lõi trình duyệt của Synchro: Chromium điều khiển qua CDP (Chrome DevTools Protocol). Dùng chung cho
// - dịch vụ workspace trên VPS (workspace/agent.mjs): Chromium trong container của từng người dùng;
// - workspace giả lập khi chạy dev:mock (scripts/mock-workspace.mjs): Chrome thật trên máy đang chạy.
// Hai phần:
// - tool(u, a): thao tác cho model (mọi model, qua công cụ browser_* của Synchro): mở trang, đọc trang thành cây có [ref],
//   tìm, chụp màn hình, bấm, rê chuột, gõ, nhấn phím, chọn, cuộn, kéo thả, tải tệp lên, chờ, chạy JS, tab, gộp nhiều thao tác
//   (phần thao tác nằm ở workspace/browser-act.mjs, dùng chung với tiện ích Synchro cho Chrome của người dùng).
// - screen(ws, u): truyền hình trực tiếp tới khung trình duyệt của người dùng, nhận chuột / bàn phím của họ, và báo cho
//   người xem biết Synchro đang làm gì (điểm bấm, chữ đang gõ) để họ theo dõi hoặc giành lại quyền điều khiển bất cứ lúc nào.
// host: { up(u) → "http://host:cổng" của DevTools (bật trình duyệt nếu chưa chạy); touch(u); sock(u, ±1); downloads(u) → thư mục tải về
//         trong máy chạy trình duyệt; readDownload?(u, tên) → nội dung tệp đã tải (Buffer); ports?(u) → cổng server đang chạy (trang tab mới);
//         pageVideo?: true → máy không có ffmpeg thì nén video ngay trong Chromium (workspace/browser-video.mjs) }.
import crypto from "node:crypto";
import http from "node:http";
import { WebSocket } from "ws";
import { BrowserError, createActor } from "./browser-act.mjs";
import { pickBridge } from "./browser-pick.mjs";
import { ffmpegBin, ffmpegEncoder, isEncoderTab, jpegSize, openEncoderPage, videoOff } from "./browser-video.mjs";
import { TIERS, createRate, vbvFor } from "./browser-rate.mjs";

export { BrowserError };

const DEBUG = !!process.env.SYNCHRO_BROWSER_DEBUG;
// Tệp đã tải về đọc lại được cho model (browser_downloads op "read").
const MAX_READ = 15 * 1024 * 1024;
// Chất lượng JPEG Chrome chụp khi truyền bằng video (ảnh chỉ đi tới bộ nén trên máy chủ, không qua mạng của người xem). 70: Chrome
// chụp / ffmpeg đọc nhẹ hơn, sau khi nén x264 nhìn không khác 85.
const VIDEO_Q = 70;
// Cuộn / kéo liên tục quá MOTION_ENTER_MS (bánh xe, kéo thanh cuộn, phím cuộn): Chrome chụp ở mật độ MOTION_DPR, chất
// lượng MOTION_Q
// cho nhanh (đo trên VPS 2 CPU: 2x 20 → 1,5x 25 khung / giây; q50 nhẹ hơn q70 ~15%), bộ nén phóng lên cỡ khung 2x; dừng
// MOTION_MS thì
// chụp lại 2x (chữ đứng yên luôn sắc nét). Cú vuốt ngắn và gõ chữ luôn ở 2x.
const MOTION_DPR = 1.5, MOTION_MS = 200, MOTION_ENTER_MS = 250, MOTION_Q = 50, MOTION_SLOW_G = 3_000_000;
// Bộ nén VP9 trong Chromium (dev:mock, không có ffmpeg): mức lượng tử theo bậc mạng (workspace/browser-rate.mjs), không
// có trần VBV.
const PAGE_Q = [30, 36, 40, 44];
// Làm nét khi đứng yên chỉ sau chừng này ms không thao tác; bộ nén lỗi tạm thì thử lại video sau VIDEO_RETRY_MS; kéo
// đổi cỡ: các lần xin cỡ cách nhau dưới RESIZE_QUIET_MS là một lần kéo, chỉ đặt cỡ cuối.
const REFINE_IDLE_MS = 1000, VIDEO_RETRY_MS = 60_000, RESIZE_QUIET_MS = 400, SIZE_FRAME_MS = 350;
const even = (n) => Math.max(2, Math.floor(Math.round(n) / 2) * 2);

export class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.wait = new Map(); this.subs = new Map(); this.closed = false;
    ws.on("message", (m) => {
      let j; try { j = JSON.parse(m.toString()); } catch { return; }
      if (j.id && this.wait.has(j.id)) { const w = this.wait.get(j.id); this.wait.delete(j.id); j.error ? w.rej(new Error(j.error.message)) : w.res(j.result); }
      // Sự kiện của phiên con (khung con khác nguồn, nối bằng Target.setAutoAttach flatten) kèm sessionId.
      else if (j.method) for (const f of this.subs.get(j.method) ?? []) f(j.params, j.sessionId);
    });
    ws.on("close", () => { this.closed = true; for (const w of this.wait.values()) w.rej(new Error("Trình duyệt đã ngắt kết nối")); this.wait.clear(); for (const f of this.subs.get("close") ?? []) f(); });
    ws.on("error", () => {});
  }
  static open(url) {
    return new Promise((res, rej) => {
      const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
      const t = setTimeout(() => { ws.terminate(); rej(new Error("Không kết nối được trình duyệt")); }, 8000);
      ws.once("open", () => { clearTimeout(t); res(new CDP(ws)); });
      ws.once("error", (e) => { clearTimeout(t); rej(e); });
    });
  }
  send(method, params = {}, timeout = 20_000, sessionId) {
    if (this.closed) return Promise.reject(new Error("Trình duyệt đã ngắt kết nối"));
    const id = ++this.id;
    const t0 = Date.now();
    const slow = () => { const ms = Date.now() - t0; if (DEBUG && ms > 1000) console.log(`[browser] ${method} ${ms} ms`); };
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.wait.delete(id); slow(); rej(new Error(`${method}: quá thời gian`)); }, timeout);
      this.wait.set(id, { res: (v) => { clearTimeout(t); slow(); res(v); }, rej: (e) => { clearTimeout(t); slow(); rej(e); } });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(ev, f) { if (!this.subs.has(ev)) this.subs.set(ev, []); this.subs.get(ev).push(f); return () => this.subs.set(ev, (this.subs.get(ev) ?? []).filter((x) => x !== f)); }
  once(ev, ms) { return new Promise((res) => { const off = this.on(ev, (p) => { off(); clearTimeout(t); res(p); }); const t = setTimeout(() => { off(); res(null); }, ms); }); }
  close() { try { this.ws.close(); } catch {} }
}

/** Vé WebSocket do máy chủ Next ký (HMAC): { u, d, k, exp }. */
export function verifyTicket(secret, t, okUser, okDir) {
  const [body, sig] = String(t ?? "").split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(crypto.createHmac("sha256", secret).update(body).digest()).toString("base64url");
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try {
    const o = JSON.parse(Buffer.from(body, "base64url").toString());
    return o.exp > Date.now() && okUser(o.u) && okDir(o.d) ? o : null;
  } catch { return null; }
}

// Gọi HTTP của DevTools (/json/list, /json/new…): mỗi lần một kết nối mới, có hẹn giờ cứng. Không dùng fetch: máy chủ HTTP
// của DevTools giữ kết nối sống nhưng có lúc không trả lời yêu cầu thứ hai trên cùng kết nối, fetch treo tới vài phút.
export function devJson(url, method = "GET", timeout = 5000) {
  return new Promise((res, rej) => {
    const req = http.request(url, { method, agent: false, headers: { connection: "close" } }, (r) => {
      let b = "";
      r.setEncoding("utf8");
      r.on("data", (c) => { b += c; });
      r.on("end", () => {
        clearTimeout(t);
        if ((r.statusCode ?? 0) >= 400) return rej(new Error(`DevTools ${r.statusCode}`));
        try { res(JSON.parse(b || "null")); } catch { res(b); }
      });
      r.on("error", (e) => { clearTimeout(t); rej(e); });
    });
    const t = setTimeout(() => req.destroy(new Error("DevTools: quá thời gian")), timeout);
    req.on("error", (e) => { clearTimeout(t); rej(e); });
    req.end();
  });
}

export function createBrowser(host) {
  const S = new Map(); // u -> { tab, cdp, base, dialog, dialogs, downloads, viewers:Set, acting, bc }
  const st = (u) => { let s = S.get(u); if (!s) { s = { tab: "", cdp: null, base: "", dialog: null, dialogs: [], downloads: [], viewers: new Set(), acting: 0, bc: null, ua: "" }; S.set(u, s); } return s; };
  const emit = (u, o) => { for (const v of st(u).viewers) v.send(o); };

  const devtools = (u, path, method = "GET") => devJson(`${st(u).base}${path}`, method);
  const wsUrl = (u, raw) => { const s = st(u); const b = new URL(s.base); const x = new URL(raw); x.host = b.host; return x.toString(); };
  // Tab nén video (workspace/browser-video.mjs) là tab ẩn của Synchro: không phải tab của người dùng hay của model.
  const pages = async (u) => (await devtools(u, "/json/list")).filter((t) => t.type === "page" && !isEncoderTab(t) && t.id !== st(u).venc?.id);
  // icon: biểu tượng trang (Chrome đã tải sẵn) để hàng tab giống trình duyệt thường; chỉ địa chỉ http(s) công khai.
  const tabOf = (x) => ({ id: x.id, title: x.title, url: x.url, ...(/^https?:\/\//.test(x.faviconUrl ?? "") && !/^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(x.faviconUrl) ? { icon: x.faviconUrl } : {}) });
  // Kiểu con trỏ tại một điểm của trang (bàn tay trên liên kết, dấu gõ chữ trên ô nhập / chữ…) để khung xem đổi con trỏ như trình duyệt thật.
  const CURSOR_AT = (x, y) => `(() => { const e = document.elementFromPoint(${x}, ${y}); if (!e) return "default";
    const c = getComputedStyle(e).cursor; if (c && c !== "auto") return c;
    if (e.closest("a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],label,select,summary,[onclick]")) return "pointer";
    if (e.closest("input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),textarea,[contenteditable=''],[contenteditable=true]")) return "text";
    return [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) ? "text" : "default"; })()`;
  // Vùng cuộn dưới con trỏ, để khung xem dịch trang ngay khi người dùng cuộn (dự đoán cuộn) thay vì chờ hình từ máy chủ:
  // root — bánh xe ở đây cuộn cả trang (không có vùng cuộn riêng như khung chat, danh sách); top / bottom — chiều cao thanh cố định / dính
  // ở mép trên / dưới (đứng yên khi cuộn, khung xem không dịch phần đó); max — vị trí cuộn lớn nhất; bg — màu nền (phần lộ ra khi dịch).
  const SCROLL_AT = (x, y) => `(() => { const se = document.scrollingElement || document.documentElement, H = innerHeight, W = innerWidth;
    const skip = (e) => !e || e === se || e === document.body || e === document.documentElement;
    let root = se.scrollHeight > H + 1;
    for (let e = document.elementFromPoint(${x}, ${y}); !skip(e); e = e.parentElement) {
      const o = getComputedStyle(e).overflowY;
      if ((o === "auto" || o === "scroll" || o === "overlay") && e.scrollHeight > e.clientHeight + 1) { root = false; break; }
    }
    const edge = (py, top) => { let v = 0; for (const px of [W * 0.1, W * 0.5, W * 0.9]) {
      for (let e = document.elementFromPoint(px, py); !skip(e); e = e.parentElement) {
        const p = getComputedStyle(e).position;
        if (p === "fixed" || p === "sticky") { const r = e.getBoundingClientRect(); if (r.height < H * 0.4 && r.width > W * 0.5) v = Math.max(v, top ? r.bottom : H - r.top); break; }
      } } return Math.max(0, Math.min(v, H * 0.4)); };
    let top = 0; for (const py of [2, 24, 48, 72]) top = Math.max(top, edge(py, true));
    let bottom = 0; for (const py of [H - 2, H - 24]) bottom = Math.max(bottom, edge(py, false));
    const bg = (e) => { const c = e && getComputedStyle(e).backgroundColor; return c && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c) ? c : ""; };
    return { root, top: Math.round(top), bottom: Math.round(bottom), max: Math.max(0, Math.round(se.scrollHeight - H)), bg: bg(document.body) || bg(document.documentElement) || "rgb(255, 255, 255)" }; })()`;
  const pageWs = (u, id) => `ws://${new URL(st(u).base).host}/devtools/page/${id}`;

  // Kết nối cấp trình duyệt: tải tệp về thư mục của người dùng, theo dõi tệp đang tải.
  async function browserLevel(u) {
    const s = st(u);
    if (s.bc && !s.bc.closed) return s.bc;
    const v = await devtools(u, "/json/version");
    s.ua = String(v["User-Agent"] ?? "").replace("HeadlessChrome", "Chrome");
    const bc = await CDP.open(wsUrl(u, v.webSocketDebuggerUrl));
    s.bc = bc;
    const dir = host.downloads?.(u);
    if (dir) {
      await bc.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, eventsEnabled: true }).catch(() => {});
      bc.on("Browser.downloadWillBegin", (p) => { s.downloads.unshift({ id: p.guid, name: p.suggestedFilename, url: p.url, path: `${dir}/${p.suggestedFilename}`, state: "inProgress", at: Date.now() }); s.downloads.length = Math.min(s.downloads.length, 30); emit(u, { t: "download", name: p.suggestedFilename, state: "inProgress" }); });
      bc.on("Browser.downloadProgress", (p) => { const d = s.downloads.find((x) => x.id === p.guid); if (d && p.state !== "inProgress") { d.state = p.state; d.bytes = p.totalBytes; emit(u, { t: "download", name: d.name, state: p.state }); } });
    }
    return bc;
  }

  // Bật trình duyệt nếu chưa chạy; trả về tab đang dùng (tab người dùng hay agent chọn gần nhất, mặc định tab đầu).
  async function activeTab(u) {
    const s = st(u);
    s.base = await host.up(u);
    await browserLevel(u).catch(() => {});
    let list = await pages(u);
    if (!list.length) { await devtools(u, "/json/new?about:blank", "PUT"); list = await pages(u); }
    host.touch?.(u);
    // Tab đang dùng đã đóng (cửa sổ bật lên tự đóng): quay về tab dùng trước đó.
    const t = list.find((x) => x.id === s.tab) ?? [...(s.hist ?? [])].reverse().map((id) => list.find((x) => x.id === id)).find(Boolean) ?? list[0];
    s.tab = t.id;
    return t;
  }

  // Thao tác của model (workspace/browser-act.mjs) trên tab đang dùng; người xem khung trình duyệt chuyển theo khi agent đổi tab.
  const A = createActor({
    state: st, emit, pages: (u) => pages(u).then((l) => l.map(tabOf)),
    ready: (u) => activeTab(u),
    newTab: async (u, url) => (await devtools(u, `/json/new?${encodeURIComponent(url)}`, "PUT")).id,
    closeTab: (u, id) => devtools(u, `/json/close/${id}`),
    activate: (u, id) => devtools(u, `/json/activate/${id}`).catch(() => {}),
    switched: (u, id) => { const s = st(u); s.cdp?.close(); s.cdp = null; for (const v of s.viewers) v.follow?.(id); },
    session: (u) => agentCdp(u),
    touch: host.touch, downloadsDir: host.downloads, allowFile: !!host.allowFile,
    humanize: true, ua: (u) => st(u).ua, timezone: host.timezone,
    // Quyền của trang (thông báo, vị trí, micro / camera, bộ nhớ tạm): đặt ở cấp trình duyệt, như người dùng bấm Cho phép / Chặn.
    permission: async (u, { origin, name, setting }) => {
      const bc = await browserLevel(u);
      for (const n of name === "clipboard" ? ["clipboard-read", "clipboard-write"] : [name]) await bc.send("Browser.setPermission", { permission: { name: n }, setting: setting === "allow" ? "granted" : "denied", origin });
    },
    readDownload: async (u, d) => {
      if (!host.readDownload) throw new BrowserError(400, "Nơi này chưa đọc lại được tệp đã tải.");
      const buf = await host.readDownload(u, d.name);
      if (buf.length > MAX_READ) throw new BrowserError(413, `Tệp "${d.name}" lớn quá (${Math.round(buf.length / 1048576)} MB) để đọc lại; tối đa ${MAX_READ / 1048576} MB.`);
      return { data: buf.toString("base64"), size: buf.length, mime: "" };
    },
  });

  // Kết nối điều khiển dùng chung của agent: giữ log console và yêu cầu mạng gần đây để model đọc lại.
  async function agentCdp(u) {
    const s = st(u);
    if (s.cdp && !s.cdp.closed && s.cdp.tid === s.tab) return s.cdp;
    s.cdp?.close();
    const t = await activeTab(u);
    const c = await CDP.open(pageWs(u, t.id));
    c.tid = t.id;
    await A.prepare(u, c);
    // Không ai đang xem: dùng khung nhìn máy tính chuẩn (người xem đặt kích thước theo khung của họ).
    if (!s.viewers.size) await c.send("Emulation.clearDeviceMetricsOverride").catch(() => {});
    s.cdp = c;
    return c;
  }
  const info = A.info, act = A.act, handleDialog = A.handleDialog;

  // Bộ nén video trong Chromium (một tab ẩn cho mỗi trình duyệt), chỉ dùng khi host cho phép và máy không có ffmpeg.
  async function pageVideo(u) {
    const s = st(u);
    if (s.venc && !s.venc.closed) return s.venc;
    return (s.vencP ??= (async () => {
      const bc = await browserLevel(u);
      s.venc = await openEncoderPage(bc, (id) => CDP.open(pageWs(u, id)));
      return s.venc;
    })().finally(() => { s.vencP = null; }));
  }
  /** Nguồn bộ nén video cho người xem: hàm tạo bộ nén (async), hoặc null nếu chỉ có JPEG. */
  async function videoMaker(u) {
    if (videoOff()) return null;
    const bin = await ffmpegBin();
    if (bin) return async (o) => ffmpegEncoder(bin, o);
    if (!host.pageVideo || process.env.SYNCHRO_VIDEO === "ffmpeg") return null;
    if (!(await pageVideo(u).catch(() => null))) return null;
    return async (o) => (await pageVideo(u).catch(() => null))?.encoder(o) ?? null;
  }

  // ---------------------------------------------------------------- không ai xem, agent không làm gì: Chrome thôi vẽ
  // Chrome headless vẫn vẽ trang có hoạt ảnh dù không ai xem (đo: 62–79% một nhân Mac ≈ 1,6–2 CPU của VPS cho một trang
  // có vòng xoay). Thu nhỏ cửa sổ thì trang "ẩn" như cửa sổ thu nhỏ của trình duyệt thường: requestAnimationFrame
  // dừng, gần 0% CPU (đo). Người xem cuối cùng rời đi (hay tạm dừng) 5 giây thì thu nhỏ; có người xem hoặc agent bắt
  // đầu thao tác thì mở lại trước khi làm gì khác (phát hình không đánh thức cửa sổ thu nhỏ — đo được chỉ 1 khung).
  // Agent: thu nhỏ làm trang mất focus và chuyển sang ẩn (danh sách gợi ý, menu tự đóng, trang tự tải lại dữ liệu),
  // nên không thu nhỏ khi agent còn đang làm việc — chỉ sau PARK_AGENT_MS không có thao tác nào (giữa hai lần gọi
  // công cụ, model nghĩ vài chục giây là thường).
  const PARK_VIEWER_MS = 5000, PARK_AGENT_MS = 120_000;
  // Người xem đang nhận hình (không tính khung xem đã tạm dừng vì trang của nó bị ẩn).
  const watching = (s) => [...s.viewers].some((v) => !v.paused);
  async function setWindows(u, state) {
    const bc = await browserLevel(u);
    const ids = new Set();
    for (const t of await pages(u)) {
      // Tab vừa đóng: không còn cửa sổ, bỏ qua.
      const r = await bc.send("Browser.getWindowForTarget", { targetId: t.id }).catch(() => null);
      if (r?.windowId) ids.add(r.windowId);
    }
    for (const id of ids) await bc.send("Browser.setWindowBounds", { windowId: id, bounds: { windowState: state } });
  }
  // Thu nhỏ / mở lại đi nối đuôi nhau (s.parkP): lệnh thu nhỏ gồm nhiều lệnh CDP chờ nhau, mở lại chen giữa thì lệnh
  // thu nhỏ tới sau và cửa sổ nằm thu nhỏ mãi. s.minimized: có thể còn cửa sổ thu nhỏ (kể cả khi thu nhỏ hỏng giữa
  // chừng) — mở lại theo cờ này, không theo s.parked.
  const chain = (s, f) => (s.parkP = (s.parkP ?? Promise.resolve()).then(f));
  function schedulePark(u, ms) {
    const s = st(u);
    clearTimeout(s.parkT);
    s.parkT = setTimeout(() => {
      const wait = (s.lastTool ?? 0) + PARK_AGENT_MS - Date.now();
      if (wait > 0 && !s.acting) return schedulePark(u, wait);
      if (watching(s) || s.acting || !s.base || s.parked) return;
      const gen = s.parkGen = (s.parkGen ?? 0) + 1;
      s.parked = true;
      chain(s, async () => {
        if (gen !== s.parkGen) return; // đã có người xem / agent trước khi tới lượt
        s.minimized = true;
        // Phiên của agent bật giả lập "đang được chọn" (ô nhập vẫn nhận focus khi cửa sổ ở nền): giả lập này giữ trang
        // "đang hiện" cả khi cửa sổ thu nhỏ (đo: 146% CPU thay vì 1%) nên tắt trong lúc thu nhỏ, mở lại cùng cửa sổ.
        // Phiên đã đóng thì cũng không còn giả lập: bỏ qua lỗi.
        await s.cdp?.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {});
        await setWindows(u, "minimized");
      }).catch((e) => { if (DEBUG) console.log(`[browser] park: ${e.message}`); });
    }, ms);
    s.parkT.unref?.();
  }
  async function unpark(u) {
    const s = st(u);
    clearTimeout(s.parkT);
    s.parkGen = (s.parkGen ?? 0) + 1;
    s.parked = false;
    if (!s.parkP && !s.minimized) return;
    await chain(s, async () => {
      if (!s.minimized) return;
      // Phiên đã đóng: phiên mới của agent tự bật lại giả lập (prepare).
      await s.cdp?.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
      // Không mở lại được (trình duyệt vừa khởi động lại, cửa sổ đã khác): trang vẫn dùng được, chỉ là chưa vẽ cho tới
      // khi Chrome tự vẽ.
      await setWindows(u, "normal").then(() => { s.minimized = false; },
        (e) => { if (DEBUG) console.log(`[browser] unpark: ${e.message}`); });
    }).catch((e) => { if (DEBUG) console.log(`[browser] unpark: ${e.message}`); });
  }

  // ---------------------------------------------------------------- màn hình trực tiếp cho người dùng
  async function screen(ws, u) {
    const queue = [];
    let handle = null, gone = false;
    // Chưa sẵn sàng (container / Chromium đang khởi động, có khi quá 5 giây): vẫn trả lời ping ngay, không thì khung
    // xem tưởng kết nối chết rồi nối lại mãi.
    ws.on("message", (m) => {
      if (handle) return handle(m);
      if (String(m) === '{"t":"ping"}' && ws.readyState === WebSocket.OPEN) return ws.send('{"t":"pong"}');
      queue.push(m);
    });
    ws.on("close", () => { gone = true; });
    const s = st(u);
    await activeTab(u);
    if (gone) return;
    host.sock?.(u, 1);
    await unpark(u);
    // dpr: mật độ điểm ảnh của màn hình người xem (Retina = 2) để chữ nét; bin: khung hình gửi dạng nhị phân (không base64).
    // Chromium chạy với --force-device-scale-factor=2 (workspace/browser.sh): khung phát hình vẽ ở 2x, maxWidth thu về đúng màn hình người xem.
    // v: 2 — khung video mang đầu khung 14 byte (cờ, số bộ nén, số thứ tự, cỡ trang, vị trí cuộn); người xem bản cũ: 1
    // byte cờ.
    let size = { w: 1280, h: 800, mobile: false, dpr: 1, bin: false, vq: VIDEO_Q, v: 1, vid: false };
    let c = null, lastTabs = "", sized = false;
    const send = (o) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); };
    // Khung hình theo nhịp mạng: chỉ báo Chrome đã nhận (ack, Chrome mới vẽ và nén khung kế tiếp) khi khung đã gửi đi; mạng chậm thì
    // Chrome tự giãn nhịp thay vì nén những khung sẽ bỏ, màn hình không trễ dồn; luôn gửi khung mới nhất.
    // Bậc chất lượng tự cân theo mạng (mức nén, mật độ điểm ảnh tối đa của khung phát).
    // Giữ 2x lâu nhất có thể (chữ nét), chỉ hạ mức nén; mạng rất chậm mới hạ độ phân giải. Màn hình đứng yên thì gửi thêm một khung
    // 2x chất lượng cao (refine) nên lúc đọc vẫn sắc nét dù lúc cuộn đang ở bậc thấp.
    const STEPS = [{ q: 76, d: 2 }, { q: 62, d: 2 }, { q: 50, d: 2 }, { q: 55, d: 1.5 }, { q: 50, d: 1.25 }, { q: 50, d: 1 }];
    // Người xem báo đã nhận từng khung (fa, khi trình duyệt xin "fa: true"): tối đa 2 khung đang trên đường đi, đo được thời gian
    // một khung tới nơi — bộ đệm mạng của hệ điều hành / nginx chứa được hàng chục khung nên không dựa vào bufferedAmount được.
    // Thời gian khung tới nơi trừ đi mức nền (khứ hồi + xử lý cố định, lấy nhỏ nhất gần đây) là phần do cỡ khung / băng thông:
    // >90 ms thì hạ bậc, hai nhịp liền <35 ms thì nâng lại. Người xem bản cũ: chờ bufferedAmount như trước.
    let latest = null, flushT = null, meta = "", qi = 0, waited = 0, sent = 0, calm = 0, tuned = Date.now(), lastBytes = 0;
    let inflight = 0, ackSum = 0, ackN = 0, ackMin = Infinity, base = 0, refineT = null, refined = true, lastRefine = 0, dropUntil = 0, lastInput = 0;
    const sentAt = [];
    // Video (người xem xin "vid: true" và máy chủ có bộ nén, workspace/browser-video.mjs): khung JPEG chất lượng cao
    // vào bộ nén, người
    // xem nhận khung video. Tối đa một khung trong bộ nén; khung lên đường khi mạng còn chỗ
    // (workspace/browser-rate.mjs): mạng chậm
    // thì ít khung hơn và khung nhỏ hơn (bậc T1–T3), không xếp hàng. Bận thì giữ khung mới nhất (khung cũ hơn bỏ ngay ở
    // đây, trước
    // bộ nén — sau bộ nén thì không bỏ được vì khung sau dựa vào khung trước).
    // mk: hàm tạo bộ nén; vid: { enc, w, h (điểm ảnh của khung video), tier, e (số bộ nén), cfg, sent, cur (khung đang
    // nén) };
    // vbusy: lúc đưa khung vào bộ nén (0 = rảnh); epoch: số bộ nén gần nhất (người xem bỏ khung của bộ nén cũ); seq: số
    // thứ tự khung.
    let mk = null, vid = null, vbusy = 0, lastPushed = null, posY = NaN, epoch = 0, seq = 0, pushAt = 0, pumpT = null;
    // Băng thông của lần xem trước chỉ dùng trong 30 giây (mạng đã khác thì bậc cũ chỉ làm hình mờ / chậm vô cớ).
    const lastG = () => (s.lastG && Date.now() - s.lastG.at < 30_000 ? s.lastG.g : 0);
    let rate = createRate({ initialG: lastG() });
    // Làm nét khi đứng yên (vref): nén lại ảnh gần nhất (không chụp thêm), x264 nâng chất lượng phần còn mờ; dừng khi
    // khung ra < 2 KB.
    let vrefT = null, vrefN = 0, lastOutBytes = 0, vkeys = [];
    // Cuộn dài (> MOTION_ENTER_MS liên tục, chỉ ở bậc T0): Chrome chụp 1,5x cho nhanh; cú vuốt ngắn giữ 2x, không phát
    // lại.
    let motion = false, motionT = null, motionFrom = 0, lastScroll = 0, motionEndAt = 0;
    // Cỡ trang của khung Chrome khác cỡ đã đặt (Chrome bỏ cỡ giả lập, vd. sau khi đóng tab): đặt lại cỡ, bỏ khung trong
    // 1 giây.
    // applied: cỡ đã đặt cho Chrome (khung khác cỡ này mới là lạ); size là cỡ người xem xin mới nhất. Kéo đổi cỡ
    // (sizeT): chỉ đặt cỡ mới một lần khi tay dừng — hình vẫn chạy ở cỡ cũ trong lúc kéo, không phải đặt lại / mở lại
    // bộ nén ở mỗi bước (trước đây hình đứng tới 1 giây trong lúc kéo).
    let offSince = 0, metricsAt = 0, applied = { w: 0, h: 0 }, sizeT = null, sizeAt = 0, castBox = { w: 0, h: 0 };
    let sizeFrameT = null;
    // Khung xem tạm dừng (trang của nó bị ẩn): giữ lại báo nhận của khung Chrome cuối, Chrome thôi gửi khung cho phiên
    // này tới khi báo nhận (tiếp tục xem).
    let pausedAck = null, noVideo = false, vretryT = null;
    // Số đo từng khâu (người xem xin "stats: true", vd. công cụ đo độ trễ): mỗi 2 giây gửi { t: "stats" } — số khung Chrome gửi, khung bỏ
    // vì đang bận, khung vào / ra bộ nén, thời gian nén, cỡ ảnh JPEG, thời gian từ thao tác của người dùng tới khung Chrome kế tiếp.
    const stat = { cast: 0, drop: 0, push: 0, out: 0, encMs: 0, encMax: 0, jpg: 0, bytes: 0, inLat: [], inAt: 0,
      off: 0 };
    const e2e = () => size.bin && size.fa;
    const castDpr = () => Math.min(size.dpr, STEPS[qi].d);
    const tierNow = () => TIERS[rate.tier];
    const tune = () => {
      const now = Date.now(), span = now - tuned;
      if (span < 1500 || (e2e() ? ackN < 3 : sent < 3)) return;
      const prev = qi, ratio = waited / span, avg = ackN ? ackSum / ackN : 0;
      if (ackN) base = base ? Math.min(ackMin, base + 15) : ackMin;
      const excess = avg - base;
      const slow = e2e() ? excess > 90 : ratio > 0.35, fast = e2e() ? excess < 35 : ratio < 0.08;
      if (slow) { calm = 0; qi = Math.min(STEPS.length - 1, qi + ((e2e() ? excess > 300 : ratio > 0.7) ? 2 : 1)); }
      else if (fast) { if (++calm >= 2 && qi > 0) { qi--; calm = 0; } }
      else calm = 0;
      waited = 0; sent = 0; ackSum = 0; ackN = 0; ackMin = Infinity; tuned = now;
      if (qi === prev) return;
      send({ t: "quality", step: qi, q: STEPS[qi].q, d: castDpr() });
      recast();
    };
    const flush = () => {
      flushT = null;
      // Chưa nhận cỡ của khung xem: phát hình đã bật lúc gắn tab nên khung đầu ở cỡ mặc định, gửi đi thì khung xem
      // vẽ một ảnh sai cỡ (và dạng JSON cũ) rồi mới tới khung đúng. Giữ lại; nhận cỡ thì phát lại ở cỡ mới.
      if (!latest || !sized || ws.readyState !== WebSocket.OPEN) return;
      if (e2e() ? inflight >= 2 : ws.bufferedAmount > Math.max(48_000, lastBytes * 0.5)) { latest.waitFrom ??= Date.now(); if (!e2e()) flushT = setTimeout(flush, 8); return; }
      const f = latest; latest = null;
      if (f.waitFrom) waited += Date.now() - f.waitFrom;
      if (!size.bin) { send({ t: "frame", data: f.data, w: f.w, h: f.h }); lastBytes = f.data.length; }
      else {
        const m = `${f.w}x${f.h}`;
        if (m !== meta) { meta = m; send({ t: "meta", w: f.w, h: f.h }); }
        const buf = Buffer.from(f.data, "base64");
        lastBytes = buf.length;
        ws.send(buf);
        // Khung refine lớn hơn hẳn khung thường: không tính vào thời gian khung tới nơi (không làm bộ tự cân tưởng mạng chậm).
        if (e2e()) { inflight++; sentAt.push(f.refine ? 0 : Date.now()); }
      }
      sent++;
      f.ack();
      tune();
      if (size.bin && !f.refine) { refined = false; clearTimeout(refineT); refineT = setTimeout(refine, 350); }
    };
    // Màn hình đứng yên 350 ms khi đang ở bậc thấp (mạng chậm): một khung chất lượng cao ở đúng mật độ điểm ảnh của người xem để
    // chữ sắc nét khi đọc. Tối đa một khung mỗi 2 giây; khung Chrome tự vẽ lại ngay sau lần chụp được bỏ qua (không thành vòng lặp).
    // Chỉ khi người dùng ngừng thao tác 1,2 giây: khung lớn này không chen trước khung của phím vừa gõ (trễ vọt 500–600 ms).
    const refine = async () => {
      refineT = null;
      if (refined || gone || !c || mk || ws.readyState !== WebSocket.OPEN || s.dialog) return;
      if (qi === 0 && castDpr() >= size.dpr) { refined = true; return; }
      const wait = Math.max(latest || (e2e() && inflight >= 2) ? 200 : 0, lastRefine + 2000 - Date.now(), lastInput + 1200 - Date.now());
      if (wait > 0) { refineT = setTimeout(refine, wait); return; }
      refined = true;
      try {
        const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 88 }, 5000);
        if (!r?.data || latest || gone) return;
        lastRefine = Date.now(); dropUntil = lastRefine + 300;
        latest = { data: r.data, w: size.w, h: size.h, ack: () => {}, refine: true };
        flush();
      } catch (e) { if (DEBUG) console.log(`[browser] refine: ${e.message}`); }
    };
    // Video: đưa khung mới nhất vào bộ nén khi bộ nén rảnh và đường đi còn chỗ (không thì chờ báo nhận — fa gọi lại
    // next()).
    const pump = async () => {
      if (!mk || !latest || vbusy || ws.readyState !== WebSocket.OPEN || !rate.open()) return;
      const T = tierNow();
      if (T.fps && !latest.prio) {
        const wait = pushAt + 1000 / T.fps - Date.now();
        if (wait > 0) { if (!pumpT) pumpT = setTimeout(() => { pumpT = null; next(); }, wait); return; }
      }
      const f = latest; latest = null;
      const buf = Buffer.from(f.data, "base64"), d = jpegSize(buf);
      if (!d) { f.ack(); return; }
      // Cỡ khung video theo cỡ trang của chính ảnh chụp (không theo cỡ người xem xin), nên ảnh không bao giờ bị kéo méo
      // vào khung
      // khác tỉ lệ; ảnh khác tỉ lệ bộ nén quá 0,5% (ảnh chụp lỡ nhịp đổi cỡ) thì bỏ.
      const edpr = Math.min(size.dpr, T.dpr), tw = even(f.w * edpr), th = even(f.h * edpr);
      if (Math.abs(d.w / d.h - tw / th) > 0.005 * (tw / th)) { stat.off++; f.ack(); remetrics(); return; }
      vbusy = Date.now();
      if (!vid || vid.w !== tw || vid.h !== th || vid.tier !== rate.tier) {
        vid?.enc.close();
        vid = null;
        const vb = vbvFor(rate.tier, rate.g);
        const enc = await mk({ w: tw, h: th, ...(vb ?? {}), q: PAGE_Q[rate.tier] }).catch(() => null);
        if (gone || !mk) { enc?.close(); vbusy = 0; f.ack(); return; }
        if (!enc) { f.ack(); return videoFail("không mở được bộ nén"); }
        epoch = (epoch + 1) & 255;
        const v = vid = { enc, w: tw, h: th, tier: rate.tier, e: epoch, cfg: null, sent: false, cur: null, at: 0 };
        enc.onConfig = (cfg) => { if (vid === v) { v.cfg = cfg; v.sent = false; } };
        enc.onFrame = (o) => { if (vid === v) out(o); };
        enc.onError = (e) => { if (vid === v) videoFail(e); };
      }
      vid.cur = { w: f.w, h: f.h, y: f.y ?? 0, refine: !!f.refine };
      if (!f.refine) { lastPushed = { data: f.data, w: f.w, h: f.h, y: f.y ?? 0 }; vrefN = 0; }
      vid.at = pushAt = Date.now(); stat.push++;
      vid.enc.push(buf);
      f.ack();
    };
    const out = ({ key, data }) => {
      vbusy = 0;
      const v = vid;
      if (v?.at) { const d = Date.now() - v.at; stat.encMs += d; stat.encMax = Math.max(stat.encMax, d); }
      stat.out++; stat.bytes += data.length;
      if (ws.readyState === WebSocket.OPEN && v?.cur) {
        // Cấu hình giải mã đi trước khung khóa đầu tiên của mỗi bộ nén (mở lại khi đổi kích thước / bậc / người xem xin
        // khung khóa).
        if (!v.sent) {
          if (!key || !v.cfg) return next();
          const desc = v.cfg.desc ? { desc: v.cfg.desc.toString("base64") } : {};
          send({ t: "video", codec: v.cfg.codec, ...desc, w: v.cur.w, h: v.cur.h, e: v.e });
          v.sent = true; meta = `${v.cur.w}x${v.cur.h}`; posY = NaN;
        }
        seq = (seq + 1) >>> 0;
        if (size.v >= 2) {
          // Đầu khung: cỡ trang và vị trí cuộn đi cùng khung nên không thể áp nhầm sang khung khác (trước đây là tin
          // JSON riêng).
          const h = Buffer.alloc(14);
          h[0] = key ? 1 : 0; h[1] = v.e; h.writeUInt32LE(seq, 2);
          h.writeUInt16LE(v.cur.w, 6); h.writeUInt16LE(v.cur.h, 8);
          h.writeInt32LE(Math.round(v.cur.y * 10), 10);
          ws.send(Buffer.concat([h, data]));
          rate.sent(seq, data.length + 14);
        } else {
          // Người xem bản cũ (trang chưa tải lại sau khi cập nhật): vị trí cuộn và cỡ trang là tin JSON ngay trước
          // khung.
          if (size.sp && Number.isFinite(v.cur.y) && v.cur.y !== posY) {
            posY = v.cur.y;
            send({ t: "pos", y: Math.round(v.cur.y * 10) / 10 });
          }
          const m = `${v.cur.w}x${v.cur.h}`;
          if (m !== meta) { meta = m; send({ t: "meta", w: v.cur.w, h: v.cur.h }); }
          ws.send(Buffer.concat([Buffer.from([key ? 1 : 0]), data]));
          rate.sent(seq, data.length + 1);
        }
        lastOutBytes = data.length;
        if (v.cur.refine) vrefN++;
        clearTimeout(vrefT); vrefT = setTimeout(vrefine, 300);
      }
      next();
    };
    // Đứng yên (không thao tác REFINE_IDLE_MS), không còn khung trên đường đi: nén lại ảnh gần nhất cho tới khi khung
    // ra < 2 KB (chữ đã nét hết). Bậc T0 tối đa 6 lần (đo: ~38,6 dB), bậc có trần VBV tối đa 8 lần. Chờ 1 giây chứ
    // không 300 ms: gõ chữ ngắt quãng thì lần nén lại (cả khung 2x) chiếm bộ nén đúng lúc phím kế tiếp tới (đo: một
    // phím hiện chậm 523 ms). Có thao tác thì khung làm nét đang chờ bị bỏ.
    const vrefine = () => {
      vrefT = null;
      if (!mk || gone || !lastPushed || lastOutBytes <= 2048 || vrefN >= (rate.tier ? 8 : 6)) return;
      const wait = Math.max(lastInput + REFINE_IDLE_MS - Date.now(), latest || vbusy || rate.inflight ? 100 : 0);
      if (wait > 0) { vrefT = setTimeout(vrefine, wait); return; }
      latest = { ...lastPushed, ack: () => {}, refine: true };
      next();
    };
    const dropRefine = () => { if (latest?.refine) latest = null; };
    // Bộ nén lỗi: quay về JPEG cho kết nối này (người xem chuyển theo khi nhận video off).
    // retryMs: lỗi tạm (bộ nén chết, người xem xin khung khóa dồn dập) thì sau chừng đó thử lại video; người xem không
    // giải mã được (novideo) thì JPEG tới hết kết nối.
    const videoFail = (why, retryMs = VIDEO_RETRY_MS) => {
      if (DEBUG) console.log(`[browser] video → jpeg: ${why}`);
      const was = !!mk;
      mk = null; vid?.enc.close(); vid = null; vbusy = 0; meta = ""; inflight = 0; sentAt.length = 0;
      rate = createRate({ initialG: rate.g });
      if (was) send({ t: "video", off: true });
      if (c && !gone) recast();
      clearTimeout(vretryT);
      if (retryMs > 0 && !noVideo) vretryT = setTimeout(retryVideo, retryMs);
    };
    const retryVideo = async () => {
      vretryT = null;
      if (gone || mk || noVideo || !(size.vid && size.bin && size.fa)) return;
      const m = await videoMaker(u).catch(() => null);
      if (!m || gone || mk || noVideo) return;
      mk = m; vkeys = []; meta = ""; inflight = 0; sentAt.length = 0;
      if (c) recast();
    };
    const vwatch = setInterval(() => { if (vbusy && Date.now() - vbusy > 4000) videoFail("bộ nén không trả khung"); }, 1000);
    // Bậc theo mạng: đổi bậc thì mở lại bộ nén (khung khóa đầu đã nằm trong trần mới) và đổi mật độ chụp nếu bậc mới
    // khác.
    // Xét lại ngay khi có báo nhận (khung lớn kế tiếp không đi theo bậc cũ) và định kỳ (bậc nâng lên khi mạng thông
    // lâu).
    const retier = () => {
      if (!mk) return;
      const prev = tierNow(), n = rate.tick();
      if (n == null) return;
      if (DEBUG) console.log(`[browser] bậc video ${n} (${Math.round(rate.g / 1000)} KB/s)`);
      if (motion && !TIERS[n].motion) motion = false;
      if (TIERS[n].dpr !== prev.dpr || !TIERS[n].motion) recast();
    };
    const tierT = setInterval(() => {
      rate.forget(10_000);
      if (rate.g) s.lastG = { g: rate.g, at: Date.now() };
      retier();
      next();
    }, 500);
    const next = () => (mk ? pump().catch((e) => videoFail(e?.message)) : !flushT && flush());
    // Cuộn (bánh xe, kéo thanh cuộn, phím cuộn). Bắt đầu cuộn không phát lại gì: cú vuốt ngắn ở nguyên 2x (trước đây
    // mỗi lần bắt đầu và
    // hết cuộn đều tắt / bật phát hình, khung chuyển 1,5x → 2x nặng 111–213 KB). Cuộn liên tục quá MOTION_ENTER_MS ở
    // bậc T0 mới chụp 1,5x.
    const scrolled = () => {
      const now = Date.now();
      if (now - lastScroll > MOTION_MS) motionFrom = now;
      lastScroll = now;
      if (!mk) return;
      clearTimeout(motionT);
      motionT = setTimeout(motionEnd, MOTION_MS);
      // Mạng dưới ~24 Mbit/s: khung cuộn 2x (~100 KB) mất 40 ms trở lên mỗi khung cộng khứ hồi, nên chụp 1,5x (nhẹ hơn
      // ~45%) ngay từ đầu cú cuộn (đo ở 10 Mbit/s: chờ 250 ms ở 2x còn 3,7 khung / giây, bản trước 5,9).
      const enter = rate.g && rate.g < MOTION_SLOW_G ? 0 : MOTION_ENTER_MS;
      if (motion || !tierNow().motion || size.dpr <= MOTION_DPR || now - motionFrom < enter) return;
      motion = true;
      recast();
    };
    // Hết cuộn dài: phát lại ở 2x, và ngay lúc đó chụp một ảnh 2x đưa thẳng vào bộ nén — trước đây màn hình đứng ~300
    // ms chờ phát hình
    // bật lại rồi mới nét dần.
    const motionEnd = () => {
      motionT = null;
      if (!motion) return;
      motion = false; motionEndAt = Date.now();
      recast();
      still(c, motionEndAt);
    };
    // Một ảnh chụp thay cho khung phát hình chưa tới (hết cuộn, vừa đổi tab): chỉ dùng nếu Chrome chưa gửi khung nào
    // mới hơn.
    let lastFrame = 0, watch = null;
    const still = async (cc, since) => {
      if (!cc || gone || !mk) return;
      // Chụp hỏng (tab vừa đóng, Chrome bận): chờ khung phát hình như thường.
      const r = await cc.send("Page.captureScreenshot", { format: "jpeg", quality: size.vq }, 3000).catch(() => null);
      if (!r?.data || c !== cc || gone || !mk || motion || lastFrame > since) return;
      latest?.ack();
      latest = { data: r.data, w: size.w, h: size.h, y: lastPushed?.y ?? 0, ack: () => {}, prio: true };
      next();
    };
    const statT = setInterval(() => {
      if (size.stats) send({ t: "stats", cast: stat.cast, drop: stat.drop, push: stat.push, out: stat.out, encMs: stat.out ? Math.round(stat.encMs / stat.out) : 0, encMax: stat.encMax,
        jpgKB: stat.cast ? Math.round(stat.jpg / stat.cast / 1024) : 0, outKB: stat.out ? Math.round((stat.bytes / stat.out / 1024) * 10) / 10 : 0,
        inLat: stat.inLat.length ? Math.round(stat.inLat.reduce((a, b) => a + b, 0) / stat.inLat.length) : null,
        inflight: mk ? rate.inflight : inflight, video: !!mk,
        tier: rate.tier, gKB: Math.round(rate.g / 1024), off: stat.off });
      Object.assign(stat, { cast: 0, drop: 0, push: 0, out: 0, encMs: 0, encMax: 0, jpg: 0, bytes: 0, inLat: [],
        off: 0 });
    }, 2000);
    const sendInfo = async () => { if (c) sendNav(await info(c)); };
    const pushTabs = async () => {
      try {
        const list = (await pages(u)).map(tabOf);
        const j = JSON.stringify([list, s.tab]);
        if (j !== lastTabs) { lastTabs = j; send({ t: "tabs", list, active: s.tab }); }
      } catch (e) { if (DEBUG) console.log(`[browser] tabs: ${e.message}`); }
    };
    // Cỡ trang là của cả tab, mọi khung xem cùng thấy: chỉ khung xem "chủ cỡ" (khung xin cỡ hoặc thao tác gần nhất) đặt
    // cỡ; khung xem khác nhận hình ở cỡ đó (đầu khung mang cỡ trang). Trước đây hai khung xem khác cỡ (web và Synchro
    // Desktop cùng mở) thay nhau đặt cỡ mãi, trang dàn lại liên tục.
    const owner = () => !s.sizeOwner || s.sizeOwner === viewer || !s.viewers.has(s.sizeOwner);
    const metrics = async () => {
      if (!c || !owner()) return;
      applied = { w: size.w, h: size.h };
      await c.send("Emulation.setDeviceMetricsOverride", { width: size.w, height: size.h, deviceScaleFactor: size.dpr,
        mobile: size.mobile }).catch(() => {});
    };
    const remetrics = () => { if (!c || Date.now() - metricsAt < 500) return; metricsAt = Date.now(); metrics(); };
    // Đổi cỡ khi đang xem: đổi một lần (mở / đóng bảng bên) thì đặt ngay; kéo đổi cỡ thì đặt một lần khi tay dừng.
    // Trang lớn hơn khung phát hình đang dùng thì phát lại để khung đủ nét.
    const applySize = async () => {
      sizeT = null;
      if (gone || !c) return;
      const cc = c, at = Date.now();
      await metrics();
      const d = Math.min(size.dpr, mk && motion ? MOTION_DPR : mk ? tierNow().dpr : castDpr());
      if (size.w * d > castBox.w + 1 || size.h * d > castBox.h + 1) return recast();
      // Thu nhỏ trang tĩnh: Chrome headless có lúc không vẽ khung nào sau khi đổi cỡ giả lập (đo: 4/10 lần chạy bài
      // thử, khung xem giữ hình cỡ cũ mãi). Chưa có khung cỡ mới sau SIZE_FRAME_MS thì tự chụp một ảnh (JPEG thì phát
      // lại).
      clearTimeout(sizeFrameT);
      sizeFrameT = setTimeout(() => {
        if (gone || c !== cc || viewer.paused || !owner() || lastFrame > at) return;
        if (mk) still(cc, at); else recast();
      }, SIZE_FRAME_MS);
    };
    const resizeTo = () => {
      const now = Date.now(), quiet = now - sizeAt > RESIZE_QUIET_MS;
      sizeAt = now;
      clearTimeout(sizeT);
      if (quiet) return applySize();
      const later = () => applySize().catch((e) => { if (DEBUG) console.log(`[browser] size: ${e.message}`); });
      sizeT = setTimeout(later, RESIZE_QUIET_MS);
    };
    const takeOwner = () => { if (s.sizeOwner !== viewer) { s.sizeOwner = viewer; metrics(); } };
    // Tạm dừng: không phát lại (mỗi lần phát lại Chrome vẽ thêm một khung cho người không xem); xem lại thì phát.
    const recast = () => {
      const cc = c;
      if (!cc || gone || viewer.paused) return;
      cc.send("Page.stopScreencast").catch(() => {}).finally(() => { if (c === cc) startCast(); });
    };
    // Chưa có khung nào sau 1,5 giây (trang tĩnh chưa vẽ lại, phát hình bị kết nối khác tắt): bật lại để màn hình không đứng.
    const startCast = async () => {
      const cc = c, at = Date.now();
      // Video: khung vào bộ nén ở mật độ của bậc hiện tại (2x; bậc mạng chậm 1,5x / 1x), cuộn dài thì 1,5x chất lượng
      // thấp hơn (Chrome chụp nhanh hơn ~15%).
      const d = mk ? Math.min(size.dpr, motion ? MOTION_DPR : tierNow().dpr) : castDpr();
      const quality = mk ? (motion ? Math.min(size.vq, MOTION_Q) : size.vq) : STEPS[qi].q + (d > 1 ? 0 : 8);
      const box = { maxWidth: Math.round(size.w * d), maxHeight: Math.round(size.h * d) };
      castBox = { w: box.maxWidth, h: box.maxHeight };
      await cc.send("Page.startScreencast", { format: "jpeg", quality, ...box, everyNthFrame: 1 }).catch(() => {});
      clearTimeout(watch);
      watch = setTimeout(() => { if (!gone && c === cc && lastFrame < at) recast(); }, 1500);
    };
    const picking = pickBridge((m) => send({ t: "pick", m }));
    // Gắn màn hình vào một tab (đổi tab = đóng kết nối cũ, mở kết nối tới tab mới). Agent làm việc trên cùng tab này.
    const attach = async (id) => {
      const list = await pages(u);
      let target = list.find((x) => x.id === id) ?? list.find((x) => x.id === s.tab) ?? list[0];
      if (!target) target = await devtools(u, "/json/new?about:blank", "PUT");
      const old = c;
      if (old) { old.switching = true; old.close(); }
      // Khung của tab cũ đang chờ không được gửi sau khi đã đổi tab (màn hình hiện lại tab cũ một nhịp).
      latest?.ack(); latest = null;
      const n = await CDP.open(pageWs(u, target.id));
      c = n;
      if (s.tab !== target.id) { s.tab = target.id; s.cdp?.close(); s.cdp = null; }
      // Chrome headless không vẽ tab nền: đổi sang tab đã mở thì trước đây không có khung nào (6/6 lần), màn hình giữ
      // hình tab cũ.
      await devtools(u, `/json/activate/${target.id}`).catch((e) => {
        if (DEBUG) console.log(`[browser] activate: ${e.message}`);
      });
      // w, h: kích thước trang theo điểm ảnh CSS (tọa độ chuột / phím gửi lại theo đơn vị này), ảnh có thể lớn hơn theo dpr.
      n.on("Page.screencastFrame", (p) => {
        const ack = () => n.send("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
        if (n !== c) return ack();
        if (viewer.paused) { pausedAck = ack; return; }
        lastFrame = Date.now();
        if (lastFrame < dropUntil) { dropUntil = 0; return ack(); }
        // Chrome thỉnh thoảng giao khung cũ hơn sau khung mới (nhất là khi máy bận, lúc phát lại sau đổi mật độ chụp): khung chụp lúc 25,718 s
        // tới sau khung 25,735 s. Gửi nó đi thì màn hình giật lùi một nhịp khi đang cuộn và vị trí cuộn kèm khung đi lùi (900 → 800).
        // Bỏ khung có thời điểm chụp sớm hơn khung mới nhất đã nhận của kết nối này.
        const ts = p.metadata?.timestamp;
        if (Number.isFinite(ts)) { if (ts < (n.lastTs ?? 0)) { stat.drop++; return ack(); } n.lastTs = ts; }
        const w = p.metadata.deviceWidth, h = p.metadata.deviceHeight;
        // Cỡ trang khác cỡ đã đặt (Chrome bỏ cỡ giả lập, vd. sau khi đóng tab): đặt lại, bỏ khung; quá 1 giây vẫn khác
        // (trang tự đặt cỡ) thì dùng khung đó với đúng cỡ của nó. Khung xem không phải chủ cỡ nhận khung ở cỡ của chủ.
        if (mk && owner() && (Math.abs(w - applied.w) > 1 || Math.abs(h - applied.h) > 1)) {
          offSince ||= lastFrame;
          if (lastFrame - offSince < 1000) { stat.off++; remetrics(); return ack(); }
        } else offSince = 0;
        stat.cast++; stat.jpg += p.data.length * 0.75; if (latest) stat.drop++;
        if (stat.inAt) { stat.inLat.push(lastFrame - stat.inAt); stat.inAt = 0; }
        latest?.ack();
        latest = { data: p.data, w, h, y: p.metadata.scrollOffsetY ?? 0, ack };
        next();
      });
      n.on("Page.frameNavigated", (p) => { if (!p.frame.parentId) { sendNav({ url: p.frame.url }); pushTabs(); } });
      n.on("Page.loadEventFired", () => { sendInfo(); pushTabs(); });
      picking.follow(n);
      n.on("Page.frameStartedLoading", () => send({ t: "loading", on: true }));
      n.on("Page.frameStoppedLoading", () => send({ t: "loading", on: false }));
      A.watchDialogs(u, n);
      n.on("close", () => { if (!n.switching && !gone) attach().catch(() => ws.close(1011, "browser closed")); });
      await n.send("Page.enable");
      await n.send("Page.bringToFront").catch((e) => {
        if (DEBUG) console.log(`[browser] bringToFront: ${e.message}`);
      });
      await A.humanize(u, n);
      await metrics();
      const at = Date.now();
      await startCast();
      // Trang tĩnh có khi không gửi khung nào khi vừa bật phát hình: 300 ms chưa có khung thì chụp một ảnh.
      setTimeout(() => { if (c === n && lastFrame < at) still(n, at); }, 300);
      await sendInfo();
      await pushTabs();
      if (s.dialog) send({ t: "dialog", type: s.dialog.type, message: s.dialog.message, def: s.dialog.def });
    };
    // Con trỏ: dò kiểu con trỏ ở vị trí chuột mới nhất (tối đa ~12 lần / giây), chỉ gửi khi đổi.
    // Người xem xin "sp: true" (dự đoán cuộn): dò thêm vùng cuộn dưới con trỏ (SCROLL_AT), gửi { t: "sinfo" } khi đổi.
    let cursor = "default", cursorAt = null, cursorBusy = false, sinfo = "", lastPt = null;
    const probeCursor = async () => {
      if (cursorBusy || !cursorAt || !c || s.dialog) return;
      cursorBusy = true;
      const { x, y } = cursorAt; cursorAt = null;
      try {
        const X = Math.round(x), Y = Math.round(y);
        const r = await c.send("Runtime.evaluate", { expression: size.sp ? `({ c: ${CURSOR_AT(X, Y)}, s: ${SCROLL_AT(X, Y)} })` : CURSOR_AT(X, Y), returnByValue: true }, 2000);
        const val = r?.result?.value;
        const v = String((size.sp ? val?.c : val) ?? "default").slice(0, 40);
        if (v !== cursor) { cursor = v; send({ t: "cursor", c: v }); }
        if (size.sp && val?.s) { const j = JSON.stringify(val.s); if (j !== sinfo) { sinfo = j; send({ t: "sinfo", ...val.s }); } }
      } catch (e) {
        if (DEBUG) console.log(`[browser] cursor: ${e.message}`);
      } finally { cursorBusy = false; if (cursorAt) setTimeout(probeCursor, 80); }
    };
    // Đang cuộn: dò lại vùng cuộn (thanh dính có thể vừa bám mép, trang dài thêm), tối đa ~4 lần / giây.
    let scrollProbeAt = 0;
    const probeScroll = (x, y) => {
      if (!size.sp || Date.now() - scrollProbeAt < 250) return;
      scrollProbeAt = Date.now();
      const first = !cursorAt; cursorAt = lastPt = { x, y }; if (first) setTimeout(probeCursor, 0);
    };
    // Trang mới / tải xong: khung xem bỏ vùng cuộn đã biết (nav) — dò lại ở vị trí chuột gần nhất, gửi lại cả khi giống trang trước.
    const sendNav = (o) => {
      send({ t: "nav", ...o });
      sinfo = "";
      if (size.sp && lastPt) { const first = !cursorAt; cursorAt = lastPt; if (first) setTimeout(probeCursor, 150); }
    };
    // Bánh xe và rê chuột (không giữ nút) tới dồn dập khi Chrome còn đang xử lý lần trước (máy bận, sau khi mạng thông
    // lại): gộp
    // thành một lần (cộng dồn độ cuộn / lấy vị trí chuột mới nhất) thay vì xếp hàng từng cái. Bấm, kéo, phím không bao
    // giờ gộp.
    let wheelBusy = false, wheelPend = null, moveBusy = false, movePend = null;
    const wheelIn = async (w) => {
      if (wheelBusy) { wheelPend = wheelPend ? { ...w, dx: wheelPend.dx + w.dx, dy: wheelPend.dy + w.dy } : w; return; }
      wheelBusy = true;
      const ev = { type: "mouseWheel", x: w.x, y: w.y, deltaX: w.dx, deltaY: w.dy };
      try { await c.send("Input.dispatchMouseEvent", ev); } finally {
        wheelBusy = false;
        const p = wheelPend; wheelPend = null;
        if (p && !gone) wheelIn(p).catch((e) => { if (DEBUG) console.log(`[browser] wheel: ${e.message}`); });
      }
    };
    const moveIn = async (m) => {
      if (moveBusy) { movePend = m; return; }
      moveBusy = true;
      try { await c.send("Input.dispatchMouseEvent", m); }
      finally {
        moveBusy = false;
        const p = movePend; movePend = null;
        if (p && !gone) moveIn(p).catch((e) => { if (DEBUG) console.log(`[browser] move: ${e.message}`); });
      }
    };
    // cid: một khung xem có một mã; kết nối mới cùng mã (khung xem tự nối lại sau khi mạng đứt mà kết nối cũ chưa kịp
    // đóng) thay
    // kết nối cũ ngay, không để hai luồng hình cho cùng một khung.
    const follow = (id) => { attach(id).catch((e) => { if (DEBUG) console.log(`[browser] follow: ${e.message}`); }); };
    // own(): khung xem này thành chủ cỡ (chủ cũ rời đi) — đặt lại cỡ của nó.
    const viewer = { send, cid: "", kill: () => ws.terminate(), follow, paused: false, own: () => { metrics(); } };
    s.viewers.add(viewer);
    await attach(s.tab);
    if (s.acting > 0) send({ t: "agent", kind: "start" });
    // Tab mới do trang mở (window.open, target=_blank) hoặc do agent: cập nhật danh sách định kỳ.
    const poll = setInterval(pushTabs, 2000);
    // Người xem đi mất mà không đóng kết nối (máy ngủ, đổi mạng): trình duyệt luôn tự trả lời ping; 2 lần không trả lời
    // thì đóng để
    // không phát hình cho ai cả (nginx giữ kết nối tới 1 giờ).
    let alive = true;
    ws.on("pong", () => { alive = true; });
    const pingT = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }, 15_000);
    let lastTouch = 0;
    handle = async (m) => {
      const now = Date.now(); if (now - lastTouch > 10_000) { lastTouch = now; host.touch?.(u); }
      let j; try { j = JSON.parse(m.toString()); } catch { return; } // không phải JSON: không phải tin của khung xem
      try {
        if (j.t === "fa") {
          // Người xem đã nhận một khung: mở chỗ cho khung kế tiếp, ghi thời gian khung đó đi tới nơi.
          if (mk) { rate.ack(Number.isFinite(j.s) ? j.s >>> 0 : undefined, j.d); retier(); return next(); }
          inflight = Math.max(0, inflight - 1);
          const t0 = sentAt.shift();
          if (t0) { const d = Date.now() - t0; ackSum += d; ackN++; ackMin = Math.min(ackMin, d); }
          if (latest) next();
          return;
        }
        if (j.t === "ping") return send({ t: "pong" });
        if (j.t === "vkey" || j.t === "novideo") {
          // Người xem cần khung khóa (bộ giải mã vừa lỗi / mở lại): bộ nén mới, nén lại khung gần nhất nếu màn hình đang đứng yên.
          // novideo: trình duyệt của người xem không giải mã được loại video này → JPEG.
          if (j.t === "novideo") { noVideo = true; return videoFail("người xem không giải mã được", 0); }
          if (!mk) return;
          // Xin cho bộ nén đã thay rồi: khung khóa của bộ nén mới đang trên đường tới.
          if (Number.isFinite(j.e) && vid && j.e !== vid.e) return;
          vkeys = vkeys.filter((t) => now - t < 10_000); vkeys.push(now);
          if (vkeys.length > 4) return videoFail("người xem xin khung khóa liên tục");
          vid?.enc.close(); vid = null; vbusy = 0;
          if (!latest && lastPushed) latest = { ...lastPushed, ack: () => {} };
          return next();
        }
        if (j.t === "size") {
          const w = Math.max(320, Math.min(j.w | 0, 2560)), h = Math.max(240, Math.min(j.h | 0, 1600));
          // Màn hình mật độ cao: tối đa 2x, khung rất lớn thì hạ xuống để hình vẫn đi kịp qua mạng.
          let dpr = Math.max(1, Math.min(Number(j.dpr) || 1, 2));
          while (dpr > 1 && w * h * dpr * dpr > 4_200_000) dpr = Math.max(1, dpr - 0.25);
          // vq: chất lượng JPEG Chrome chụp để đưa vào bộ nén video (thử nghiệm / công cụ đo; mặc định VIDEO_Q).
          const vq = Number.isFinite(j.vq) ? Math.max(30, Math.min(95, j.vq | 0)) : VIDEO_Q;
          const next = { w, h, mobile: !!j.mobile, dpr, bin: j.bin === true, fa: j.fa === true, stats: j.stats === true,
            sp: j.sp === true, vq, v: j.v === 2 ? 2 : 1, vid: j.vid === true };
          const cid = typeof j.cid === "string" ? j.cid.slice(0, 64) : "";
          if (cid) for (const o of s.viewers) if (o !== viewer && o.cid === cid) o.kill();
          viewer.cid = cid;
          // Khung xem gửi cỡ ở đầu và cuối một lần kéo đổi cỡ: lần sau giống hệt thì không phát lại / mở lại bộ nén.
          const same = JSON.stringify(next) === JSON.stringify(size);
          const onlySize = sized && Object.keys(next).every((k) => k === "w" || k === "h" || next[k] === size[k]);
          size = next; sized = true;
          s.sizeOwner = viewer;
          if (same) return;
          // Chỉ đổi cỡ (kéo cạnh khung, mở bảng bên): giữ phát hình và bộ nén, bộ nén tự mở lại một lần khi khung cỡ
          // mới tới.
          if (onlySize) return resizeTo();
          inflight = 0; sentAt.length = 0; offSince = 0;
          // Khung giữ lại từ trước (cỡ / mật độ cũ) không đưa vào bộ nén mới: phát hình bật lại ngay dưới đây.
          latest?.ack(); latest = null;
          meta = "";
          const had = !!mk;
          clearTimeout(vretryT); vretryT = null;
          mk = j.vid === true && size.bin && size.fa && !noVideo ? await videoMaker(u).catch(() => null) : null;
          vid?.enc.close(); vid = null; vbusy = 0; lastPushed = null;
          if (had && !mk) send({ t: "video", off: true });
          await metrics();
          await c.send("Page.stopScreencast").catch(() => {});
          await startCast();
        } else if (j.t === "mouse") {
          if (j.type !== "mouseMoved") { lastInput = now; stat.inAt ||= now; dropRefine(); takeOwner(); }
          else if (j.buttons) scrolled(); // kéo thanh cuộn / kéo chọn: trang chạy theo chuột
          const ev = { type: j.type, x: +j.x, y: +j.y, button: j.button ?? "left", buttons: j.buttons ?? 0,
            clickCount: j.clickCount ?? 0, modifiers: j.mod ?? 0 };
          if (j.type === "mouseMoved" && !ev.buttons) await moveIn(ev);
          else { movePend = null; await c.send("Input.dispatchMouseEvent", ev); }
          if (j.type === "mouseMoved") { const first = !cursorAt; cursorAt = lastPt = { x: +j.x, y: +j.y }; if (first) setTimeout(probeCursor, 80); }
        } else if (j.t === "wheel") {
          lastInput = now; stat.inAt ||= now; dropRefine(); takeOwner(); scrolled(); probeScroll(+j.x, +j.y);
          await wheelIn({ x: +j.x, y: +j.y, dx: +j.dx || 0, dy: +j.dy || 0 });
        } else if (j.t === "key") {
          lastInput = now; stat.inAt ||= now; dropRefine(); takeOwner();
          const scrollKey = /^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End)$/.test(String(j.key));
          if (scrollKey || (j.key === " " && j.type === "keyDown")) scrolled();
          await c.send("Input.dispatchKeyEvent", { type: j.type, key: j.key, code: j.code, text: j.text, unmodifiedText: j.text, windowsVirtualKeyCode: j.kc ?? 0, modifiers: j.mod ?? 0 });
        } else if (j.t === "text") {
          lastInput = now; stat.inAt ||= now; dropRefine(); takeOwner();
          await c.send("Input.insertText", { text: String(j.text ?? "") });
        } else if (j.t === "go") {
          await act(u, { action: "navigate", url: j.url, user: true }).catch((e) => send({ t: "error", error: e.message }));
        } else if (j.t === "html") {
          const html = String(j.html ?? "").slice(0, 5_000_000);
          await c.send("Page.navigate", { url: "data:text/html;charset=utf-8;base64," + Buffer.from(html).toString("base64") });
        } else if (j.t === "back" || j.t === "forward" || j.t === "reload") {
          await act(u, { action: "navigate", url: j.t, user: true });
        } else if (j.t === "tab") {
          if (j.id !== s.tab) await attach(String(j.id));
        } else if (j.t === "newtab") {
          const nt = await devtools(u, `/json/new?${encodeURIComponent(String(j.url ?? "about:blank"))}`, "PUT");
          await attach(nt.id);
        } else if (j.t === "closetab") {
          const id = String(j.id);
          const list = await pages(u);
          if (list.length <= 1) await devtools(u, "/json/new?about:blank", "PUT");
          const rest = (await pages(u)).find((x) => x.id !== id);
          if (id === s.tab && rest) await attach(rest.id);
          await devtools(u, `/json/close/${id}`).catch(() => {}); // tab đã tự đóng
          // Đóng tab làm Chrome bỏ cỡ giả lập của tab còn lại (đo: khung 1280×657 thay vì cỡ khung xem): đặt lại.
          await metrics();
          lastTabs = ""; await pushTabs();
        } else if (j.t === "pause") {
          // Trang của khung xem bị ẩn (tab nền, cửa sổ thu nhỏ): giữ kết nối, thôi nhận hình; không còn ai xem thì
          // Chrome thôi vẽ như khi người xem rời đi. Xem lại: hình mới ngay (chụp một ảnh, không chờ Chrome vẽ lại).
          const on = j.on === true;
          if (on === viewer.paused) return;
          viewer.paused = on;
          if (on) {
            latest?.ack(); latest = null;
            if (!watching(s)) schedulePark(u, PARK_VIEWER_MS);
            return;
          }
          await unpark(u);
          const at = Date.now(), a = pausedAck;
          pausedAck = null;
          a?.();
          if (mk) still(c, at); else recast();
        } else if (j.t === "dialog") {
          await handleDialog(u, !!j.accept, j.text);
        } else if (j.t === "clear") {
          await c.send("Network.clearBrowserCookies").catch(() => {});
          await c.send("Network.clearBrowserCache").catch(() => {});
          await c.send("Storage.clearDataForOrigin", { origin: "*", storageTypes: "all" }).catch(() => {});
          send({ t: "cleared" });
        } else if (j.t === "pick") {
          await picking.take(j.m ?? {});
        } else if (j.t === "ports") {
          send({ t: "ports", list: host.ports ? await host.ports(u).catch(() => []) : [] });
        }
      } catch (e) { send({ t: "error", error: e.message }); }
    };
    for (const m of queue.splice(0)) handle(m);
    // Người xem rời đi: chỉ đóng kết nối (phát hình của kết nối đó tự dừng). Không gửi stopScreencast: lệnh này tới muộn sẽ tắt luôn
    // phát hình của người xem mới trên cùng tab (đóng rồi mở lại khung trình duyệt thì màn hình đứng).
    const bye = () => {
      for (const t of [flushT, watch, refineT, motionT, vrefT, pumpT, sizeT, sizeFrameT, vretryT]) clearTimeout(t);
      for (const t of [vwatch, statT, tierT, poll, pingT]) clearInterval(t);
      vid?.enc.close(); vid = null; mk = null; latest?.ack(); latest = null;
      if (rate.g) s.lastG = { g: rate.g, at: Date.now() };
      s.viewers.delete(viewer); host.sock?.(u, -1);
      if (c) { c.switching = true; c.close(); }
      if (s.sizeOwner === viewer) {
        const next = [...s.viewers].find((v) => !v.paused) ?? [...s.viewers][0] ?? null;
        s.sizeOwner = next;
        next?.own();
      }
      if (!watching(s)) schedulePark(u, PARK_VIEWER_MS);
    };
    if (gone) bye(); else ws.on("close", bye);
  }

  /** Trình duyệt / container vừa khởi động lại: bỏ các kết nối cũ. */
  const reset = (u) => {
    const s = st(u);
    s.cdp?.close(); s.cdp = null; s.bc?.close(); s.bc = null; s.dialog = null; s.parked = false;
    // Cửa sổ của trình duyệt cũ không còn: không có gì để mở lại.
    s.minimized = false; s.parkP = null;
  };

  // ---------------------------------------------------------------- cookie và đăng nhập
  // Xóa sạch dữ liệu duyệt web: mọi cookie, bộ nhớ của các trang đã mở (localStorage, IndexedDB, service worker…), đóng mọi tab.
  const origins = (u) => (st(u).origins ??= new Set());
  async function wipe(u) {
    const s = st(u);
    s.base = await host.up(u);
    const bc = await browserLevel(u);
    await bc.send("Storage.clearCookies", {}).catch(() => {});
    for (const o of origins(u)) await bc.send("Storage.clearDataForOrigin", { origin: o, storageTypes: "all" }).catch(() => {});
    origins(u).clear();
    // Quyền đã cấp cho trang (vị trí, thông báo…), tệp đã tải, tab vừa dùng, chữ đã chép của phiên trước cũng không theo sang phiên sau.
    await bc.send("Browser.resetPermissions", {}).catch(() => {});
    s.downloads = []; s.hist = []; s.chooser = null; s.clip = undefined;
    const list = await pages(u);
    const blank = await devtools(u, "/json/new?about:blank", "PUT");
    for (const t of list) await devtools(u, `/json/close/${t.id}`).catch(() => {});
    s.tab = blank.id; s.cdp?.close(); s.cdp = null; s.dialog = null;
    for (const v of s.viewers) v.follow?.(blank.id);
    return { ok: true, wiped: true, url: "about:blank" };
  }
  // Thao tác của model. cookies = "session": mỗi phiên (scope) dùng trình duyệt sạch, phiên sau không thấy đăng nhập của phiên trước.
  async function tool(u, b) {
    if (b.action === "wipe") return wipe(u);
    const s = st(u);
    await unpark(u);
    try { return await toolIn(u, b, s); } finally {
      s.lastTool = Date.now();
      if (!watching(s)) schedulePark(u, PARK_AGENT_MS);
    }
  }
  async function toolIn(u, b, s) {
    if (b.cookies === "session" && b.scope && s.scope !== b.scope) await wipe(u);
    if (b.scope) s.scope = b.scope;
    const r = await A.tool(u, b);
    try { const o = new URL(String(r?.url ?? "")).origin; if (/^https?:/.test(o)) origins(u).add(o); } catch {}
    return r;
  }
  return { tool, screen, reset, wipe, state: st };
}
