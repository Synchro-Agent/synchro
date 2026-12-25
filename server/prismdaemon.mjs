// SPDX-License-Identifier: GPL-3.0-only
// Tiến trình daemon Obsidian Prism của MỘT tài khoản (máy chủ Synchro, server/codeprism.ts mở tiến trình này).
//
// Trên PC, daemon của Prism là một tiến trình Node chạy dưới tài khoản người dùng: thư mục nhà của người đó
// (~/.gemini/… cho bản nháp ô soạn, proxy, hồ sơ AI, bộ đệm mức dùng, trạng thái lưu trữ), thư mục cài plugin
// (config.json, nhật ký, bản sao lưu), và nối vào cửa sổ Antigravity qua Chrome DevTools Protocol. Ở đây Levitate là
// chủ nhà, nên mỗi tài khoản đang mở /code có đúng một tiến trình như vậy, chạy PrismDaemon của cây vendored
// (vendor/obsidian-prism) không sửa dòng nào, và máy chủ cấp cho nó đúng những gì một máy cấp:
//   - thư mục nhà = <DATA>/code-prism/<userId>/home, thư mục tạm = …/tmp (HOME/USERPROFILE/TMPDIR của tiến trình), nên
//     mọi tệp upstream ghi theo os.homedir() là của riêng tài khoản này;
//   - thư mục cài = ~/.gemini/config/plugins/obsidian-prism của thư mục nhà đó, như bộ cài upstream (config.json thật
//     của tài khoản, mã là liên kết tới cây vendored);
//   - các tab /code là các target CDP: phiên CDP là CdpSession của chính upstream (src/cdp/transport.cjs), ổ cắm bên
//     dưới là kênh IPC tới máy chủ Next (server/prismtransport.ts giữ phần "trình duyệt").
// Máy này không có những thứ một máy chủ web không được làm thay người dùng: mở tiến trình (mở thư mục, mở trình soạn,
// chạy git hay bộ cài) và tự gọi mạng ra ngoài (kiểm tra / tải bản cập nhật, gói mở rộng, DLC). Các lệnh đó bị từ chối
// như hệ điều hành từ chối (lỗi ERR_ACCESS_DENIED), nên upstream đi đúng nhánh lỗi của nó và trang nhận câu báo lỗi do
// chính upstream soạn (withDockHumanError, 9 ngôn ngữ). Riêng các tính năng AI (thẻ AI của Dock, dịch suy nghĩ, gợi ý
// câu nhắn, viết lại câu nhắn) gọi mạng bằng khóa nhà cung cấp của chính người dùng: server/prismnet.mjs giữ đích đến,
// server/prismsecretfs.mjs mã hóa tệp chứa khóa. Khóa chung của máy chủ không bao giờ có mặt trong tiến trình này.
//
// Vòng lặp daemon của upstream (daemon-loop.mjs: tìm cổng gỡ lỗi, liệt kê trang, khởi động lại Antigravity) không chạy:
// tab mở thì attachTarget, tab đi thì đóng phiên, và định kỳ verifyAndHealEntry từng tab với khoảng nghỉ do chính
// DaemonLoop._computeNextPollDelayMs tính. Không gọi daemon.start() vì start() chạm máy (khóa pid, theo dõi tệp cổng).
//
// Binding: mọi binding daemon đặt đều đi vào RpcDispatcher của upstream (Dock qua handlePrismDockBinding với các hàm
// kiểm ngữ cảnh của chính rpc-dispatcher), trừ những binding mà phần xử lý cần một cầu chưa có trên web (danh sách
// HELD bên dưới, kèm lý do); lần gọi chúng bị giữ lại và ghi nhận, trang không nhận trả lời như khi daemon chưa xử lý.
//
// Tệp của người dùng không nằm trên máy chủ mà trong máy của người dùng (container workspace của phiên). Phần upstream
// đọc tệp đó (diff trong lượt: inline-diff-service.mjs) được nạp qua mô-đun cầu (server/prismhooks.mjs,
// server/prisminlinediff.mjs): máy chủ chạy chính mã upstream đó trong máy của người dùng. Để biết máy / phiên nào,
// mỗi lần giao binding mang theo đích (tab) gọi nó, như daemon trên PC biết cửa sổ nào gọi. Cổng xem tệp Omni
// (omni-server.mjs) cũng vậy: nó chạy nguyên trong tiến trình này, tệp đọc qua server/prismomnifs.mjs, trang tới nó qua
// route cùng origin của Synchro (server/prismomni.mjs).
//
// Giao thức IPC (máy chủ → tiến trình): init, targets (danh sách tab), msg/sclose (tin CDP từ tab tới một phiên),
// call (thao tác của máy chủ: state, migrate, stop), wsret (kết quả việc chạy trong máy của người dùng). Tiến trình →
// máy chủ: ready, sopen/send/sclose (phiên CDP mở, gửi lệnh, đóng), ret (kết quả call), ws (xin chạy một việc của
// upstream trong máy của người dùng), omni (cổng loopback của Omni, 0 là đã dừng), fatal.
import cp from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire, register, syncBuiltinESMExports } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { installNetGate, localPorts } from "./prismnet.mjs";
import { installSecretFs } from "./prismsecretfs.mjs";
import { START_LOOK } from "./prismlook.mjs";

/** Ngữ cảnh của lần giao binding đang xử lý: wsUrl là tab gọi, net cho biết việc này được gọi mạng. */
const callerOf = new AsyncLocalStorage();

// ── Máy của daemon: không mở tiến trình, chỉ tính năng AI gọi mạng ───────────────────────────────────────────────
/** Các lần upstream định mở tiến trình hay nối mạng (đều bị từ chối), cho kiểm kê. */
const refused = { exec: [], net: [] };
const deny = (kind, what) => {
  const list = refused[kind];
  list.push({ t: Date.now(), what: String(what).slice(0, 200) });
  if (list.length > 100) list.splice(0, list.length - 100);
  const e = new Error(kind === "exec"
    ? `Access to this API has been restricted: máy chủ Synchro không mở tiến trình cho Prism (${what})`
    : `Access to this API has been restricted: daemon Prism trên máy chủ Synchro không gọi mạng ra ngoài (${what})`);
  e.code = "ERR_ACCESS_DENIED";
  return e;
};
for (const k of ["exec", "execFile", "execFileSync", "execSync", "fork", "spawn", "spawnSync"]) {
  cp[k] = (cmd) => { throw deny("exec", `${k} ${typeof cmd === "string" ? path.basename(cmd) : "?"}`); };
}
// Bảng tiến trình của máy này rỗng: Prism không thấy tiến trình nào của máy chủ (tiến trình của Synchro, hay CLI của
// người dùng khác cùng chạy dưới một tài khoản hệ điều hành). Lệnh liệt kê tiến trình / cổng (ps, lsof, tasklist,
// netstat) trả về bảng rỗng như một máy không có tiến trình nào khớp, không mở tiến trình nào; /proc không liệt kê
// tiến trình nào. Nhờ vậy phần tìm máy chủ ngôn ngữ cục bộ của upstream (discovery.mjs) đi đúng nhánh "không thấy" của
// nó, và client máy chủ ngôn ngữ của upstream dùng dịch vụ hội thoại trên trang của tab (renderer-proxy), như cửa sổ
// chủ nhà không có máy chủ ngôn ngữ chạy riêng. Mọi lệnh khác vẫn bị từ chối như trên.
const LISTING = new Set(["ps", "lsof", "tasklist", "tasklist.exe", "netstat", "netstat.exe"]);
const listingOf = (k, cmd) => {
  const name = path.basename(String(k === "exec" ? String(cmd).trim().split(/\s+/)[0] : cmd));
  if (!LISTING.has(name)) throw deny("exec", `${k} ${name}`);
  refused.listed = (refused.listed ?? 0) + 1;
};
for (const k of ["exec", "execFile"]) {
  const empty = (cmd, ...rest) => {
    listingOf(k, cmd);
    const cb = rest.find((a) => typeof a === "function");
    process.nextTick(() => cb?.(null, "", ""));
  };
  empty[promisify.custom] = async (cmd) => { listingOf(k, cmd); return { stdout: "", stderr: "" }; };
  cp[k] = empty;
}
const readdir0 = fsp.readdir;
fsp.readdir = (p, ...rest) => (path.resolve(String(p)) === "/proc" ? Promise.resolve([]) : readdir0(p, ...rest));
// RAM trống của máy này không phải của máy người dùng: để upstream đọc được thì thẻ dọn bộ nhớ của nó báo máy của họ
// sắp hết RAM trong khi đó là máy chủ dùng chung. Không đo được thì os-memory-probe.mjs trả null và bỏ dòng đó.
const readFile0 = fsp.readFile;
fsp.readFile = (p, ...rest) => (String(p) === "/proc/meminfo"
  ? Promise.reject(Object.assign(new Error("ENOENT: máy chủ Synchro không báo RAM cho Prism"), { code: "ENOENT" }))
  : readFile0(p, ...rest));
os.freemem = () => NaN;
const NET_APIS = [[http, ["request", "get"]], [https, ["request", "get"]], [net, ["connect", "createConnection"]],
  [tls, ["connect"]]];
for (const [mod, keys] of NET_APIS) {
  for (const k of keys) {
    const real = mod[k];
    mod[k] = (...args) => {
      const a = args[0];
      if (!callerOf.getStore()?.net) throw deny("net", `${k} ${typeof a === "string" ? a : a?.host ?? ""}`);
      return real.apply(mod, args);
    };
  }
}
// fetch của Node (undici) không đi qua http/https: từ chối riêng, cùng dạng lỗi fetch báo khi không nối được.
const fetch0 = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (callerOf.getStore()?.net) return fetch0(url, init);
  throw new TypeError("fetch failed", { cause: deny("net", `fetch ${String(url?.url ?? url).slice(0, 120)}`) });
};
// import { execFile } from 'node:child_process' của các mô-đun ESM upstream nhận đúng các hàm trên.
syncBuiltinESMExports();

// ── Kênh IPC tới máy chủ ─────────────────────────────────────────────────────────────────────────────────────────
const post = (m) => {
  if (!process.connected) return;
  try { process.send(m); }
  catch (e) { process.stderr.write(`[prism-daemon] không gửi được về máy chủ: ${e?.message ?? e}\n`); }
};

// Binding mà phần xử lý của upstream cần một cầu chưa có trên web (tên hằng trong cdp.js / constants.mjs → lý do).
const HELD = new Map([
  // Chế độ Chat hai cực gửi tin và đổi quyền dự án qua dịch vụ live của chủ nhà gốc (live-host-adapter.mjs), Levitate
  // không có dịch vụ đó nên tin gửi đi không tới đâu. Phần Spark của nó liệt kê, chép và tạo thư mục trên ổ đĩa của máy
  // chạy daemon: ở đây là máy chủ dùng chung. Giữ cả binding thì trang không nhận trạng thái của dịch vụ, và chính
  // sidebar-client.js giữ nguyên thanh bên của chủ nhà (canEngageStudioSidebar), với mọi tài khoản như nhau.
  ["SIDEBAR_BINDING", "chế độ Chat hai cực của thanh bên cần dịch vụ live của chủ nhà gốc (live-host-adapter)"],
]);

// Việc được gọi mạng (server/prismnet.mjs): ba kênh AI, và các hành động hồ sơ AI của Dock (thử kết nối, lấy danh sách
// mô hình, chẩn đoán bản dịch). Mọi việc khác của daemon không có mạng.
const NET_BINDINGS = new Set(["THOUGHT_BINDING", "SUGGESTER_BINDING", "PROMPT_ENHANCER_BINDING"]);
const NET_DOCK = /^(?:llm|thought|suggester)-/;
const mayUseNet = (route, payload) => NET_BINDINGS.has(route.key)
  || (route.key === "PRISM_DOCK_BINDING" && NET_DOCK.test(bindingAction(bindingRequest(payload))));

// Ảnh nền (Ch7) đi vào phần xử lý của upstream (wallpaper-service, recipe/preset, request-runtime-bundle,
// request-hud-bundle, đổi sáng/tối). Riêng lần gọi đưa một đường dẫn tệp hay thư mục của máy vào cấu hình (ảnh nền từ
// tệp trên máy nhập tay, thư viện Steam) thì bị giữ: trên PC đó là ổ đĩa của chính người dùng, còn ở đây máy của daemon
// là máy chủ Synchro dùng chung, và upstream đọc rồi trả nội dung tệp đó cho trang (get-media-blob). Trên web mục này
// không áp dụng; hộp chọn tệp (pick-media) vẫn đi vào upstream vì nó chỉ mở hộp chọn của hệ điều hành, mà
// máy này từ chối mở tiến trình, nên trang nhận câu báo của chính upstream. Lần gọi bị giữ thì cầu của upstream trong
// trang tự báo hết giờ (rpc-timeout); chủ nhà nói lý do ngay bằng thông báo của mình (tin "na").
const PATH_KEYS = new Set(["path", "mediaPath", "authorizedRoot"]);
/** Payload có một khóa đường dẫn mang giá trị khác rỗng (ở mọi độ sâu). */
function carriesMachinePath(v, depth = 0) {
  if (!v || typeof v !== "object" || depth > 6) return false;
  for (const [k, x] of Object.entries(v)) {
    if (PATH_KEYS.has(k) && typeof x === "string" && x.trim()) return true;
    if (x && typeof x === "object" && carriesMachinePath(x, depth + 1)) return true;
  }
  return false;
}
const HELD_WHEN = new Map([
  ["WALLPAPER_BINDING", {
    why: "ảnh nền từ tệp hay thư mục trên máy (đường dẫn nhập tay, thư viện Steam): máy của daemon là máy chủ Synchro",
    test: (req) => carriesMachinePath(req),
  }],
]);

// Việc của ảnh nền không bị giữ nhưng chỉ chạy được trên máy của chính người dùng: hộp chọn tệp, tìm thư viện Steam.
const LOCAL_ONLY = new Set(["pick-media", "detect-steam"]);
// Nhập gói từ đường dẫn .zip gõ tay trong Dock: tệp đó cũng nằm trên máy của người dùng, không phải máy của daemon.
const ZIP_IMPORT = "dlc-import-zip";
/** Lần gọi này là một việc không áp dụng trên web: tên việc để chủ nhà nói lý do, hay "". */
const notHere = (route, payload, held) => {
  if (route?.key === "SIDEBAR_BINDING") return "chat";
  const action = bindingAction(bindingRequest(payload));
  if (route?.key === "PRISM_DOCK_BINDING" && action === ZIP_IMPORT) return "wallpaper";
  return route?.key === "WALLPAPER_BINDING" && (held || LOCAL_ONLY.has(action)) ? "wallpaper" : "";
};

let daemon = null;
let routes = new Map();
const heldSeen = new Map();
const forwardedSeen = new Map();

/** Ổ cắm của một phiên CDP: phần giao diện WebSocket mà CdpSession của upstream dùng, đi qua IPC. */
class IpcSocket {
  constructor(sid, wsUrl) { this.sid = sid; this.wsUrl = wsUrl; this.closed = false; this.ls = new Map(); }
  addEventListener(type, f, o) {
    let s = this.ls.get(type);
    if (!s) this.ls.set(type, (s = new Set()));
    s.add({ f, once: Boolean(o?.once) });
  }
  removeEventListener(type, f) {
    for (const h of this.ls.get(type) ?? []) if (h.f === f) this.ls.get(type).delete(h);
  }
  fire(type, e) {
    for (const h of [...(this.ls.get(type) ?? [])]) {
      if (h.once) this.ls.get(type).delete(h);
      try { h.f(e); } catch (err) { process.stderr.write(`[prism-daemon] lỗi trong bộ nghe CDP ${type}: ${err}\n`); }
    }
  }
  send(raw) {
    if (this.closed) throw new Error("socket closed");
    post({ t: "send", sid: this.sid, raw });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    sockets.delete(this.sid);
    post({ t: "sclose", sid: this.sid });
    this.fire("close", {});
  }
}
const sockets = new Map();
let sidSeq = 0;

/** Payload của một binding đã đọc (null: không phải JSON). */
function bindingRequest(payload) {
  if (typeof payload !== "string") return null;
  try { return JSON.parse(payload); }
  catch (e) {
    process.stderr.write(`[prism-daemon] payload binding không đọc được, coi như bị giữ: ${e}\n`);
    return null;
  }
}
/** Tên hành động trong payload của một binding. */
const bindingAction = (req) => String(req?.action ?? "");

/** Lần gọi này có bị giữ không (binding giữ hẳn, hay binding giữ theo nội dung). */
function isHeld(route, payload) {
  if (!route) return false;
  if (route.held) return true;
  if (!route.when) return false;
  const req = bindingRequest(payload);
  return !req || route.when.test(req);
}

/** Hai hành động của Dock dùng đĩa của máy chạy daemon; ở đây đó là máy chủ, nên đổi tham số trước khi giao upstream:
 *  - Xuất cấu hình: trên PC ghi tệp vào thư mục Tải xuống. Xin upstream trả nội dung thay vì ghi tệp (writeFile: false
 *    của chính config-export); Dock nhận câu trả lời đó thì tự tải tệp xuống trong trình duyệt.
 *  - Nhập gói .zip theo đường dẫn: bỏ trống đường dẫn, upstream trả lỗi invalid_zip_path của chính nó. Để nguyên thì
 *    câu lỗi cho biết một tệp trên máy chủ có hay không. */
const DOCK_ARGS = { "config-export": { writeFile: false }, [ZIP_IMPORT]: { zipPath: "", path: "" } };
function dockOnServer(routeKey, m) {
  if (routeKey !== "PRISM_DOCK_BINDING") return null;
  const req = bindingRequest(m?.params?.payload);
  const args = Object.hasOwn(DOCK_ARGS, bindingAction(req)) ? DOCK_ARGS[bindingAction(req)] : null;
  if (!args) return null;
  // Tham số của hành động nằm trong payload, input hay ngay mức ngoài (handlePrismDockBinding đọc theo thứ tự đó).
  const inner = Object.fromEntries(["payload", "input"].filter((k) => req[k] && typeof req[k] === "object")
    .map((k) => [k, { ...req[k], ...args }]));
  const payload = JSON.stringify({ ...req, ...args, ...inner });
  return JSON.stringify({ ...m, params: { ...m.params, payload } });
}

/** Tin CDP từ tab tới phiên sid. Binding bị giữ thì dừng ở đây (ghi nhận), như daemon chưa đăng ký xử lý nó. */
function deliver(sid, data) {
  const s = sockets.get(sid);
  if (!s || s.closed) return;
  if (data.includes('"Runtime.bindingCalled"')) {
    let m = null;
    try { m = JSON.parse(data); } catch (e) { process.stderr.write(`[prism-daemon] tin CDP hỏng: ${e}\n`); return; }
    const name = String(m?.params?.name ?? "");
    const route = routes.get(name);
    const held = isHeld(route, m?.params?.payload);
    const seen = held ? heldSeen : forwardedSeen;
    seen.set(name, (seen.get(name) ?? 0) + 1);
    const what = notHere(route, m?.params?.payload, held);
    if (what) post({ t: "na", wsUrl: s.wsUrl, what });
    if (!route || held) return;
    // Bộ xử lý của upstream chạy trong ngữ cảnh này (cả phần bất đồng bộ), nên mô-đun cầu biết tab nào gọi.
    callerOf.run({ wsUrl: s.wsUrl, net: mayUseNet(route, m?.params?.payload) },
      () => s.fire("message", { data: dockOnServer(route.key, m) ?? data }));
    return;
  }
  s.fire("message", { data });
}

// ── Việc chạy trong máy của người dùng ────────────────────────────────────────────────────────────────────────────
// Máy của người dùng có thể đang khởi động (container ngủ): đủ lâu cho lần đầu, bộ xử lý upstream vẫn có hạn riêng.
const WS_CALL_MS = 30_000;
let wsSeq = 0;
const wsCalls = new Map();
function wsCall(op, args) {
  if (!process.connected) return Promise.reject(new Error("mất kết nối tới máy chủ Synchro"));
  const id = ++wsSeq;
  return new Promise((ok, no) => {
    const timer = setTimeout(() => {
      wsCalls.delete(id);
      no(new Error(`máy chủ không trả lời việc ${op} trong máy của người dùng`));
    }, WS_CALL_MS);
    wsCalls.set(id, { ok, no, timer });
    post({ t: "ws", id, op, args });
  });
}
function wsReturn(m) {
  const c = wsCalls.get(m.id);
  if (!c) return;
  wsCalls.delete(m.id);
  clearTimeout(c.timer);
  if (m.ok) c.ok(m.v); else c.no(new Error(m.e ?? "máy chủ báo lỗi không kèm nội dung"));
}
globalThis.__synPrismWorkspace = {
  where: () => callerOf.getStore() ?? null, call: wsCall,
  // Cổng xem tệp Omni (server/prismomni.mjs): địa chỉ công khai báo cho trang, cổng loopback báo cho máy chủ, và chạy
  // một việc không gắn với tab nào.
  omniBase: "", omniPort: (port) => post({ t: "omni", port }), detached: (f) => callerOf.run(null, f),
};

// ── Các tab (target) và vòng soát ────────────────────────────────────────────────────────────────────────────────
/** wsUrl → { desc, live } do máy chủ báo. */
let targets = new Map();
const attaching = new Set();
let healTimer = null;
let stopped = false;

function scheduleHeal(delayMs) {
  if (stopped || !daemon) return;
  if (healTimer) clearTimeout(healTimer);
  let next = delayMs;
  if (next === undefined) {
    try { next = daemon.daemonLoop._computeNextPollDelayMs(); }
    catch (e) { process.stderr.write(`[prism-daemon] tính khoảng soát hỏng: ${e}\n`); next = 3000; }
  }
  healTimer = setTimeout(() => void heal(), next);
}
// Như một vòng của DaemonLoop upstream sau khi liệt kê trang: target chưa có phiên thì attachTarget, có rồi thì
// verifyAndHealEntry; phiên của target đã đi thì đóng. Phiên tự đóng (vd. soát hỏng giữa hai lần tải trang) được gắn
// lại ở vòng sau, như upstream gắn lại khi trang vẫn còn trong danh sách.
async function heal() {
  healTimer = null;
  if (stopped || !daemon) return;
  const reg = daemon.sessionRegistry;
  for (const [wsUrl, e] of reg.sessions) {
    if (!targets.has(wsUrl)) { e.session.close(); reg.sessions.delete(wsUrl); }
  }
  const live = [...targets.values()].filter((t) => t.live);
  const res = await Promise.allSettled(live.map(({ desc }) => {
    const wsUrl = desc.webSocketDebuggerUrl;
    const e = reg.sessions.get(wsUrl);
    if (e && !e.session.closed) return daemon.verifyAndHealEntry(e);
    if (attaching.has(wsUrl)) return null;
    attaching.add(wsUrl);
    return daemon.attachTarget(desc).finally(() => attaching.delete(wsUrl));
  }));
  for (const r of res) {
    if (r.status !== "rejected") continue;
    process.stderr.write(`[prism-daemon] gắn hoặc soát tab hỏng: ${r.reason?.stack ?? r.reason}\n`);
  }
  if (targets.size > 0) scheduleHeal();
}

// ── Khởi động ────────────────────────────────────────────────────────────────────────────────────────────────────
/** config.json của tài khoản: chưa có thì tạo như bộ cài upstream tạo cho bản cài mới (tools/install-plugin.cjs),
 *  cộng các hiệu ứng mở sẵn. Đã có thì không đụng tới: người dùng tắt gì thì giữ tắt. */
function ensureAccountConfig(rootDir, fresh) {
  const file = path.join(rootDir, "config.json");
  if (!fs.existsSync(file)) {
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(fresh(START_LOOK), null, 2) + "\n", { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  return file;
}

async function init(o) {
  // Trước khi nạp mã upstream: tệp chứa khóa được mã hóa bằng khóa của tài khoản, mọi ổ cắm đi qua cửa mạng.
  installSecretFs(Buffer.from(String(o.secretKey ?? ""), "base64"));
  // import { readFileSync } from 'node:fs' của các mô-đun ESM upstream cũng nhận đúng các hàm vừa thay.
  syncBuiltinESMExports();
  const guard = await import(pathToFileURL(path.join(o.tree, "src", "security", "net-guard.mjs")).href);
  installNetGate({ guard, ports: localPorts(o.localPorts),
    onRefuse: (to) => deny("net", `nối tới ${to}`) });
  const { createPrismBuildRoot } = await import("./prismbuild.mjs");
  const req = createRequire(path.join(o.tree, "cdp.js"));
  const schema = req("./src/config/schema.cjs");
  const { CdpSession } = req("./src/cdp/transport.cjs");
  globalThis.__synPrismWorkspace.omniBase = String(o.omniBase ?? "");
  // Trước khi nạp daemon upstream: phần đọc tệp của người dùng nhận mô-đun cầu (server/prismhooks.mjs).
  const here = path.dirname(fileURLToPath(import.meta.url));
  const up = (...p) => pathToFileURL(path.join(o.tree, ...p)).href;
  const own = (f) => pathToFileURL(path.join(here, f)).href;
  register(own("prismhooks.mjs"), {
    data: { real: up("src", "daemon", "inline-diff-service.mjs"), bridge: own("prisminlinediff.mjs"),
      omni: up("vendor", "omni-viewer", "omni-server.mjs"), omniBridge: own("prismomni.mjs"),
      omniFs: own("prismomnifs.mjs") },
  });
  const constants = await import(pathToFileURL(path.join(o.tree, "src", "daemon", "constants.mjs")).href);
  const { PrismDaemon } = await import(pathToFileURL(path.join(o.tree, "src", "daemon", "index.mjs")).href);
  const configFile = ensureAccountConfig(o.rootDir, schema.createFreshInstallConfig);
  const root = createPrismBuildRoot({ configFile, localeHint: o.localeHint, tree: o.tree });
  // Bảng định tuyến sinh từ các hằng *_BINDING mà cdp.js và constants.mjs của daemon xuất (không gõ tay tên binding).
  routes = new Map();
  for (const src of [root.cdp, constants]) {
    for (const [k, name] of Object.entries(src)) {
      if (!k.endsWith("_BINDING") || typeof name !== "string") continue;
      routes.set(name, { key: k, held: HELD.has(k), why: HELD.get(k) ?? "", when: HELD_WHEN.get(k) ?? null });
    }
  }
  const cdp = {
    ...root.cdp,
    // Phần "phiên" của cdp.js thay bằng kênh IPC: CdpSession chính là lớp của upstream. Không có phiên mức trình duyệt
    // (khám phá target): máy chủ báo danh sách tab.
    CdpSession: {
      connect: async (wsUrl) => {
        if (!targets.get(wsUrl)?.live) throw new Error("CDP connect failed");
        const sid = ++sidSeq;
        const s = new IpcSocket(sid, wsUrl);
        sockets.set(sid, s);
        post({ t: "sopen", sid, wsUrl });
        return new CdpSession(s);
      },
    },
    listPages: async () => [...targets.values()].map((t) => t.desc),
    listSwarmTargets: async () => [],
    getBrowserWsUrl: async () => null,
  };
  daemon = new PrismDaemon({ rootDir: o.rootDir, enableAutoUpdateTimer: false, enableStorageGuardTimer: false });
  daemon._cdp = cdp;
  const services = daemon.channelOrchestrator.services;
  services.markStarted();
  // Như lúc DaemonLoop.start của upstream khởi động (daemon-loop.mjs, sau _rebuildBundle): ảnh nền tắt trong cấu hình
  // thì dịch vụ ảnh nền đứng yên; bật thì mở máy chủ studio của nó (cổng loopback của máy này, phát ảnh master mà
  // đường truyền đổi sang blob: cho trang web, server/prismtransport.ts).
  if (root.cdp.readConfig?.()?.features?.wallpaper === false) services._wallpaperStopped = true;
  else void services.startWallpaperStudioServer?.()?.catch?.((e) => {
    process.stderr.write(`[prism-daemon] không mở được máy chủ studio ảnh nền: ${e?.message ?? e}\n`);
  });
  daemon.running = true;
  post({ t: "ready", pid: process.pid, home: process.env.HOME ?? "", configFile });
}

/** Các khóa người dùng đã chọn ở kho cũ trong trình duyệt: chỉ khóa hợp lệ theo schema upstream, ghi như binding cài
 *  đặt ghi (updateConfigBatchWithResult) rồi giao lại cho mọi tab. */
async function migrate(entries) {
  const cdp = daemon._cdp;
  const ok = {}, rejected = [];
  for (const [k, v] of Object.entries(entries && typeof entries === "object" ? entries : {})) {
    if (cdp.validateConfigEntry(k, v)) ok[k] = v; else rejected.push(k);
  }
  if (!Object.keys(ok).length) return { ok: true, applied: [], rejected };
  const res = daemon.channelOrchestrator.updateConfigBatchWithResult(ok);
  if (!res.ok) return { ok: false, applied: [], rejected, error: res.error ?? "config_write_failed" };
  await daemon.broadcastConfigRefresh();
  return { ok: true, applied: Object.keys(ok), rejected };
}

function state() {
  const reg = daemon?.sessionRegistry;
  return {
    pid: process.pid,
    home: process.env.HOME ?? "",
    sessions: reg ? reg.sessions.size : 0,
    sockets: sockets.size,
    routes: Object.fromEntries([...routes].map(([n, r]) => [n, r.held
      ? `held: ${r.why}`
      : r.when ? `forwarded (giữ: ${r.when.why})` : "forwarded"])),
    heldBindings: [...heldSeen.keys()].sort(),
    forwardedCalls: Object.fromEntries(forwardedSeen),
    refused: { exec: refused.exec.length, net: refused.net.length, listed: refused.listed ?? 0,
      last: [...refused.exec, ...refused.net].slice(-20) },
  };
}

let stopping = null;
function stop() {
  stopping ??= (async () => {
    stopped = true;
    if (healTimer) clearTimeout(healTimer);
    for (const s of [...sockets.values()]) s.close();
    // Đúng lối dừng của chế độ --once của upstream: không lưu trữ hội thoại khi thoát.
    if (daemon) await daemon.stop(false, { skipAutoArchive: true });
  })();
  return stopping;
}

process.on("message", (m) => {
  if (!m || typeof m !== "object") return;
  switch (m.t) {
    case "init":
      init(m).catch((e) => {
        post({ t: "fatal", error: String(e?.stack ?? e) });
        process.exitCode = 1;
        process.disconnect?.();
      });
      return;
    case "targets":
      targets = new Map(m.list.map((t) => [t.desc.webSocketDebuggerUrl, t]));
      scheduleHeal(0);
      return;
    case "msg": deliver(m.sid, m.data); return;
    case "wsret": wsReturn(m); return;
    case "sclose": {
      const s = sockets.get(m.sid);
      if (s && !s.closed) { s.closed = true; sockets.delete(m.sid); s.fire("close", {}); }
      return;
    }
    case "call": {
      const run = m.op === "state" ? Promise.resolve(state())
        : m.op === "migrate" ? migrate(m.args?.entries)
        : m.op === "stop" ? stop().then(() => ({ ok: true }))
        : Promise.reject(new Error(`thao tác lạ: ${m.op}`));
      run.then((v) => post({ t: "ret", id: m.id, ok: true, v }),
        (e) => post({ t: "ret", id: m.id, ok: false, e: String(e?.message ?? e) }));
      return;
    }
    default:
      process.stderr.write(`[prism-daemon] tin lạ từ máy chủ: ${m.t}\n`);
  }
});
// Máy chủ đi (tắt, khởi động lại) thì daemon dừng theo, như daemon upstream dừng khi Antigravity đóng hẳn.
process.on("disconnect", () => { void stop().finally(() => process.exit(0)); });
// Mã fire-and-forget của upstream có thể để lọt Promise bị từ chối (vd. tab vừa đóng): ghi lại, daemon chạy tiếp.
process.on("unhandledRejection", (e) => {
  process.stderr.write(`[prism-daemon] Promise bị từ chối không ai bắt: ${e?.stack ?? e}\n`);
});
