// Các thanh và khung ở khổ điện thoại 390px và 360px, cảm ứng (nút 44px), trên trang thật:
// - Thanh trên artifact: Đóng cùng hàng với tên, không nút nào đứng một mình một hàng, không gì vượt mép.
//   Hai phiên bản và khung xem tệp cũng vậy.
// - Máy tính bảng 768 và 820px (khung chỉ rộng khoảng 340px), nút cảm ứng và nút chuột, tiếng Việt và tiếng Anh, lúc
//   phản biện lỗi: như trên, và Toàn màn hình đứng cạnh Đóng.
// - Trang Kỹ năng: nút Thêm cùng hàng với bộ chọn.
// - Khung chi tiết thư viện: cuộn bên trong, tên và hàng nút đứng yên (cả ở máy tính).
// Cần server giả lập (npm run dev:mock). Chạy tay: BASE=http://localhost:3600 node tests/ui/look-narrow.mjs
import { freshUsage, login, openChrome, pinModel, sleep } from "../lib/cdp.mjs";

const BASE = process.env.BASE || "http://localhost:3200";
let pass = 0, fail = 0;
const seeded = [];
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
};
const { cookie, uid } = await login(BASE);
const t = await openChrome({ base: BASE, port: Number(process.env.CDP_PORT ?? 9764), name: "looknarrow", shots: process.env.SHOTS });
// Khung của từng phần tử đang thấy: tên, trái, trên, phải, dưới.
const boxes = (sel) => t.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => {
  const r = e.getBoundingClientRect(), n = e.getAttribute("aria-label") || e.textContent.trim() || e.className;
  return { n: String(n).slice(0, 30), l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width };
}).filter((b) => b.w > 0)`);
// Gom theo hàng: hai phần tử cùng hàng khi tâm của chúng lệch nhau không quá 12px.
const rows = (bs) => {
  const out = [];
  for (const b of [...bs].sort((x, y) => x.t + x.b - y.t - y.b)) {
    const c = (b.t + b.b) / 2, row = out.at(-1);
    if (row && Math.abs(row.c - c) <= 12) row.items.push(b); else out.push({ c, items: [b] });
  }
  return out.map((r) => r.items.map((b) => b.n));
};
const inside = (bs, w) => bs.every((b) => b.l >= 0 && b.r <= w + 0.5);
const size = async (w, h = 844, mobile = true) => { await t.size(w, h, mobile); await sleep(500); };
try {
  await t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: BASE });
  await t.size(390, 844, true);
  await t.P("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  freshUsage(uid);
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: pinModel(uid) });
  await t.P("Page.navigate", { url: BASE });
  await t.until(`!!document.querySelector(".composer textarea")`, 60000);
  await sleep(1500);

  console.log("Hàng nút của ô soạn tin và nút Ẩn danh ở trang chính");
  for (const w of [430, 390, 360]) {
    await size(w);
    const c = (await boxes(".hero .composer"))[0], btn = await boxes(".hero .comp-row button");
    const first = btn[0], last = btn.at(-1);
    ok(btn.length >= 4 && btn.every((b) => b.l >= c.l + 4 && b.r <= c.r - 4), `${w}px: mọi nút nằm trong ô soạn tin`,
      [c, btn]);
    ok(Math.abs(first.l - c.l - (c.r - last.r)) <= 2, `${w}px: hai đầu hàng cách mép ô bằng nhau`, [c, first, last]);
    ok(btn.every((b, i) => !i || b.l >= btn[i - 1].r - 0.5), `${w}px: không nút nào đè nút khác`, btn);
    // Tên model dài mới rút gọn; tên thường ("Claude Sonnet 5.5") từng cụt ở 390px chỉ vì thiếu một điểm ảnh.
    const name = await t.ev(`(() => { const e = document.querySelector(".hero .mp-t");
      return { text: e.textContent, cut: e.scrollWidth - e.clientWidth }; })()`);
    ok(w < 390 || name.text.length > 17 || name.cut <= 0, `${w}px: tên model hiện trọn`, name);
    await t.shot(`home-${w}`);
  }
  await size(390);
  // Đĩa nhìn thấy của nút đang bật: phần nền trong viền trong suốt, bằng viên Levitate 34px cạnh nó, không phải cả 44px.
  await t.ev(`document.querySelector(".topbar .wb-btn.ghost-btn").click()`);
  ok(await t.until(`!!document.querySelector(".topbar .wb-btn.ghost-btn.on")`, 5000), "bật Ẩn danh");
  await sleep(400);
  const disc = await t.ev(`(() => { const e = document.querySelector(".topbar .wb-btn.ghost-btn.on"),
    m = getComputedStyle(e); return { clip: m.backgroundClip, see: e.clientHeight, hit: e.offsetHeight,
    pill: document.querySelector(".topbar .code-btn")?.offsetHeight }; })()`);
  ok(disc.clip === "padding-box" && disc.see === 34 && disc.hit === 44, "nút Ẩn danh đang bật vẫn là đĩa 34px", disc);
  await t.shot("incog-390");
  await t.ev(`document.querySelector(".topbar .wb-btn.ghost-btn").click()`); await sleep(500);

  console.log("Thanh trên artifact");
  await t.ev(`document.querySelector(".composer textarea").focus()`);
  await t.type("Làm trang web cho quán cà phê"); await t.key("Enter", "Enter", 13);
  ok(await t.until(`!!document.querySelector(".art-card:not(.busy)")`, 60000), "model làm ra một artifact");
  await sleep(2000);
  if (!await t.ev(`!!document.querySelector(".art-panel")`)) await t.ev(`document.querySelector(".art-card").click()`);
  await t.until(`!!document.querySelector(".art-head .art-x")`, 15000); await sleep(1500);
  for (const w of [390, 360]) {
    await size(w);
    const btn = await boxes(".art-head button, .art-head a"), title = (await boxes(".art-head-t"))[0];
    const close = btn.find((b) => b.n === "Đóng"), rs = rows(btn.filter((b) => b.n !== "Đóng"));
    ok(close && title && close.t < title.b && close.b > title.t, `${w}px: Đóng cùng hàng với tên`, [close, title]);
    ok(close && close.r >= Math.max(...btn.map((b) => b.r)) - 1, `${w}px: Đóng ở góc phải`, close);
    ok(rows(btn).every((r) => r.length > 1), `${w}px: không nút nào đứng một mình một hàng`, rows(btn));
    ok(rs.length <= 2, `${w}px: không quá hai hàng nút`, rs);
    ok(inside(btn, w), `${w}px: mọi nút nằm trong màn hình`, btn);
    ok(title.w >= 60, `${w}px: tên còn đọc được`, title);
    await t.shot(`art-${w}`);
  }

  console.log("Khung xem tệp và artifact có hai phiên bản");
  // Đoạn chat mẫu: một artifact có bản sửa, một tệp Excel (tệp không cần có thật, chỉ đo thanh tiêu đề của khung).
  const page = (x) => ["<!doctype html><html><body>", `<h1>Thực đơn ${x}</h1>`,
    ...Array(40).fill("<p>Cà phê</p>"), "</body></html>"].join("\n");
  const open = `<artifact identifier="menu" type="text/html" title="Thực đơn mùa hè của quán">`;
  const art = (x) => [open, page(x), "</artifact>"].join("\n");
  const openChat = async (title, text, outs = []) => {
    const id = Date.now(), seed = { id, title, msgs: [{ role: "user", text: "Làm thực đơn", time: id },
      { role: "ai", done: true, time: id + 1, outs, text }] };
    seeded.push(String(id));
    await t.ev(`(() => { const k = "u:${uid}:chats", cur = JSON.parse(localStorage.getItem(k) || "[]");
      localStorage.setItem(k, JSON.stringify([${JSON.stringify(seed).replaceAll("</", "<\\/")}, ...cur])); })()`);
    await t.P("Page.navigate", { url: "about:blank" }); await sleep(200);
    await t.P("Page.navigate", { url: `${BASE}/?ln=${id}#c=${id}` });
    for (const c of [".art-card", ...(outs.length ? [".out-card"] : [])]) {
      await t.until(`!!document.querySelector(".ai-msg ${c}")`, 40000);
    }
    await sleep(1500);
  };
  const XLSX = { id: `ln${Date.now()}`, name: "thuc_don_mua_he_day_du_ca_do_uong.xlsx", size: 8123,
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  await size(390);
  await openChat("Mẫu thanh tiêu đề", ["Bản đầu:", art(1), "Bản sửa:", art(2), "Xong."].join("\n\n"), [XLSX]);
  await t.ev(`document.querySelector(".ai-msg .art-card").click()`);
  ok(await t.until(`document.querySelector(".art-ver")?.textContent.includes("2/2")`, 15000), "artifact mở ở bản 2/2");
  for (const w of [390, 360]) {
    await size(w);
    const btn = await boxes(".art-head button, .art-head a"), title = (await boxes(".art-head-t"))[0];
    const close = btn.find((b) => b.n === "Đóng");
    ok(close && title && close.t < title.b && close.b > title.t && close.r >= Math.max(...btn.map((b) => b.r)) - 1,
      `hai phiên bản, ${w}px: Đóng ở góc phải hàng tên`, [close, title]);
    ok(inside(btn, w) && rows(btn).length <= 3 && rows(btn).slice(1).every((r) => r.length > 1),
      `hai phiên bản, ${w}px: không quá ba hàng, hàng nút nào cũng đủ nút, không vượt mép`, rows(btn));
    await t.shot(`art2-${w}`);
  }
  await t.ev(`document.querySelector(".art-x").click()`); await sleep(600);
  await t.ev(`document.querySelector(".ai-msg .out-card button, .ai-msg button.out-card, .ai-msg .out-card").click()`);
  ok(await t.until(`!!document.querySelector(".fp .art-head .art-x")`, 15000), "bấm thẻ tệp thì khung xem tệp mở");
  await sleep(1000);
  for (const w of [390, 360]) {
    await size(w);
    const btn = await boxes(".fp .art-head button, .fp .art-head a"), title = (await boxes(".fp .art-head-t"))[0];
    ok(btn.length >= 2 && rows([...btn, title]).length === 1 && inside(btn, w),
      `khung xem tệp, ${w}px: tên, Tải về và Đóng trên một hàng`, rows([...btn, title]));
    await t.shot(`file-${w}`);
  }

  console.log("Máy tính bảng");
  const coarse = (on) => t.P("Emulation.setTouchEmulationEnabled", { enabled: on, maxTouchPoints: on ? 5 : 1 });
  // Mỗi khổ, nút cảm ứng rồi nút chuột: mọi nút trong màn hình, Toàn màn hình và Đóng ở góc phải hàng tên, không hàng
  // nào chỉ có một nút, không quá `max` hàng.
  const tablet = async (name, shot, max, scope = "") => {
    for (const w of [768, 820]) for (const touch of [true, false]) {
      await coarse(touch); await size(w, 1024, touch);
      const btn = await boxes(`${scope} .art-head button, ${scope} .art-head a, ${scope} .art-head .cr-pill`);
      const title = (await boxes(`${scope} .art-head-t`))[0], all = rows([...btn, { ...title, n: "tên" }]);
      const n = `${name}, ${w}px, nút ${touch ? "cảm ứng" : "chuột"}`;
      const named = btn.filter((b) => b.t < title.b && b.b > title.t).sort((a, b) => a.r - b.r);
      ok(/^(Toàn màn hình,Đóng|Full screen,Close)$/.test(named.slice(-2).map((b) => b.n).join())
        && named.at(-1).r >= Math.max(...btn.map((b) => b.r)) - 1,
      `${n}: Toàn màn hình và Đóng ở góc phải hàng tên`, all);
      ok(inside(btn, w) && all.length <= max && all.every((x) => x.length > 1) && title.w >= 60,
        `${n}: không quá ${max} hàng, không nút nào đứng một mình hay vượt mép, tên còn đọc được`, [all, title.w]);
      await t.shot(`tablet-${shot}-${w}-${touch ? "cham" : "chuot"}`);
    }
  };
  await tablet("khung xem tệp", "tep", 1, ".fp");
  await t.ev(`document.querySelector(".art-x").click()`); await sleep(600);
  await t.ev(`document.querySelector(".ai-msg .art-card").click()`);
  await t.until(`document.querySelector(".art-ver")?.textContent.includes("2/2")`, 15000); await sleep(800);
  await tablet("hai phiên bản", "hai", 3);
  for (const lang of ["vi", "en"]) {
    await t.ev(`localStorage.setItem("p:uilang", '"${lang}"')`);
    await openChat("Mẫu phản biện lỗi", ["Đây:", art(3), "Xong."].join("\n\n"));
    // Máy chủ phản biện trả lỗi: viên trạng thái dài nhất ("Phản biện lỗi, thử lại").
    await t.ev(`(() => { const f = window.fetch;
      window.fetch = (u, o) => (String(u).includes("/api/critic")
        ? Promise.resolve(new Response('{"error":"thử lỗi"}', { status: 500 })) : f(u, o)); })()`);
    await t.ev(`document.querySelector(".ai-msg .art-card").click()`);
    await t.until(`!!document.querySelector(".art-head .art-x")`, 15000); await sleep(1000);
    await t.ev(`document.querySelector(".art-acts [aria-label='Phản biện'],.art-acts [aria-label='Review']")?.click()`);
    ok(await t.until(`!!document.querySelector(".art-acts .cr-pill.err")`, 10000), `${lang}: phản biện đang báo lỗi`);
    await tablet(`phản biện lỗi, ${lang}`, `loi-${lang}`, 2);
  }
  await t.ev(`localStorage.setItem("p:uilang", '"vi"')`);
  await coarse(true); await size(390);
  await t.P("Page.reload"); await sleep(1500);

  console.log("Trang Kỹ năng");
  await t.ev(`location.hash = "#v=skills"`);
  await t.until(`!!document.querySelector(".hub-yours .pl-row2")`, 30000); await sleep(1500);
  for (const w of [390, 360]) {
    await size(w);
    const top = await boxes(".pl-top > :not(.pl-search)");
    ok(top.length > 1 && rows(top).length === 1, `${w}px: nút Thêm cùng hàng với bộ chọn`, rows(top));
    ok(inside(top, w), `${w}px: hàng trên không vượt mép`, top);
    await t.shot(`skills-${w}`);
  }

  console.log("Khung chi tiết thư viện");
  await t.ev(`document.querySelector(".hub-yours .pl-row2").click()`);
  await t.until(`!!document.querySelector(".pl-modal .pl-body")`, 15000); await sleep(1500);
  for (const [w, h] of [[390, 844], [360, 640], [1280, 800]]) {
    await size(w, h, w < 500);
    const m = await t.ev(`(() => {
      const m = document.querySelector(".pl-modal"), i = m.querySelector(".pl-body");
      const at = () => [".pl-dh", ".modal-foot"].map((s) => Math.round(m.querySelector(s).getBoundingClientRect().top));
      const b = m.getBoundingClientRect(), before = at();
      i.scrollTop = 1e6;
      const last = [...i.querySelectorAll(".pl-list > *")].at(-1).getBoundingClientRect();
      const r = { over: m.scrollHeight - m.clientHeight, moved: i.scrollTop, body: i.clientHeight, before, after: at(),
        lastSeen: last.bottom <= i.getBoundingClientRect().bottom + 1 && last.height > 0,
        fits: b.top >= 0 && b.bottom <= innerHeight, wide: i.scrollWidth - i.clientWidth };
      i.scrollTop = 0;
      return r;
    })()`);
    ok(m.over <= 1 && m.fits, `${w}x${h}: nội dung không dài hơn khung, khung nằm trong màn hình`, m);
    ok(m.moved > 0 && m.body >= 200 && m.lastSeen, `${w}x${h}: phần giữa cuộn được tới kỹ năng cuối`, m);
    ok(m.before.join() === m.after.join(), `${w}x${h}: tên và hàng nút đứng yên khi cuộn`, m);
    ok(m.wide <= 0, `${w}x${h}: không có thanh cuộn ngang`, m);
    await t.shot(`library-${w}`);
  }
} finally {
  t.close();
  // Xóa đoạn chat mẫu khỏi máy chủ giả lập để các bài sau không thấy nó.
  if (seeded.length) await fetch(BASE + "/api/chats", { method: "PUT",
    headers: { cookie, origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({ items: seeded.map((id) => ({ kind: "chat", id, upd: Date.now(), deleted: true })) }) })
    .then((r) => r.ok || console.log(`  (chưa xóa được đoạn chat mẫu: ${r.status})`));
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
