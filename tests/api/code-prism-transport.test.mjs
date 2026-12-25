// Đường truyền thay CDP (server/prismtransport.ts), không cần Synchro giả lập: daemon Prism thật của cây vendored chạy
// trong tiến trình này, "trang" là một ngữ cảnh vm nhận sự kiện SSE và chạy đúng script mà trang thật nạp.
// Chạy: node tests/api/code-prism-transport.test.mjs
//
// 1. Mọi đầu ra builder (cấu hình cài mới) đổi được thành thân hàm trả đúng giá trị hoàn tất như Runtime.evaluate:
//    biên dịch được, không rơi vào dạng "chạy nguyên văn"; vài mẫu chạy thử cho đúng giá trị.
// 2. Phiên CDP của upstream (src/cdp/transport.cjs) trên một tab: Runtime.enable báo ngữ cảnh mặc định, getFrameTree,
//    evaluate (giá trị, Promise, ngoại lệ, sai contextId), phương thức lạ trả lỗi -32601 và được ghi lại.
// 3. Binding: addBinding đẩy "bind" xuống trang; trang gọi binding cài đặt thì phiên nhận Runtime.bindingCalled đúng
//    ngữ cảnh; tài liệu cũ không gọi được; binding mà tiến trình daemon giữ lại được ghi trong tình trạng.
// 4. Script đầu tài liệu: newDocument có định nghĩa binding và script đã đặt, gỡ thì mất. Route nd/<tab> trả nó cho
//    đúng người đăng nhập, sau phần chủ nhà mà Prism đọc (ngôn ngữ giao diện, dấu trang đã có bản dịch riêng).
// 5. Tải lại: SSE đóng thì ngữ cảnh hủy, biểu thức đang chờ bị từ chối như Chrome; tài liệu mới thì frameNavigated,
//    ngữ cảnh mới, hai mốc tải. EventSource nối lại bằng địa chỉ cũ (chưa có tab) vẫn về đúng đích.
// 5b. Phiên Levitate đang mở trong tab: chỉ đúng tài liệu đang sống của tab đổi được.
// 6. Kho biểu thức chỉ trả cho đúng chủ, đúng một lần. Thư mục cài của tài khoản giữ config.json thật, phần còn lại là
//    liên kết tới cây vendored, và cây vendored không bị ghi gì.
// 7. URL ảnh master loopback trong biểu thức (ba dạng mã hóa) được thay bằng URL blob: trang tạo từ bản vendored cùng
//    origin; URL sai dạng bị bỏ. Lời gọi binding ảnh nền mang đường dẫn trên máy bị giữ, lời gọi khác đi tiếp.
// Daemon của tài khoản là tiến trình riêng (server/prismdaemon.mjs); phiên CDP ở đây là một phiên thứ hai trong tiến
// trình kiểm thử, như một công cụ gỡ lỗi thứ hai nối vào cùng tab.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { dumpBuilders } from "../lib/prismdump.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(20); }
  return null;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prism-transport-"));
process.env.DATA_DIR = path.join(tmp, "data");
fs.mkdirSync(process.env.DATA_DIR);
const ND = "app/api/code/prism/nd/[tab]/route";
const { "server/prismtransport": T, "server/authstore": A, [ND]: R } =
  await loadTs(["server/prismtransport", "server/authstore", ND]);
const B = await import("../../server/prismbuild.mjs");
const TREE = path.resolve("vendor/obsidian-prism");
const req = createRequire(path.join(TREE, "cdp.js"));
const { CdpSession } = req("./src/cdp/transport.cjs");
const { createFreshInstallConfig } = req("./src/config/schema.cjs");
const vendorBefore = fs.readdirSync(TREE).sort().join();

try {
  // ── 1. Dạng biểu thức ─────────────────────────────────────────────────────────────────────────────────────────
  console.log("1. giá trị hoàn tất của mọi đầu ra builder");
  {
    const dir = path.join(tmp, "build");
    fs.mkdirSync(dir);
    const configFile = path.join(dir, "config.json");
    fs.writeFileSync(configFile, JSON.stringify(createFreshInstallConfig(), null, 2) + "\n");
    const root = B.createPrismBuildRoot({ configFile, localeHint: "en-US", tree: TREE });
    const out = dumpBuilders(root.cdp, root.parts.ch1Templates, createFreshInstallConfig());
    let n = 0;
    const bad = [];
    for (const [k, v] of Object.entries(out)) {
      // Chỉ các chuỗi là mã gửi trang (đầu ra builder), không phải JSON/cờ.
      if (typeof v !== "string" || !v.trim() || v.startsWith("ERR")
          || v === "(off)" || /^(true|false|null|"|\{"|\[)/.test(v)) continue;
      if (k.endsWith("shouldEnable(file)") || k.endsWith("shouldEnable(cfg)") || k === "readConfig") continue;
      n++;
      const body = T.functionBody(v);
      try { new vm.Script(`(function(){${body}})`); }
      catch (e) { bad.push(`${k}: không biên dịch (${e.message})`); continue; }
      if (body === `\n${v}\n`) bad.push(`${k}: không xác định được giá trị hoàn tất`);
    }
    ok(n > 20 && bad.length === 0, `${n} đầu ra builder đổi được thành thân hàm có giá trị hoàn tất`, bad.join("\n"));
    const run = (src) => vm.runInNewContext(`(function(){${T.functionBody(src)}})()`);
    ok(run("{const a=2;(()=>a+1)()}") === 3, "khối {const…; biểu thức} trả biểu thức cuối");
    ok(run("/*#h:x*/{const[a,b]=[1,2];(()=>a+b)()}") === 3, "chú thích đầu và phân rã mảng");
    ok(run("(function(){return 4})();void 0") === undefined, "evalFireAndForget (…;void 0) trả undefined");
    ok(run("(function(){return 5})()") === 5, "biểu thức IIFE");
    ok(run("({a:1}).a") === 1, "biểu thức thường");
  }

  // ── 2–6. Một tab, một "trang" vm ──────────────────────────────────────────────────────────────────────────────
  const user = A.createUser({ email: "nd@prism.test", name: "Tab", verified: true });
  const uid = user.id, acctDir = path.join(tmp, "acct");
  const inst = path.join(acctDir, "home", ".gemini", "config", "plugins", "obsidian-prism");
  const host = await T.hostFor({ uid, acctDir, localeHint: "en-US", tree: TREE });
  const page = { events: [], doc: "doc-aaaaaaaa1", tab: "" };
  const ctx = vm.createContext({ console });
  ctx.window = ctx;
  // Như ui/codespace/prismhost.ts: chạy thunk, chờ Promise nếu cờ 1, gửi giá trị theo returnByValue.
  ctx.__synPrismRet = (id, flags, thunk) => {
    const send = (r) => T.settleEval(uid, id, r);
    let v;
    try { v = thunk(); }
    catch (e) {
      // Mã kênh cần DOM mà trang vm này không có: coi như kênh không làm gì. Báo lỗi thì daemon đóng phiên rồi gắn lại
      // mãi, và lời gọi binding rơi đúng lúc không có phiên nào nghe.
      send(/^(document|location|navigator) is not defined$/.test(e?.message) ? { s: "undef" }
        : { s: "err", e: String(e?.stack ?? e) });
      return;
    }
    const fin = (x) => send(x === undefined ? { s: "undef" } : { s: "ok", t: x === null ? "object" : typeof x,
      v: JSON.parse(JSON.stringify(x) ?? "null") });
    if (v && typeof v.then === "function" && flags & 1) v.then(fin, (e) => send({ s: "err", e: String(e) }));
    else fin(v);
  };
  let runEvals = true;
  const writer = (event, data) => {
    page.events.push({ event, data });
    if (event === "ev" && runEvals) {
      setImmediate(() => {
        const src = T.takeEvalScript(uid, data.id);
        if (src) vm.runInContext(src, ctx);
      });
    }
  };
  const url = "http://localhost:3300/code";
  let opened = host.open({ tab: "", doc: page.doc, url, title: "Levitate", pageHost: "localhost:3300", writer });
  page.tab = opened.tab;
  const t = opened.target;
  ok(T.TAB_ID.test(page.tab), "tab mới có id hợp lệ");

  console.log("2. phiên CDP của upstream trên tab");
  const sess = new CdpSession(t.socket());
  const evs = [];
  for (const m of ["Runtime.executionContextCreated", "Runtime.executionContextDestroyed",
    "Runtime.executionContextsCleared", "Page.frameNavigated", "Page.loadEventFired", "Runtime.bindingCalled"]) {
    sess.on(m, (p) => evs.push({ m, p }));
  }
  await sess.send("Page.enable", {});
  await sess.send("Runtime.enable", {});
  const created = evs.find((e) => e.m === "Runtime.executionContextCreated");
  ok(created?.p?.context?.id === opened.ctx && created.p.context.auxData?.isDefault === true,
    "Runtime.enable báo ngữ cảnh mặc định hiện tại", JSON.stringify(created));
  const tree = await sess.send("Page.getFrameTree", {});
  ok(tree?.frameTree?.frame?.id === created?.p?.context?.auxData?.frameId && tree.frameTree.frame.url === url,
    "getFrameTree: khung chính trùng frameId của ngữ cảnh", JSON.stringify(tree));
  const r1 = await sess.send("Runtime.evaluate", { expression: "({a:1,b:[2]})", returnByValue: true }, 5000);
  ok(JSON.stringify(r1?.result?.value) === '{"a":1,"b":[2]}', "evaluate trả giá trị", JSON.stringify(r1));
  const r2 = await sess.send("Runtime.evaluate", { expression: "Promise.resolve(7)", awaitPromise: true,
    returnByValue: true }, 5000);
  ok(r2?.result?.value === 7, "awaitPromise chờ Promise", JSON.stringify(r2));
  const r3 = await sess.send("Runtime.evaluate", { expression: "(()=>{throw new Error('hỏng')})()",
    returnByValue: true }, 5000);
  ok(!!r3?.exceptionDetails && /hỏng/.test(r3.exceptionDetails.exception?.description ?? ""),
    "ngoại lệ thành exceptionDetails", JSON.stringify(r3));
  const r4 = await sess.send("Runtime.evaluate", { expression: "1", contextId: 999999 }, 5000).catch((e) => e);
  ok(r4 instanceof Error && /Cannot find context/.test(r4.message), "contextId sai thì lỗi như Chrome", String(r4));
  const r5 = await sess.send("Target.getTargets", {}, 5000).catch((e) => e);
  ok(r5 instanceof Error && /wasn't found/.test(r5.message), "phương thức lạ trả lỗi wasn't found", String(r5));
  ok((await T.transportState(uid)).unknownMethods.includes("Target.getTargets"), "phương thức lạ được ghi lại");

  console.log("3. binding");
  await sess.send("Runtime.addBinding", { name: "__agPrismSetting" });
  ok(page.events.some((e) => e.event === "bind" && e.data.name === "__agPrismSetting"),
    "addBinding đẩy bind xuống trang");
  evs.length = 0;
  await T.bindingCall(uid, { tab: page.tab, doc: page.doc, name: "__agPrismSetting", payload: '{"action":"noop"}' });
  const bc = await until(() => evs.find((e) => e.m === "Runtime.bindingCalled"));
  ok(bc?.p?.name === "__agPrismSetting" && bc.p.executionContextId === opened.ctx
      && bc.p.payload === '{"action":"noop"}',
    "binding cài đặt thành Runtime.bindingCalled đúng ngữ cảnh", JSON.stringify(bc));
  evs.length = 0;
  await T.bindingCall(uid, { tab: page.tab, doc: "doc-khac-1234", name: "__agPrismSetting", payload: "{}" });
  await sleep(100);
  ok(!evs.some((e) => e.m === "Runtime.bindingCalled"), "tài liệu lạ không gọi được binding");
  ok(await until(async () => (await T.transportState(uid)).sessions > 0, 15000), "tiến trình daemon gắn vào tab");
  // Chế độ Chat hai cực không có cầu trên web: lần gọi dừng ở daemon và được ghi lại.
  await sess.send("Runtime.addBinding", { name: "__agPrismSidebarCall" });
  await T.bindingCall(uid, { tab: page.tab, doc: page.doc, name: "__agPrismSidebarCall",
    payload: JSON.stringify({ id: 8, action: "get-state", payload: {} }) });
  ok(await until(async () => (await T.transportState(uid)).heldBindings.includes("__agPrismSidebarCall")),
    "lần gọi chế độ Chat hai cực bị giữ và được ghi lại");
  ok(await until(async () => page.events.some((e) => e.event === "host" && e.data.what === "chat")),
    "trang được báo chế độ Trò chuyện không áp dụng");
  // Ba cầu AI đi vào phần xử lý của upstream (tests/api/code-prism-ai.test.mjs kiểm khóa và mạng của chúng).
  await sess.send("Runtime.addBinding", { name: "__agPrismThoughtCall" });
  await T.bindingCall(uid, { tab: page.tab, doc: page.doc, name: "__agPrismThoughtCall",
    payload: JSON.stringify({ id: 9, action: "get-config", input: {} }) });
  ok(await until(async () => (await T.transportState(uid)).daemon.forwardedCalls.__agPrismThoughtCall >= 1),
    "cầu suy nghĩ đi vào phần xử lý của upstream");

  console.log("4. script đầu tài liệu");
  const { identifier } = await sess.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__ndTest = 1;" });
  let nd = await T.newDocument(uid, page.tab, "doc-bbbbbbbb2");
  ok(nd.includes("window.__ndTest = 1;") && nd.includes('"__agPrismSetting"'), "newDocument có script và binding");
  const nctx = vm.createContext({});
  nctx.window = nctx;
  nctx.document = { head: null, documentElement: { appendChild() {} }, createElement: () => ({ remove() {} }) };
  // Script đầu tài liệu còn ghi chủ của bộ đệm mức dùng Prism vào localStorage của trang.
  const kept = new Map();
  nctx.localStorage = { get length() { return kept.size; }, key: (i) => [...kept.keys()][i] ?? null,
    getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  vm.runInContext(nd, nctx);
  ok(typeof nctx.__agPrismSetting === "function"
      && /native code/.test(Function.prototype.toString.call(nctx.__agPrismSetting)),
    "binding trong trang mới là hàm native");
  let threw = "";
  try { nctx.__agPrismSetting({}); } catch (e) { threw = `${e.constructor.name}: ${e.message}`; }
  ok(threw === "Error: Invalid arguments: should be exactly one string.",
    "gọi binding không phải chuỗi ném lỗi như Chrome",
    threw);
  {
    const B0 = "http://localhost:3300";
    const get = (cookie, tab = page.tab) => R.GET(new Request(`${B0}/api/code/prism/nd/${tab}?d=doc-bbbbbbbb2`,
      { headers: { host: "localhost:3300", ...(cookie ? { cookie } : {}) } }), { params: Promise.resolve({ tab }) });
    const cookie = A.createSession(user, new Request(B0), "password").split(";")[0];
    ok((await get("")).status === 401, "route nd: chưa đăng nhập thì 401");
    ok((await get(cookie, "x!")).status === 400, "route nd: id tab sai dạng thì 400");
    const res = await get(cookie), js = await res.text();
    ok(res.status === 200 && /javascript/.test(res.headers.get("content-type")) && js.includes("window.__ndTest = 1;"),
      "route nd: trả script đầu tài liệu của tab", `${res.status} ${js.slice(0, 200)}`);
    for (const [lang, want] of [["en", "en-US"], ["vi", "vi-VN"], [null, "vi-VN"]]) {
      const attrs = {}, w = vm.createContext({ console, navigator: {} });
      w.window = w;
      w.localStorage = { length: 0, key: () => null, setItem() {}, removeItem() {},
        getItem: (k) => (k === "p:uilang" && lang ? JSON.stringify(lang) : null) };
      // Prism đọc hai thứ này ngay khi script đầu tiên của nó được chèn.
      let seen = null;
      const root = { setAttribute: (k, v) => { attrs[k] = v; },
        appendChild: () => { seen ??= { lang: w.navigator.language, translated: "data-translated" in attrs }; } };
      w.document = { head: null, documentElement: root, createElement: () => ({ remove() {} }) };
      vm.runInContext(js, w);
      ok(seen?.lang === want && seen.translated && w.__synPrismHost?.tab === page.tab,
        `route nd: Synchro ${lang ?? "chưa chọn ngôn ngữ"} thì Prism đọc ${want}, đặt trước script của nó`,
        JSON.stringify(seen));
    }
  }
  await sess.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  nd = await T.newDocument(uid, page.tab, "doc-bbbbbbbb2");
  ok(!nd.includes("window.__ndTest"), "gỡ script thì trang mới không còn");

  console.log("5. tải lại và nối lại");
  runEvals = false;
  const pending = sess.send("Runtime.evaluate", { expression: "1", returnByValue: true }, 8000).catch((e) => e);
  await sleep(50);
  evs.length = 0;
  t.disconnectDoc(page.doc, writer);
  const rej = await pending;
  ok(rej instanceof Error && /Execution context was destroyed/.test(rej.message),
    "biểu thức đang chờ bị từ chối", String(rej));
  ok(evs.some((e) => e.m === "Runtime.executionContextDestroyed")
      && evs.some((e) => e.m === "Runtime.executionContextsCleared"),
    "SSE đóng thì ngữ cảnh hủy");
  runEvals = true;
  evs.length = 0;
  const doc2 = "doc-cccccccc3";
  opened = host.open({ tab: page.tab, doc: doc2, url, title: "Levitate", pageHost: "localhost:3300", writer });
  ok(opened.tab === page.tab && opened.target === t, "tải lại giữ đích");
  ok(["Page.frameNavigated", "Runtime.executionContextCreated", "Page.loadEventFired"]
    .every((m) => evs.some((e) => e.m === m)), "tài liệu mới: frameNavigated, ngữ cảnh mới, mốc tải",
  evs.map((e) => e.m).join());
  const r6 = await sess.send("Runtime.evaluate", { expression: "2", returnByValue: true }, 5000);
  ok(r6?.result?.value === 2, "evaluate chạy ở tài liệu mới");
  // EventSource nối lại bằng đúng địa chỉ lần đầu (tab rỗng, cùng doc).
  t.disconnectDoc(doc2, writer);
  evs.length = 0;
  const again = host.open({ tab: "", doc: doc2, url, title: "Levitate", pageHost: "localhost:3300", writer });
  ok(again.target === t && !evs.some((e) => e.m === "Page.frameNavigated")
    && evs.some((e) => e.m === "Runtime.executionContextCreated"),
    "nối lại nhận ra tài liệu qua doc, không điều hướng");

  console.log("5b. phiên Levitate của tab");
  ok(await T.setTargetSession(uid, { tab: page.tab, doc: doc2, session: 42 }), "trang báo phiên đang mở");
  ok((await T.transportState(uid)).tabs.find((x) => x.id === page.tab)?.session === 42,
    "tình trạng mang phiên của tab");
  ok(!(await T.setTargetSession(uid, { tab: page.tab, doc: page.doc, session: 7 })),
    "tài liệu cũ của tab không đổi được phiên");
  ok(await T.setTargetSession(uid, { tab: page.tab, doc: doc2, session: null }), "đóng phiên: null");

  console.log("6. kho biểu thức, thư mục cài");
  runEvals = false;
  const seen = new Set(page.events.filter((e) => e.event === "ev").map((e) => e.data.id));
  const p7 = sess.send("Runtime.evaluate", { expression: "3", returnByValue: true }, 3000).catch((e) => e);
  const id7 = (await until(() => page.events.find((e) => e.event === "ev" && !seen.has(e.data.id))?.data?.id)) ?? "";
  ok(T.takeEvalScript("người-khác", id7) === null, "người khác không lấy được biểu thức");
  const s7 = T.takeEvalScript(uid, id7);
  ok(typeof s7 === "string" && T.takeEvalScript(uid, id7) === null, "chủ lấy được đúng một lần");
  vm.runInContext(s7, ctx);
  ok((await p7)?.result?.value === 3, "giá trị về sau khi chạy script đã lấy");
  ok(fs.lstatSync(path.join(inst, "config.json")).isFile()
    && fs.lstatSync(path.join(inst, "cdp.js")).isSymbolicLink(), "thư mục cài: config.json thật, mã là liên kết");
  ok(fs.readdirSync(TREE).sort().join() === vendorBefore, "cây vendored không có tệp mới");

  console.log("7. ảnh master thành blob:, binding ảnh nền mang đường dẫn bị giữ");
  {
    const plain = "http://127.0.0.1:4567/masters/a-1.avif";
    const esc = String.raw`http:\u002f\u002f127.0.0.1:4567\u002fmasters\u002fb_2.png`;
    const esc2 = String.raw`http:\\u002f\\u002f127.0.0.1:4567\\u002fmasters\\u002fc.webp`;
    const mixed = `x(${JSON.stringify(plain)});y("${esc}");JSON.parse("{\\"u\\":\\"${esc2}\\"}")`;
    ok(JSON.stringify(T.masterFiles(mixed)) === '["a-1.avif","b_2.png","c.webp"]',
      "nhận URL master ở cả ba dạng", JSON.stringify(T.masterFiles(mixed)));
    ok(T.masterFiles("http://127.0.0.1:4567/api/wallpaper/media/a.avif").length === 0,
      "URL loopback khác (media của người dùng) không phải master");
    const swapped = T.withMasterBlobs(mixed, { "a-1.avif": "blob:A", "c.webp": "blob:C" });
    ok(swapped.includes('"blob:A"') && swapped.includes(esc) && swapped.includes("blob:C") && !swapped.includes(esc2),
      "chỉ thay tệp đã có URL blob:", swapped);
  }
  runEvals = true;
  const blob = "blob:http://localhost:3300/0b7c4d2e-5f6a-4b8c-9d0e-1f2a3b4c5d6e";
  const askedBefore = page.events.filter((e) => e.event === "masters").length;
  const pm = sess.send("Runtime.evaluate", { expression: '"http://127.0.0.1:4567/masters/daylight-blinds.avif"',
    returnByValue: true }, 12000);
  const ask = await until(() => page.events.filter((e) => e.event === "masters")[askedBefore]?.data);
  ok(JSON.stringify(ask?.files) === '["daylight-blinds.avif"]', "trang được xin đúng tệp master", JSON.stringify(ask));
  ok(!(await T.mastersReady(uid, { tab: page.tab, doc: page.doc, req: ask?.req, urls: {} })),
    "tài liệu cũ không trả lời được lần xin");
  ok(await T.mastersReady(uid, { tab: page.tab, doc: doc2, req: ask?.req,
    urls: { "daylight-blinds.avif": blob, "khac.avif": blob } }), "trang trả URL blob: (dạng http://host/uuid)");
  ok((await pm)?.result?.value === blob, "biểu thức chạy với URL blob: thay loopback", JSON.stringify(await pm));
  const again2 = await sess.send("Runtime.evaluate", {
    expression: '"http:\\u002f\\u002f127.0.0.1:4567\\u002fmasters\\u002fdaylight-blinds.avif"',
    returnByValue: true }, 5000);
  ok(again2?.result?.value === blob && page.events.filter((e) => e.event === "masters").length === askedBefore + 1,
    "tệp đã có URL thì dùng lại, không xin lần nữa", JSON.stringify(again2));
  const pbad = sess.send("Runtime.evaluate", { expression: '"http://127.0.0.1:4567/masters/depth.png"',
    returnByValue: true }, 12000);
  const ask2 = await until(() => page.events.filter((e) => e.event === "masters")[askedBefore + 1]?.data);
  await T.mastersReady(uid, { tab: page.tab, doc: doc2, req: ask2?.req,
    urls: { "depth.png": "javascript:alert(1)//" } });
  ok((await pbad)?.result?.value === "http://127.0.0.1:4567/masters/depth.png",
    "URL không phải blob: cùng dạng thì bỏ, giữ URL gốc");

  await sess.send("Runtime.addBinding", { name: "__agPrismWallpaperCall" });
  await T.bindingCall(uid, { tab: page.tab, doc: doc2, name: "__agPrismWallpaperCall",
    payload: JSON.stringify({ id: 1, action: "get-state", payload: {} }) });
  await sleep(500);
  ok(!(await T.transportState(uid)).heldBindings.includes("__agPrismWallpaperCall"),
    "lời gọi ảnh nền không mang đường dẫn đi tiếp tới daemon");
  await T.bindingCall(uid, { tab: page.tab, doc: doc2, name: "__agPrismWallpaperCall",
    payload: JSON.stringify({ id: 2, action: "set-config", payload: { source: { mediaPath: "/etc/hosts" } } }) });
  ok(await until(async () => (await T.transportState(uid)).heldBindings.includes("__agPrismWallpaperCall")),
    "lời gọi ảnh nền mang đường dẫn trên máy bị giữ");
  ok(await until(async () => page.events.some((e) => e.event === "host" && e.data.what === "wallpaper")),
    "trang được báo ảnh nền từ ổ đĩa không áp dụng");
  sess.close();
} catch (e) {
  fail++;
  console.error("  ✗ lỗi", e);
} finally {
  await T.stopAllHosts();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
