// Làn điều khiển trong tiện ích (extension/control.js): chat ở web, chat ở Synchro Desktop và Autopilot làm song song,
// mỗi bên một tab, một nhóm tab, một nút Dừng; không bên nào cướp tab của bên kia. Chạy đúng bản đóng gói của tiện ích
// (extension/build.mjs) trên lớp chrome.* giả. Chạy: node tests/api/ext-lanes.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { writeExtension } from "../../extension/build.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-lanes-"));
const EXT = writeExtension(process.cwd(), "https://synchro.test", path.join(tmp, "ext"));
fs.writeFileSync(path.join(EXT, "package.json"), "{\"type\":\"module\"}");
Object.defineProperty(globalThis, "navigator", { value: { language: "vi" }, configurable: true });
const { createControl } = await import(pathToFileURL(path.join(EXT, "control.js")).href);
console.debug = () => {};

// Lớp chrome.* giả: tab, nhóm tab, chrome.debugger, tải xuống; ghi lại mọi script chèn vào trang.
function fake(tabs = []) {
  const ev = () => { const l = [];
  return { addListener: (f) => l.push(f), fire: (...a) => l.forEach((f) => f(...a)) }; };
  const T = new Map(), G = new Map(), W = { T, G, attached: new Set(), scripts: [], slow: 0, refuse: null, keys: [] };
  let tid = 100, gid = 0;
  const add = (o) => { const t = { id: ++tid, windowId: 1, groupId: -1, active: false, title: "", url: "about:blank",
    ...o }; T.set(t.id, t); return t; };
  for (const t of tabs) add(t);
  const need = (id) => { const t = T.get(id); if (!t) throw new Error(`No tab with id: ${id}`); return t; };
  W.chrome = {
    tabs: {
      get: async (id) => ({ ...need(id) }),
        query: async (q = {}) => [...T.values()].filter((t) =>
        q.active === undefined || t.active === q.active).map((t) => ({ ...t })),
      create: async (o) => { const t = add({ url: o.url, active: !!o.active }); W.chrome.tabs.onCreated.fire({ ...t });
      return { ...t }; },
      update: async (id, o) => { const t = need(id);
      if (o.active) for (const x of T.values()) x.active = x === t; if (o.url) t.url = o.url; return { ...t }; },
      remove: async (id) => { need(id); T.delete(id); W.attached.delete(id); W.chrome.tabs.onRemoved.fire(id); },
      group: async (o) => { const g = o.groupId ?? ++gid;
      if (!G.has(g)) G.set(g, { id: g, windowId: 1, title: "" }); for (const id of o.tabIds) need(id).groupId = g;
      return g; },
      ungroup: async (ids) => { for (const id of ids) need(id).groupId = -1; },
      onCreated: ev(), onRemoved: ev(), onUpdated: ev(), onActivated: ev(),
    },
    tabGroups: {
      get: async (id) => { if (!G.has(id)) throw new Error("No group"); return { ...G.get(id) }; },
      query: async (q) => [...G.values()].filter((g) => g.title === q.title),
        update: async (id, o) => Object.assign(G.get(id), o),
    },
    windows: { getLastFocused: async () => ({ id: 1, type: "normal" }), getAll: async () => [{ id: 1, type: "normal" }],
      create: async () => ({ id: 1 }) },
    debugger: {
      attach: async ({ tabId }) =>
        { await sleep(W.slow); if (W.refuse) throw new Error(W.refuse); need(tabId);
        if (W.attached.has(tabId)) throw new Error("Another debugger is already attached"); W.attached.add(tabId); },
      detach: async ({ tabId }) => { W.attached.delete(tabId); },
      sendCommand: async ({ tabId }, m, p = {}) => {
        if (m.startsWith("Input.") && p.type !== "mouseMoved") W.keys.push({ tabId, m });
        const t = need(tabId), e = String(p.expression ?? p.source ?? "");
        if (m === "Page.navigate") { t.url = p.url; t.title = `Trang ${new URL(p.url).host}`; return { frameId: "f" }; }
        if (m !== "Runtime.evaluate" && m !== "Page.addScriptToEvaluateOnNewDocument") return {};
        W.scripts.push({ tabId, e });
        if (W.block?.(e)) await W.gate;
        if (e.includes("location.href")) return { result: { value: { url: t.url, title: t.title } } };
        return { result: { value: e === "document.readyState" ? "complete" : e === "1+1" ? 2 : null } };
      },
      onEvent: ev(), onDetach: ev(),
    },
    downloads: { onCreated: ev(), onChanged: ev(), search: async () => [] },
  };
  W.titles = (id) => (T.get(id)?.groupId > 0 ? G.get(T.get(id).groupId).title : "");
  return W;
}
const make = (W, o = {}) => {
  const sent = [], saved = [];
  const C = createControl(W.chrome,
    { scope: "all", origins: () => ["https://synchro.test"], notify: (m, via) => sent.push({ via, ...m }),
    save: (v) => saved.push(v), ...o });
  return Object.assign(C, { sent, saved });
};
const err = (p) => p.then(() => 0, (e) => e.status);
const open = (C, lane, url, turn = lane) =>
  C.call({ action: "tabs", op: "new", url }, turn, lane, lane === "task" ? "web" : lane);
const tabOf = (C, l) => Number(C.status().lanes[l].tab);

try {
  console.log("1. Mỗi bên một tab, một nhóm");
  {
    const W = fake([{ title: "Gmail", url: "https://mail.test/", active: true }]), C = make(W);
    await Promise.all([open(C, "web", "https://a.test/"), open(C, "desktop", "https://b.test/"),
      open(C, "task", "https://c.test/")]);
    const [w, d, t] = ["web", "desktop", "task"].map((l) => tabOf(C, l));
    ok(new Set([w, d, t]).size === 3, "ba bên ba tab", [w, d, t]);
    ok(W.titles(w) === "Synchro · Web" && W.titles(d) === "Synchro · Desktop" && W.titles(t) === "Synchro · Autopilot",
      "nhóm tab ghi rõ bên nào", [w, d, t].map(W.titles));
    ok(W.scripts.some((s) => s.tabId === d && s.e.includes("Synchro Desktop đang điều khiển tab này")),
      "dải trong trang nói Desktop đang điều khiển");
    ok(!W.scripts.some((s) => s.tabId === d && s.e.includes("Synchro Web đang")), "không nhầm tên bên kia");
    const list = (await C.call({ action: "tabs", op: "list" }, "web", "web", "web")).tabs.map((x) => Number(x.id));
    ok(list.includes(w) && list.includes(101) && !list.includes(d) && !list.includes(t),
      "Web thấy tab của người dùng, không thấy tab bên kia đang làm", list);
    ok(await err(C.call({ action: "tabs", op: "switch", id: d }, "web", "web", "web")) === 423,
      "Web chuyển sang tab Desktop đang giữ: 423");
    ok(await err(C.call({ action: "tabs", op: "close", id: d }, "web", "web", "web")) === 423 && W.T.has(d) &&
      W.T.has(w), "Web đóng tab Desktop đang giữ: 423, không tab nào bị đóng nhầm");
    ok(await err(C.call({ action: "batch", actions: [{ action: "tabs", op: "switch", id: t }] }, "web", "web",
      "web")) === 423, "chuỗi thao tác cũng vậy");
    W.chrome.tabs.onCreated.fire({ id: 101, openerTabId: d }); await sleep(10);
    ok(W.titles(101) === "Synchro · Desktop", "tab do trang mở ra thuộc về bên đang giữ trang đó", W.titles(101));
    ok(C.sent.every((m) => m.s) && C.sent.some((m) => m.s === "desktop" && m.via === "desktop") &&
      !C.sent.some((m) => m.s === "desktop" && m.via === "web"), "trạng thái mỗi bên về đúng kết nối",
      C.sent.slice(0, 3));

    await C.stop("synchro", "web");
    ok(!W.attached.has(w) && W.attached.has(d) && W.attached.has(t), "dừng Web: Desktop và Autopilot vẫn giữ tab",
      [...W.attached]);
    ok(await err(C.call({ action: "eval", expression: "1+1" }, "web", "web", "web")) === 499,
      "bấm Dừng giữa hai thao tác: phần còn lại của lượt bị từ chối");
    ok((await C.call({ action: "eval", expression: "1+1" }, "desktop", "desktop", "desktop")).value === "2",
      "Desktop làm tiếp");
    ok((await C.call({ action: "eval", expression: "1+1" }, "lượt sau", "web", "web")).value === "2" &&
      tabOf(C, "web") === w, "lượt sau của Web chạy lại trên tab cũ", tabOf(C, "web"));
  }

  console.log("2. Cùng nhắm một tab");
  {
    const W = fake([{ title: "Đơn hàng", url: "https://shop.test/", active: true }]), C = make(W);
    W.slow = 40;
    const go = (l) => C.call({ action: "eval", expression: "1+1" }, l, l, l);
    const r = await Promise.allSettled([go("web"), go("desktop")]);
    ok(r.every((x) => x.status === "fulfilled") && W.attached.size === 2,
      "một bên lấy trước, bên kia tự chọn tab khác, không ai lỗi", [[...W.attached], r.map((x) => x.reason?.message)]);
    ok(new Set(C.status().attached).size === C.status().attached.length && tabOf(C, "web") !== tabOf(C, "desktop"),
      "mỗi tab một bên giữ", C.status());
    await C.release("web", "web"); await C.release("desktop", "desktop");
    ok(!W.attached.size, "hết lượt thì trả tab", [...W.attached]);
    ok(await err(C.call({ action: "tabs", op: "switch", id: 101 }, "x", "desktop", "desktop")) === 0,
      "tab đã trả thì bên kia dùng được");
    W.refuse = "Cannot attach to this target.";
    ok(await err(C.call({ action: "tabs", op: "new", url: "https://z.test/" }, "y", "web", "web")) === 423,
      "công cụ khác đang gỡ lỗi tab: 423, không phải \"chưa kết nối\"");
  }
  {
    const W = fake(), C = make(W, { scope: "group" });
    await open(C, "desktop", "https://b.test/"); const d = tabOf(C, "desktop");
    await C.release("desktop", "desktop");
    ok(await err(C.call({ action: "tabs", op: "switch", id: d }, "w", "web", "web")) === 423,
      "chỉ nhóm tab Synchro: tab của Desktop là của Desktop, kể cả khi đã xong");
    const W2 = fake([{ title: "Cũ", url: "https://old.test/" }]), C2 = make(W2, { scope: "group" });
    await W2.chrome.tabs.group({ tabIds: [101] }); W2.G.get(1).title = "Synchro";
    const see = async (l) => (await C2.call({ action: "tabs", op: "list" }, l, l, l)).tabs.some((x) =>
      Number(x.id) === 101);
    ok(await see("web"), "tab trong nhóm \"Synchro\" của bản trước vẫn dùng được");
  }

  console.log("2b. Tab đang dùng bị bên kia giữ: không lặng lẽ bấm, gõ vào tab khác");
  const ACTS = [{ action: "key", key: "Enter" }, { action: "click", x: 5, y: 5 }, { action: "type", text: "gửi" },
    { action: "batch", actions: [{ action: "tabs", op: "list" }, { action: "key", key: "Enter" }] }];
  for (const scope of ["all", "group"]) {
    const W = fake([{ title: "Gmail", url: "https://mail.test/", active: true },
      { title: "Biểu mẫu", url: "https://form.test/" }]), C = make(W, { scope });
    const at = (l, turn) => C.call({ action: "tabs", op: "switch", id: 102 }, turn, l, l);
    if (scope === "group") await C.share(102, true);
    await at("desktop", "d1"); await C.release("desktop", "d1");
    if (scope === "group") await open(C, "desktop", "https://other.test/", "d0");
    await C.release("desktop", "d0"); await at("desktop", "d2"); await C.release("desktop", "d2");
    await at("web", "w1");
    for (const a of ACTS) {
      W.keys.length = 0;
      const r = await C.call(a, "d3", "desktop", "desktop").then(() => ({ status: 0 }), (e) => e);
      ok(r.status === 423 && /Synchro Web/.test(r.message) && !W.keys.length,
        `${scope}: ${a.action} → 423, không phím nào`, [r.status, r.message, W.keys]);
    }
    await C.call({ action: "navigate", url: "https://new.test/" }, "d3", "desktop", "desktop");
    ok(tabOf(C, "desktop") !== 102 && W.T.get(tabOf(C, "desktop")).url === "https://new.test/" &&
      W.T.get(102).url === "https://form.test/", `${scope}: mở trang mới thì có tab riêng`, C.status().lanes);
    await C.release("web", "w1"); await at("desktop", "d4");
    W.keys.length = 0; await C.call(ACTS[0], "d4", "desktop", "desktop");
    ok(W.keys.length && W.keys.every((k) => k.tabId === 102), `${scope}: bên kia xong thì làm tiếp đúng tab đó`,
      W.keys);
    if (scope === "all") continue;
    await C.release("desktop", "d4"); await C.share(102, false); W.keys.length = 0;
    ok(await err(C.call(ACTS[0], "d5", "desktop", "desktop")) === 423 && !W.keys.length && W.T.get(102).groupId === -1,
      "người dùng thôi chia sẻ: không gõ vào tab khác, tab ra khỏi nhóm", W.keys);
  }

  console.log("2c. Chia sẻ tab một bên đã mở");
  {
    const W = fake(), C = make(W, { scope: "group" });
    await open(C, "web", "https://a.test/"); const w = tabOf(C, "web");
    const go = (l, turn) => C.call({ action: "tabs", op: "switch", id: w }, turn, l, l)
      .then(() => ({ status: 0 }), (e) => e);
    ok(!C.isShared(w) && C.openedBy(w) === "web", "tab Web mở: chưa chia sẻ, biết ai mở");
    await C.share(w, true);
    ok((await go("desktop", "d")).status === 423 && /đang được/.test((await go("desktop", "d")).message),
      "Web còn đang làm trên đó: Desktop vẫn phải đợi");
    await C.release("web", "web");
    ok(C.isShared(w) && (await go("desktop", "d")).status === 0 && tabOf(C, "desktop") === w,
      "Web xong, người dùng đã chia sẻ: Desktop làm tiếp trên trang đó");
    await C.share(w, false);
    ok(!W.attached.has(w) && W.titles(w) === "Synchro · Web", "thôi chia sẻ: Desktop buông tab, tab về nhóm của Web",
      [[...W.attached], W.titles(w)]);
    const e = await go("desktop", "d");
    ok(e.status === 423 && /Cho mọi bên dùng tab này/.test(e.message) && !/chờ/.test(e.message),
      "chưa chia sẻ mà Web đã nghỉ: chỉ cách chia sẻ, không bảo chờ", e.message);
  }

  console.log("2d. Hai kết nối của hai tài khoản");
  {
    const acct = { web: "s|a", desktop: "s|b" };
    const W = fake(), C = make(W, { account: (v) => acct[v] ?? "" });
    const task = (a, turn, via) => C.call(a, turn, "task", via);
    await task({ action: "tabs", op: "new", url: "https://a-account.test/" }, "ta", "web");
    const a = tabOf(C, "task"); W.keys.length = 0;
    const r = await task({ action: "key", key: "Enter" }, "tb", "desktop");
    ok(!/a-account/.test(r.url ?? "") && !W.keys.some((k) => k.tabId === a),
      "Autopilot của người này không bấm vào tab Autopilot của người kia", [r.url, W.keys]);
    ok(C.sent.filter((m) => m.via === "desktop").every((m) => !/a-account/.test(m.tab?.url ?? "")),
      "tên trang của người này không gửi sang kết nối của người kia", C.sent);
    await C.stop("synchro", "task", "desktop");
    ok((await task({ action: "eval", expression: "1+1" }, "ta", "web")).value === "2" &&
      await err(task({ action: "eval", expression: "1+1" }, "tb", "desktop")) === 499,
      "Dừng từ kết nối nào chỉ dừng việc của tài khoản đó");
    await C.release("task", "", "desktop");
    ok(W.attached.has(a), "hết lượt ở kết nối kia cũng vậy", [...W.attached]);
    await C.stop("user", "task");
    ok(!W.attached.size, "người ngồi trước Chrome bấm Dừng thì dừng cả hai", [...W.attached]);
    await sleep(20);
    acct.web = "s|c"; C.sent.length = 0; await C.resend("web");
    ok(!C.sent.length, "kết nối ghép lại với tài khoản khác: không nhận việc của người trước", C.sent);
    await sleep(80);
    const C2 = make(W, { account: (v) => ({ web: "s|a", desktop: "s|b" })[v] ?? "" }); await C2.restore(C.saved.at(-1));
    await C2.call({ action: "eval", expression: "1+1" }, "n", "task", "web");
    ok(tabOf(C2, "task") === a, "service worker chạy lại: mỗi tài khoản nhớ tab của mình", C2.status().lanes);
  }

  console.log("3. Dừng, tạm dừng");
  {
    const W = fake(), C = make(W), ev = (t) => C.call({ action: "eval", expression: "1+1" }, t, "web", "web");
    await ev("A"); await ev("B"); await C.stop("synchro", "web", "web");
    ok(await err(ev("A")) === 499 && await err(ev("B")) === 499, "hai đoạn chat đều đang nghĩ: Dừng tới cả hai");
    await ev("C"); await C.release("web", "C"); await C.stop("synchro", "web", "web");
    ok(await err(ev("D")) === 0, "lượt mới sau đó vẫn chạy");
    ok(C.status().lanes.web.attached.length === 1, "giữa hai thao tác lượt vẫn mở: cửa sổ tiện ích còn nút Dừng");
  }
  {
    const W = fake(), C = make(W);
    await open(C, "web", "https://a.test/"); await open(C, "desktop", "https://b.test/");
    let free; W.gate = new Promise((r) => { free = r; }); W.block = (e) => e === "chậm" || e === "chậm2";
    const a = err(C.call({ action: "eval", expression: "chậm" }, "t1", "web", "web"));
    const b = err(C.call({ action: "eval", expression: "chậm2" }, "t2", "web", "web"));
    await sleep(20);
    await C.stop("user", "web");
    ok(await a === 499 && await b === 499, "hai đoạn chat cùng nơi đang chạy: Dừng tới cả hai");
    ok(C.sent.filter((m) => m.t === "stopped").map((m) => m.s).join() === "web", "báo Synchro đúng làn",
      C.sent.filter((m) => m.t === "stopped"));
    free(); W.block = null;
    C.pause(true, "web");
    let done = false; const p = C.call({ action: "eval", expression: "1+1" }, "t3", "web", "web").then((r) =>
      { done = true; return r; });
    ok((await C.call({ action: "eval", expression: "1+1" }, "t4", "desktop", "desktop")).value === "2" && !done,
      "tạm dừng Web: Desktop vẫn chạy, Web chờ");
    C.pause(false, "web");
    ok((await p).value === "2", "Tiếp tục thì chạy nốt");
    // Tạm dừng bằng nút ở Synchro.
    C.pauseFar(true, "web", "web");
    ok(C.status().lanes.web.paused && !C.status().lanes.desktop.paused, "Synchro tạm dừng Web: chỉ làn Web dừng");
    const last = () => C.sent.filter((m) => m.t === "status" && m.s === "web").at(-1);
    await sleep(20);
    ok(last()?.paused && last().far === true, "báo rõ tạm dừng từ Synchro", last());
    C.pauseFar(false, "web", "web");
    ok(!C.status().lanes.web.paused, "Synchro tạm dừng thì Synchro cho chạy tiếp được");
    C.pause(true, "web");
    C.pauseFar(true, "web", "web"); C.pauseFar(false, "web", "web");
    await sleep(20);
    ok(C.status().lanes.web.paused && last().far === false,
      "người dùng tạm dừng trên Chrome: lệnh từ Synchro không mở được", last());
    C.pause(false, "web");
    const s = tabOf(C, "desktop");
    W.chrome.debugger.onEvent.fire({ tabId: s }, "Runtime.bindingCalled", { name: "__synchroStop", payload: "stop" });
    await sleep(20);
    ok(!W.attached.has(s) && W.attached.has(tabOf(C, "web")), "nút Dừng trên trang của Desktop chỉ dừng Desktop",
      [...W.attached]);
    await C.call({ action: "eval", expression: "1+1" }, "t5", "desktop", "desktop");
    C.sent.length = 0; W.attached.clear();
    W.chrome.debugger.onDetach.fire({ tabId: s }, "canceled_by_user"); await sleep(20);
    ok(["web", "desktop"].every((l) => C.sent.some((m) => m.t === "stopped" && m.s === l)) &&
      !C.status().attached.length, "nút Hủy của Chrome gỡ mọi tab: mọi bên đang giữ tab đều dừng", C.sent);
    await C.call({ action: "eval", expression: "1+1" }, "t7", "web", "web");
    await C.release("web", "t6");
    ok(W.attached.has(tabOf(C, "web")), "lượt cũ kết thúc muộn không gỡ tab của lượt mới");
  }

  console.log("4. Đi nhờ kết nối, tải tệp, khởi động lại");
  {
    const W = fake(), C = make(W);
    await C.call({ action: "tabs", op: "new", url: "https://b.test/" }, "1", "desktop", "web");
    ok(C.sent.at(-1).via === "web" && C.sent.at(-1).s === "desktop",
      "Desktop đi nhờ Web: trạng thái về kết nối Web, ghi làn Desktop", C.sent.at(-1));
    await C.call({ action: "eval", expression: "1+1" }, "2", "desktop", "desktop"); await sleep(5);
    const off = C.sent.filter((m) => m.via === "web").at(-1);
    ok(off.acting === false && off.tab === null, "chuyển sang kết nối riêng: kết nối cũ biết là đã nghỉ", off);
    await open(C, "web", "https://a.test/");
    await sleep(20); C.sent.length = 0; await C.resend("web");
    ok(C.sent.length === 1 && C.sent[0].s === "web", "kết nối Web mở lại: chỉ gửi việc của Web", C.sent);
    W.chrome.downloads.onCreated.fire({ id: 7, url: "https://b.test/f.csv", filename: "/t/f.csv",
      referrer: "https://b.test/x" }); await sleep(10);
    W.chrome.downloads.onChanged.fire({ id: 7, state: { current: "complete" } });
    const has = async (l) => (await C.call({ action: "downloads", op: "list" }, `dl-${l}`, l, l)).downloads.map((x) =>
      x.state).join();
    ok(await has("desktop") === "completed" && await has("web") === "",
      "tệp tải từ trang của Desktop chỉ Desktop thấy");
    await sleep(80);
    const v = C.saved.at(-1), [w, d] = [tabOf(C, "web"), tabOf(C, "desktop")];
    const C2 = make(W); await C2.restore(v);
    ok(tabOf(C2, "web") === w && tabOf(C2, "desktop") === d && !W.attached.size,
      "service worker chạy lại: mỗi bên nhớ tab của mình, dải cũ được gỡ", [C2.status(), [...W.attached]]);
    const C3 = make(W); await C3.restore({ tab: String(w), hist: [String(w)], mine: [w], attached: [] });
    ok(tabOf(C3, "web") === w && !tabOf(C3, "desktop"), "trạng thái của bản trước là của Web", C3.status());
    W.chrome.tabs.onRemoved.fire(w);
    ok(!tabOf(C2, "web") && tabOf(C2, "desktop") === d, "tab đóng: chỉ bên có tab đó quên", C2.status().lanes);
  }
  {
    const W = fake([{ url: "https://synchro.test/chat", active: true }]), C = make(W);
    await C.call({ action: "eval", expression: "1+1" }, "1", "web", "web");
    ok(tabOf(C, "web") !== 101 && !W.scripts.some((s) => s.tabId === 101),
      "không bao giờ điều khiển chính trang Synchro");
  }

  console.log("5. Dừng một đoạn chat, hai lượt nối đuôi, trang mở tab");
  {
    const W = fake(), C = make(W), js = (expression, t) => C.call({ action: "eval", expression }, t, "web", "web");
    await open(C, "web", "https://a.test/", "t1");
    const click = { action: "key", key: "Enter" }, id = tabOf(C, "web"), keys = () => W.keys.length;
    const lot = err(C.call({ action: "batch", actions: Array(30).fill(click) }, "t1", "web", "web"));
    await js("1+1", "t2");
    while (!keys()) await sleep(5);
    await C.stop("synchro", "web", "web", "t1");
    ok(await lot === 499, "đoạn bị dừng báo ngay");
    await sleep(700);
    const n = keys(); await sleep(1500);
    ok(keys() === n, "không còn phím nào gõ vào trang", [n, keys()]);
    ok(await err(js("1+1", "t2")) === 0 && W.attached.has(id), "đoạn kia làm tiếp, Chrome không bị gỡ");
    ok(await err(js("1+1", "t1")) === 499, "lệnh tới muộn của đoạn đã dừng bị từ chối");
    await C.stop("synchro", "web", "web", "t2");
    ok(!W.attached.size, "không còn đoạn nào: gỡ dải ngay");
  }
  {
    const W = fake(), C = make(W);
    await open(C, "web", "https://a.test/", "t1");
    const off = W.chrome.debugger.detach;
    W.chrome.debugger.detach = async (t) => { await sleep(60); return off(t); };
    const end = C.release("web", "t1");
    ok(await err(C.call({ action: "eval", expression: "1+1" }, "t2", "web", "web")) === 0, "lượt sau vào ngay");
    await end;
    ok(W.attached.has(tabOf(C, "web")), "lệnh gỡ của lượt trước không gỡ mất tab của lượt sau", [...W.attached]);
  }
  {
    const W = fake(), C = make(W, { scope: "group" });
    await open(C, "web", "https://a.test/"); await open(C, "desktop", "https://b.test/");
    const w = tabOf(C, "web"), d = tabOf(C, "desktop");
    // Tab của Web đang hiện nên Chrome ghi nó là nơi mở, dù chính trang của Desktop mở tab này.
    W.chrome.debugger.onEvent.fire({ tabId: d }, "Page.windowOpen", { url: "https://b.test/moi" });
    const t = await W.chrome.tabs.create({ url: "https://b.test/moi", openerTabId: w });
    await sleep(10);
    ok(C.openedBy(t.id) === "desktop" && W.titles(t.id) === "Synchro · Desktop", "tab mới về đúng bên đã mở nó",
      [C.openedBy(t.id), W.titles(t.id)]);
  }

  console.log("6. Lượt hết hay mạng rớt khi thao tác còn chạy");
  {
    const W = fake(), C = make(W), key = { action: "key", key: "Enter" }, keys = () => W.keys.length;
    const lot = (t, via = "web") => err(C.call({ action: "batch", actions: Array(30).fill(key) }, t, "web", via));
    const js = (t) => C.call({ action: "eval", expression: "1+1" }, t, "web", "web");
    const typed = async (n) => { for (let i = 0; i < 400 && keys() < n; i++) await sleep(5); };
    await open(C, "web", "https://a.test/", "t1");
    let run = lot("t1");
    await typed(1);
    // Máy chủ báo qua cả hai kết nối của tài khoản.
    await Promise.all([C.release("web", "t1", "web"), C.release("web", "t1", "desktop")]);
    ok(await run === 410 && !C.sent.some((m) => m.t === "stopped"),
      "hết lượt: thao tác thôi, không tính là người dùng Dừng");
    ok(await err(js("t1")) === 0, "cùng mã lượt dùng tiếp được");
    let n = keys(); await sleep(1000);
    ok(keys() === n, "không phím nào gõ thêm", [n, keys()]);
    run = lot("t1");
    await typed(n + 2);
    C.lost("desktop");
    ok(await Promise.race([run, sleep(30).then(() => "đang chạy")]) === "đang chạy",
      "kết nối kia rớt: không liên quan");
    C.lost("web");
    ok(await run === 410, "kết nối giao việc rớt: lô thôi");
    await js("t1"); n = keys(); await sleep(1000);
    ok(keys() === n, "lệnh sau chạy khi bước dở đã xong, không phím nào tới muộn", [n, keys()]);
    C.pause(true, "web");
    run = err(js("t1")); await sleep(10);
    await Promise.all([C.release("web", "t1", "web"), C.release("web", "t1", "desktop")]);
    let done = false; const next = js("t2").then(() => { done = true; });
    await sleep(30);
    ok(await run === 410 && !done && W.attached.has(tabOf(C, "web")), "đang Tạm dừng: model sau vẫn chờ, dải còn đó");
    await sleep(80);
    const saved = C.saved.at(-1), C2 = make(W); await C2.restore(saved);
    ok(C2.status().lanes.web.paused && W.attached.has(tabOf(C2, "web")) &&
      W.scripts.at(-1).e.includes("paused(true)"),
      "Chrome tắt service worker: vẫn tạm dừng, dải hiện lại", C2.status());
    C.pause(false, "web"); await next;
    ok(done, "bấm Tiếp tục thì chạy");
    await C.stop("user", "web"); await sleep(80);
    const C3 = make(W); await C3.restore(C.saved.at(-1));
    ok(await err(C3.call(key, "t2", "web", "web")) === 499, "đã bấm Dừng: chạy lại vẫn từ chối lượt đó");
    C2.pause(false, "web");
  }
  {
    const W = fake(), C = make(W), file = "https://a.test/f.csv";
    await open(C, "web", "https://a.test/"); await open(C, "desktop", "https://b.test/");
    await C.call({ action: "navigate", url: file }, "web", "web", "web");
    W.chrome.downloads.onCreated.fire({ id: 9, url: file, filename: "/t/f.csv", referrer: "https://b.test/" });
    await sleep(10);
    const has = async (l) => (await C.call({ action: "downloads" }, `x-${l}`, l, l)).downloads.length;
    ok(await has("desktop") === 1 && await has("web") === 0, "tệp Desktop bấm tải, dù Web từng mở đúng địa chỉ đó");
  }
  console.log("7. Trang của chính Synchro");
  {
    // Nút Đưa lên web, Chia sẻ và Đồng ý chỉ người dùng bấm được: lượt của AI không chạm tới trang chứa chúng.
    const own = "https://synchro.test", say = (p) => p.then(() => "", (e) => e.message);
    const W = fake([{ title: "Levitate", url: `${own}/code?c=1`, active: true },
      { title: "Trang đã đưa lên", url: `${own}/apps/9` }]), C = make(W);
    const list = (await C.call({ action: "tabs", op: "list" }, "web", "web", "web")).tabs;
    ok(!list.some((x) => x.url.startsWith(own)), "danh sách tab của AI không có trang Synchro", list);
    for (const id of [101, 102]) {
      ok(await say(C.call({ action: "tabs", op: "switch", id }, "web", "web", "web")) && !W.attached.has(id),
        "AI gọi thẳng số tab của Synchro: từ chối");
    }
    await open(C, "web", "https://a.test/");
    const mine = tabOf(C, "web");
    W.T.get(mine).url = `${own}/code?c=1`;
    W.keys.length = 0;
    const why = await say(C.call({ action: "click", x: 5, y: 5 }, "web", "web", "web"));
    ok(why.includes("chính Synchro") && !W.keys.length, "tab của AI đi tới trang Synchro: bấm bị từ chối", [why, W.keys]);
    ok(![101, 102].some((id) => W.attached.has(id)) && !W.scripts.some((x) => x.tabId < 103),
      "không gắn, không chèn gì vào trang Synchro");
  }
} catch (e) { ok(false, "chạy hết bài", e.stack); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
