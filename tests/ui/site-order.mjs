// Thứ tự các trang, trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next:
// - Kho kỹ năng và Connectors là trang riêng; địa chỉ cũ của Cài đặt (#s=, ?settings=) vẫn mở đúng chỗ.
// - Cài đặt: việc của mình trước, việc của quản trị viên thành nhóm riêng ở cuối; model và khóa chung gom một mục.
// - Thanh bên: dự án ghim gập lại để thấy đoạn chat gần đây; thẻ lọc nằm dưới nhãn Đoạn chat.
// - Bộ não mở ra là đọc được: trang Về bạn trước, đồ thị ở tab cuối.
// - Một dự án: việc và tệp trước, bộ nhớ xóa ngay tại hàng.
// - Artifacts: việc của mình lên đầu, tạo mới ở một nút; skill của từng mục nằm trong Kho kỹ năng.
// - Bảng lệnh ⌘K mở ra ở đoạn chat gần đây; kết quả Autopilot là việc, không phải lượt chạy.
// Chạy tay: node tests/ui/site-order.mjs [số phần]   SHOTS=<thư mục>: giữ ảnh.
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
const LIB = { id: "L1", scope: "personal", slug: "bo-thiet-ke", catalogId: null, name: "Bộ thiết kế",
  description: "Việc hình ảnh.",
  author: "An", license: "MIT", licenseOk: true, enabled: true, mine: { enabled: true, off: [] }, studio: "design",
  skills: ["bo-cuc", "mau-sac"].map((name) => ({ name, description: "Mô tả.", enabled: true })), skillCount: 2,
  repo: "a/b", ref: "main", sha: "abc", createdAt: 1, updatedAt: 1, size: 1000, files: 2 };
const DATA = {
  "/api/plugins": { plugins: [LIB], directory: [{ catalogId: "design-studio", name: "Bộ thiết kế mẫu",
    tagline: "Giao diện, thương hiệu", author: "An", license: "MIT", skillCount: 3, category: "studio" }],
      admin: false, canInstall: true, studios: {} },
  "/api/skills": { skills: [] },
  "/api/connectors": { connectors: [], policy: { custom: true, allowed: [], destructive: true },
    composio: { state: "unlinked", manageUrl: "https://example.com", connector: null } },
};
const key = (id, name, over = {}) => ({ id, kind: "openai", name, vendor: name, builtin: true, configured: true,
  source: "db",
  baseUrl: "", workspaceId: "", defaultBase: "", keyHint: "…a1b2", keyUrl: null, prefix: null, status: "ok",
    error: null,
  info: null, checkedAt: 1, models: [], ...over });
const MODELS = [["anthropic", "Claude", "Sonnet 5.5"], ["openai", "ChatGPT", "GPT-6 Sol"]].map(([id, name,
  m]) => ({ id, name,
  kind: "openai", source: "api", models: [{ key: `${id}/${m}`, id: m, name: m }] }));
const person = (id, name, over = {}) => ({ ...full, id, name, email: `${id}@x.test`, status: "active", verified: true,
  lastLogin: 1, lastSeen: Date.now() - 6e5, sessions: 1, protected: false, customPerms: false, role: "member",
    methods: ["password"],
  ...over });
Object.assign(DATA, {
  "/api/admin": { stats: { users: 3, active7: 2, new7: 1, suspended: 0, sessions: 4, failed24: 0, runs24: 12,
    runsFailed24: 0 },
    users: [person("an", "An", { role: "owner", protected: true }), person("binh", "Bình"), person("chi", "Chi")],
    audit: [{ id: 1, at: Date.now(), action: "login", actor_email: "an@x.test", target_email: null, ip: "1.2.3.4",
      detail: "password" }],
    settings: { signupOpen: true, defaultPerms: full.perms, verifyGate: true, speechToday: 0, speechShared: 900,
      speechBudget: { user: 2000, unverified: 300, global: null }, replicateKey: true, replicateToday: { images: 0,
        usd: 0 },
      replicateBudget: { user: 10, unverified: 2, global: 100 } },
    providers: { google: true, github: false, apple: false }, admins: [], role: "owner" },
  "/api/admin/apikeys": { owner: true, main: ["*"], default: null, effectiveDefault: null, catalog: MODELS, credits: [],
    providers: [key("anthropic", "Claude"), key("openai", "ChatGPT"), key("elevenlabs", "ElevenLabs"), key("replicate",
      "Replicate")] },
  "/api/admin/usage": { apiKeys: true, owner: true, users: [], prices: [],
    config: { session: 2, weekly: 20, daily: null, admins: false, sharedKey: true, sharedTop: "balanced",
      prices: {} } },
  "/api/admin/models": { owner: true, models: [], settings: { auto: true, off: [], lastCheck: 1, lastError: null } },
  "/api/admin/cliupdate": { on: true, envOff: false, running: false, lastRun: null, nextAt: null, owner: true,
    clis: [] },
  "/api/share/report": { reports: [] },
});
const art = (id, title, type, preview) => ({ id, conv: "1", ident: id, title, type, lang: null,
  updated_at: Date.now() - 1e7, count: 1,
  preview, full: true });
const ARTS = [art("a1", "Bìa sách Hà Giang", "svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400"
  height="260" fill="#dfe8e2"/><path d="M0 200 120 90 210 170 300 60 400 190V260H0Z" fill="#5f7f6e"/></svg>`),
art("a2", "Thực đơn tuần này", "markdown", "# Thực đơn\n\n- Thứ hai: canh chua, cá kho\n- Thứ ba: bún riêu"),
art("a3", "Kế hoạch tháng Giêng", "markdown", "# Tháng Giêng\n\nBa việc lớn và người phụ trách."),
art("a4", "Thư mời họp", "markdown", "# Thư mời\n\nKính gửi anh chị trong nhóm.")];
const OFFICE = { id: "L1", scope: "personal", slug: "bo-van-phong", catalogId: null, name: "Bộ văn phòng",
  description: "Việc giấy tờ hằng ngày.",
  enabled: true, everywhere: false, mine: { enabled: true, everywhere: false }, studio: null, studioMode: "auto",
    skillCount: 2,
  skills: ["bao-cao", "slide-gon"].map((name) => ({ id: name, name, enabled: true, useCount: 0 })), risk: "none",
    licenses: ["MIT"], commits: {}, updateAvailable: false, updatedAt: Date.now(), createdAt: 1 };
const rep = (name) => ({ id: name, name, description: "Mô tả ngắn của skill.", enabled: true, useCount: 0,
  report: { name, risk: "none",
  license: "MIT", repo: "a/b", dir: ".", files: 1, size: 1, scripts: 0, licenseKind: "open", flags: [],
    description: "Mô tả ngắn của skill." } });
const SHELF = { matched: 2, skills: [{ name: "bao-cao", description: "Viết báo cáo tuần." }, { name: "bien-ban",
  description: "Ghi biên bản họp." }],
  more: [{ name: "hop-dong", description: "Soạn hợp đồng đơn giản." }] };
const sent = [];
const node = (id, title, kind, over = {}) => ({ id, title, kind, tags: [], created: Date.now() - 1e7, links: 2,
  ...over });
const BRAIN = { nodes: [node("1", "Quy tắc hàng đầu", "rule"), node("2", "Bộ não", "hub"), node("3", "Về bạn", "about"),
  node("4", "Mục lục", "index"), node("5", "Hoạt động bộ não", "log"), node("6", "Sách ảnh", "topic"), node("7",
    "Hà Giang", "entity")],
edges: [{ s: "3", t: "6" }, { s: "6", t: "7" }, { s: "2", t: "3" }],
stats: { notes: 7, links: 3, chats: 2, topics: 1, entities: 1, maps: 0, pending: 0, failed: 2, memories: 3,
  learnedAt: Date.now(),
  gardenAt: null }, cfg: { gen: true, sens: false, autoIns: true } };
const brain = (u) => {
  if (u.pathname === "/api/brain/note") {
    const title = u.searchParams.get("title"), n = BRAIN.nodes.find((x) => x.title === title) ?? node("x", title,
      "note");
    return { note: { ...n,
      body: `Bạn đang làm [[Sách ảnh]] về [[Hà Giang]].\n\n## Cách làm việc\n\n- Thích câu ngắn, rõ ý`, createdAt: 1,
      updatedAt: Date.now(), editable: true, generated: true, props: {} }, outgoing: [{ title: "Sách ảnh",
        exists: true }],
    backlinks: [], unlinked: [], similar: [] };
  }
  if (u.pathname !== "/api/brain") return null;
  if (u.searchParams.has("q")) return { results: [{ title: "Về bạn", kind: "about",
    snippet: "Bạn làm việc về [[Hà Giang]] và [[Sách ảnh Hà Giang|Sách ảnh]]." }] };
  return u.searchParams.has("tags") ? { tags: [] } : u.searchParams.has("log") ? { log: [] }
    : u.searchParams.has("table") ? { rows: [] } : BRAIN;
};
const shelf = (q, u) => {
  if (u.pathname === "/api/plugins/studio") { sent.push(q.method); return { ok: true }; }
  if (u.pathname === "/api/plugins/L1") return { plugin: { ...OFFICE, skills: OFFICE.skills.map((x) => rep(x.name)),
    detected: { docs: 1240, slides: 3 } } };
  return u.pathname === "/api/plugins" && u.searchParams.get("view") === "studio" ? SHELF : null;
};
/** Đường đang giả hỏng, để xem trang nói gì và có thử lại được không. */
const broken = new Set();
S.extra = async (q, w, u) => {
  if (broken.has(u.pathname)) {
    w.writeHead(500, { "content-type": "application/json" });
    w.end('{"error":"Máy chủ bận"}');
    return true;
  }
  const gone = q.method === "DELETE" && u.pathname === "/api/brain/note";
  const j = gone ? { ok: true } : shelf(q, u) ?? (q.method === "GET" && (DATA[u.pathname] ?? brain(u)));
  if (!j) return false;
  w.writeHead(200, { "content-type": "application/json" });
  w.end(JSON.stringify(j));
  return true;
};
const size = (t, width, height = 900) =>
  t.P("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const only = process.argv[2];
const part = async (title, f) => {
  if (only && !title.startsWith(`${only}.`)) return;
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
await part("1. Kho kỹ năng và Connectors chỉ có một chỗ", async (t) => {
  account();
  for (const [at, name, now] of [["#s=Connectors", "Connectors", "#v=connectors"], ["#s=Skill%20Hub", "Kho kỹ năng",
    "#v=skills"],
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
    "đăng nhập connector quay về: mở trang Connectors và báo kết quả", [await t.ev(TITLE), await hash(t),
      await t.text()]);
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
    && await t.ev(`!document.querySelector(".cz-page, .sidebar [data-nav=customize]")`),
      "tắt cả hai: nói lý do, không bày ra");
  account();
  for (const [at, name] of [["#v=skills", "1-kho-ky-nang"], ["#v=connectors", "1-connectors"]]) {
    await size(t, 1440, 900);
    await t.load(at);
    await sleep(600);
    await pics(t, name);
  }
});

const NAV = `[...document.querySelectorAll(".sy-settings .s-nav > :is(.s-group, .s-item)")]
  .map((e) => (e.matches(".s-group") ? "# " : "") + (e.querySelector(".s-lbl") ?? e).innerText.trim())`;
const MINE = ["# Của bạn", "Chung", "Tài khoản", "Nhà cung cấp", "Mức dùng", "Bộ não", "Khả năng", "Extension",
  "Quyền riêng tư"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const heads = (t) => t.ev(`[...document.querySelectorAll(".sy-settings .s-body h3.sec")].map((e) => e.innerText.trim())`);
await part("2. Cài đặt: việc của mình trước, việc quản trị riêng một nhóm", async (t) => {
  const lower = (l) => l.map((x) => x.toLowerCase());
  account();
  await t.load("#s=General");
  await t.until(`!!document.querySelector(".sy-settings .s-item")`);
  ok(same(lower(await t.ev(NAV)), lower([...MINE, "Báo lỗi"])), "người dùng thường: một nhóm, không có mục quản trị",
    await t.ev(NAV));
  await pics(t, "2-cai-dat-nguoi-dung");
  account({ owner: true });
  await t.load("#s=General");
  await t.until(`!!document.querySelector(".sy-settings .s-item")`);
  ok(same(lower(await t.ev(NAV)), lower([...MINE, "# Quản trị", "Quản trị viên", "Model và khóa chung",
    "Sức khỏe hệ thống",
    "Hộp thư báo lỗi"])), "chủ sở hữu: nhóm Quản trị ở cuối", await t.ev(NAV));
  await t.load("#s=Administrator");
  await t.until(`document.querySelectorAll(".sy-settings h3.sec").length > 3`);
  ok(same(await heads(t), ["Người dùng", "Quyền truy cập", "Đăng nhập", "Liên kết chia sẻ bị báo cáo",
    "Nhật ký hoạt động"]),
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
  broken.add("/api/admin/apikeys");
  await t.load("#s=Shared%20models%20and%20keys");
  const again = `document.querySelector(".sy-settings .api-err button")`;
  ok(await t.until(`!!${again}`) && !(await heads(t)).includes("Bộ chọn model"),
    "không đọc được khóa: báo lỗi, không bày thẻ rỗng", await heads(t));
  broken.clear();
  await t.click(again);
  ok(await t.until(`!!document.querySelector(".sy-settings .adm-pchip")`), "thử lại thì đủ phần");
  await t.load("#s=Providers");
  await t.until(`!!document.querySelector(".pv-shared button")`);
  ok(same(await heads(t), ["Cách hoạt động"]), "Nhà cung cấp chỉ còn gói và khóa của từng hãng", await heads(t));
  await pics(t, "2-nha-cung-cap");
  await t.click(`document.querySelector(".pv-shared button")`);
  ok(await t.until(`document.querySelector(".sy-sbody-h h2").innerText.trim() === "Model và khóa chung"`),
    "từ đó mở thẳng mục chung");
  await seek(t, "ElevenLabs");
  ok((await t.ev(NAV)).includes("Model và khóa chung"), "tìm ElevenLabs ra mục chung", await t.ev(NAV));
});

/** Đoạn chat và dự án có sẵn trên máy chủ. */
const NOW = Date.now(), DAY = 864e5;
const chat = (id, title, over = {}) => ({ id, title, named: true,
  msgs: [{ role: "user", text: title, time: id }, { role: "ai", text: "Đây.", time: id }], ...over });
const at = (n) => NOW - n * DAY;
const P1 = at(20), P2 = at(21), IN_P1 = at(4);
const CHATS = [chat(at(1), "Thực đơn tuần này", { tags: ["nhà"] }), chat(at(2), "Dịch thư mời họp", { tags: ["việc"] }),
  chat(at(3), "Kế hoạch tháng Giêng", { pinned: true }), chat(IN_P1, "Bố cục trang bìa", { project: P1 }),
  chat(at(5), "Chọn phông cho tựa", { project: P1 }), chat(at(6), "Lời giới thiệu", { project: P2 }),
  chat(at(7), "Tin công nghệ sáng nay", { tags: ["Autopilot"] })];
const PROJECTS = [
  { id: P1, name: "Sách ảnh Hà Giang", desc: "Ảnh và chữ cho cuốn sách mùa xuân.", pinned: true, upd: at(1),
    ins: "Viết ngắn.",
    mem: [{ id: 1, content: "Khổ sách 20 × 25 cm" }, { id: 2, content: "Giọng văn ấm, không khoa trương" }],
    ctx: [{ id: 3, name: "Dàn ý.md", kind: "text", text: "Mở đầu\nMùa hoa", chars: 15, size: 15 }] },
  { id: P2, name: "Trang giới thiệu quán", desc: "", pinned: true, upd: at(2) }];
let seeded = false;
const seed = async () => {
  if (seeded) return;
  seeded = true;
  const item = (kind, x) => ({ kind, id: String(x.id), upd: x.upd ?? x.id, data: JSON.stringify(x) });
  const r = await fetch(`${S.base}/api/chats`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ items: [...CHATS.map((c) => item("chat", c)), ...PROJECTS.map((p) => item("project",
      p))] }) });
  ok((await r.json()).results.every((x) => x.ok), "dữ liệu thử vào được máy chủ");
};
await part("3. Thanh bên: đoạn chat gần đây không bị dự án ghim đẩy khuất", async (t) => {
  account();
  await seed();
  await t.load();
  const SEEN = `[...document.querySelectorAll(".sidebar .chat-scroll :is(.sec-btn, .tag-filter, .pj-row, .ct-t)")]
    .filter((e) => !e.parentElement.closest(".fold:not(.open)"))
    .map((e) => (e.matches(".sec-btn") ? "# " : e.matches(".tag-filter") ? "thẻ: " : "") + e.innerText.trim().replace(/\\s+/g, " "))`;
  ok(await t.until(`(${SEEN}).includes("Thực đơn tuần này")`, 15000), "danh sách về đủ");
  const want = ["# Kết quả Autopilot", "Tin công nghệ sáng nay", "# Đã ghim", "Sách ảnh Hà Giang",
    "Trang giới thiệu quán",
    "Kế hoạch tháng Giêng", "# Đoạn chat", "thẻ: Tất cả # nhà 1 # việc 1", "Thực đơn tuần này", "Dịch thư mời họp"];
  ok(same(await t.ev(SEEN), want), "đúng thứ tự, dự án gập, thẻ dưới nhãn Đoạn chat", await t.ev(SEEN));
  const head = (name) => `[...document.querySelectorAll(".sidebar .chat-wrap")].find((e) => e.innerText.includes("${name}"))`;
  const inside = (on) => t.until(`(${SEEN}).includes("Bố cục trang bìa") === ${on}`, 3000);
  await t.click(`${head("Sách ảnh")}.querySelector(".pj-row")`);
  ok(await inside(true), "vào dự án: đoạn chat của nó hiện ra");
  await t.click(`document.querySelector(".sidebar .nav-new")`);
  ok(await inside(false), "rời dự án: gập lại");
  await t.load(`#c=${IN_P1}`);
  ok(await inside(true), "đang mở một đoạn chat của dự án: dự án mở");
  await t.click(`document.querySelector(".sidebar .nav-new")`);
  await inside(false);
  await t.click(`${head("Sách ảnh")}.querySelector(".pj-tg")`);
  await t.load();
  ok(await inside(true), "tự mở thì nhớ sau khi tải lại");
  await t.click(`${head("Sách ảnh")}.querySelector(".pj-tg")`);
  await t.click(`${head("Sách ảnh")}.querySelector(".pj-row")`);
  await sleep(300);
  ok(await inside(false), "tự gập thì giữ gập, kể cả khi vào dự án");
  await t.click(`document.querySelector(".sidebar .nav-new")`);
  await t.click(`[...document.querySelectorAll(".sidebar .tag-chip")].find((b) => b.innerText.includes("việc"))`);
  ok(await t.until(`document.querySelectorAll(".sidebar .ct-t").length === 1`), "bấm thẻ: lọc đúng đoạn chat");
  await t.click(`[...document.querySelectorAll(".sidebar .tag-chip")][0]`);
  if (process.env.SHOTS) for (const w of [1440, 390]) {
    await size(t, w, w < 500 ? 844 : 900);
    await sleep(300);
    if (w < 500) await t.click(`[...document.querySelectorAll("button")].find((b) => /thanh bên/i.test(b.getAttribute("aria-label") ?? "")
      && b.checkVisibility() && !b.closest(".sidebar"))`);
    for (const th of ["light", "dark"]) {
      await t.ev(`document.documentElement.dataset.theme = "${th}"; 1`);
      await sleep(500);
      await t.shot(`3-thanh-ben-${w}-${th}`);
    }
  }
});

await part("4. Bộ não mở ra là đọc được", async (t) => {
  account();
  await t.load("#v=brain");
  const title = `document.querySelector(".bn-title")?.innerText.trim()`;
  ok(await t.until(`${title} === "Về bạn" && /Cách làm việc/.test(document.querySelector(".bw-reader").innerText)`),
    "mở ra ở Về bạn");
  const tabs = await t.ev(`[...document.querySelectorAll(".bw-views [role=tab]")].map((b) => b.innerText.trim() + (b.disabled ? "!" : ""))`);
  ok(same(tabs, ["Ghi chú", "Danh sách", "Hoạt động", "Đồ thị"]), "tab: đọc trước, đồ thị sau cùng", tabs);
  const entry = await t.ev(`[...document.querySelectorAll(".bw-entry .bw-item")].map((b) => b.innerText.trim())`);
  ok(entry.includes("Trang đầu") && !entry.includes("Bộ não"), "lối vào không trùng tên trang", entry);
  ok(await t.ev(`(() => { const l = document.querySelector(".bw-left"), b = l.querySelector(".bw-bk"), g = [...l.querySelectorAll(".bw-grp")].at(-1);
    return !!(g.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), "Chọn hàng loạt ở cuối cột");
  await pics(t, "4-bo-nao");
  await t.click(`[...document.querySelectorAll(".bw-views [role=tab]")].at(-1)`);
  ok(await t.until(`document.querySelector(".bw-graph canvas")?.getBoundingClientRect().width > 300`),
    "Đồ thị vẫn dựng đủ cỡ");
  await sleep(1500);
  await t.shot("4-bo-nao-do-thi");
  await t.ev(`window.dispatchEvent(new CustomEvent("synchro:brain", { detail: { title: "Hà Giang" } })); 1`);
  ok(await t.until(`${title} === "Hà Giang"`), "liên kết tới một ghi chú mở đúng ghi chú đó");
  await t.click(`document.querySelector(".bw-nav button")`);
  ok(await t.until(`${title} === "Về bạn"`), "Lùi về trang trước");
  await t.click(`document.querySelector(".bw-nav .bw-fwd")`);
  await t.until(`${title} === "Hà Giang"`);
  await t.click(`document.querySelector(".bn-more-w > button")`);
  await t.click(`document.querySelector(".bn-more .danger")`);
  await t.until(`!!document.querySelector(".overlay")`);
  await t.click(`[...document.querySelectorAll(".overlay button")].find((b) => b.innerText.trim() === "Xóa")`);
  ok(await t.until(`${title} === "Về bạn"`), "xóa ghi chú đang mở: về ghi chú xem trước nó");
  await size(t, 1024);
  await t.load("#v=brain");
  await t.until(`${title} === "Về bạn"`);
  const wide = `document.querySelector(".bw-main").clientWidth`;
  ok(await t.until(`${wide} > 420`), "1024px: phần đọc đủ rộng", await t.ev(wide));
  await t.shot("4-bo-nao-1024");
  await t.click(`document.querySelector(".bw-rt")`);
  ok(await t.until(`document.querySelector(".bw-right").clientWidth > 200`), "cột liên kết vẫn mở được");
  broken.add("/api/brain");
  await size(t, 390, 844);
  await t.load("#v=brain");
  const retry = `[...document.querySelectorAll(".bw-main [role=alert] button")].find((b) => b.checkVisibility())`;
  ok(await t.until(`!!${retry}`), "điện thoại: tải hỏng thì nói ngay ở phần chính, không trang trắng");
  broken.clear();
  await t.click(retry);
  ok(await t.until(`${title} === "Về bạn"`), "thử lại được");
});

await part("5. Trang một dự án", async (t) => {
  account();
  await seed();
  await t.load();
  await t.until(`document.querySelectorAll(".sidebar .pj-row").length === 2`);
  await t.load(`#v=projects&p=${P1}`);
  await t.until(`!!document.querySelector(".pj-tabbar")`);
  const tab = (n) => `document.querySelectorAll(".pj-tabbar [role=tab]")[${n}]`;
  const tabs = await t.ev(`[...document.querySelectorAll(".pj-tabbar [role=tab]")].map((b) => b.innerText.replace(/\\s+/g, " ").trim())`);
  ok(same(tabs, ["Đoạn chat 2", "Tệp 1", "Hướng dẫn", "Bộ nhớ 2", "Skill"]), "thứ tự thẻ", tabs);
  ok(await t.ev(`/^Cập nhật [^\\n]+$/.test(document.querySelector(".pj-facts").innerText.trim())`),
    "dưới tên chỉ còn ngày cập nhật");
  await pics(t, "5-du-an");
  await t.click(tab(1));
  ok(await t.until(`/Thêm tệp/.test(document.querySelector(".pj-tabbar .btn.dark")?.innerText)
    && /Đã dùng 1%/.test(document.querySelector(".pj-usage").innerText) && !document.querySelector(".pj-bar")`),
      "Tệp: nút Thêm tệp, còn rộng thì không vẽ thanh");
  await t.click(`document.querySelector(".pj-tabbar .btn.dark")`);
  await sleep(300);
  const ways = await t.ev(`[...document.querySelectorAll(".pj-tabbar .ds-acts .menu-item")].map((b) => b.innerText.trim())`);
  ok(same(ways, ["Tải lên từ thiết bị", "Thêm nội dung văn bản", "GitHub"]), "đủ ba cách thêm", ways);
  await t.key("Escape", 27);
  await t.click(`document.querySelector(".pj-hero h1")`);
  await pics(t, "5-du-an-tep");
  await t.click(tab(3));
  await t.until(`document.querySelectorAll(".pj-mem li").length === 2`);
  await pics(t, "5-du-an-bo-nho");
  await t.click(`document.querySelector(".pj-mem li button")`);
  ok(await t.until(`/Xóa mục bộ nhớ này\\?/.test(document.querySelector(".overlay")?.innerText)`),
    "xóa một mục: hỏi lại");
  await t.click(`[...document.querySelectorAll(".overlay button")].find((b) => b.innerText.trim() === "Xóa")`);
  ok(await t.until(`document.querySelectorAll(".pj-mem li").length === 1`), "xóa đúng một mục");
});

await part("6. Artifacts: việc của mình trước", async (t) => {
  account();
  DATA["/api/artifacts"] = { artifacts: ARTS };
  DATA["/api/apps"] = { apps: [{ id: "p1", title: "Sổ chi tiêu", type: "react", visibility: "org", conv: "1",
    ident: "x", created_at: 1,
    updated_at: Date.now(), opens: 12, mine: true, ownerName: "An" }] };
  await t.load("#v=artifacts");
  ok(await t.until(`document.querySelectorAll(".art-tile").length === 4`), "các artifact của mình hiện ngay");
  const y = await t.ev(`Math.round(document.querySelector(".art-tile").getBoundingClientRect().top)`);
  ok(y < 300 && !(await t.ev(`!!document.querySelector("section.st")`)), "không còn khối minh họa phía trên", y);
  const tabs = await t.ev(`[...document.querySelectorAll(".ds-art [role=tab]")].map((b) => b.innerText.trim())`);
  ok(same(tabs, ["Của bạn", "Đã xuất bản"]), "hai thẻ", tabs);
  await pics(t, "6-artifacts");
  const rows = `[...document.querySelectorAll(".art-new .menu-item")]`;
  for (const w of [1440, 390]) {
    await size(t, w, w < 500 ? 844 : 900);
    await sleep(300);
    await t.click(`document.querySelector(".art-new .btn")`);
    await sleep(350);
    const got = await t.ev(`${rows}.map((b) => [b.innerText.trim(), b.getBoundingClientRect().left >= 0 && b.getBoundingClientRect().right <= innerWidth])`);
    ok(same(got, [["Tài liệu", true], ["Trang trình bày", true], ["Thiết kế", true]]),
      `${w}px: ba loại, menu nằm trọn trong màn`, got);
    await t.shot(`6-artifacts-tao-moi-${w}`);
    if (w === 1440) { await t.click(`document.querySelector(".art-new .btn")`); await sleep(300); }
  }
  await t.click(`${rows}[2]`);
  ok(await t.until(`/Synchro Design|Thiết kế/.test(document.querySelector(".composer, .mode-chip, main")?.innerText ?? document.body.innerText)
    && !document.querySelector(".ds-art")`), "chọn Thiết kế: sang trang tạo");
  DATA["/api/artifacts"] = { artifacts: [] };
  await size(t, 1440, 900);
  await t.load("#v=artifacts");
  ok(await t.until(`!!document.querySelector("section.st .st-go")`), "chưa có gì: các mẫu hiện kèm minh họa");
  await pics(t, "6-artifacts-trong");
});
await part("7. Skill của từng mục nằm trong Kho kỹ năng", async (t) => {
  account();
  const old = DATA["/api/plugins"];
  DATA["/api/plugins"] = { ...old, plugins: [OFFICE], studios: { docs: { name: "Bộ văn phòng", skills: 1240,
    autoTotal: 40 },
    slides: { name: "Bộ văn phòng", skills: 3 } } };
  await t.load("#v=skills");
  await t.until(`!!document.querySelector(".pl-row2")`);
  await t.click(`[...document.querySelectorAll(".pl-row2")].find((e) => e.innerText.includes("Bộ văn phòng"))`);
  const keys = `[...document.querySelectorAll(".st-shelves button")]`;
  ok(await t.until(`${keys}.length === 2`), "chi tiết thư viện: đúng các mục nó góp skill",
    await t.ev(`${keys}.map((b) => b.innerText)`));
  ok(await t.ev(`${keys}[0].innerText.replace(/\\s+/g, " ").includes("Tài liệu 1.240")`), "kèm số skill",
    await t.ev(`${keys}[0].innerText`));
  await pics(t, "7-thu-vien");
  await t.click(`${keys}[0]`);
  ok(await t.until(`document.querySelectorAll(".st-shelf-row").length === 3`), "mở danh sách của mục Tài liệu");
  await pics(t, "7-skill-cua-muc");
  await t.click(`document.querySelector(".st-shelf-row .lnk")`);
  ok(await t.until(`/Hoàn tác/.test(document.querySelector(".st-shelf-row").innerText)`) && sent.length === 1,
    "bỏ khỏi mục, có Hoàn tác");
  await t.click(`document.querySelector(".st-shelf-row .lnk")`);
  ok(await t.until(`/Bỏ khỏi mục này/.test(document.querySelector(".st-shelf-row").innerText)`) && sent.length === 2,
    "hoàn tác được");
  await t.key("Escape", 27);
  ok(await t.until(`!document.querySelector(".st-shelf") && !!document.querySelector(".pl-modal")`),
    "Esc chỉ đóng danh sách, chi tiết ở lại");
  DATA["/api/plugins"] = { ...old, plugins: [], catalogInstalled: { libraries: 40, skills: 900 } };
  await t.load("#v=skills");
  await t.click(`[...document.querySelectorAll(".cz-page [role=tab], .cz-page button")].find((b) => b.innerText.trim() === "Của bạn")`);
  ok(await t.until(`${keys}.length === 3`), "chưa có thư viện riêng: vẫn mở được cả ba mục");
  DATA["/api/plugins"] = old;
});

await part("8. Bảng lệnh mở ra ở đoạn chat của mình", async (t) => {
  account();
  await seed();
  DATA["/api/tasks"] = { tasks: [{ id: "t1", title: "Tin công nghệ mỗi sáng", prompt: "Tóm tắt tin chip mới",
    enabled: true,
    schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" }, model: null, next_run_at: Date.now() + 36e5,
      last_run_at: null,
    created_at: 1, runs: 0, browser: "auto", memory: false, email: false, wait_since: null, retries: 0, last: null,
      pending: 0,
    engine: "chat", sid: null, relogin: null, effort: null, send: false, acts: [] }], limits: {} };
  DATA["/api/caps"] = { caps: { browse: true, net: true, code: true }, locks: {} };
  DATA["/api/browser/ext"] = { allowed: true, connected: true, devices: [] };
  DATA["/api/tasks/fires"] = { fires: [] };
  DATA["/api/tasks/t1/runs"] = { runs: [] };
  DATA["/api/autopilot"] = { items: [], unread: 0, total: 0 };
  await t.load();
  await t.until(`document.querySelectorAll(".sidebar .ct-t").length > 2`);
  const openPal = async () => {
    await t.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true })); 1`);
    await t.until(`document.querySelectorAll(".pal .s-row").length > 3`);
  };
  await openPal();
  const GROUPS = `(() => { const o = []; for (const e of document.querySelectorAll(".pal :is(.pal-g, .pal-t)")) {
    if (e.matches(".pal-g")) o.push([e.innerText.trim(), []]); else o.at(-1)[1].push(e.innerText.trim()); } return o; })()`;
  const g = await t.ev(GROUPS);
  ok(same(g.map((x) => x[0]), ["Gần đây", "Thao tác", "Đi tới"]), "ba nhóm theo thứ tự", g);
  ok(g[0][1].length === 6 && g[0][1][0].startsWith("Thực đơn tuần này"), "sáu đoạn chat mới nhất", g[0][1]);
  ok(g[1][1][0] === "Đoạn chat mới" && g[1][1].length === 4, "bốn thao tác", g[1][1]);
  ok(["Autopilot", "Kho kỹ năng", "Connectors", "Artifacts", "Speech", "Dự án", "Bộ não",
    "Cài đặt"].every((x) => g[2][1].includes(x)),
    "đủ các trang", g[2][1]);
  await pics(t, "8-bang-lenh");
  const typed = async (x) => { await t.ev(`(() => { const i = document.querySelector(".pal input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "${x}");
    i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`); await sleep(500); return t.ev(GROUPS); };
  const job = await typed("tin cong nghe");
  ok(job.some((x) => x[0] === "Autopilot" && x[1][0].startsWith("Tin công nghệ mỗi sáng"))
    && job.some((x) => x[0] === "Đoạn chat" && x[1][0].startsWith("Tin công nghệ sáng nay")),
      "gõ chữ: việc và đoạn chat kết quả", job);
  ok((await typed("giao dien"))[0]?.[0] === "Lệnh", "gõ chữ: lệnh vẫn đứng đầu như trước");
  const note = await typed("ha giang");
  ok(note.some((x) => x[0] === "Bộ não" && x[1].some((y) => /về Hà Giang và Sách ảnh/.test(y) && !/\[\[|\]\]/.test(y))),
    "ghi chú: chữ của liên kết, không có dấu ngoặc", note);
  await typed("tin cong nghe moi");
  await t.click(`[...document.querySelectorAll(".pal .s-row")].find((b) => b.innerText.includes("mỗi sáng"))`);
  ok(await t.until(`/Tin công nghệ mỗi sáng/.test(document.querySelector(".au-row[aria-current=true]")?.innerText)
    && /Tóm tắt tin chip mới/.test(document.body.innerText)`), "mở đúng việc đó ở trang Autopilot",
      await t.ev("document.body.innerText.slice(200, 900)"));
});

await part("9. Điện thoại: chỗ chạm cao 44px", async (t) => {
  account();
  await seed();
  await size(t, 390, 844);
  await t.P("Emulation.setTouchEmulationEnabled", { enabled: true });
  const low = (sel) => t.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => {
    const after = getComputedStyle(e, "::after");
    return Math.max(e.getBoundingClientRect().height, after.position === "absolute" ? parseFloat(after.height) || 0 : 0) < 43.5;
  }).map((e) => e.innerText.trim()).slice(0, 5)`);
  for (const [at, sel] of [["#v=artifacts", ".art-new > .btn, .ds-art .ds-seg > button, .ds-art .ds-search"],
    ["#v=brain", ".bw-views button, .bw-item"], [`#v=projects&p=${P1}`, ".pj-tabbar .ds-seg > button"],
    ["", ".sidebar :is(.chat-item, .tag-chip, .sec-btn)"]]) {
    await t.load(at);
    await t.until(`document.querySelectorAll(${JSON.stringify(sel)}).length > 1`);
    const l = await low(sel);
    ok(!l.length, `${at || "thanh bên"}: đủ 44px`, l);
  }
});

ok(!H.errors.length, "trang không có lỗi script", H.errors.join(" | "));
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
