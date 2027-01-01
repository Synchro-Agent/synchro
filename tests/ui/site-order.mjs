// Thứ tự các trang, trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next:
// - Kho kỹ năng và Connectors là trang riêng; địa chỉ cũ của Cài đặt (#s=, ?settings=) vẫn mở đúng chỗ.
// - Cài đặt: việc của mình trước, việc của quản trị viên thành nhóm riêng ở cuối; model và khóa chung gom một mục.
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
const key = (id, name, over = {}) => ({ id, kind: "openai", name, vendor: name, builtin: true, configured: true, source: "db",
  baseUrl: "", workspaceId: "", defaultBase: "", keyHint: "…a1b2", keyUrl: null, prefix: null, status: "ok", error: null,
  info: null, checkedAt: 1, models: [], ...over });
const MODELS = [["anthropic", "Claude", "Sonnet 5.5"], ["openai", "ChatGPT", "GPT-6 Sol"]].map(([id, name, m]) => ({ id, name,
  kind: "openai", source: "api", models: [{ key: `${id}/${m}`, id: m, name: m }] }));
const person = (id, name, over = {}) => ({ ...full, id, name, email: `${id}@x.test`, status: "active", verified: true,
  lastLogin: 1, lastSeen: Date.now() - 6e5, sessions: 1, protected: false, customPerms: false, role: "member", methods: ["password"],
  ...over });
Object.assign(DATA, {
  "/api/admin": { stats: { users: 3, active7: 2, new7: 1, suspended: 0, sessions: 4, failed24: 0, runs24: 12, runsFailed24: 0 },
    users: [person("an", "An", { role: "owner", protected: true }), person("binh", "Bình"), person("chi", "Chi")],
    audit: [{ id: 1, at: Date.now(), action: "login", actor_email: "an@x.test", target_email: null, ip: "1.2.3.4", detail: "password" }],
    settings: { signupOpen: true, defaultPerms: full.perms, verifyGate: true, speechToday: 0, speechShared: 900,
      speechBudget: { user: 2000, unverified: 300, global: null }, replicateKey: true, replicateToday: { images: 0, usd: 0 },
      replicateBudget: { user: 10, unverified: 2, global: 100 } },
    providers: { google: true, github: false, apple: false }, admins: [], role: "owner" },
  "/api/admin/apikeys": { owner: true, main: ["*"], default: null, effectiveDefault: null, catalog: MODELS, credits: [],
    providers: [key("anthropic", "Claude"), key("openai", "ChatGPT"), key("elevenlabs", "ElevenLabs"), key("replicate", "Replicate")] },
  "/api/admin/usage": { apiKeys: true, owner: true, users: [], prices: [],
    config: { session: 2, weekly: 20, daily: null, admins: false, sharedKey: true, sharedTop: "balanced", prices: {} } },
  "/api/admin/models": { owner: true, models: [], settings: { auto: true, off: [], lastCheck: 1, lastError: null } },
  "/api/admin/cliupdate": { on: true, envOff: false, running: false, lastRun: null, nextAt: null, owner: true,
    clis: [] },
  "/api/share/report": { reports: [] },
});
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

const NAV = `[...document.querySelectorAll(".sy-settings .s-nav > :is(.s-group, .s-item)")]
  .map((e) => (e.matches(".s-group") ? "# " : "") + (e.querySelector(".s-lbl") ?? e).innerText.trim())`;
const MINE = ["# Của bạn", "Chung", "Tài khoản", "Nhà cung cấp", "Mức dùng", "Bộ não", "Khả năng", "Extension", "Quyền riêng tư"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const heads = (t) => t.ev(`[...document.querySelectorAll(".sy-settings .s-body h3.sec")].map((e) => e.innerText.trim())`);
/** Chụp đủ hai bề rộng, hai nền. */
const pics = async (t, name) => {
  if (!process.env.SHOTS) return;
  for (const w of [1440, 390]) for (const th of ["light", "dark"]) {
    await size(t, w, w < 500 ? 844 : 900);
    await t.ev(`document.documentElement.dataset.theme = "${th}"; 1`);
    await sleep(350);
    await t.shot(`${name}-${w}-${th}`);
  }
  await size(t, 1440);
  await t.ev(`document.documentElement.dataset.theme = "light"; 1`);
};
await part("2. Cài đặt: việc của mình trước, việc quản trị riêng một nhóm", async (t) => {
  const lower = (l) => l.map((x) => x.toLowerCase());
  account();
  await t.load("#s=General");
  await t.until(`!!document.querySelector(".sy-settings .s-item")`);
  ok(same(lower(await t.ev(NAV)), lower([...MINE, "Báo lỗi"])), "người dùng thường: một nhóm, không có mục quản trị", await t.ev(NAV));
  await pics(t, "2-cai-dat-nguoi-dung");
  account({ owner: true });
  await t.load("#s=General");
  await t.until(`!!document.querySelector(".sy-settings .s-item")`);
  ok(same(lower(await t.ev(NAV)), lower([...MINE, "# Quản trị", "Quản trị viên", "Model và khóa chung", "Sức khỏe hệ thống",
    "Hộp thư báo lỗi"])), "chủ sở hữu: nhóm Quản trị ở cuối", await t.ev(NAV));
  await t.load("#s=Administrator");
  await t.until(`document.querySelectorAll(".sy-settings h3.sec").length > 3`);
  ok(same(await heads(t), ["Người dùng", "Quyền truy cập", "Đăng nhập", "Liên kết chia sẻ bị báo cáo", "Nhật ký hoạt động"]),
    "Quản trị viên: người dùng đứng đầu, không còn phần model", await heads(t));
  await pics(t, "2-quan-tri-vien");
  await t.load("#s=Shared%20models%20and%20keys");
  await t.until(`document.querySelectorAll(".sy-settings h3.sec").length > 4`);
  ok(same(await heads(t), ["Bộ chọn model", "Giới hạn sử dụng", "Khóa API dùng chung khác", "Model mới", "Cập nhật CLI",
    "Gửi thử tới model"]), "Model và khóa chung: đủ sáu phần", await heads(t));
  const body = await t.ev(`document.querySelector(".sy-settings .s-body").innerText`);
  ok(["ElevenLabs", "Replicate", "Credit giọng AI mỗi ngày", "Ảnh Replicate mỗi ngày"].every((x) => body.includes(x)),
    "có khóa dịch vụ và trần mỗi ngày", body);
  await pics(t, "2-model-va-khoa-chung");
  await t.load("#s=Providers");
  await t.until(`!!document.querySelector(".pv-shared button")`);
  ok(same(await heads(t), ["Cách hoạt động"]), "Nhà cung cấp chỉ còn gói và khóa của từng hãng", await heads(t));
  await pics(t, "2-nha-cung-cap");
  await t.click(`document.querySelector(".pv-shared button")`);
  ok(await t.until(`document.querySelector(".sy-sbody-h h2").innerText.trim() === "Model và khóa chung"`), "từ đó mở thẳng mục chung");
  await seek(t, "ElevenLabs");
  ok((await t.ev(NAV)).includes("Model và khóa chung"), "tìm ElevenLabs ra mục chung", await t.ev(NAV));
});

ok(!H.errors.length, "trang không có lỗi script", H.errors.join(" | "));
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
