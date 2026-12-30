// Chọn connector, kỹ năng, ghi chú Brain, dự án trong ô soạn của Levitate bằng nút +, @ và /, trên giao diện thật với
// dữ liệu trong bộ nhớ (tests/lib/levspace.mjs): thứ đã chọn thành chip, nằm trong yêu cầu gửi máy chủ thành trường
// riêng, còn nguyên khi tải lại trang và đi theo tin chờ; tìm không cần dấu; connector mất kết nối đăng nhập lại ngay
// tại chỗ; tính năng quản trị viên tắt thì không hiện; trên máy Mac có mở thư mục và chụp màn hình.
// Chạy tay: node tests/ui/levitate-plus.mjs   SHOTS=<thư mục>: giữ ảnh.
import { deskFake } from "../lib/deskfake.mjs";
import { memory, openSpace, sleep } from "../lib/levspace.mjs";

const models = { providers: [{ id: "anthropic", name: "Claude", kind: "anthropic", source: "api",
  models: [{ key: "anthropic/claude-opus-5-5", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] }],
default: "anthropic/claude-opus-5-5", allowed: ["*"], effort: {}, replaced: {}, sharedApi: true };
const m = memory();
m.find = ["src/khach-hang.ts", "src/dat-ban.ts"];
// Lượt đầu giữ mở tới khi bài thử cho xong, để còn nhắn thêm trong lúc agent đang làm.
let free = () => {}, hold = false;
const L = await openSpace({ port: 9648, name: "levplus", m, models, api: async (a, u) => {
  if (u.pathname !== "/api/agent" || a !== "POST") return undefined;
  if (hold) await new Promise((y) => { free = y; });
  return new Response(`${JSON.stringify({ t: "run", node: null, running: true, count: 0 })}\n`
    + `${JSON.stringify({ t: "text", text: "Đã làm xong.", s: 1 })}\n${JSON.stringify({ t: "end", s: 2 })}\n`,
  { headers: { "content-type": "application/x-ndjson" } });
} });
const { t, ev, until, ok, click, tid, text, got } = L;
const esc = () => t.key("Escape", "Escape", 27).then(() => sleep(120));
const enter = (mods = 0) => t.key("Enter", "Enter", 13, mods).then(() => sleep(150));
const down = () => t.key("ArrowDown", "ArrowDown", 40).then(() => sleep(60));
const box = tid("cs-editor");
const typed = () => ev(`${box}.innerText.replace(/\\n$/, "")`);
const type = async (s) => { await click(box); await t.type(s); await sleep(150); };
const wipe = () => ev(`(() => { const e = ${box}; e.textContent = "";
  e.dispatchEvent(new InputEvent("input", { bubbles: true })); })()`).then(() => sleep(100));
const chips = (root = tid("cs-picks")) => ev(`[...(${root}?.querySelectorAll(".cs-pick") ?? [])]
  .map((e) => e.dataset.k + ":" + e.innerText.trim()).join(", ")`);
const sub = async (k) => {
  if (!await ev(`!!${tid("context-menu-popup")}`)) await click(tid("cs-plus-button"));
  await until(`!!${tid("cs-plus-" + k)}`); await click(tid(`cs-plus-${k}`));
  await until(`!!${tid("context-menu-submenu-popup")}`);
};
const pop = tid("context-menu-submenu-popup");
const rows = () => ev(`[...document.querySelectorAll('[data-testid="cs-pick-row"]')].map((e) => ({
  n: e.querySelector("b").innerText, d: e.querySelector(".cs-muted")?.innerText ?? "", off: e.disabled,
  on: e.getAttribute("aria-checked") === "true" }))`);
const row = (name) => `[...document.querySelectorAll('[data-testid="cs-pick-row"]')]
  .find((e) => e.querySelector("b").innerText === ${JSON.stringify(name)})`;
const listed = (name) => until(`!!${row(name)}`);
const menu = () => ev(`[...document.querySelectorAll(".cs-mgroup-h, [role=option]")].filter((e) => e.offsetParent)
  .map((e) => (e.className.includes("cs-mgroup-h") ? "# " : "") + e.innerText.replace(/\\s+/g, " ").trim())`);
const sent = () => got.filter((x) => x.url === "/api/agent" && x.method === "POST").map((x) => x.body);

console.log("Nút +");
{
  await click(tid("cs-plus-button"));
  const all = await ev(`[...${tid("context-menu-popup")}.querySelectorAll("[role=menuitem]")].map((e) => e.innerText.trim())`);
  ok(all.join() === "Tải tệp lên,Tải cả thư mục,Tải tệp .zip,Dán log lỗi / stack trace,Connector,Skill,Ghi chú Brain,Dự án",
    "tệp trước, rồi connector, kỹ năng, Brain, dự án; trên web không có việc của máy Mac", all);
  await t.shot("plus");
  await sub("conn"); await listed("Notion");
  let r = await rows();
  ok(r.map((x) => x.n).join() === "Notion,Lịch nhóm,Kho hàng" && !r[0].off && r[1].off,
    "connector đang bật, cái đã tắt không hiện", r);
  ok(/hết hạn/.test(r[1].d), "connector mất kết nối nói rõ lý do", r[1]);
  await ev(`window.open = (u) => { window.opened = u; return { closed: false, close() {}, focus() {} }; }`);
  await click(`[...document.querySelectorAll('[data-testid="cs-pick-login"]')][0]`);
  ok(await until("!!window.opened") && got.some((x) => /connectors\/lich\/connect$/.test(x.url)),
    "Đăng nhập lại mở ngay cửa sổ của connector đó", await ev("window.opened"));
  await t.type("lich nhom"); await sleep(200);
  r = await rows();
  ok(r.length === 1 && r[0].n === "Lịch nhóm", "tìm không cần dấu", r);
  await ev(`(() => { const i = ${pop}.querySelector("input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,
    "value").set.call(i, ""); i.dispatchEvent(new Event("input", { bubbles: true })); })()`); await listed("Notion");
  await click(row("Notion"));
  ok(await chips() === "conn:Notion" && (await rows())[0].on, "chọn thành chip, hàng được đánh dấu, bảng còn mở",
    await chips());
  await t.shot("plus-conn");
  await click(`${pop}.querySelector(".cs-pk-h button")`);
  await sub("skill"); await listed("viet-test");
  r = await rows();
  ok(r.map((x) => x.n).join() === "viet-test,bao-cao,Độ bền" && r[2].d === "4 skill",
    "kỹ năng và thư viện đang bật; cái đang tắt, đang ẩn không hiện", r);
  await click(row("viet-test")); await click(row("Độ bền"));
  await click(`${pop}.querySelector(".cs-pk-h button")`);
  await sub("note"); await listed("Khách quen");
  r = (await rows()).find((x) => x.n === "Khách quen");
  ok(r?.d === "Danh sách khách đặt nhiều ở Hải Âu, tệp khach_quen.csv", "đoạn đầu ghi chú không lẫn dấu markdown", r);
  await click(row("Khách quen"));
  await click(`${pop}.querySelector(".cs-pk-h button")`);
  await sub("project"); await listed("Hải Âu"); await click(row("Hải Âu"));
  ok(!(await ev(`!!${pop}`)) && /Hải Âu/.test(await text(tid("cs-proj-chip"))),
    "dự án thuộc cả phiên: chip ở thanh ngữ cảnh",
    await text(tid("cs-proj-chip")));
  ok(await chips() === "conn:Notion, skill:viet-test, skill:Độ bền, note:Khách quen", "bốn chip theo thứ tự chọn",
    await chips());
  await click(`${tid("cs-picks")}.querySelectorAll(".cs-att-x")[2]`);
  ok(await chips() === "conn:Notion, skill:viet-test, note:Khách quen", "bỏ từng chip", await chips());
  await t.shot("chips");
}

console.log("Bản nháp và gửi");
{
  await type("Đổi trang đặt bàn");
  await sleep(700); await L.reload();
  ok(await until(`${tid("cs-picks")}?.querySelectorAll(".cs-pick").length === 3`)
    && await typed() === "Đổi trang đặt bàn",
    "tải lại trang giữ chữ và chip", [await chips(), await typed()]);
  ok(/Hải Âu/.test(await text(tid("cs-proj-chip")) ?? ""), "và giữ dự án");
  hold = true;
  await click(box); await enter();
  await until(`!!${tid("cs-picks-sent")}`);
  for (let i = 0; i < 60 && !sent().length; i++) await sleep(100);
  const b = sent()[0];
  ok(JSON.stringify(b?.picks) === JSON.stringify({ connectors: ["Notion"], skills: ["viet-test"],
    notes: ["Khách quen"] }),
    "yêu cầu mang đúng trường đã chọn", b?.picks);
  ok(b?.project === 701 && b?.skills === true, "và dự án của phiên", [b?.project, b?.skills]);
  ok(!/Notion|viet-test/.test(b?.messages?.at(-1)?.content ?? "Notion"), "chữ của tin không bị thêm gì",
    b?.messages?.at(-1));
  ok(await chips(tid("cs-picks-sent")) === "conn:Notion, skill:viet-test, note:Khách quen", "bong bóng tin giữ chip");
  ok(await typed() === "" && await chips() === "", "ô soạn sạch", [await typed(), await chips()]);
  // Agent còn làm: tin kèm chip vào hàng chờ, xong lượt mới gửi, vẫn mang đúng trường.
  await sub("skill"); await listed("bao-cao"); await click(row("bao-cao")); await esc();
  await type("Rồi viết báo cáo"); await enter();
  ok(await until(`!!${tid("queued-messages-card")}`) && sent().length === 1, "đang chạy thì tin có chip vào hàng chờ");
  await sleep(400);
  hold = false; free();
  for (let i = 0; i < 80 && sent().length < 2; i++) await sleep(100);
  ok(sent()[1]?.picks?.skills?.join() === "bao-cao" && !sent()[1].picks.connectors.length, "tin chờ giữ chip của nó",
    sent()[1]?.picks);
  await until(`!${tid("input-cancel-button")}`);
}

console.log("@ và /");
{
  await type("@"); await until(`document.querySelectorAll("[role=option]").length > 3`); await sleep(500);
  let l = await menu();
  const g = l.filter((x) => x.startsWith("# "));
  ok(g.join() === "# @Codebase,# Connector,# Brain,# Dự án,# @Docs"
    || g.join().endsWith("# Connector,# Brain,# Dự án,# @Docs"),
    "nhóm theo thứ tự: tệp, connector, Brain, dự án", l);
  await t.shot("mention");
  await t.type("khach"); await sleep(700); l = await menu();
  ok(l.indexOf("# @File") === 0 && l.some((x) => /khach-hang\.ts/.test(x)), "tệp trong workspace đứng đầu", l);
  await wipe(); await type("xem @khách"); await sleep(600); l = await menu();
  ok(l.some((x) => /Khách quen/.test(x)), "gõ có dấu vẫn ra ghi chú Brain", l);
  for (let i = 0; i < 8 && !/Khách quen/.test(await text(`document.querySelector("[role=option][aria-selected=true]")`)); i++)
    await down();
  await enter();
  ok(await chips() === "note:Khách quen" && (await typed()).trim() === "xem",
    "chọn bằng phím: thành chip, chữ @ biến mất",
    [await chips(), await typed()]);
  await wipe(); await type("@lich"); await sleep(600);
  const before = got.filter((x) => /lich\/connect/.test(x.url)).length;
  await ev("window.opened = null; window.open = (u) => { window.opened = u; return { closed: false, close() {}, focus() {} }; }");
  ok((await menu()).some((x) => /Lịch nhóm.*Đăng nhập lại/.test(x)), "connector mất kết nối nói ngay trong bảng @",
    await menu());
  await enter(); await until("!!window.opened");
  ok(got.filter((x) => /lich\/connect/.test(x.url)).length === before + 1 && !/conn:/.test(await chips()),
    "chọn nó thì đăng nhập lại, không thành chip hỏng", await chips());
  await wipe(); await type("/"); await until(`document.querySelectorAll("[role=option]").length > 5`);
  l = await menu();
  const cut = l.findIndex((x) => /^viet-test/.test(x));
  ok(cut > 2 && l.slice(0, cut).every((x) => x.startsWith("/")) && /Độ bền/.test(l.at(-1)),
    "lệnh trước, kỹ năng rồi thư viện sau", l);
  await t.shot("slash");
  await t.type("viet"); await sleep(300); await enter();
  ok(/skill:viet-test/.test(await chips()) && await typed() === "", "kỹ năng chọn từ / cũng thành chip",
    [await chips(), await typed()]);
  await type("/compact"); ok(/compact/.test((await menu())[0]), "lệnh có sẵn vẫn đứng đầu"); await wipe();
}

console.log("Lỗi mạng và quyền");
{
  await t.size(390, 844, true); await sleep(200);
  await sub("skill"); await listed("viet-test");
  const r = await ev(`(() => { const b = ${pop}.getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom,
    Math.min(...[...${pop}.querySelectorAll("[role=menuitemcheckbox]")].map((e) => e.offsetHeight))]; })()`);
  ok(r[0] >= 0 && r[1] <= 390 && r[2] >= 0 && r[3] <= 844 && r[4] >= 40, "vừa màn 390 px, hàng đủ cao cho ngón tay", r);
  await t.shot("plus-phone"); await esc();
  await t.size(1440, 900);
  await L.reload("off=connectors,projects");
  await click(tid("cs-plus-button"));
  ok(await ev(`!${tid("cs-plus-conn")} && !${tid("cs-plus-project")} && !!${tid("cs-plus-skill")}`),
    "tính năng quản trị viên tắt thì không hiện trong nút +");
  await esc(); await wipe(); await type("@"); await sleep(500);
  ok(!(await menu()).some((x) => /# (Connector|Dự án)/.test(x)), "và không hiện trong bảng @", await menu());
  await wipe();
}

console.log("Trên máy Mac");
{
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ shell: { panels: [], open: [],
    slot: true } }) });
  await L.reload("");
  await click(tid("cs-plus-button"));
  ok(await until(`!!${tid("cs-mac-folder")} && !!${tid("cs-mac-shot")}`), "có Thư mục trên máy và Chụp màn hình");
  await t.shot("plus-mac");
  await click(tid("cs-mac-shot"));
  ok(await until(`window.__deskCalls.some((c) => c[0] === "capture")`), "chụp màn hình gọi app");
  await ev(`window.__deskPick = { id: "f1", name: "quan-an", path: "/Users/an/quan-an", mode: "ask" }`);
  await click(tid("cs-plus-button")); await click(tid("cs-mac-folder"));
  ok(await until(`window.__deskCalls.some((c) => c[0] === "addFolder")`)
    && await until(`/quan-an/.test(${tid("cs-context")}?.innerText
    ?? "")`), "mở thư mục như chip của thanh ngữ cảnh", await text(tid("cs-context")));
}
const errs = t.logs.filter((x) => /TypeError|ReferenceError|Minified React/.test(x));
ok(!errs.length, "không có lỗi trong trang", errs);
await L.end();
