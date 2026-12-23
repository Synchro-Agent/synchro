// Hai kết nối của tiện ích (extension/links.js, link.js): khóa của bản cũ chuyển vào mục Web không phải ghép lại, hai
// WebSocket độc lập, mã vào đúng mục, một bên bị gỡ hay mất mạng không đụng bên kia. Máy chủ và WebSocket giả.
// Chạy: node tests/api/ext-links.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Hai tệp .js của tiện ích là mô-đun ES (Chrome đọc theo manifest): Node cần package.json để hiểu như vậy.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-extlinks-"));
fs.writeFileSync(path.join(tmp, "package.json"), "{\"type\":\"module\"}");
for (const f of ["links.js", "link.js"]) fs.copyFileSync(path.join("extension", f), path.join(tmp, f));
const { createLinks, migrateStore } = await import(pathToFileURL(path.join(tmp, "links.js")).href);
const { normServer } = await import(pathToFileURL(path.join(tmp, "link.js")).href);
console.debug = () => {}; // tin gỡ lỗi của tiện ích, không phải kết quả

function store(init = {}) {
  const m = structuredClone(init);
  return {
    m,
    get: async (ks) => { await sleep(1);
    return Object.fromEntries(ks.filter((k) => k in m).map((k) => [k, structuredClone(m[k])])); },
    set: async (o) => { await sleep(1); Object.assign(m, structuredClone(o)); },
    remove: async (ks) => { await sleep(1); for (const k of ks) delete m[k]; },
  };
}
const A = "https://a.test", B = "https://b.test";
const cfg = (token, server = A) =>
  ({ server, token, device: { id: `d-${token}`, name: "Chrome" }, user: { name: token } });
const plain = { ...cfg("cũ") };

// Máy chủ giả: codes[mã] = { token, surface } (surface trống: máy chủ bản cũ); keys: khóa còn dùng được và nơi của nó.
function world({ codes = {}, keys = {}, down = false } = {}) {
  const w = { codes, keys, down, calls: [], socks: [], late: 0 };
  w.fetch = async (url, o) => {
    const u = new URL(url), body = JSON.parse(o.body), token = o.headers.authorization?.slice(7);
    w.calls.push({ server: u.origin, op: u.pathname.split("/").pop(), token, body });
    await sleep(w.late || 1);
    if (w.down) throw new TypeError("Failed to fetch");
    const send = (status, j) => ({ ok: status < 400, status, json: async () => j });
    if (u.pathname.endsWith("/pair")) {
      const c = w.codes[body.code];
      if (!c) return send(400, { error: "Mã ghép nối không đúng hoặc đã hết hạn." });
      delete w.codes[body.code];
      w.keys[c.token] = { surface: c.surface };
      w.onPair?.(c);
      return send(200, { token: c.token, device: { id: `d-${c.token}` }, user: { name: c.token },
        ...(c.surface ? { surface: c.surface } : {}) });
    }
    if (!w.keys[token]) return send(401, { error: "đã bị gỡ" });
    if (u.pathname.endsWith("/unpair")) { if (w.noUnpair) return send(404, {}); delete w.keys[token];
    return send(200, { ok: true }); }
    const s = w.keys[token].surface;
    return send(200, { url: `wss://x/${token}`, user: { name: token }, ...(s ? { surface: s } : {}) });
  };
  w.WS = class {
    constructor(url) { this.url = url; this.token = url.split("/").pop(); this.readyState = 0; this.sent = [];
    w.socks.push(this);
      setTimeout(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen?.(); } }, 1); }
    send(m) { this.sent.push(JSON.parse(m)); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3;
    setTimeout(() => this.onclose?.({ code }), 1); }
    say(o) { this.onmessage?.({ data: JSON.stringify(o) }); }
  };
  w.open = () => w.socks.filter((s) => s.readyState === 1).map((s) => s.token).sort().join();
  w.sock = (t) => w.socks.findLast((s) => s.token === t);
  return w;
}
const control = () => {
  const c = { calls: [], scope: () => "all", resend: async (s) => { c.calls.push(["resend", s]); } };
  c.call = async (a, turn, lane, via) => { c.calls.push(["call", lane, via, turn]); return { ok: lane }; };
  c.stop = (by, lane, _via, turn) => c.calls.push(["stop", by, lane, turn]);
  c.release = (lane, turn) => c.calls.push(["release", lane, turn]);
  c.lost = (s) => c.calls.push(["lost", s]);
  return c;
};
async function boot(kv, w) {
  await migrateStore(kv, () => "install-1");
  const c = control();
  const L = createLinks({ kv, control: c, device: () => ({ name: "Chrome", ext: "1.1.0" }), fetch: w.fetch,
    WebSocket: w.WS,
    texts: { revoked: "đã gỡ", busy: "đang ghép" } });
  await L.start();
  await sleep(25);
  return { L, c };
}
const S = (L) => { const s = L.state(); return `${s.web.state}/${s.desktop.state}`; };
const stop = (L) => L.close();

try {
  console.log("1. Chuyển khóa của bản cũ");
  {
    const kv = store({ ...plain, scope: "group", theme: "dark" });
    await migrateStore(kv, () => "i1");
    ok(kv.m["link.web"]?.token === "cũ" && !("token" in kv.m) && !("device" in kv.m) && kv.m.server === A &&
      kv.m.scope === "group"
      && kv.m.install === "i1", "vào mục Web, giữ địa chỉ và lựa chọn", kv.m);
    const once = JSON.stringify(kv.m);
    await migrateStore(kv, () => "i2");
    ok(JSON.stringify(kv.m) === once, "chạy lại không đổi gì", kv.m);
    const bad = store(plain); let n = 0;
    bad.remove = async () => { n++; throw new Error("tắt giữa chừng"); };
    await migrateStore(bad).catch(() => {});
    ok(n === 1 && bad.m.token === "cũ" && bad.m["link.web"].token === "cũ", "tắt trước khi xóa: không mất khóa", bad.m);
    bad.remove = store().remove; const again = store(bad.m);
    await migrateStore(again);
    ok(again.m["link.web"].token === "cũ" && !again.m.token, "lần sau làm nốt", again.m);
    const w = world({ keys: { cũ: { surface: "web" } } });
    const { L } = await boot(store(plain), w);
    ok(S(L) === "online/unpaired" && w.open() === "cũ", "nối lại ngay, người dùng không phải làm gì", S(L));
    ok(w.calls[0].body.install === "install-1", "gửi mã của bản tiện ích", w.calls[0]);
    stop(L);
  }
  {
    const w = world({ keys: { cũ: { surface: "desktop" } } }), kv = store(plain);
    const { L } = await boot(kv, w);
    await sleep(20);
    ok(S(L) === "unpaired/online" && kv.m["link.desktop"]?.token === "cũ" && !kv.m["link.web"],
      "khóa cũ vốn của Desktop: chuyển sang mục Desktop", [S(L), kv.m]);
    stop(L);
  }

  console.log("2. Hai kết nối cùng lúc");
  {
    const w = world({ keys: { w: { surface: "web" }, d: { surface: "desktop" } } });
    const kv = store({ "link.web": cfg("w"), "link.desktop": cfg("d", B) });
    const { L, c } = await boot(kv, w);
    ok(S(L) === "online/online" && w.open() === "d,w", "hai WebSocket mở song song", S(L));
    ok(w.sock("w").sent[0].t === "hello" && w.sock("w").sent[0].lanes === 2, "báo máy chủ là biết tách làn",
      w.sock("w").sent[0]);
    w.sock("d").say({ t: "call", id: 1, a: {}, turn: "t1" });
    w.sock("w").say({ t: "call", id: 2, a: {}, turn: "t2", s: "desktop" });
    await sleep(5);
    ok(JSON.stringify(c.calls.filter((x) => x[0] === "call")) === JSON.stringify([["call", "desktop", "desktop", "t1"],
      ["call", "desktop", "web", "t2"]]),
      "không ghi làn thì là làn của kết nối; ghi làn thì theo lệnh", c.calls);
    ok(w.sock("d").sent.some((x) => x.t === "res" && x.id === 1) &&
      w.sock("w").sent.some((x) => x.t === "res" && x.id === 2), "trả lời về đúng kết nối");
    w.sock("w").say({ t: "stop", s: "web", turn: "t1" });
    ok(c.calls.at(-1).join() === "stop,synchro,web,t1", "Dừng đúng làn, đúng lượt", c.calls.at(-1));
    ok(L.origins().join() === `${A},${B}`, "biết địa chỉ của cả hai máy chủ", L.origins());
    c.calls.length = 0;
    w.sock("w").close(1006); await sleep(10);
    ok(S(L) === "offline/online" && !L.allOnline() && L.anyOnline(), "Web mất mạng: Desktop vẫn nối", S(L));
    ok(c.calls.map((x) => x.join()).join("|") === "lost,web",
      "thao tác giao qua kết nối đó thôi ngay, trước khi nối lại", c.calls);
    L.reconnect(); await sleep(20);
    ok(S(L) === "online/online", "báo thức nối lại đúng bên đang mất", S(L));
    delete w.keys.w; w.sock("w").close(4001); await sleep(15);
    ok(S(L) === "unpaired/online" && !kv.m["link.web"] && kv.m["link.desktop"], "Web bị gỡ (4001): chỉ xóa khóa Web",
      [S(L), kv.m]);
    ok(L.state().web.error === "đã gỡ", "nói lý do ở mục Web", L.state().web);
    stop(L);
  }
  {
    const w = world({ keys: { d: { surface: "desktop" } } }),
      kv = store({ "link.web": cfg("w"), "link.desktop": cfg("d") });
    const { L } = await boot(kv, w);
    ok(S(L) === "unpaired/online" && !kv.m["link.web"], "khóa Web không còn dùng được (401): Desktop không đổi", S(L));
    stop(L);
  }

  console.log("3. Ghép nối");
  {
    const w = world({ keys: { w: { surface: "web" } },
      codes: { AAAA1111: { token: "d", surface: "desktop" }, BBBB2222: { token: "w2", surface: "web" },
      CCCC3333: { token: "w3", surface: "web" } } });
    const kv = store({ "link.web": cfg("w"), server: A });
    const { L } = await boot(kv, w);
    const r = await L.pair("a.test", "AAAA1111", "desktop"); await sleep(20);
    ok(r.slot === "desktop" && S(L) === "online/online" && w.open() === "d,w", "ghép Desktop không đụng Web",
      [r, S(L)]);
    const before = JSON.stringify(kv.m);
    const e = await L.pair(A, "AAAA1111", "desktop").catch((x) => x);
    ok(e instanceof Error && JSON.stringify(kv.m) === before && S(L) === "online/online",
      "nhập lại mã đã dùng: báo lỗi, không mục nào bị đụng", e?.message);
    // Máy chủ thay dòng cũ của mục Web và đóng kết nối cũ (4001) ngay trong lúc trả khóa mới.
    w.onPair = () => { delete w.keys.w; w.sock("w").close(4001); };
    const r2 = await L.pair(A, "BBBB2222", "desktop"); w.onPair = null; await sleep(30);
    ok(r2.slot === "web" && kv.m["link.web"].token === "w2" && kv.m["link.desktop"].token === "d" &&
      S(L) === "online/online",
      "mã của Web gõ ở dòng Desktop: vào đúng mục Web, khóa mới không bị xóa nhầm", [r2, S(L), kv.m]);
    ok(!w.socks.some((s) => s.token === "w" && s.readyState === 1), "kết nối cũ của mục đã đóng");
    w.late = 30;
    const p = L.pair(A, "CCCC3333"), q = await L.pair(A, "CCCC3333").catch((x) => x.message);
    ok(q === "đang ghép" && (await p).slot === "web", "bấm hai lần: chỉ một lần ghép", q);
    w.late = 0; await sleep(40);
    ok(w.calls.some((x) => x.op === "unpair" && x.token === "w2"), "khóa bị thay được báo máy chủ gỡ");
    stop(L);
  }
  {
    const w = world({ codes: { AAAA1111: { token: "x" }, BBBB2222: { token: "y" } } });
    const { L } = await boot(store(), w);
    const a = await L.pair(B, "AAAA1111", "desktop"), b = await L.pair(B, "BBBB2222");
    ok(a.slot === "desktop" && b.slot === "web", "máy chủ cũ không nói nơi: theo mục vừa bấm, không thì mục còn trống",
      [a, b]);
    const bad = await L.pair("http://", "AAAA1111").catch((e) => e.message);
    ok(bad === "server", "địa chỉ hỏng thì không gọi mạng", bad);
    await sleep(20);
    ok(L.account("web") === `${B}|y` && L.account("desktop") === `${B}|x`, "biết mỗi mục của tài khoản nào");
    w.down = true;
    const net = await L.pair(B, "AAAA1111").catch((e) => e);
    ok(net.status === 0, "không tới được máy chủ: status 0, cửa sổ tiện ích tự nói bằng lời của nó", net.message);
    w.sock("y").close(1006); await sleep(10); L.reconnect("web"); await sleep(20);
    ok(L.state().web.state === "offline" && L.state().web.error === "",
      "mất mạng: không hiện câu lỗi tiếng Anh của Chrome", L.state().web);
    stop(L);
  }

  console.log("4. Ngắt");
  {
    const w = world({ keys: { w: { surface: "web" }, d: { surface: "desktop" } } });
    const kv = store({ "link.web": cfg("w"), "link.desktop": cfg("d") });
    const { L } = await boot(kv, w);
    await L.forget("web"); await sleep(10);
    ok(S(L) === "unpaired/online" && !w.keys.w && w.open() === "d" && !kv.m["link.web"],
      "ngắt Web: máy chủ gỡ đúng dòng, Desktop vẫn nối", [S(L), kv.m]);
    w.down = true;
    await L.forget("desktop"); await sleep(10);
    ok(S(L) === "unpaired/unpaired" && !kv.m["link.desktop"], "mất mạng vẫn ngắt được trong máy", S(L));
    ok(L.state().desktop.error === "", "người dùng tự ngắt: không hiện lỗi", L.state().desktop);
  }
  {
    // Ngắt đúng lúc đang xin vé: vé về sau không được mở lại kết nối.
    const w = world({ keys: { w: { surface: "web" } } });
    w.late = 40;
    const kv = store({ "link.web": cfg("w") });
    await migrateStore(kv);
    const L = createLinks({ kv, control: control(), device: () => ({}), fetch: w.fetch, WebSocket: w.WS });
    await L.start(); await sleep(10);
    await L.forget("web"); await sleep(80);
    ok(!w.open() && !kv.m["link.web"] && S(L) === "unpaired/unpaired", "vé tới muộn không mở lại mục vừa ngắt",
      [w.open(), kv.m]);
  }
  ok(normServer("synchro.net.nz/x") === "https://synchro.net.nz" &&
    normServer("localhost:3200") === "http://localhost:3200" && normServer("") === "", "địa chỉ gõ tay được chuẩn hóa");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
