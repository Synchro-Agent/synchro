// Mọi việc làm được với Autopilot, đi hết bằng tay trên app thật (npm run dev:mock, Chrome ẩn), với người dùng thường
// và quản trị viên, trên máy tính và điện thoại. Mỗi bước bấm trên giao diện rồi hỏi lại máy chủ xem có đúng thế không.
// - Việc mới bằng câu thường, đủ bảy loại lịch, múi giờ, sửa, bản nháp; chạy ngay (bấm đúp chỉ chạy một lần),
//   nhắn thêm, dừng, tạm dừng, bật lại, xóa có hỏi.
// - Duyệt, bỏ qua, sửa SKILL.md (sai thì còn nguyên chữ đã sửa), bấm đúp không duyệt nhầm mục kế.
// - Lần lỗi: lý do, chạy lại, đổi model, bỏ qua; gói phải đăng nhập lại; chờ Chrome.
// - Mất mạng ở mọi nút: báo lỗi, không mất chữ, có mạng lại thì làm được. Hai tab: tab kia thấy và không làm hai lần.
// - Sản phẩm của kết quả: thẻ, tải PowerPoint, mở đoạn chat.
// - Thông báo, liên kết cũ và mới, Lùi và Tới, tìm, lọc, chọn nhiều, đã đọc, gỡ.
// Chạy tay: BASE=http://localhost:3200 node tests/ui/autopilot-flows.mjs   ONLY=tạo,mạng: chỉ các phần có tên đó.
// WHO=thường|quản trị   SCREEN=máy tính|điện thoại   SHOTS=<thư mục>: giữ ảnh.   CDP_PORT=9430
import { readdirSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { adminClient, tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? "http://localhost:3200", SHOTS = process.env.SHOTS;
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const HCM = "Asia/Ho_Chi_Minh", MODEL = "anthropic/claude-haiku-5-5", TAG = Date.now().toString(36);
let pass = 0, fail = 0, where = "";
const bad = [];
const ok = (c, n, x = "") => {
  if (c) pass++; else { fail++; bad.push(`${where}: ${n}`); }
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
  return !!c;
};
const wait = async (f, ms = 40_000, step = 400) => {
  for (let end = Date.now() + ms, v; ; await sleep(step)) {
    v = await f();
    if (v || Date.now() > end) return v;
  }
};

// Một tab: các thao tác như người dùng, chỉ tìm thứ đang nhìn thấy được.
function hands(t, phone) {
  const { ev, until, P } = t;
  const q = (sel, text, root = "document") => `[...(${root})?.querySelectorAll(${JSON.stringify(sel)}) ?? []]`
    + `.find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}) && e.getBoundingClientRect().width > 0)`;
  const at = async (expr, what) => {
    if (!(await until(`!!(${expr})`, 10_000))) throw new Error("không thấy: " + what);
    return ev(`(() => { const el = ${expr}; el.scrollIntoView({ block: "center" });
      const b = el.getBoundingClientRect(); return [b.x + Math.min(b.width / 2, 140), b.y + b.height / 2]; })()`);
  };
  const click = async (expr, what) => { const [x, y] = await at(expr, what); await t.click(x, y); await sleep(120); };
  const twice = async (expr, what) => {
    const [x, y] = await at(expr, what);
    for (const n of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) {
      await P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: n });
    }
    await sleep(200);
  };
  const PANE = `(document.querySelector(".au-read") ?? document.querySelector(".auj-plan,.auj-first"))`;
  const h = { t, ev, until, q, click, twice, PANE, phone,
    btn: (name) => click(q("button", name, PANE), name),
    said: () => ev(`${PANE}?.innerText.replace(/\\s+/g, " ") ?? ""`),
    list: () => ev(`document.querySelector(".au-ls")?.innerText.replace(/\\s+/g, " ") ?? ""`),
    saw: (re, ms = 10_000) => until(`${re}.test(${PANE}?.innerText.replace(/\\s+/g, " ") ?? "")`, ms),
    toast: () => ev(`document.querySelector(".toast")?.textContent ?? ""`),
    told: (re, ms = 8000) => until(`${re}.test(document.querySelector(".toast")?.textContent ?? "")`, ms),
    fill: (expr, value) => ev(`(() => { const i = ${expr}; if (!i) throw new Error("không có ô");
      const proto = i.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
      i.focus();
      Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(i, ${JSON.stringify(value)});
      i.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`),
    open: async (hash = "#v=autopilot") => {
      await P("Page.navigate", { url: `${B}/?t=${Math.random().toString(36).slice(2)}${hash}` });
      if (!(await until(`!!document.querySelector(".au-panel")`, 60_000))) throw new Error("không mở được Autopilot");
      await until(`!document.querySelector(".au-ls .au-sk") && !document.querySelector(".au-say[aria-busy]")`, 15_000);
      await sleep(300);
    },
    /** Màn hẹp: khung đọc phủ lên danh sách, phải quay lại mới thấy danh sách. */
    back: async () => {
      const b = `document.querySelector(".au-back")`;
      if (await ev(`!!${b}`)) await click(b, "Quay lại");
      await sleep(200);
    },
    tab: async (n) => {
      await h.back();
      await click(`document.querySelectorAll(".au-top [role=tab]")[${n}]`, "góc nhìn " + n);
      await sleep(300);
    },
    job: async (title) => { await h.tab(1); await click(q(".au-jr", title), "việc " + title); await sleep(250); },
    /** Dòng ở "Hôm nay" có chữ này (kind: run | need). */
    row: (kind, text) => `[...document.querySelectorAll('.au-row[data-go^="${kind}:"]')]
      .find((e) => e.textContent.includes(${JSON.stringify(text)}))`,
    part: async (i) => {
      await click(`${PANE}.querySelectorAll(".auj-row>button")[${i}]`, "dòng " + i);
      await sleep(200);
    },
    pick: async (label, option) => {
      await click(`${PANE}.querySelector('.auj-ed [aria-label^="${label}"], .auj-ed .dd button')`, label);
      await click(q("[role=option]", option), option);
      await sleep(200);
    },
    more: async (name) => {
      await click(`${PANE}.querySelector(".au-da [aria-haspopup=menu]")`, "Thêm");
      await click(q(".au-menu .menu-item", name), name);
    },
    confirm: (name) => click(`[...document.querySelectorAll("[role=dialog] .btn,[role=alertdialog] .btn,.modal .btn")]
      .find((b) => b.textContent.trim() === ${JSON.stringify(name)})`, `${name} trong hộp hỏi`),
    online: (on) => P("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: -1,
      uploadThroughput: -1 }),
    shot: async (name) => { if (SHOTS) { await sleep(400); await t.shot(`${where.replace(/\W+/g, "-")}-${name}`); } } };
  return h;
}

const SKILL = (n) => ["---", `name: ${n}`, "description: Dùng khi cần tóm tắt nhanh một repo mới.", "---", `# ${n}`, "",
  "1. Đọc README.", ""].join("\n");
const seq = (...l) => "Làm theo các bước #seq="
  + JSON.stringify(l.map((args) => ({ tool: "autopilot_propose", args })));

const PARTS = {
  async "tạo"({ h, api, fresh }) {
    await h.open();
    if (fresh) ok(await h.ev(`!!document.querySelector(".auj-first")`), "tài khoản mới: ô giao việc ở giữa trang");
    else await h.click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
    const ask = `${h.PANE}.querySelector(".auj-wr textarea")`;
    await h.fill(ask, "Mỗi sáng 7h tóm tắt tin giáo dục");
    await h.twice(h.q("button", "Lên kế hoạch"), "Lên kế hoạch");
    ok(await h.until(`!!document.querySelector(".auj-sheet")`, 30_000), "câu thường thành kế hoạch");
    // Đã qua 7 giờ sáng thì hôm nay không còn lần nào.
    ok(await h.until(`document.querySelectorAll(".auj-wk .has").length >= 6`, 8000), "bảy ngày tới có vạch mỗi ngày");
    ok(!(await api("GET", "/api/tasks")).j.tasks.some((x) => /giáo dục/i.test(x.title)),
      "lên kế hoạch thì chưa tạo việc");
    await h.shot("ke-hoach");
    await h.fill(`${h.PANE}.querySelector(".auj-ttl")`, "Tin giáo dục");
    await h.twice(h.q("button", "Lên lịch", h.PANE), "Lên lịch");
    const made = await wait(async () => (await api("GET",
      "/api/tasks")).j.tasks.filter((x) => x.title === "Tin giáo dục"),
      8000);
    await sleep(1200);
    const all = (await api("GET", "/api/tasks")).j.tasks.filter((x) => x.title === "Tin giáo dục");
    ok(all.length === 1, "bấm đúp Lên lịch: đúng một việc", all.length);
    const m = made?.[0] ?? all[0];
    ok(m?.schedule.kind === "daily" && m.schedule.time === "07:00" && m.schedule.tz === HCM, "đúng giờ đã nói",
      m?.schedule);
    ok(await h.until(`!!document.querySelector(".auj-hist, .auj-sheet") && /Tin giáo dục/.test(
      document.querySelector(".au-read .auj-ttl")?.value ?? "")`, 8000), "tạo xong thì mở việc đó");
    ok(/Lần tới 07:00/.test(await h.said()), "việc nói lần tới", (await h.said()).slice(0, 200));
  },

  async "lịch"({ h, api, mk }) {
    const t = await mk("Đủ loại lịch", { kind: "daily", time: "08:00", tz: HCM });
    await h.open(); await h.job(t.title);
    const get = async () => (await api("GET", "/api/tasks")).j.tasks.find((x) => x.id === t.id);
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const kinds = [
      ["Mỗi vài giờ", async () => h.pick("Cách nhau", "6 giờ"), (s) => s.kind === "hourly" && s.every === 6,
        /Mỗi 6 giờ/],
      ["Ngày làm việc", null, (s) => s.kind === "weekdays" && s.time === "08:00", /Thứ Hai – thứ Sáu lúc 08:00/],
      ["Mỗi tuần", async () => h.pick("Vào", "Thứ Năm"), (s) => s.kind === "weekly" && s.weekday === 4,
        /Thứ Năm hằng tuần/],
      ["Cron", async () => h.fill(`${h.PANE}.querySelector(".auj-ed input.mono")`, "30 9 15 * *"),
        (s) => s.kind === "cron" && s.cron === "30 9 15 * *", /Ngày 15 hằng tháng lúc 09:30/],
      ["Một lần", async () => h.fill(`${h.PANE}.querySelector("input[type=date]")`, day),
        (s) => s.kind === "once" && s.at?.startsWith(day), /Một lần lúc/],
      ["Mỗi ngày", null, (s) => s.kind === "daily", /Mỗi ngày lúc/],
    ];
    for (const [name, more, right, text] of kinds) {
      await h.part(1);
      await h.click(h.q("[role=radio]", name, h.PANE), name);
      await more?.();
      await h.btn("Lưu thay đổi");
      await h.told(/Đã lưu/);
      const now = await wait(async () => { const x = await get(); return right(x.schedule) ? x : null; }, 6000);
      ok(!!now, `lịch "${name}" lưu đúng`, (await get()).schedule);
      ok(now && now.enabled && now.next_run_at > Date.now(), `lịch "${name}": có lần tới`, now?.next_run_at);
      ok(await h.saw(text, 6000), `lịch "${name}": tờ việc đọc đúng`, (await h.said()).slice(0, 240));
      await h.until(`!document.querySelector(".toast")`, 6000);
    }
    await h.part(1);
    await h.click(h.q("[role=radio]", "Cron", h.PANE), "Cron");
    await h.fill(`${h.PANE}.querySelector(".auj-ed input.mono")`, "* * * * *");
    await h.btn("Lưu thay đổi");
    await sleep(900);
    ok((await get()).schedule.kind === "daily" && /giờ|phút/.test(await h.toast()),
      "cron mỗi phút bị từ chối kèm lý do",
      await h.toast());
    ok(await h.ev(`${h.PANE}.querySelector(".auj-ed input.mono")?.value === "* * * * *"`),
      "bị từ chối: chữ đã gõ còn đó");
    await h.btn("Bỏ");
    ok(/Mỗi ngày lúc 08:00/.test(await h.said()), "Bỏ: về lịch đang lưu");
    await h.part(1);
    await h.pick("Múi giờ", "London");
    await h.btn("Lưu thay đổi");
    const tz = await wait(async () => { const x = await get(); return x.schedule.tz === "Europe/London" ? x : null; },
      6000);
    ok(!!tz, "múi giờ lưu đúng", (await get()).schedule);
    const want = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })
      .format(tz?.next_run_at ?? 0);
    ok(want === "08:00" && await h.saw(/Lần tới 08:00[^,]*\(London\)/, 6000),
      "lần tới theo giờ của việc, có tên múi giờ",
      (await h.said()).slice(0, 200));
    await h.shot("lich");
  },

  async "sửa"({ h, api, mk }) {
    const t = await mk("Việc sẽ sửa", { kind: "daily", time: "08:00", tz: HCM });
    const get = async () => (await api("GET", "/api/tasks")).j.tasks.find((x) => x.id === t.id);
    await h.open(); await h.job(t.title);
    await h.part(0);
    await h.fill(`${h.PANE}.querySelector(".auj-ed textarea")`, "Yêu cầu mới, còn dở");
    await h.tab(0);
    ok((await get()).prompt === t.prompt, "chưa bấm lưu thì chưa đổi gì");
    await h.job(t.title);
    ok(await h.saw(/Đã mở lại phần bạn đang gõ dở/), "đi khỏi rồi quay lại: còn phần đang sửa",
      (await h.said()).slice(0, 200));
    await h.fill(`${h.PANE}.querySelector(".auj-ttl")`, "Việc đã đổi tên");
    await h.part(2);
    await h.click(h.q("[role=radio]", "Trình duyệt của Synchro", h.PANE), "Trình duyệt của Synchro");
    await h.click(`${h.PANE}.querySelector('[role=switch][aria-label="Nhớ các lần trước"]')`, "Nhớ các lần trước");
    await h.part(3);
    ok(await h.until(`!!document.querySelector(".auj-eff [role=slider], .auj-eff input[type=range]")`, 8000),
      "có thanh nỗ lực");
    await h.ev(`document.querySelector(".auj-eff [role=slider], .auj-eff input[type=range]").focus()`);
    await h.t.key("ArrowRight", "ArrowRight", 39); await h.t.key("ArrowRight", "ArrowRight", 39);
    await h.twice(h.q("button", "Lưu thay đổi", h.PANE), "Lưu thay đổi");
    const x = await wait(async () => { const y = await get(); return y.title === "Việc đã đổi tên" ? y : null; }, 6000);
    ok(x?.prompt === "Yêu cầu mới, còn dở" && x.browser === "synchro" && x.memory === false,
      "tên, yêu cầu, trình duyệt, trí nhớ đều lưu", x);
    ok(!!x?.effort, "mức nỗ lực riêng của việc lưu được", x?.effort);
    ok(x?.next_run_at === t.next_run_at, "không đổi lịch thì lần tới giữ nguyên");
    ok(await h.until(`!${h.q("button", "Lưu thay đổi", h.PANE)}`, 6000), "lưu xong: hết nút Lưu");
  },

  async "chạy"({ h, api, mk, runs }) {
    const t = await mk("Việc chạy lâu", { kind: "daily", time: "08:00", tz: HCM },
      { prompt: "#streamslow Viết thật dài về lịch sử Hà Nội." });
    await h.open(); await h.job(t.title);
    await h.twice(h.q("button", "Chạy ngay", h.PANE), "Chạy ngay");
    ok(await h.saw(/Đang làm/), "chạy ngay: mở luôn lần đang chạy", (await h.said()).slice(0, 200));
    await sleep(800);
    ok((await runs(t.id)).length === 1, "bấm đúp Chạy ngay: đúng một lượt", (await runs(t.id)).length);
    ok(await h.until(`!!${h.q("button", "Dừng", h.PANE)}`, 3000), "đang chạy có nút Dừng");
    await h.fill(`${h.PANE}.querySelector(".auj-say input")`, "Nhớ nhắc cả thời Lý");
    await h.click(`${h.PANE}.querySelector(".auj-say button")`, "Gửi thêm");
    ok(await h.told(/Đã thêm vào việc đang làm|vừa chạy xong/), "nhắn thêm khi đang chạy", await h.toast());
    await h.shot("dang-chay");
    await h.btn("Dừng");
    ok(await h.saw(/[Bb]ạn đã dừng/, 12_000), "dừng: ghi bạn đã dừng, không phải lỗi", (await h.said()).slice(0, 240));
    ok((await runs(t.id))[0]?.status === "stopped", "máy chủ cũng ghi đã dừng", await runs(t.id));
    await h.btn("Chạy lại").catch(() => h.job(t.title).then(() => h.btn("Chạy ngay")));
    ok(await wait(async () => (await runs(t.id)).length === 2, 8000), "chạy lại từ kết quả: có lượt mới");
    await h.job(t.title);
    ok(await h.saw(/Đang chạy từ/), "việc nói đang chạy từ lúc nào", (await h.said()).slice(0, 200));
    await h.btn("Dừng");
    ok(await wait(async () => (await runs(t.id))[0]?.status === "stopped", 10_000), "dừng được từ chính việc đó");
  },

  async "dừng lịch"({ h, api, mk }) {
    const t = await mk("Việc bật tắt", { kind: "daily", time: "08:00", tz: HCM });
    const get = async () => (await api("GET", "/api/tasks")).j.tasks.find((x) => x.id === t.id);
    await h.open(); await h.job(t.title);
    const sw = `${h.PANE}.querySelector(".au-da [role=switch]")`;
    await h.click(sw, "công tắc");
    ok(await wait(async () => !(await get()).enabled, 5000), "tạm dừng");
    ok(await h.saw(/Đang tạm dừng/), "việc nói đang tạm dừng", (await h.said()).slice(0, 160));
    await h.click(sw, "công tắc");
    const on = await wait(async () => { const x = await get(); return x.enabled ? x : null; }, 5000);
    ok(on?.next_run_at > Date.now(), "bật lại: hẹn lần tới");
    ok(await h.saw(/Lần tới 08:00/), "việc nói lần tới", (await h.said()).slice(0, 160));
    if (!h.phone) {
      await h.t.key("Escape", "Escape", 27); await sleep(500);
      await h.click(`${h.q(".au-jr", t.title)}.querySelector("[role=switch]")`, "công tắc trên bảng");
      ok(await wait(async () => !(await get()).enabled, 5000), "tạm dừng ngay trên bảng");
      ok(await h.ev(`!document.querySelector(".au-read .auj-ttl")`), "bấm công tắc thì không mở việc");
    }
    await h.job(t.title);
    await h.more("Xóa việc này");
    ok(await h.until(`/Đoạn chat kết quả vẫn giữ/.test(document.body.innerText)`, 5000),
      "xóa thì hỏi trước, nói mất gì");
    await h.confirm("Hủy");
    ok(!!(await get()), "Hủy: việc còn nguyên");
    await sleep(400);
    await h.more("Xóa việc này");
    await h.confirm("Xóa");
    ok(await wait(async () => !(await get()), 5000), "Xóa: việc mất hẳn");
    ok(await h.until(`!${h.q(".au-jr", t.title)}`, 5000), "việc rời bảng");
  },

  async "duyệt"({ h, api, mk, props, tag, admin }) {
    const S1 = `radar-${tag}`, S2 = `radar-hai-${tag}`, act = `Gửi bản tin ${tag}`, no = `Đăng bài ${tag}`;
    const t = await mk("Repo hay", { kind: "once", tz: HCM }, { prompt: seq(
      { kind: "skill", title: S1, summary: "Tóm tắt repo.", skill_md: SKILL(S1),
        source: "https://github.com/example/radar",
        files: [{ path: "references/notes.md", content: "# Ghi chú" }] },
      { kind: "action", title: act, summary: "Gửi cho nhóm.", instructions: "Soạn ba dòng rồi báo lại." },
      { kind: "action", title: no, summary: "Đăng bài.", instructions: "Đăng bài." },
      { kind: "skill", title: S2, summary: "Skill thứ hai.", skill_md: SKILL(S2) }) });
    ok(await wait(async () => (await props(t.id)).length === 4), "việc gửi bốn đề xuất", (await props(t.id)).length);
    const st = async (title) => (await props(t.id)).find((x) => x.title === title)?.status;
    await h.open();
    ok(/4 việc chờ bạn/.test(await h.ev(`document.querySelector(".au-say")?.innerText ?? ""`)),
      "đầu trang nói bốn việc chờ",
      await h.ev(`document.querySelector(".au-say")?.innerText ?? ""`));
    const need = async (title) => {
      await h.back();
      if (await h.ev(`!!document.querySelector(".au-more") && !(${h.row("need", title)})`)) {
        await h.click(`document.querySelector(".au-more")`, "Xem thêm");
      }
      await h.click(h.row("need", title), "mục " + title);
      await h.saw(new RegExp(title));
    };
    await need(S1);
    ok(await h.saw(/github\.com\/example\/radar/) && /references\/notes\.md/.test(await h.said()),
      "thấy nguồn và tệp kèm theo");
    ok(/Ai dùng được/.test(await h.said()) === admin, "chọn ai dùng được: chỉ quản trị viên thấy");
    await h.btn("Xem và sửa SKILL.md");
    const md = `${h.PANE}?.querySelector(".auj-src")`;
    await h.fill(md, "chữ sai, không có phần đầu");
    await h.btn("Tạo skill");
    ok(await h.told(/SKILL|name|đầu|frontmatter/i), "SKILL.md sai: nói lý do", await h.toast());
    await sleep(800);
    ok(await h.ev(`${md}?.value === "chữ sai, không có phần đầu"`), "SKILL.md sai: vẫn ở mục đó, còn chữ đang sửa",
      (await h.said()).slice(0, 200));
    await h.shot("skill-sai");
    await need(S1);
    if (!(await h.ev(`!!${md}`))) await h.btn("Xem và sửa SKILL.md");
    await h.fill(md, SKILL(S1).replace("Đọc README.", "Đọc README rồi chấm điểm."));
    const again = await h.ev(`!!${h.q("button", "Thử lại", h.PANE)}`);
    await h.twice(h.q("button", again ? "Thử lại" : "Tạo skill", h.PANE), "Tạo skill");
    ok(await wait(async () => (await st(S1)) === "done", 8000), "sửa đúng rồi thì tạo được skill", await st(S1));
    await sleep(700);
    const left = (await props(t.id)).filter((x) => x.status === "pending").length;
    ok(left === 3, "bấm đúp: không duyệt nhầm mục kế", left);
    const sk = (await api("GET", `/api/skills/${S1}`)).j?.skill;
    ok(/chấm điểm/.test(sk?.body ?? ""), "skill là bản đã sửa", sk?.body);
    await need(no);
    await h.btn("Bỏ qua");
    ok(await wait(async () => (await st(no)) === "rejected", 6000), "bỏ qua", await st(no));
    await sleep(600);
    await need(act);
    await h.btn("Xem và sửa việc Synchro sẽ làm");
    await h.fill(`${h.PANE}.querySelector(".auj-src")`, "Soạn đúng một dòng rồi báo lại.");
    await h.btn("Cho phép làm");
    const p = await wait(async () => { const x = (await props(t.id)).find((y) => y.title === act);
      return x?.status === "done" ? x : null; }, 10_000);
    ok(p?.payload.instructions === "Soạn đúng một dòng rồi báo lại." && !!p.payload.run,
      "cho phép: chạy đúng bản đã sửa", p);
    ok(await h.saw(new RegExp(`Đã duyệt: ${act}`), 8000), "mở luôn lượt đang làm việc vừa cho phép",
      (await h.said()).slice(0, 200));
    await h.back();
    await h.click(`document.querySelectorAll(".au-gt [aria-haspopup=menu]")[1]`, "Thêm");
    await h.click(h.q(".au-menu .menu-item", "Đã quyết gần đây"), "Đã quyết gần đây");
    ok(await h.until(`document.querySelectorAll('.au-row[data-go^="need:"]').length >= 3`, 5000),
      "xem lại được các mục đã quyết");
    await h.click(h.row("need", no), "mục đã bỏ qua");
    ok(await h.saw(/Đã bỏ qua/) && !/Cho phép làm/.test(await h.said()), "mục đã quyết: có kết quả, không còn nút");
    for (const s of [S1, S2]) await api("DELETE", `/api/skills/${s}`);
  },

  async "trang web và công cụ"({ h, api, props, db, uid, tag }) {
    // Hai loại này chỉ sinh ra khi việc mở trang thật hay gọi connector: ghi thẳng đề xuất, phần quyết vẫn đi qua app.
    const prefs = async () => (await api("GET", "/api/code/prefs")).j, before = (await prefs()).sites;
    const put = (id, kind, title, payload) => db((d) => d.prepare(`INSERT INTO proposals
      (id, owner, kind, key, title, summary, payload, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, uid, kind, id, title, "Để đọc giá.", JSON.stringify(payload), Date.now()));
    const site = `prs${tag}`, tool = `prt${tag}`, host = `gia-${tag}.example.com`;
    put(site, "site", `Mở trang ${host}`, { host, url: `https://${host}/bang-gia` });
    put(tool, "tool", `Gửi thư ${tag}`, { connector: "Thư thử", tool: "mail_send", input: { to: "a@example.com" } });
    const st = async (id) => (await props(null)).find((x) => x.id === id);
    await h.open(); await h.back();
    await h.click(h.row("need", host), "xin mở trang");
    ok(await h.saw(new RegExp(`${host}/bang-gia`)), "nói rõ trang nào", (await h.said()).slice(0, 200));
    await h.twice(h.q("button", "Cho phép trang này", h.PANE), "Cho phép trang này");
    ok(await wait(async () => (await st(site))?.status === "done", 6000), "cho phép trang");
    ok((await prefs()).sites.includes(host), "trang vào danh sách được phép", (await prefs()).sites);
    await sleep(700);
    ok((await st(tool))?.status === "pending", "bấm đúp: không cho chạy công cụ kế tiếp");
    await h.back();
    await h.click(h.row("need", `Gửi thư ${tag}`), "xin chạy công cụ");
    ok(await h.saw(/mail_send/) && /a@example\.com/.test(await h.said()), "thấy đúng công cụ và nội dung sẽ gửi");
    await h.btn("Gửi");
    ok(await h.told(/Công cụ này không còn/), "connector đã gỡ: nói lý do", await h.toast());
    ok(await h.ev(`!!${h.q("button", "Bỏ", h.PANE)}`), "vẫn ở mục đó để bỏ");
    await h.btn("Bỏ");
    ok(await wait(async () => (await st(tool))?.status === "rejected", 6000), "bỏ, không gửi");
    await api("PATCH", "/api/code/prefs", { sites: before });
  },

  async "lỗi"({ h, api, mk, runs, db }) {
    const t = await mk("Việc hay lỗi", { kind: "once", tz: HCM }, { prompt: "Kiểm tra #500" });
    const failed = (l) => l.length === 3 && l.every((x) => x.status === "error");
    ok(await wait(async () => failed(await runs(t.id)),
      70_000, 1000), "lỗi: tự thử lại hai lần rồi thôi", (await runs(t.id)).map((x) => x.status));
    await h.open();
    ok(await h.until(`!!(${h.row("need", t.title)})`, 8000), "lần chưa xong nằm trong Cần bạn", await h.list());
    await h.click(h.row("need", t.title), "lần chưa xong");
    ok(await h.saw(/Đã tự thử lại 2 lần thử/), "nói đã tự thử lại mấy lần", (await h.said()).slice(0, 400));
    ok(await h.ev(`!!${h.q("button", "Chạy lại", h.PANE)} && !!${h.q("button", "Đổi model", h.PANE)}`),
      "có Chạy lại và Đổi model");
    // Lỗi lạ bằng tiếng Anh: câu chung tiếng Việt ở trên, nguyên văn mở ra xem được.
    db((d) => d.prepare("UPDATE task_runs SET result = json_set(result, '$.error', ?) WHERE task_id = ?")
      .run("Upstream frobnicator exploded", t.id));
    await h.open();
    await h.click(h.row("need", t.title), "lần chưa xong");
    await h.btn("Xem nguyên văn lỗi");
    ok(await h.saw(/Upstream frobnicator exploded/, 3000), "lỗi lạ: xem được nguyên văn", (await h.said()).slice(0,
      300));
    await h.shot("loi");
    await h.btn("Đổi model");
    ok(await h.until(`!!document.querySelector(".auj-row.open .auj-eff, .auj-row.open .dd")`, 8000),
      "Đổi model: mở việc ngay ở dòng Model");
    await h.tab(0);
    await h.click(h.row("need", t.title), "lần chưa xong");
    await api("PATCH", `/api/tasks/${t.id}`, { prompt: "Viết một câu chào." });
    await h.twice(h.q("button", "Chạy lại", h.PANE), "Chạy lại");
    ok(await wait(async () => { const l = await runs(t.id); return l.length === 4 && l[0].status === "done"; }, 30_000),
      "Chạy lại (bấm đúp): đúng một lượt, xong", (await runs(t.id)).map((x) => x.status));
    ok(await h.saw(/Hỏi tiếp/, 25_000), "kết quả tự hiện khi chạy xong", (await h.said()).slice(0, 200));
    await h.back();
    ok(await h.until(`!(${h.row("need", t.title)})`, 8000), "lần lỗi cũ rời Cần bạn");
    // Việc khác cũng lỗi, lần này bỏ qua.
    const u = await mk("Việc lỗi sẽ bỏ qua", { kind: "once", tz: HCM }, { prompt: "Kiểm tra #500" });
    await wait(async () => failed(await runs(u.id)), 70_000, 1000);
    await h.open(); await h.back();
    await h.click(h.row("need", u.title), "lần chưa xong thứ hai");
    await h.online(false);
    await h.btn("Bỏ qua");
    ok(await h.told(/mạng|kết nối|connect/i), "mất mạng: Bỏ qua thì báo lỗi", await h.toast());
    ok(await h.ev(`!!${h.q("button", "Bỏ qua", h.PANE)}`), "mất mạng: mục còn đó");
    await h.online(true);
    await h.btn("Bỏ qua");
    ok(await wait(async () => (await api("GET", "/api/autopilot?count=1")).j.needs === 0, 6000),
      "Bỏ qua: hết việc cần bạn",
      (await api("GET", "/api/autopilot?count=1")).j);
  },

  async "đăng nhập lại"({ h, api, mk, db }) {
    const a = await mk("Việc ghim gói Gemini", { kind: "daily", time: "08:00", tz: HCM });
    const b = await mk("Việc ghim gói Gemini thứ hai", { kind: "daily", time: "09:00", tz: HCM });
    const hold = JSON.stringify({ cli: "agy", login: 4_000_000_000_000, n: 2, off: true });
    db((d) => d.prepare("UPDATE tasks SET hold = ?, enabled = 0, model = ? WHERE id IN (?, ?)")
      .run(hold, "sub-antigravity/gemini-3.5-pro", a.id, b.id));
    await h.open();
    await h.click(h.row("need", "Đăng nhập lại gói Gemini"), "gói phải đăng nhập lại");
    ok(await h.saw(/Việc ghim gói Gemini/) && await h.ev(`!!${h.q("button", "Đăng nhập lại", h.PANE)}`),
      "một mục cho cả gói, nêu các việc đang dừng", (await h.said()).slice(0, 300));
    await h.shot("dang-nhap-lai");
    await h.btn("Đăng nhập lại");
    ok(await h.until(`/#s=/.test(location.hash) && !!document.querySelector(".overlay, [role=dialog]")`, 8000),
      "Đăng nhập lại: mở Cài đặt", await h.ev("location.hash"));
    await h.ev("history.back()");
    ok(await h.until(`/#v=autopilot/.test(location.hash) && !!document.querySelector(".au-panel")`, 6000),
      "Lùi: về Autopilot");
    await sleep(500);
    if (!(await h.saw(/Đổi sang Tự động/, 1500))) await h.click(h.row("need", "Đăng nhập lại gói Gemini"),
      "mở lại mục");
    await h.btn("Đổi sang Tự động");
    const done = await wait(async () => { const l = (await api("GET", "/api/tasks")).j.tasks;
      const two = [a, b].map((x) => l.find((y) => y.id === x.id));
      return two.every((x) => x.enabled && x.next_run_at > Date.now() && !x.relogin) ? two : null; }, 8000);
    ok(!!done, "Đổi sang Tự động: cả hai việc chạy tiếp theo lịch");
  },

  async "chờ Chrome"({ h, api, mk, runs }) {
    const get = async (id) => (await api("GET", "/api/tasks")).j.tasks.find((x) => x.id === id);
    const weekly = await mk("Việc trên Chrome", { kind: "weekly", weekday: 1, time: "08:00", tz: HCM },
      { browser: "user" });
    await h.open(); await h.job(weekly.title);
    await h.btn("Chạy ngay");
    ok(await h.told(/Chrome chưa kết nối/), "chạy ngay khi Chrome tắt: nói rõ", await h.toast());
    for (const [name, how] of [["Chờ Chrome A", "Bỏ lần này"], ["Chờ Chrome B", "Chạy luôn, không cần Chrome"]]) {
      const t = await mk(name, { kind: "once", tz: HCM }, { browser: "user" });
      if (!ok(await wait(async () => (await get(t.id))?.wait_since, 15_000), `${name}: đang chờ`)) continue;
      await h.open();
      await h.click(h.row("need", t.title), "việc chờ Chrome");
      ok(await h.saw(/Đã chờ/), `${name}: nói đã chờ bao lâu`, (await h.said()).slice(0, 200));
      await h.twice(h.q("button", how, h.PANE), how);
      ok(await wait(async () => !(await get(t.id)).wait_since, 6000), `${how}: hết chờ`);
      await sleep(800);
      const n = (await runs(t.id)).length;
      ok(n === (how === "Bỏ lần này" ? 0 : 1), `${how} (bấm đúp): ${n} lượt`);
      if (n) ok(await h.saw(/Đang làm|Hỏi tiếp/, 15_000), "mở luôn lượt vừa chạy", (await h.said()).slice(0, 160));
    }
  },

  async "mạng"({ h, api, mk, props, runs, tag }) {
    const S1 = `mang-${tag}`;
    const t = await mk("Việc lúc mất mạng", { kind: "once", tz: HCM }, { prompt: seq(
      { kind: "skill", title: S1, summary: "Skill lúc mất mạng.", skill_md: SKILL(S1) },
      { kind: "action", title: `Việc kế ${tag}`, summary: "Mục kế.", instructions: "Làm." }) });
    await wait(async () => (await props(t.id)).length === 2);
    await h.open();
    await h.back();
    await h.click(h.row("need", S1), "đề xuất");
    await h.btn("Xem và sửa SKILL.md");
    const md = `${h.PANE}?.querySelector(".auj-src")`, mine = SKILL(S1).replace("Đọc README.", "Bản sửa của tôi.");
    await h.fill(md, mine);
    await h.online(false);
    await h.btn("Tạo skill");
    ok(await h.told(/mạng|kết nối|connect/i), "mất mạng: quyết thì báo lỗi", await h.toast());
    await sleep(700);
    ok(await h.ev(`${md}?.value === ${JSON.stringify(mine)}`), "mất mạng: vẫn ở mục đó, còn bản đang sửa",
      (await h.said()).slice(0, 160));
    await h.shot("mat-mang");
    await h.online(true);
    if (!(await h.ev(`!!${md}`))) { await h.back(); await h.click(h.row("need", S1), "đề xuất"); }
    await sleep(300);
    await h.btn("Tạo skill");
    ok(await wait(async () => (await props(t.id)).find((x) => x.title === S1)?.status === "done", 8000),
      "có mạng lại: bấm lại là được");
    ok(/Bản sửa của tôi/.test((await api("GET", `/api/skills/${S1}`)).j?.skill?.body ?? ""),
      "skill là bản đã sửa lúc mất mạng");
    await api("DELETE", `/api/skills/${S1}`);

    const w = await mk("Sửa lúc mất mạng", { kind: "daily", time: "08:00", tz: HCM });
    await h.open(); await h.job(w.title);
    await h.part(0);
    await h.fill(`${h.PANE}.querySelector(".auj-ed textarea")`, "Gõ khi mất mạng");
    await h.online(false);
    await h.btn("Lưu thay đổi");
    ok(await h.told(/mạng|kết nối|connect/i), "mất mạng: lưu thì báo lỗi", await h.toast());
    ok(await h.ev(`${h.PANE}.querySelector(".auj-ed textarea")?.value === "Gõ khi mất mạng"`), "chữ đang sửa còn đó");
    await h.until(`!document.querySelector(".toast")`, 7000);
    await h.click(`${h.PANE}.querySelector(".au-da [role=switch]")`, "công tắc");
    ok(await h.told(/mạng|kết nối|connect/i), "mất mạng: gạt công tắc thì báo lỗi", await h.toast());
    await sleep(700);
    ok(await h.ev(`${h.PANE}.querySelector(".au-da [role=switch]")?.getAttribute("aria-checked") === "true"`),
      "công tắc trở về đúng trạng thái thật");
    await h.online(true);
    await h.btn("Lưu thay đổi");
    ok(await wait(async () => (await api("GET",
      "/api/tasks")).j.tasks.find((x) => x.id === w.id).prompt === "Gõ khi mất mạng",
      6000), "có mạng lại: lưu được");
    ok(await wait(async () => (await api("GET", "/api/tasks")).j.tasks.find((x) => x.id === w.id).enabled, 1000),
      "việc vẫn đang bật");

    // Gỡ lúc mất mạng: dòng trở lại, không biến mất khi máy chủ vẫn còn.
    await h.open(); await h.back();
    await h.click(h.row("run", t.title), "kết quả");
    await h.saw(/Hỏi tiếp/);
    await h.online(false);
    await h.more("Gỡ khỏi danh sách");
    ok(await h.told(/mạng|kết nối|connect/i), "mất mạng: gỡ thì báo lỗi", await h.toast());
    await sleep(600);
    ok(await h.ev(`!!(${h.row("run", t.title)})`), "dòng chưa gỡ được thì còn trong danh sách", await h.list());
    await h.online(true);

    // Mở một kết quả cũ (không còn ở trang đầu) đúng lúc mất mạng: không được nói là nó không còn.
    const [last] = await runs(t.id);
    await h.t.P("Network.setBlockedURLs", { urls: ["*api/autopilot?run=*"] });
    await h.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o);
      if (!/\\/api\\/autopilot$/.test(String(u)) || o?.method === "POST") return r;
      const j = await r.json(); return new Response(JSON.stringify({ ...j, items: j.items.filter((x) => x.run !== ${
  JSON.stringify(last.run)}) }), { status: 200, headers: { "content-type": "application/json" } }); }; return 1; })()`);
    await h.ev(`document.dispatchEvent(new Event("visibilitychange"))`);
    await sleep(900);
    await h.job(t.title);
    await h.btn("Kết quả gần nhất");
    await sleep(900);
    ok(!/không còn trong Autopilot/.test(await h.said()), "không tải được kết quả: không nói là nó không còn",
      (await h.said()).slice(0, 200));
    await h.t.P("Network.setBlockedURLs", { urls: [] });
    ok(await h.saw(/Hỏi tiếp/, 1000) || (await h.btn("Thử lại").then(() => h.saw(/Hỏi tiếp/), () => false)),
      "có mạng lại: mở được kết quả", (await h.said()).slice(0, 200));

    // Đi khỏi trong lúc Synchro đang lên kế hoạch: kế hoạch vẫn còn khi quay lại.
    await h.open();
    await h.click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
    if (await h.ev(`!!${h.q("button", "Viết lại", h.PANE)}`)) await h.btn("Viết lại");
    await h.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => {
      const r = await f(u, o);
      if (/tasks\\/plan/.test(String(u))) await new Promise((y) => setTimeout(y, 2500));
      return r; };
      return 1; })()`);
    await h.fill(`${h.PANE}.querySelector(".auj-wr textarea")`, "Mỗi tối 9h tổng kết tin thể thao");
    await h.btn("Lên kế hoạch");
    await h.tab(1);
    await sleep(4500);
    await h.click(`document.querySelector(".au-top>.btn.dark")`, "Việc mới");
    ok(await h.until(`!!${h.PANE}?.querySelector(".auj-sheet")`, 3000),
      "đi khỏi lúc đang lên kế hoạch: quay lại thấy kế hoạch",
      (await h.said()).slice(0, 160));
    if (await h.ev(`!!${h.q("button", "Viết lại", h.PANE)}`)) await h.btn("Viết lại");
    await h.fill(`${h.PANE}.querySelector(".auj-wr textarea")`, "");
  },

  async "hai tab"({ h, other, api, mk, props, runs, tag }) {
    const A = `Mục hai tab ${tag}`, t = await mk("Việc hai tab", { kind: "once", tz: HCM }, { prompt: seq(
      { kind: "action", title: A, summary: "Chỉ làm một lần.", instructions: "Viết một câu." }) });
    await wait(async () => (await props(t.id)).length === 1);
    const w = await other();
    for (const x of [h, w]) {
      await x.open(); await x.back();
      await x.click(x.row("need", A), "đề xuất"); await x.saw(new RegExp(A));
    }
    await h.btn("Cho phép làm");
    ok(await wait(async () => (await props(t.id))[0].status === "done", 8000), "tab thứ nhất cho phép");
    await w.btn("Cho phép làm").catch(() => undefined);
    // Tab thứ hai hỏi lại máy chủ rồi mới đổi; máy bận thì quá một giây.
    await w.until(`!/Cho phép làm/.test(${w.PANE}?.innerText ?? "")`, 8000);
    const acts = (await api("GET", "/api/autopilot")).j.items.filter((x) => x.kind === "action" && x.title.includes(A));
    ok(acts.length === 1, "tab thứ hai bấm sau: không làm lần hai", acts.length);
    ok(!/Cho phép làm/.test(await w.said()), "tab thứ hai thấy mục đã xong", (await w.said()).slice(0, 200));
    const j = await mk("Việc xóa ở tab kia", { kind: "daily", time: "08:00", tz: HCM });
    const seen = `document.dispatchEvent(new Event("visibilitychange"))`;
    await w.open(); await w.job(j.title);
    await h.open(); await h.job(j.title);
    await h.click(`${h.PANE}.querySelector(".au-da [role=switch]")`, "công tắc");
    await wait(async () => !(await api("GET", "/api/tasks")).j.tasks.find((x) => x.id === j.id).enabled, 5000);
    await w.ev(seen);
    ok(await w.saw(/Đang tạm dừng/, 17_000), "tab kia tự thấy việc vừa tạm dừng", (await w.said()).slice(0, 160));
    await h.more("Xóa việc này"); await h.confirm("Xóa");
    await wait(async () => !(await api("GET", "/api/tasks")).j.tasks.some((x) => x.id === j.id), 5000);
    await w.ev(seen);
    ok(await w.saw(/Việc này không còn/, 17_000), "tab kia nói việc không còn", (await w.said()).slice(0, 160));
    const k = await mk("Việc chạy ở hai tab", { kind: "daily", time: "08:00", tz: HCM },
      { prompt: "#streamslow Viết dài." });
    for (const x of [h, w]) { await x.open(); await x.job(k.title); }
    await Promise.all([h.btn("Chạy ngay"), w.btn("Chạy ngay")]);
    await sleep(1500);
    ok((await runs(k.id)).length === 1, "hai tab cùng bấm Chạy ngay: một lượt", (await runs(k.id)).length);
    ok(await h.saw(/Đang làm/) && await w.saw(/Đang làm/), "cả hai tab mở cùng lượt đang chạy");
    await h.btn("Dừng");
    ok(await w.saw(/[Bb]ạn đã dừng/, 17_000), "dừng ở tab này, tab kia tự đổi theo", (await w.said()).slice(0, 160));
  },

  async "địa chỉ"({ h, api, mk, runs, db, uid }) {
    const t = await mk("Việc có kết quả", { kind: "once", tz: HCM }, { prompt: "Viết một câu chào." });
    await wait(async () => (await runs(t.id))[0]?.status === "done");
    await h.open("#v=inbox");
    ok(await h.until(`location.hash === "#v=autopilot"`, 5000), "địa chỉ cũ #v=inbox mở đúng trang",
      await h.ev("location.hash"));
    // Thông báo không cần model, có nút tới đúng chỗ.
    const id = `ntc_${TAG}${uid.slice(-4)}`;
    db((d) => d.prepare("INSERT INTO notices (id, owner, title, text, link, at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, uid, "Autopilot cần bạn đăng nhập lại gói Gemini", "Đăng nhập lại là việc tự chạy tiếp.",
        "settings:Providers", Date.now()));
    await h.open(); await h.back();
    await h.click(h.row("run", "Autopilot cần bạn đăng nhập lại gói Gemini"), "thông báo");
    ok(await h.saw(/Thông báo của Synchro/) && await h.ev(`!!${h.q("button", "Đăng nhập lại", h.PANE)}`),
      "thông báo có nút sửa");
    ok(await wait(async () => (await api("GET", "/api/autopilot")).j.items.find((x) => x.run === id)?.read, 5000),
      "mở thông báo là đã đọc");
    await h.btn("Đăng nhập lại");
    ok(await h.until(`/#s=/.test(location.hash)`, 6000), "nút mở Cài đặt");
    await h.ev("history.back()");
    ok(await h.until(`location.hash === "#v=autopilot" && !!document.querySelector(".au-panel")`, 6000),
      "Lùi: về Autopilot");

    // Lùi và Tới giữa danh sách và thứ đang mở.
    await h.open(); await h.back(); await h.tab(1);
    await h.click(h.q(".au-jr", t.title), "việc");
    await h.saw(/Kết quả gần nhất/);
    await h.btn("Kết quả gần nhất");
    ok(await h.saw(/Hỏi tiếp/), "mở kết quả từ việc");
    if (h.phone) {
      const title = `document.querySelector(".au-read .auj-ttl")?.value === ${JSON.stringify(t.title)}`;
      const listed = `!!document.querySelector(".au-list") && !document.querySelector(".au-read")`;
      await h.ev("history.back()");
      ok(await h.until(title, 4000), "Lùi từ kết quả: về việc vừa xem", (await h.said()).slice(0, 120));
      await h.ev("history.forward()");
      ok(await h.saw(/Hỏi tiếp/, 5000), "Tới: mở lại kết quả đó", (await h.said()).slice(0, 120));
      await h.back();
      ok(await h.until(listed, 3000), "nút Quay lại: về thẳng danh sách");
      await h.click(h.q(".au-jr", t.title), "việc");
      await h.ev("history.back()");
      ok(await h.until(listed, 4000), "Lùi từ việc: về danh sách, không rời Autopilot", await h.ev("location.hash"));
      await h.click(h.q(".au-jr", t.title), "việc");
      await sleep(300);
      await h.t.P("Page.reload");
      ok(await h.until(title, 60_000), "tải lại trang: vẫn ở việc đang xem");
      await h.ev("history.back()");
      ok(await h.until(listed, 4000), "tải lại rồi Lùi: về danh sách");
    } else {
      await h.click(h.q("button", t.title, `${h.PANE}.querySelector(".au-ov")`), "tên việc trên kết quả");
      ok(await h.saw(/Kết quả gần nhất/), "từ kết quả về việc của nó");
    }

    // Mở đoạn chat kết quả rồi quay lại.
    await h.open(); await h.back();
    await h.click(h.row("run", t.title), "kết quả");
    await h.btn("Hỏi tiếp");
    ok(await h.until(`/#c=/.test(location.hash) && !document.querySelector(".au-panel")`, 10_000),
      "Hỏi tiếp: mở đoạn chat kết quả");
    await h.ev("history.back()");
    ok(await h.until(`!!document.querySelector(".au-panel")`, 8000), "Lùi từ đoạn chat: về Autopilot");
    // Bảng lệnh mở đúng kết quả.
    if (!h.phone) {
      await h.t.P("Page.navigate", { url: `${B}/?t=pal` });
      await h.until(`!!document.querySelector("textarea")`, 60_000);
      await sleep(600);
      await h.t.key("k", "KeyK", 75, 4);
      await h.until(`!!document.querySelector(".pal input, [role=dialog] input")`, 6000);
      await h.t.type("Việc có kết quả");
      await sleep(1200);
      const hit = `[...document.querySelectorAll("[role=option],.pal-row,.pal button")]
        .find((e) => e.textContent.includes("Việc có kết quả"))`;
      await h.click(hit, "kết quả trong bảng lệnh");
      ok(await h.until(`!!document.querySelector(".au-read, .msgs, #c")`,
        8000) || /#c=|autopilot/.test(await h.ev("location.hash")),
        "bảng lệnh mở được kết quả", await h.ev("location.hash"));
    }
  },

  async "sản phẩm"({ h, mk, runs }) {
    const t = await mk("Bản trình bày tuần", { kind: "once", tz: HCM }, { prompt: "Làm bản trình bày #deck4" });
    ok(await wait(async () => (await runs(t.id))[0]?.status === "done", 60_000), "việc làm bản trình bày xong");
    await h.open(); await h.back();
    await h.click(h.row("run", t.title), "kết quả");
    const card = `${h.PANE}?.querySelector(".auj-out>button")`;
    ok(await h.until(`!!(${card})`, 8000), "bản trình bày là một thẻ trong kết quả", (await h.said()).slice(0, 200));
    await h.btn("PowerPoint");
    // Máy thử không có Chromium của workspace thì máy chủ từ chối kèm lý do; có thì tệp phải về thật.
    let said = "";
    await wait(async () => { said = await h.toast(); return /PowerPoint/.test(said); }, 40_000, 100);
    if (/chưa có Chromium/.test(said)) ok(true, "không xuất được PowerPoint ở máy này: nói đúng lý do");
    else {
      ok(/Đã tải tệp PowerPoint/.test(said), "tải được PowerPoint", said);
      const file = await wait(async () => readdirSync(h.t.downloads).find((f) => f.endsWith(".pptx")), 10_000);
      ok(file && statSync(path.join(h.t.downloads, file)).size > 5000, "tệp .pptx có trong thư mục tải về", file);
      if (file) rmSync(path.join(h.t.downloads, file));
    }
    await h.click(card, "thẻ bản trình bày");
    ok(await h.until(`/#c=/.test(location.hash) && !!document.querySelector("iframe")`, 15_000),
      "bấm thẻ: mở đoạn chat kèm khung xem", await h.ev("location.hash"));
    await h.ev("history.back()");
    ok(await h.until(`!!document.querySelector(".au-panel")`, 8000), "Lùi: về Autopilot");
  },

  async "danh sách"({ h, api, mk, runs }) {
    const a = await mk("Giá vàng sáng nay", { kind: "once", tz: HCM }, { prompt: "Viết một câu về giá vàng." });
    const b = await mk("Tin bóng đá", { kind: "once", tz: HCM }, { prompt: "Viết một câu về bóng đá." });
    await wait(async () => (await runs(a.id))[0]?.status === "done" && (await runs(b.id))[0]?.status === "done");
    const items = async () => (await api("GET", "/api/autopilot")).j.items;
    await h.open(); await h.back();
    const n = () => h.ev(`document.querySelectorAll('.au-row[data-go^="run:"]').length`);
    await h.click(`document.querySelector('.au-top [aria-label="Tìm"]')`, "Tìm");
    await h.t.type("gia vang");
    ok(await h.until(`document.querySelectorAll('.au-row[data-go^="run:"]').length === 1
      && !!(${h.row("run", a.title)})`, 5000), "tìm không dấu ra đúng một kết quả", await h.list());
    await h.t.key("Escape", "Escape", 27); await sleep(400);
    ok((await n()) >= 2, "Esc: bỏ tìm", await n());
    const menu = async (i, name) => {
      await h.click(`document.querySelectorAll(".au-gt [aria-haspopup=menu]")[${i}]`, "danh mục");
      await h.click(h.q(".au-menu .menu-item", name), name); await sleep(400);
    };
    await menu(0, b.title);
    ok(await h.ev(`!!(${h.row("run", b.title)}) && !(${h.row("run", a.title)})`), "lọc theo việc", await h.list());
    await h.click(h.q("button", "Bỏ lọc"), "Bỏ lọc");
    // Đọc, đánh dấu chưa đọc, gỡ.
    await h.click(h.row("run", a.title), "kết quả");
    ok(await wait(async () => (await items()).find((x) => x.task === a.id).read, 5000), "mở ra là đã đọc");
    await h.more("Đánh dấu chưa đọc");
    ok(await wait(async () => !(await items()).find((x) => x.task === a.id).read, 5000), "đánh dấu chưa đọc");
    await sleep(500); await h.back();
    await menu(0, "Chưa đọc");
    ok(await h.ev(`!!(${h.row("run", a.title)})`), "lọc chưa đọc", await h.list());
    await h.click(h.q("button", "Bỏ lọc"), "Bỏ lọc");
    await menu(1, "Đánh dấu đã đọc hết");
    ok(await wait(async () => (await items()).every((x) => x.read), 5000), "đánh dấu đã đọc hết");
    await menu(1, "Chọn nhiều kết quả");
    const all = h.q(".au-ft.pick button", "Chọn tất cả");
    if (ok(await h.until(`!!(${all})`, 3000), "chọn nhiều: có Chọn tất cả")) {
      await h.click(all, "Chọn tất cả");
      const total = await n(), says = await h.ev(`document.querySelector(".au-ft.pick")?.innerText ?? ""`);
      ok(says.includes(String(total)), "Chọn tất cả: chọn đủ mọi dòng", { total, says });
      await h.click(h.q(".au-ft.pick button", "Bỏ chọn"), "Bỏ chọn");
    }
    await h.click(h.row("run", b.title), "chọn một dòng");
    await h.shot("chon-nhieu");
    await h.click(h.q(".au-ft.pick button", "Gỡ"), "Gỡ");
    await h.confirm("Gỡ");
    const only = (l) => !l.some((x) => x.task === b.id) && l.some((x) => x.task === a.id);
    ok(await wait(async () => only(await items()),
      6000), "gỡ đúng dòng đã chọn", (await items()).map((x) => x.title));
    ok((await api("GET", "/api/tasks")).j.tasks.some((x) => x.id === b.id), "gỡ kết quả thì việc vẫn còn");
    // Chọn nhiều việc: tạm dừng, bật lại, xóa.
    const two = [await mk("Nhóm một", { kind: "daily", time: "08:00", tz: HCM }),
      await mk("Nhóm hai", { kind: "daily", time: "09:00", tz: HCM })];
    const st = async () => two.map((x) => all2.find((y) => y.id === x.id)?.enabled ?? null);
    let all2 = [];
    const load = async () => { all2 = (await api("GET", "/api/tasks")).j.tasks; return st(); };
    await h.open(); await h.tab(1);
    const pick = async (name) => {
      // Thao tác trước xong hẳn mới bắt đầu chọn lại, không thì bấm trúng lúc đang thoát.
      await h.until(`!document.querySelector(".au-ft.pick")`, 10_000);
      await h.click(`document.querySelector('.au-bar [aria-label="Chọn nhiều việc"]')`, "Chọn nhiều việc");
      for (const x of two) await h.click(h.q(".au-jr", x.title), x.title);
      await h.click(h.q(".au-ft.pick button", name), name); await sleep(400);
    };
    await pick("Tạm dừng");
    ok(await wait(async () => (await load()).every((x) => x === false), 6000), "tạm dừng nhiều việc", await st());
    await sleep(600); await pick("Bật lại");
    ok(await wait(async () => (await load()).every((x) => x === true), 6000), "bật lại nhiều việc", await st());
    await sleep(600); await pick("Xóa"); await h.confirm("Xóa");
    ok(await wait(async () => (await load()).every((x) => x === null), 6000), "xóa nhiều việc", await st());
  },
};

function db(f) {
  const d = new (createRequire(path.join(process.cwd(), "package.json"))("better-sqlite3"))(
    process.env.MOCK_DB ?? path.join(process.cwd(), "data-mock", "synchro.db"));
  d.pragma("busy_timeout = 5000");
  try { return f(d); } finally { d.close(); }
}

async function tour(who, phone, port) {
  const admin = who === "quản trị", u = admin ? null : await tempUser(B, `flows${phone ? "p" : "d"}`,
    { verified: true });
  const root = admin ? await adminClient(B) : null, api = (u ?? root).api;
  // Mỗi phần bắt đầu bằng tài khoản trống nên có bước dọn sạch. Tài khoản quản trị là của chung: đang có việc hay kết
  // quả của ai khác thì không đụng vào.
  if (root) {
    const [tasks, seen, asks] = [await api("GET", "/api/tasks"), await api("GET", "/api/autopilot?limit=100"),
      await api("GET", "/api/autopilot/proposals")];
    // Thông báo ElevenLabs đổi model tự đến khi máy thử vừa bật, không phải kết quả của ai: bước dọn bỏ nó đi.
    const left = seen.j.items.filter((x) => x.kind !== "notice");
    if (tasks.j.tasks.length || left.length || asks.j.proposals.length) {
      where = `quản trị, ${phone ? "điện thoại" : "máy tính"}`;
      ok(false, "tài khoản quản trị phải chưa có gì trong Autopilot; dọn tay rồi chạy lại");
      return;
    }
  }
  const me = u ?? { cookie: root.cookie(), uid: (await api("GET", "/api/auth/me")).j.user.id };
  const t = await openChrome({ base: B, port, name: "autopilot-flows", shots: SHOTS });
  const titles = new Set(["Tin giáo dục"]), began = Date.now();
  const ctx = { api, db, admin, uid: me.uid, tag: `${TAG}${admin ? "a" : "m"}${phone ? "p" : "d"}`, fresh: true,
    h: hands(t, phone),
    mk: async (title, schedule, o = {}) => {
      titles.add(title);
      const r = await api("POST", "/api/tasks", { title, prompt: "Tóm tắt tin công nghệ.", schedule, model: MODEL,
        ...o });
      if (!r.j?.task) throw new Error(`không tạo được việc: ${JSON.stringify(r)}`);
      return r.j.task;
    },
    runs: async (id) => (await api("GET", `/api/tasks/${id}/runs`)).j?.runs ?? [],
    props: async (id) => ((await api("GET",
      "/api/autopilot/proposals?all=1")).j?.proposals ?? [])
      .filter((x) => x.task === id) };
  // Đoạn chat kết quả ở lại khi xóa việc. Người dùng tạm bị xóa hẳn nên đi theo; tài khoản quản trị thì phải tự dọn.
  const dropChats = async () => {
    const mine = [];
    for (let since = 0, more = true; more;) {
      const { j } = await api("GET", `/api/chats?since=${since}`), last = Math.max(since, ...j.items.map((x) => x.rev));
      mine.push(...j.items.filter((x) => x.kind === "chat" && !x.deleted && Number(x.id) > began
        && [...titles].some((t) => String(JSON.parse(x.data).title).startsWith(`${t} · `))));
      more = !!j.more && last > since; since = last;
    }
    const upd = Date.now(), items = mine.map(({ id }) => ({ kind: "chat", id, upd, deleted: true }));
    await api("PUT", "/api/chats", { items });
  };
  const clear = async () => {
    for (const x of (await api("GET", "/api/tasks")).j?.tasks ?? []) await api("DELETE", `/api/tasks/${x.id}`);
    for (const p of (await api("GET", "/api/autopilot/proposals")).j?.proposals ?? []) {
      await api("POST", "/api/autopilot/proposals", { id: p.id, decision: "reject" });
    }
    const l = (await api("GET", "/api/autopilot?limit=100")).j?.items ?? [];
    await api("POST", "/api/autopilot", { remove: l.map((x) => x.run) });
  };
  let second = null;
  try {
    const ready = async (x) => {
      await x.P("Network.setCookie", { name: "synchro_session", value: me.cookie.split("=")[1], url: B });
      await x.size(phone ? 390 : 1440, phone ? 844 : 900, phone);
    };
    await ready(t);
    ctx.other = async () => {
      if (!second) {
        second = await openChrome({ base: B, port: port + 1, name: "autopilot-flows-2", shots: SHOTS });
        await ready(second);
      }
      return hands(second, phone);
    };
    await clear();
    for (const [name, part] of Object.entries(PARTS)) {
      if (ONLY.length && !ONLY.includes(name)) continue;
      where = `${who}, ${phone ? "điện thoại" : "máy tính"}, ${name}`;
      console.log(where);
      try { await part(ctx); } catch (e) {
        ok(false, `đi hết phần này: ${e.message}`);
        await t.shot(`hong-${where.replace(/[\s,]+/g, "-")}`).catch(() => console.log("  (không chụp được ảnh)"));
      }
      ctx.fresh = false;
      // Phần sau bắt đầu với tài khoản trống, có mạng.
      await ctx.h.online(true);
      await clear();
    }
    const logs = [...t.logs, ...(second?.logs ?? [])];
    ok(!logs.length, "không lỗi JavaScript nào trong cả buổi", logs.slice(0, 3));
  } finally {
    t.close(); second?.close();
    await clear();
    if (root) await dropChats();
    await u?.remove();
  }
}

const port = Number(process.env.CDP_PORT ?? 9430);
const WHO = process.env.WHO ? [process.env.WHO] : ["thường", "quản trị"];
const SCREEN = process.env.SCREEN ? [process.env.SCREEN] : ["máy tính", "điện thoại"];
for (const who of WHO) for (const s of SCREEN) await tour(who, s === "điện thoại", port);
if (bad.length) console.log(`\nChưa đạt:\n${bad.map((x) => `- ${x}`).join("\n")}`);
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
