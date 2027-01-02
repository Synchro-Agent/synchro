// Một kết nối tiện ích ↔ máy chủ Synchro (extension/links.js giữ hai kết nối: web và Synchro Desktop). Dùng chung cho
// tiện ích thật (background.js) và tiện ích giả lập (tools/mock-extension.mjs).
// - Kết nối: POST /api/browser/ext/connect (Authorization: Bearer khóa) → vé WebSocket một phút → WebSocket tới
//   /ws-agent/ext.
// - Lệnh: { t: "call", id, a, turn, s } → control.call() → { t: "res", id, r } hoặc { t: "res", id, error, status };
//   { t: "stop", s, turn? }; { t: "release", s, turn }; { t: "pause" | "resume", s } (hello ghi lanes: 3).
//   s là làn (web / desktop / task): máy chủ cũ không gửi thì là làn của chính kết nối này. Lệnh của Desktop có thể tới qua kết nối của web khi Desktop chưa ghép nối riêng. Dừng và hết
//   lượt chỉ đụng việc của tài khoản đang dùng kết nối này.
// - Giữ kết nối: { t: "ka" } mỗi 20 giây (service worker của tiện ích không bị Chrome tắt khi WebSocket còn trao đổi);
//   mất kết nối thì thử lại sau 1, 2, 5, 10, rồi mỗi 30 giây. Trình duyệt bị gỡ khỏi Synchro (401 / đóng mã 4001): xóa
//   khóa của riêng kết nối này, kết nối kia không đổi.
export const normServer = (s) => {
  let v = String(s ?? "").trim();
  if (!v) return "";
  if (!/^https?:\/\//i.test(v)) v = (/^(localhost|127\.|\[::1\])/.test(v) ? "http://" : "https://") + v;
  // Địa chỉ gõ sai: trả rỗng, nơi gọi báo "Địa chỉ Synchro không hợp lệ".
  try { const u = new URL(v); return u.origin; } catch { return ""; }
};

/**
 * Gọi API của tiện ích trên máy chủ Synchro. Lỗi kèm status của HTTP; status 0 là không tới được Synchro (mất mạng, quá
 * giờ, máy chủ đang khởi động lại nên cổng vào trả 5xx không kèm lời nào): câu lỗi khi đó là tiếng Anh kỹ thuật của
 * trình duyệt, nơi gọi tự nói bằng lời của mình.
 */
export async function post(f, server, path, body, token, ms = 30_000) {
  let r;
  try {
    r = await f(server + path, {
      method: "POST", signal: AbortSignal.timeout(ms), body: JSON.stringify(body ?? {}),
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
  } catch (e) { throw Object.assign(new Error(e?.message || "network"), { status: 0 }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const status = !j.error && r.status >= 500 ? 0 : r.status;
    throw Object.assign(new Error(j.error || `Synchro trả lỗi ${r.status}`), { status });
  }
  return j;
}

// slot: "web" | "desktop". store: { get, set, remove } của riêng kết nối này ({ server, token, device, user }).
// meta(): thông tin trình duyệt gửi kèm. holding(): đang đổi mã ghép nối (xem onclose). onSurface(nơi, cấu hình): máy
// chủ nói khóa này thuộc nơi kia; trả true nếu đã chuyển đi.
export function createLink({
  slot, store, control, meta, fetch: f = globalThis.fetch.bind(globalThis), WebSocket: WS = globalThis.WebSocket,
  onState = () => {}, revoked = "", holding = () => false, onSurface = async () => false,
}) {
  let ws = null, state = "unpaired", error = "", timer = 0, ka = 0, tries = 0;
  // Mỗi lần đổi khóa hay ngắt là một đời mới: việc của đời cũ còn đang chờ mạng thấy khác đời thì thôi, không ghi đè.
  let gen = 0, connecting = -1;
  const snap = () => ({ state, error });
  const set = (s, e) => { state = s; if (e !== undefined) error = e; onState(slot, snap()); };
  const send = (o) => {
    // Kết nối vừa đóng: onclose lo việc nối lại, và máy chủ đã báo gián đoạn cho thao tác đang chờ.
    try {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
    } catch (e) { console.debug("Synchro:", e?.message); }
  };

  function close() {
    gen++;
    clearTimeout(timer);
    clearInterval(ka);
    const s = ws;
    ws = null;
    control.lost(slot);
    // Đang mở dở thì close() có thể ném lỗi; kết nối đó đã bị bỏ (ws = null) nên không còn ai nghe nó.
    try { s?.close(1000, "bye"); } catch (e) { console.debug("Synchro:", e?.message); }
  }
  /** Dùng khóa vừa ghép nối cho kết nối này. */
  async function adopt(cfg) {
    close();
    tries = 0;
    await store.set(cfg);
    connect();
  }
  /** Xóa khóa trong máy và đóng kết nối. msg: lý do hiện trong cửa sổ tiện ích. */
  async function forget(msg = "") {
    close();
    await store.remove();
    set("unpaired", msg);
  }
  function retry(msg) {
    set("offline", msg ?? "");
    clearTimeout(timer);
    timer = setTimeout(connect, [1, 2, 5, 10, 30][Math.min(tries++, 4)] * 1000);
  }

  async function connect() {
    if (connecting === gen || (ws && (ws.readyState === 0 || ws.readyState === 1))) return;
    const g = gen;
    connecting = g;
    clearTimeout(timer);
    try {
      const cfg = await store.get();
      if (g !== gen) return;
      if (!cfg.token || !cfg.server) { set("unpaired"); return; }
      set("connecting");
      let j;
      try { j = await post(f, cfg.server, "/api/browser/ext/connect", meta(), cfg.token); }
      catch (e) {
        if (g !== gen) return;
        // Không tới được máy chủ: để trống, cửa sổ tiện ích hiện câu "đang thử lại" theo ngôn ngữ của nó.
        if (e.status === 401) await forget(revoked || e.message); else retry(e.status ? e.message : "");
        return;
      }
      if (g !== gen) return;
      if (j.surface && j.surface !== slot && (await onSurface(j.surface, cfg))) return;
      if (j.user) await store.set({ ...cfg, user: j.user });
      if (g !== gen) return;
      open(j.url);
    } catch (e) {
      // Kho lưu của Chrome lỗi, hay địa chỉ WebSocket hỏng: chỉ người sửa lỗi cần câu này.
      console.debug("Synchro:", e?.message);
      if (g === gen) retry("");
    }
    finally { if (connecting === g) connecting = -1; }
  }
  function open(url) {
    const s = new WS(url);
    ws = s;
    s.onopen = () => {
      if (ws !== s) return;
      tries = 0;
      set("online", "");
      send({ t: "hello", ...meta(), lanes: 3, scope: control.scope() });
      control.resend(slot).catch((e) => console.debug("Synchro:", e?.message));
      clearInterval(ka);
      ka = setInterval(() => send({ t: "ka" }), 20_000);
    };
    s.onmessage = (e) => { onMessage(typeof e.data === "string" ? e.data : String(e.data)); };
    s.onclose = (e) => {
      if (ws !== s) return;
      ws = null;
      clearInterval(ka);
      control.lost(slot);
      // Cùng trình duyệt vừa nối lại bằng kết nối mới: kết nối cũ này thôi.
      if (e.code === 4000) return;
      // Ghép nối lại cùng một mục: máy chủ gỡ dòng cũ và đóng kết nối này trước khi tiện ích kịp nhận khóa mới. Xóa
      // khóa lúc này có thể xóa mất khóa mới; cứ thử lại, khóa hỏng thật thì lần xin vé sau nhận 401.
      if (e.code === 4001 && !holding()) { forget(revoked); return; }
      retry();
    };
    // Sự kiện close luôn tới sau error và lo việc nối lại.
    s.onerror = () => {};
  }

  async function onMessage(raw) {
    let j;
    // Không phải JSON: không phải tin của Synchro, bỏ qua.
    try { j = JSON.parse(raw); } catch { return; }
    if (j.t === "call") {
      try { send({ t: "res", id: j.id, r: await control.call(j.a ?? {}, j.turn ?? "", j.s ?? slot, slot) }); }
      catch (e) { send({ t: "res", id: j.id, error: e?.message || String(e), status: e?.status ?? 500 }); }
    } else if (j.t === "stop") control.stop("synchro", j.s, slot, j.turn);
    else if (j.t === "release") control.release(j.s, j.turn, slot);
    else if (j.t === "pause" || j.t === "resume") control.pauseFar(j.t === "pause", j.s, slot);
  }

  /** Ngắt mà giữ khóa (connect() nối lại được). */
  const drop = () => { close(); set("offline", ""); };
  return { connect, adopt, forget, send, drop, state: snap, online: () => state === "online" };
}
