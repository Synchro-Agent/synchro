// Thẻ Zapier ở trang Connectors, dòng Zapier trong menu +, thẻ duyệt thao tác ghi: trang THẬT (tests/lib/homepage.mjs)
// gọi các route connector THẬT, Zapier giả lập ở tools/mock-zapier.mjs. Liên kết, tắt, đặt quyền, ngắt liên kết; dòng
// Composio chưa liên kết trong menu hẹp; ba bề rộng, sáng và tối, tiếng Việt và tiếng Anh.
// Chạy: node tests/ui/zapier.mjs   (SHOTS=<thư mục> để lưu ảnh)
import http from "node:http";
import { openHome } from "../lib/homepage.mjs";
import { loadTs } from "../lib/ts.mjs";
import { sleep } from "../lib/wait.mjs";
import { ZAP, ZAP_TOKENS, zapierHandler } from "../../tools/mock-zapier.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};
const mock = http.createServer(async (q, w) => {
  const parts = [];
  for await (const c of q) parts.push(c);
  q.__raw = Buffer.concat(parts);
  let b = {};
  // Thân dạng form của /zapier/token không phải JSON: zapierHandler tự đọc.
  try { b = JSON.parse(q.__raw.toString("utf8") || "{}"); } catch { b = {}; }
  if (!await zapierHandler(q, w, new URL(q.url, "http://x").pathname, b)) { w.writeHead(404); w.end(); }
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
process.env.MCP_ALLOW_PRIVATE = "1";
process.env.ZAPIER_MCP_URL = `http://127.0.0.1:${mock.address().port}/zapier/mcp`;
delete process.env.APP_URL;

const H = await openHome({ name: "zapier", css: ["skills", "settings"] });
const { S } = H;
const { authstore: AS, ...R } = await loadTs(["authstore", "api/connectors/route", "api/connectors/[id]/route",
  "api/connectors/[id]/connect/route", "api/connectors/oauth/callback/route"]);
const cookie = AS.createSession(S.user, new Request(S.base), "password").split(";")[0];
S.extra = async (q, w, u, raw) => {
  const m = /^\/api\/connectors(?:\/(oauth\/callback|cn_[\w-]+)(\/connect)?)?$/.exec(u.pathname);
  if (!m) return false;
  const file = !m[1] ? "" : m[1].startsWith("cn_") ? `/[id]${m[2] ?? ""}` : `/${m[1]}`;
  const r = await R[`api/connectors${file}/route`][q.method](new Request(S.base + u.pathname + u.search, {
    method: q.method, headers: { cookie, origin: S.base, "content-type": "application/json" },
    body: raw.length ? raw : undefined }), { params: Promise.resolve({ id: m[1] }) });
  w.writeHead(r.status, { "content-type": r.headers.get("content-type") });
  w.end(Buffer.from(await r.arrayBuffer()));
  return true;
};

const d = await H.device(), t = await d.tab();
// Cửa sổ đăng nhập bật lên: bài kiểm thay người dùng bấm ở trang Zapier, nên chỉ ghi lại địa chỉ được mở.
await t.P("Page.addScriptToEvaluateOnNewDocument", { source:
  `window.open = (u) => { (window.__opened ??= []).push(String(u)); return { closed: false, close() {} }; };` });
const size = (w, h) => t.P("Emulation.setDeviceMetricsOverride",
  { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
const theme = (x) => t.ev(`document.documentElement.dataset.theme = ${JSON.stringify(x)}; 1`);
const btn = (label) => t.button(label);
const CARD = `document.querySelector(".zap-card")`;
const cardText = () => t.ev(`${CARD}?.innerText ?? ""`);
const says = (x, ms = 6000) => t.until(`${CARD}?.innerText.includes(${JSON.stringify(x)})`, ms);
const PLUS = `document.querySelector('.composer button[aria-label="Thêm"], .composer button[aria-label="Add"]')`;
const SIZES = [[1440, 900], [768, 1024], [390, 844]];
const flyout = async () => {
  await t.click(PLUS);
  await sleep(300);
  await t.click(`[...document.querySelectorAll(".plus-menu > .menu-item")].pop()`);
  await t.click(`[...document.querySelectorAll(".plus-menu .cm-fly [role=tab], .plus-menu .cm-fly button")]
    .find((e) => e.textContent.trim() === "Connectors")`);
  await sleep(400);
};
const openPanel = async () => {
  await flyout();
  await t.click(`[...document.querySelectorAll(".plus-menu .menu-item")]
    .find((e) => /Quản lý connectors|Manage connectors/.test(e.textContent))`);
  return t.until(`!!${CARD}`, 8000);
};
// Mọi phần của thẻ nằm trong thẻ, không nút nào đè nút khác.
const FIT = `(() => {
  const c = ${CARD}, b = c.getBoundingClientRect();
  const els = [...c.querySelectorAll("button, a, input")].filter((e) => e.offsetParent)
    .map((e) => [e, e.getBoundingClientRect()]);
  const out = els.filter(([, r]) => r.left < b.left - 0.5 || r.right > b.right + 0.5).map(([e]) => e.textContent);
  const hit = els.filter(([e, r], i) => els.some(([f, q], j) => j > i && !e.contains(f) && !f.contains(e)
    && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1))
    .map(([e]) => e.textContent);
  // Chữ của tên công cụ và ô chọn quyền không bị cắt, không chui dưới nhau.
  for (const e of c.querySelectorAll(".cn-tool, .cn-group-h")) {
    const p = e.querySelector(".cn-perm"), v = p.querySelector(".dd-v"), g = document.createRange();
    g.selectNodeContents(e.firstElementChild);
    if (v.scrollWidth > v.clientWidth) out.push(v.textContent);
    if (g.getBoundingClientRect().right > p.getBoundingClientRect().left) hit.push(e.firstElementChild.textContent);
  }
  return { out, hit, wide: document.documentElement.scrollWidth - innerWidth, card: [b.left, b.right] };
})()`;
const fits = async (tag) => {
  const x = await t.ev(FIT);
  ok(!x.out.length && !x.hit.length && x.wide <= 0, `${tag}: thẻ vừa khung, không gì đè nhau`, x);
  await t.shot(tag.replace(/[\s,]+/g, "-"));
};
const everySize = async (tag, block) => {
  for (const [w, h] of SIZES) for (const th of ["light", "dark"]) {
    await size(w, h);
    await theme(th);
    await t.ev(`${CARD}.scrollIntoView({ block: "${block}" }); 1`);
    await sleep(350);
    await fits(`${tag} ${w} ${th}`);
  }
  await size(1440, 900);
  await theme("light");
};

try {
  console.log("1. Chưa liên kết");
  await size(1440, 900);
  await t.load();
  ok(await openPanel(), "trang Connectors có thẻ Zapier");
  const order = await t.ev(`[...document.querySelectorAll(".cpo-card, .cpo-sec")].map((e) => e.className)`);
  ok(/zap-card/.test(order[1]) && /cpo-sec/.test(order[2]), "Composio trước, Zapier sau, rồi connector riêng", order);
  ok(await says("Chưa liên kết") && await says("Đường thứ hai"), "thẻ tiếng Việt", await cardText());
  await t.click(`${CARD}.querySelector(".cpo-adv")`);
  await everySize("chưa liên kết", "center");

  console.log("2. Liên kết");
  await t.click(btn("Liên kết Zapier"));
  ok(await t.until(`(window.__opened ?? []).length === 1`), "bấm Liên kết: mở trang đăng nhập Zapier");
  ok(await says("Đang chờ bạn đăng nhập"), "thẻ nói đang chờ đăng nhập", await cardText());
  await fetch(`${await t.ev("window.__opened[0]")}&decision=allow&as=an`);
  ok(await says("Đã liên kết", 9000), "đăng nhập xong: thẻ tự chuyển sang Đã liên kết", await cardText());
  ok(!(await t.ev(`!!document.querySelector(".cn-list .cn-card")`)), "Zapier không lặp ở mục Connector của riêng bạn");
  await t.click(`${CARD}.querySelector(".cpo-perm")`);
  ok(await says("execute_zapier_write_action"), "mở quyền công cụ: thấy từng công cụ");
  await everySize("đã liên kết", "start");

  console.log("3. Menu + và thẻ duyệt");
  await t.load();
  await flyout();
  ok(await t.until(`[...document.querySelectorAll(".plus-menu .cm-conn")].some((e) => /Zapier/.test(e.textContent)
    && e.querySelector('[role=switch][aria-checked=true]'))`), "menu +: dòng Zapier có công tắc đang bật");
  await t.shot("menu-1440");
  await size(390, 844);
  await t.load();
  await flyout();
  await t.until(`!!document.querySelector(".cm-cx .cm-rec")`);
  const row = await t.ev(`(() => { const e = document.querySelector(".cm-cx"), n = e.querySelector(".cv-ell");
    const b = e.querySelector(".cm-rec").getBoundingClientRect(), r = e.getBoundingClientRect();
    return { cut: n.scrollWidth > n.clientWidth, note: !!e.querySelector(".cm-cnt")?.offsetParent,
      gap: Math.round(r.right - b.right) }; })()`);
  ok(!row.cut && !row.note && row.gap <= 24, "menu hẹp: tên Composio đủ chữ, ghi chú trùng ý ẩn, nút sát mép", row);
  await t.shot("menu-390");
  await size(1440, 900);
  const call = { connector: { id: "z", name: "Zapier", color: "#FF4F00" },
    tool: { name: "execute_zapier_write_action", title: "Execute write action", description: "", destructive: true },
    input: { app: "google_sheets", action: "add_row", params: { row: "Tổng tháng 12" } } };
  const labels = `[...document.querySelectorAll(".ap-card button")].map((b) => b.textContent.trim())`;
  for (const once of [true, false]) {
    await t.load();
    const n = S.runs.length;
    await t.send("Thêm một dòng vào bảng tính");
    for (let i = 0; i < 60 && S.runs.length === n; i++) await sleep(100);
    S.askApproval(S.runs.at(-1), { ...call, once });
    await t.until(`!!document.querySelector(".ap-card")`);
    await sleep(300);
    const l = await t.ev(labels), has = (re) => l.some((x) => re.test(x));
    ok(has(/Cho phép một lần/) && has(/Luôn cho phép/) === !once && has(/trong cuộc trò chuyện/) === !once,
      once ? "thao tác ghi: thẻ chỉ có Cho phép một lần" : "công cụ thường: thẻ vẫn có Luôn cho phép", l);
    ok(await t.ev(`!!document.querySelector(".ap-in")`) === once,
      once ? "thẻ chung chỉ cho phép một lần: dữ liệu gửi đi hiện sẵn" : "thẻ thường: dữ liệu gửi đi để thu gọn");
    if (once) await t.shot("duyet-1440");
  }
  const cx = { app: "google_sheets", name: "Google Sheets", via: "Zapier", act: "Thêm hàng", main: "Tổng tháng 12",
    params: [["row", "Tổng tháng 12"], ["sheet", "Chi phí 2026"]] };
  await t.load();
  const runs = S.runs.length;
  await t.send("Thêm một dòng vào bảng tính");
  for (let i = 0; i < 60 && S.runs.length === runs; i++) await sleep(100);
  S.askApproval(S.runs.at(-1), { ...call, once: true, cx });
  await t.until(`!!document.querySelector(".ap-card")`);
  const said = await t.ev(`document.querySelector(".ap-card").innerText`);
  ok(/Zapier · Google Sheets · Thêm hàng 'Tổng tháng 12'/.test(said) && /qua Zapier của bạn/.test(said)
    && !/Composio/.test(said) && /Chi phí 2026/.test(said),
  "thẻ nói rõ: qua Zapier, ứng dụng nào, làm gì, dữ liệu gì", said);
  ok(!await t.ev(`!!document.querySelector(".ap-in")`), "thẻ đã nói đủ: dữ liệu thô để thu gọn");
  await t.shot("duyet-ro-1440");

  console.log("4. Tắt, token, ngắt liên kết");
  await t.load();
  await openPanel();
  await says("Đã liên kết");
  await t.click(`${CARD}.querySelector("[role=switch]")`);
  ok(await says("Đã tắt"), "tắt: thẻ nói Đã tắt", await cardText());
  await t.click(btn("Ngắt liên kết"));
  await sleep(300);
  await t.shot("hoi-ngat");
  await t.click(`[...document.querySelectorAll(".modal button, [role=dialog] button, [role=alertdialog] button")]
    .find((b) => b.textContent.trim() === "Ngắt liên kết")`);
  ok(await says("Chưa liên kết"), "ngắt liên kết: về Chưa liên kết", await cardText());
  await t.click(`${CARD}.querySelector(".cpo-adv")`);
  const token = async (v) => {
    await t.ev(`(() => { const e = document.querySelector("#zap-key");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(v)});
      e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(80);
    await t.click(btn("Lưu token"));
  };
  await token("sai-token");
  ok(await t.until(`!!${CARD}.querySelector(".cpo-keyform [role=alert]")`), "token sai: báo ngay dưới ô");
  await t.shot("token-sai");
  await token(ZAP_TOKENS.alice);
  ok(await says("Đã liên kết"), "token đúng: liên kết xong", await cardText());

  console.log("5. Tiếng Anh");
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("p:uilang", '"en"')` });
  S.lang = "en";
  await t.load();
  await openPanel();
  ok(await says("Linked"), "trạng thái tiếng Anh");
  const en = await cardText();
  ok(/A second way/.test(en) && !/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệ]/i.test(en), "thẻ tiếng Anh, không sót chữ Việt", en);
  await fits("tiếng anh 1440");
  ok(ZAP.calls.length === 0, "chỉ mở trang thì không gọi công cụ nào của Zapier", ZAP.calls);
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
}
ok(!H.errors.length, "trang không có lỗi script", H.errors.slice(0, 3));
await H.close();
mock.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
