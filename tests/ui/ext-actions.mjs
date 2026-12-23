// Mọi thao tác browser_* của model trên tiện ích THẬT, qua từng kết nối: chỉ Web, chỉ Desktop, bên này mượn bên kia, và
// cả hai làm cùng lúc; trang để nguyên cỡ, phóng to, thu nhỏ; trong khung con cùng nguồn và khác nguồn. Lệnh đi đúng
// đường của máy chủ: server/browsertools.ts → cầu nối thật → tiện ích đóng gói → Chrome ẩn riêng. Model đọc gì thì bài
// thử đọc đúng cái đó (số [ref] trong chữ trả về, chấm đỏ trên ảnh chụp). Không cần npm run dev:mock.
// Chạy tay: node tests/ui/ext-actions.mjs   RUNS=web,both: chỉ chạy các lượt có tên đó. CHROME_PATH: Chrome khác.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { openExtLab } from "../lib/extlab.mjs";
import { loadTs } from "../lib/ts.mjs";
import { sleep, waitFor } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  if (!c) console.log("  ✗", n, JSON.stringify(x ?? null).slice(0, 600));
};
const data = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-extact-"));
Object.assign(process.env, { DATA_DIR: data, DATA_KEY: "ext-actions-key", WS_AGENT_SECRET: "x".repeat(40) });

const fixture = (f) => fs.readFileSync(`tests/fixtures/${f}.html`);
const FILES = (who) => `<!doctype html><title>Kho tệp ${who}</title><a href="/tep/${who}.csv">Tải bảng ${who}</a>`;
function page(req, res) {
  const u = new URL(req.url, "http://x"), who = u.searchParams.get("ben");
  const html = (b) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(b); };
  const f = /^\/_fixture\/([\w-]+)$/.exec(u.pathname)?.[1];
  if (f) return html(fixture(f));
  if (u.pathname === "/kho") return html(FILES(who));
  if (u.pathname.startsWith("/tep/")) {
    const name = path.basename(u.pathname);
    res.writeHead(200, { "content-type": "text/csv", "content-disposition": `attachment; filename="${name}"` });
    return res.end(`Mặt hàng,Bên\nÁo khoác,${name}\n`);
  }
  return false;
}

/** Tâm chấm đỏ trên ảnh chụp, như model nhìn ảnh rồi đọc tọa độ. */
async function redDot(b64) {
  const { data: px, info } = await sharp(Buffer.from(b64, "base64")).raw().toBuffer({ resolveWithObject: true });
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < px.length; i += info.channels) {
    if (px[i] < 180 || px[i + 1] > 95 || px[i + 2] > 95) continue;
    const p = i / info.channels;
    n++; sx += p % info.width; sy += Math.floor(p / info.width);
  }
  return n > 20 ? { x: Math.round(sx / n), y: Math.round(sy / n) } : null;
}

const CV = { name: "ho-so.txt", mime: "text/plain", data: Buffer.from("Hồ sơ ứng tuyển") };
let B, L;
/** Một đoạn chat ở nơi s: gọi công cụ như model gọi, giữ nguyên ngữ cảnh của cả lượt. */
function chat(s) {
  const ctx = { def: "user", surface: s, synchro: true, user: true, files: async () => [CV] };
  const tool = (n, a = {}) => B.runBrowserTool("u", `browser_${n}`, a, ctx);
  return {
    ctx, tool,
    /** Số [ref] của dòng đầu tiên khớp trong kết quả browser_find. */
    async ref(query, role = "") {
      const r = await tool("find", { query });
      return Number(new RegExp(`^\\[(\\d+)\\] ${role}`, "m").exec(r.content)?.[1] ?? NaN);
    },
    async js(expression) { return JSON.parse((await tool("eval", { expression })).content.split("\n")[0]); },
    async done() { B.releaseBrowser("u", ctx); await sleep(300); },
  };
}

async function actions(name, s, { zoom = 1 } = {}) {
  const c = chat(s), { tool, ref } = c, me = `${s}.localhost:${L.port}`, seen = new Set();
  const st = () => c.js("window.lab()");
  const t = (what, good, x) => { seen.add(what.split(":")[0]); ok(good, `${name} · ${what}`, x?.content ?? x); };
  const click = async (q, role, more = {}) => tool("click", { ref: await ref(q, role), ...more });
  let r, x;

  // Mở trang, đọc
  r = await tool("navigate", { url: `http://${me}/_fixture/browser-lab` });
  t("navigate: mở trang", !r.is_error && /Phòng thử trình duyệt/.test(r.content), r);
  if (zoom !== 1) {
    await L.ev(L.pop, `chrome.tabs.query({}).then((l) => chrome.tabs.setZoom(
      l.find((x) => x.url.startsWith("http://${me}/")).id, ${zoom}))`);
    const near = await waitFor(async () => Math.abs((await c.js("devicePixelRatio")) - zoom) < 0.02, 5000);
    t(`zoom: Chrome phóng thật ${zoom * 100}%`, near);
  }
  r = await tool("read");
  t("read: ô nhập, khung con, shadow DOM",
    /textbox "Họ và tên/.test(r.content) && /textbox "Mã giảm giá"/.test(r.content)
    && /textbox "Số điện thoại"/.test(r.content) && /textbox "Email nhận tin"/.test(r.content)
    && !/đang điều khiển/.test(r.content), r);
  x = await tool("read", { filter: "interactive" });
  t("read: chỉ phần tử tương tác", x.content.length < r.content.length && !/Đoạn chữ thường/.test(x.content), x);
  r = await tool("text", { limit: 1000 });
  t("text: theo đoạn", /Còn \d+ ký tự: gọi lại với offset=1000/.test(r.content), r);
  t("find: theo chữ không dấu", (await ref("tinh / thanh", "combobox")) > 0);

  // Gõ, phím, bộ nhớ tạm
  await tool("type", { ref: await ref("Họ và tên", "textbox"), text: "Nguyễn Hương", clear: true });
  await tool("type", { ref: await ref("Ô thường", "textbox"), text: "Ab 1" });
  await tool("type", { ref: await ref("Ghi chú", "textbox"), text: "Dòng 1\nDòng 2" });
  x = await st();
  t("type: có dấu, từng phím, xuống dòng", x.react === "Nguyễn Hương" && x.keys.join("") === "Ab 1"
    && (await c.js("document.getElementById('area').value")) === "Dòng 1\nDòng 2", x);
  await tool("type", { ref: await ref("Nhắn tin", "textbox"), text: "A\nB", newline: "shift+enter", submit: true });
  await tool("type", { ref: await ref("Ghi chú có định dạng"), text: "đậm", html: "<b>đậm</b>", paste: true });
  await tool("type", { ref: await ref("Ngày sinh", "textbox"), text: "29/10/1995" });
  x = await st();
  t("type: Enter gửi, dán có định dạng, ô ngày", x.sent[0] === "A\nB" && x.paste?.html === "<b>đậm</b>"
    && x.dob === "1995-10-29", x);
  await click("Mã ưu đãi", "textbox");
  r = await tool("key", { key: "ctrl+a ctrl+c" });
  await click("Dán mã vào đây", "textbox");
  await tool("key", { key: "ctrl+v" });
  // Cả hai bên cùng chép thì chung một bộ nhớ tạm của máy, nhưng ở đây hai bên chép cùng một mã.
  t("key: chép, dán", /MA-GIAM-2026/.test(r.content) && (await st()).pasted === "MA-GIAM-2026", r);
  await tool("type", { ref: await ref("Ô 1", "textbox"), text: "a" });
  await tool("key", { key: "Tab" });
  t("key: Tab sang ô kế", (await st()).focus.at(-1) === "f2");

  // Chọn
  await tool("select", { ref: await ref("Tỉnh / thành", "combobox"), value: "Đà Nẵng" });
  await tool("select", { ref: await ref("Nhận bản tin", "checkbox"), value: "true" });
  await tool("select", { ref: await ref("Tiết kiệm", "radio"), value: "true" });
  await tool("select", { ref: await ref("Giờ hẹn", "textbox"), value: "2:30 PM" });
  x = await st();
  t("select: danh sách, đánh dấu, giờ", x.city === "dn" && x.chk && x.ship === "eco" && x.appt === "14:30", x);
  r = await tool("select", { ref: await ref("Tỉnh / thành", "combobox"), value: "Huế" });
  t("select: không có thì nói các lựa chọn", r.is_error && /Hà Nội/.test(r.content), r);

  // Chuột
  await click("Chọn ngân hàng", "button");
  await click("Techcombank", "option");
  await click("Bấm đúp để sửa", "", { double: true });
  await click("Chuột phải vào đây", "", { button: "right" });
  await click("Xóa mục này", "menuitem");
  await click("Giữ Shift khi bấm", "", { modifiers: "shift" });
  x = await st();
  t("click: đơn, đúp, phải, giữ Shift", x.bank === "tcb" && x.dbl === 1 && x.ctxDel && x.shift, x);
  await tool("hover", { ref: await ref("Tài khoản") });
  await click("Cài đặt nâng cao", "link");
  t("hover: mở menu rồi bấm mục", (await st()).adv === true);
  await tool("scroll", { ref: await ref("Bảng vẽ") });
  r = await tool("screenshot");
  const dot = r.image ? await redDot(r.image) : null;
  if (dot) await tool("click", dot);
  x = (await st()).pad;
  t("screenshot: bấm theo ảnh trúng chấm đỏ", !!x && Math.abs(x.x - 180) <= 3 && Math.abs(x.y - 80) <= 3, { dot, x });
  await tool("drag", { from_ref: await ref("Thẻ công việc"), to_ref: await ref("Thả vào đây") });
  const knob = await ref("Nút kéo");
  await tool("scroll", { ref: knob });
  const [kx, ky, w] = await c.js(`(() => { const k = document.getElementById("knob").getBoundingClientRect(),
    r = document.getElementById("track").getBoundingClientRect();
    return [k.x + k.width / 2, k.y + k.height / 2, r.width]; })()`);
  await tool("drag", { x: kx, y: ky, to_x: kx - 12 + w * 0.5, to_y: ky });
  x = await st();
  t("drag: theo ref, theo tọa độ", x.drop === "the-cong-viec" && Math.abs(x.knob - 50) <= 4, [x.drop, x.knob]);

  // Cuộn
  const y0 = await c.js("Math.round(scrollY)");
  await tool("scroll", { dy: 500 });
  const y1 = await c.js("Math.round(scrollY)");
  await tool("scroll", { ref: await ref("Mục 1"), dy: 300 });
  t("scroll: trang, khung cuộn riêng", y1 > y0 + 200
    && (await c.js("document.getElementById('list').scrollTop")) > 100, [y0, y1]);

  // Tệp
  await tool("upload", { ref: await ref("Ảnh đại diện"), file: "ho-so.txt" });
  await tool("upload", { ref: await ref("Kéo tệp vào đây"), file: "ho-so.txt" });
  r = await click("Chọn tệp CV", "button");
  await tool("upload", { path: path.resolve("package.json") });
  x = await st();
  const size = `ho-so.txt:${CV.data.length}`;
  t("upload: ô chọn tệp, vùng thả, hộp chọn tệp", x.files[0] === size && x.dropped[0] === size
    && /hộp chọn tệp/.test(r.content) && /^package\.json:/.test(x.cv[0]), [x.files, x.dropped, x.cv]);

  // Hộp thoại, chờ
  r = await click("Thông báo", "button");
  x = await click("Nhập mã", "button");
  t("dialog: tự bấm OK và kể lại", /Đã lưu thay đổi.*OK/.test(r.content) && /Nhập mã OTP/.test(x.content)
    && (await st()).dialogs.prompt === "000000", [r.content, x.content]);
  t("dialog: không có gì đang mở", !(await tool("dialog", { accept: true })).is_error);
  await click("Tải dữ liệu", "button");
  r = await tool("wait", { text: "Đã tải xong 42 mục" });
  t("wait: chờ chữ", !r.is_error && (await st()).loaded, r);
  r = await tool("wait", { selector: "#khong-co", timeout: 600 });
  t("wait: hết giờ thì nói", /Hết thời gian chờ/.test(r.content), r);

  // Khung con, shadow DOM
  await tool("type", { ref: await ref("Mã giảm giá", "textbox"), text: "SALE50" });
  await click("Áp dụng", "button");
  await tool("type", { ref: await ref("Số điện thoại", "textbox"), text: "0912" });
  await click("Gửi mã", "button");
  t("frame: cùng nguồn, shadow DOM", (await c.js("window.__ev")).includes("apply:SALE50")
    && (await st()).card === "0912", await c.js("window.__ev"));
  const mail = await ref("Email nhận tin", "textbox");
  await tool("type", { ref: mail, text: "a@vd.vn" });
  await tool("select", { ref: await ref("Tần suất", "combobox"), value: "Hằng tuần" });
  await click("Đăng ký", "button");
  x = await st();
  t("frame: khác nguồn", mail >= 100_000 && x.sub === "a@vd.vn" && x.freq === "w", [mail, x.sub, x.freq]);

  // Cả lô
  r = await tool("batch", { actions: [
    { action: "type", ref: await ref("Họ và tên", "textbox"), text: "Bình", clear: true },
    { action: "select", ref: await ref("Tỉnh / thành", "combobox"), value: "Hà Nội" },
    { action: "click", ref: await ref("Chế độ tối", "switch") }, { action: "text" }] });
  x = await st();
  t("batch: bốn bước một lần", /4\/4 thao tác/.test(r.content) && x.react === "Bình" && x.city === "hn" && x.sw, r);
  r = await tool("batch", { actions: [{ action: "click", ref: 99_999 }, { action: "navigate", url: "about:blank" }] });
  t("batch: dừng ở bước lỗi", /0\/2/.test(r.content) && (await st()).react === "Bình", r);

  // Quyền, console
  await click("Tìm cửa hàng gần tôi", "button");
  r = await tool("permission", { name: "geolocation", allow: true, latitude: 10.7769, longitude: 106.7009 });
  await click("Tìm cửa hàng gần tôi", "button");
  t("permission: vị trí", !!(await waitFor(async () => (await st()).geo?.lat === 10.7769, 5000)), r);
  await click("Gọi máy chủ", "button");
  r = await tool("console");
  t("console: log và mạng", /lab fetch 200/.test(r.content) && /browser-quiz/.test(r.content), r);

  // Tab, cửa sổ
  r = await click("Đăng nhập bằng Synchro ID", "button");
  x = await click("Cho phép", "button");
  t("tabs: cửa sổ bật lên rồi tự đóng", /"Đăng nhập"/.test(r.content) && /tự đóng/.test(x.content)
    && (await st()).login === "ok", [r.content, x.content]);
  r = await click("Mở trang khuyến mãi", "link");
  const list = await tool("tabs", { op: "list" });
  t("tabs: theo trang mở tab mới", /tab mới/.test(r.content) && /▶ \d+\. Khuyến mãi/.test(list.content), list);
  await tool("tabs", { op: "close" });
  r = await tool("tabs", { op: "new", url: `${me}/kho?ben=${s}` });
  t("tabs: mở địa chỉ không ghi http", new RegExp(`▶ \\d+\\. Kho tệp ${s}`).test(r.content), r);

  // Tải về
  await click(`Tải bảng ${s}`, "link");
  await waitFor(async () => /đã tải xong/.test((await tool("downloads", { op: "list" })).content), 5000);
  r = await tool("downloads", { op: "read", name: `${s}.csv` });
  t("downloads: bấm liên kết rồi đọc", !r.is_error && /Áo khoác/.test(r.content), r);
  r = await tool("navigate", { url: `http://${me}/tep/lan2-${s}.csv` });
  x = await tool("downloads", { op: "list" });
  t("downloads: mở thẳng địa chỉ tệp", !r.is_error && /tải/i.test(r.content)
    && x.content.includes(`lan2-${s}.csv`), r);
  const other = s === "web" ? "desktop" : "web";
  t("downloads: không lẫn tệp của bên kia", !x.content.includes(`${other}.csv`), x);
  const first = /(\d+)\. Phòng thử trình duyệt/.exec((await tool("tabs", { op: "list" })).content)?.[1];
  r = await tool("tabs", { op: "switch", id: first });
  t("tabs: chuyển về tab cũ", /▶ \d+\. Phòng thử/.test(r.content), r);

  // Biểu mẫu, lùi, tới, tải lại
  await tool("type", { ref: await ref("Tìm sản phẩm", "textbox"), text: "áo", submit: true });
  const at = async (url) => (await tool("navigate", { url })).content;
  x = [await at("back"), await at("forward"), await at("reload")];
  t("navigate: lùi, tới, tải lại", /Phòng thử/.test(x[0]) && /Kết quả tìm/.test(x[1]) && /Kết quả tìm/.test(x[2]), x);
  await c.done();
  console.log(`  ${name}: ${[...seen].join(", ")}`);
}

const want = process.env.RUNS?.split(",");
const run = async (id, title, f) => {
  if (want && !want.includes(id)) return;
  const t0 = Date.now();
  console.log(title);
  await f();
  console.log(`  (${Math.round((Date.now() - t0) / 1000)} giây)`);
};
try {
  L = await openExtLab({ name: "extact", page, args: ["--window-size=1200,900"] });
  process.env.WS_AGENT_URL = L.SYN;
  ({ browsertools: B } = await loadTs(["browsertools"]));
  let n = 0;
  const pair = async (s) => {
    const code = `CODE${String(++n).padStart(4, "0")}`;
    L.codes[code] = s;
    await L.op({ op: "pair", code });
    await waitFor(() => L.links().includes(s));
  };
  await pair("web");
  await run("web", "1. Chỉ ghép Web", () => actions("Web", "web"));
  await run("borrow", "2. Desktop mượn kết nối Web, trang phóng 125%", () =>
    actions("Desktop mượn Web", "desktop", { zoom: 1.25 }));
  await L.op({ op: "unpair", slot: "web" });
  await pair("desktop");
  await run("desktop", "3. Chỉ ghép Desktop, trang thu 80%", () => actions("Desktop", "desktop", { zoom: 0.8 }));
  await pair("web");
  await run("both", "4. Ghép cả hai, hai bên làm cùng lúc: Web phóng 150%, Desktop thu 80%", () => Promise.all([
    actions("Web song song", "web", { zoom: 1.5 }), actions("Desktop song song", "desktop", { zoom: 0.8 })]));
} catch (e) { ok(false, "chạy hết bài", e.stack); }
finally {
  await L?.close();
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
