"use client";
// SPDX-License-Identifier: GPL-3.0-only
// Phần trang của đường truyền thay CDP (server/prismtransport.ts). Levitate là chủ nhà của Obsidian Prism: daemon của
// Prism chạy nguyên văn ở máy chủ và nói chuyện với tab này như với một cửa sổ Antigravity qua Chrome DevTools
// Protocol.
// Trang chỉ làm phần việc của trình duyệt:
//   - mở SSE cho tài liệu này (tab = id giữ trong sessionStorage qua các lần tải lại, doc = id của riêng lần tải này);
//   - "ev": nạp <script src> của biểu thức daemon gửi (theo đúng thứ tự nhận), script gọi __synPrismRet để trả giá trị;
//   - "bind": định nghĩa window.<tên>(chuỗi) như Runtime.addBinding (hàm gốc dạng native, chỉ nhận đúng một chuỗi),
//     mỗi lần gọi gửi lên máy chủ theo thứ tự;
//   - "host": việc của chủ nhà mà menu tệp của Prism xin (hiện tệp trong cây thư mục, tải tệp về), và báo lần gọi của
//     Prism mà bản web không làm được (chủ nhà nói lý do bằng thông báo của mình, không chạm vào mặt Prism vẽ);
//   - báo phiên Levitate đang mở trong tab (như daemon trên PC biết workspace của từng cửa sổ);
//   - "masters": tạo URL blob: cho ảnh master của ảnh nền từ bản vendored cùng origin (trang web không tới được cổng
//     loopback của máy chủ studio ảnh nền; đường truyền thay URL đó bằng URL blob: này);
//   - một lần: chuyển cấu hình Prism cũ còn trong trình duyệt (khóa codePrism) vào config.json của tài khoản, rồi xóa.
// Không có mã nào của Prism ở đây: mọi thứ Prism vẽ đều đến từ biểu thức daemon dựng bằng builder upstream.

import { claimPrismUsageCache } from "../../shared/prismusage";
import { tr, trs } from "../i18n";
import { watch } from "../domwatch";
import { ls, userScope } from "../userscope";
import { installHostLocale } from "./hostlocale";
import { installHostPage } from "./hostpage";
import { markPacks } from "./hostpacks";
import { sawPrismCall } from "./smooth";

type PrismHostState = {
  tab: string; doc: string; q: [string, string][]; send: ((n: string, p: string) => void) | null;
  bound: Record<string, 1>;
};
type Win = Window & {
  __synPrismHost?: PrismHostState;
  __synPrismRet?: (id: string, flags: number, thunk: () => unknown) => void;
} & Record<string, unknown>;

const TAB_KEY = "synPrismTab";
const API = "/api/code/prism";
const ID = /^[A-Za-z0-9_-]{8,40}$/;

const post = (body: unknown, keepalive = false) => fetch(API, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive,
  credentials: "same-origin",
});

/** Mô tả lỗi như CDP (exception.description): stack của Error, không thì chuỗi của giá trị. */
const describe = (e: unknown) => {
  if (e && typeof e === "object" && "stack" in e && typeof (e as Error).stack === "string") return (e as Error).stack!;
  try { return String(e); } catch (err) { return `(không đọc được lỗi: ${String(err)})`; }
};

/** Gửi giá trị một biểu thức về máy chủ theo cách Runtime.evaluate trả (returnByValue: giá trị JSON). */
function settle(id: string, v: unknown) {
  if (v === undefined) return void post({ k: "ret", id, s: "undef" }).catch(logPost);
  const t = v === null ? "object" : typeof v;
  let value: unknown = v;
  if (t === "function" || t === "symbol") value = undefined;
  else if (t === "bigint") value = String(v);
  else if (t === "object") {
    try { value = JSON.parse(JSON.stringify(v) ?? "null"); }
    catch (e) {
      // Vòng tham chiếu, getter ném lỗi: CDP cũng không trả theo giá trị được.
      const msg = "Object couldn't be returned by value: " + describe(e);
      return void post({ k: "ret", id, s: "err", e: msg }).catch(logPost);
    }
  }
  void post({ k: "ret", id, s: "ok", t, v: value }).catch(logPost);
}
const logPost = (e: unknown) => console.warn("[prism-host] không gửi được về máy chủ", e);

// crypto.getRandomValues có cả ở trang http không phải loopback (randomUUID thì không).
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b + 256).toString(16).slice(1))
  .join("");

/** Ảnh master của ảnh nền trong bản vendored (cùng tệp máy chủ studio của Prism phát). */
const MASTERS = "/code-space/prism/vendor/wallpaper/masters/";
const MASTER_FILE = /^[A-Za-z0-9_-]{1,64}\.(?:avif|png|webp|jpe?g)$/;
/** URL blob: đã tạo trong tài liệu này, theo tên tệp (sống tới khi trang tải lại). */
const masterBlobs = new Map<string, Promise<string>>();
function masterBlob(file: string): Promise<string> {
  let p = masterBlobs.get(file);
  if (!p) {
    p = fetch(MASTERS + file, { credentials: "same-origin" }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return URL.createObjectURL(await r.blob());
    });
    // Lỗi thì lần sau thử lại (không giữ Promise hỏng).
    p.catch((e: unknown) => {
      masterBlobs.delete(file);
      console.warn("[prism-host] không tải được ảnh master", file, e);
    });
    masterBlobs.set(file, p);
  }
  return p;
}

/** URL ảnh master ở máy chủ studio (cổng loopback của máy chạy daemon) mà thư viện ảnh nền của Dock đặt cho <img>. */
const STUDIO_MASTER = /^http:\/\/127\.0\.0\.1:\d{1,5}\/masters\/([^/?#]+)(?:\?|$)/;
/** Trỏ ảnh xem trước trong Dock về đúng tệp đó ở bản vendored cùng origin. Thư viện chỉ nhận URL loopback nên không đổi
 *  được từ dữ liệu gửi xuống; phải đổi ngay khi src vừa đặt, vì tải hỏng thì Prism gỡ luôn thẻ ảnh. */
export function masterImages(dock: ParentNode) {
  for (const im of dock.querySelectorAll<HTMLImageElement>("img.wp-card-canvas")) {
    const file = STUDIO_MASTER.exec(im.getAttribute("src") ?? "")?.[1];
    if (file && MASTER_FILE.test(file)) im.src = MASTERS + file;
  }
}

/** Theo dõi Prism Dock (nằm trong shadow root của nó) để đổi src của ảnh xem trước và ghi chú gói tải thêm ngay khi Dock
 *  vẽ. */
function watchDock() {
  let dock: ShadowRoot | null = null, inDock: MutationObserver | null = null;
  const scan = () => {
    const sr = document.querySelector('[data-testid="ag-prism-dock-host"]')?.shadowRoot ?? null;
    if (sr === dock) return;
    inDock?.disconnect();
    dock = sr; inDock = null;
    if (!sr) return;
    const fix = () => { masterImages(sr); markPacks(sr); };
    inDock = new MutationObserver(fix);
    inDock.observe(sr, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
    fix();
  };
  watch(scan, { types: ["childList"] });
  scan();
}

/**
 * Prism Dock đang mở chặn mọi lần bấm ngoài nó (document, pha capture) để đóng Dock, kể cả lần bấm do mã Prism
 * gọi: tải tệp Xuất cấu hình bằng <a download>, và nút "Giao diện gốc" bấm settings-button. Nghe ở window, trước đó:
 * liên kết tải về vẫn chạy (việc mặc định của trình duyệt) mà Dock không coi là bấm ngoài; settings-button thì mở cài
 * đặt thay cho lần bấm bị chặn. Lần bấm của người dùng (isTrusted) không bị đụng tới.
 */
export function letScriptClicks(openSettings: () => void) {
  const on = (e: MouseEvent) => {
    const el = e.target;
    if (e.isTrusted || !(el instanceof Element)) return;
    if (el instanceof HTMLAnchorElement && el.download) e.stopPropagation();
    else if (el.closest('[data-testid="settings-button"]')) openSettings();
  };
  window.addEventListener("click", on, true);
  return () => window.removeEventListener("click", on, true);
}

let started = false;
// Máy chủ đang đổi bản hay chưa tới được (EventSource không tự nối lại khi nhận trạng thái lỗi) thì thử lại sớm; đủ
// chỗ cho người khác rồi thì đợi lâu hơn.
const RETRY_MS = 4_000, RETRY_MAX_MS = 60_000, FULL_RETRY_MS = 30_000;
/** Phiên đang mở trong tab; undefined: trang chưa báo. */
let session: number | null | undefined;
let sendSession: (() => void) | null = null;

/** Báo máy chủ phiên Levitate đang mở trong tab này (null: chưa mở phiên). */
export function setPrismSession(sid: number | null) {
  if (session === sid) return;
  session = sid;
  sendSession?.();
}

// Trước đây cấu hình Prism của tab nằm ở khóa trình duyệt codePrism (chỉ các khóa người dùng đã đổi). Đưa đúng các khóa
// đó cho daemon một lần: daemon chỉ nhận khóa hợp lệ theo schema của Prism rồi giao cấu hình mới cho mọi tab. Xong (kể
// cả khi có khóa bị từ chối) thì xóa khóa cũ; máy chủ chưa nhận được thì để lần mở sau thử lại.
const LEGACY = "codePrism";
async function migrateLegacy(tab: string, doc: string) {
  if (userScope() === "anon") return;
  const raw = ls.get(LEGACY);
  if (raw === null) return;
  let entries: unknown = null;
  try { entries = JSON.parse(raw); }
  catch (e) { console.warn("[prism-host] cấu hình Prism cũ hỏng, bỏ", e); }
  if (!entries || typeof entries !== "object" || Array.isArray(entries) || !Object.keys(entries).length) {
    ls.remove(LEGACY);
    return;
  }
  const r = await post({ k: "migrate", tab, doc, entries });
  const res = r.ok ? await r.json() as { ok?: boolean; applied?: string[]; rejected?: string[] } : null;
  if (!res?.ok) { console.warn("[prism-host] chưa chuyển được cấu hình Prism cũ", r.status); return; }
  if (res.rejected?.length) console.info("[prism-host] khóa cấu hình cũ Prism không nhận:", res.rejected.join(", "));
  ls.remove(LEGACY);
}

/** Việc của chủ nhà mà menu tệp của Prism xin: đưa tệp ra trước trong cây thư mục, hoặc tải tệp về máy người dùng;
 *  "na": Prism vừa gọi một việc không áp dụng trên web (ảnh nền hay gói .zip từ ổ đĩa, chế độ Trò chuyện của thanh
 *  bên). */
export type HostAsk = { op: "reveal"; path: string } | { op: "download"; path: string; url: string }
  | { op: "na"; what: "wallpaper" | "chat" };

let scripts: ShadowRoot | null = null;
/** Chỗ chạy biểu thức của daemon. Bản gốc chạy chúng qua CDP nên DOM của trang không đổi; Prism theo dõi con của head và
 *  xếp lại thẻ số đo mỗi lần head đổi (cả lúc thẻ còn đang trượt, thành ra thẻ trôi ngang). Thẻ script nằm trong một
 *  shadow root thì vẫn chạy, còn các bộ theo dõi của trang không thấy. */
function scriptRoot() {
  if (scripts?.host.isConnected) return scripts;
  const host = document.createElement("div");
  host.hidden = true;
  document.documentElement.appendChild(host);
  scripts = host.attachShadow({ mode: "open" });
  return scripts;
}

/** Ngôn ngữ Synchro vừa đổi mà không tải lại trang: nối lại để daemon dựng chữ theo ngôn ngữ mới. */
export let relang = () => {};
/** Bật đường truyền cho tab /code này (gọi một lần; gọi lại không làm gì). onRefused: máy chủ từ chối mở, kèm lý do;
 *  chuỗi rỗng khi đã nối được. */
export function startPrismHost(onRefused?: (reason: string) => void, onAsk?: (a: HostAsk) => void) {
  if (typeof window === "undefined") return;
  // Rời /code rồi quay lại trong cùng tài liệu: đường truyền còn đó, chỉ ngôn ngữ có thể đã đổi.
  if (started) { relang(); return; }
  started = true;
  // Mở /code bằng chuyển trang trong ứng dụng thì <script> đầu tài liệu không chạy: đặt ngôn ngữ chủ nhà và nhận bộ
  // đệm mức dùng của Prism cho tài khoản này ở đây (trước khi daemon gửi biểu thức nào).
  installHostLocale(window);
  installHostPage(window);
  watchDock();
  if (userScope() !== "anon") {
    claimPrismUsageCache(userScope(), localStorage, typeof indexedDB === "undefined" ? undefined : indexedDB);
  }
  const w = window as unknown as Win;
  // Có sẵn khi tab tải lại: script đầu tài liệu (/api/code/prism/nd/<tab>) đã đặt tab, doc và các binding.
  const saved = sessionStorage.getItem(TAB_KEY) ?? "";
  const H: PrismHostState = (w.__synPrismHost ??= {
    tab: ID.test(saved) ? saved : "", doc: randomId(), q: [], send: null, bound: {},
  });

  // Binding như Runtime.addBinding: hàm bound (toString là [native code] như hàm Chrome cài), nhận đúng một chuỗi
  // (khác thì ném Error cùng lời Chrome ném).
  const define = (name: string) => {
    if (H.bound[name]) return;
    H.bound[name] = 1;
    w[name] = function (p: unknown) {
      if (typeof p !== "string") throw new Error("Invalid arguments: should be exactly one string.");
      if (H.send) H.send(name, p); else H.q.push([name, p]);
    }.bind(null);
  };
  // Các lần gọi binding đi lên đúng thứ tự trang gọi.
  let chain: Promise<unknown> = Promise.resolve();
  const sendBinding = (name: string, payload: string) => {
    sawPrismCall(name, payload);
    const body = { k: "bind", tab: H.tab, doc: H.doc, name, payload };
    chain = chain.then(() => post(body, payload.length < 60_000)).catch(logPost);
  };

  w.__synPrismRet = (id, flags, thunk) => {
    let v: unknown;
    try { v = thunk(); }
    catch (e) { void post({ k: "ret", id, s: "err", e: describe(e) }).catch(logPost); return; }
    const thenable = v !== null && (typeof v === "object" || typeof v === "function")
      && typeof (v as { then?: unknown }).then === "function";
    if (thenable && flags & 1) {
      Promise.resolve(v).then((r) => settle(id, r),
        (e: unknown) => void post({ k: "ret", id, s: "err", e: describe(e) }).catch(logPost));
      return;
    }
    // Promise không được chờ: CDP trả một đối tượng (không có giá trị).
    settle(id, thenable ? {} : v);
  };

  let wait = RETRY_MS, met = false, misses = 0;
  const connect = () => {
    const lang = navigator.language || "";
    const q = new URLSearchParams({
      tab: H.tab, doc: H.doc, lang,
      url: location.origin + location.pathname + location.search, title: document.title,
    });
    const es = new EventSource(`${API}?${q}`);
    relang = () => {
      if (es.readyState === EventSource.CLOSED || (navigator.language || "") === lang) return;
      es.close();
      connect();
    };
    es.addEventListener("hello", (ev) => {
      wait = RETRY_MS; met = true;
      onRefused?.("");
      const d = JSON.parse((ev as MessageEvent<string>).data) as { tab: string; bindings: string[] };
      if (ID.test(d.tab) && d.tab !== H.tab) {
        H.tab = d.tab;
        sessionStorage.setItem(TAB_KEY, d.tab);
      }
      for (const n of d.bindings) define(n);
      H.send = sendBinding;
      for (const [n, p] of H.q.splice(0)) sendBinding(n, p);
      sendSession = () => {
        if (session === undefined) return;
        void post({ k: "ctx", tab: H.tab, doc: H.doc, session }).catch(logPost);
      };
      sendSession();
      migrateLegacy(H.tab, H.doc).catch(logPost);
    });
    es.addEventListener("masters", (ev) => {
      const { req, files } = JSON.parse((ev as MessageEvent<string>).data) as { req: string; files: string[] };
      const want = files.filter((f) => MASTER_FILE.test(f));
      void Promise.allSettled(want.map(masterBlob)).then((rs) => {
        const urls: Record<string, string> = {};
        rs.forEach((r, i) => { if (r.status === "fulfilled") urls[want[i]] = r.value; });
        return post({ k: "masters", tab: H.tab, doc: H.doc, req, urls });
      }).catch(logPost);
    });
    es.addEventListener("bind", (ev) =>
      define((JSON.parse((ev as MessageEvent<string>).data) as { name: string }).name));
    es.addEventListener("host", (ev) => onAsk?.(JSON.parse((ev as MessageEvent<string>).data) as HostAsk));
    es.addEventListener("ev", (ev) => {
      const { id } = JSON.parse((ev as MessageEvent<string>).data) as { id: string };
      const s = document.createElement("script");
      s.src = `${API}/x/${id}`;
      // Chạy theo đúng thứ tự daemon gửi, như các lệnh trên một phiên CDP.
      s.async = false;
      s.onload = () => s.remove();
      s.onerror = () => {
        s.remove();
        void post({ k: "ret", id, s: "err", e: "Không tải được biểu thức từ máy chủ" }).catch(logPost);
      };
      scriptRoot().appendChild(s);
    });
    // Trình duyệt tự nối lại; máy chủ nhận ra tài liệu này qua doc và báo daemon một ngữ cảnh mới như khi nối lại.
    es.onerror = () => {
      console.warn("[prism-host] đường truyền Prism mất kết nối, đang nối lại", es.readyState);
      // Chưa nối được lần nào mà hỏng tới lần thứ hai (lần đầu có thể chỉ là máy chủ đang đổi bản): nói ra để trang bỏ màn
      // che, vẫn thử lại phía sau. Đã nối được rồi mới đứt thì giao diện còn nguyên, không cần báo.
      if (!met && ++misses === 2) onRefused?.(tr("Không tải được giao diện Prism. Levitate vẫn dùng được."));
      if (es.readyState !== EventSource.CLOSED) return;
      setTimeout(connect, wait);
      wait = Math.min(wait * 2, RETRY_MAX_MS);
    };
    es.addEventListener("refused", (ev) => {
      es.close();
      const { reason, full } = JSON.parse((ev as MessageEvent<string>).data) as { reason?: string; full?: boolean };
      console.error("[prism-host] máy chủ không mở đường truyền:", reason);
      onRefused?.(full
        ? trs("Levitate đang có nhiều người dùng nên giao diện đầy đủ chưa mở được.", "Synchro sẽ tự thử lại.")
        : tr("Không tải được giao diện Prism. Levitate vẫn dùng được."));
      if (full) setTimeout(connect, FULL_RETRY_MS);
    });
  };
  connect();
}
