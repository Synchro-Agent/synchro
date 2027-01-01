// Autopilot và thẻ Composio không cần máy chủ Synchro: thành phần giao diện THẬT (AutopilotPage, ConnectorsPanel) đóng
// gói bằng webpack (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Việc mới hẹn "Một lần" mà để trống ngày: không gửi gì lên máy chủ, nhắc chọn ngày giờ.
// - Dừng việc đang chạy từ khung đọc: đúng lượt đó dừng, ghi "bạn đã dừng", không phải lỗi. Xóa việc đang chạy thì hộp
//   hỏi nói lượt đang chạy dừng lại.
// - Việc một lần đang chờ Chrome: công tắc đang bật, gạt là thôi chờ.
// - Bấm Chạy lại rồi sang chỗ khác khi máy chủ chưa trả lời: việc vẫn chạy, không kéo người dùng về.
// - Kết quả của hành động đã duyệt không có nút "Chạy lại" (nút đó chạy cả việc mẹ); kết quả thường thì có.
// - Đăng nhập Composio bị từ chối: thẻ Composio ghi lý do khi mở lại trang.
// - Việc chạy lỗi: dòng "Cần bạn" ghi đúng lý do kèm nút "Chạy lại"; mở ra lý do là tiêu đề, không lặp lại. Kết quả quá
//   cũ không bị coi là lỗi.
// Chạy tay: node tests/ui/autopilot-offline.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AutopilotPage } from "./ui/autopilot/page";
import { ConnectorsPanel } from "./ui/connectorsui";
import { AppCtx } from "./ui/store";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
window.__say = []; window.__confirm = [];
const say = (m) => window.__say.push(m);
const ME = { id: "U1", email: "a@x.test", name: "An", avatar: null, isAdmin: false, role: "member", hasPassword: true,
  methods: [], createdAt: 1, perms: { features: { code: false, chrome: true } } };
function App() {
  const [v, go] = useState("none");
  window.go = go;
  // Hộp hỏi xác nhận: ghi lại lời hỏi rồi đồng ý luôn, như người dùng bấm nút đồng ý.
  const confirm = (title, text, label, f) => { window.__confirm.push({ title, text, label }); f(); };
  const app = { say, me: ME, setMe() {}, confirm, ask() {}, upgrade() {}, goCode() {}, exportData() {}, wipe() {},
    close() {}, logout() {}, openSettings() {} };
  return <AppCtx.Provider value={app}>
    {v === "ap" ? <AutopilotPage say={say} onOpenChat={() => {}} onAt={() => {}} /> : v === "cn"
      ? <ConnectorsPanel /> : null}
  </AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/skills.css", "ui/styles/settings.css",
  "ui/styles/autopilot.css", "ui/styles/autopilot-job.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- API đóng vai
const NOW = Date.now(), HCM = "Asia/Ho_Chi_Minh";
const task = (id, title, o) => ({ id, title, prompt: "Làm việc.", model: null, enabled: true, next_run_at: null,
  last_run_at: NOW - 60_000, created_at: NOW - 86_400_000, runs: 1, browser: "auto", memory: true, email: false,
  wait_since: null, retries: 0, last: null, pending: 0, engine: "chat", sid: null,
  schedule: { kind: "daily", time: "08:00", tz: HCM }, ...o });
const WAIT = task("t-wait", "Gửi lời chúc (chờ Chrome)", { enabled: false, browser: "user", wait_since: NOW - 60_000,
  schedule: { kind: "once", at: "2026-01-01T08:00", tz: HCM } });
const LIVE = task("t-live", "Bản tin dài", { last: { run: "r-live", status: "running", at: NOW - 5000 } });
const tasks = [WAIT, LIVE, task("t-qua", "Bản tin hôm qua")];
const stuck = [];
const item = (run, title, o) => ({ run, task: LIVE.id, title, at: NOW - 10_000, read: true, status: "done",
  text: "Đã gửi.", kind: "task", ...o });
const items = [
  item("r-live", LIVE.title, { at: NOW - 5000, status: "running", text: "" }),
  item("r-act", "Đã duyệt: Gửi email cho anh Minh", { kind: "action" }),
  item("r-done", "Bản tin hôm qua", { task: "t-qua", text: "Tin chính hôm qua." }),
];
const DENIED = "Bạn đã từ chối cấp quyền cho Synchro.";
const sent = [];
let slowRun = 0;
const route = (m, u, body) => {
  const p = u.pathname, j = body && /^[[{]/.test(body) ? JSON.parse(body) : {};
  if (m !== "GET") sent.push({ m, p, j });
  if (p === "/api/autopilot") return m === "GET" ? { items, more: false, unread: 0, stuck } : {};
  if (p === "/api/tasks" && m === "GET") return { tasks };
  if (p === "/api/tasks" && m === "POST") return { task: task("t-new", j.title, { schedule: j.schedule }) };
  if (/^\/api\/tasks\/[^/]+\/run$/.test(p)) return { run: "r-act" };
  if (p.startsWith("/api/tasks/")) {
    const t = tasks.find((x) => p.split("/")[3] === x.id);
    return t ? { task: t, ok: true } : { status: 404, error: "không có" };
  }
  if (p === "/api/autopilot/proposals") return { proposals: [] };
  if (p === "/api/autopilot/view") return { marks: [], latest: {}, fires: {} };
  if (p === "/api/runs/r-live" && m === "DELETE") {
    // Lượt dừng thật ở máy chủ: lần tải sau thấy kết quả đã dừng, thẻ việc hết "đang chạy".
    Object.assign(items[0], { status: "stopped", text: "Được một nửa." });
    LIVE.last = { ...LIVE.last, status: "stopped" };
    return { ok: true, cancelled: true };
  }
  if (p.startsWith("/api/runs/")) return { run: { events: [], status: "done" }, live: null, now: NOW };
  if (p === "/api/browser/ext") return { allowed: true, connected: false, devices: [] };
  if (p === "/api/caps") return { caps: {}, locks: {} };
  if (p === "/api/models") return { models: [], default: null };
  if (p === "/api/connectors") {
    const connector = { id: "cx", name: "Composio", url: "https://connect.composio.test", status: "needs_auth",
      enabled: true, tools: [], error: DENIED, dir: "composio" };
    return { connectors: [], policy: { custom: true, allowed: [], destructive: false },
      composio: { state: "unlinked", manageUrl: "https://composio.test", connector } };
  }
  return { status: 404, error: "không có" };
};
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x");
  let body = ""; for await (const c of q) body += c;
  const send = (code, type, b) => { r.writeHead(code, { "content-type": type }); r.end(b); };
  if (u.pathname === "/") return send(200, "text/html; charset=utf-8",
    `<!doctype html><html lang="vi" data-tips="js" data-theme="light"><head>
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
  if (/\/run$/.test(u.pathname)) await sleep(slowRun);
  const { status = 200, ...j } = route(q.method, u, body);
  send(status, "application/json", JSON.stringify(j));
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `apoff-${process.pid}`, shots: process.env.SHOTS });

// ---------------------------------------------------------------- thao tác như người dùng
const s = JSON.stringify;
const inside = (root, sel, text) => `[...((${root})?.querySelectorAll(${s(sel)}) ?? [])]`
  + `.find((e) => e.textContent.trim().startsWith(${s(text)}) && e.getBoundingClientRect().width > 0)`;
const byText = (sel, text) => inside("document", sel, text);
// Bấm bằng chuột thật ở giữa phần tử (Dropdown mở bằng sự kiện con trỏ, không chỉ click()).
const click = async (expr, what) => {
  if (!(await t.until(`!!(${expr})`, 8000))) throw new Error("không thấy: " + what);
  const [x, y] = await t.ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "center" });
    const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y); await sleep(200);
};
const fill = (sel, value) => t.ev(`(() => { const i = ${sel};
  const P = i.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(i, ${s(value)});
  i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
const said = (re) => t.until(`window.__say.some((m) => ${re}.test(m))`, 6000);
const lastSay = () => t.ev("window.__say.at(-1) ?? null");
const READ = `document.querySelector(".au-read")`;
const row = (id) => `document.querySelector('[data-go="${id}"]')`;
const foot = (name) => inside(READ, ".au-df .btn", name);
const posts = (p, m = "POST") => sent.filter((x) => x.p === p && x.m === m);
// Yêu cầu đến máy chủ giả sau một nhịp mạng: chờ tới khi thấy, quá hạn thì thôi.
const arrived = async (f, ms = 5000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) if (f()) return true;
  return false;
};
const load = async (view) => {
  await t.P("Page.navigate", { url: `${B}/?${Math.random()}` });
  if (await t.until("window.ready === true", 20000)) return t.ev(`window.go(${s(view)}); 1`);
  throw new Error("gói giao diện không chạy: " + t.logs.join(" | "));
};
const parts = [];
const part = (name, f) => parts.push([name, f]);

part("1. Hẹn một lần mà để trống ngày", async () => {
  await load("ap");
  await click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
  await click(`document.querySelector(".auj-wr-b .btn.ghost")`, "Tự điền từng mục");
  await fill(`${READ}.querySelector("textarea.auj-ttl")`, "Nhắc họp");
  await fill(`${READ}.querySelector(".auj-ed textarea")`, "Gửi lời nhắc họp.");
  await click(`${READ}.querySelectorAll(".auj-row>button")[1]`, "Khi nào");
  await click(`[...${READ}.querySelectorAll(".auj-chs button")].find((b) => b.textContent.trim() === "Một lần")`,
    "Một lần");
  const day = `${READ}.querySelector("input.auj-date")`;
  await t.until(`!!${day}`, 5000);
  await fill(day, "");
  await click(foot("Hẹn giờ"), "Hẹn giờ");
  // Câu nhắc đứng ngay dưới tên việc, không phải thông báo nổi.
  const ask = `${READ}.querySelector(".au-meta [role=alert]")?.textContent ?? ""`;
  ok(await t.until(`/Hãy chọn ngày và giờ chạy/.test(${ask})`, 5000), "nhắc chọn ngày và giờ chạy", await t.ev(ask));
  await sleep(300);
  ok(!posts("/api/tasks").length && (await t.ev(`!!${day}`)), "không gửi việc nào lên máy chủ, tờ việc vẫn mở",
    posts("/api/tasks"));
  await t.shot("1-ngay-trong");
  const next = new Date(NOW + 3 * 86_400_000).toISOString().slice(0, 10);
  await fill(day, next);
  await click(foot("Hẹn giờ"), "Hẹn giờ");
  ok(await arrived(() => posts("/api/tasks")[0]?.j.schedule?.at?.startsWith(next + "T")),
    "chọn ngày rồi thì lưu đúng ngày đó", posts("/api/tasks"));
});

part("2. Dừng việc đang chạy, xem kết quả của hành động đã duyệt", async () => {
  await load("ap");
  sent.length = 0;
  await click(row("run:r-act"), "kết quả hành động đã duyệt");
  ok(await t.until(`/anh Minh/.test(${READ}?.textContent ?? "")`, 5000), "mở kết quả hành động đã duyệt");
  await sleep(300);
  ok(await t.ev(`!${foot("Chạy lại")}`), "hành động đã duyệt: không có nút Chạy lại");
  await click(row("run:r-done"), "kết quả thường");
  ok(await t.until(`!!${foot("Chạy lại")}`, 5000), "kết quả thường vẫn có nút Chạy lại");
  ok(!sent.some((x) => /\/run$/.test(x.p)), "chưa bấm gì thì không chạy việc nào", sent);

  await click(row("run:r-live"), "kết quả đang chạy");
  ok(await t.until(`!!${foot("Dừng")}`, 5000), "lượt đang chạy có nút Dừng");
  await t.shot("2-dang-chay");
  await click(foot("Dừng"), "Dừng");
  ok(await arrived(() => posts("/api/runs/r-live", "DELETE").length === 1), "bấm Dừng là dừng đúng lượt đó", sent);
  ok(await said(/^Đã dừng$/), "báo đã dừng", await lastSay());
  ok(await t.until(`/Bạn đã dừng việc này/.test(${READ}?.textContent ?? "")`, 5000),
    "kết quả ghi bạn đã dừng việc này, không phải lỗi", await t.ev(`${READ}?.innerText ?? ""`));
  await t.shot("3-da-dung");
});

part("2b. Máy chủ trả lời chậm: không kéo người dùng về", async () => {
  slowRun = 900;
  await load("ap");
  const shows = (x) => `(${READ}?.innerText ?? "").includes(${s(x)})`;
  await click(row("run:r-done"), "kết quả thường");
  await click(foot("Chạy lại"), "Chạy lại");
  ok(await t.until(shows("anh Minh"), 5000), "chờ tại chỗ: mở lượt vừa chạy", await t.ev(`${READ}?.innerText ?? ""`));
  await click(row("run:r-done"), "kết quả thường");
  await click(foot("Chạy lại"), "Chạy lại");
  await click(row("run:r-live"), "kết quả khác");
  ok(await said(/xong sẽ có thông báo/), "đi chỗ khác trong lúc chờ: báo việc đang chạy", await lastSay());
  await sleep(300);
  ok(await t.ev(shows(LIVE.title)) && !(await t.ev(shows("anh Minh"))), "vẫn ở chỗ người dùng vừa mở",
    await t.ev(`${READ}?.innerText ?? ""`));
  slowRun = 0;
});

part("3. Bảng việc: đang chạy, đang chờ Chrome, xóa", async () => {
  Object.assign(items[0], { status: "running", text: "" });
  LIVE.last = { run: "r-live", status: "running", at: NOW - 5000 };
  await load("ap");
  sent.length = 0;
  await click(`document.querySelectorAll(".au-top [role=tab]")[1]`, "Mọi việc");
  const sw = `${row("job:t-wait")}?.querySelector("[role=switch]")`;
  ok(await t.until(`${sw}?.getAttribute("aria-checked") === "true"`, 5000), "việc đang chờ Chrome: công tắc đang bật");
  await t.shot("4-bang-viec");
  await click(sw, "công tắc");
  ok(await arrived(() => posts(`/api/tasks/${WAIT.id}`, "PATCH")[0]?.j.enabled === false),
    "gạt công tắc là tắt, thôi chờ", sent);
  await click(`${row("job:t-live")}.querySelector("b")`, "việc đang chạy");
  ok(await t.until(`!!${foot("Dừng")}`, 5000) && (await t.ev(`!${foot("Chạy ngay")}`)),
    "việc đang chạy: có Dừng, không mời chạy thêm một lượt nữa");
  await click(`${READ}.querySelector(".au-da [aria-haspopup=menu]")`, "danh mục của việc");
  await click(byText(".au-menu .menu-item", "Xóa việc này"), "Xóa việc này");
  const asked = await t.ev("window.__confirm.at(-1) ?? null");
  ok(/Lượt đang chạy của việc này dừng lại/.test(asked?.text ?? ""), "hộp hỏi nói lượt đang chạy dừng lại", asked);
  ok(await arrived(() => posts(`/api/tasks/${LIVE.id}`, "DELETE").length === 1), "đồng ý thì xóa việc", sent);
});

part("4. Thẻ Composio sau khi từ chối cấp quyền", async () => {
  await load("cn");
  const card = `document.querySelector(".cpo-card")`;
  ok(await t.until(`!!${card}`, 8000), "có thẻ Composio");
  ok(await t.until(`${card}.innerText.includes(${s(DENIED)})`, 5000), "thẻ ghi lý do chưa liên kết được",
    await t.ev(`${card}?.innerText ?? ""`));
  await t.shot("5-composio");
});

part("5. Việc chạy lỗi: đúng lý do, một nút Chạy lại", async () => {
  // [mã việc, tên, lỗi máy chủ ghi lại, câu đầu của lý do tiếng Việt].
  const errs = [
    ["mang", "Bản tin AI", "fetch failed", "Mất kết nối tới model."],
    ["quota", "Giá cổ phiếu", "Gói Claude của bạn đã hết hạn mức. Hạn mức hồi lúc 14:00.",
      "Gói Claude của bạn đã hết hạn mức."],
    ["trong", "Việc không ghi lý do", "", "Lần chạy này không hoàn thành nhưng không ghi lại lý do."],
  ];
  for (const [k, title, error] of errs) {
    tasks.push(task(`t-${k}`, title));
    const x = item(`r-${k}`, title, { task: `t-${k}`, status: "error", text: "", error, read: false });
    items.push(x); stuck.push(x);
  }
  items.push(item("r-cu", "Kết quả năm ngoái", { task: "t-mang", status: "expired", text: "" }));
  const count = (el, x) => t.ev(`(${el}).innerText.split(${s(x)}).length - 1`);
  for (const [lang, btn, theme] of [["vi", "Chạy lại", "light"], ["en", "Run again", "dark"]]) {
    await t.ev(`localStorage.setItem("p:uilang", ${s(s(lang))}); 1`);
    await load("ap");
    await t.theme(theme);
    for (const [k, title, , vi] of errs) {
      const need = row(`need:r-${k}`), box = `${need}?.parentElement`;
      await t.until(`!!${box}?.querySelector(".btn")`, 8000);
      const line = (await t.ev(`${need}.querySelector(".au-tx>span").innerText`)).replace(/^[^:]+: /, "");
      if (lang === "vi") ok(line === vi, `${k}: dòng ghi đúng lý do`, line);
      const label = await t.ev(`${box}.querySelector(".btn").innerText.trim()`);
      ok(label === btn && (lang === "vi" || !/[ăâđêôơư]/i.test(line)),
        `${lang}, ${k}: dòng có lý do và một nút ${btn}`, await t.ev(`${box}.innerText`));
      await click(need, title);
      await t.until(`!!${foot(btn)}`, 5000);
      ok((await count(READ, line)) === 1, `${lang}, ${k}: mở ra lý do là tiêu đề, không lặp lại`,
        await t.ev(`${READ}?.innerText`));
      await t.shot(`6-loi-${lang}-${k}`);
    }
  }
  await t.ev(`localStorage.setItem("p:uilang", '"vi"'); 1`);

  await t.size(390, 844, false);
  await load("ap");
  await t.theme("light");
  await t.until(`!!${row("need:r-mang")}`, 8000);
  const m = await t.ev(`(() => { const r = ${row("need:r-mang")}, b = r.parentElement.querySelector(".btn"),
    q = b.getBoundingClientRect(), x = r.parentElement.getBoundingClientRect(); return { h: q.height,
    inside: q.right <= x.right && q.left >= x.left, nested: !!r.querySelector("button"),
    wide: document.documentElement.scrollWidth > innerWidth }; })()`);
  ok(m.h >= 40 && m.inside && !m.nested && !m.wide,
    "điện thoại: nút Chạy lại nằm trong dòng, đủ cao để chạm, không tràn", m);
  await t.shot("7-loi-390");
  const old = row("run:r-cu");
  ok(await t.ev(`${old}?.innerText.includes("quá cũ") && !${old}.querySelector(".au-mk.error")`),
    "kết quả quá cũ: không phải lỗi, không dấu đỏ", await t.ev(`${old}?.innerText`));
  await t.size(1280, 900, false);
});

try {
  await t.size(1280, 900, false);
  for (const [name, f] of parts) {
    console.log(name);
    try { await f(); } catch (e) {
      fail++;
      console.log("  ✗", e.message);
      await t.shot("loi").catch((x) => console.log("  (không chụp được ảnh lỗi)", x.message));
    }
  }
  if (t.logs.length) console.log("Lỗi trong trang:", t.logs.join(" | ").slice(0, 600));
} finally {
  t.close();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
