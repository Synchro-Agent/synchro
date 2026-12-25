// Chạy các kiểm thử hành vi của Prism (checks.mjs) trên hai trang và so kết quả:
//   - replica gốc của upstream (workbench/server.cjs, cổng 3390) với daemon thật của upstream (sidecars/daemon/main.mjs
//     trên bản chép cây vendored, cấu hình cài mới) nối bằng CDP vào Chrome ẩn có HOME giả;
//   - /code của Levitate trên Synchro giả lập làn 2 (http://localhost:3300), nơi daemon chạy trong máy chủ và giao qua
//     đường truyền thay CDP. Cấu hình Prism của tài khoản giả lập nên là bản cài mới (xóa data-mock/code-prism/<id>
//     trước khi khởi động máy chủ giả lập) để hai bên cùng điểm xuất phát.
// Daemon của lần chạy chỉ gắn vào trang có "Antigravity" trong tiêu đề (isEligibleTarget của upstream), nên không đụng
// tab /code; tab /code chỉ nhận Prism từ chính Levitate.
//
// Chạy: node tests/prism-host/run.mjs   → in bảng và ghi <PRISM_RUN>/prism-host.json; thoát 1 nếu có mục hỏng hay khác.
// Biến môi trường: PRISM_UPSTREAM, PRISM_RUN (thư mục tạm của lần chạy), SYNCHRO_URL, SYNCHRO_DB, PRISM_CHECKS (lọc
// theo upstream).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { START_LOOK } from "../../server/prismlook.mjs";
import { launch, openChrome, sleep, waitHttp, writeHostPortFile } from "../prism-ref/lib.mjs";
import { PRISM_READY, settlePrism } from "../prism-ref/states.mjs";
import { CHECKS } from "./checks.mjs";
import { SETTINGS_CHECKS } from "./settings-ch9.mjs";
import { DOCK_CHECKS } from "./dock-ch20.mjs";
import { DIFF_CHECKS } from "./inline-diff-ch6.mjs";
import { PERIODIC_CHECKS, PERIODIC_NA } from "./periodic-ch8.mjs";
import { PERIODIC_3D_CHECKS } from "./periodic-3d.mjs";
import { ENHANCER_CH15_CHECKS } from "./enhancer-ch15.mjs";
import { ENHANCER_REST_CHECKS } from "./enhancer-ch16-26.mjs";
import { MASCOT_CHECKS } from "./mascot-ch10.mjs";
import { WALLPAPER_CHECKS, WALLPAPER_NA } from "./wallpaper-ch7.mjs";
import { PANELS_CHECKS, PANELS_NA } from "./panels-ch17-25.mjs";
import { OMNI_CHECKS, OMNI_NA } from "./omni-ch2-4.mjs";
import { AI_CHECKS, AI_NA } from "./ai-ch5-11-23.mjs";
import { PERF_CHECKS, extraWarnings } from "./perf.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const WORK = path.resolve(ROOT, "../..");
const UP = process.env.PRISM_UPSTREAM ?? path.join(WORK, "refs/obsidian-prism");
const RUN = process.env.PRISM_RUN ?? path.join(WORK, "refs-run-host");
const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
// PRISM_LANG=vi: cả hai bên ở tiếng Việt để ảnh cặp cùng chữ (replica theo ngôn ngữ Chrome và máy; /code vốn là tiếng
// Việt theo giao diện Synchro).
const VI = process.env.PRISM_LANG === "vi";
const ONLY = (process.env.PRISM_CHECKS ?? "").split(",").filter(Boolean);
// PRISM_SUITE=settings: chỉ các mục của thẻ Cài đặt (settings-ch9.mjs); =dock: chỉ Prism Dock (dock-ch20.mjs);
// =diff: chỉ diff trong lượt (inline-diff-ch6.mjs, tạo một phiên Levitate có lượt sửa tệp); =core: chỉ checks.mjs;
// =periodic: bảng chọn model với thanh mức và bảng tuần hoàn (periodic-ch8.mjs), rồi bàn phím 3D (periodic-3d.mjs); =enhancer: lớp làm đẹp chủ nhà
// (enhancer-ch15.mjs, enhancer-ch16-26.mjs: gập code, dải chấm lượt, Alt+↑/↓, menu chuột phải và lệnh /, bóng câu hỏi,
// hostPerf, quầng chờ quyết định; tạo phiên Levitate nhiều lượt); =mascot: linh vật, tàng thư, quán rượu
// (mascot-ch10.mjs); =wallpaper: ảnh nền dựng sẵn, HUD, chế độ ngắm (wallpaper-ch7.mjs, /code chặn cổng loopback của
// daemon như trang web thật); =panels: custom.css và phông terminal, thẻ dọc khung bên phải, phân vùng dự án, bản nháp
// ô soạn, bảo vệ ngữ cảnh (panels-ch17-25.mjs; /code dựng tạm dữ liệu ngữ cảnh 86% cho một phiên rồi trả lại);
// =omni: cổng xem tệp Omni, Sidebar Studio và dịch chữ chủ nhà (omni-ch2-4.mjs; tạo phiên Levitate có tệp mẫu);
// =ai: thẻ AI của Dock, dịch suy nghĩ, gợi ý và viết lại câu nhắn với nhà cung cấp giả ở cổng 3391 (ai-ch5-11-23.mjs;
// máy chủ giả lập chạy với SYNCHRO_PRISM_LOCAL_PORTS=3391);
// =perf: nhịp khung hình, việc dài, bộ nhớ theo máy đo của upstream (perf.mjs; chạy trên bản build production);
// mặc định: settings, dock và core.
const SUITE = process.env.PRISM_SUITE ?? "";
const SUITES = { settings: SETTINGS_CHECKS, dock: DOCK_CHECKS, diff: DIFF_CHECKS, periodic: [...PERIODIC_CHECKS, ...PERIODIC_3D_CHECKS],
  core: CHECKS, enhancer: [...ENHANCER_CH15_CHECKS, ...ENHANCER_REST_CHECKS], mascot: MASCOT_CHECKS,
  wallpaper: WALLPAPER_CHECKS, panels: PANELS_CHECKS, omni: OMNI_CHECKS, ai: AI_CHECKS,
  perf: PERF_CHECKS };
const SUITE_CHECKS = SUITES[SUITE] ?? [...CHECKS, ...SETTINGS_CHECKS, ...DOCK_CHECKS];
const TREE = path.join(ROOT, "vendor/obsidian-prism");
const HOME = path.join(RUN, "home"), LOGS = path.join(RUN, "logs");
// Chỗ bộ cài upstream đặt plugin trong thư mục nhà: hồ sơ AI được đọc ở đúng đường dẫn này.
const PLUGIN = [".gemini", "config", "plugins", "obsidian-prism"], COPY = path.join(HOME, ...PLUGIN);
const GUARD = path.join(ROOT, "tests/prism-ref/net-guard.mjs");
const REPLICA_PORT = 3390;
const DB = process.env.SYNCHRO_DB ?? path.join(ROOT, "data-mock/synchro.db");

const started = [];
const stopAll = async () => { while (started.length) await started.pop().stop(); };

async function login() {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ email: "admin@synchro.test", password: "synchro-mock-123" }) });
  const sess = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="));
  if (!sess) throw new Error("không đăng nhập được tài khoản giả lập (" + r.status + ")");
  return sess.split(";")[0].slice("synchro_session=".length);
}

async function tabOf(chrome, url, ready, cookie, { settle = true, preScript = "" } = {}) {
  const t = await chrome.newTab();
  await t.P("Page.enable"); await t.P("Runtime.enable");
  // Mục cần một cửa sổ vừa mở (thứ tự giao kênh) xin tab mới, có script chạy trước trang, rồi tự đóng. Địa chỉ khác thì
  // truyền vào đây chứ không mở rồi chuyển trang: chuyển ngay lúc daemon đang giao kênh làm mất câu trả lời của lần
  // giao đó, một tình huống người dùng mở cửa sổ mới không gặp.
  t.fresh = (pre, at = {}) => tabOf(chrome, at.url ?? url, at.ready ?? ready, cookie,
    { settle: false, preScript: pre });
  t.closeTab = (other) => chrome.browser.send("Target.closeTarget", { targetId: other.targetId });
  // Khung chạy ở tiến trình khác (trang trong sandbox của Omni) là một đích CDP riêng, không đọc được từ trang mẹ.
  t.frameEv = async (part, expression) => {
    const { targetInfos } = await chrome.browser.send("Target.getTargets", { filter: [{ type: "iframe" }] });
    const f = targetInfos.filter((x) => x.url.includes(part)).at(-1);
    if (!f) return null;
    const { sessionId } = await chrome.browser.send("Target.attachToTarget", { targetId: f.targetId, flatten: true });
    const r = await chrome.browser.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
    await chrome.browser.send("Target.detachFromTarget", { sessionId });
    return r.result.value;
  };
  if (preScript) await t.P("Page.addScriptToEvaluateOnNewDocument", { source: preScript });
  t.errors = [];
  t.on("Runtime.exceptionThrown", (p) => t.errors.push(p.exceptionDetails?.exception?.description
    ?? p.exceptionDetails?.text));
  t.on("Runtime.consoleAPICalled", (p) => {
    const text = p.args.map((a) => a.value ?? a.description ?? "").join(" ");
    if (p.type === "error" || text.includes("[prism-host]")) t.errors.push(`${p.type}: ${text}`.slice(0, 300));
  });
  await t.size(1440, 900);
  await t.P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  if (cookie) await t.P("Network.setCookie", { name: "synchro_session", value: cookie, url: BASE });
  await t.navigate(url, ready, 180000);
  await t.P("Page.bringToFront");
  if (!settle) return t;
  // Máy quá tải thì cả bản gốc cũng gắn chậm hơn một phút rưỡi.
  if (!(await t.until(PRISM_READY, 300000))) throw new Error("Prism không gắn vào " + url);
  await settlePrism(t);
  // Đợi daemon giao xong các kênh sau Ch1 (theo bậc, lô): tập thẻ <style> của kênh đứng yên 5 giây, khi tab ở trước.
  let last = "", since = Date.now();
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && Date.now() - since < 5000) {
    await sleep(500);
    const cur = await t.ev(`[...document.querySelectorAll('style[id^="ag-"]')].map((s) => s.id).sort().join()`);
    if (cur !== last) { last = cur; since = Date.now(); }
  }
  t.channels = last.split(",");
  return t;
}

const results = { at: new Date().toISOString(), checks: [] };
let failed = false;
try {
  rmSync(RUN, { recursive: true, force: true });
  for (const d of [RUN, HOME, LOGS]) mkdirSync(d, { recursive: true });
  cpSync(TREE, COPY, { recursive: true,
    filter: (src) => !/^[/\\](\.bundle-cache(\.json)?|config\.json|daemon\.log)$/.test(src.slice(TREE.length)) });
  // Gói bàn phím 3D ở cùng chỗ như thư mục cài của Levitate (server/codeprism.ts, ensurePacks).
  cpSync(`${TREE}-dlc`, path.join(COPY, "dist/dlc"), { recursive: true });
  const { createFreshInstallConfig } = createRequire(path.join(COPY, "cdp.js"))("./src/config/schema.cjs");
  // Cùng các hiệu ứng mở sẵn như tài khoản mới của Levitate, để hai bên so cùng một cấu hình.
  writeFileSync(path.join(COPY, "config.json"), JSON.stringify(createFreshInstallConfig(START_LOOK), null, 2) + "\n");
  if (!existsSync(path.join(UP, ".antigravity/host-mirror/native.css"))) {
    throw new Error("thiếu host mirror: chạy node tests/prism-ref/host-mirror.mjs trước");
  }
  const replica = launch(process.execPath, ["workbench/server.cjs"], {
    cwd: UP, env: { ...process.env, PORT: String(REPLICA_PORT) }, log: path.join(LOGS, "replica.log") });
  started.push(replica);
  if (!(await waitHttp(`http://127.0.0.1:${REPLICA_PORT}/`, 20000))) throw new Error("replica không lên");
  if (!(await waitHttp(BASE + "/api/models", 30000))) throw new Error("Synchro giả lập chưa chạy ở " + BASE);
  const cookie = await login();
  const chrome = await openChrome({ home: HOME, profile: path.join(RUN, "chrome-prof"),
      log: path.join(LOGS, "chrome.log"),
      extraArgs: VI ? ["--lang=vi-VN", "--accept-lang=vi-VN,vi"] : [] });
  started.push({ stop: () => chrome.close() });
  writeHostPortFile(HOME, chrome.portFileText);
  const sysLang = VI ? "vi_VN.UTF-8" : "en_US.UTF-8";
  const env = { ...process.env, HOME, LANG: sysLang, LC_ALL: sysLang };
  delete env.AG_CDP_PORT;
  started.push(launch(process.execPath, ["--import", GUARD, "sidecars/daemon/main.mjs", "--root", COPY],
    { cwd: COPY, env, log: path.join(LOGS, "daemon.log") }));

  const sides = {
    replica: await tabOf(chrome, `http://127.0.0.1:${REPLICA_PORT}/?view=home`, "document.readyState === 'complete'"),
    // Ảnh hai bên phải cùng nền: replica mở ở nền tối, nên đặt giao diện tối của Synchro (khóa "theme") trước khi
    // trang chạy.
    code: await tabOf(chrome, BASE + "/code", `!!document.querySelector('[data-testid="cs-editor"]')`, cookie,
      { preScript: `localStorage.setItem("theme", "dark")` }),
  };
  results.channelsAtStart = { replica: sides.replica.channels, code: sides.code.channels };
  // Thư mục cài và thư mục nhà mà daemon mỗi bên dùng (custom.css, project-partitions.json, bản nháp ô soạn), và với
  // /code: phiên chính mới nhất của tài khoản giả lập còn mở được, có lời gọi model đã ghi, cho các mục cần hội thoại.
  sides.replica.install = { root: COPY, home: HOME };
  const sql = (q) => JSON.parse(execFileSync("sqlite3", ["-json", DB, q], { encoding: "utf8" }) || "[]");
  const [{ id: uid }] = sql("SELECT id FROM users WHERE email = 'admin@synchro.test'");
  const acct = path.join(ROOT, "data-mock", "code-prism", uid);
  const [conv] = sql(`SELECT u.sid FROM code_usage u JOIN code_sessions s ON s.id = u.sid AND s.user_id = u.user_id
    AND s.deleted = 0 AND s.archived = 0 JOIN model_registry m ON m.key = u.model WHERE u.user_id = '${uid}'
    AND u.sub = '' GROUP BY u.sid ORDER BY MAX(u.id) DESC LIMIT 1`);
  const home = path.join(acct, "home");
  sides.code.install = { root: path.join(home, ...PLUGIN), home, base: BASE, cookie, db: DB, uid, sid: conv?.sid };
  for (const c of SUITE_CHECKS) {
    if (ONLY.length && !ONLY.includes(c.upstream)) continue;
    const row = { name: c.name, upstream: c.upstream };
    for (const [side, tab] of Object.entries(sides)) {
      tab.side = side;
      await tab.P("Page.bringToFront");
      try { row[side] = await c.run(tab); }
      catch (e) { row[side] = { ok: false, error: String(e.message).slice(0, 300) }; }
      // Kênh Prism còn trong trang sau mục này (thẻ <style> của các kênh), để thấy mục nào làm mất kênh.
      row[side].styles = await tab.ev(`document.querySelectorAll('style[id^="ag-"]').length`).catch(() => -1);
    }
    row.same = JSON.stringify(row.replica.same) === JSON.stringify(row.code.same);
    row.pass = Boolean(row.replica.ok && row.code.ok && row.same && !extraWarnings(row).length);
    if (!row.pass) failed = true;
    results.checks.push(row);
    if (SUITE === "perf") for (const side of ["replica", "code"])
      console.log(`      ${side.padEnd(8)}${JSON.stringify(row[side].info)}`);
    console.log(`${row.pass ? "đạt " : "HỎNG"}  ${c.upstream.padEnd(32)} ${c.name}`
      + (row.pass ? "" : `\n      replica ${JSON.stringify(row.replica).slice(0, 400)}\n      /code   `
        + JSON.stringify(row.code).slice(0, 400)));
  }
  const NA = { periodic: PERIODIC_NA, wallpaper: WALLPAPER_NA, panels: PANELS_NA, omni: OMNI_NA, ai: AI_NA }[SUITE];
  if (NA) {
    results.notApplicable = NA;
    for (const n of NA) console.log(`bỏ    ${n.upstream.padEnd(32)} ${n.why}`);
  }
  // Hai cửa sổ cùng một bản cài (cùng tài khoản): đổi cấu hình ở cửa sổ này, cửa sổ kia nhận qua lần giao của daemon,
  // không do trang tự hỏi định kỳ. Ở /code còn đếm các lần trang tự hỏi cấu hình (GET /api/code/prism ngoài SSE) trong
  // 35 giây đứng yên: phải bằng 0.
  results.twoTabs = {};
  for (const [side, url, ready, ck] of [
    ["replica", `http://127.0.0.1:${REPLICA_PORT}/?view=home`, "document.readyState === 'complete'", null],
    ["code", BASE + "/code", `!!document.querySelector('[data-testid="cs-editor"]')`, cookie]]) {
    const a = sides[side];
    const b = await tabOf(chrome, url, ready, ck);
    const polls = [];
    await b.P("Network.enable");
    b.on("Network.requestWillBeSent", (p) => {
      const u = new URL(p.request.url);
      const sse = u.searchParams.has("doc");
      if (u.pathname === "/api/code/prism" && p.request.method === "GET" && !sse) polls.push(u.href);
    });
    const p0 = await a.ev(`window.__agPrism.getState().cfg.palette`);
    const next = p0 === "warm" ? "obsidian" : "warm";
    const t0 = Date.now();
    await a.ev(`window.__agPrismSetting(${JSON.stringify(JSON.stringify({ key: "palette", value: next }))})`);
    const got = Boolean(await b.until(`window.__agPrism?.getState?.()?.cfg?.palette === ${JSON.stringify(next)}`,
      20000));
    const ms = Date.now() - t0;
    await a.ev(`window.__agPrismSetting(${JSON.stringify(JSON.stringify({ key: "palette", value: p0 }))})`);
    const back = Boolean(await b.until(`window.__agPrism?.getState?.()?.cfg?.palette === ${JSON.stringify(p0)}`,
      20000));
    if (side === "code") await sleep(35000);
    results.twoTabs[side] = { got, back, ms, polls: side === "code" ? polls.length : null };
    if (!got || !back || polls.length) failed = true;
    console.log(`${got && back && !polls.length ? "đạt " : "HỎNG"}  hai cửa sổ (${side}): nhận ${got} sau ${ms}ms,`
      + ` trả lại ${back}, tự hỏi ${polls.length}`);
    await chrome.browser.send("Target.closeTarget", { targetId: b.targetId });
  }
  results.state = (await sides.code.ev(`fetch('/api/code/prism?state=1').then((r) => r.json())`))?.state;
  results.pageErrors = { replica: sides.replica.errors.slice(0, 20), code: sides.code.errors.slice(0, 20) };
} catch (e) {
  failed = true;
  results.error = String(e?.stack ?? e);
  console.error("[prism-host]", e);
} finally {
  await stopAll();
  await sleep(200);
  writeFileSync(path.join(RUN, "prism-host.json"), JSON.stringify(results, null, 2) + "\n");
  // Nhật ký của daemon tham chiếu nằm trong bản chép: giữ lại trước khi xóa bản chép.
  if (existsSync(path.join(COPY, "daemon.log")))
    cpSync(path.join(COPY, "daemon.log"), path.join(LOGS, "prism-daemon.log"));
  rmSync(COPY, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
