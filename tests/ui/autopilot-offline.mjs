// Autopilot và thẻ Composio không cần máy chủ Synchro: thành phần giao diện THẬT (AutopilotPage, ConnectorsPanel) đóng
// gói bằng webpack (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - "Một lần, vào lúc đã hẹn" mà để trống ngày: không gửi gì lên máy chủ, nhắc chọn ngày giờ.
// - Không model nào lên được kế hoạch cho việc một lần: form mở với ô ngày trống, nhắc kiểm tra lịch.
// - Việc đang chạy có nút Dừng (trong kết quả và trên thẻ việc); dừng xong ghi "đã dừng". Xóa việc đang chạy thì hộp
//   hỏi nói lượt đang chạy dừng lại.
// - Việc một lần đang chờ Chrome: nút gạt đang bật, gạt là thôi chờ.
// - Kết quả của hành động đã duyệt không có nút "Chạy lại" (nút đó chạy cả việc mẹ); kết quả thường thì có.
// - Cho phép một công cụ mà công cụ lỗi: thông báo nói lỗi, không nói "Đã cho phép" trống không.
// - Đăng nhập Composio bị từ chối: thẻ Composio ghi lý do khi mở lại trang.
// - Việc chạy lỗi: dòng kín ghi lý do kèm nút "Chạy lại"; mở ra thì mỗi thứ chỉ hiện một lần, ở phần mở ra.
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
import { AutopilotPage } from "./ui/tasksui";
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
    {v === "ap" ? <AutopilotPage say={say} onOpenChat={() => {}} /> : v === "cn" ? <ConnectorsPanel /> : null}
  </AppCtx.Provider>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/skills.css", "ui/styles/settings.css"]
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
const tasks = [WAIT, LIVE];
const item = (run, title, o) => ({ run, task: LIVE.id, title, at: NOW - 10_000, read: true, status: "done",
  text: "Đã gửi.", kind: "task", ...o });
const items = [
  item("r-live", LIVE.title, { at: NOW - 5000, status: "running", text: "" }),
  item("r-act", "Đã duyệt: Gửi email cho anh Minh", { kind: "action" }),
  item("r-done", "Bản tin hôm qua", { text: "Tin chính hôm qua." }),
];
const WHY = "Không có ghi chú n-khong-co.";
const PROP = { id: "p1", task: LIVE.id, taskTitle: LIVE.title, run: null, kind: "tool", title: "Ghi chú: Xóa ghi chú",
  summary: "{\"id\":\"n-khong-co\"}", payload: { tool: "note_delete", input: { id: "n-khong-co" },
    connector: "Ghi chú" },
  status: "pending", result: null, at: NOW, decidedAt: null };
const DENIED = "Bạn đã từ chối cấp quyền cho Synchro.";
const sent = [];
const route = (m, u, body) => {
  const p = u.pathname, j = body && /^[[{]/.test(body) ? JSON.parse(body) : {};
  if (m !== "GET") sent.push({ m, p, j });
  if (p === "/api/autopilot") return m === "GET" ? { items, more: false, unread: 0, pending: 1 } : {};
  if (p === "/api/tasks" && m === "GET") return { tasks };
  if (p === "/api/tasks" && m === "POST") return { task: task("t-new", j.title, { schedule: j.schedule }) };
  if (p === "/api/tasks/plan") {
    return { model: null, plan: { title: "Nhắc họp", prompt: j.text, browser: "auto", engine: "chat", approvals: [],
      needs: [], schedule: { kind: "once", at: "", tz: HCM } } };
  }
  if (p.startsWith("/api/tasks/")) {
    const t = tasks.find((x) => p.split("/")[3] === x.id);
    return t ? { task: t, ok: true } : { status: 404, error: "không có" };
  }
  if (p === "/api/autopilot/proposals") {
    if (m === "POST") return { proposal: { ...PROP, status: "failed", result: WHY, decidedAt: NOW } };
    return { proposals: u.searchParams.get("all") ? [PROP] : [] };
  }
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
    `<!doctype html><html lang="vi" data-theme="light"><head>
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  if (u.pathname.startsWith("/b/")) {
    const f = path.join(bundle.dir, path.basename(u.pathname));
    return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
  }
  if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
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
const MODAL = `document.querySelector(".tk-modal")`;
const BODY = `document.querySelector(".tk-body")`;
const tab = (name) => click(byText(".tk-tabs [role=tab]", name), "thẻ " + name);
const job = (title) => byText(".tk-job", title);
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
const chooseAt = async () => {
  await click(`${MODAL}.querySelector(".tk-kind")`, "ô chọn loại lịch");
  await click(`document.querySelector('.dd-pop [role=option][data-value="at"]')`, "Một lần, vào lúc đã hẹn");
  await t.until(`!!${MODAL}.querySelector("input.tk-date")`, 5000);
};
const parts = [];
const part = (name, f) => parts.push([name, f]);

part("1. Hẹn một lần mà để trống ngày", async () => {
  await load("ap");
  await click(byText(".tk-comp .btn", "Tự đặt"), "Tự đặt");
  await t.until(`!!${MODAL}`, 5000);
  await fill(`${MODAL}.querySelector("input.field")`, "Nhắc họp");
  await fill(`${MODAL}.querySelector("textarea")`, "Gửi lời nhắc họp.");
  await chooseAt();
  await fill(`${MODAL}.querySelector("input.tk-date")`, "");
  await click(`${MODAL}.querySelector(".modal-foot .btn.dark")`, "Hẹn giờ");
  ok(await said(/Hãy chọn ngày và giờ chạy/), "nhắc chọn ngày và giờ chạy", await lastSay());
  await sleep(300);
  ok(!posts("/api/tasks").length && (await t.ev(`!!${MODAL}`)), "không gửi việc nào lên máy chủ, form vẫn mở",
    posts("/api/tasks"));
  await t.shot("1-ngay-trong");
  const day = new Date(NOW + 3 * 86_400_000).toISOString().slice(0, 10);
  await fill(`${MODAL}.querySelector("input.tk-date")`, day);
  await click(`${MODAL}.querySelector(".modal-foot .btn.dark")`, "Hẹn giờ");
  await t.until(`!${MODAL}`, 5000);
  ok(await arrived(() => posts("/api/tasks")[0]?.j.schedule?.at?.startsWith(day + "T")),
    "chọn ngày rồi thì lưu đúng ngày đó", posts("/api/tasks"));
});

part("2. Không model nào lên được kế hoạch cho việc một lần", async () => {
  await load("ap");
  sent.length = 0;
  await fill(`document.querySelector(".tk-comp textarea")`, "Sáng mai nhắc tôi họp");
  await click(byText(".tk-comp .btn", "Lên kế hoạch"), "Lên kế hoạch");
  ok(await said(/Hãy kiểm tra lịch chạy/), "nhắc kiểm tra lịch", await lastSay());
  const day = `${MODAL}?.querySelector("input.tk-date")`;
  ok(await t.until(`${day}?.value === ""`, 5000), "form mở ở việc hẹn giờ, ô ngày trống chờ người dùng chọn",
    await t.ev(`${day}?.value ?? null`));
  await t.shot("2-ngay-chua-ro");
  await click(`${MODAL}.querySelector(".modal-foot .btn.dark")`, "Hẹn giờ");
  await sleep(400);
  ok(!posts("/api/tasks").length, "chưa chọn ngày thì không tạo việc chạy ngay", posts("/api/tasks"));
});

part("3. Dừng việc đang chạy, xem kết quả của hành động đã duyệt", async () => {
  await load("ap");
  sent.length = 0;
  await click(`${byText(".tk-item", "Đã duyệt: Gửi email")}?.querySelector("button")`, "kết quả hành động đã duyệt");
  await t.until(`!!${BODY}`, 5000);
  await sleep(300);
  ok(await t.ev(`!${inside(BODY, ".btn", "Chạy lại")}`), "hành động đã duyệt: không có nút Chạy lại");
  await click(`${byText(".tk-item", "Bản tin hôm qua")}?.querySelector("button")`, "kết quả thường");
  ok(await t.until(`!!${inside(BODY, ".btn", "Chạy lại")}`, 5000), "kết quả thường vẫn có nút Chạy lại");
  ok(!posts("/api/tasks/t-live/run").length, "chưa bấm gì thì không chạy việc mẹ", posts("/api/tasks/t-live/run"));

  await click(`${byText(".tk-item", LIVE.title)}?.querySelector("button")`, "kết quả đang chạy");
  const stop = inside(BODY, ".btn", "Dừng");
  ok(await t.until(`!!${stop}`, 5000), "kết quả đang chạy có nút Dừng");
  await t.shot("3-dang-chay");
  await click(stop, "Dừng");
  ok(await arrived(() => posts("/api/runs/r-live", "DELETE").length === 1), "bấm Dừng là dừng đúng lượt đó", sent);
  ok(await said(/^Đã dừng$/), "báo đã dừng", await lastSay());
  ok(await t.until(`/Bạn đã dừng việc này/.test(${BODY}?.textContent ?? "")`, 5000),
    "kết quả ghi bạn đã dừng việc này, không phải lỗi", await t.ev(`${BODY}?.innerText ?? ""`));
  await t.shot("4-da-dung");
});

part("4. Thẻ việc: đang chạy, đang chờ Chrome, xóa", async () => {
  Object.assign(items[0], { status: "running", text: "" });
  LIVE.last = { run: "r-live", status: "running", at: NOW - 5000 };
  await load("ap");
  sent.length = 0;
  await tab("Việc tự động");
  ok(await t.until(`!!${inside(job(LIVE.title), ".tk-acts .btn", "Dừng")}`, 5000), "thẻ việc đang chạy có nút Dừng");
  ok(await t.ev(`!${inside(job(LIVE.title), ".tk-acts .btn", "Chạy ngay")}`), "không mời chạy thêm một lượt nữa");
  const sw = `(${job(WAIT.title)})?.querySelector(".toggle[role=switch]")`;
  ok(await t.until(`${sw}?.getAttribute("aria-checked") === "true"`, 5000), "việc đang chờ Chrome: nút gạt đang bật");
  await t.shot("5-the-viec");
  await click(sw, "nút gạt");
  ok(await arrived(() => posts(`/api/tasks/${WAIT.id}`, "PATCH")[0]?.j.enabled === false),
    "gạt nút là tắt, thôi chờ", sent);
  await click(`(${job(LIVE.title)}).querySelector('.tk-acts .icon-btn')`, "Xóa");
  const asked = await t.ev("window.__confirm.at(-1) ?? null");
  ok(/Lượt đang chạy của việc này dừng lại/.test(asked?.text ?? ""), "hộp hỏi nói lượt đang chạy dừng lại", asked);
  ok(await arrived(() => posts(`/api/tasks/${LIVE.id}`, "DELETE").length === 1), "đồng ý thì xóa việc", sent);
});

part("5. Cho phép một công cụ mà công cụ lỗi", async () => {
  await load("ap");
  await tab("Cần duyệt");
  await click(byText(".tk-props .btn.dark", "Cho phép"), "Cho phép chạy");
  ok(await said(/công cụ báo lỗi: Không có ghi chú n-khong-co/), "thông báo nói rõ lỗi của công cụ", await lastSay());
  ok(!(await t.ev("window.__say.includes('Đã cho phép')")), "không báo Đã cho phép trống không");
  await t.shot("6-cong-cu-loi");
});

part("6. Thẻ Composio sau khi từ chối cấp quyền", async () => {
  await load("cn");
  const card = `document.querySelector(".cpo-card")`;
  ok(await t.until(`!!${card}`, 8000), "có thẻ Composio");
  ok(await t.until(`${card}.innerText.includes(${s(DENIED)})`, 5000), "thẻ ghi lý do chưa liên kết được",
    await t.ev(`${card}?.innerText ?? ""`));
  await t.shot("7-composio");
});

part("7. Việc chạy lỗi: lý do và nút Chạy lại chỉ hiện một lần", async () => {
  // [mã việc, tên, lỗi máy chủ ghi lại, câu đầu của lý do tiếng Việt].
  const errs = [
    ["mang", "Bản tin AI", "fetch failed", "Mất kết nối tới model."],
    ["quota", "Giá cổ phiếu", "Gói Claude của bạn đã hết hạn mức. Hạn mức hồi lúc 14:00.",
      "Gói Claude của bạn đã hết hạn mức."],
    ["trong", "Việc không ghi lý do", "", "Lần chạy này không hoàn thành nhưng không ghi lại lý do."],
  ];
  for (const [k, title, error] of errs) {
    tasks.push(task(`t-${k}`, title));
    items.push(item(`r-${k}`, title, { task: `t-${k}`, status: "error", text: "", error }));
  }
  items.push(item("r-cu", "Kết quả năm ngoái", { task: "t-mang", status: "expired", text: "" }));
  const count = (el, x) => t.ev(`(${el}).innerText.split(${s(x)}).length - 1`);
  const again = (el, x) => t.ev(`[...(${el}).querySelectorAll("button")]
    .filter((b) => b.innerText.trim() === ${s(x)} && b.getBoundingClientRect().width > 0).length`);
  for (const [lang, btn, theme] of [["vi", "Chạy lại", "light"], ["en", "Run again", "dark"]]) {
    await t.ev(`localStorage.setItem("p:uilang", ${s(s(lang))}); 1`);
    await load("ap");
    await t.theme(theme);
    for (const [k, title, , vi] of errs) {
      const row = byText(".tk-item", title);
      await t.until(`!!${row}?.querySelector(".tk-rerun")`, 8000);
      const line = (await t.ev(`${row}.querySelector(".tk-why").innerText`)).replace(/^[^:]+: /, "");
      if (lang === "vi") ok(line === vi, `${k}: dòng kín ghi đúng lý do`, line);
      ok((await count(row, line)) === 1 && (await again(row, btn)) === 1 && (lang === "vi" || !/[ăâđêôơư]/i.test(line)),
        `${lang}, ${k}: dòng kín ghi lý do và có một nút ${btn}`, await t.ev(`${row}.innerText`));
      await click(`${row}?.querySelector(".tk-row")`, title);
      await t.until(`!!${row}?.querySelector(".tk-err")`, 5000);
      ok((await count(row, line)) === 1 && (await again(row, btn)) === 1,
        `${lang}, ${k}: mở ra vẫn chỉ một câu lý do, một nút ${btn}`, await t.ev(`${row}.innerText`));
      await t.shot(`8-loi-${lang}-${k}`);
      if (k === "trong") continue;
      await click(`${row}?.querySelector(".tk-row")`, title);
      ok(await t.until(`!!${row}?.querySelector(".tk-line .tk-rerun")`, 3000), `${lang}, ${k}: đóng lại thì như cũ`);
    }
  }
  const last = byText(".tk-item", errs[2][1]);
  const bulk = `document.querySelector(".tk-tabs .bk-btn, .tk-tabs [aria-pressed]")`;
  if (await t.ev(`!!${bulk}`)) {
    await click(bulk, "chọn nhiều");
    ok(await t.until(`/: ./.test(${last}?.querySelector(".tk-why")?.innerText ?? "")`, 3000),
      "chọn hàng loạt đóng phần mở ra: dòng ghi lại lý do", await t.ev(`${last}?.innerText`));
  } else ok(false, "không thấy nút chọn nhiều");
  await t.ev(`localStorage.setItem("p:uilang", '"vi"'); 1`);

  await t.size(390, 844, false);
  await load("ap");
  await t.theme("light");
  const row = byText(".tk-item", errs[0][1]);
  await t.until(`!!${row}?.querySelector(".tk-rerun")`, 8000);
  const m = await t.ev(`(() => { const r = ${row}, b = r.querySelector(".tk-rerun"), q = b.getBoundingClientRect(),
    x = r.getBoundingClientRect(); return { label: getComputedStyle(b.querySelector("span")).display, w: q.width,
    inside: q.right <= x.right && q.left >= x.left, nested: !!r.querySelector(".tk-row button"),
    wide: document.documentElement.scrollWidth > innerWidth }; })()`);
  ok(m.label === "none" && m.inside && !m.nested && !m.wide, "điện thoại: nút Chạy lại chỉ còn biểu tượng, không tràn", m);
  await click(`${row}?.querySelector(".tk-row")`, errs[0][1]);
  await t.until(`!!${row}?.querySelector(".tk-err")`, 5000);
  ok((await count(row, errs[0][3])) === 1 && (await again(row, "Chạy lại")) === 1, "điện thoại: mở ra cũng chỉ một lần",
    await t.ev(`${row}.innerText`));
  await t.shot("9-loi-390");
  const old = byText(".tk-item", "Kết quả năm ngoái");
  await click(`${old}?.querySelector(".tk-row")`, "kết quả quá cũ");
  await t.until(`!!${old}?.querySelector(".tk-body .tk-note")`, 5000);
  ok(await t.ev(`!${old}.querySelector(".tk-why, .tk-err, .tk-rerun")`), "kết quả quá cũ: không phải lỗi, không chữ đỏ");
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
