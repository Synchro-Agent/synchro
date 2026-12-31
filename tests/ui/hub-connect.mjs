// Kho kỹ năng và Cài đặt → Connectors không cần máy chủ Synchro: thành phần giao diện THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Gói nhiều skill: "Thêm tất cả" là một yêu cầu; xem trước một skill rồi Hủy thì danh sách chọn còn nguyên; thêm một
//   skill xong thì quay lại chọn tiếp.
// - Esc trong menu chỉ đóng menu đó, không đóng Cài đặt. Tìm ra skill nằm trong thư viện; không có gì thì nói rõ.
// - Quay lại tab thì đọc lại danh sách (skill vừa tắt ở tab khác).
// - Chi tiết một skill: mọi nút ở chân hộp thấy trọn, cả màn 390px.
// - Connectors: thẻ đầu không dính vào chữ phía trên; đổi mà lỗi thì thẻ về trạng thái cũ, danh sách còn nguyên;
//   thêm connector thì cuộn tới thẻ mới, kể cả ở trang khác; nhãn quyền hiện trọn chữ ở cả hai ngôn ngữ, cả màn 390px.
// - Lưu lời dặn thành skill: tên đề xuất giữ đủ chữ. Dự án → thêm từ GitHub: đọc trạng thái hỏng thì có nút thử lại.
// Chạy tay: node tests/ui/hub-connect.mjs   SHOTS=<thư mục>: giữ ảnh (1440 / 390, sáng / tối, hai ngôn ngữ).
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

const JSZip = createRequire(path.join(process.cwd(), "package.json"))("jszip");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { SkillHub } from "./ui/pluginsui";
import { ConnectorsPanel } from "./ui/connectorsui";
import { ProjectPage } from "./ui/projects";
import { SaveSkillModal } from "./ui/saveskill";
import { installA11y } from "./ui/a11y";
import { AppCtx } from "./ui/store";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
installA11y();
window.__say = []; window.__esc = 0;
window.addEventListener("keydown", (e) => { if (e.key === "Escape") window.__esc++; });
const ME = { id: "U1", email: "a@x.test", name: "An", isAdmin: false, role: "member", methods: [], createdAt: 1,
  emailVerified: true, perms: { features: { skills: true, connectors: true } } };
function App() {
  useLangReady();
  const [v, go] = useState("none");
  window.go = go;
  const app = { say: (m) => window.__say.push(m), me: ME, setMe() {}, confirm: (a, b, c, f) => f(),
    ask() {}, close() {},
    allow: () => true, openSettings() {} };
  return <AppCtx.Provider value={app}><I18n />
    {v === "conn" ? <div className="overlay"><div className="modal settings sy-settings"><div className="s-body">
      <header className="sy-sbody-h"><h2>Connectors</h2></header><ConnectorsPanel /></div></div></div>
      : v === "hub" ? <div style={{ maxWidth: 860, margin: "0 auto", padding: 20 }}><SkillHub /></div>
      : v === "save" ? <SaveSkillModal rules={[window.rule]} onClose={() => {}} onDone={() => {}} />
      : v === "gh" ? <ProjectPage proj={{ id: 5, name: "Dự án", upd: 1, ins: "", mem: [], ctx: [] }} chats={[]}
        composer={null} patch={() => {}} onBack={() => {}} onOpenChat={() => {}} onEdit={() => {}} onDelete={() => {}}
        onChats={() => {}} say={app.say} /> : null}
  </AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/skills.css", "ui/styles/settings.css", "ui/styles/projects.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- API đóng vai
const NOW = new Date().toISOString();
const skill = (name, o = {}) => ({ name, description: `Dùng khi cần ${name}.`, enabled: true, version: 1, versions: [1],
  updated_at: NOW, fileCount: 1, warnings: [], useCount: 0, lastUsed: null, scripts: 0, ...o });
const lib = { id: "L1", scope: "personal", slug: "bo-van-phong", catalogId: null, name: "Bộ văn phòng",
  description: "Việc giấy tờ.", author: "An", license: "MIT", licenseOk: true, enabled: true, mine: true, studio: null,
  skills: ["kit-one", "kit-two"].map((name) => ({ name, description: "Mô tả.", enabled: true })), skillCount: 2,
  repo: "a/b", ref: "main", sha: "abc", createdAt: 1, updatedAt: 1, size: 1000, files: 2 };
const tool = (name, readOnly, perm) => ({ name, title: name, description: "Mô tả công cụ.", readOnly,
  destructive: false,
  perm });
const conn = (i, o = {}) => ({ id: `c${i}`, name: `Dịch vụ ${i}`, url: `https://s${i}.example.com/mcp`,
  host: `s${i}.example.com`, dir: null, enabled: true, status: "ok", error: null, serverName: null, auth: "none",
  tools: [tool("list_notes", true, "allow"), tool("create_note", false, "chat")], checkedAt: 1, adminBlocked: false,
  settings: { chat: true, projects: true, newTools: "auto", destructive: false, maxCalls: 0 }, ...o });
let S;
const reset = () => { S = { skills: [skill("bao-cao-tuan"), skill("email-khach")], conns: [1, 2, 3].map((i) => conn(i)),
  sent: [], down: false, choices: ["mot", "hai", "ba"] }; };
reset();
const choice = (n) => ({ dir: `goi/${n}`, name: n, description: `Skill ${n}.`,
  exists: S.skills.some((s) => s.name === n) });
const route = async (m, p, req, raw) => {
  const type = req.headers["content-type"] ?? "";
  if (type.startsWith("multipart/")) {
    const fd = await new Response(raw, { headers: { "content-type": type } }).formData();
    const get = (k) => fd.getAll(k).filter((x) => typeof x === "string");
    S.sent.push({ m, p, all: get("all"), pick: get("pick")[0], dry: !!get("dry").length });
    const names = get("all").length ? get("all") : get("pick");
    if (get("dry").length) {
      if (!names.length) return { choices: S.choices.map(choice) };
      const n = names[0].split("/").pop();
      return { preview: { name: n, description: `Skill ${n}.`, body: "Làm việc.", files: [], warnings: [], tokens: 9,
        exists: false, version: 1, pick: names[0] } };
    }
    const saved = names.map((d) => skill(d.split("/").pop()));
    S.skills.push(...saved);
    return get("all").length ? { saved: saved.map((s) => ({ name: s.name, version: 1, created: true })), failed: [] }
      : { skill: saved[0], created: true };
  }
  const j = raw.length ? JSON.parse(raw.toString()) : {};
  if (m !== "GET") S.sent.push({ m, p, j });
  if (p === "/api/github") return S.down ? { status: 503, error: "Đang khởi động lại." }
    : { configured: true, allowed: true, linked: false, login: null };
  if (p === "/api/skills") return { skills: S.skills };
  if (p.startsWith("/api/skills/")) {
    return { skill: { ...S.skills.find((x) => p.endsWith(x.name)), body: "Làm việc.", files: [], studio: null } };
  }
  if (p === "/api/plugins") return { plugins: [lib], directory: [], admin: false, canInstall: true, studios: {} };
  if (p === "/api/connectors" && m === "GET") return S.down ? { status: 500, error: "Lỗi máy chủ." }
    : { connectors: S.conns, policy: { custom: true, allowed: [], destructive: true },
      composio: { state: "unlinked", manageUrl: "https://example.com", connector: null } };
  if (p === "/api/connectors") {
    const c = conn(S.conns.length + 1, { name: j.name, url: j.url });
    S.conns = [...S.conns, c];
    return { connectors: S.conns, connector: c };
  }
  if (p.startsWith("/api/connectors/")) {
    return S.down ? { status: 500, error: "Lỗi máy chủ." } : { connectors: S.conns };
  }
  return {};
};
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2" };
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), parts = [];
  for await (const c of req) parts.push(c);
  if (u.pathname.startsWith("/b/") || u.pathname.startsWith("/fonts/")) {
    const f = u.pathname.startsWith("/b/") ? path.join(bundle.dir, u.pathname.slice(3))
      : path.join("public", u.pathname);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "text/plain" });
    return res.end(fs.readFileSync(f));
  }
  if (u.pathname.startsWith("/api/")) {
    const { status = 200, ...j } = await route(req.method, u.pathname, req, Buffer.concat(parts));
    res.writeHead(status, { "content-type": "application/json" });
    return res.end(JSON.stringify(j));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style>
    <body><script>localStorage.setItem("p:uilang", '"${u.searchParams.get("lang") === "en" ? "en" : "vi"}"')</script>
    <div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const SHOTS = process.env.SHOTS;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9683), name: "hub-connect", shots: SHOTS });

let seq = 0, onLoad = () => {};
t.on("Page.loadEventFired", () => onLoad());
const open = async (view, lang = "vi") => {
  // Đợi trang mới tải xong rồi mới hỏi: câu hỏi gửi đúng lúc trang cũ bị thay thì Chrome không bao giờ trả lời.
  const loaded = new Promise((y) => { onLoad = y; });
  await t.P("Page.navigate", { url: `${base}/?lang=${lang}&n=${++seq}` });
  await loaded;
  await t.until("window.ready"); await t.ev(`go(${JSON.stringify(view)})`);
  if (view !== "conn" && view !== "hub") return void await sleep(500);
  await t.until(view === "conn" ? `!!document.querySelector(".cn-card")` : `!!document.querySelector(".pl-row2")`);
  await sleep(500);
};
const snap = async (name) => {
  if (!SHOTS) return;
  for (const th of ["light", "dark"]) { await t.theme(th); await sleep(250); await t.shot(`${name}-${th}`); }
  await t.theme("light");
};
const text = (sel) => t.ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ""`);
const count = (sel) => t.ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const esc = async (sel) => {
  await t.ev("window.__esc = 0"); await t.key("Escape", "Escape", 27);
  return await t.until(`!document.querySelector(${JSON.stringify(sel)})`, 2000) && await t.ev("window.__esc") === 0;
};
const press = async (sel, has = "") => {
  const hit = await t.ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})]
    .find((x) => x.textContent.includes(${JSON.stringify(has)})); e?.click(); return !!e; })()`);
  if (!hit) throw new Error(`không thấy ${sel} ${has}`);
  await sleep(350);
};
const fill = (sel, v) => t.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)});
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(v)});
  e.dispatchEvent(new Event("input", { bubbles: true })); })()`).then(() => sleep(300));
const zip = new JSZip();
for (const n of S.choices) zip.file(`goi/${n}/SKILL.md`, `---\nname: ${n}\ndescription: Skill ${n}.\n---\nLàm.`);
const pack = path.join(bundle.dir, "goi.zip");
fs.writeFileSync(pack, await zip.generateAsync({ type: "nodebuffer" }));
const upload = async () => {
  await t.P("DOM.enable");
  const { root } = await t.P("DOM.getDocument");
  const { nodeId } = await t.P("DOM.querySelector",
    { nodeId: root.nodeId, selector: `input[type=file][accept=".zip,.md"]` });
  await t.P("DOM.setFileInputFiles", { nodeId, files: [pack] });
  await t.until(`!!document.querySelector(".sk-choice")`, 8000);
  await sleep(200);
};

try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    console.log(`${w}px`);
    await t.size(w, h, w < 500);
    reset(); await open("hub");
    await upload();
    await snap(`hub-choose-${w}`);
    await press(".sk-choice .btn");
    ok(await count(".sk-choice") === 0 && /Làm việc/.test(await text(".sk-modal")), "xem trước một skill của gói");
    await press(".sk-modal .sk-actions .btn");
    ok(await count(".sk-choice") === 3, "Hủy bản xem trước: danh sách chọn còn nguyên");
    await press(".sk-choice .btn"); await press(".sk-modal .sk-actions .btn.dark");
    await t.until(`!!document.querySelector(".sk-choice")`, 5000);
    ok(/Đã thêm/.test(await text(".sk-choice")) && /\(2\)/.test(await text(".sk-actions .btn.dark")),
      "thêm một skill rồi quay lại, còn hai skill", await text(".sk-modal"));
    S.sent.length = 0;
    await press(".sk-actions .btn.dark"); await t.until(`!document.querySelector(".sk-choice")`, 5000);
    ok(S.sent.length === 1 && S.sent[0].all.join() === "goi/hai,goi/ba", "Thêm tất cả: một yêu cầu cho cả gói", S.sent);

    await fill(".pl-search input", "kit-two");
    ok(/Bộ văn phòng/.test(await text(".pl-row2")), "tìm tên skill ra thư viện chứa nó", await text(".hub-empty"));
    await fill(".pl-search input", "zzzz");
    ok(/zzzz/.test(await text(".hub-empty")) && await count(".pl-row2") === 0, "không có gì: nói rõ",
      await text(".hub-empty"));
    await snap(`hub-none-${w}`);
    await fill(".pl-search input", "");
    await press(".pl-add"); const menu = await count(".menu.pl-menu");
    ok(menu === 1 && await esc(".menu.pl-menu"), "Esc chỉ đóng menu Thêm", menu);
    await press(".pl-more .icon-btn");
    ok(await count(".menu.pl-menu") === 1 && await esc(".menu.pl-menu"), "Esc chỉ đóng menu của thư viện");
    const off = await count(".pl-row2.off");
    S.skills = S.skills.map((s) => ({ ...s, enabled: false }));
    await sleep(3200); await t.ev("window.dispatchEvent(new Event('focus'))");
    ok(await t.until(`document.querySelectorAll(".pl-row2.off").length === ${off + S.skills.length}`, 4000),
      "quay lại tab: thấy skill vừa tắt ở nơi khác",
      [off, await count(".pl-row2.off")]);

    reset(); S.conns = Array.from({ length: 12 }, (_, i) => conn(i + 1));
    await open("conn");
    await snap(`conn-list-${w}`);
    const gap = await t.ev(`document.querySelector(".cpo-card").getBoundingClientRect().top
      - document.querySelector(".adm-head").getBoundingClientRect().bottom`);
    ok(gap >= 12, "thẻ đầu tiên cách phần giới thiệu phía trên", gap);
    await press(".cn-list .cn-more .icon-btn");
    await snap(`conn-menu-${w}`);
    ok(await count(".cn-list .cn-card .menu") === 1 && await esc(".cn-list .cn-card .menu"),
      "Esc chỉ đóng menu của connector");
    S.down = true;
    await press(".cn-list .cn-card [role=switch]"); await sleep(300);
    const on = await t.ev(`document.querySelector(".cn-list .cn-card [role=switch]").getAttribute("aria-checked")`);
    ok(await count(".cn-list .cn-card") === 10 && on === "true"
      && (await t.ev("window.__say.at(-1)")).includes("Lỗi máy chủ"),
      "đổi hỏng: danh sách còn, thẻ về như cũ, có báo lỗi", [await count(".cn-card"), on]);
    S.down = false;
    await press(".cn-bar .btn");
    await t.until(`!!document.querySelector(".cn-modal input, .sk-modal input, .cn-custom input")`, 4000);
    await t.ev(`(() => { const l = [...document.querySelectorAll("input")].filter((e) => e.type === "text"
      || e.type === "url"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      [["Kho hàng"], ["https://kho.example.com/mcp"]].forEach(([v], i) => { set.call(l[i], v);
        l[i].dispatchEvent(new Event("input", { bubbles: true })); }); })()`);
    await sleep(200);
    await press(".btn.dark", "Thêm");
    await t.until(`!!document.querySelector('[data-conn="c13"]')`, 5000); await sleep(600);
    // Phần đầu của thẻ (tên, công tắc) phải thật sự nhìn thấy, không nằm dưới tiêu đề của hộp Cài đặt.
    const seen = await t.ev(`(() => { const c = document.querySelector('[data-conn="c13"]');
      const r = c.querySelector(".cn-card-h").getBoundingClientRect();
      return c.contains(document.elementFromPoint(r.left + 80, r.top + 12)); })()`);
    ok(seen, "connector mới nằm trong tầm nhìn dù ở trang khác");
    await snap(`conn-new-${w}`);
    // Tên đề xuất của skill: chữ có dấu không bị nhầm với từ đệm không dấu; câu gõ không dấu vẫn bỏ từ đệm.
    for (const [rule, name] of [["Từ giờ luôn viết báo cáo tuần theo mẫu này", "viet-bao-cao-tuan-theo"],
      ["tu gio luon viet email that ngan", "viet-email-that-ngan"],
      ["Always answer with short tables", "answer-short-tables"]]) {
      await t.ev(`window.rule = ${JSON.stringify(rule)}; go("none")`); await sleep(150);
      await t.ev(`go("save")`); await sleep(250);
      const got = await t.ev(`document.querySelector(".ss-modal input:not([type=checkbox])").value`);
      ok(got === name, `tên đề xuất cho “${rule}”`, got);
    }
    reset(); S.down = true;
    await open("gh");
    await press("button", "Ngữ cảnh"); await press("button", "Thêm ngữ cảnh"); await press(".menu-item", "GitHub");
    await t.until(`!!document.querySelector(".gh-imp .api-err")`, 4000);
    ok(!/Đang kiểm tra/.test(await text(".gh-imp")) && !/chưa cấu hình/.test(await text(".gh-imp")),
      "trạng thái GitHub đọc hỏng: nói vậy, không ghi đang kiểm tra mãi", await text(".gh-imp"));
    await snap(`gh-fail-${w}`);
    S.down = false; await press(".gh-imp .api-err .btn");
    ok(await count(".gh-imp .api-err") === 0 && /Kết nối GitHub/.test(await text(".gh-imp .modal-foot")),
      "Thử lại thì đi tiếp được", await text(".gh-imp"));
    for (const lang of ["vi", "en"]) {
      S.conns = [conn(1)]; await open("conn", lang);
      await press(".cn-list .cn-card-main");
      const cut = await t.ev(`[...document.querySelectorAll(".dd.cn-perm")].map((e) => {
        const v = e.querySelector(".dd-v") ?? e;
        return { t: v.textContent, cut: v.scrollWidth > v.clientWidth + 1 }; })`);
      ok(cut.length >= 5 && cut.every((x) => !x.cut), `nhãn quyền hiện trọn chữ (${lang})`, cut);
      await snap(`conn-open-${w}-${lang}`);
      // Lần kiểm tra sau hỏng nhưng connector vẫn chạy: câu báo và lý do là một đoạn liền, không tách thành hai cột.
      S.conns = [conn(1, { lastError: "Không kết nối được tới s1.example.com." })]; await open("conn", lang);
      const warn = await t.ev(`(() => { const a = [...document.querySelectorAll(".cn-warnt span span")]
        .map((e) => e.getClientRects()); if (a.length !== 2) return null;
        const end = a[0][a[0].length - 1], next = a[1][0], box = document.querySelector(".cn-warnline");
        return { flows: Math.abs(next.top - end.top) < 4 ? next.left - end.right : next.left - a[0][0].left,
          rows: new Set([...a[0], ...a[1]].map((r) => Math.round(r.top))).size,
          wide: box.scrollWidth - box.clientWidth }; })()`);
      ok(warn && warn.flows > -2 && warn.flows < 8 && warn.rows <= (w < 700 ? 4 : 2) && warn.wide <= 0,
        `connector lỗi lần kiểm tra sau: lý do nối ngay sau câu báo (${lang})`, warn);
      await snap(`conn-warn-${w}-${lang}`);
      reset(); await open("hub", lang);
      await press(".pl-row2 b button", "bao-cao-tuan");
      const btns = await t.ev(`(() => { const m = document.querySelector(".sk-modal"), b = m.getBoundingClientRect();
        return [...m.querySelectorAll("button")].map((e) => [e.textContent, e.getBoundingClientRect()])
          .map(([n, r]) => [n, Math.round(r.left - b.left), Math.round(b.right - r.right)]); })()`);
      ok(btns.length > 3 && btns.every(([, l, r]) => l >= 8 && r >= 8),
        `chi tiết skill: mọi nút (kể cả Xóa) nằm trọn trong hộp (${lang})`, btns);
      await snap(`hub-detail-${w}-${lang}`);
    }
  }
} catch (e) {
  ok(false, "chạy hết bài", [e.message, t.logs.slice(-3), await t.ev("document.body.innerText.slice(0, 300)")]);
} finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
