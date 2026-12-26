// Cầu nối tới tiện ích Synchro trong Chrome / Edge / Brave của người dùng. Dùng chung cho dịch vụ workspace trên VPS
// (workspace/agent.mjs) và workspace giả lập khi chạy dev:mock (tools/mock-workspace.mjs).
// - Tiện ích mở WebSocket /ws-agent/ext bằng vé ký HMAC mà máy chủ Next cấp cho thiết bị đã ghép nối (k = "ext", d = id
//   thiết bị, s = kết nối này của web hay của Synchro Desktop). Một trình duyệt có thể có hai kết nối cùng lúc.
// - Máy chủ Next gửi lệnh qua HTTP POST /ext { u, op, … }: call (một thao tác browser_*, chờ kết quả cùng dạng với
//   workspace/browser-core.mjs), status (thiết bị nào đang kết nối, tab đang làm), stop (người dùng bấm Dừng ở
//   Synchro), release (hết lượt: bỏ dải điều khiển), kick (gỡ thiết bị).
//   s của call / stop / release là làn: "web" | "desktop" (đoạn chat ở nơi đó) | "task" (Autopilot). Không có s: máy
//   chủ Next bản cũ, xử lý như trước khi có hai kết nối (kết nối mới nhất, dừng tất cả).
// - Chọn kết nối: kết nối lượt này đã dùng → kết nối của đúng nơi đang chat → kết nối nào khác của cùng tài khoản (dùng
//   chung, không bắt người dùng ghép nối lại). not: các nơi không được mượn, chỉ máy chủ Next bản trước còn gửi.
// Giao thức trên WebSocket (JSON):
//   máy chủ → tiện ích: { t: "call", id, a, turn, s } · { t: "stop", s, turn? } · { t: "release", s, turn } · { t: "bye",
//   reason } tiện ích → máy chủ: { t: "hello", name, browser, version, ext, scope, lanes } · { t: "status", s, … }
//                       { t: "res", id, r } hoặc { t: "res", id, error, status } · { t: "act", s, kind, label } (đang
//                       làm gì)
//                       { t: "stopped", s } (người dùng bấm Dừng trong Chrome) · { t: "ka" } (giữ kết nối)
//   lanes: tiện ích biết tách làn (1), dừng đúng một lượt (2). Bản cũ không gửi lanes và s: mọi việc của nó tính cho
//   làn của lệnh gần nhất.
// Tiện ích mất kết nối giữa chừng (Chrome tắt service worker của tiện ích, mạng chập chờn): thao tác đang chờ báo lỗi
// rõ để model kiểm tra lại trang; thao tác mới trong lúc đó đợi tiện ích nối lại (tối đa RECONNECT_MS) thay vì báo
// "chưa kết nối".
import { BrowserError } from "./browser-act.mjs";

export const STOPPED = 499;
// Báo thức của tiện ích đánh thức service worker mỗi 30 giây: chờ lâu hơn một chút.
const RECONNECT_MS = 40_000, RECENT_MS = 3 * 60_000;
// Kết nối của lượt đang dở, hay kết nối riêng của nơi đang chat, vừa rớt: đợi đúng nó chừng này trước khi mượn kết nối
// kia. Hai kết nối cùng rớt khi service worker ngủ, không đợi thì lượt nhảy qua nhảy lại tùy cái nào nối lại trước; và
// hai kết nối có thể ở hai máy, mượn vội là mở trang trên Chrome của máy kia.
const STICKY_WAIT_MS = 5_000, STICKY_MS = 10 * 60_000;
// Tiện ích báo { t: "ka" } mỗi 20 giây. Im lâu hơn chừng này là máy đã ngủ hay mất mạng mà cổng chưa kịp đóng: coi như
// đã rớt. Để nguyên thì thao tác chờ hết giờ mới biết, còn giao diện vẫn ghi "Đã kết nối".
const SILENT_MS = 65_000;
// Số thao tác gần nhất giữ lại cho mục Hoạt động gần đây trong Cài đặt → Extension.
const LOG_MAX = 12;
const LANES = new Set(["web", "desktop", "task"]);
const laneOf = (v) => (LANES.has(v) ? v : "");
const surfaceOf = (v) => (v === "desktop" ? "desktop" : "web");
const byUser = () => new BrowserError(STOPPED, "Người dùng đã bấm Dừng trong Chrome.");
const bySynchro = () => new BrowserError(STOPPED, "Đã dừng theo yêu cầu từ Synchro.");
const byEnd = () => new BrowserError(410, "Lượt giao thao tác này đã kết thúc.");
const LOST = "Tiện ích Synchro trong Chrome vừa mất kết nối giữa chừng (Chrome tạm tắt tiện ích hoặc mạng chập chờn), "
  + "thao tác này có thể đã xong hoặc chưa. Synchro tự nối lại: đọc lại trang (browser_read hoặc browser_screenshot) "
  + "rồi làm tiếp từ chỗ đang dở.";

export function createRelay({ log = () => {}, stickyWait = STICKY_WAIT_MS, silent = SILENT_MS } = {}) {
  const users = new Map(); // u -> Map<d, conn>
  const gone = new Map(); // u -> Map<d, { at, s, c }>: kết nối vừa mất, có thể sắp nối lại
  const waiting = new Map(); // u -> Set<{ s, test, done, stop }>: thao tác đang đợi một kết nối nối lại
  const sticky = new Map(); // "u|s|turn" -> { d, at }: kết nối lượt này đang dùng
  const logs = new Map(); // u -> thao tác gần nhất ở mọi kết nối, mới nhất đứng đầu; không ghi ra đĩa
  let seq = 0;
  // Kết nối im quá lâu: bỏ ngay ở đây, sự kiện close của một cổng đã chết có khi nửa phút sau mới tới.
  function sweep(u) {
    for (const c of users.get(u)?.values() ?? []) if (Date.now() - c.seen > silent) lose(c, c.seen, 4002, "silent");
  }
  const conns = (u) => { sweep(u); return [...(users.get(u)?.values() ?? [])]; };
  // Lô nhiều bước chờ tới bốn phút: máy ngủ giữa chừng thì báo gián đoạn sớm, không đợi có lệnh mới.
  setInterval(() => { for (const u of [...users.keys()]) sweep(u); }, Math.min(silent, 15_000)).unref?.();
  const newest = (list) => [...list].sort((a, b) => b.at - a.at || b.n - a.n)[0] ?? null;
  const send = (c, o) => {
    // Kết nối vừa đóng giữa lúc gửi: sự kiện close báo lỗi cho mọi thao tác đang chờ của nó.
    try {
      if (c.ws.readyState === 1) c.ws.send(JSON.stringify(o));
    } catch (e) { log(`gửi tới tiện ích lỗi: ${e.message}`); }
  };
  const stickyKey = (u, s, turn) => (turn ? `${u}|${s}|${turn}` : "");
  const stuck = (key) => {
    const x = key ? sticky.get(key) : null;
    return x && Date.now() - x.at < STICKY_MS ? x : null;
  };
  const hold = (key, d) => {
    if (!key) return;
    for (const [k, x] of sticky) if (Date.now() - x.at >= STICKY_MS) sticky.delete(k);
    sticky.set(key, { d, at: Date.now() });
  };
  // Autopilot chạy lúc người dùng không ngồi ở nơi nào: dùng kết nối nào cũng được, kể cả nơi đang tắt cho đoạn chat.
  const usable = (c, { s, not }) => s === "task" || !not.includes(c.s);
  function pick(u, want = { s: "", turn: "", not: [] }) {
    const list = conns(u).filter((c) => usable(c, want));
    const held = stuck(stickyKey(u, want.s, want.turn));
    return list.find((c) => c.d === held?.d) ?? newest(list.filter((c) => c.s === want.s)) ?? newest(list);
  }

  /** Bỏ kết nối c: thao tác đang chờ báo gián đoạn. at: lúc còn thấy nó lần cuối. */
  function lose(c, at, code, why) {
    const map = users.get(c.u);
    if (map?.get(c.d) === c) {
      map.delete(c.d);
      // Thiết bị bị gỡ thì không bao giờ nối lại: đừng để thao tác sau đợi nó.
      if (!c.kicked) {
        if (!gone.has(c.u)) gone.set(c.u, new Map());
        gone.get(c.u).set(c.d, { at, s: c.s, c });
      }
      if (!map.size) users.delete(c.u);
    }
    reject(c, () => true, () => new BrowserError(503, LOST));
    if (code) c.ws.close(code, why);
  }

  function attach(ws, u, d, { s = "web" } = {}) {
    if (!users.has(u)) users.set(u, new Map());
    const map = users.get(u);
    const old = map.get(d);
    // Nối lại sau khi máy ngủ: thao tác gửi vào cổng cũ không bao giờ có kết quả, báo ngay để model đọc lại trang.
    if (old) {
      send(old, { t: "bye", reason: "replaced" });
      reject(old, () => true, () => new BrowserError(503, LOST));
      old.ws.close(4000, "replaced");
    }
    const c = {
      ws, u, d, s: surfaceOf(s), n: ++seq, at: Date.now(), seen: Date.now(), hello: {}, status: {}, last: null,
      lane: {}, lastCall: null, pending: new Map(),
      owed: [], // Dừng / hết lượt đã gửi mà tiện ích chưa lên tiếng lại: có thể đã rơi vào cổng chết
    };
    map.set(d, c);
    // Trước mọi thao tác đang đợi: người dùng đã bấm Dừng lúc Chrome mất mạng thì việc cũ phải thôi trước đã.
    for (const m of (old ?? gone.get(u)?.get(d)?.c)?.owed ?? []) send(c, m);
    gone.get(u)?.delete(d);
    for (const w of [...(waiting.get(u) ?? [])]) if (w.test(c)) w.done(true);
    ws.on("message", (m) => {
      c.seen = Date.now();
      c.owed.length = 0;
      let j;
      // Tin không phải JSON: không phải tiện ích của Synchro gửi, bỏ qua.
      try { j = JSON.parse(m.toString()); } catch { return; }
      onMessage(c, j);
    });
    ws.on("close", () => lose(c, Date.now()));
    // Sự kiện close luôn tới sau error và làm hết phần dọn dẹp.
    ws.on("error", (e) => log(`kết nối tiện ích của ${u} lỗi: ${e?.message ?? e}`));
    log(`tiện ích Chrome của ${u} đã kết nối (${d}, ${c.s})`);
  }

  // Làn của một tin: tiện ích mới tự ghi; bản cũ thì là làn của lệnh gần nhất (chưa có lệnh nào: nơi của kết nối).
  const laneIn = (c, j) => laneOf(j.s) || c.lastCall?.s || c.s;
  const laneState = (c, s) => (c.lane[s] ??= { status: {}, last: null });
  function onMessage(c, j) {
    switch (j.t) {
      case "hello":
        c.hello = {
          name: String(j.name ?? "").slice(0, 80), browser: String(j.browser ?? "").slice(0, 40),
          version: String(j.version ?? "").slice(0, 40), ext: String(j.ext ?? "").slice(0, 20),
        };
        c.lanes = Number(j.lanes) >= 1; c.oneTurn = Number(j.lanes) >= 2; c.holds = Number(j.lanes) >= 3;
        c.status = { ...c.status, scope: j.scope === "group" ? "group" : "all" };
        break;
      case "status": {
        const o = pickStatus(j);
        // Tin chỉ báo phạm vi (người dùng đổi trong cửa sổ tiện ích) không thuộc làn nào.
        if (o.tab !== undefined || o.acting !== undefined || o.paused !== undefined) {
          const l = laneState(c, laneIn(c, j));
          l.status = { ...l.status, ...o };
        }
        // Bản gộp cho máy chủ Next cũ: có làn nào đang làm là đang làm, kèm tab của làn đó.
        const all = Object.values(c.lane).map((x) => x.status), act = all.find((x) => x.acting || x.paused);
        c.status = {
          ...c.status, ...o,
          ...(act ? { tab: act.tab ?? null, acting: all.some((x) => x.acting),
            paused: all.some((x) => x.paused) } : {}),
        };
        break;
      }
      case "act":
        c.last = {
          kind: String(j.kind ?? "").slice(0, 20), label: String(j.label ?? "").slice(0, 200), at: Date.now(),
        };
        laneState(c, laneIn(c, j)).last = c.last;
        logs.set(c.u, [{ s: laneIn(c, j), d: c.d, ...c.last }, ...(logs.get(c.u) ?? [])].slice(0, LOG_MAX));
        break;
      case "stopped": {
        // Có làn: chỉ thao tác của làn đó dừng. Bản cũ không ghi làn: nút Dừng của nó dừng tất cả.
        const s = laneOf(j.s);
        reject(c, (p) => !s || p.s === s, byUser);
        break;
      }
      case "res": {
        const p = c.pending.get(j.id);
        if (!p) break;
        c.pending.delete(j.id);
        if (j.error) p.no(new BrowserError(Number(j.status) || 400, String(j.error).slice(0, 4000)));
        else p.ok(j.r ?? {});
        break;
      }
    }
  }
  function reject(c, match, err) {
    for (const [id, p] of [...c.pending]) {
      if (!match(p)) continue;
      c.pending.delete(id);
      p.no(err());
    }
  }
  const pickStatus = (j) => {
    const o = {};
    if (j.scope) o.scope = j.scope === "group" ? "group" : "all";
    if (j.tab !== undefined) {
      o.tab = j.tab && typeof j.tab === "object"
        ? { title: String(j.tab.title ?? "").slice(0, 200), url: String(j.tab.url ?? "").slice(0, 500) } : null;
    }
    if (j.tabs !== undefined) o.tabs = Math.max(0, Number(j.tabs) || 0);
    if (j.acting !== undefined) o.acting = !!j.acting;
    if (j.paused !== undefined) { o.paused = !!j.paused; o.far = o.paused && !!j.far; }
    return o;
  };

  // Đợi một kết nối thỏa test nối lại (service worker được Chrome đánh thức, kết nối lại sau vài giây). true: đã có;
  // false: hết giờ. Người dùng bấm Dừng làn này trong lúc đợi thì thôi ngay.
  const waitFor = (u, { s, turn }, test, ms) => new Promise((ok, no) => {
    const set = waiting.get(u) ?? new Set();
    waiting.set(u, set);
    const end = () => { clearTimeout(t); set.delete(w); if (!set.size) waiting.delete(u); };
    const w = { s, turn, test, done: (v) => { end(); ok(v); }, stop: (e = bySynchro()) => { end(); no(e); } };
    const t = setTimeout(() => w.done(false), ms);
    set.add(w);
  });
  // Chỉ đợi khi có một kết nối dùng được vừa mới mất: trình duyệt đã tắt từ lâu thì báo ngay.
  const recent = (u, test) => [...(gone.get(u)?.values() ?? [])].some((g) => Date.now() - g.at <= RECENT_MS && test(g));
  const mayReturn = (u, want) => recent(u, (g) => usable(g, want));
  // Kết nối riêng của nơi đang chat vừa rớt mà lượt này chưa làm ở kết nối nào.
  const ownLost = (u, want) => (want.s === "web" || want.s === "desktop") && !conns(u).some((c) => c.s === want.s)
    && recent(u, (g) => g.s === want.s && usable(g, want));

  // Một thao tác browser_* trên trình duyệt của người dùng. Kết quả cùng dạng với browser-core.tool().
  async function call(u, a, { turn = "", timeout = 90_000, s = "", not = [] } = {}) {
    const want = { s: laneOf(s), turn: String(turn).slice(0, 80), not: Array.isArray(not) ? not : [] };
    const key = stickyKey(u, want.s, want.turn), held = stuck(key);
    const lost = held && !users.get(u)?.has(held.d) ? gone.get(u)?.get(held.d) : null;
    const wait = Math.min(stickyWait, timeout);
    if (lost && usable(lost, want)) await waitFor(u, want, (c) => c.d === held.d, wait);
    else if (!held && conns(u).length && ownLost(u, want)) await waitFor(u, want, (c) => c.s === want.s, wait);
    let c = pick(u, want);
    if (!c && mayReturn(u, want)
      && (await waitFor(u, want, (x) => usable(x, want), Math.min(RECONNECT_MS, timeout)))) c = pick(u, want);
    if (!c) throw new BrowserError(409, "Chrome của người dùng chưa kết nối với Synchro.");
    hold(key, c.d);
    const lane = want.s || c.s, id = ++seq;
    c.lastCall = { s: lane, turn: want.turn, at: Date.now() };
    return new Promise((ok, no) => {
      const t = setTimeout(() => {
        c.pending.delete(id);
        no(new BrowserError(504, "Chrome của người dùng phản hồi quá lâu."));
      }, timeout);
      c.pending.set(id, {
        s: lane, turn: want.turn, ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); },
      });
      send(c, { t: "call", id, a, turn: want.turn, ...(want.s ? { s: want.s } : {}) });
    });
  }
  const info = (u) => {
    const cur = pick(u);
    return {
      connected: !!cur, device: cur?.d ?? null, recent: recent(u, () => true),
      log: logs.get(u) ?? [],
      devices: conns(u).map((c) => ({
        id: c.d, ...c.hello, ...c.status, since: c.at, seen: c.seen, last: c.last, active: c === cur, surface: c.s,
        lanes: !!c.lanes, holds: !!c.holds, lane: c.lane,
      })),
    };
  };
  // Tin cho một làn: tiện ích tách làn nhận qua kết nối nào cũng xử đúng làn đó; bản cũ chỉ nhận khi việc gần nhất của
  // nó đúng là của làn này, nếu không nút Dừng ở web lại dừng việc đang làm cho Desktop. Riêng Dừng thì bản cũ còn nhận
  // khi nó đang chạy dở thao tác của làn này: thà dừng luôn cả bên kia còn hơn báo "đã dừng" mà Chrome vẫn bị bấm tiếp.
  // Vừa nối lại mà chưa có lệnh nào: việc còn dở trong Chrome có thể là của bất kỳ làn nào, nên vẫn gửi.
  // Kết nối vừa rớt thì ghi lại, nối lại là gửi (attach).
  function toLane(u, o, s, turn = "", take = () => true) {
    const now = conns(u);
    const away = [...(gone.get(u)?.values() ?? [])].filter((g) => Date.now() - g.at <= RECENT_MS).map((g) => g.c);
    for (const c of [...now, ...away].filter(take)) {
      const mine = !c.lastCall || (c.lastCall.s === s && (!turn || c.lastCall.turn === turn))
        || (o.t === "stop" && [...c.pending.values()].some((p) => p.s === s));
      if (s && !c.lanes && !mine) continue;
      const m = { ...o, ...(s ? { s } : {}), ...(turn ? { turn } : {}) };
      c.owed.push(m);
      send(c, m);
    }
  }
  const notify = (u, o) => toLane(u, o, "");
  // turn: chỉ lượt đó (nút Dừng của một đoạn chat). Tiện ích trước bản 1.2 không đọc turn mà dừng cả làn, nên khi làn
  // đó còn lượt khác đang dở thì không báo nó: thà thao tác cuối chạy nốt còn hơn cắt ngang đoạn chat khác.
  function stop(u, s = "", turn = "") {
    const mine = (x) => (!s || x.s === s) && (!turn || x.turn === turn);
    const shared = turn && [...sticky].some(([k, v]) =>
      k.startsWith(`${u}|${s}|`) && k !== stickyKey(u, s, turn) && Date.now() - v.at < STICKY_MS);
    toLane(u, { t: "stop" }, s, turn, (c) => c.oneTurn || !shared);
    for (const w of [...(waiting.get(u) ?? [])]) if (mine(w)) w.stop();
    for (const c of conns(u)) reject(c, mine, bySynchro);
  }
  function release(u, s = "", turn = "") {
    for (const k of [...sticky.keys()]) {
      if (s && turn ? k === stickyKey(u, s, turn) : !s && k.startsWith(`${u}|`)) sticky.delete(k);
    }
    toLane(u, { t: "release" }, s, turn);
    // Lượt đã hết trong lúc thao tác của nó còn đợi Chrome nối lại: nối lại rồi cũng không được chạy.
    for (const w of [...(waiting.get(u) ?? [])]) if (turn && w.turn === turn && (!s || w.s === s)) w.stop(byEnd());
  }
  // Nút Tạm dừng / Tiếp tục ở Synchro. Kết nối đang mất thì không ghi lại để gửi sau: nối lại rồi mới đứng yên thì người
  // dùng không hiểu vì sao. Trả lời có tiện ích nào nhận không (bản trước 1.2.2 không biết lệnh này).
  function pause(u, s, on) {
    const to = conns(u).filter((c) => c.holds);
    for (const c of to) send(c, { t: on ? "pause" : "resume", ...(s ? { s } : {}) });
    return to.length > 0;
  }
  // Gỡ thiết bị: đóng kết nối của thiết bị đó (vé cũ hết hạn sau một phút, tiện ích không lấy được vé mới).
  const kick = (u, d) => {
    logs.set(u, (logs.get(u) ?? []).filter((x) => x.d !== d));
    for (const [k, x] of [...sticky]) if (x.d === d && k.startsWith(`${u}|`)) sticky.delete(k);
    gone.get(u)?.delete(d);
    const c = users.get(u)?.get(d);
    if (c) { c.kicked = true; send(c, { t: "bye", reason: "revoked" }); c.ws.close(4001, "revoked"); }
  };

  // Máy chủ Next gọi (đã kiểm tra khóa Bearer).
  async function http(b) {
    const u = String(b.u), s = laneOf(b.s), turn = String(b.turn ?? "").slice(0, 80);
    switch (b.op) {
      case "call":
        return call(u, b.a && typeof b.a === "object" ? b.a : {}, {
          turn, s, not: b.not, timeout: Math.min(Number(b.timeout) || 90_000, 300_000),
        });
      case "status": return info(u);
      case "stop": stop(u, s, turn); return { ok: true };
      case "release": release(u, s, turn); return { ok: true };
      case "pause": case "resume": return { ok: pause(u, s, b.op === "pause") };
      case "kick": kick(u, String(b.d ?? "")); return { ok: true };
      default: throw new BrowserError(400, "Thao tác không hợp lệ.");
    }
  }
  return { attach, call, info, notify, stop, release, pause, kick, http };
}
