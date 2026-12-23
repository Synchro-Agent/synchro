// Chuyện hay gặp khi Synchro làm trong Chrome của người dùng, trên tiện ích THẬT: bấm Dừng giữa một lô, đổi trình duyệt
// giữa lượt, hai bên tải tệp cùng một trang, trang mở tab mới lúc người dùng đang xem tab khác, địa chỉ gõ thiếu, máy
// ngủ, Chrome tắt service worker. Lệnh đi đường của máy chủ (server/browsertools.ts). Không cần npm run dev:mock.
// Chạy tay: node tests/ui/ext-stories.mjs   (CHROME_PATH để dùng Chrome khác)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openExtLab } from "../lib/extlab.mjs";
import { loadTs } from "../lib/ts.mjs";
import { sleep, waitFor } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x?.content ?? x ?? null).slice(0, 600));
};
const data = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-extstory-"));
Object.assign(process.env, { DATA_DIR: data, DATA_KEY: "ext-stories-key", WS_AGENT_SECRET: "x".repeat(40) });

const HTML = { "content-type": "text/html; charset=utf-8" };
function page(req, res) {
  const u = new URL(req.url, `http://${req.headers.host}`), who = u.searchParams.get("ben");
  const html = (b) => { res.writeHead(200, HTML); res.end(`<!doctype html>${b}`); };
  if (u.pathname === "/dem") {
    return html(`<title>Đếm ${who}</title><button onclick="window.n = (window.n || 0) + 1">Bấm đếm</button>
      <a href="/tep/${who}.csv">Tải tệp</a> <a href="/trang-${who}" target="_blank" rel="noopener">Mở tab</a>
      <iframe src="http://127.0.0.1:${u.port}/khung?ben=${who}"></iframe>`);
  }
  if (u.pathname === "/khung") {
    // 127.0.0.1 ở đây là chính máy chủ Synchro (tiện ích không điều khiển), nên khung mở trang ở localhost.
    return html(`<button onclick="window.open('${L.SITE}/trang-khung-${who}')">Mở từ khung</button>`);
  }
  if (!u.pathname.startsWith("/tep/")) return false;
  res.writeHead(200, { "content-type": "text/csv", "content-disposition": "attachment" });
  res.end("a,b\n");
}

let B, L, live;
let seq = 0;
/** Một lượt chat đang chạy ở nơi s của tài khoản u; stop() là nút Dừng của khung chat. */
function chat(s, u = "u") {
  const id = `run${++seq}`, ctl = new AbortController(), ctx = { def: "user", surface: s, synchro: true, user: true };
  live.set(id, { store: "sqlite", s: 0, text: "", ctl, conv: id, uid: u, inbox: [] });
  const tool = (n, a = {}) => live.inRun(id, () => B.runBrowserTool(u, `browser_${n}`, a, ctx));
  return {
    tool, ctx,
    async ref(query) { return Number(/^\[(\d+)\]/m.exec((await tool("find", { query })).content)?.[1]); },
    stop() { ctl.abort(); this.end(); },
    end() { B.releaseBrowser(u, ctx); live.delete(id); },
  };
}
const inPage = async (end, expression) => {
  const t = (await L.targets()).find((x) => x.type === "page" && x.url.endsWith(end));
  return t ? L.ev(await L.attach(t.targetId), expression) : undefined;
};
const strip = (end) => inPage(end, `!!document.querySelector("synchro-control")`);
const chromeTabs = () => L.ev(L.pop, "chrome.tabs.query({}).then((l) => l.map((t) => t.url || t.pendingUrl))");
const pair = async (s, code, u = "u") => {
  L.codes[code] = { s, u };
  await L.op({ op: "pair", code });
  await waitFor(() => L.links(u).includes(s));
};

try {
  // Mọi tên miền .test về máy này: không trang thử nào gọi ra ngoài.
  L = await openExtLab({ name: "extstory", page,
    args: ["--window-size=1100,800", "--host-resolver-rules=MAP *.test 127.0.0.1"] });
  process.env.WS_AGENT_URL = L.SYN;
  const m = await loadTs(["browsertools", "runs/live"]);
  B = m.browsertools;
  live = Object.assign(m["runs/live"].live, { inRun: m["runs/live"].inRun });
  await pair("web", "WEB00001"); await pair("desktop", "DESK0001");
  const url = (s) => `${L.SITE}/dem?ben=${s}`, n = (s) => inPage(`?ben=${s}`, "window.n || 0");

  console.log("1. Bấm Dừng ở khung chat giữa một lô");
  {
    const w = chat("web"), d = chat("desktop");
    const lot = (ref, k) => ({ actions: Array(k).fill({ action: "click", ref }) });
    await w.tool("navigate", { url: url("web") }); await d.tool("navigate", { url: url("desktop") });
    const a = w.tool("batch", lot(await w.ref("Bấm đếm"), 20)), b = d.tool("batch", lot(await d.ref("Bấm đếm"), 4));
    await waitFor(async () => (await n("web")) >= 1);
    const t0 = Date.now();
    w.stop();
    ok((await a).content === "Người dùng đã dừng." && Date.now() - t0 < 1500, "lô dừng ngay", await a);
    await sleep(1500);
    const seen = await n("web");
    await sleep(3500);
    ok(await n("web") === seen && seen <= 3, "không còn cú bấm nào trong Chrome sau khi dừng", [seen, await n("web")]);
    ok(await strip("?ben=web") === false, "dải điều khiển gỡ ngay, không treo hai phút");
    ok(/4\/4/.test((await b).content) && await n("desktop") === 4, "Desktop làm trọn việc của mình", await b);
    d.end();
    ok(await waitFor(async () => (await strip("?ben=desktop")) === false, 3000), "hết lượt Desktop: gỡ dải");
    const next = chat("web"), r = await next.tool("read");
    ok(!r.is_error, "lượt sau ở Web dùng lại được ngay", r);
    next.end();
  }

  console.log("2. Hai đoạn chat cùng ở Web: dừng một, đoạn kia làm tiếp");
  {
    const one = chat("web"), two = chat("web");
    await one.tool("navigate", { url: url("web") });
    const ref = await one.ref("Bấm đếm");
    const a = one.tool("batch", { actions: Array(20).fill({ action: "click", ref }) });
    const b = two.tool("wait", { selector: "#khong-co", timeout: 3000 });
    await waitFor(async () => (await n("web")) >= 1);
    one.stop();
    ok((await a).is_error && /Hết thời gian chờ/.test((await b).content), "đoạn kia không bị dừng theo", await b);
    const r = await two.tool("read");
    ok(!r.is_error, "và vẫn đọc trang được", r);
    two.end();
  }

  console.log("3. Đổi sang trình duyệt Synchro giữa lượt, rồi hết lượt");
  {
    const c = chat("web");
    await c.tool("navigate", { url: url("web") });
    ok(await strip("?ben=web") === true, "đang làm: có dải điều khiển");
    await c.tool("read", { browser: "synchro" });
    c.end();
    ok(await waitFor(async () => (await strip("?ben=web")) === false, 3000), "Chrome vẫn được trả lại");
  }

  console.log("4. Hai bên tải tệp trên cùng một trang");
  {
    const w = chat("web"), d = chat("desktop");
    await w.tool("navigate", { url: url("web") }); await d.tool("navigate", { url: url("desktop") });
    const rw = await w.ref("Tải tệp"), rd = await d.ref("Tải tệp");
    await d.tool("click", { ref: rd }); await w.tool("click", { ref: rw });
    const lw = (await w.tool("downloads", { op: "list" })).content;
    const ld = (await d.tool("downloads", { op: "list" })).content;
    ok(/web\.csv/.test(lw) && !/desktop\.csv/.test(lw) && /desktop\.csv/.test(ld) && !/web\.csv/.test(ld),
      "mỗi bên chỉ thấy tệp của mình", [lw, ld]);
    w.end(); d.end();
  }

  console.log("5. Trang mở tab mới lúc người dùng xem tab khác");
  for (const scope of ["group", "all"]) {
    await L.op({ op: "scope", v: scope });
    const d = chat("desktop");
    await d.tool("navigate", { url: url("desktop") });
    for (const [what, label, title] of [["liên kết", "Mở tab", "/trang-desktop"],
      ["khung khác nguồn", "Mở từ khung", "/trang-khung-desktop"]]) {
      const ref = await d.ref(label);
      await L.ev(L.pop, `chrome.tabs.create({ url: "${L.SITE}/nguoi-dung", active: true }).then(() => 1)`);
      const r = await d.tool("click", { ref });
      ok(r.content.includes(title), `${scope}, ${what}: sang đúng tab trang vừa mở`, r);
      await d.tool("tabs", { op: "close" });
      await d.tool("navigate", { url: url("desktop") });
    }
    const act = d.tool("click", { ref: await d.ref("Bấm đếm") });
    await sleep(150);
    await L.ev(L.pop, `chrome.tabs.create({ url: "${L.SITE}/nguoi-dung-2", active: true }).then(() => 1)`);
    const r = await act;
    ok(/Đếm desktop/.test(r.content), `${scope}: người dùng tự mở tab thì không nhảy theo`, r);
    d.end();
  }
  await L.op({ op: "scope", v: "group" });

  console.log("6. Mở tab mới bằng địa chỉ gõ tay");
  {
    const w = chat("web"), blanks = async () => (await chromeTabs()).filter((x) => x === "about:blank").length;
    const was = await blanks();
    let r = await w.tool("tabs", { op: "new", url: `abc.localhost:${L.port}/x` });
    ok(!r.is_error && /Trang \/x/.test(r.content), "thiếu http: vẫn mở đúng trang", r);
    r = await w.tool("tabs", { op: "new", url: `http://vidu.test:${L.port}/` });
    ok(!r.is_error && /không mã hóa/.test(r.content), "trang không mã hóa: mở ra và nói Synchro không điều khiển", r);
    r = await w.tool("navigate", { url: `http://vidu.test:${L.port}/` });
    ok(!r.is_error && /không mã hóa/.test(r.content), "đi tới trang đó trong tab đang dùng cũng nói vậy", r);
    r = await w.tool("tabs", { op: "new", url: "javascript:alert(1)" });
    ok(r.is_error && /http/.test(r.content), "địa chỉ không phải trang web: từ chối", r);
    ok(await blanks() === was, "và không để lại tab trống");
    w.end();
  }

  console.log("7. Máy ngủ rồi thức: cổng cũ chết mà không báo");
  {
    const w = chat("web");
    await w.tool("navigate", { url: url("web") });
    const old = [...L.sockets].filter((c) => c.surface === "web" && c.readyState === 1).at(-1);
    old._socket.pause(); // máy chủ không còn nghe được gì từ cổng này
    const slow = w.tool("wait", { selector: "#khong-co", timeout: 60_000 }), t0 = Date.now();
    await sleep(500);
    await L.killWorker();
    await L.op({ op: "status" }); // mở cửa sổ tiện ích: service worker chạy lại và nối cổng mới
    const r = await slow;
    ok(r.is_error && /gián đoạn|mất kết nối/i.test(r.content) && Date.now() - t0 < 20_000,
      "thao tác dở báo gián đoạn sớm", [Date.now() - t0, r.content]);
    ok(!(await w.tool("read")).is_error, "thao tác sau chạy bình thường");
    w.end();
  }

  console.log("8. Chrome tắt service worker giữa một lô");
  {
    const d = chat("desktop");
    await d.tool("navigate", { url: url("desktop") });
    const a = d.tool("batch", { actions: Array(10).fill({ action: "click", ref: await d.ref("Bấm đếm") }) });
    await waitFor(async () => (await n("desktop")) >= 1);
    const t0 = Date.now();
    await L.killWorker();
    const r = await a;
    ok(r.is_error && Date.now() - t0 < 10_000, "lô báo gián đoạn, không treo", r);
    const x = await d.tool("read");
    ok(!x.is_error && /Đếm desktop/.test(x.content), "lệnh sau đợi nối lại rồi đọc đúng trang cũ", x);
    d.end();
    ok(await waitFor(async () => (await strip("?ben=desktop")) === false, 5000), "không để sót dải điều khiển");
  }

  console.log("9. Autopilot làm cùng lúc với Web và Desktop, tạm dừng một bên");
  {
    const all = ["web", "desktop", "task"].map((s) => [s, chat(s)]);
    const r = await Promise.all(all.map(([s, c]) => c.tool("navigate", { url: url(s) })));
    ok(r.every((x, i) => x.content.includes(`Đếm ${all[i][0]}`)), "ba bên ba trang", r.map((x) => x.content));
    const groups = await L.ev(L.pop, "chrome.tabGroups.query({}).then((g) => g.map((x) => x.title).sort().join())");
    ok(/Autopilot.*Desktop.*Web/.test(groups), "ba nhóm tab ghi rõ bên nào", groups);
    await L.op({ op: "pause", lane: "desktop" });
    let done = false;
    const held = all[1][1].tool("read").then((x) => { done = true; return x; });
    ok(!(await all[0][1].tool("read")).is_error && !(await all[2][1].tool("read")).is_error && !done,
      "tạm dừng Desktop: Web và Autopilot vẫn làm, Desktop chờ");
    await L.op({ op: "resume", lane: "desktop" });
    ok(/Đếm desktop/.test((await held).content), "bấm Tiếp tục: Desktop làm nốt", await held);
    for (const [, c] of all) c.end();
  }

  console.log("10. Hai tài khoản trên một Chrome: Web của người này, Desktop của người kia");
  {
    await L.op({ op: "unpair", slot: "desktop" });
    await pair("desktop", "DESK0002", "v");
    ok(L.links("u") === "web" && L.links("v") === "desktop", "mỗi tài khoản một kết nối", [L.links("u"), L.links("v")]);
    const a = chat("web", "u"), b = chat("desktop", "v");
    await a.tool("navigate", { url: url("web") }); await b.tool("navigate", { url: url("desktop") });
    const [x, y] = [await a.tool("tabs", { op: "list" }), await b.tool("tabs", { op: "list" })];
    ok(!/▶[^\n]*Đếm desktop/.test(x.content) && /▶[^\n]*Đếm desktop/.test(y.content), "mỗi người một tab đang làm",
      [x.content, y.content]);
    ok(!JSON.stringify(L.relay.info("u")).includes("ben=desktop") && !JSON.stringify(L.relay.info("v"))
      .includes("ben=web"), "không ai thấy trang của người kia trong trạng thái",
      [L.relay.info("u"), L.relay.info("v")]);
    b.stop();
    ok(!(await a.tool("read")).is_error, "người kia bấm Dừng: người này không bị dừng");
    a.end();
  }
} catch (e) { ok(false, "chạy hết bài", e.stack); }
finally {
  await L?.close();
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
