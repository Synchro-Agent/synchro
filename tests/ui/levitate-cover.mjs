// Những thứ hay che nhau trong không gian Levitate (/code), trên giao diện thật với dev:mock: "Xem lại" khi chính tệp
// đó đang mở ở chế độ xem trước thì phải ra bản so sánh, thấy từ dòng đầu; điện thoại chạy lệnh không tự mở Terminal
// che câu trả lời (màn rộng vẫn tự mở); linh vật không đè lên thẻ "0/3 việc"; tên nhánh ở danh sách phiên không đè tên
// phiên hàng dưới. Mỗi mục đo ở bốn bề rộng, chụp cả nền sáng và tối.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 CDP_PORT=9476 node tests/ui/levitate-cover.mjs (mặc định cổng 3200).
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = path.resolve(process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-cover`);
const SIZES = [[1440, 900], [1024, 768], [768, 1024], [390, 844]];
// Người dùng tạm chưa đăng nhập gói nào: danh sách model có các dòng Claude của API mà kịch bản công cụ cần. Tài khoản
// quản trị dùng chung có thể đang đăng nhập gói giả lập, khi đó các dòng ấy thuộc gói.
const me = await tempUser(B, "levitate-cover", { verified: true });
const { cookie, uid } = me;
const api = (method, p, body) => fetch(B + p, { method,
  headers: { "content-type": "application/json", origin: B, cookie },
  body: body === undefined ? undefined : JSON.stringify(body) });
const { prefs } = await (await api("GET", "/api/code/prefs")).json();
await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9376), name: "levitate-cover",
  shots: SHOTS });
const { P, ev } = t;
// Tài khoản thử dùng chung với các bài khác: linh vật phải nói rõ là bật, không trông vào bài chạy trước để lại gì.
const WORLD = JSON.stringify({ mascot: "quad-minis", features: { mascot: true } });
await P("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.origin === ${JSON.stringify(new URL(B).origin)})
  localStorage.setItem("u:${uid}:codePrism", ${JSON.stringify(WORLD)});` });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const until = async (expr, ms, what) => { if (!(await t.until(expr, ms))) throw new Error("timeout: " + what); };
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const click = async (expr, what) => {
  await until(`!!${expr}`, 15000, what);
  const [x, y] = await ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "nearest" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y); await sleep(250);
};
const seen = (id) => ev(`!!${tid(id)}?.offsetWidth`);
// Màn hẹp thì các nút khung nằm trong menu ••• ở đầu khung.
const pane = async (id, item) => {
  if (await seen(id)) { await click(tid(id), id); return; }
  await click(tid("cs-head-more"), "menu •••"); await click(tid(item), item);
};
const LAST = `[...document.querySelectorAll(".cs-turn")].at(-1)`;
const send = async (steps) => {
  await click(tid("cs-editor"), "ô soạn");
  await t.type(`Làm theo các bước #seq=${JSON.stringify(steps)}`); await sleep(300);
  const n = await ev(`document.querySelectorAll(".cs-turn").length`);
  await t.key("Enter", "Enter", 13);
  await until(`document.querySelectorAll(".cs-turn").length > ${n} && !!${tid("input-cancel-button")}`, 30000,
    "lượt bắt đầu");
};
const idle = () => until(`!${tid("input-cancel-button")} && !!${tid("send-button")}`, 90000, "lượt xong");
const open = async (hash = "") => {
  await P("Page.navigate", { url: "about:blank" });
  await P("Page.navigate", { url: B + "/code" + hash });
  await until(`!!${tid("cs-editor")} && !document.querySelector(".cs-cover")`, 60000, "Levitate");
  await sleep(2500);
};
/** Làm một việc ở cả bốn bề rộng; hỏng ở một cỡ thì ghi lại rồi đo tiếp cỡ sau. */
const eachSize = async (name, hash, f, before) => {
  for (const [w, h] of SIZES) {
    try { await t.size(w, h); await before?.(); await open(hash); await f(w); }
    catch (e) { ok(false, `${w}px: ${name}`, e.message); await t.shot(`loi-${name}-${w}`); }
  }
};
const both = async (name) => {
  for (const th of ["light", "dark"]) { await t.theme(th); await sleep(700); await t.shot(`${name}-${th}`); }
  await t.theme("light"); await sleep(300);
};
const HTML = "<!doctype html>\n<html lang=\"vi\">\n<body>\n<h1>Bến Nắng</h1>\n<p>Mở cửa 7:00</p>\n</body>\n</html>\n";
const PLAN = [
  { content: "Tạo trang giới thiệu có thực đơn, giờ mở cửa và bản đồ đường đi tới quán", status: "in_progress" },
  { content: "Đổi màu", status: "pending" }, { content: "Đóng gói", status: "pending" }];

try {
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await open(); await t.theme("light");
  await click(tid("cs-mode-trigger"), "nút chế độ"); await click(tid("cs-mode-code"), "chế độ Code");

  // Kịch bản công cụ (#seq) chỉ có ở API Anthropic giả lập: chọn hẳn một model Claude thay cho Tự động.
  await click(tid("model-selector-trigger"), "bộ chọn model");
  await click(`document.querySelector('[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]')`,
    "model Claude");
  for (let i = 0; i < 2; i++) { await t.key("Escape", "Escape", 27); await sleep(200); }

  console.log("— màn rộng: chạy lệnh thì khung Terminal tự mở");
  await send([{ tool: "write_file", args: { path: "index.html", content: HTML } },
    { tool: "bash", args: { command: "echo da-chay-lenh", description: "In một dòng" } }]);
  await idle();
  ok(await seen("bottom-terminal-panel"), "1440px: Terminal tự mở khi agent chạy lệnh");
  const sid = await ev(`location.hash.slice(3)`);

  console.log("— Xem lại khi tệp đang mở ở chế độ xem trước");
  const BAR = `[...document.querySelectorAll(".ag-omni-aux-bar")].find((e) => e.getClientRects().length)`;
  const ROW = `[...document.querySelectorAll(".fp-row")].find((e) => /index\\.html/.test(e.textContent))`;
  const diff = () => ev(`(() => {
    const p = document.querySelector(".fp-diff"), one = p?.firstElementChild;
    if (!one?.getClientRects().length) return { diff: false };
    const r = one.getBoundingClientRect(), h = document.elementFromPoint(r.x + 20, r.y + r.height / 2);
    return { diff: true, first: one.textContent, top: p.contains(h), over: !!${BAR} }; })()`);
  await eachSize("xem-lai", "#s=" + sid, async (w) => {
    await pane("cs-pane-files", "cs-head-files"); await sleep(600);
    await click(ROW, "index.html trong cây tệp");
    await until(`!!${BAR}`, 20000, "trang xem trước của tệp"); await sleep(1500);
    await t.shot(`xem-lai-${w}-truoc`);
    // Khung phủ kín hội thoại thì đóng khung mới bấm được thẻ tệp đã đổi, như người dùng làm.
    if (await ev(`!!document.querySelector(".cs-work[data-over]")`)) await click(tid("cs-pane-close"), "đóng khung");
    await click(`${LAST}.querySelector(".cs-changed-v")`, "Xem lại");
    // Bản so sánh đọc từ git của phiên: máy bận thì vài giây mới về, nên chờ nó thay vì đếm giây.
    await t.until(`!!document.querySelector(".fp-diff")?.firstElementChild?.getClientRects().length`, 20000);
    await sleep(300);
    const d = await diff();
    ok(d.diff && d.top && !d.over && d.first.startsWith("diff --git"), `${w}px: Xem lại ra ngay bản so sánh`, d);
    await both(`xem-lai-${w}`);
    await click(`document.querySelector('[data-testid="cs-pane-tab-doc"]:not([aria-selected="true"])')`,
      "thẻ index.html");
    ok(await t.until(`!!${BAR}`, 10000), `${w}px: về thẻ của tệp thì trang xem trước trở lại`);
  });

  console.log("— thẻ danh sách việc và linh vật; điện thoại không tự mở khung");
  await eachSize("viec", "#s=" + sid, async (w) => {
    const fills = await ev(`!!document.querySelector(".cs-work[data-over]")`);
    await send([{ tool: "update_plan", args: { items: PLAN } },
      { tool: "write_file", args: { path: "gio.txt", content: String(w) } },
      { tool: "bash", args: { command: `echo lenh-${w} && sleep 7`, description: "Đóng gói" } }]);
    await until(`!!${tid("step-plan-chip")}?.offsetWidth`, 20000, "thẻ danh sách việc");
    // Linh vật đi lại trên mép ô soạn: nhìn nhiều lần trong lúc lượt chạy.
    let looks = 0, hit = 0, auto = false, mascots = 0;
    for (let i = 0; i < 20 && await ev(`!!${tid("input-cancel-button")}`); i++) {
      const s = await ev(`(() => {
        const c = ${tid("step-plan-chip")}, a = c?.getBoundingClientRect(); if (!a?.width) return null;
        const m = [...document.querySelectorAll('canvas[class*="mascot"],canvas[class*="crab"]')]
          .map((e) => e.getBoundingClientRect()).filter((b) => b.width);
        return { n: m.length, hit: m.some((b) => b.left < a.right && b.right > a.left && b.top < a.bottom - 1
          && b.bottom > a.top + 1), pane: !!${tid("cs-pane")} }; })()`);
      if (s) { looks++; mascots = Math.max(mascots, s.n); if (s.hit) hit++; auto ||= s.pane; }
      if (i === 8) await t.shot(`viec-${w}-light`);
      if (i === 9) { await t.theme("dark"); await sleep(700); await t.shot(`viec-${w}-dark`); await t.theme("light"); }
      await sleep(250);
    }
    ok(looks > 5 && mascots > 0 && !hit, `${w}px: linh vật không đè thẻ danh sách việc`, { looks, mascots, hit });
    await idle(); await sleep(600);
    // Cụm số đo đứng giữa, dài ngắn theo số liệu của lượt: tên model có logo luôn đọc trọn; chữ của nút quyền (thử nhãn
    // dài hơn, chiếm thêm chừng 80px) không bao giờ bị cắt dở, và chỉ ẩn khi thanh thật sự không còn chỗ cho nó.
    const f = await ev(`(async () => {
      const bar = document.querySelector(".agy-composer-footer"), n = bar.querySelector(".cs-mtrig-n");
      const p = ${tid("permissions-selector-trigger")}.querySelector(".cs-chip-t"), k = p.firstChild, was = k.data;
      k.data = "Hỏi trước"; await new Promise((r) => setTimeout(r, 400));
      const cut = (e) => e.offsetWidth ? e.scrollWidth - e.clientWidth : "ẩn";
      const r = { w: bar.clientWidth, meters: !!document.querySelector("#ag-prism-pulse-bar")?.offsetWidth,
        name: cut(n), perm: cut(p), free: Math.round(bar.querySelector(".cs-foot-l").getBoundingClientRect().right
          - bar.querySelector(".cs-mtrig").getBoundingClientRect().right) };
      k.data = was; return r; })()`);
    const perm = f.perm <= 0 || (f.perm === "ẩn" && f.free < 80);
    if (f.w > 540) ok(f.meters && f.name <= 0 && perm, `${w}px: tên model và chữ của nút quyền đọc trọn`, f);
    if (!fills) {
      ok(await seen("bottom-terminal-panel"), `${w}px: còn chỗ cạnh hội thoại thì Terminal tự mở`);
      return;
    }
    ok(!auto && !(await ev(`!!${tid("cs-pane")}`)), `${w}px: chạy lệnh không tự mở khung che câu trả lời`);
    await both(`lenh-${w}`);
    await pane("toggle-aux-sidebar", "cs-head-terminal");
    ok(await t.until(`(${tid("bottom-terminal-panel")}?.querySelector(".xterm-rows")?.textContent ?? "")
      .includes("lenh-${w}")`, 15000), `${w}px: mở Terminal thì thấy nhật ký của lệnh vừa chạy`);
    await t.shot(`lenh-${w}-terminal`);
  });

  console.log("— danh sách phiên có tên nhánh");
  // Đặt lại trước mỗi cỡ: trang vừa mở đồng bộ danh sách với máy chủ, phiên mẫu không có ở đó có thể đã bị bỏ.
  const branches = () => ev(`(() => { const k = "u:${uid}:p:codeList", l = JSON.parse(localStorage.getItem(k) ?? "[]");
    const at = Date.now(), mine = ["main", "thu/nhanh-moi", "main", ""].map((branch, i) => ({ id: at - i - 1,
      title: "Phiên có nhánh " + (i + 1), upd: at - i, branch }));
    localStorage.setItem(k, JSON.stringify([...mine, ...l])); return 1; })()`);
  await eachSize("nhanh", "", async (w) => {
    if (await seen("cs-open-side")) { await click(tid("cs-open-side"), "mở thanh bên"); await sleep(500); }
    const rows = await ev(`[...document.querySelectorAll(".cs-row")].filter((e) => e.offsetWidth).map((e) => {
      const b = e.querySelector(".cs-row-b")?.getBoundingClientRect(), n = e.querySelector(".cs-row-t")
        .getBoundingClientRect(), r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, t: n.top, end: (b ?? n).bottom, b: !!b }; })`);
    const bad = rows.filter((r, i) => r.end > r.bottom + 0.5 || (rows[i + 1] && r.end > rows[i + 1].t));
    ok(rows.filter((r) => r.b).length >= 3 && !bad.length, `${w}px: tên nhánh nằm gọn trong hàng của nó`, bad);
    await both(`nhanh-${w}`);
  }, branches);
} catch (e) {
  fail++; console.log("  ✗ dừng giữa chừng:", e.message);
  await t.shot("err").catch((x) => console.log("không chụp được:", x.message));
} finally {
  await ev(`localStorage.removeItem("u:${uid}:codePrism")`).catch((e) => console.log("không dọn cấu hình:", e.message));
  await api("PATCH", "/api/code/prefs",
    { allowBypass: prefs?.allowBypass ?? false, permMode: prefs?.permMode ?? "auto" });
  t.close();
  await me.remove();
}
console.log(`\n${pass} đạt, ${fail} hỏng. Ảnh: ${SHOTS}`);
process.exit(fail ? 1 : 0);
