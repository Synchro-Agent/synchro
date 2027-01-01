// Lựa chọn hiển thị và giọng đọc theo tài khoản: đường /api/prefs (quyền, danh sách cho phép, cỡ, lần đổi sau thắng) và
// phần ở trang (ui/prefsync.ts) chạy trên các trình duyệt giả nối vào đúng đường đó. Tự chạy được, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { browser, settle } from "../lib/preftabs.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const J = JSON.stringify;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : J(x)?.slice(0, 600)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-prefs-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "prefs-test", SYNCHRO_RELAX_LIMITS: "1" });
const B = "http://localhost:3200";
const quiet = console.warn;
console.warn = (...a) => { if (a[0] !== "[prefs] chưa gửi được, sẽ thử lại:") quiet(...a); };

try {
  const { authstore: AS, "api/prefs/route": R, userprefs: UP, accountprefs: AP, purge: PG } =
    await loadTs(["authstore", "api/prefs/route", "userprefs", "accountprefs", "purge"]);
  let n = 0;
  const person = () => {
    const u = AS.createUser({ email: `p${++n}@prefs.test`, name: `P${n}`, verified: true });
    const from = new Request(B, { headers: { "user-agent": "t", "x-forwarded-for": "9.9.9.9" } });
    return { id: u.id, cookie: AS.createSession(u, from, "password").split(";")[0] };
  };
  const call = async (cookie, method, body, headers = {}) => {
    const r = await R[method](new Request(`${B}/api/prefs`, { method,
      headers: { origin: B, host: "localhost:3200", cookie, "user-agent": "t",
        "x-forwarded-for": "9.9.9.9", ...headers },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : J(body) }) }));
    return { status: r.status, json: await r.json() };
  };
  const saved = (u) => UP.readPrefs(u.id).items;

  console.log("1. Đường /api/prefs");
  {
    const a = person(), b = person();
    const put = (items, uid = a.id, h) => call(a.cookie, "POST", { uid, items }, h);
    ok((await call("", "GET")).status === 401 && (await call("", "POST", { uid: a.id, items: {} })).status === 401,
      "chưa đăng nhập: không đọc, không ghi");
    ok((await put({ theme: { v: "dark", age: 0 } }, a.id, { origin: "https://evil.example" })).status === 403,
      "trang khác gọi hộ: chặn");
    let r = await put({ theme: { v: "dark", age: 0 }, vspeed: { v: "Fast", age: 0 }, qdays: { v: [0, 6], age: 0 } });
    ok(r.status === 200 && J(r.json.items) === J({ qdays: [0, 6], theme: "dark", vspeed: "Fast" }),
      "lưu và trả đủ bản", r);
    ok((await call(a.cookie, "GET")).json.uid === a.id && J(saved(b)) === "{}", "không lẫn sang người khác");
    r = await put({ model: { v: "x", age: 0 }, micId: { v: "m", age: 0 }, __proto__x: { v: 1, age: 0 },
      theme: { v: "</script>", age: 0 }, uilang: { v: "fr", age: 0 }, bg: { v: "x".repeat(21), age: 0 },
      qtimes: { v: { 9: ["a", "b"] }, age: 0 }, spGuideSeen: { v: { a: "chữ" }, age: 0 }, font: { v: "Serif",
        age: 0 } });
    ok(r.status === 200 && J(Object.keys(saved(a)).sort()) === J(["font", "qdays", "theme", "vspeed"])
      && saved(a).theme === "dark", "khóa lạ, giá trị lạ, giá trị quá dài bị bỏ; khóa đúng vẫn lưu", saved(a));
    ok((await put(null)).status === 400 && (await put([])).status === 400 && (await call(a.cookie, "POST",
      "{hỏng")).status === 400
      && (await put({ theme: { v: "dark", age: "x" } })).status === 400, "gói sai dạng: 400, không phải 500");
    ok((await put({}, a.id, { "content-length": "40000" })).status === 413, "gói quá lớn: 413");
    ok((await put({ theme: { v: "light", age: 0 } }, b.id)).status === 409 && saved(a).theme === "dark",
      "thẻ của người khác trong cùng trình duyệt: không ghi được");
    await put({ theme: { v: "light", age: 60_000 } });
    ok(saved(a).theme === "dark", "đổi từ một phút trước tới sau: không đè lần đổi mới hơn");
    await put({ theme: { v: "auto", age: null } });
    ok(saved(a).theme === "dark", "lựa chọn có sẵn từ trước không đè lựa chọn đã lưu");
    await put({ bg: { v: "mist", age: null } }); await put({ bg: { v: "off", age: 9e15 } });
    ok(saved(a).bg === "off", "lần đổi thật, dù rất cũ, vẫn hơn lựa chọn có sẵn");
    await call(b.cookie, "POST", { uid: b.id, items: { theme: { v: "dark", age: 0 } } });
    PG.purgeRows(a.id);
    ok(J(saved(a)) === "{}" && saved(b).theme === "dark", "xóa tài khoản thì xóa hết lựa chọn của đúng người đó");
  }

  // Máy chủ của các trình duyệt giả: cookie của trình duyệt quyết định là ai, đúng như thật.
  let down = 0;
  const server = (q, br) => (down ? { status: down, json: {} } : call(br.session, q.method, q.body));
  const snap = (u) => UP.readPrefs(u.id);
  const sign = (br, tab, u, withPage = false) => { br.session = u.cookie;
  tab.enter(u.id, withPage ? snap(u) : undefined); };

  console.log("2. Lần đầu: lựa chọn trên máy được đưa lên, máy sau nhận về");
  {
    const u = person(), one = browser(server), two = browser(server, { lang: "en" });
    one.store.set("theme", "dark"); one.store.set("p:uilang", '"vi"');
    for (const [k, v] of Object.entries({ bg: '"mist"', vvoice: '"nova"', size: '"Large"', micId: '"mic-1"',
      pinOpen: "false" })) {
      one.store.set(`u:${u.id}:p:${k}`, v);
    }
    one.store.set(`u:${u.id}:model`, "gpt-6"); one.store.set(`u:${u.id}:p:font`, "{hỏng");
    const a = await one.tab();
    sign(one, a, u, true); await settle();
    ok(J(saved(u)) === J({ bg: "mist", size: "Large", theme: "dark", uilang: "vi", vvoice: "nova" }),
      "đủ lựa chọn có sẵn, không có micro, mục đang mở, model hay giá trị hỏng", saved(u));
    ok(a.get("theme") === "dark" && a.get("bg") === "mist", "máy đầu không đổi gì");
    two.store.set("theme", "light"); two.store.set("p:uilang", '"en"'); two.store.set("uilangAuto", '"en"');
    two.store.set(`u:${u.id}:p:bg`, '"glyph"'); two.store.set(`u:${u.id}:p:vspeed`, '"Fast"');
    const b = await two.tab();
    sign(two, b, u); await settle();
    ok(b.get("theme") === "dark" && b.get("bg") === "mist" && b.get("uilang") === "vi" && b.get("vvoice") === "nova",
      "máy thứ hai theo tài khoản", [...two.store]);
    ok(saved(u).vspeed === "Fast" && saved(u).bg === "mist",
      "thứ tài khoản chưa có thì máy thứ hai góp thêm", saved(u));
    const keys = [...one.sent, ...two.sent].flatMap((x) => Object.keys(x.body?.items ?? {}));
    ok(keys.length && keys.every(AP.isPrefKey), "chỉ khóa trong danh sách rời khỏi máy", keys);
    const quietly = one.sent.length;
    a.close(); const again = await one.tab(); sign(one, again, u, true); await settle();
    ok(one.sent.length === quietly, "mở lại trang, không có gì đổi: không gọi mạng", one.sent.slice(quietly));
  }

  console.log("3. Ngôn ngữ tự đoán không phải là lựa chọn");
  {
    const u = person(), en = browser(server, { lang: "en" }), t = await en.tab();
    en.store.set("p:uilang", '"en"'); en.store.set("uilangAuto", '"en"');
    sign(en, t, u); await settle();
    ok(saved(u).uilang === undefined && t.get("uilang") === "en",
      "máy đoán tiếng Anh: không ghi vào tài khoản", saved(u));
    t.set("uilang", "en"); await settle();
    ok(saved(u).uilang === "en", "bấm chọn thì ghi, dù trùng ngôn ngữ đã đoán");
    // Một tab còn chạy bản cũ ghi thẳng khóa, không đi qua sổ: đổi sang tiếng Việt rồi đổi lại đúng ngôn ngữ máy đoán.
    const w = person(), old = browser(server, { lang: "en" });
    old.store.set("p:uilang", '"en"'); old.store.set("uilangAuto", '"en"');
    const o = await old.tab(); sign(old, o, w); await settle();
    old.store.set("p:uilang", '"vi"'); await o.flush(); await settle();
    const first = saved(w).uilang;
    old.store.set("p:uilang", '"en"'); await o.flush(); await settle();
    ok(first === "vi" && saved(w).uilang === "en" && o.get("uilang") === "en",
      "bản cũ đổi rồi đổi lại đúng ngôn ngữ đã đoán: vẫn là lựa chọn", { first, now: saved(w) });
  }

  console.log("4. Hai máy cùng mở");
  {
    const u = person(), one = browser(server), two = browser(server, { skew: -2 * 86_400_000 });
    const a = await one.tab(), b = await two.tab();
    sign(one, a, u); sign(two, b, u); await settle();
    a.set("theme", "dark"); a.set("vlang", "English"); await settle();
    b.themes.length = 0; b.focus(); await settle();
    ok(b.get("theme") === "dark" && b.get("vlang") === "English" && b.themes.at(-1) === "dark",
      "đổi ở máy này, quay lại máy kia là đổi theo, trang được báo để vẽ lại", b.themes);
    b.set("theme", "light"); await settle(); a.focus(); await settle();
    ok(a.get("theme") === "light" && saved(u).theme === "light", "máy có đồng hồ chậm hai ngày vẫn đổi được");

    one.online = false; a.set("bg", "glyph"); a.set("size", "Small"); await settle();
    ok(a.get("bg") === "glyph" && saved(u).bg === undefined, "mất mạng: đổi được ngay trên máy");
    b.set("bg", "horizon"); await settle();
    one.online = true; a.fire("online"); await settle();
    ok(saved(u).bg === "horizon" && a.get("bg") === "horizon" && saved(u).size === "Small",
      "có mạng lại: lần đổi sau cùng thắng, phần kia vẫn được gửi", saved(u));
    one.online = false; b.set("motion", "Reduced"); await settle(); a.set("motion", "System"); await settle();
    a.close(); one.online = true;
    const a2 = await one.tab(); sign(one, a2, u, true); await settle(); b.focus(); await settle();
    ok(saved(u).motion === "System" && b.get("motion") === "System" && a2.get("motion") === "System",
      "đóng trang lúc mất mạng: lần mở sau mới gửi, không bị bản cũ đè", saved(u));

    one.delay = 200; a2.set("threadWidth", "wide"); await settle(80); a2.set("threadWidth", "narrow");
    await settle(700);
    ok(a2.get("threadWidth") === "narrow" && saved(u).threadWidth === "narrow",
      "bấm tiếp trong lúc đang gửi: không mất", saved(u));
    one.delay = 0;
    down = 500; a2.set("vspeed", "Slow"); await settle(); down = 0; await settle(1700);
    ok(saved(u).vspeed === "Slow", "máy chủ lỗi: tự gửi lại");
    down = 404; a2.set("vspeed", "Fast"); await settle();
    ok(a2.get("vspeed") === "Fast", "máy chủ là bản cũ chưa có đường này: trang vẫn chạy"); down = 0; await a2.flush();
    ok(saved(u).vspeed === "Fast", "lên bản mới thì gửi được");
    const old = snap(u); await settle(5); a2.set("font", "Serif"); await a2.flush();
    a2.enter(u.id, { ...old, items: { ...old.items, font: "System" } });
    ok(a2.get("font") === "Serif", "bản máy chủ cũ về muộn: không kéo lựa chọn lùi lại");
  }

  console.log("5. Hai thẻ, và bản cũ của app");
  {
    const u = person(), br = browser(server), a = await br.tab(), b = await br.tab();
    sign(br, a, u); sign(br, b, u); await settle();
    a.set("theme", "dark"); a.set("codeView", "verbose"); await settle();
    ok(b.themes.at(-1) === "dark" && b.get("codeView") === "verbose", "thẻ kia đổi theo ngay", b.themes);
    br.store.set("theme", "auto"); b.focus(); await settle();
    ok(saved(u).theme === "auto", "bản cũ ghi thẳng vào trình duyệt: vẫn được tính là người dùng đổi", saved(u));
    await b.flush(); const before = br.sent.length; a.set("theme", "auto"); await settle();
    ok(br.sent.length === before, "bấm lại đúng lựa chọn đang có: không gửi gì");
    br.store.delete(`u:${u.id}:p:codeView`); b.focus(); await settle();
    ok(saved(u).codeView === "verbose" && b.get("codeView") === "verbose",
      "khóa bị dọn khỏi máy: lấy lại từ tài khoản");
  }

  console.log("6. Hai người dùng chung máy");
  {
    const u = person(), v = person(), br = browser(server), t = await br.tab();
    sign(br, t, u); await settle();
    t.set("theme", "dark"); t.set("uilang", "en"); t.set("bg", "mist"); await settle();
    t.leave();
    ok(t.get("theme") === "light" && t.get("uilang") === "vi" && t.get("bg") === null && t.themes.at(-1) === "light",
      "đăng xuất: màn đăng nhập về màu và ngôn ngữ mặc định", [...br.store]);
    sign(br, t, v); await settle();
    ok(t.get("theme") === "light" && t.get("uilang") === "vi" && J(saved(v)) === "{}",
      "người sau không nhận gì của người trước", saved(v));
    t.set("theme", "auto"); await settle(); t.leave(); await settle();
    br.online = false; sign(br, t, u); await settle();
    ok(t.get("theme") === "dark" && t.get("uilang") === "en" && t.get("bg") === "mist",
      "người trước trở lại, kể cả mất mạng: đủ như cũ");
    t.set("size", "Large"); await settle(); t.leave(true); await settle();
    br.online = true; sign(br, t, v); await settle();
    ok(t.get("theme") === "auto" && saved(v).size === undefined && saved(u).size === undefined,
      "phần chưa gửi của người trước không vào tài khoản người sau", saved(v));
    t.leave(); sign(br, t, u); await settle();
    ok(saved(u).size === "Large" && t.get("size") === "Large",
      "xóa dữ liệu trên máy lúc mất mạng: phần chưa gửi vẫn còn, lần sau gửi");
    // Phiên hết hạn, người khác đăng nhập đè lên; và một thẻ của người trước còn mở.
    const stale = await br.tab(); sign(br, stale, u, true); await settle();
    br.session = ""; sign(br, t, v); await settle();
    ok(t.get("theme") === "auto" && saved(v).theme === "auto" && saved(u).theme === "dark",
      "phiên hết hạn rồi người khác vào: không lẫn", [saved(u), saved(v)]);
    stale.set("theme", "light"); stale.set("bg", "off"); await settle();
    ok(saved(v).theme === "auto" && saved(v).bg === undefined && t.get("theme") === "auto",
      "thẻ còn mở của người trước: không ghi vào người sau", saved(v));
    // Người mới chọn tiếng Anh ở màn đăng nhập rồi đăng ký.
    const w = person(); t.leave(); await settle(); t.set("uilang", "en"); sign(br, t, w); await settle();
    ok(saved(w).uilang === "en" && saved(w).theme === undefined,
      "ngôn ngữ chọn ở màn đăng nhập theo tài khoản mới", saved(w));
  }

  console.log("7. Máy đã có hai người từ trước khi có đồng bộ");
  {
    const u = person(), v = person(), br = browser(server), t = await br.tab();
    br.store.set("theme", "dark"); br.store.set("p:uilang", '"en"');
    br.store.set(`u:${u.id}:p:size`, '"Large"'); br.store.set(`u:${v.id}:p:size`, '"Small"');
    sign(br, t, u); await settle(); t.leave(); await settle(); sign(br, t, v); await settle();
    ok(t.get("theme") === "dark" && t.get("uilang") === "en" && t.get("size") === "Small" && saved(v).theme === "dark",
      "người thứ hai vẫn thấy màu và ngôn ngữ như trước", saved(v));
  }

  console.log("8. Lệnh vẽ trước khi trang chạy");
  {
    // Trang tới từng mẩu: chưa có thẻ dữ liệu, có thẻ mà thiếu chữ, rồi đủ. Mỗi mẩu trình duyệt báo cho đoạn ở <head>.
    const run = (data, store, dark = false) => {
      let el = null, tell = null, ready = null;
      const m = new Map(Object.entries(store)), html = { dataset: { theme: "light" }, lang: "" };
      vm.runInNewContext(AP.PAINT_BOOT, { console, JSON, document: { documentElement: html, readyState: "loading",
        getElementById: (id) => (id === AP.PAINT_ID ? el : null), addEventListener: (_, f) => { ready = f; } },
      MutationObserver: class { constructor(f) { tell = f; } observe() {} disconnect() { tell = null; } },
        matchMedia: () => ({ matches: dark }),
        localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } });
      for (const textContent of [null, data.slice(0, 9), data]) {
        el = textContent === null ? null : { textContent };
        tell?.();
      }
      const early = html.dataset.theme;
      ready();
      return { early, theme: html.dataset.theme, lang: html.lang, m };
    };
    const code = AP.paintData({ uid: "U", t: 10, items: { theme: "dark", uilang: "en", bg: "mist" } });
    const book = (x) => ({ prefOwner: "U", "u:U:prefSync": J({ t: 5, known: { theme: '"light"' }, dirty: {}, ...x }) });
    let r = run(code, { ...book(), theme: "light" });
    ok(r.early === "dark" && r.theme === "dark" && r.lang === "en"
      && r.m.get("theme") === "dark" && r.m.get("p:uilang") === '"en"',
      "máy khác đã đổi: đúng màu và ngôn ngữ ngay lần vẽ đầu", [...r.m]);
    ok(run(code, { ...book(), theme: "auto" }).theme === "light", "vừa đổi ở máy này, chưa gửi: giữ nguyên");
    ok(run(code, { ...book({ dirty: { theme: 3 } }), theme: "light" }).theme === "light",
      "còn trong sổ chờ gửi: giữ nguyên");
    ok(run(code, { ...book({ t: 11 }), theme: "light" }).theme === "light", "bản máy chủ cũ hơn sổ: bỏ qua");
    r = run(code, { prefOwner: "V", theme: "auto" });
    ok(r.theme === "dark" && r.m.get("theme") === "auto",
      "khóa đang là của người khác: chỉ vẽ, không ghi đè", [...r.m]);
    ok(run(AP.paintData({ uid: "U", t: 1, items: { theme: "auto" } }), {}, true).theme === "dark",
      "tự động: theo máy");
    ok(AP.paintData(null) === "" && AP.paintData({ uid: "U", t: 1, items: { theme: "</script>" } }) === "",
      "không có gì hoặc giá trị lạ: không có gì để vẽ");
  }

  console.log("9. Trình duyệt chặn bộ nhớ");
  {
    const u = person(), br = browser(server), t = await br.tab();
    br.blocked = true;
    let err = null;
    console.warn = () => {};
    try { sign(br, t, u); t.set("bg", "mist"); t.set("theme", "dark"); await settle(); t.leave(); await settle();
    } catch (e) { err = e; }
    ok(!err, "không ném lỗi", String(err?.stack));
  }

  console.log("10. Dữ liệu hỏng, máy chủ chậm, rời đi giữa lúc đang gửi");
  {
    const u = person(), db = AS.db();
    db.prepare("INSERT INTO user_prefs (user_id, key, value, at) VALUES (?, 'theme', '\"da', 5)").run(u.id);
    db.prepare("INSERT INTO user_prefs (user_id, key, value, at) VALUES (?, 'size', '\"Large\"', 5)").run(u.id);
    console.error = () => {}; console.warn = () => {};
    const bad = await call(u.cookie, "GET").catch((e) => ({ status: String(e) }));
    ok(bad.status === 200 && J(bad.json.items) === '{"size":"Large"}', "một dòng hỏng không làm mất các lựa chọn khác",
      bad);
    const fix = await call(u.cookie, "POST", { uid: u.id, items: { theme: { v: "dark", age: 0 } } })
      .catch((e) => ({ status: String(e) }));
    ok(fix.status === 200 && fix.json.items.theme === "dark", "chọn lại thì dòng hỏng được thay", fix);
    for (const junk of ['{"t":"x","known":"abc","dirty":7}',
      '{"t":1,"known":{"theme":"{","uilang":5},"dirty":{"size":"a"}}',
      "[]", "7", '{"t":1e18}', "{"]) {
      const br = browser(server), t = await br.tab();
      br.store.set("prefOwner", u.id); br.store.set(`u:${u.id}:prefSync`, junk);
      let err = null;
      try { sign(br, t, u); await settle(); t.set("bg", "mist"); await settle(); } catch (e) { err = e; }
      ok(!err && t.get("theme") === "dark" && t.get("size") === "Large" && saved(u).bg === "mist",
        `sổ trên máy hỏng (${junk.slice(0, 24)}): vẫn nhận và gửi được`, [String(err?.stack), [...br.store]]);
      UP.writePrefs(u.id, { bg: { v: "off", age: 0 } });
    }

    const w = person(), br = browser(server), t = await br.tab();
    sign(br, t, w); await settle();
    br.delay = 300;
    t.set("theme", "dark"); await settle(100);
    t.set("size", "Small"); t.leave();
    await settle(600);
    ok(saved(w).theme === "dark" && saved(w).size === "Small",
      "đổi thêm một thứ rồi đăng xuất khi lần gửi trước chưa xong: cả hai tới máy chủ", saved(w));
    br.delay = 0; sign(br, t, w); await settle(); br.delay = 300;
    t.set("theme", "light"); await settle(100);
    t.set("size", "Large"); t.close(); await settle(600);
    ok(saved(w).size === "Large", "đóng thẻ khi lần gửi trước chưa xong: phần đổi sau vẫn tới nơi", saved(w));
    br.delay = 0;

    const y = person(), br2 = browser(server), t2 = await br2.tab();
    sign(br2, t2, y); await settle(); t2.set("codeView", "normal"); await settle();
    br2.online = false; t2.set("codeView", "verbose"); t2.set("codeThinking", true); await settle();
    t2.leave(true); br2.online = true; sign(br2, t2, y); await settle();
    ok(saved(y).codeView === "verbose" && saved(y).codeThinking === true,
      "lựa chọn của Levitate chưa gửi được cũng còn sau khi xóa dữ liệu trên máy", saved(y));

    const k1 = person(), k2 = person(), br3 = browser(server), t3 = await br3.tab();
    sign(br3, t3, k1); await settle(); UP.writePrefs(k2.id, { theme: { v: "dark", age: 0 } });
    br3.delay = 500; t3.set("bg", "mist"); await settle(60); t3.leave(); sign(br3, t3, k2);
    t3.set("size", "Small"); await settle(800);
    ok(t3.get("theme") === "dark" && saved(k2).size === "Small" && saved(k2).bg === undefined
      && saved(k1).bg === "mist", "máy chủ chậm, người sau vào ngay: mỗi người nhận và gửi đúng phần mình",
    [saved(k1), saved(k2)]);

    // Bản đọc xuất phát trước lúc bấm mà về sau: không kéo lựa chọn lùi lại.
    const a = browser(server), ta = await a.tab(), tb = await a.tab();
    sign(a, ta, y); sign(a, tb, y, true); await settle();
    a.delay = 400; ta.focus(); await settle(50); ta.set("theme", "dark"); tb.set("font", "Serif"); await settle(1200);
    a.delay = 0; ta.focus(); tb.focus(); await settle();
    ok(saved(y).theme === "dark" && saved(y).font === "Serif" && ta.get("theme") === "dark"
      && ta.get("font") === "Serif" && tb.get("font") === "Serif",
    "máy chủ chậm, hai thẻ cùng đổi: không thẻ nào đè thẻ kia", saved(y));
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
