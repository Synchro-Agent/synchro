// Chạy thật biểu thức Ch1 của gốc ghép Synchro (server/prismbuild.mjs + server/prismguard.ts) và so với cdp.js thật.
//   goc:      replica gốc của upstream (workbench/server.cjs, cổng 3390, CSS chủ nhà thật), Ch1 = buildInjectExpression
//             của cdp.js thật (bản chép upstream, config.json cài mới, LANG = ngôn ngữ trình duyệt), chạy qua CDP như
//             inject.js làm.
//   levitate: /code của Synchro giả lập làn 2 mở ở một TÊN MÁY KHÔNG PHẢI LOOPBACK (synchro.test, Chrome trỏ về
//             127.0.0.1), lớp Prism cũ của Levitate tắt như bộ tham chiếu S0; Ch1 = gốc ghép của Synchro với
//             config.json cài mới của tài khoản và gợi ý ngôn ngữ = navigator.language của trang.
// Đối chứng: cùng biểu thức nguyên văn (chưa thay) trên synchro.test phải bị bước chặn của Prism từ chối
// (skipped-non-host); biểu thức đã thay phải gắn (ok); và nguyên văn trên localhost (giả lập) gắn mà không cần thay.
// Ảnh: ch1-off-* (replica chưa tiêm / /code với biểu thức bị chặn) và ch1-home-* (Ch1 đã gắn), -goc và -levitate.
// Đường truyền thay CDP là bước sau; ở đây biểu thức được giao bằng CDP của bộ thử.
//
// Chạy (giả lập làn 2 đã chạy với SYNCHRO_ALLOWED_ORIGINS=http://synchro.test:3300, như máy chủ thật đặt tên miền
// của nó; host mirror đã dựng bằng tests/prism-ref/host-mirror.mjs):
//   node tests/prism-build/live.mjs
// Biến: SYNCHRO_URL (mặc định http://localhost:3300), PRISM_UPSTREAM, PRISM_SHOTS (mặc định screens/verbatim/S2).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { INVENTORY_EXPR } from "../prism-ref/inventory.mjs";
import { launch, openChrome, sleep, waitHttp } from "../prism-ref/lib.mjs";
import { PRISM_BRIEF, settlePrism } from "../prism-ref/states.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const WORK = path.resolve(HERE, "../../../..");
const UP = process.env.PRISM_UPSTREAM ?? path.join(WORK, "refs/obsidian-prism");
const SHOTS = process.env.PRISM_SHOTS ?? path.join(WORK, "screens/verbatim/S2");
const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const NAME = "synchro.test", PORT = new URL(BASE).port;
const GUARDED = `http://${NAME}:${PORT}`;
const REPLICA = "http://127.0.0.1:3390";
const SIZES = [["", 1440, 900, false], ["-mobile", 390, 844, true]];
const log = (...a) => console.log("[prism-build]", ...a);

// Cùng môi trường mà giả lập làn 2 chạy, để guardForPage chọn tên máy như máy chủ đó.
process.env.APP_URL = BASE;
process.env.SYNCHRO_ALLOWED_ORIGINS = GUARDED;
const { "server/prismguard": G } = await loadTs(["server/prismguard"]);
const B = await import("../../server/prismbuild.mjs");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prism-build-live-"));
const started = [];
const results = { at: new Date().toISOString(), page: GUARDED + "/code", replica: REPLICA + "/?view=home" };
let chrome;
try {
  // 1. Bản chép upstream (cdp.js thật) và thư mục tài khoản, cả hai với config.json cài mới như bộ cài ghi.
  const copy = path.join(tmp, "real"), acct = path.join(tmp, "acct");
  fs.cpSync(UP, copy, { recursive: true, filter: (s) => !/^[/\\](\.git|\.antigravity)$/.test(s.slice(UP.length)) });
  const { createFreshInstallConfig } = (await import(path.join(copy, "src/config/schema.cjs"))).default;
  const fresh = JSON.stringify(createFreshInstallConfig(), null, 2) + "\n";
  for (const d of [copy, acct]) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "config.json"), fresh);
  }

  // 2. Replica tại chỗ (không ghi tệp nào của bản clone), Chrome ẩn trỏ synchro.test về máy này.
  const replica = launch(process.execPath, ["workbench/server.cjs"], {
    cwd: UP, env: { ...process.env, PORT: "3390" }, log: path.join(tmp, "replica.log") });
  started.push(replica);
  if (!(await waitHttp(REPLICA + "/", 20000))) throw new Error("replica không lên");
  const mirror = await fetch(REPLICA + "/api/host-mirror/native.css");
  if (mirror.headers.get("x-host-mirror") !== "live") throw new Error("replica không có CSS thật của chủ nhà");
  if (!(await waitHttp(BASE + "/api/models", 30000))) throw new Error("Synchro giả lập làn 2 chưa chạy ở " + BASE);
  const lg = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json",
    origin: BASE }, body: JSON.stringify({ email: "admin@synchro.test", password: "synchro-mock-123" }) });
  const cookie = (lg.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="))?.split(";")[0];
  if (!cookie) throw new Error("không đăng nhập được tài khoản giả lập (" + lg.status + ")");
  const home = path.join(tmp, "home");
  fs.mkdirSync(home);
  chrome = await openChrome({ home, profile: path.join(tmp, "chrome"), log: path.join(tmp, "chrome.log"),
    extraArgs: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1`] });
  started.push({ stop: () => chrome.close() });

  const shoot = async (tab, name, side) => {
    await tab.P("Page.bringToFront");
    for (const [suffix, w, h, mobile] of SIZES) {
      await tab.size(w, h, mobile);
      await sleep(1200);
      await tab.shot(path.join(SHOTS, `${name}${suffix}-${side}.png`));
    }
    await tab.size(1440, 900, false);
  };
  const dark = (t) => t.P("Emulation.setEmulatedMedia",
    { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  const run = (t, expr) => t.P("Runtime.evaluate", { expression: expr, returnByValue: true })
    .then((r) => (r.exceptionDetails ? { thrown: r.exceptionDetails.exception?.description } : r.result.value));

  // /code với lớp Prism cũ của Levitate tắt (cùng cách tests/prism-ref/run.mjs), đăng nhập bằng cookie.
  const codeTab = async (base) => {
    const t = await chrome.newTab();
    for (const d of ["Page", "Runtime", "Network"]) await t.P(`${d}.enable`);
    await t.size(1440, 900);
    await dark(t);
    await t.P("Network.setBlockedURLs",
      { urls: ["*/code-space/prism/*", "*/code-space/PRISM.sha256", "*/api/code/prism*"] });
    await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '.cs-toast[role="alert"], nextjs-portal { display: none !important; }';
      document.head.appendChild(st); });` });
    await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: base });
    await t.navigate(base + "/code", `!!document.querySelector('[data-testid="cs-editor"]')`, 180000);
    await sleep(1500);
    return t;
  };

  // 3. Ngôn ngữ trình duyệt (gợi ý cho gốc ghép, LANG cho cdp.js thật), rồi dựng hai biểu thức.
  const probe = await codeTab(GUARDED);
  const lang = await probe.ev("navigator.language");
  results.navigatorLanguage = lang;
  const env = { ...process.env, LANG: lang };
  delete env.LC_ALL; delete env.LC_MESSAGES;
  const exprFile = path.join(tmp, "real-ch1.js");
  const r = spawnSync(process.execPath, ["-e",
    "require('fs').writeFileSync(process.argv[2], require(process.argv[1]).buildInjectExpression(null))",
    path.join(copy, "cdp.js"), exprFile], { env, encoding: "utf8", timeout: 5 * 60_000 });
  if (r.status !== 0) throw new Error("cdp.js thật lỗi: " + r.stderr.slice(-800));
  const real = fs.readFileSync(exprFile, "utf8");
  const root = B.createPrismBuildRoot({ configFile: path.join(acct, "config.json"), localeHint: lang });
  const mine = root.cdp.buildInjectExpression(null);
  const guarded = G.guardForPage(mine, `${NAME}:${PORT}`);
  results.expression = { bytes: real.length, sameAsCdpJs: mine === real, guardHost: G.guardHostname(`${NAME}:${PORT}`),
    guardSites: G.applyHostGuard(mine, NAME).sites,
    localhostUnchanged: G.guardForPage(mine, `localhost:${PORT}`) === mine };
  log("biểu thức", JSON.stringify(results.expression));

  // 4. Đối chứng trên synchro.test: nguyên văn bị chặn; trên localhost: nguyên văn gắn.
  results.unguardedOnSynchroTest = await run(probe, mine);
  await sleep(1500);
  results.unguardedOnSynchroTest.mounted = await probe.ev("!!(window.__agPrism || window.__agClaudeStyle)");
  await shoot(probe, "ch1-off", "levitate");
  await chrome.browser.send("Target.closeTarget", { targetId: probe.targetId });
  const local = await codeTab(BASE);
  results.verbatimOnLocalhost = await run(local, mine);
  results.verbatimOnLocalhost.settled = await settlePrism(local, 30000);
  await chrome.browser.send("Target.closeTarget", { targetId: local.targetId });

  // 5. Cặp ảnh: replica + cdp.js thật, /code ở synchro.test + biểu thức của Synchro đã thay.
  const rep = await chrome.newTab();
  for (const d of ["Page", "Runtime"]) await rep.P(`${d}.enable`);
  await rep.size(1440, 900);
  await dark(rep);
  await rep.navigate(results.replica);
  await sleep(1500);
  await shoot(rep, "ch1-off", "goc");
  results.goc = { ch1: await run(rep, real), settled: await settlePrism(rep, 30000) };
  await sleep(2500);
  results.goc.brief = await rep.ev(PRISM_BRIEF);
  results.goc.inventory = await rep.ev(INVENTORY_EXPR);
  await shoot(rep, "ch1-home", "goc");

  const code = await codeTab(GUARDED);
  results.levitate = { ch1: await run(code, guarded), settled: await settlePrism(code, 30000) };
  await sleep(2500);
  results.levitate.brief = await code.ev(PRISM_BRIEF);
  results.levitate.inventory = await code.ev(INVENTORY_EXPR);
  await shoot(code, "ch1-home", "levitate");
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, "live.json"), JSON.stringify(results, null, 2));
  const pass = results.expression.sameAsCdpJs && results.unguardedOnSynchroTest.status === "skipped-non-host"
    && !results.unguardedOnSynchroTest.mounted && results.verbatimOnLocalhost.status === "ok"
    && results.goc.ch1.status === "ok" && results.levitate.ch1.status === "ok" && results.levitate.settled;
  log(pass ? "ĐẠT" : "LỖI", JSON.stringify({ unguarded: results.unguardedOnSynchroTest,
    local: results.verbatimOnLocalhost,
    goc: results.goc.ch1, levitate: results.levitate.ch1 }));
  process.exitCode = pass ? 0 : 1;
} finally {
  while (started.length) await started.pop().stop();
  fs.rmSync(tmp, { recursive: true, force: true });
}
