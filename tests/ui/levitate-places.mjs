// Các mục của Synchro mở ngay trong Levitate, trên giao diện thật với dữ liệu trong bộ nhớ (tests/lib/levspace.mjs):
// - Thanh bên có bốn mục; mở mục nào thì thanh bên còn đó, địa chỉ đổi, nút Lùi, Esc và × đều về đúng phiên.
// - Mỗi mục là chính trang của Synchro, có dữ liệu, chữ và màu của Levitate, không có gì lọt sang phần còn lại.
// - Dự án: tạo, sửa, gắn cho phiên đang mở, mở phiên mới trong dự án, xóa; máy chủ giữ đúng bản đã sửa.
// - Artifact: "Mở trong Levitate" chép thành tệp của phiên, không đè tệp trùng tên, rồi mở Xem trước.
// Chạy tay: node tests/ui/levitate-places.mjs   SHOTS=<thư mục>: giữ ảnh.
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const L = await openSpace({ port: 9647, name: "levplaces" });
const { t, ev, until, ok, click, m, tid, has, text, btn, got } = L;
const hash = () => ev("location.hash");
const esc = () => t.key("Escape", "Escape", 27).then(() => sleep(120));
const at = () => ev(`${tid("cs-place-view")}?.dataset.place ?? null`);
const open = async (k) => {
  await click(tid(`cs-place-${k}`));
  await until(`${tid("cs-place-view")}?.dataset.place === "${k}"`);
};
// Mã của mục tải khi mở lần đầu: máy đang bận thì mất vài giây.
const shown = (re, ms = 30000) => until(`${re}.test(${tid("cs-place-view")}?.innerText ?? "")`, ms);
const chip = () => text(tid("cs-proj-chip"));
const outside = () => ev(`(() => { const pick = (s) => { const e = document.querySelector(s); if (!e) return s;
  const c = getComputedStyle(e); return [s, c.color, c.backgroundColor, c.fontFamily.slice(0, 40), c.fontSize,
    c.fontWeight,
    c.padding, c.borderRadius, c.lineHeight].join("|"); };
  return ["body", ".cs-side", ".cs-new", ".cs-foot-btn", ".cs-composer .surface-composer-card",
    "[data-testid=cs-editor]", ".cs-send", ".cs-chip",
    ".cs-head", ".cs-icon"].map(pick); })()`);

console.log("Thanh bên và địa chỉ");
{
  // Nền và chữ của trang chuyển màu trong 0,3 giây lúc vào: lấy mốc khi đã yên.
  await sleep(600);
  const before = await outside();
  ok(await ev(`[...document.querySelectorAll('.cs-nav .cs-nav-i')].map((b) => b.innerText.trim()).join()`)
    === "Skill và công cụ,Brain,Dự án,Artifacts", "bốn mục, đúng thứ tự, không có Autopilot");
  await open("connectors");
  ok(await shown("/Lịch nhóm/"), "Connectors hiện danh sách thật");
  ok(await hash() === "#p=connectors", "địa chỉ của mục", await hash());
  ok(await ev(`${tid("cs-place-connectors")}.getAttribute("aria-current") === "page"`), "mục đang mở được đánh dấu");
  ok(await ev(`(() => { const s = document.querySelector(".cs-side").getBoundingClientRect(),
    p = ${tid("cs-place-view")}.getBoundingClientRect(); return s.width > 200 && p.left >= s.right - 2
      && p.right >= innerWidth - 2; })()`), "thanh bên còn nguyên, mục lấp phần còn lại");
  ok(await ev(`getComputedStyle(document.querySelector(".cs-work")).visibility === "hidden"
    && document.activeElement === ${tid("cs-place-view")}`), "hội thoại bên dưới ẩn khỏi trình đọc màn hình, tiêu điểm vào mục");
  await click(btn("Kho kỹ năng"));
  ok(await until(`location.hash === "#p=skills"`) && await shown("/Độ bền|viet-test/"), "thẻ Kho kỹ năng cùng khung",
    await text(tid("cs-place-view")));
  await open("brain");
  ok(await shown("/Quy ước đặt tên/"), "Brain hiện ghi chú", await text(tid("cs-place-view")));
  const head = await ev(`(() => { const c = getComputedStyle(${tid("cs-place-view")}.querySelector(".bn-title"));
    return [parseFloat(c.fontSize), +c.fontWeight]; })()`);
  ok(head[0] > 22 && head[1] <= 450, "tiêu đề ghi chú đúng cỡ của trang Bộ não, nét mảnh", head);
  ok(await ev(`document.querySelectorAll(".cs-place-h").length === 0 && !!${tid("cs-place-close")}
    && ${tid("cs-place-close")}.getBoundingClientRect().top < 44`), "Brain chỉ có một thanh trên, nút đóng nằm trong đó");
  await ev("history.back()");
  ok(await until(`${tid("cs-place-view")}?.dataset.place === "skills"`), "Lùi về mục trước", await at());
  await esc();
  ok(await at() === null && await hash() === "", "Esc về phiên, địa chỉ trở lại", [await at(), await hash()]);
  const after = await outside();
  ok(JSON.stringify(before) === JSON.stringify(after), "CSS của các mục không đổi phần còn lại của Levitate",
    before.map((x, i) => (x === after[i] ? 0 : [x, after[i]])).filter(Boolean));
  await open("artifacts");
  await click(tid("cs-place-close"));
  ok(await at() === null && !(await ev("document.body.dataset.csPlace")), "nút × đóng và dọn dấu trên trang");
}

console.log("Chữ, màu và nét của Levitate");
for (const [v, w] of [["light", "obsidian"], ["dark", "obsidian"], ["light", "warm"], ["dark", "warm"]]) {
  await L.theme(v, w);
  await open("connectors"); await shown("/Lịch nhóm/");
  const s = await ev(`(() => { const p = ${tid("cs-place-view")}, g = (e, k) => getComputedStyle(e)[k];
    const lum = (c) => { const [r, g2, b] = c.match(/[\\d.]+/g).map(Number); return (r * 299 + g2 * 587 + b * 114) / 1000; };
    const card = p.querySelector(".cn-card, .ds-card, .conn-card, .card") ?? p;
    const heavy = [...p.querySelectorAll("*")].filter((e) => e.childNodes.length && [...e.childNodes]
      .some((n) => n.nodeType === 3 && n.data.trim()) && Number(g(e,
        "fontWeight")) > 600).map((e) => e.innerText.slice(0, 30));
    const pale = [...p.querySelectorAll("b, h2, h3, p, span, small, button")].filter((e) => e.offsetParent
      && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).filter((e) => { let b = e, bg;
        while (b && /rgba\\(.*, 0(\\.[0-4]\\d*)?\\)|transparent/.test(bg = g(b,
          "backgroundColor"))) b = b.parentElement;
        return !/color\\(|oklab|lab\\(/.test(bg + g(e, "color")) && Math.abs(lum(g(e, "color")) - lum(bg)) < 60; })
      .map((e) => e.innerText.slice(0, 30));
    return { font: g(p, "fontFamily") === g(document.querySelector(".cs-composer"), "fontFamily"),
      bg: g(p, "backgroundColor") === g(document.querySelector(".cs-mainbody"), "backgroundColor")
        || g(p, "backgroundColor") !== "rgba(0, 0, 0, 0)", heavy, pale, card: g(card, "backgroundColor") }; })()`);
  ok(s.font && s.bg && !s.heavy.length && !s.pale.length, `${v} ${w}: cùng phông, nền kín, chữ mảnh và đọc được`, s);
  for (const k of ["connectors", "skills", "brain", "projects", "artifacts"]) {
    await ev(`location.hash = "#p=${k}"`); await sleep(k === "brain" ? 1500 : 600);
    await t.shot(`${k}-${v}-${w}`);
  }
  await esc();
}
await L.theme("light");

console.log("Dự án");
{
  await open("projects");
  ok(await shown("/Hải Âu/"), "danh sách dự án của trang chat");
  await click(btn("Dự án mới"));
  ok(await until(`!!document.querySelector(".overlay input")`), "hộp thoại tạo dự án");
  await t.key("Escape", "Escape", 27);
  ok(await until(`!document.querySelector(".overlay")`) && await at() === "projects",
    "Esc đóng hộp thoại, không đóng luôn mục", [await at(), await ev(`document.querySelector(".overlay")?.className`)]);
  ok(await until(`!document.querySelector("[inert]:not(.gf-files)")`), "phần trang bên dưới được mở khóa lại",
    await ev(`[...document.querySelectorAll("[inert]:not(.gf-files)")].map((e) => e.className)`));
  await click(btn("Dự án mới")); await until(`!!document.querySelector(".overlay input")`);
  await click(`document.querySelector(".overlay input")`); await t.type("Quán mới");
  await click(`[...document.querySelectorAll(".overlay button")].find((b) => /Tạo/.test(b.innerText))`);
  ok(await until(`/^#p=projects\\/\\d+$/.test(location.hash)`) && await shown("/Quán mới/"),
    "tạo xong mở luôn trang của dự án", await hash());
  const id = Number((await hash()).split("/")[1]);
  ok(m.projects.get(id)?.name === "Quán mới", "máy chủ đã có dự án", [...m.projects.keys()]);
  await ev("history.back()");
  ok(await until(`location.hash === "#p=projects"`) && await shown("/Bán hàng tháng 1/"), "Lùi về danh sách");
  await ev(`location.hash = "#p=projects/701"`);
  ok(await until(`!!${tid("cs-proj-new")}`) && await shown("/quy-uoc\\.md/"), "liên kết thẳng tới một dự án",
    await text(tid("cs-place-view")));
  await click(btn("Hướng dẫn"));
  ok(await shown("/Luôn viết test trước/"), "hướng dẫn của dự án", await text(tid("cs-place-view")));
  ok(!(await has("cs-proj-use")), "chưa mở phiên nào thì chỉ có Phiên mới trong dự án");
  await click(tid("cs-proj-new"));
  ok(await at() === null && await until(`/Hải Âu/.test(${tid("cs-proj-chip")}?.innerText ?? "")`),
    "phiên mới mang chip dự án", await chip());
  await L.reload();
  ok(await until(`/Hải Âu/.test(${tid("cs-proj-chip")}?.innerText ?? "")`), "tải lại trang vẫn giữ dự án đã chọn");
}

console.log("Artifact");
{
  await open("artifacts");
  ok(await shown("/Kế hoạch tuần/"), "bộ sưu tập");
  await click(`${tid("cs-place-view")}.querySelector("input")`); await t.type("dat ban");
  await sleep(200);
  const list = await text(tid("cs-place-view"));
  ok(/Đặt bàn/.test(list) && !/Kế hoạch tuần/.test(list), "tìm không cần dấu", list);
  m.files.clear();
  const pick = async () => {
    await click(`[...${tid("cs-place-view")}.querySelectorAll("*")].find((e) => e.children.length === 0
      && e.innerText?.trim() === "Đặt bàn")`);
    if (!await until(`!!${btn("Mở trong Levitate")}`)) throw new Error("không có nút Mở trong Levitate");
  };
  await pick();
  await t.shot("artifact-open");
  await click(btn("Mở trong Levitate"));
  ok(await until(`!${tid("cs-place-view")}`), "về phiên");
  const [k] = [...m.files.keys()], sid = k?.split("/")[0];
  ok(m.files.size === 1 && /Đặt bàn tối nay/.test(m.files.get(k)), "tệp nằm trong workspace của phiên",
    [...m.files.keys()]);
  ok(await hash() === `#s=${sid}`, "phiên được tạo và mở", [await hash(), sid]);
  ok(await until(`!!document.querySelector(".cs-pane")`), "khung Xem trước mở theo");
  m.files.set(k, "đã sửa tay");
  await open("artifacts"); await shown("/Kế hoạch tuần/"); await pick(); await click(btn("Mở trong Levitate"));
  await until(`!${tid("cs-place-view")}`);
  ok(m.files.size === 2 && m.files.get(k) === "đã sửa tay", "tệp trùng tên không bị đè", [...m.files.keys()]);

  await open("projects"); await ev(`location.hash = "#p=projects/702"`);
  await until(`!!${tid("cs-proj-use")}`); await click(tid("cs-proj-use"));
  ok(await until(`/Bán hàng/.test(${tid("cs-proj-chip")}?.innerText ?? "")`), "đổi dự án cho phiên đang mở",
    await chip());
  await ev(`location.hash = "#p=projects/702"`);
  ok(await until(`/Đặt bàn|Phiên/.test(${tid("cs-place-view")}?.innerText ?? "") && ${tid("cs-proj-use")}?.disabled`),
    "dự án biết phiên này là của nó");
}

console.log("Điện thoại");
{
  await esc();
  await t.size(390, 844, true); await sleep(300);
  // Khung Xem trước đang mở phủ cả màn hẹp: lùi về phiên trước.
  await click(tid("cs-pane-back")); await sleep(300);
  for (const k of ["connectors", "brain", "projects", "artifacts"]) {
    await click(tid("cs-open-side")); await sleep(250); await open(k); await sleep(700);
    const r = await ev(`(() => { const p = ${tid("cs-place-view")}, b = p.getBoundingClientRect();
      const out = [...p.querySelectorAll("button,input,a")].filter((e) => { const r = e.getBoundingClientRect();
        return e.offsetParent && r.width && (r.right > innerWidth + 1 || r.left < -1)
          && !e.closest("[style*=overflow],.bw-left,.bw-right,[role=tablist]"); }).map((e) => e.className + e.innerText);
      return { w: b.width, wide: document.documentElement.scrollWidth, out,
        side: !!document.querySelector("[data-drawer]"),
        lead: !!p.querySelector('[data-testid="cs-open-side"]') }; })()`);
    ok(r.w === 390 && r.wide <= 390 && !r.out.length && !r.side && r.lead, `${k} vừa 390 px, có nút mở thanh bên`, r);
    await t.shot(`phone-${k}`);
  }
  await esc();
}

console.log("Một mục hỏng");
{
  await t.size(1440, 900);
  const keep = m.conns; m.conns = [{ id: "x" }, null];
  await click(tid("cs-editor")); await t.type("Đang viết dở");
  await open("artifacts"); await open("connectors");
  ok(await shown("/gặp lỗi khi hiển thị/"), "mục lỗi khi vẽ thì báo ngay trong khung",
    await text(tid("cs-place-view")));
  await esc();
  ok(await at() === null && await ev(`${tid("cs-editor")}.innerText.trim() === "Đang viết dở"`),
    "phiên và chữ đang viết còn nguyên");
  m.conns = keep; t.logs.length = 0;
}

console.log("Quản trị viên tắt tính năng");
{
  await t.size(1440, 900); await L.reload("off=skills,projects");
  ok(await ev(`[...document.querySelectorAll('.cs-nav .cs-nav-i')].map((b) => b.innerText.trim()).join()`)
    === "Skill và công cụ,Brain,Artifacts", "mục bị tắt không hiện ở thanh bên");
  await open("connectors"); await shown("/Lịch nhóm/");
  ok(!(await ev(`!!${btn("Kho kỹ năng")}`)), "thẻ Kho kỹ năng cũng không hiện");
  await ev(`location.hash = "#p=projects"`); await sleep(300);
  ok(await at() === null && await hash() === "", "địa chỉ của mục bị tắt đưa về phiên", [await at(), await hash()]);
  await L.reload("off=skills,connectors");
  ok(!(await ev(`/Skill/.test(document.querySelector(".cs-nav").innerText)`)), "tắt cả hai thì cả mục ẩn");
  const errs = t.logs.filter((x) => /TypeError|ReferenceError|Minified React/.test(x));
  ok(!errs.length, "không có lỗi trong trang", errs);
  ok(!got.some((x) => x.method === "DELETE"), "không gọi xóa nào ngoài ý muốn");
}
await L.end();
