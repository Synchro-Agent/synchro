// Lựa chọn hiển thị theo tài khoản, trên bản dựng thật với hai Chrome riêng như hai máy: lần đầu đưa lên, đăng nhập máy
// mới, đổi khi hai máy cùng mở, không nháy màu lúc mở trang, mất mạng, Levitate, đăng xuất rồi người khác dùng máy đó.
// Chạy tay: SYNCHRO_URL=http://localhost:3700 node tests/ui/account-prefs.mjs   SHOTS=<thư mục>: nơi giữ ảnh.
import os from "node:os";
import { login, openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", PORT = Number(process.env.CDP_PORT ?? 9741);
const SHOTS = process.env.SHOTS ?? `${os.tmpdir()}/synchro-ui/account-prefs`;
let pass = 0, fail = 0;
const J = JSON.stringify;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : J(x)?.slice(0, 700));
};
const HOME = `!!document.querySelector(".composer textarea") && !!document.querySelector(".app>aside.sidebar")`;
const LOGIN = `!!document.querySelector("input[type=email]")`;
const LOOK = `(() => { const d = document.documentElement; return { theme: d.dataset.theme, bg: d.dataset.bg ?? null,
  lang: d.lang, size: d.dataset.textSize ?? null, chosen: localStorage.getItem("theme"),
  ground: getComputedStyle(document.body).backgroundColor }; })()`;

/** Một máy: Chrome riêng, hồ sơ trống. */
async function machine(name, port) {
  const t = await openChrome({ base: B, port, name: `prefs-${name}`, shots: SHOTS });
  await t.size(1440, 900);
  // Ghi màu ở từng khung hình từ lúc trang có nội dung, để thấy một lần nháy dù chỉ một khung.
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `window.__seen = [];
    const step = () => { if (document.body?.childElementCount) {
      const v = document.documentElement.dataset.theme; if (__seen.at(-1) !== v) __seen.push(v); }
      requestAnimationFrame(step); }; requestAnimationFrame(step);` });
  const press = async (expr, what) => {
    const there = await t.until(`(${expr})?.getBoundingClientRect().width > 0`, 20_000);
    if (!there) throw new Error(`${name}: không thấy ${what}`);
    await sleep(350);
    await t.ev(`(${expr}).scrollIntoView({ block: "nearest" })`);
    const [x, y] = await t.ev(`(() => { const b = (${expr}).getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
    await t.click(x, y);
    await sleep(350);
  };
  const byText = (sel, re) => `[...document.querySelectorAll(${J(sel)})].find((n) => ${re}.test(n.textContent.trim())
    && n.getBoundingClientRect().width > 0)`;
  const row = (re) => `[...document.querySelectorAll(".settings .row")]
    .find((r) => ${re}.test(r.querySelector(".t")?.textContent.trim() ?? ""))`;
  return Object.assign(t, {
    press, byText, row, look: () => t.ev(LOOK),
    go: async (url = "/", ready = HOME) => {
      await t.P("Page.navigate", { url: B + url });
      return t.until(ready, 60_000);
    },
    /** Đăng nhập bằng màn đăng nhập, như người dùng ở một máy lạ. */
    signIn: async (u) => {
      await press(`document.querySelector("input[type=email]")`, "ô email");
      await t.type(u.email); await t.key("Enter", "Enter", 13);
      await press(`document.querySelector("input[type=password]")`, "ô mật khẩu");
      await t.type(u.password); await t.key("Enter", "Enter", 13);
      return t.until(HOME, 40_000);
    },
    settings: async () => {
      await press(`document.querySelector("button.user")`, "nút tài khoản");
      await press(byText(".menu-item", /^(Cài đặt|Settings)/), "mục Cài đặt");
      return t.until(`!!document.querySelector(".settings .row")`, 20_000);
    },
    shut: async () => { await t.key("Escape", "Escape", 27); await sleep(500); },
    /** Chụp khi hiệu ứng mở đã xong. */
    still: async (n) => { await sleep(1200); await t.shot(n); },
    /** Người dùng quay lại cửa sổ này sau một lúc: trang chỉ hỏi lại khi đã vắng quá 15 giây. */
    comeBack: async () => { await sleep(15_500); await t.ev(`window.dispatchEvent(new Event("focus"))`); },
    signOut: async () => {
      await press(`document.querySelector("button.user")`, "nút tài khoản");
      await press(byText(".usermenu .menu-item", /^(Đăng xuất|Sign out|Log out)$/), "mục Đăng xuất");
      await t.until(`!!document.querySelector(".modal-foot .btn.danger")`, 5000);
      await t.still(`${name}-dang-xuat`);
      await press(`document.querySelector(".modal-foot .btn.danger")`, "nút Đăng xuất");
      return t.until(LOGIN, 20_000);
    },
  });
}

const u = await tempUser(B, "prefs-a", { verified: true }), v = await tempUser(B, "prefs-b", { verified: true });
const saved = async (p = u) => (await p.api("GET", "/api/prefs")).j?.items ?? {};
/** Chờ tới khi máy chủ giữ đúng các giá trị này. */
const holds = async (want, p = u) => {
  let s = {};
  for (let i = 0; i < 40; i++) {
    s = await saved(p);
    if (Object.entries(want).every(([k, x]) => J(s[k]) === J(x))) return true;
    await sleep(200);
  }
  console.log("    máy chủ đang giữ", J(s));
  return false;
};
let one, two;
try {
  one = await machine("may-1", PORT);
  two = await machine("may-2", PORT + 1);

  console.log("1. Người đang dùng từ trước: lựa chọn trên máy được đưa lên");
  await one.go("/", LOGIN);
  // Phiên riêng của máy 1: đăng xuất ở máy này không được làm mất phiên mà bài thử dùng để hỏi máy chủ.
  const { cookie: mine } = await login(B, u.email, u.password);
  await one.ev(`localStorage.setItem("theme", "dark"); localStorage.setItem("u:${u.uid}:p:bg", '"mist"');
    localStorage.setItem("u:${u.uid}:p:size", '"Large"'); localStorage.setItem("u:${u.uid}:p:micId", '"mic-1"'); 1`);
  await one.P("Network.setCookie", { name: "synchro_session", value: mine.split("=")[1], url: B });
  ok(await one.go(), "máy 1 mở được trang chủ");
  ok(await holds({ theme: "dark", bg: "mist", size: "Large" }), "tài khoản có màu, nền, cỡ chữ của máy 1");
  ok((await saved()).micId === undefined, "micro không rời máy");
  let s = await one.look();
  ok(s.theme === "dark" && s.bg === "mist" && s.size === "Large", "máy 1 giữ nguyên như trước", s);

  console.log("2. Đăng nhập ở máy thứ hai");
  await two.go("/", LOGIN);
  ok((await two.look()).theme === "light", "máy 2 trước khi đăng nhập: sáng");
  ok(await two.signIn(u), "đăng nhập bằng màn đăng nhập");
  const SAME = `(() => { const s = ${LOOK}; return s.theme === "dark" && s.bg === "mist" && s.size === "Large"; })()`;
  ok(await two.until(SAME, 8000), "máy 2 thành đúng như máy 1", await two.look());
  await two.still("may-2-sau-dang-nhap");

  console.log("3. Đổi ở máy 2, máy 1 đang mở đổi theo");
  await two.settings();
  await two.still("may-2-cai-dat");
  await two.press(`${two.row(/^(Giao diện|Chủ đề|Theme)$/)}?.querySelectorAll("button")[1]`, "nút Sáng");
  await two.press(`${two.row(/^(Tốc độ|Speed)$/)}?.querySelector("button.dd")`, "ô Tốc độ");
  await two.press(`document.querySelector('.dd-opt[data-value="Fast"]')`, "Nhanh");
  ok(await holds({ theme: "light", vspeed: "Fast" }), "tài khoản nhận màu sáng và tốc độ Nhanh");
  await two.shut();
  await two.press(`document.querySelector("button.user")`, "nút tài khoản");
  await two.press(two.byText(".menu-item", /^(Ngôn ngữ|Language)/), "mục Ngôn ngữ");
  await two.press(two.byText(".sy-langs button", /English/), "English");
  ok(await holds({ uilang: "en", vlang: "English" }), "tài khoản nhận tiếng Anh");
  await one.comeBack();
  ok(await one.until(`(() => { const s = ${LOOK}; return s.theme === "light" && s.lang === "en"; })()`, 8000),
    "máy 1 đổi sang sáng và tiếng Anh, không tải lại", await one.look());
  await one.settings();
  ok(await one.until(`/Fast/.test(${one.row(/^Speed$/)}?.textContent ?? "")
    && ${one.row(/^Theme$/)}?.querySelectorAll("button")[1].getAttribute("aria-pressed") === "true"`, 5000),
  "Cài đặt đang mở ở máy 1 hiện đúng lựa chọn mới");
  await one.still("may-1-cai-dat-tieng-anh");

  console.log("4. Mở lại máy kia: đúng màu và ngôn ngữ từ khung hình đầu");
  await two.P("Page.navigate", { url: "about:blank" });
  await one.press(`${one.row(/^Theme$/)}?.querySelectorAll("button")[2]`, "nút Tối");
  await one.shut();
  await one.press(`document.querySelector("button.user")`, "nút tài khoản");
  await one.press(one.byText(".menu-item", /^Language/), "mục Language");
  await one.press(one.byText(".sy-langs button", /Tiếng Việt/), "Tiếng Việt");
  ok(await holds({ theme: "dark", uilang: "vi" }), "tài khoản nhận màu tối, tiếng Việt");
  ok(await two.go(), "máy 2 mở lại");
  const seen = await two.ev("__seen");
  ok(J(seen) === J(["dark"]) && (await two.look()).lang === "vi", "không một khung hình nào còn màu cũ",
    { seen, s: await two.look() });

  // Mạng chậm mà CSS đã có sẵn trong máy: trình duyệt có lúc vẽ nền trước khi <script> trong <body> được chạy. Mỗi lần
  // mở một khác nên mở nhiều lần; đo cả màu nền thật vì nền đổi màu có chuyển tiếp.
  const late = [];
  await two.P("Network.emulateNetworkConditions",
    { offline: false, latency: 400, downloadThroughput: 400_000, uploadThroughput: 400_000 });
  await two.P("Page.addScriptToEvaluateOnNewDocument", { source: `window.__ground = []; const see = () => {
    if (document.body && __ground.length < 40) __ground.push(getComputedStyle(document.body).backgroundColor);
    requestAnimationFrame(see); }; requestAnimationFrame(see);` });
  for (let i = 0; i < 12; i++) {
    const theme = i % 2 ? "dark" : "light";
    await u.api("POST", "/api/prefs", { uid: u.uid, items: { theme: { v: theme, age: 0 } } });
    await two.go();
    const r = await two.ev("({ seen: __seen, ground: [...new Set(__ground)] })");
    if (J(r.seen) !== J([theme]) || r.ground.length > 1) late.push({ i, theme, ...r });
  }
  ok(!late.length, "mạng chậm, mở lại 12 lần: không lần nào hiện nền cũ rồi mờ sang nền mới", late);
  await two.P("Network.emulateNetworkConditions",
    { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  console.log("5. Mất mạng");
  const net = (offline) => two.P("Network.emulateNetworkConditions",
    { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await two.settings();
  await net(true);
  await two.press(`${two.row(/^(Giao diện|Chủ đề|Theme)$/)}?.querySelectorAll("button")[1]`, "nút Sáng");
  await sleep(1500);
  ok((await two.look()).theme === "light" && (await saved()).theme === "dark", "đổi được ngay, chưa lên máy chủ");
  await net(false);
  ok(await holds({ theme: "light" }), "có mạng lại thì tự gửi");
  await two.shut();

  console.log("6. Levitate dùng cùng lựa chọn sáng tối");
  const SPACE = `!!document.querySelector('[data-testid="cs-host-theme-dark"]')`;
  ok(await two.go("/code#settings", SPACE), "mở Cài đặt của Levitate");
  ok((await two.look()).theme === "light", "Levitate sáng như tài khoản", await two.look());
  await two.press(`document.querySelector('[data-testid="cs-host-theme-dark"]')`, "Tối");
  ok(await holds({ theme: "dark" }), "chọn Tối trong Levitate: tài khoản nhận");
  await one.comeBack();
  ok(await one.until(`document.documentElement.dataset.theme === "dark"`, 8000), "trang chat ở máy 1 tối theo");
  await one.settings();
  await one.press(`${one.row(/^(Giao diện|Chủ đề|Theme)$/)}?.querySelectorAll("button")[1]`, "nút Sáng");
  await one.shut();
  await holds({ theme: "light" });
  await two.comeBack();
  ok(await two.until(`document.documentElement.dataset.theme === "light"
    && document.querySelector('[data-testid="cs-host-theme-light"]')?.getAttribute("aria-checked") === "true"`, 8000),
  "đổi ở trang chat: Levitate đang mở ở máy 2 sáng theo", await two.look());
  await two.still("may-2-levitate");

  console.log("7. Đăng xuất, người khác dùng máy đó");
  await one.settings();
  await one.press(`${one.row(/^(Giao diện|Chủ đề|Theme)$/)}?.querySelectorAll("button")[2]`, "nút Tối");
  await one.shut();
  ok(await one.signOut(), "đăng xuất ở máy 1");
  ok(await holds({ theme: "dark" }), "lựa chọn vừa đổi trước khi đăng xuất vẫn tới tài khoản");
  s = await one.look();
  ok(s.theme === "light" && s.chosen === null && s.lang === "vi", "màn đăng nhập về mặc định", s);
  await one.still("may-1-man-dang-nhap");
  ok(await one.signIn(v), "người khác đăng nhập");
  await sleep(2000);
  s = await one.look();
  ok(s.theme === "light" && s.bg === "silk" && s.size === "Medium", "người sau thấy mặc định của mình", s);
  ok(J(await saved(v)) === "{}", "tài khoản người sau không nhận gì", await saved(v));
  ok(await one.signOut() && await one.signIn(u), "người đầu trở lại");
  ok(await one.until(SAME, 8000), "đủ lựa chọn như cũ", await one.look());

  console.log("8. Điện thoại");
  await two.size(390, 844, true);
  ok(await two.go("/", `!!document.querySelector(".composer textarea")`) && (await two.look()).theme === "dark"
    && J(await two.ev("__seen")) === J(["dark"]), "khung điện thoại: đúng màu ngay từ đầu", await two.look());
  await two.still("may-2-dien-thoai");
  ok(!one.logs.length && !two.logs.length, "không lỗi mã trang", [...one.logs, ...two.logs]);
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
  await one?.shot("loi-may-1").catch(() => {});
  await two?.shot("loi-may-2").catch(() => {});
} finally {
  one?.close(); two?.close();
  await u.remove(); await v.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
