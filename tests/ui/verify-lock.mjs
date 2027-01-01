// Tài khoản mới chưa xác minh email, trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next:
// - Phần đang khóa (Speech, Levitate, tệp, Connectors) vẫn hiện kèm ổ khóa; bấm vào thì mời gửi lại thư xác minh.
// - Mở thẳng #v=speech, #v=code: nói vì sao chưa mở được; phần quản trị viên tắt thì nói là quản trị viên.
// - Dán, kéo thả, ⌘U, menu + theo cùng một quyền: không đính kèm gì, nói đúng lý do.
// - Máy chủ chưa có khóa giọng nói: thành viên vẫn mở được Speech và thấy thẻ nói cách bật.
// Chạy tay: node tests/ui/verify-lock.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openHome } from "../lib/homepage.mjs";
import { loadTs } from "../lib/ts.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const H = await openHome({ name: "verify", css: ["speech"] });
const { S } = H, full = structuredClone(S.me);
const GATED = ["files", "connectors", "speech", "sandbox", "code", "chrome"];
/** Tài khoản của lần mở tới. wait: khóa vì chưa xác minh email; off: quản trị viên đã tắt. */
const account = ({ wait = [], off = [] } = {}) => {
  const features = { ...full.perms.features };
  for (const f of [...wait, ...off]) features[f] = false;
  Object.assign(S.me, { verifyPending: wait.length > 0, verifyLocked: wait.length > 0, verifyGated: wait,
    perms: { ...full.perms, features } });
};
const { speechapi } = await loadTs(["speechapi"]);
const NO_KEY = await speechapi.plan();
let resent = 0, resendOk = true;
S.extra = async (q, w, u) => {
  const json = (code, j) => { w.writeHead(code, { "content-type": "application/json" }); w.end(JSON.stringify(j)); return true; };
  if (u.pathname === "/api/auth/verify") { resent++; return json(resendOk ? 200 : 429, {}); }
  // Đúng gói rỗng mà máy chủ trả khi chưa có khóa (server/speechapi.ts).
  if (u.pathname === "/api/speech/plan") return json(200, NO_KEY);
  return false;
};
const ASK = "Xác minh email để dùng", ADMIN = "Quản trị viên chưa cho phép tài khoản của bạn dùng tính năng này";
const dialog = (t) => t.until(`document.querySelector("[role=alertdialog]")?.innerText.includes("${ASK}")`, 5000);
const shut = async (t) => {
  await t.click(`[...document.querySelectorAll("[role=alertdialog] button")].find((b) => b.textContent.trim() === "Hủy")`);
  await t.until(`!document.querySelector("[role=alertdialog]")`);
};
const toast = (t, x) => t.until(`document.body.innerText.includes(${JSON.stringify(x)})`, 5000);
const chips = (t) => t.ev(`document.querySelectorAll(".composer .ft").length`);
const fileEvent = (type, make) => `(() => { const d = new DataTransfer();
  d.items.add(new File(["x"], "${type}.txt", { type: "text/plain" }));
  (${type === "paste" ? `document.querySelector("textarea")` : "window"}).dispatchEvent(${make}); return 1; })()`;
const WAYS = {
  "dán": (t) => t.ev(fileEvent("paste", `new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })`)),
  "kéo thả": (t) => t.ev(fileEvent("drop", `new DragEvent("drop", { dataTransfer: d, bubbles: true, cancelable: true })`)),
  "⌘U": (t) => t.key("u", 85, 4),
};
const size = (t, width, height, mobile = false) =>
  t.P("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
/** Gõ vào ô tìm của Cài đặt. */
const seek = async (t, x) => {
  await t.until(`!!document.querySelector(".s-search input")`);
  await t.ev(`(() => { const e = document.querySelector(".s-search input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(x)});
    e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await sleep(200);
};
const theme = (t, x) => t.ev(`document.documentElement.dataset.theme = "${x}"; 1`);
const part = async (title, f) => {
  console.log(title);
  const d = await H.device();
  try { await f(await d.tab()); } catch (e) { ok(false, "không lỗi giữa chừng", String(e?.stack ?? e)); }
  await d.close();
};
const lockOf = (q) => `(() => { const e = ${q}; return !!e && !!e.querySelector("svg") && e.title === "${ASK}"; })()`;

await part("1. Chưa xác minh: mục còn đó, có ổ khóa, bấm thì mời gửi lại thư", async (t) => {
  account({ wait: GATED });
  await t.load();
  await size(t, 1440, 900);
  const speech = `document.querySelector('.sidebar [data-nav="speech"]')`, code = `document.querySelector('[data-wb="code"]')`;
  ok(await t.until(lockOf(speech)), "Speech ở thanh bên có ổ khóa");
  ok(await t.until(lockOf(code)), "nút Levitate có ổ khóa");
  await t.shot("1-khoa-1440");
  await t.click(speech);
  ok(await dialog(t), "bấm Speech: hộp mời xác minh");
  const head = () => t.ev(`document.querySelector("[role=alertdialog]").innerText.split("\\n")[0]`);
  ok(await head() === `${ASK} Speech`, "tiêu đề nói đúng phần đang khóa", await head());
  await t.shot("1-hop");
  await theme(t, "dark");
  await t.shot("1-hop-toi");
  await theme(t, "light");
  await t.click(t.button("Gửi lại thư"));
  ok(await toast(t, "Đã gửi. Hãy xem hộp thư và mục Spam.") && resent === 1, "gửi lại thư từ hộp đó", resent);
  resendOk = false;
  await t.click(code);
  ok(await dialog(t), "bấm Levitate: hộp mời xác minh, không rời trang");
  await t.click(`[...document.querySelectorAll("[role=alertdialog] button")].find((b) => b.textContent.trim() === "Gửi lại thư")`);
  ok(await toast(t, "Chưa gửi được. Hãy thử lại sau"), "gửi không được: nói rõ");
  resendOk = true;
  await t.click(`[...document.querySelectorAll(".verify-banner button")].find((b) => b.textContent.trim() === "Gửi lại thư")`);
  ok(await t.until(`document.querySelector(".verify-banner").innerText.includes("Đã gửi")`) && resent === 3,
    "nút ở dải nhắc vẫn gửi được", resent);
  await t.click(`document.querySelector(".composer .plus, .composer [aria-haspopup=menu]")`);
  ok(await t.until(`[...document.querySelectorAll(".plus-menu .menu-item")].filter((b) => b.title === "${ASK}").length === 3`),
    "menu +: tải tệp, chụp màn hình, Connectors có ổ khóa",
    await t.ev(`document.querySelector(".plus-menu")?.innerText ?? "không mở"`));
  await t.shot("1-menu");
  await size(t, 768, 900);
  await t.shot("1-menu-768");
  await size(t, 390, 844, true);
  await t.shot("1-menu-390");
  ok(await t.ev(`document.documentElement.scrollWidth <= innerWidth`), "390px: không tràn ngang");
  await size(t, 1440, 900);
  await t.click(`[...document.querySelectorAll(".plus-menu .menu-item")].find((b) => b.innerText.includes("Connectors"))`);
  ok(await dialog(t), "bấm Connectors: hộp mời xác minh");
  await shut(t);
});

await part("1b. Chưa xác minh: Connectors ở Kho kỹ năng và ô tìm của Cài đặt có ổ khóa", async (t) => {
  await size(t, 1440, 900);
  await t.load("#v=skills");
  const tab = `[...document.querySelectorAll(".cz-page [role=tab]")].find((b) => b.innerText.includes("Connectors"))`;
  ok(await t.until(lockOf(tab)), "Kho kỹ năng: tab Connectors có ổ khóa");
  await t.shot("1b-kho");
  await t.click(tab);
  ok(await dialog(t), "bấm tab: hộp mời xác minh");
  await shut(t);
  ok(await t.ev(`${tab}.getAttribute("aria-selected") === "false"`), "vẫn ở Kho kỹ năng");
  await t.load("#s=General");
  const nav = `[...document.querySelectorAll(".sy-settings .s-item")].find((b) => b.innerText.includes("Connectors")
    || (b.title === "${ASK}"))`;
  ok(await t.until(`!!document.querySelector(".sy-settings .s-item")`) && !(await t.ev(`!!${nav}`)),
    "Cài đặt không còn mục Connectors");
  await seek(t, "mcp");
  ok(await t.until(lockOf(nav)), "tìm \"mcp\" trong Cài đặt: ra Connectors kèm ổ khóa");
  await t.shot("1b-cai-dat");
  await t.click(nav);
  ok(await dialog(t), "bấm dòng đó: hộp mời xác minh");
  await t.shot("1b-cai-dat-hop");
  await shut(t);
  await t.load("#s=Connectors");
  ok(await dialog(t) && !(await t.ev(`!!document.querySelector(".sy-settings, .cn-bar")`)),
    "mở thẳng #s=Connectors: mời xác minh, không mở Cài đặt");
  await shut(t);
});

await part("2. Chưa xác minh: mọi lối đính kèm theo cùng một quyền", async (t) => {
  await t.load();
  for (const [name, go] of Object.entries(WAYS)) {
    await go(t);
    ok(await dialog(t), `${name}: mời xác minh`);
    ok(await chips(t) === 0 && !S.files.size, `${name}: không đính kèm, không tải lên`);
    await shut(t);
  }
});

await part("3. Mở thẳng địa chỉ của phần đang khóa", async (t) => {
  for (const v of ["speech", "code"]) {
    await t.load(`#v=${v}`);
    ok(await dialog(t), `#v=${v}: nói phải xác minh email`);
    ok(await t.ev(`location.pathname === "/" && !location.hash`), `#v=${v}: ở lại trang chủ`, await t.ev("location.href"));
  }
});

await part("4. Quản trị viên đã tắt: nói là quản trị viên, không mời xác minh", async (t) => {
  account({ off: GATED });
  for (const v of ["speech", "code"]) {
    await t.load(`#v=${v}`);
    ok(await toast(t, ADMIN), `#v=${v}: nói quản trị viên chưa cho phép`);
  }
  await t.shot("4-quan-tri-vien");
  ok(await t.ev(`!document.querySelector('.sidebar [data-nav="speech"], [data-wb="code"], [role=alertdialog]')`),
    "mục đã tắt thì không bày ra");
  await t.load("#s=General");
  await t.until(`!!document.querySelector(".sy-settings .s-item")`);
  await seek(t, "mcp");
  ok(await t.ev(`![...document.querySelectorAll(".sy-settings .s-item")].some((b) => /Connectors/.test(b.title))
    && !document.querySelector(".s-lock")`), "ô tìm của Cài đặt cũng không ra Connectors");
  for (const [name, go] of Object.entries(WAYS)) {
    await t.load();
    await go(t);
    ok(await toast(t, ADMIN) && await chips(t) === 0, `${name}: nói lý do, không đính kèm`);
  }
});

await part("5. Thành viên dùng đủ tính năng, máy chủ chưa có khóa giọng nói", async (t) => {
  account();
  await t.load();
  await size(t, 1440, 900);
  ok(await t.ev(`!document.querySelector(".nav-lock, .verify-banner")`), "không còn ổ khóa nào");
  await t.click(`document.querySelector('.sidebar [data-nav="speech"]')`);
  ok(await t.until(`document.querySelector(".sx-app h1")?.innerText === "Speech chưa sẵn sàng"`),
    "Speech mở được, nói chưa sẵn sàng");
  ok(await t.until(`document.body.innerText.includes("Đọc bằng giọng trình duyệt")`), "vẫn nghe được bằng giọng trình duyệt");
  await t.shot("5-speech");
  await size(t, 390, 844, true);
  await sleep(500);
  await t.shot("5-speech-390");
  await size(t, 1440, 900);
  // Trang này không có ô chữ nào nên không dùng t.load (nó chờ ô soạn tin).
  await t.ev(`location.href = "/?thang=1#v=speech"; 1`);
  await sleep(300);
  ok(await t.until(`document.readyState === "complete" && location.search === "?thang=1"
    && document.querySelector(".sx-app h1")?.innerText === "Speech chưa sẵn sàng"`, 20_000),
    "mở thẳng #v=speech cũng vậy");
  await t.load();
  await WAYS["dán"](t);
  ok(await t.until(`document.querySelectorAll(".composer .ft").length === 1`), "dán tệp như thường");
  await sleep(200);
  await WAYS["kéo thả"](t);
  ok(await toast(t, "Đã thêm 1 tệp") && await t.until(`document.querySelectorAll(".composer .ft").length === 2`),
    "kéo thả như thường", await chips(t));
  await t.shot("5-dinh-kem");
});

ok(!H.errors.length, "trang không có lỗi script", H.errors);
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
