// Autopilot và thẻ Composio trên npm run dev:mock (Chrome ẩn; BASE=… đổi máy, SHOTS=<thư mục> chụp ảnh):
// - Hẹn "Một lần" mà để trống ngày: tờ việc không lưu, không việc nào chạy ngay; chọn ngày thì lưu đúng giờ.
// - Việc đang chạy có nút Dừng (ở lần chạy và ở tờ việc); dừng xong ghi "Bạn đã dừng", không báo lỗi. Xóa việc đang
//   chạy thì hộp hỏi nói rõ lượt đang chạy dừng lại.
// - Việc một lần đang chờ Chrome: công tắc vẫn bật, gạt là thôi chờ.
// - Kết quả của một hành động đã duyệt không có nút "Chạy lại" (nút đó chạy cả việc mẹ).
// - Bấm Gửi một lời gọi đang chờ mà công cụ báo lỗi: nói là chưa gửi được và ghi lý do, không nói "Đã gửi".
// - Không model nào lên được kế hoạch: tờ việc nói rõ lịch là phỏng đoán, ngày chưa rõ thì để trống.
// - Đăng nhập Composio bị từ chối: thẻ Composio còn ghi lý do sau khi tải lại trang.
// - Danh mục lọc và tên việc đang lọc đọc được ở mọi bề rộng từ 320px, luôn có lối bỏ lọc.
// - Kết quả có trang web hiện thẻ như trong đoạn chat, không đổ mã HTML ra; bấm thẻ mở khung xem.
// Những trạng thái máy chủ khó dựng (chờ Chrome, hành động đã duyệt, công cụ lỗi, lý do từ chối) do trang giả đóng vai
// câu trả lời của API; tờ việc, dừng và xóa chạy trên máy chủ thật của bản giả lập. Việc của bài này bị xóa khi xong.
import os from "node:os";
import path from "node:path";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

// Bài này chạy trên một máy chủ giả lập đang chạy (tạo, chạy và xóa việc thật). Chỉ chạy trong QA, trỏ BASE vào bản
// đang kiểm; mặc định là cổng của dev:mock trên máy này.
const B = process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.SHOTS ?? path.join(os.tmpdir(), "synchro-ui", "autopilot-fixes");
const TITLE = "Việc hẹn giờ (thử sửa lỗi)", LONG = "Việc chạy lâu (thử nút Dừng)";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const { cookie } = await login(B);
const api = async (p, body, method = body ? "POST" : "GET") => {
  const headers = { "content-type": "application/json", origin: B, cookie };
  const r = await fetch(B + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return r.json().catch(() => ({}));
};
const jobs = async (title) => ((await api("/api/tasks")).tasks ?? []).filter((x) => x.title === title);
// Xóa việc của bài này và cả đoạn chat kết quả mà Autopilot ghi cho chúng (tên "<tên việc> · <ngày>"): xóa việc thì
// Autopilot vẫn giữ kết quả, không dọn thì mỗi lần chạy để lại một đoạn chat trong tài khoản thử.
const clear = async () => {
  const mine = (await Promise.all([TITLE, LONG].map(jobs))).flat();
  for (const x of mine) await api(`/api/tasks/${x.id}`, undefined, "DELETE");
  const items = [];
  for (let since = 0, more = true; more; ) {
    const j = await api(`/api/chats?since=${since}`);
    items.push(...(j.items ?? []));
    more = !!j.more && j.next > since;
    since = j.next ?? since;
  }
  const titleOf = (x) => {
    // Nội dung hỏng: không phải đoạn chat của bài này.
    try { return JSON.parse(x.data).title ?? ""; } catch { return ""; }
  };
  const ours = items.filter((x) => x.kind === "chat" && !x.deleted && x.data)
    .filter((x) => [TITLE, LONG].some((n) => titleOf(x).startsWith(`${n} · `)));
  if (ours.length) {
    const del = ours.map((x) => ({ kind: "chat", id: x.id, upd: Date.now(), deleted: true }));
    await api("/api/chats", { items: del }, "PUT");
  }
};
await clear();

const CDP = Number(process.env.CDP_PORT ?? 9431);
const t = await openChrome({ base: B, port: CDP, name: "autopilot-fixes", shots: SHOTS });
const { P, ev, until } = t;
const click = async (expr, what) => {
  if (!(await until(`!!(${expr})`, 8000))) throw new Error("không thấy: " + what);
  const r = await ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "center" });`
    + " const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()");
  await t.click(r[0], r[1]);
};
const inside = (root, sel, text) => `[...(${root})?.querySelectorAll(${JSON.stringify(sel)}) ?? []]`
  + `.find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}) && e.getBoundingClientRect().width > 0)`;
const byText = (sel, text) => inside("document", sel, text);
const PANE = `document.querySelector(".au-read")`;
const toast = `document.querySelector(".toast")?.textContent ?? ""`;
const fill = (sel, value) => ev(`(() => { const i = ${sel};
  const proto = i.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(i, ${JSON.stringify(value)});
  i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
const shot = async (name) => { await sleep(500); await t.shot(name); };
// Đóng vai câu trả lời của API: window.__fake[đường dẫn] là hàm nhận câu trả lời thật (JSON) và trả câu trả lời mới.
const fakes = async (src) => {
  const { identifier } = await P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const real = window.fetch, fake = ${src};
    window.fetch = async (u, o) => {
      const url = new URL(typeof u === "string" ? u : u.url ?? String(u), location.href);
      const f = fake[(o?.method ?? "GET") + " " + url.pathname];
      if (!f) return real(u, o);
      const res = f.length ? await real(u, o).then((r) => r.json()) : null;
      return new Response(JSON.stringify(f(res)), { headers: { "content-type": "application/json" } });
    };
  })()` });
  return () => P("Page.removeScriptToEvaluateOnNewDocument", { identifier });
};
const openPage = async (tag) => {
  await P("Page.navigate", { url: `${B}/?lan=${tag}#v=autopilot` });
  if (!(await until(`!!document.querySelector(".au-top h1")`, 90000))) throw new Error("không mở được Autopilot");
  await until(`!document.querySelector(".au-sk")`, 60000);
  await sleep(500);
};
/** 0 là "Hôm nay", 1 là "Mọi việc". */
const tab = (n) => click(`document.querySelectorAll(".au-top [role=tab]")[${n}]`, "góc nhìn " + n);
const job = (title) => byText(".au-jr", title);
const resultRow = (title) => `[...document.querySelectorAll('.au-row[data-go^="run:"]')]
  .find((e) => e.textContent.includes(${JSON.stringify(title)}))`;
const btn = (name) => click(inside(PANE, "button", name), name);
const said = `${PANE}?.innerText ?? ""`;

async function emptyDate() {
  console.log("Hẹn một lần mà để trống ngày");
  // Tài khoản chưa có việc nào thì trang là màn lần đầu, không có nút Việc mới: thêm sẵn một việc.
  const other = await api("/api/tasks", { title: LONG, prompt: "Tóm tắt tin.",
    schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } });
  await openPage("ngay-trong");
  await click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
  await btn("Tự điền từng mục");
  await fill(`${PANE}.querySelector(".auj-ttl")`, TITLE);
  await fill(`${PANE}.querySelector(".auj-ed textarea")`, "Gửi lời nhắc họp.");
  await click(`${PANE}.querySelectorAll(".auj-row>button")[1]`, "dòng Khi nào");
  await click(inside(PANE, "[role=radio]", "Một lần"), "Một lần");
  await sleep(250);
  await fill(`${PANE}.querySelector("input[type=date]")`, "");
  await btn("Hẹn giờ");
  const ask = `${PANE}?.querySelector(".au-meta")?.textContent ?? ""`;
  ok(await until(`/Hãy chọn ngày và giờ chạy/.test(${ask})`, 5000), "nhắc chọn ngày và giờ chạy", await ev(ask));
  ok(await ev(`${PANE}.innerText.split("Hãy chọn ngày và giờ chạy").length`) === 2, "câu nhắc chỉ nói một lần");
  const ink = (q) => ev(`getComputedStyle(${PANE}.querySelector(${JSON.stringify(q)})).color`);
  ok(await ink(".au-meta [role=alert]") === await ink(".auj-ttl"), "câu nhắc rõ như tên việc, không mờ như gợi ý");
  await sleep(1000);
  ok(await ev(`!!${PANE}.querySelector("input[type=date]")`), "để trống ngày: tờ việc vẫn mở, không lưu");
  ok((await jobs(TITLE)).length === 0, "không có việc nào được tạo hay chạy ngay", await jobs(TITLE));
  await shot("1-ngay-trong");
  const day = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  await fill(`${PANE}.querySelector("input[type=date]")`, day);
  await btn("Hẹn giờ");
  ok(await until(`!!(${job(TITLE)})`, 8000), "chọn ngày rồi thì lưu được, mở ở Mọi việc", await ev(toast));
  const made = (await jobs(TITLE))[0];
  ok(made?.schedule.at?.startsWith(day) && made.enabled && !made.last, "việc chờ đúng ngày đã chọn", made);
  await api(`/api/tasks/${other.task.id}`, undefined, "DELETE");
}

async function stopRunning() {
  console.log("Dừng và xóa việc đang chạy");
  const make = () => api("/api/tasks", { title: LONG, prompt: "#streamslow Viết thật dài về lịch sử Hà Nội.",
    // Chỉ model qua khóa API mới chảy chậm; Tự động có thể chọn gói giả lập, xong trong một giây.
    model: "anthropic/claude-haiku-5-5", schedule: { kind: "once", tz: "Asia/Ho_Chi_Minh" } });
  const running = async () => {
    for (let i = 0; i < 60; i++) {
      const j = (await jobs(LONG))[0];
      if (j?.last?.status === "running") return j;
      await sleep(250);
    }
    return null;
  };
  await make();
  ok(await running(), "việc đang chạy");
  await openPage("dung");
  await click(resultRow(LONG), "lần đang chạy");
  ok(await until(`!!(${inside(PANE, ".btn", "Dừng")})`, 5000), "lần đang chạy có nút Dừng");
  await shot("2-dang-chay");
  await btn("Dừng");
  ok(await until(`/Đã dừng/.test(${toast})`, 5000), "báo đã dừng", await ev(toast));
  ok(await until(`/[Bb]ạn đã dừng/.test(${said})`, 8000), "kết quả ghi bạn đã dừng, không ghi là lỗi", await ev(said));
  await shot("3-da-dung");
  const j = (await jobs(LONG))[0];
  ok(j?.last?.status === "stopped", "máy chủ ghi lượt đã dừng", j?.last);
  await api(`/api/tasks/${j.id}`, undefined, "DELETE");

  await make();
  const k = await running();
  ok(k, "chạy việc lần nữa");
  await openPage("xoa");
  await tab(1);
  await click(job(LONG), "việc đang chạy");
  ok(await until(`!!(${inside(PANE, ".btn", "Dừng")})`, 5000), "tờ việc đang chạy cũng có nút Dừng");
  await shot("4-to-viec");
  await click(`${PANE}.querySelector(".au-da [aria-haspopup=menu]")`, "Thêm");
  await click(byText(".au-menu .menu-item", "Xóa việc này"), "Xóa việc này");
  ok(await until(`/Lượt đang chạy của việc này dừng lại/.test(document.body.innerText)`, 5000),
    "hộp hỏi nói lượt đang chạy dừng lại");
  await shot("5-hoi-xoa");
  await click(`[...document.querySelectorAll("[role=dialog] .btn, [role=alertdialog] .btn, .modal .btn")]
    .find((b) => b.textContent.trim() === "Xóa")`, "nút Xóa trong hộp hỏi");
  ok(await until(`!${job(LONG)}`, 8000), "việc biến khỏi danh sách");
  let run;
  for (let i = 0; i < 20; i++) {
    run = (await api(`/api/runs/${k.last.run}?json=1`)).run;
    if (run && run.status !== "running") break;
    await sleep(200);
  }
  ok(run?.status === "done" && run.result?.cancelled === true, "lượt đang chạy đã dừng thật", run?.status);
}

const NOW = Date.now();
const TASK = { id: "gia", title: "Bản tin khách (giả)", prompt: "Soạn bản tin.", enabled: false, email: false,
  memory: true,
  schedule: { kind: "once", at: "2026-01-01T08:00", tz: "Asia/Ho_Chi_Minh" }, engine: "chat", browser: "user",
  model: null, runs: 1, pending: 0, next_run: null, wait_since: NOW - 60_000, last: null, created_at: NOW };
const ITEM = { run: "gia1", task: "gia", title: "Đã duyệt: Gửi email cho anh Minh", at: NOW - 5000, read: true,
  status: "done", text: "Đã gửi.", kind: "action" };
const PROP = { id: "p1", task: "gia", task_title: TASK.title, kind: "tool", title: "Ghi chú: Xóa ghi chú",
  summary: "{}", status: "pending", payload: { tool: "x", input: {}, connector: "Ghi chú" }, at: NOW, created_at: NOW };
async function faked() {
  console.log("Chờ Chrome, hành động đã duyệt, công cụ lỗi, không lên được kế hoạch");
  const off = await fakes(`{
    "GET /api/tasks": (j) => ({ ...j, tasks: [${JSON.stringify(TASK)}] }),
    "PATCH /api/tasks/gia": () => { window.__sent = true; return { task: ${JSON.stringify(TASK)} }; },
    "GET /api/autopilot": (j) => ({ ...j, items: [${JSON.stringify(ITEM)}], stuck: [], more: false }),
    "GET /api/autopilot/proposals": (j) => ({ ...j, proposals: [window.__told ?? ${JSON.stringify(PROP)}] }),
    "POST /api/autopilot/proposals": () => ({ proposal: window.__told = { ...${JSON.stringify(PROP)},
      status: "failed", decidedAt: Date.now(), result: "Không có ghi chú này." } }),
    "POST /api/tasks/plan": () => ({ model: null, plan: { title: "Nhắc họp", prompt: "Nhắc họp.", browser: "auto",
      schedule: { kind: "once", at: "", tz: "Asia/Ho_Chi_Minh" }, engine: "chat", approvals: [], needs: [] } }),
  }`);
  await openPage("gia");
  await click(resultRow(ITEM.title), "kết quả hành động đã duyệt");
  await until(`!!${inside(PANE, "button", "Hỏi tiếp")}`, 5000);
  ok(await ev(`!${inside(PANE, ".btn", "Chạy lại")}`), "hành động đã duyệt: không có nút Chạy lại");
  await shot("6-hanh-dong-da-duyet");

  await tab(1);
  await click(job(TASK.title), "việc đang chờ Chrome");
  const sw = `${PANE}.querySelector(".toggle[role=switch]")`;
  ok(await until(`${sw}?.getAttribute("aria-checked") === "true"`, 5000), "việc đang chờ Chrome: công tắc đang bật");
  await shot("7-cho-chrome");
  await ev(`(() => { const f = window.fetch; window.fetch = (u, o) => {
    if (o?.method === "PATCH") window.__patch = JSON.parse(o.body); return f(u, o); }; return 1; })()`);
  await click(sw, "công tắc");
  ok(await until(`window.__patch?.enabled === false`, 5000), "gạt công tắc là tắt, thôi chờ",
    await ev("window.__patch ?? null"));

  await tab(0);
  await click(`document.querySelector('.au-row[data-go="need:p1"]')`, "đề xuất công cụ");
  await btn("Gửi");
  ok(await until(`/Chưa gửi được/.test(${toast})`, 5000), "công cụ lỗi: thông báo nói là chưa gửi được",
    await ev(toast));
  ok(await until(`/Không có ghi chú này/.test(${said})`, 5000), "mục vẫn mở, ghi rõ lý do", await ev(said));
  await shot("8-cong-cu-loi");

  await click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
  await fill(`${PANE}.querySelector(".auj-wr textarea")`, "Nhắc tôi họp vào một hôm khác");
  await btn("Lên kế hoạch");
  ok(await until(`/Chưa model nào trả lời/.test(${said})`, 8000), "không lên được kế hoạch: nói rõ lịch là phỏng đoán",
    await ev(said));
  await click(`${PANE}.querySelectorAll(".auj-row>button")[1]`, "dòng Khi nào");
  const day = `${PANE}.querySelector("input[type=date]")`;
  ok(await until(`${day}?.value === ""`, 5000), "lúc chạy chưa rõ: ô ngày để trống", await ev(`${day}?.value ?? null`));
  await shot("9-ngay-chua-ro");
  await btn("Viết lại");
  await off();
}

const HTML = ["<!doctype html><html><body>", "<h1>Lumen Coffee</h1>", "</body></html>"].join("\n");
const WEB = { run: "gia2", task: "gia", title: "Trang quán cà phê (giả)", at: NOW - 9000, read: false, status: "done",
  text: `Trang đây.\n\n<artifact identifier="quan" type="text/html" title="Trang Lumen">\n${HTML}\n</artifact>\n\nXong.` };
const resultFakes = () => fakes(`{
  "GET /api/tasks": (j) => ({ ...j, tasks: ${JSON.stringify([TASK])} }),
  "GET /api/autopilot": (j) => ({ ...j, more: false, stuck: [], items: ${JSON.stringify([WEB])} }),
  "POST /api/autopilot": () => ({ ok: true }),
}`);
async function filterWidth() {
  console.log("Lọc kết quả ở mọi bề rộng");
  const off = await resultFakes();
  await openPage("loc");
  if (!(await until(`!!(${resultRow(WEB.title)})`, 60000))) throw new Error("danh sách kết quả không về");
  const item = (name) => byText(".au-menu .menu-item", name), clear = byText(".au-gr .au-lk", "Bỏ lọc");
  for (const w of [320, 360, 390, 430, 600, 768, 1024, 1440]) {
    await t.size(w, 844, w < 700);
    // Qua mốc 1024px thanh bên trượt ra: chờ hết nhịp trượt rồi mới đo.
    await sleep(900);
    await click(`document.querySelector(".au-gt .icon-btn")`, "nút lọc");
    await until(`!!(${item("Tất cả kết quả")})`, 5000);
    await sleep(250);
    const m = await ev(`(() => { const n = document.querySelector(".au-menu"), b = n.getBoundingClientRect();
      return { out: b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight,
        cut: [...n.querySelectorAll(".menu-item>span")].filter((e) => e.scrollWidth > e.clientWidth + 1).length }; })()`);
    ok(!m.out && !m.cut, `${w}px: danh mục lọc hiện đủ chữ, nằm trọn trong màn hình`, m);
    await click(item(TASK.title), "lọc theo việc");
    ok(await until(`!!(${clear})`, 5000), `${w}px: có nút bỏ lọc`);
    const r = await ev(`(() => { const h = (${clear}).closest(".au-gr"), n = h.querySelector("[data-notr]");
      const box = document.querySelector(".au-list").getBoundingClientRect();
      const all = [...h.children].map((e) => e.getBoundingClientRect()).sort((a, b) => a.left - b.left);
      return { name: n.textContent, cut: n.parentElement.scrollWidth - n.parentElement.clientWidth,
        out: all.filter((b) => b.width && (b.right > box.right + 1 || b.left < box.left - 1)).length,
        over: all.some((b, i) => i && b.left < all[i - 1].right - 1) }; })()`);
    ok(r.name === TASK.title && r.cut <= 0 && !r.out && !r.over, `${w}px: tên việc đang lọc đủ chữ, không gì tràn`, r);
    if (w === 320) await shot("11-loc");
    await click(clear, "Bỏ lọc");
    ok(await until(`!(${clear})`, 5000), `${w}px: bỏ lọc được`);
  }
  await t.size(1440, 900, false);
  await off();
}

async function resultCard() {
  console.log("Kết quả có trang web");
  const off = await resultFakes();
  await openPage("the");
  await click(resultRow(WEB.title), "dòng kết quả");
  const card = `${PANE}.querySelector(".auj-out>button")`;
  ok(await until(`!!${card}`, 5000), "hiện thẻ của trang web");
  const text = await ev(`${PANE}.querySelector(".mdx")?.innerText ?? ""`);
  ok(!/doctype|<body>/i.test(text) && /Trang Lumen/.test(text) && /Xong\./.test(text),
    "không có mã HTML, chữ trước và sau thẻ còn nguyên", text);
  await shot("12-the-artifact");
  await click(card, "thẻ của trang web");
  ok(await until(`/Trang Lumen/.test(document.querySelector(".art-panel .art-head")?.textContent ?? "")`, 8000),
    "bấm thẻ: mở đoạn chat kèm khung xem artifact");
  await off();
}

async function composio() {
  console.log("Thẻ Composio sau khi từ chối cấp quyền rồi tải lại trang");
  const why = "Bạn đã từ chối cấp quyền cho Synchro.";
  const card = `document.querySelector(".cpo-card")`;
  const off = await fakes(`{ "GET /api/connectors": (j) => ({ ...j, composio: { ...j.composio, state: "unlinked",
    connector: { ...(j.composio?.connector ?? {}), id: "cx", name: "Composio", status: "needs_auth", enabled: true,
      tools: [], error: ${JSON.stringify(why)} } } }) }`);
  await P("Page.navigate", { url: `${B}/?settings=Connectors` });
  ok(await until(`!!${card}`, 90000), "mở thẻ Composio");
  ok(await until(`${card}.innerText.includes(${JSON.stringify(why)})`, 5000), "thẻ ghi lý do chưa liên kết được",
    await ev(`${card}?.innerText ?? ""`));
  await shot("10-composio");
  await off();
}

try {
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  await t.size(1440, 900, false);
  await t.theme("light");
  for (const part of [emptyDate, stopRunning, faked, filterWidth, resultCard, composio]) {
    try { await part(); } catch (e) {
      fail++;
      console.log("  ✗", e.message);
      await t.shot("loi-" + part.name).catch((x) => console.log("  (không chụp được ảnh lỗi)", x.message));
    }
  }
} finally {
  t.close();
  await clear();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh: ${SHOTS}`);
process.exit(fail ? 1 : 0);
