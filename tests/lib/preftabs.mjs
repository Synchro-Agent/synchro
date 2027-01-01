// Trình duyệt giả cho bài thử lựa chọn theo tài khoản: mỗi trình duyệt có một localStorage và đồng hồ riêng, mỗi thẻ là
// một bản nạp riêng của ĐÚNG mã trang (ui/prefsync.ts, store.tsx, userscope.ts), như hai thẻ thật dùng chung một kho.
// Đồng hồ chờ chạy nhanh gấp 20 lần; mạng của từng trình duyệt tắt được.
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadTs, madeDirs } from "./ts.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { renderToStaticMarkup } = req("react-dom/server");
const { createElement } = req("react");
const SPEED = 20, tabs = (globalThis.__prefTabs = {});
let made = null, seq = 0;
const NAMES = "localStorage, sessionStorage, window, document, fetch, setTimeout, clearTimeout, matchMedia, Date";

/** handle({ method, path, body }, trình duyệt) → { status, json }. lang: ngôn ngữ của trình duyệt. skew: đồng hồ lệch
 *  bao nhiêu ms. */
export function browser(handle, { lang = "vi", skew = 0 } = {}) {
  const store = new Map(), open = [], self = { online: true, blocked: false, delay: 0, sent: [], store, skew,
    session: "" };
  const guard = () => { if (self.blocked) throw new Error("bị chặn"); };
  const storageOf = (tab) => {
    const ping = (key) => { for (const t of open) if (t !== tab) queueMicrotask(() => t.fire("storage", { key })); };
    const api = {
      getItem: (k) => { guard(); return store.has(k) ? store.get(k) : null; },
      setItem: (k, v) => { guard(); const old = store.get(k); store.set(k, String(v)); if (old !== String(v)) ping(k);
      },
      removeItem: (k) => { guard(); if (store.delete(k)) ping(k); },
      key: (i) => [...store.keys()][i] ?? null,
      get length() { return store.size; },
    };
    // Object.keys(localStorage) của trình duyệt trả tên khóa.
    return new Proxy(api, { ownKeys: () => [...store.keys()],
      getOwnPropertyDescriptor: (_, k) => ({ enumerable: true, configurable: true, value: store.get(k) }) });
  };
  self.tab = async () => {
    const id = `t${++seq}`, ls = {}, listen = (n, f) => (ls[n] ??= []).push(f);
    const t = { fire: (n, e = {}) => (ls[n] ?? []).forEach((f) => f(e)), themes: [] };
    class Clock extends Date { static now() { return Date.now() + self.skew; } }
    tabs[id] = {
      localStorage: storageOf(t), sessionStorage: { getItem: () => null, setItem() {}, removeItem() {}, length: 0 },
      window: { addEventListener: listen, removeEventListener() {} },
      document: { hidden: false, addEventListener: listen, documentElement: { dataset: { lang0: lang } } },
      setTimeout: (f, ms) => setTimeout(f, ms / SPEED), clearTimeout, matchMedia: () => ({ matches: false }),
        Date: Clock,
      fetch: async (url, o = {}) => {
        const body = o.body ? JSON.parse(o.body) : undefined;
        if (!self.online) throw new TypeError("Failed to fetch");
        self.sent.push({ method: o.method ?? "GET", body });
        const r = await handle({ method: o.method ?? "GET", path: url, body }, self);
        if (self.delay) await new Promise((y) => setTimeout(y, self.delay));
        return { ok: r.status < 400, status: r.status, json: async () => structuredClone(r.json) };
      },
    };
    if (!made) { await loadTs(["prefsync", "userscope"]); made = madeDirs.at(-1); }
    const dir = `${made}-${id}`;
    cpSync(made, dir, { recursive: true });
    madeDirs.push(dir);
    for (const f of readdirSync(path.join(dir, "ui"))) {
      const p = path.join(dir, "ui", f);
      writeFileSync(p, `const { ${NAMES} } = globalThis.__prefTabs.${id};\n${readFileSync(p, "utf8")}`);
    }
    const mod = (n) => import(pathToFileURL(path.join(dir, "ui", `${n}.mjs`)).href);
    const P = await mod("prefsync"), U = await mod("userscope"), T = await mod("store");
    const sync = tabs[id].localStorage;
    P.onTheme(() => t.themes.push(store.get("theme") ?? "light"));
    // Gọi đúng hàm đổi mà mọi nút trong Cài đặt nhận từ usePref.
    const hook = (k, f) => { renderToStaticMarkup(createElement(() => { f(T.usePref(k, null)); return null; })); };
    return Object.assign(t, {
      set: (k, v) => (k === "theme" ? P.saveTheme(v) : hook(k, ([, set]) => set(v))),
      get: (k) => (k === "theme" ? sync.getItem("theme") ?? "light" : T.readPref(k, null)),
      /** Trang mở với tài khoản uid; snap: bản máy chủ dựng kèm trang. */
      enter: (uid, snap) => { U.setUserScope(uid); P.enterPrefs(uid, snap); T.reloadPrefs(); },
      leave: (clear) => {
        const uid = U.userScope();
        P.leavePrefs(); self.session = ""; U.setUserScope(null); T.reloadPrefs();
        if (clear) U.clearAccountData(uid);
      },
      flush: () => P.flushPrefs(),
      /** Quay lại thẻ sau một lúc vắng. */
      focus: () => { self.skew += 16_000; t.fire("focus"); },
      close: () => { t.fire("pagehide"); open.splice(open.indexOf(t), 1); },
    }, open.push(t) && {});
  };
  return self;
}
export const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
