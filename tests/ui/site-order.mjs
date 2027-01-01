// Thứ tự các trang, trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next:
// - Kho kỹ năng và Connectors là trang riêng; địa chỉ cũ của Cài đặt (#s=, ?settings=) vẫn mở đúng chỗ.
// - Cài đặt: việc của mình trước, việc của quản trị viên thành nhóm riêng ở cuối; model và khóa chung gom một mục.
// - Thanh bên: dự án ghim gập lại để thấy đoạn chat gần đây; thẻ lọc nằm dưới nhãn Đoạn chat.
// - Bộ não mở ra là đọc được: trang Về bạn trước, đồ thị ở tab cuối.
// - Một dự án: việc và tệp trước, bộ nhớ xóa ngay tại hàng.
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
const node = (id, title, kind, over = {}) => ({ id, title, kind, tags: [], created: Date.now() - 1e7, links: 2, ...over });
const BRAIN = { nodes: [node("1", "Quy tắc hàng đầu", "rule"), node("2", "Bộ não", "hub"), node("3", "Về bạn", "about"),
  node("4", "Mục lục", "index"), node("5", "Hoạt động bộ não", "log"), node("6", "Sách ảnh", "topic"), node("7", "Hà Giang", "entity")],
edges: [{ s: "3", t: "6" }, { s: "6", t: "7" }, { s: "2", t: "3" }],
stats: { notes: 7, links: 3, chats: 2, topics: 1, entities: 1, maps: 0, pending: 0, failed: 2, memories: 3, learnedAt: Date.now(),
  gardenAt: null }, cfg: { gen: true, sens: false, autoIns: true } };
const brain = (u) => {
  if (u.pathname === "/api/brain/note") {
    const title = u.searchParams.get("title"), n = BRAIN.nodes.find((x) => x.title === title) ?? node("x", title, "note");
    return { note: { ...n, body: `Bạn đang làm [[Sách ảnh]] về [[Hà Giang]].\n\n## Cách làm việc\n\n- Thích câu ngắn, rõ ý`, createdAt: 1,
      updatedAt: Date.now(), editable: true, generated: true, props: {} }, outgoing: [{ title: "Sách ảnh", exists: true }],
    backlinks: [], unlinked: [], similar: [] };
  }
  if (u.pathname !== "/api/brain") return null;
  return u.searchParams.has("tags") ? { tags: [] } : u.searchParams.has("log") ? { log: [] }
    : u.searchParams.has("table") ? { rows: [] } : BRAIN;
};
S.extra = async (q, w, u) => {
  const j = q.method === "GET" && (DATA[u.pathname] ?? brain(u));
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
  { id: P1, name: "Sách ảnh Hà Giang", desc: "Ảnh và chữ cho cuốn sách mùa xuân.", pinned: true, upd: at(1), ins: "Viết ngắn.",
    mem: [{ id: 1, content: "Khổ sách 20 × 25 cm" }, { id: 2, content: "Giọng văn ấm, không khoa trương" }],
    ctx: [{ id: 3, name: "Dàn ý.md", kind: "text", text: "Mở đầu\nMùa hoa", chars: 15, size: 15 }] },
  { id: P2, name: "Trang giới thiệu quán", desc: "", pinned: true, upd: at(2) }];
const seed = async () => {
  const item = (kind, x) => ({ kind, id: String(x.id), upd: x.upd ?? x.id, data: JSON.stringify(x) });
  const r = await fetch(`${S.base}/api/chats`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ items: [...CHATS.map((c) => item("chat", c)), ...PROJECTS.map((p) => item("project", p))] }) });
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
  const want = ["# Kết quả Autopilot", "Tin công nghệ sáng nay", "# Đã ghim", "Sách ảnh Hà Giang", "Trang giới thiệu quán",
    "Kế hoạch tháng Giêng", "# Đoạn chat và tác vụ", "thẻ: Tất cả # nhà 1 # việc 1", "Thực đơn tuần này", "Dịch thư mời họp"];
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
  ok(await t.until(`${title} === "Về bạn" && /Cách làm việc/.test(document.querySelector(".bw-reader").innerText)`), "mở ra ở Về bạn");
  const tabs = await t.ev(`[...document.querySelectorAll(".bw-views [role=tab]")].map((b) => b.innerText.trim() + (b.disabled ? "!" : ""))`);
  ok(same(tabs, ["Ghi chú", "Danh sách", "Hoạt động", "Đồ thị"]), "tab: đọc trước, đồ thị sau cùng", tabs);
  const entry = await t.ev(`[...document.querySelectorAll(".bw-entry .bw-item")].map((b) => b.innerText.trim())`);
  ok(entry.includes("Trang đầu") && !entry.includes("Bộ não"), "lối vào không trùng tên trang", entry);
  ok(await t.ev(`(() => { const l = document.querySelector(".bw-left"), b = l.querySelector(".bw-bk"), g = [...l.querySelectorAll(".bw-grp")].at(-1);
    return !!(g.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), "Chọn hàng loạt ở cuối cột");
  await pics(t, "4-bo-nao");
  await t.click(`[...document.querySelectorAll(".bw-views [role=tab]")].at(-1)`);
  ok(await t.until(`document.querySelector(".bw-graph canvas")?.getBoundingClientRect().width > 300`), "Đồ thị vẫn dựng đủ cỡ");
  await sleep(1500);
  await t.shot("4-bo-nao-do-thi");
  await t.ev(`window.dispatchEvent(new CustomEvent("synchro:brain", { detail: { title: "Hà Giang" } })); 1`);
  ok(await t.until(`${title} === "Hà Giang"`), "liên kết tới một ghi chú mở đúng ghi chú đó");
  await t.click(`document.querySelector(".bw-nav button")`);
  ok(await t.until(`${title} === "Về bạn"`), "Lùi về trang trước");
});

await part("5. Trang một dự án", async (t) => {
  account();
  await seed();
  await t.load(`#v=project&p=${P1}`);
  if (!(await t.until(`!!document.querySelector(".pj-tabbar")`, 4000))) {
    await t.click(`[...document.querySelectorAll(".sidebar .pj-row")].find((e) => e.innerText.includes("Sách ảnh"))`);
  }
  await t.until(`!!document.querySelector(".pj-tabbar")`);
  const tab = (n) => `document.querySelectorAll(".pj-tabbar [role=tab]")[${n}]`;
  const tabs = await t.ev(`[...document.querySelectorAll(".pj-tabbar [role=tab]")].map((b) => b.innerText.replace(/\\s+/g, " ").trim())`);
  ok(same(tabs, ["Đoạn chat 2", "Tệp 1", "Hướng dẫn", "Bộ nhớ 2", "Skill"]), "thứ tự thẻ", tabs);
  ok(await t.ev(`/^Cập nhật [^\\n]+$/.test(document.querySelector(".pj-facts").innerText.trim())`), "dưới tên chỉ còn ngày cập nhật");
  await pics(t, "5-du-an");
  await t.click(tab(1));
  ok(await t.until(`/Thêm tệp/.test(document.querySelector(".pj-tabbar .btn.dark")?.innerText)
    && /Đã dùng 1%/.test(document.querySelector(".pj-usage").innerText) && !document.querySelector(".pj-bar")`), "Tệp: nút Thêm tệp, còn rộng thì không vẽ thanh");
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
  ok(await t.until(`/Xóa mục bộ nhớ này\\?/.test(document.querySelector(".overlay")?.innerText)`), "xóa một mục: hỏi lại");
  await t.click(`[...document.querySelectorAll(".overlay button")].find((b) => b.innerText.trim() === "Xóa")`);
  ok(await t.until(`document.querySelectorAll(".pj-mem li").length === 1`), "xóa đúng một mục");
});

ok(!H.errors.length, "trang không có lỗi script", H.errors.join(" | "));
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
