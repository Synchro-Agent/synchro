// Bước tham chiếu gốc: Prism thật của upstream (không sửa tệp nào) tiêm qua CDP vào replica gốc của upstream
// (workbench/server.cjs, cổng 3390) và vào /code của Levitate trên Synchro giả lập làn 2 (cổng 3300).
// Hai bộ tiêm của upstream được chạy lần lượt, mỗi bộ trên tab mới:
//   A. `node inject.js --watch`  — bộ tiêm dòng lệnh (npm run watch): Ch1 + vài kênh, binding cài đặt/Omni/diff.
//   B. `node sidecars/daemon/main.mjs --root <bản chép>` — daemon mà tools/install-plugin.cjs khởi động khi cài, tức
//      đúng thứ Antigravity nhận: đủ các kênh (Dock, Home Studio, Settings…), bậc/lô giao kênh, tự lành.
// Mỗi bộ cho một bản kiểm kê JSON trên replica và trên /code; ảnh chụp (goc/levitate) lấy ở lượt B.
//
// Chạy (Synchro giả lập làn 2 phải đang chạy ở http://localhost:3300; host mirror đã dựng bằng host-mirror.mjs):
//   node tests/prism-ref/run.mjs
// Biến môi trường: PRISM_UPSTREAM, PRISM_RUN (bản chép + HOME giả), PRISM_SHOTS, SYNCHRO_URL, PRISM_ONLY=A|B,
//   PRISM_TREE=<thư mục>: bản chép lấy từ thư mục đó thay vì git archive của bản clone — dùng cho cây máy chủ vendored
//   (vendor/obsidian-prism), tức đúng bộ tệp upstream cài cạnh chủ nhà; cây đó không có inject.js nên chỉ chạy lượt B,
//   và không có workbench/periodic-demo.html nên không chụp trang demo.
//   PRISM_LANG=vi: chụp ở tiếng Việt. Chrome chạy với ngôn ngữ vi-VN (navigator.language của replica), bộ tiêm với
//   LANG=vi_VN.UTF-8, và tab /code đặt ngôn ngữ giao diện Synchro là tiếng Việt (p:uilang); Prism để "auto" nên cả
//   hai bên tự chọn tiếng Việt như người dùng thật có máy / Synchro tiếng Việt.
//   PRISM_CODE=transport: /code nhận Prism từ chính Levitate (daemon chạy trong máy chủ Synchro, giao qua đường truyền
//   thay CDP) thay vì từ bộ tiêm của lần chạy này: không chặn tệp nào của /code, không đổi tiêu đề (nên bộ tiêm của lần
//   chạy chỉ gắn vào replica), và binding đã đặt / đã gọi đọc từ tình trạng đường truyền (GET /api/code/prism?state=1)
//   vì đặt binding CDP trùng tên sẽ thay hàm của đường truyền trong trang. Kiểm kê /code ghi ra code-transport.json.
//
// Cách bố trí để chạy an toàn trên máy có Antigravity thật:
// - Chrome ẩn, inject.js và daemon chạy với HOME giả: chúng đọc cổng CDP từ HOME/Library/Application Support/
//   Antigravity/DevToolsActivePort nên không bao giờ chạm cửa sổ thật. Daemon và inject.js nạp net-guard.mjs: mọi kết
//   nối ra ngoài máy bị chặn và ghi log.
// - Replica chạy tại chỗ trong bản clone (server.cjs không ghi tệp; host mirror ở .antigravity/, bị .gitignore);
//   bộ tiêm chạy trên bản chép (git archive), config.json = createFreshInstallConfig() như tools/install-plugin.cjs.
// - Bộ tiêm chỉ nhận trang http có chữ "Antigravity" trong tiêu đề (src/cdp/transport.cjs: isEligibleTarget). Replica
//   có sẵn; với /code, bộ chụp giữ tiền tố "Antigravity · " trên document.title (chỉ trong lần chạy này).
// - Lớp Prism cũ của Levitate (ui/codespace/prism.ts) bị tắt: chặn tải /code-space/prism/*, /api/code/prism*, và giữ
//   hai tên trùng binding upstream (__agPrismInlineDiffCall, __agPrismDockCall) không cho mã cũ ghi đè hàm native.
//   Lớp cũ vì thế báo lỗi tải (thông báo "Không tải được giao diện Prism" và huy hiệu lỗi của Next dev); hai thứ đó chỉ
//   do chính bộ chụp gây ra nên bị ẩn khi chụp, còn nội dung lỗi của Next được ghi vào run.json.
// - periodic-demo.html mở qua file:// trước khi có bộ tiêm và đóng trước khi bộ tiêm chạy (bộ tiêm coi
//   file://…/workbench/… là cửa sổ chủ nhà; demo là trang độc lập, có chủ nhà giả của riêng nó).
// - Ghi binding: sau khi bộ tiêm gắn, bộ chụp nghe đúng các binding mà bộ tiêm đã đặt (hằng *_BINDING của upstream,
//   chỉ tên đã là hàm native trong trang) rồi mở lại trang, để bắt cả các lần gọi lúc khởi động.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { lsCall, lsSnapshot } from "./home-fixture.mjs";
import { lowQuota, PULSE_STEPS, pulseSession, pulseSnapshot } from "./pulse-states.mjs";
import { INVENTORY_EXPR, recordBindings, upstreamBindingNames } from "./inventory.mjs";
import { launch, openChrome, sleep, waitHttp, writeHostPortFile } from "./lib.mjs";
import { LEVITATE, PRISM_BRIEF, PRISM_READY, REPLICA, settlePrism } from "./states.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const WORK = path.resolve(HERE, "../../../..");
const UP = process.env.PRISM_UPSTREAM ?? path.join(WORK, "refs/obsidian-prism");
const RUN = process.env.PRISM_RUN ?? path.join(WORK, "refs-run");
const SHOTS = process.env.PRISM_SHOTS ?? path.join(WORK, "screens/verbatim/S0");
const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const DB = process.env.SYNCHRO_DB ?? path.resolve(HERE, "../../data-mock/synchro.db");
const TREE = process.env.PRISM_TREE ? path.resolve(process.env.PRISM_TREE) : "";
const ONLY = process.env.PRISM_ONLY ?? (TREE ? "B" : "");
const TRANSPORT = process.env.PRISM_CODE === "transport";
const VI = process.env.PRISM_LANG === "vi";
const SYS_LANG = VI ? "vi_VN.UTF-8" : "en_US.UTF-8";
// PRISM_STATES=a,b: chỉ chụp các trạng thái này (mặc định: tất cả).
const STATES = (process.env.PRISM_STATES ?? "").split(",").filter(Boolean);
const wanted = (name) => !STATES.length || STATES.includes(name);
const REPLICA_PORT = 3390;
const COPY = path.join(RUN, "obsidian-prism"), HOME = path.join(RUN, "home"), LOGS = path.join(RUN, "logs");
const OUT = path.join(RUN, "inventory");
const GUARD = path.join(HERE, "net-guard.mjs");
const SIZES = [["", 1440, 900, false], ["-mobile", 390, 844, true]];

const started = [];
const stopAll = async () => { while (started.length) await started.pop().stop(); };
const log = (...a) => console.log("[prism-ref]", ...a);
const git = (...a) => execFileSync("git", ["-C", UP, ...a], { encoding: "utf8" });

// 1. Bản clone sạch, host mirror có sẵn; bản chép upstream đúng commit, cấu hình cài mới, HOME giả trống.
const head = git("rev-parse", "--short", "HEAD").trim();
if (git("status", "--porcelain").trim()) throw new Error("bản clone upstream không sạch trước khi chạy");
if (!existsSync(path.join(UP, ".antigravity/host-mirror/native.css"))) {
  throw new Error("thiếu host mirror: chạy node tests/prism-ref/host-mirror.mjs trước");
}
rmSync(COPY, { recursive: true, force: true });
mkdirSync(COPY, { recursive: true });
if (TREE) {
  // Bộ đệm bundle và config.json mà daemon ghi trong cây (bị .gitignore bỏ qua) không chép theo: bản chép bắt đầu như
  // một bản cài mới.
  cpSync(TREE, COPY, { recursive: true,
    filter: (src) => !/^[/\\](\.bundle-cache(\.json)?|config\.json)$/.test(src.slice(TREE.length)) });
} else {
  execFileSync("sh", ["-c", `git -C "${UP}" archive HEAD | tar -x -C "${COPY}"`]);
}
const req = createRequire(path.join(COPY, "package.json"));
const { createFreshInstallConfig } = req("./src/config/schema.cjs");
const freshCfg = createFreshInstallConfig();
writeFileSync(path.join(COPY, "config.json"), JSON.stringify(freshCfg, null, 2) + "\n", { mode: 0o600 });
for (const d of [OUT, SHOTS, LOGS]) mkdirSync(d, { recursive: true });
const cdp = req("./cdp.js");
const bindingNames = await upstreamBindingNames(cdp, pathToFileURL(path.join(COPY, "src/daemon/constants.mjs")).href);
const ctx = { base: BASE, convUrl: "", injectedCfg: freshCfg };
const results = { upstreamCommit: head, source: TREE || `git archive ${head}`, at: new Date().toISOString(),
  freshConfig: freshCfg, bindingNames, states: {},
  passes: {}, notes: [] };

const shoot = async (tab, name, side) => {
  await tab.P("Page.bringToFront");
  const brief = await tab.ev(PRISM_BRIEF).catch((e) => ({ error: String(e.message) }));
  for (const [suffix, w, h, mobile] of SIZES) {
    await tab.size(w, h, mobile);
    await sleep(900);
    // Trạng thái gắn với một phần tử trong luồng (vd. hộp diff dưới một dòng công cụ) đưa phần tử đó về khung nhìn
    // sau khi đổi cỡ, vì luồng chảy lại làm nó trôi khỏi màn hình.
    if (tab.shotPrep) { await tab.shotPrep(); await sleep(500); }
    await tab.shot(path.join(SHOTS, `${name}${suffix}-${side}.png`));
  }
  tab.shotPrep = null;
  await tab.size(1440, 900, false);
  return brief;
};

/** Tab /code: đăng nhập tài khoản giả lập, tắt lớp Prism cũ của Levitate, giữ tiêu đề có "Antigravity". */
async function codeTab(chrome, cookie) {
  const t = await chrome.newTab();
  await t.P("Page.enable"); await t.P("Runtime.enable"); await t.P("Network.enable");
  t.errors = [];
  t.on("Runtime.exceptionThrown", (p) => t.errors.push("ngoại lệ: " + (p.exceptionDetails?.exception?.description
    ?? p.exceptionDetails?.text)));
  t.on("Runtime.consoleAPICalled", (p) => {
    if (p.type !== "error") return;
    t.errors.push("console.error: " + p.args.map((a) => a.value ?? a.description ?? "").join(" "));
  });
  await t.size(1440, 900);
  if (VI) {
    await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem('p:uilang', '"vi"'); }
      catch (e) { console.warn('[prism-ref] không đặt được ngôn ngữ giao diện', e); }` });
  }
  if (TRANSPORT) {
    // Chỉ ẩn huy hiệu lỗi của Next dev khi chụp; lỗi vẫn được ghi (errors) vào run.json.
    await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.setAttribute('data-prism-ref-harness', '');
      st.textContent = 'nextjs-portal { display: none !important; }';
      document.head.appendChild(st);
    })` });
    await t.P("Network.setCookie", { name: "synchro_session", value: cookie, url: BASE });
    return t;
  }
  // Chỉ chặn đường giao Prism của Levitate (/api/code/prism, script đầu trang nd, biểu thức x) và tệp trang của nó;
  // dịch vụ hội thoại của chủ nhà (/api/code/prism/ls, Prism hỏi như hỏi ứng dụng gốc) giữ nguyên, để hai cách giao đọc
  // cùng dữ liệu.
  const oldLayer = ["/code-space/prism/*", "/code-space/PRISM.sha256", "/api/code/prism", "/api/code/prism/nd/*",
    "/api/code/prism/x/*"];
  // urlPatterns khớp trọn đường dẫn; tham số urls cũ khớp theo đoạn con nên sẽ chặn luôn cả /ls.
  await t.P("Network.setBlockedURLs", { urlPatterns: oldLayer.map((u) =>
    ({ urlPattern: `${BASE}${u}`, block: true })) });
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const native = (f) => typeof f === 'function' && /\\[native code\\]/.test(Function.prototype.toString.call(f));
    for (const k of ['__agPrismInlineDiffCall', '__agPrismDockCall']) {
      let v = native(window[k]) ? window[k] : undefined;
      Object.defineProperty(window, k, { configurable: true, enumerable: true,
        get() { return v; }, set(n) { if (native(n)) v = n; } });
    }
    const mark = () => {
      if (!document.title.startsWith('Antigravity · ')) document.title = 'Antigravity · ' + document.title;
    };
    new MutationObserver(mark).observe(document, { subtree: true, childList: true, characterData: true });
    document.addEventListener('DOMContentLoaded', () => {
      mark();
      const st = document.createElement('style');
      st.setAttribute('data-prism-ref-harness', '');
      st.textContent = '.cs-toast[role="alert"], nextjs-portal { display: none !important; }';
      document.head.appendChild(st);
    });
  })()` });
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie, url: BASE });
  return t;
}

// PRISM_ACCOUNT=free: một tài khoản miễn phí mới đăng ký trên máy giả lập (mặc định: tài khoản quản trị, gói cao nhất).
async function login(email = "admin@synchro.test", password = "synchro-mock-123", signup = false) {
  const H = { "content-type": "application/json", origin: BASE };
  if (signup) {
    await fetch(BASE + "/api/auth/signup", { method: "POST", headers: H,
      body: JSON.stringify({ email, password, profile: { fullName: "Home Studio Trống", birthDate: "2000-01-01" } }) });
  } else if (process.env.PRISM_ACCOUNT === "free") {
    email = `prism-free-${Date.now()}@synchro.test`;
    password = "prism-free-mock-123";
    await fetch(BASE + "/api/auth/signup", { method: "POST", headers: H,
      body: JSON.stringify({ email, password, profile: { fullName: "Prism Free", birthDate: "2000-01-01" } }) });
  }
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: H,
    body: JSON.stringify({ email, password }) });
  const sess = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="));
  if (!sess) throw new Error("không đăng nhập được tài khoản giả lập (" + r.status + ")");
  return sess.split(";")[0].slice("synchro_session=".length);
}

/** Đợi bộ tiêm gắn, kiểm kê; nghe binding, mở lại url để bắt cả lúc khởi động, kiểm kê lần nữa. Trả bộ ghi binding. */
/** Binding đường truyền của Levitate đã đặt (còn là hàm native trong trang) và các lần trang gọi từ mốc since. */
async function transportBindings(tab, since) {
  const st = (await tab.ev(`fetch('/api/code/prism?state=1').then((r) => r.json())`))?.state;
  const live = st?.tabs?.find((x) => x.live);
  const armed = [];
  for (const n of live?.bindings ?? []) {
    if (await tab.ev(`(() => { const f = window[${JSON.stringify(n)}]; return typeof f === 'function' &&
      /\\[native code\\]/.test(Function.prototype.toString.call(f)); })()`)) armed.push(n);
  }
  const calls = (st?.calls ?? []).filter((c) => c.t >= since);
  return { armed, calls, state: st };
}

/** Đợi trang đứng yên: tập biến __ag*, số phần tử theo lớp .ag-cs-*, số thẻ <style> và chữ của bảng Home Studio không
 *  đổi trong 8 giây (các kênh sau Ch1 và số liệu về trễ vài giây; daemon có bộ đệm mức dùng trên đĩa thì nhanh hơn). */
async function quiet(tab, ms = 300000) {
  const key = `[Object.getOwnPropertyNames(window).filter((n) => n.startsWith('__ag')).length,
    document.querySelectorAll('[class*="ag-cs-"]').length, document.querySelectorAll('style').length,
    document.querySelector('.ag-cs-home-panel')?.innerText ?? ''].join()`;
  let last = "", since = Date.now();
  const t0 = Date.now();
  // Ô thống kê còn khung chờ (data-skeleton) hay chưa có dòng phụ là số liệu chưa về: /code có số thật nên đợi tới khi
  // có (Prism đọc lần lượt từng phiên, mà máy chủ phát triển mất khoảng 0,25 giây mỗi yêu cầu).
  const loading = `location.pathname === '/code' && !!document.querySelector('.ag-cs-home-panel')
    && (!!document.querySelector('.ag-cs-home-panel [data-skeleton]')
      || !document.querySelector('.ag-cs-home-panel .ag-cs-home-stat-sub'))`;
  while (Date.now() - t0 < ms && Date.now() - since < 8000) {
    const cur = await tab.ev(key);
    if (await tab.ev(loading)) since = Date.now();
    if (cur !== last) { last = cur; since = Date.now(); }
    await sleep(400);
  }
}

async function inventoryOf(tab, url, file, extra = {}) {
  // Tab nền bị Prism coi là cửa sổ ẩn (data-ag-cs-doc-hidden, win-blur): đưa tab lên trước khi đo.
  await tab.P("Page.bringToFront");
  const ok = await tab.until(PRISM_READY, 60000);
  if (ok) await settlePrism(tab);
  await quiet(tab);
  const first = await tab.ev(INVENTORY_EXPR);
  if (!ok) {
    writeFileSync(file, JSON.stringify({ ...extra, firstAttach: { attached: false, ...first } }, null, 2));
    return { attached: false, rec: { calls: [], armed: [] } };
  }
  const viaTransport = TRANSPORT && extra.page === "/code";
  const reopenAt = Date.now();
  const rec = viaTransport ? { calls: [], armed: [] } : await recordBindings(tab, bindingNames);
  // Mở lại đúng địa chỉ đã đo (replica tự replaceState địa chỉ, nên tải lại sẽ ra màn hình khác).
  await tab.P("Page.navigate", { url });
  await sleep(500);
  await tab.until("document.readyState === 'complete'", 120000);
  const again = await settlePrism(tab, 60000);
  await quiet(tab);
  const inv = await tab.ev(INVENTORY_EXPR);
  if (viaTransport) {
    const tb = await transportBindings(tab, reopenAt);
    rec.armed = tb.armed;
    rec.calls.push(...tb.calls);
    extra = { ...extra, transport: { unknownMethods: tb.state?.unknownMethods, heldBindings: tb.state?.heldBindings,
      sessions: tb.state?.sessions } };
  }
  const t0 = rec.calls[0]?.t ?? 0;
  writeFileSync(file, JSON.stringify({ ...extra, bindingsArmed: rec.armed, firstAttach: { attached: true, ...first },
    afterReopen: { attached: again, bindingCalls: rec.calls.map((c) => ({ ...c, t: c.t - t0 })), ...inv } }, null, 2));
  return { attached: true, attachedAfterReopen: again, rec };
}

/** Lỗi trang (ngoại lệ và console.error) kể từ lần đọc trước: thứ mà huy hiệu "N Issue" của Next dev đếm. */
const takeErrors = (tab) => tab.errors.splice(0).map((e) => e.slice(0, 300));

const injectorEnv = () => {
  const env = { ...process.env, HOME, LANG: SYS_LANG, LC_ALL: SYS_LANG };
  delete env.AG_CDP_PORT;
  return env;
};
const INJECTORS = {
  A: { name: "inject", args: ["--import", GUARD, "inject.js", "--watch"] },
  B: { name: "daemon", args: ["--import", GUARD, "sidecars/daemon/main.mjs", "--root", COPY] },
};

let chrome;
try {
  // 2. Replica gốc tại chỗ; xác nhận CSS thật của chủ nhà được phục vụ (X-Host-Mirror: live).
  const replica = launch(process.execPath, ["workbench/server.cjs"], {
    cwd: UP, env: { ...process.env, PORT: String(REPLICA_PORT) }, log: path.join(LOGS, "replica.log"),
  });
  started.push(replica);
  if (!(await waitHttp(`http://127.0.0.1:${REPLICA_PORT}/`, 20000))) throw new Error("replica không lên");
  const mirror = await fetch(`http://127.0.0.1:${REPLICA_PORT}/api/host-mirror/native.css`);
  results.hostMirror = { header: mirror.headers.get("x-host-mirror"), bytes: (await mirror.arrayBuffer()).byteLength };
  if (results.hostMirror.header !== "live") throw new Error("replica không phục vụ CSS thật của chủ nhà");
  if (!(await waitHttp(BASE + "/api/models", 30000))) throw new Error("Synchro giả lập làn 2 chưa chạy ở " + BASE);
  const cookie = await login();
  ctx.cookie = cookie;
  if ([...STATES, ...(STATES.length ? [] : ["home-studio-"])].some((n) => n.startsWith("home-studio-"))) {
    // Home Studio: bản chụp dịch vụ hội thoại của tài khoản cho replica, số phiên chính để đợi, và một tài khoản thử
    // chưa có bản ghi nào cho trạng thái trống.
    ctx.homeSnap = await lsSnapshot(BASE, cookie);
    // Kiểm thử tests/prism-host/home-studio-usage.mjs tính số mong đợi của ảnh từ đúng bản chụp này.
    writeFileSync(path.join(OUT, "home-snapshot.json"), JSON.stringify(ctx.homeSnap));
    ctx.homeSessions = Object.values(ctx.homeSnap.getAllCascadeTrajectories.trajectorySummaries ?? {})
      .filter((x) => !x.trajectoryMetadata?.isSubagent).length;
    ctx.emptyCookie = await login("s11-empty@synchro.test", "Member-pass-123", true);
  }
  if (Object.keys(PULSE_STEPS).some(wanted)) {
    // Thanh đo: phiên đã đo thời gian của tài khoản quản trị, bản chụp dịch vụ hội thoại của phiên cho replica, và bản
    // chụp hạn mức lúc hạn mức tuần gần hết (đặt rồi trả lại ngay; /code đặt lại đúng như vậy lúc chụp trạng thái đó).
    const uid = JSON.parse(execFileSync("sqlite3", ["-json", DB,
      "SELECT id FROM users WHERE email = 'admin@synchro.test'"], { encoding: "utf8" }))[0].id;
    ctx.pulseSid = pulseSession(DB, uid);
    ctx.pulseSnap = await pulseSnapshot(BASE, cookie, ctx.pulseSid);
    ctx.pulseLow = () => lowQuota(BASE, cookie, DB, uid);
    const low = await ctx.pulseLow();
    try {
      ctx.pulseLowSnap = { ...ctx.pulseSnap,
        retrieveUserQuotaSummary: await lsCall(BASE, cookie, "retrieveUserQuotaSummary") };
    } finally {
      await low.restore();
    }
    results.pulse = { sid: ctx.pulseSid, weeklySpent: low.spent };
    writeFileSync(path.join(OUT, "pulse-snapshot.json"), JSON.stringify({ sid: ctx.pulseSid, snap: ctx.pulseSnap,
      low: ctx.pulseLowSnap.retrieveUserQuotaSummary }));
  }

  // 3. Chrome ẩn, HOME giả, cổng 0; ghi cổng vào chỗ upstream đọc.
  rmSync(HOME, { recursive: true, force: true });
  mkdirSync(HOME, { recursive: true });
  chrome = await openChrome({ home: HOME, profile: path.join(RUN, "chrome-prof"), log: path.join(LOGS, "chrome.log"),
    extraArgs: VI ? ["--lang=vi-VN", "--accept-lang=vi-VN,vi"] : [] });
  started.push({ stop: () => chrome.close() });
  writeHostPortFile(HOME, chrome.portFileText);
  // Quyền ghi bộ nhớ tạm cho mọi trang (như người dùng đã cho phép): nút xuất cấu hình của Dock chép JSON vào bộ nhớ
  // tạm, và Chrome ẩn chỉ cho ghi khi trang đang có tiêu điểm, nên không cấp thì kết quả hai bên tùy thời điểm.
  await chrome.browser.send("Browser.grantPermissions",
    { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  // Nút Xuất JSON của thẻ Cài đặt tải tệp: tệp vào thư mục của lần chạy, không vào thư mục Tải về của máy.
  await chrome.browser.send("Browser.setDownloadBehavior",
    { behavior: "allow", downloadPath: path.join(RUN, "downloads"), eventsEnabled: false });
  log("Chrome cổng", chrome.port);

  // 4. periodic-demo.html trước khi có bộ tiêm (trang độc lập, chủ nhà giả riêng).
  if ((!ONLY || ONLY === "B") && existsSync(path.join(COPY, "workbench/periodic-demo.html"))) {
    const demo = await chrome.newTab();
    await demo.P("Page.enable"); await demo.P("Runtime.enable");
    await demo.size(1440, 900);
    await demo.navigate(pathToFileURL(path.join(COPY, "workbench/periodic-demo.html")).href);
    await sleep(4000);
    const info = await demo.ev(`({ title: document.title, picker: !!window.__agPeriodicMockHost
      || !!document.querySelector('[class*="periodic"], [id*="periodic"]'),
      canvases: document.querySelectorAll('canvas').length })`);
    for (const [suffix, w, h, mobile] of SIZES) {
      await demo.size(w, h, mobile);
      await sleep(1500);
      await demo.shot(path.join(SHOTS, `periodic-demo${suffix}-goc.png`));
    }
    results.states["periodic-demo"] = { goc: info, levitate: "không áp dụng: trang demo độc lập của upstream" };
    await chrome.browser.send("Target.closeTarget", { targetId: demo.targetId });
  }

  for (const key of ["A", "B"]) {
    if (ONLY && ONLY !== key) continue;
    const inj = INJECTORS[key];
    log("lượt", key, inj.name);
    const rep = await chrome.newTab();
    await rep.P("Page.enable"); await rep.P("Runtime.enable");
    await rep.size(1440, 900);
    // Cùng màn hình với /code lúc mở (trang chủ phiên mới), để hai bản kiểm kê so được với nhau.
    const repUrl = `http://127.0.0.1:${REPLICA_PORT}/?view=home`;
    await rep.navigate(repUrl);

    // Bộ tiêm chạy như một dịch vụ có thể khởi động lại (xem ctx.replicaTab).
    let proc = null, runs = 0;
    const startInjector = () => {
      proc = launch(process.execPath, inj.args, { cwd: COPY, env: injectorEnv(),
        log: path.join(LOGS, `${inj.name}.log`), append: runs++ > 0 });
      started.push(proc);
    };
    const stopInjector = async () => {
      if (!proc) return;
      await proc.stop();
      started.splice(started.indexOf(proc), 1);
      proc = null;
    };
    startInjector();
    const pass = { injector: inj.args.slice(2).join(" ") };
    const invRep = await inventoryOf(rep, repUrl, path.join(OUT, `replica-${inj.name}.json`),
      { page: "replica ?view=home (không ?prism=1)" });
    // Daemon đọc dịch vụ hội thoại qua một cửa sổ chủ nhà; replica không có dịch vụ đó, nên đóng nó trước khi mở /code
    // để lần đo /code là một máy chỉ có cửa sổ Levitate, như người dùng thật.
    await chrome.browser.send("Target.closeTarget", { targetId: rep.targetId });
    const code = await codeTab(chrome, cookie);
    await code.P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await code.navigate(BASE + "/code", `!!document.querySelector('[data-testid="cs-editor"]')`, 180000);
    const invCode = await inventoryOf(code, BASE + "/code",
      path.join(OUT, `code-${TRANSPORT ? "transport" : inj.name}.json`), { page: "/code" });
    for (const [k, v] of [["replica", invRep], ["code", invCode]]) {
      pass[k] = { attached: v.attached, attachedAfterReopen: v.attachedAfterReopen, armed: v.rec.armed };
    }
    log("kiểm kê", inj.name, JSON.stringify(pass));

    if (key === "B") {
      // Mỗi trạng thái replica: dừng daemon, mở tab mới để replica tự tiêm xong (cfg mẫu của nó), rồi mới khởi động
      // daemon, giống lúc Prism được cài khi cửa sổ Antigravity đang mở. Daemon giao sau cùng nên cfg của bản cài
      // mới thắng một cách chắc chắn, không phụ thuộc thời điểm quét tab của daemon.
      // preload: script đầu tài liệu của riêng bộ chụp (vd. dịch vụ hội thoại cho Home Studio), đặt trước khi mở url.
      ctx.replicaTab = async (url, preload) => {
        await stopInjector();
        const t = await chrome.newTab(preload ? "about:blank" : url);
        await t.P("Page.enable"); await t.P("Runtime.enable");
        await t.size(1440, 900);
        if (preload) {
          await t.P("Page.addScriptToEvaluateOnNewDocument", { source: preload });
          await t.P("Page.navigate", { url });
          await sleep(300);
        }
        await t.until("document.readyState === 'complete'", 60000);
        await settlePrism(t);
        startInjector();
        return t;
      };
      for (const [name, go] of Object.entries(REPLICA)) {
        if (!wanted(name)) continue;
        log("replica", name);
        try {
          const r = await go(ctx);
          results.states[name] = { goc: { step: r, prism: await shoot(ctx.tab, name, "goc") } };
          if (go.after) results.states[name].goc.after = await go.after(ctx.tab, ctx);
        } catch (e) {
          results.states[name] = { goc: "lỗi: " + e.message };
          console.error("[prism-ref] replica", name, e);
        }
        if (ctx.tab) await chrome.browser.send("Target.closeTarget", { targetId: ctx.tab.targetId });
        ctx.tab = null;
      }
      code.errors.length = 0;
      for (const [name, go] of Object.entries(LEVITATE)) {
        if (!wanted(name)) continue;
        log("levitate", name);
        try {
          const r = await go(code, ctx);
          const shot = await shoot(code, name, "levitate");
          const levitate = { step: r, prism: shot, errors: takeErrors(code) };
          if (go.after) levitate.after = await go.after(code, ctx);
          results.states[name] = { ...results.states[name], levitate };
        } catch (e) {
          results.states[name] = { ...results.states[name], levitate: "lỗi: " + e.message };
          console.error("[prism-ref] levitate", name, e);
        }
      }
    }
    // Mọi lần gọi binding trong cả lượt (khởi động sau khi mở lại + các trạng thái chụp), theo thứ tự thời gian.
    for (const [k, v] of [["replica", invRep], ["code", invCode]]) {
      const t0 = v.rec.calls[0]?.t ?? 0;
      pass[k].bindingCalls = v.rec.calls.map((c) => ({ ...c, t: c.t - t0 }));
    }
    await stopInjector();
    await chrome.browser.send("Target.closeTarget", { targetId: code.targetId });
    results.passes[inj.name] = pass;
  }
  const watchLog = path.join(COPY, "watch.log");
  if (existsSync(watchLog)) results.injectWatchLog = readFileSync(watchLog, "utf8").slice(-4000);
  results.homeFiles = readdirSync(HOME, { recursive: true }).map(String).sort();
} finally {
  await stopAll();
  const dirtyAfter = git("status", "--porcelain");
  results.upstreamCleanAfter = !dirtyAfter.trim();
  log(dirtyAfter.trim() ? "bản clone upstream BẨN:\n" + dirtyAfter : "bản clone upstream sạch");
  writeFileSync(path.join(OUT, "run.json"), JSON.stringify(results, null, 2));
}
process.exit(0);
