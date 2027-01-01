// Những chỗ từng tràn hay đè nhau ở màn hẹp và màn thấp, đo trên app thật (Chrome ẩn, npm run dev:mock):
// - hộp chi tiết thư viện skill: mọi nút trong màn, tới được skill cuối cùng (390×844, 1440×700);
// - trang Bộ não khi có đoạn chat chưa học được: thanh trên không có hai thứ đè nhau;
// - trang điều khoản, trang chia sẻ: logo và nút ngôn ngữ cùng một hàng;
// - bảng trong câu trả lời: nút chép / tải nằm trên bảng, không lấy mất bề ngang;
// - Cài đặt → Bộ não: mục Ký ức không bị đẩy xuống khi số liệu về; icon mục đang chọn cùng màu với chữ;
// - trang Tải ứng dụng bằng tiếng Anh: không có lỗi hydrate, chữ là tiếng Anh.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/narrow-pages.mjs   (SHOTS=<thư mục>: nơi giữ ảnh)
import os from "node:os";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { adminClient, tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? `${os.tmpdir()}/synchro-ui/narrow-pages`;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const admin = await adminClient(B);
const u = await tempUser(B, "narrowpages", { fullPerms: true, verified: true });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9766), name: "narrow-pages", shots: SHOTS });
const must = async (expr, ms, what) => { if (!(await t.until(expr, ms))) throw new Error("chờ mãi: " + what); };
const as = (cookie) => t.P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
const go = async (p) => {
  await t.P("Page.navigate", { url: "about:blank" });
  await t.P("Page.navigate", { url: B + p });
};
// Hai phần tử đang hiện trong khung mà chồng lên nhau (không tính phần tử lồng nhau).
const OVERLAP = (sel) => `(() => {
  const l = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.checkVisibility({ opacityProperty: true })
    && e.getBoundingClientRect().width > 1).map((e) => ({ e, b: e.getBoundingClientRect() }));
  const out = [];
  for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length; k++) {
    const a = l[i], c = l[k];
    if (a.e.contains(c.e) || c.e.contains(a.e)) continue;
    const w = Math.min(a.b.right, c.b.right) - Math.max(a.b.left, c.b.left);
    const h = Math.min(a.b.bottom, c.b.bottom) - Math.max(a.b.top, c.b.top);
    if (w > 1 && h > 1) out.push([a.e, c.e].map((e) => (e.getAttribute("aria-label") || e.textContent).slice(0, 24)));
  }
  return { n: l.length, out };
})()`;

try {
  await t.P("Network.enable");
  await as(admin.cookie());

  console.log("1. Hộp chi tiết thư viện skill");
  for (const [w, h] of [[390, 844], [1440, 700]]) {
    await t.size(w, h, w < 500);
    await go("/#v=skills");
    await must(`!!document.querySelector(".pl-row2-h .art-tile-open")`, 60000, "Kho kỹ năng");
    await t.ev(`[...document.querySelectorAll(".pl-row2-h .art-tile-open")]
      .find((b) => /Design Studio/.test(b.textContent)).click()`);
    await must(`document.querySelectorAll(".pl-modal .pl-sk").length > 3`, 30000, "danh sách skill");
    await sleep(500);
    const r = await t.ev(`(() => { const m = document.querySelector(".pl-modal"), f = m.getBoundingClientRect();
      const inside = [...m.querySelectorAll(".modal-foot .btn")].map((b) => b.getBoundingClientRect())
        .every((b) => b.top >= 0 && b.bottom <= innerHeight && b.left >= f.left && b.right <= f.right);
      const last = [...m.querySelectorAll(".pl-sk")].at(-1); last.scrollIntoView({ block: "nearest" });
      const b = last.getBoundingClientRect(), foot = m.querySelector(".modal-foot").getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { inside, reach: last.contains(top), above: b.bottom <= foot.top + 1, box: [f.top, f.bottom].map(Math.round) }; })()`);
    ok(r.inside, `${w}×${h}: mọi nút ở chân hộp nằm trong màn`, r);
    ok(r.reach && r.above, `${w}×${h}: cuộn tới được skill cuối, không bị hàng nút che`, r);
    ok(r.box[0] >= 0 && r.box[1] <= h, `${w}×${h}: hộp nằm trọn trong màn`, r);
    await t.shot(`thu-vien-${w}`);
    await t.key("Escape", "Escape", 27);
    ok(await t.until(`!document.querySelector(".pl-modal")`, 3000), `${w}×${h}: Esc đóng hộp`);
  }

  console.log("2. Bộ não có đoạn chat chưa học được");
  // Máy chủ giả lập không có lượt học hỏng: đổi đúng con số đó trong câu trả lời thật.
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch;
    window.fetch = async (a, o) => { const r = await f(a, o);
      if (!/\\/api\\/brain(\\?|$)/.test(String(a?.url ?? a)) || (o?.method ?? "GET") !== "GET") return r;
      const j = await r.clone().json().catch(() => null);
      if (!j?.stats) return r;
      j.stats.failed = 2; j.stats.learnError = "Gói đã hết hạn mức";
      return new Response(JSON.stringify(j), { status: r.status, headers: { "content-type": "application/json" } }); }; })()` });
  for (const w of [390, 430, 768, 862, 900, 1100, 1440]) {
    await t.size(w, 844, w < 500);
    await go("/#v=brain");
    await must(`!!document.querySelector(".bw-failed")`, 60000, "lời báo");
    await sleep(700);
    const r = await t.ev(OVERLAP(".bw-top button, .bw-top .bw-find, .bw-top .bw-failed, .bw-top .bw-status, .bw-brand"));
    ok(r.n > 5 && !r.out.length, `${w}px: thanh trên không đè nhau`, r);
    await t.ev(`[...document.querySelectorAll(".bw-views [role=tab]")].at(-1).click(); 1`);
    await must(`!!document.querySelector(".bw-count")`, 20000, "đồ thị");
    await sleep(500);
    const g = await t.ev(OVERLAP(".bw-graph .bn-zoom button, .bw-count"));
    ok(g.n > 2 && !g.out.length, `${w}px: ô số liệu không đè nút phóng`, g);
    ok(await t.ev(`/2/.test(document.querySelector(".bw-failed").dataset.tip)`), `${w}px: gợi ý nói đủ số đoạn chat`);
    await t.shot(`bo-nao-${w}`);
  }

  console.log("3. Cài đặt");
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const l = window.__mem = [];
    const f = () => { const m = document.querySelector(".bn-mem"), p = document.querySelector(".bn>p.d");
      if (m && p) { const y = m.offsetTop - p.offsetTop;
        if (l.at(-1) !== y) l.push(y); }
      requestAnimationFrame(f); }; requestAnimationFrame(f); })()` });
  await t.size(1440, 900);
  await go("/#s=Brain");
  await must(`!!document.querySelector(".bn .bn-mem")`, 60000, "Cài đặt → Bộ não");
  await must(`!!document.querySelector(".bn-mini canvas")`, 30000, "đồ thị");
  await sleep(800);
  // Đo theo bố cục (offsetTop): hộp thoại phóng to dần lúc mở, đo trên màn thì khoảng cách nào cũng đổi vài px.
  const tops = await t.ev("window.__mem");
  ok(Math.max(...tops) - Math.min(...tops) <= 4, "mục Ký ức không bị đẩy xuống khi số liệu và đồ thị về", tops);
  for (const w of [390, 520, 900, 1041, 1440]) {
    await t.size(w, 900);
    await sleep(400);
    const cut = await t.ev(`[...document.querySelectorAll(".bn-stats>span")]
      .filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)`);
    ok(!cut.length, `${w}px: chữ của hàng số liệu nằm trọn trong ô`, cut);
  }
  const icons = await t.ev(`(async () => { const out = [];
    for (const b of document.querySelectorAll(".sy-settings .s-item")) {
      b.click(); await new Promise((ok) => setTimeout(ok, 350));
      const svg = b.querySelector("svg"), l = b.querySelector(".s-lbl");
      const off = () => b.classList.contains("on") && svg && l
        && getComputedStyle(svg).color !== getComputedStyle(l).color;
      // Màu đổi dần; máy bận thì hiệu ứng kéo dài hơn 350 ms, nên chờ tới khi đứng yên rồi mới so.
      for (let i = 0; i < 20 && off(); i++) await new Promise((ok) => setTimeout(ok, 150));
      if (off())
        out.push([l.textContent, getComputedStyle(svg).color, getComputedStyle(l).color]);
    } return out; })()`);
  ok(!icons.length, "mục đang chọn: icon cùng màu với chữ", icons);
  // Danh mục thu lại còn icon thì chỉ ô tìm của danh mục ẩn đi; ô tìm trong từng mục (người dùng, Kho kỹ năng) còn đó.
  for (const w of [768, 390]) for (const [tab, sel] of [["Administrator", ".sy-settings .adm-bar"],
    ["Skill Hub", ".cz-page .pl-top"]]) {
    await t.size(w, 900, w < 500);
    await go("/#s=" + encodeURIComponent(tab));
    await must(`!!document.querySelector("${sel} .s-search")`, 60000, tab);
    await sleep(500);
    const box = await t.ev(`(() => { const e = document.querySelector("${sel} .s-search"),
      r = e.getBoundingClientRect(); return { w: r.width, r: r.right, see: e.checkVisibility() }; })()`);
    ok(box.see && box.w >= 120 && box.r <= w, `${w}px: ${tab} còn ô tìm`, box);
    // Ô tìm hiện lại thì chật thêm: hai thẻ của Kho kỹ năng vẫn một dòng chữ, nút Thêm cùng hàng với ô
    // tìm hoặc với hai thẻ, không đứng lẻ.
    if (tab !== "Skill Hub") continue;
    const top = await t.ev(`(() => { const q = (s) => document.querySelector(".cz-page .pl-top " + s),
      y = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
      return { tabs: [...q(".pl-seg").children].map((b) => b.scrollHeight - b.clientHeight),
        add: Math.min(...[".pl-search", ".pl-seg"].map((x) => Math.abs(y(q(".pl-addw")) - y(q(x))))) }; })()`);
    ok(top.tabs.every((n) => n <= 0) && top.add <= 2, `${w}px: ${tab}, thẻ một dòng, Thêm không đứng lẻ`, top);
  }
  // Cột chữ ở điện thoại chỉ còn chừng 270px: chữ không bị nút ép thành cột một hai từ, không tràn khỏi thẻ.
  await t.size(390, 844, true);
  for (const [tab, sel, min] of [["Account", ".ins-auto-t", 180], ["Health", ".row .d.mono", 120],
    ["Health", ".adm-perm-row .d", 180]]) {
    await go("/#s=" + encodeURIComponent(tab));
    await must(`!!document.querySelector(".sy-settings ${sel}")`, 60000, tab);
    await sleep(500);
    const box = await t.ev(`(() => { const e = document.querySelector(".sy-settings ${sel}");
      return { w: Math.round(e.getBoundingClientRect().width), over: e.scrollWidth - e.clientWidth }; })()`);
    ok(box.w >= min && box.over <= 1, `390px: ${tab}, chữ đủ rộng và nằm trong thẻ`, box);
  }

  console.log("4. Trang công khai trên điện thoại");
  await t.size(390, 844, true);
  const row = async (what, logo) => {
    const r = await t.ev(`(() => { const m = (s) => { const b = document.querySelector(s).getBoundingClientRect();
      return Math.round((b.top + b.bottom) / 2); }; return [m(${JSON.stringify(logo)}), m(".auth-lang")]; })()`);
    ok(Math.abs(r[0] - r[1]) <= 3, `${what}: logo và nút ngôn ngữ cùng hàng`, r);
  };
  for (const p of ["/terms", "/privacy"]) {
    await go(p);
    await must(`!!document.querySelector(".legal .auth-lang")`, 60000, p);
    await sleep(500);
    await row(p, ".legal-brand");
    await t.shot(p.slice(1));
  }
  const sh = await u.api("POST", "/api/share", { conv: `np-${Date.now()}`, title: "Bản chia sẻ",
    msgs: [{ role: "user", text: "Tóm tắt" }, { role: "ai", text: "| Cột | Giá trị |\n|---|---|\n| A | 1 |" }] });
  await go("/share/" + sh.j.share.token);
  await must(`!!document.querySelector(".sh-page .md-tbl table")`, 60000, "trang chia sẻ");
  await sleep(600);
  await row("trang chia sẻ", ".sh-head .brand-lock");
  const tb = await t.ev(`(() => { const b = document.querySelector(".md-tbl-bar").getBoundingClientRect();
    const g = document.querySelector(".md-tbl table").getBoundingClientRect();
    return { bar: Math.round(b.bottom), table: Math.round(g.top), right: Math.round(b.right) }; })()`);
  ok(tb.bar <= tb.table + 1 && tb.right <= 390, "bảng: hai nút ở hàng riêng phía trên", tb);
  await t.shot("chia-se");

  console.log("5. Trang Tải ứng dụng bằng tiếng Anh");
  await t.size(1440, 900);
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source:
    `try{localStorage.setItem("p:uilang", '"en"')}catch(e){console.warn(e)}` });
  const errs = [];
  t.on("Runtime.exceptionThrown", (p) => errs.push((p.exceptionDetails.exception?.description ?? "").slice(0, 200)));
  t.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") errs.push(String(p.args[0]?.value).slice(0, 200)); });
  // Từ điển tiếng Anh về trước hay sau lúc React gắn vào trang tùy lượt: tải vài lần, có lần máy chậm.
  for (let i = 0; i < 6; i++) {
    await t.P("Emulation.setCPUThrottlingRate", { rate: i % 2 ? 6 : 1 });
    await go("/download");
    await must(`!!document.querySelector(".dl h1")`, 60000, "trang tải");
    await sleep(2500);
  }
  await t.P("Emulation.setCPUThrottlingRate", { rate: 1 });
  ok(!errs.length, "không có lỗi hydrate qua 6 lần tải", errs);
  const vi = await t.ev(`document.querySelector("#desktop .dl-copy").innerText`);
  ok(!/[ăâđêôơưạảấầậếềệốồộớờợụủứừựỉịọỏ]/i.test(vi), "phần tải cho máy tính là tiếng Anh", vi);
  await t.shot("tai-ung-dung-en");
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await t.shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
