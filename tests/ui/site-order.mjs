// Thứ tự các trang, trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next:
// - Kho kỹ năng và Connectors là trang riêng; địa chỉ cũ của Cài đặt (#s=, ?settings=) vẫn mở đúng chỗ.
// Chạy tay: node tests/ui/site-order.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const H = await openHome({ name: "site-order", css: ["settings", "skills", "brainview", "usage"] });
const { S } = H, full = structuredClone(S.me);
const account = ({ off = [], admin = false, owner = false } = {}) => {
  const features = { ...full.perms.features };
  for (const f of off) features[f] = false;
  Object.assign(S.me, { isAdmin: admin || owner, role: owner ? "owner" : admin ? "admin" : "member",
    perms: { ...full.perms, features } });
};
const LIB = { id: "L1", scope: "personal", slug: "bo-thiet-ke", catalogId: null, name: "Bộ thiết kế", description: "Việc hình ảnh.",
  author: "An", license: "MIT", licenseOk: true, enabled: true, mine: { enabled: true, off: [] }, studio: "design",
  skills: ["bo-cuc", "mau-sac"].map((name) => ({ name, description: "Mô tả.", enabled: true })), skillCount: 2,
  repo: "a/b", ref: "main", sha: "abc", createdAt: 1, updatedAt: 1, size: 1000, files: 2 };
const DATA = {
  "/api/plugins": { plugins: [LIB], directory: [{ catalogId: "design-studio", name: "Bộ thiết kế mẫu",
    tagline: "Giao diện, thương hiệu", author: "An", license: "MIT", skillCount: 3, category: "studio" }], admin: false, canInstall: true, studios: {} },
  "/api/skills": { skills: [] },
  "/api/connectors": { connectors: [], policy: { custom: true, allowed: [], destructive: true },
    composio: { state: "unlinked", manageUrl: "https://example.com", connector: null } },
};
S.extra = async (q, w, u) => {
  const j = q.method === "GET" && DATA[u.pathname];
  if (!j) return false;
  w.writeHead(200, { "content-type": "application/json" });
  w.end(JSON.stringify(j));
  return true;
};
const size = (t, width, height = 900) =>
  t.P("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const part = async (title, f) => {
  console.log(title);
  const d = await H.device();
  try {
    const t = await d.tab();
    await size(t, 1440);
    await f(t);
  } catch (e) { ok(false, "không lỗi giữa chừng", String(e?.stack ?? e)); }
  await d.close();
};
const seek = async (t, x) => {
  await t.until(`!!document.querySelector(".s-search input")`);
  await t.ev(`(() => { const e = document.querySelector(".s-search input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(x)});
    e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await sleep(200);
};
const TITLE = `document.querySelector(".cz-page h1")?.innerText.trim()`;
const onPage = (t, name) => t.until(`${TITLE} === ${JSON.stringify(name)} && !document.querySelector(".sy-settings")`);
const hash = (t) => t.ev("location.hash");

await part("1. Kho kỹ năng và Connectors chỉ có một chỗ", async (t) => {
  account();
  for (const [at, name, now] of [["#s=Connectors", "Connectors", "#v=connectors"], ["#s=Skill%20Hub", "Kho kỹ năng", "#v=skills"],
    ["#s=Skills", "Kho kỹ năng", "#v=skills"], ["#s=Plugins", "Kho kỹ năng", "#v=skills"],
    ["#v=connectors", "Connectors", "#v=connectors"]]) {
    await t.load(at);
    ok(await onPage(t, name) && await hash(t) === now, `${at}: mở trang ${name}`, [await t.ev(TITLE), await hash(t)]);
  }
  await t.ev(`location.hash = "#s=Skills"; 1`);
  ok(await onPage(t, "Kho kỹ năng") && await hash(t) === "#v=skills", "đang mở app mà nhận địa chỉ cũ: đổi trang");
  await t.ev(`history.back(); 1`);
  ok(await onPage(t, "Connectors"), "Back về đúng tab trước");
  await t.P("Page.navigate", { url: `${S.base}/?settings=Connectors&msg=${encodeURIComponent("Đã kết nối Sổ việc")}` });
  ok(await onPage(t, "Connectors") && await t.until(`document.body.innerText.includes("Đã kết nối Sổ việc")`, 5000),
    "đăng nhập connector quay về: mở trang Connectors và báo kết quả", [await t.ev(TITLE), await hash(t), await t.text()]);
  await t.load("#s=General");
  await t.until(`!!document.querySelector(".sy-settings .s-item")`);
  const rows = () => t.ev(`[...document.querySelectorAll(".sy-settings .s-item")].map((b) => b.innerText.trim())`);
  ok(!(await rows()).some((x) => /Connectors|Kho kỹ năng/.test(x)), "Cài đặt không lặp lại hai trang đó", await rows());
  for (const [word, name] of [["skill", "Kho kỹ năng"], ["connector", "Connectors"], ["MCP", "Connectors"]]) {
    await t.load("#s=General");
    await seek(t, word);
    await t.click(`[...document.querySelectorAll(".sy-settings .s-item")].find((b) => b.innerText.trim() === "${name}")`);
    ok(await onPage(t, name), `tìm "${word}" trong Cài đặt: mở trang ${name}`);
  }
  account({ off: ["skills"] });
  await t.load("#v=connectors");
  ok(await onPage(t, "Connectors") && await t.ev(`!!document.querySelector('.sidebar [data-nav="customize"]')`),
    "tắt riêng Kho kỹ năng: Connectors vẫn có lối vào");
  account({ off: ["skills", "connectors"] });
  await t.load("#s=Connectors");
  ok(await t.until(`document.body.innerText.includes("Quản trị viên chưa cho phép")`, 5000)
    && await t.ev(`!document.querySelector(".cz-page, .sidebar [data-nav=customize]")`), "tắt cả hai: nói lý do, không bày ra");
});

ok(!H.errors.length, "trang không có lỗi script", H.errors.join(" | "));
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
