// Cổng xem tệp Omni của /code như người ngoài thấy: route cùng origin app/api/code/prism/omni đứng trước
// omni-server.mjs của daemon tài khoản. Hai tài khoản giả lập, tab /code thật gọi binding thật của Prism
// (__agPrismOmniBridge), rồi gọi thẳng các địa chỉ nó trả về với cookie của chủ, của người khác và không cookie.
//
// 1. Đúng chủ: trang xem, siêu dữ liệu, luồng trùng từng byte, Range, HEAD, tên tệp có dấu và khoảng trắng.
// 2. Từ chối: chưa đăng nhập, tài khoản khác, khóa lạ, token sai, tệp ngoài workspace, phiên khác, tệp nhạy cảm,
//    đăng ký service worker; tệp tải thẳng mang CSP sandbox.
// 3. Trang HTML của người dùng: /sandbox/ chạy không cookie, không ra khỏi thư mục của trang.
// 4. Đổi phiên trong cùng một tab: đường dẫn tương đối theo phiên mới, phiên cũ không đọc được nữa.
// 5. Hiện trong thư mục / mở bằng ứng dụng: cây thư mục của tab, tải về máy người dùng; máy chủ không mở gì.
//
// Chạy (Synchro giả lập làn 2 ở http://localhost:3300): node tests/prism-host/omni-gate.mjs
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../prism-ref/lib.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";
import { clickOn, openNewSession } from "./enhancer-lib.mjs";

const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const RUN = mkdtempSync(path.join(os.tmpdir(), "prism-omni-gate-"));
const J = JSON.stringify;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : J(x)).slice(0, 600));
};
const post = (url, body, cookie = "") => fetch(BASE + url, { method: "POST",
  headers: { "content-type": "application/json", origin: BASE, cookie }, body: J(body) });
async function login(email, password) {
  const r = await post("/api/auth/login", { email, password });
  const s = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="));
  assert.ok(s, `không đăng nhập được ${email} (${r.status})`);
  return s.split(";")[0];
}

let chrome;
try {
  const me = await login("admin@synchro.test", "synchro-mock-123");
  const other = { email: "omni-b@synchro.test", password: "Member-pass-123" };
  await post("/api/auth/signup", { ...other, profile: { fullName: "omni-b", birthDate: "2000-01-01" } });
  const them = await login(other.email, other.password);

  chrome = await openChrome({ home: path.join(RUN, "home"), profile: path.join(RUN, "prof"),
    log: path.join(RUN, "chrome.log") });
  const tab = await chrome.newTab();
  await tab.P("Page.enable"); await tab.P("Runtime.enable");
  await tab.size(1440, 900);
  await tab.P("Network.setCookie", { name: "synchro_session", value: me.split("=")[1], url: BASE });
  await tab.navigate(BASE + "/code", `!!document.querySelector('[data-testid="cs-editor"]')`, 180000);
  await tab.P("Page.bringToFront");
  assert.ok(await tab.until(PRISM_READY, 90000), "Prism không gắn vào /code");
  assert.ok(await tab.until("typeof window.__agPrismOmniBridge?.call === 'function'", 60000), "chưa có cầu Omni");
  const rpc = (action, params = {}) => tab.ev(`window.__agPrismOmniBridge.call(${J({ action, ...params })}, 20000)`);

  /** Phiên mới trong tab (mở khung Tệp thì Levitate tạo phiên), với các tệp đã cho. */
  const session = async (files) => {
    await openNewSession(tab);
    const was = await tab.ev("location.hash");
    const open = `document.querySelector('[data-testid="cs-pane-files"]')`;
    if (await tab.ev(`${open}.getAttribute('aria-pressed') === 'true'`)) {
      await clickOn(tab, open, "đóng khung Tệp"); await sleep(400);
    }
    await clickOn(tab, open, "nút Tệp");
    const sid = await tab.until(`location.hash !== ${J(was)} && (location.hash.match(/s=(\\d+)/) || [])[1]`, 20000);
    assert.ok(sid, "không tạo được phiên");
    for (const [f, content] of Object.entries(files)) {
      const r = await post("/api/ws", { op: "write", sid, path: f, content }, me);
      assert.ok(r.ok, `không ghi được ${f} (${r.status})`);
    }
    return { sid, root: `/home/user/work/s${sid}` };
  };
  const CSV = "tên,số\nan,1\nbình,2\n", PAGE = "<!doctype html><link rel=stylesheet href=a.css><h1>Xin chào</h1>";
  const s1 = await session({ "ghi chú/bảng số.csv": CSV, "web/index.html": PAGE, "web/a.css": "h1{color:teal}",
    ".env": "KHOA=1", "goc.txt": "phiên một" });

  const info = await rpc("getServerInfo");
  const url = (route, p, token = info.token) =>
    `${info.baseUrl}/${route}?token=${token}&path=${encodeURIComponent(p)}`;
  const get = (u, cookie = me, o = {}) => fetch(u, { redirect: "manual", ...o, headers: { cookie, ...o.headers } });

  console.log("1. đúng chủ");
  ok(info?.ok && new RegExp(`^${BASE}/api/code/prism/omni/[A-Za-z0-9_-]{16,40}$`).test(info.baseUrl),
    "địa chỉ báo cho trang là origin Synchro", info?.baseUrl);
  const csv = `${s1.root}/ghi chú/bảng số.csv`;
  const rel = await rpc("resolvePath", { rawPath: "ghi chú/bảng số.csv" });
  ok(rel?.exists && rel.absPath === csv, "đường dẫn tương đối theo phiên của tab", rel);
  const view = await get(url("viewer", csv)), html = await view.text();
  ok(view.status === 200 && html.includes("<html") && !html.includes("127.0.0.1")
    && view.headers.get("content-security-policy")?.includes("object-src 'none'"), "trang xem với CSP của upstream",
  [view.status, view.headers.get("content-security-policy")]);
  const meta = await (await get(url("meta", csv))).json();
  ok(meta.ok && meta.textSlice === CSV && meta.previewKind === "table", "siêu dữ liệu", meta);
  const all = await get(url("stream", csv)), body = Buffer.from(await all.arrayBuffer());
  ok(all.status === 200 && body.equals(Buffer.from(CSV)), "nội dung trùng từng byte", all.status);
  const part = await get(url("stream", csv), me, { headers: { range: "bytes=2-7" } });
  ok(part.status === 206 && part.headers.get("content-range") === `bytes 2-7/${body.length}`
    && Buffer.from(await part.arrayBuffer()).equals(body.subarray(2, 8)), "Range", part.status);
  const head = await get(url("stream", csv), me, { method: "HEAD" });
  ok(head.status === 200 && (await head.text()) === "", "HEAD không có thân", head.status);

  console.log("2. từ chối");
  const no = async (n, u, cookie, want, o) => {
    const r = await get(u, cookie, o), t = await r.text();
    ok(want.includes(r.status) && !t.includes("bình,2") && !t.includes("KHOA") && !t.includes("phiên"), n,
      [r.status, t.slice(0, 200)]);
  };
  for (const route of ["viewer", "meta", "stream", "sandbox-init"]) {
    await no(`/${route} chưa đăng nhập`, url(route, csv), "", [401]);
    await no(`/${route} bằng tài khoản khác`, url(route, csv), them, [404]);
  }
  await no("khóa lạ", url("stream", csv).replace(/omni\/[^/]+/, "omni/" + "x".repeat(24)), me, [404]);
  await no("token sai", url("stream", csv, "0".repeat(64)), me, [401, 403]);
  await no("tệp của máy chủ", url("stream", "/etc/hosts"), me, [404]);
  await no("tệp dữ liệu của Synchro", url("stream", path.resolve("data-mock/synchro.db")), me, [404]);
  await no("'..' ra ngoài phiên", url("stream", `${s1.root}/../../.bashrc`), me, [404]);
  await no("tệp nhạy cảm", url("stream", `${s1.root}/.env`), me, [403]);
  await no("đăng ký service worker", url("stream", `${s1.root}/web/a.css`), me, [404],
    { headers: { "service-worker": "script" } });
  const raw = await get(url("stream", `${s1.root}/web/index.html`));
  ok(/(^|;\s*)sandbox/.test(raw.headers.get("content-security-policy") ?? ""),
    "mở thẳng địa chỉ tệp HTML: tài liệu bị sandbox", raw.headers.get("content-security-policy"));

  console.log("3. trang HTML của người dùng");
  const sb = await (await get(url("sandbox-init", `${s1.root}/web/index.html`))).json();
  ok(sb.ok && sb.url.startsWith(info.baseUrl + "/sandbox/"), "sandbox cùng origin", sb);
  const page = await get(sb.url, "", { headers: { origin: "null" } });
  ok(page.status === 200 && (await page.text()).includes("Xin chào")
    && page.headers.get("content-security-policy")?.startsWith("sandbox allow-scripts"),
  "trang chạy không cookie, origin rỗng", [page.status, page.headers.get("content-security-policy")]);
  const css = await get(sb.url.replace("index.html", "a.css"), "");
  ok(css.status === 200 && (await css.text()) === "h1{color:teal}", "tệp cạnh trang tải được", css.status);
  await no("ra khỏi thư mục của trang", sb.url.replace("index.html", "..%2Fgoc.txt"), "", [400, 403, 404]);
  await no("mã sandbox sai", sb.url.replace(/sandbox\/[^/]+/, "sandbox/" + "0".repeat(32)), "", [400, 401, 403, 404]);

  console.log("4. đổi phiên trong cùng tab");
  const s2 = await session({ "goc.txt": "phiên hai" });
  const r2 = await rpc("resolvePath", { rawPath: "goc.txt", workspaceHint: s1.root });
  ok(s2.sid !== s1.sid && r2?.absPath === `${s2.root}/goc.txt` && r2.exists, "gốc theo phiên mới", r2);
  let old = 200;
  for (let i = 0; i < 20 && old !== 404; i++) { old = (await get(url("stream", csv))).status; await sleep(300); }
  ok(old === 404, "tệp của phiên không còn mở: từ chối", old);
  ok((await (await get(url("stream", `${s2.root}/goc.txt`))).text()) === "phiên hai", "phiên đang mở đọc được");

  console.log("5. hiện trong thư mục, mở bằng ứng dụng");
  const down = path.join(RUN, "tai-ve");
  mkdirSync(down);
  await chrome.browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: down });
  const deep = `${s2.root}/a b/sâu/tệp.txt`;
  await post("/api/ws", { op: "write", sid: s2.sid, path: "a b/sâu/tệp.txt", content: "nội dung" }, me);
  const rv = await rpc("revealInFolder", { path: deep });
  ok(rv?.ok && await tab.until(`document.querySelector('.fp-row[aria-current="true"]')?.title === 'a b/sâu/tệp.txt'`,
    15000), "cây thư mục mở tới đúng tệp", rv);
  const op = await rpc("openExternal", { target: deep });
  let got = "";
  for (let i = 0; i < 40 && !got; i++) {
    await sleep(250);
    const f = path.join(down, "tệp.txt");
    if (existsSync(f)) got = readFileSync(f, "utf8");
  }
  ok(op?.ok && got === "nội dung", "tệp tải về máy người dùng", [op, got]);
  for (const [n, action, p] of [["hiện tệp ngoài phiên", "revealInFolder", { path: "/etc/hosts" }],
    ["mở tệp của phiên khác", "openExternal", { target: csv }],
    ["mở trang web (trang tự mở thẻ mới)", "openExternal", { target: "https://example.com/" }]]) {
    const r = await rpc(action, p);
    ok(r && r.ok === false, `${n}: máy chủ từ chối`, r);
  }
} catch (e) {
  fail++;
  console.error("  ✗ lỗi", e);
} finally {
  await chrome?.close();
  rmSync(RUN, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
