// Orchestra trên bản chạy giả lập (npm run dev:mock, Chrome ẩn): việc có nhiều nhánh hiện thẻ Workflow trong lượt (tên
// việc, "Workflow · N agent · thời gian", hàng ô vuông mỗi nhánh một ô cộng ô cuối của trưởng nhóm, mũi tên mở chi tiết
// gồm sơ đồ nhóm, phân công và nhật ký), không có vòng xoay; thời gian chạy tiếp khi nhóm làm; tải lại trang vẫn còn;
// câu đơn giản không có thẻ; chọn tay model vẫn chia; giao diện tiếng Anh dịch đủ; Synchro Code và Autopilot dùng cùng
// thẻ. Máy tính (sáng) và 390px (tối), không cuộn ngang. CLI / API giả lập trả kế hoạch, phần việc và kết quả duyệt
// (mock-cli-common.cjs mockOrchestra).
// Chạy tay: BASE=http://localhost:3200 SHOTS=/tmp/orc node tests/ui/orchestra.mjs
import { createRequire } from "node:module";
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.BASE ?? "http://localhost:3200";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const { cookie, uid } = await login(B);
// Lượt bằng khóa API tính vào hạn mức chi phí của tài khoản quản trị thử: bắt đầu từ mức dùng 0 như các bộ khác.
if (!process.env.BASE) {
  const Sqlite = createRequire(process.cwd() + "/package.json")("better-sqlite3");
  const db = new Sqlite(process.cwd() + "/data-mock/synchro.db");
  db.pragma("busy_timeout = 5000");
  db.prepare("DELETE FROM usage_events WHERE user_id = ?").run(uid); db.close();
}
const api = (method, p, body) => fetch(B + p, {
  method, headers: { "content-type": "application/json", origin: B, cookie }, body: body && JSON.stringify(body),
}).then((r) => r.json().catch(() => null));

const R = Date.now() % 100000;
const ASK = (k) => "Tìm hiểu thị trường xe điện ở Việt Nam năm 2025 (doanh số, các hãng chính, chính sách ưu đãi)"
  + ` rồi viết báo cáo 2 trang có bảng so sánh và khuyến nghị cho nhà đầu tư. #slow mã ${R}${k}`;
const port = Number(process.env.CDP_PORT ?? 9371);
const t = await openChrome({ base: B, port, name: "orchestra", shots: process.env.SHOTS });
const { P, ev, until } = t;
const lastAi = `[...document.querySelectorAll(".ai-msg")].at(-1)`;
const card = `${lastAi}?.querySelector(".orc")`;
const send = async (text) => {
  await ev(`document.querySelector(".composer textarea").focus()`);
  await t.type(text);
  await t.key("Enter", "Enter", 13);
};
const open = async (theme, lang = "vi", model = "auto") => {
  await P("Page.navigate", { url: B + "/" });
  await until(`!!document.querySelector(".composer textarea")`, 60000);
  await ev(`localStorage.setItem("u:${uid}:model", ${JSON.stringify(model)}); localStorage.setItem("theme", "${theme}");
    localStorage.setItem("p:uilang", ${JSON.stringify(JSON.stringify(lang))})`);
  await P("Page.reload", {});
  await until(`!!document.querySelector(".composer textarea")`, 60000);
  await P("Page.bringToFront");
  await sleep(800);
};
// Câu trả lời giả lập có thể mở khung artifact (trên điện thoại che cả màn hình): đóng lại, cuộn tới thẻ rồi mới chụp.
const view = async (sel = card) => {
  const close = `button.icon-btn[aria-label="Đóng"], button.icon-btn[aria-label="Close"]`;
  await ev(`document.querySelector(${JSON.stringify(close)})?.click()`);
  await sleep(300);
  await ev(`${sel}?.scrollIntoView({ block: "center" })`);
  await sleep(300);
};
const settled = `!!${card} && !${card}.classList.contains("live") && !${lastAi}.classList.contains("ai-streaming")`;
// Thẻ đọc từ trang: tên, dòng phụ, các ô, có vòng xoay không, đang mở không.
const read = (sel = card) => ev(`(() => { const c = ${sel}; if (!c) return null; return {
  live: c.classList.contains("live"), open: c.classList.contains("open"),
  title: c.querySelector(".orc-ti")?.innerText,
  sub: [...c.querySelectorAll(".orc-sub > span")].map((x, k) => (k && getComputedStyle(x, "::before").content
    .includes("·") ? "· " : "") + x.textContent).join(" "),
  cells: [...c.querySelectorAll(".orc-c")].map((x) => x.className.replace("orc-c", "").trim()),
  spin: c.querySelectorAll(".spinner, .orc-spin, [class*=spin]").length,
  chev: !!c.querySelector(".orc-top svg") }; })()`);
const fits = (w, sel = card) => ev(`(() => { const c = ${sel}; if (!c) return null; const r = c.getBoundingClientRect();
  return { l: r.left, r: r.right, page: document.documentElement.scrollWidth, w: ${w} }; })()`);
// Màu nền của ô đang chạy theo token --ds-info của giao diện hiện tại (sáng / tối khác nhau).
const runColor = (sel = card) => ev(`(() => { const c = ${sel}; const d = document.createElement("i");
  d.className = "orc-c run"; c.querySelector(".orc-cells").append(d); const bg = getComputedStyle(d).backgroundColor;
  d.remove(); return bg; })()`);
// Ghi bản đầu tiên của thẻ ngay khi nó hiện (lúc trưởng nhóm còn đang chia việc, trước khi có nhánh nào).
const watchFirst = () => ev(`(() => { window.__orcFirst = null; const o = new MutationObserver(() => {
  const c = [...document.querySelectorAll(".ai-msg")].at(-1)?.querySelector(".orc");
  if (!c) return;
  window.__orcFirst = [...c.querySelectorAll(".orc-c")].map((x) => x.className.replace("orc-c", "").trim());
  o.disconnect(); }); o.observe(document.body, { childList: true, subtree: true }); })()`);
// Thẻ thành viên trên sơ đồ: nằm trọn trong thẻ, tên không bị cắt.
const chartFits = (sel = card) => ev(`(() => { const c = ${sel}; const box = c.getBoundingClientRect();
  return [...c.querySelectorAll(".orc-m")].map((m) => { const r = m.getBoundingClientRect(), b = m.querySelector("b");
    return { name: b.textContent, inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5,
      whole: b.scrollWidth <= b.clientWidth + 1 }; }); })()`);
const colors = {};
try {
  await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
  for (const [w, h, theme, label] of [[1280, 860, "light", "máy tính, sáng"], [390, 780, "dark", "390px, tối"]]) {
    console.log(`━━ ${label}`);
    await t.size(w, h, w < 500);
    await open(theme);
    await watchFirst();
    await send(ASK(w));
    ok(await until(`!!${card}`, 90000), "việc nhiều nhánh: thẻ Workflow hiện trong lượt đang chạy");
    const first = await ev("window.__orcFirst");
    ok(first?.length === 1 && first[0].includes("lead") && first[0].includes("run"),
      "thẻ hiện ngay lúc trưởng nhóm chia việc: một ô trưởng nhóm đang chạy", first);
    ok(await until(`${card}?.querySelectorAll(".orc-c").length === 4`, 60000), "giao việc xong: mỗi nhánh một ô");
    const live = await read();
    ok(live?.live && !live.open && live.title === "Báo cáo thị trường xe điện" && live.chev,
      "đang chạy: thẻ gọn, tên việc do trưởng nhóm đặt, có mũi tên", live);
    ok(/^Workflow · \d+ agent · \d+s$/.test(live?.sub ?? ""), "một dòng: Workflow · N agent · thời gian", live?.sub);
    ok(live?.cells.length === 4 && live.cells.at(-1).includes("lead"), "mỗi nhánh một ô, ô cuối là trưởng nhóm",
      live?.cells);
    ok(live?.spin === 0, "không có vòng xoay trên thẻ", live?.spin);
    colors[theme] = await runColor();
    const s1 = (await read())?.sub;
    await sleep(2200);
    const now = await read();
    ok(!now?.live || now.sub !== s1, "thời gian chạy tiếp khi nhóm còn làm", [s1, now?.sub]);
    ok(await until(`!!${card}?.querySelector(".orc-c.run")`, 60000), "nhánh đang chạy là ô xanh");
    await ev(`${card}.querySelector(".orc-h").click()`);
    ok(await until(`${card}.classList.contains("open") && !!${card}.querySelector(".orc-b .orc-m.boss")`, 3000),
      "mũi tên: mở chi tiết, có sơ đồ nhóm");
    await until(`${card}.querySelectorAll(".orc-log li").length >= 6`, 30000);
    const tail = await ev(`(() => { const o = ${card}.querySelector(".orc-log ol"); return o ? { top: o.scrollTop,
      h: o.clientHeight, all: o.scrollHeight } : null; })()`);
    ok(tail && tail.top + tail.h >= tail.all - 2, "nhật ký đang chạy: cuộn theo dòng mới nhất", tail);
    await view();
    await t.shot(`orchestra-live-open-${w}-${theme}`);
    ok(await until(settled, 120000), "lượt xong: thẻ thôi chạy");
    const done = await read();
    ok(done.cells.every((c) => c.includes("done")) && /Workflow · \d+ agent · \d+s/.test(done.sub),
      "xong: mọi ô xám, còn ghi thời gian cả việc", done);
    const detail = await ev(`(() => { const c = ${card}; return { tasks: c.querySelectorAll(".orc-t.done").length,
      members: c.querySelectorAll(".orc-m").length,
      log: [...c.querySelectorAll(".orc-log li")].map((x) => x.innerText.replace(/\\s+/g, " ")),
      roles: [...c.querySelectorAll(".orc-m small")].map((x) => x.textContent),
      ph: c.querySelector(".orc-ph")?.innerText }; })()`);
    ok(detail.tasks === 3 && /Nhóm đã xong/.test(detail.ph ?? ""), "chi tiết: ba nhánh đã xong, nhóm đã xong", detail);
    ok(detail.log.some((x) => /đã giao cho/.test(x)) && detail.log.some((x) => /đã xong/.test(x))
      && detail.log.every((x) => /^\d+:\d\d /.test(x)), "nhật ký: giao việc, xong, có mốc thời gian", detail.log);
    ok(detail.roles.includes("Trưởng nhóm") && detail.roles.includes("Thực tập"), "sơ đồ có vai", detail.roles);
    ok(done.sub.includes(`· ${detail.members} agent ·`), "số agent trên thẻ bằng số thành viên trên sơ đồ",
      [done.sub, detail.members]);
    const chart = await chartFits();
    ok(chart.length && chart.every((m) => m.inside && m.whole), "thành viên trên sơ đồ nằm trọn, tên không bị cắt",
      chart);
    const box = await fits(w);
    ok(box && box.l >= 0 && box.r <= w + 0.5 && box.page <= w, "thẻ nằm trọn chiều ngang, trang không cuộn ngang", box);
    await view();
    await t.shot(`orchestra-done-open-${w}-${theme}`);
    await ev(`${card}.querySelector(".orc-h").click()`);
    await sleep(300);
    ok(!(await read()).open, "bấm lần nữa: gọn lại");
    await view();
    await t.shot(`orchestra-done-${w}-${theme}`);
    await P("Page.reload", {});
    ok(await until(`!!${card}`, 30000), "tải lại trang: thẻ vẫn còn cùng câu trả lời");

    await send(`2+2 bằng mấy? ${R}${w}`);
    await until(`${lastAi}?.innerText.includes("${R}${w}") || false`, 5000);
    const answered = `[...document.querySelectorAll(".ai-msg")].length >= 2
      && !${lastAi}.classList.contains("ai-streaming") && ${lastAi}.innerText.length > 5`;
    ok(await until(answered, 60000), "câu đơn giản có câu trả lời");
    ok(await ev(`!${card}`), "câu đơn giản: chạy một model, không có thẻ");
    await t.shot(`orchestra-simple-${w}-${theme}`);
  }
  ok(colors.light && colors.dark && colors.light !== colors.dark, "ô đang chạy theo token sáng / tối", colors);

  console.log("━━ bấm Dừng khi nhóm đang làm");
  for (const [w, h, theme] of [[1280, 860, "light"], [390, 780, "dark"]]) {
    await t.size(w, h, w < 500);
    await open(theme);
    await send(ASK(`stop${w}`));
    const working = `${card}?.querySelectorAll(".orc-c").length === 4 && !!${card}.querySelector(".orc-c.run")`;
    ok(await until(working, 90000), "nhóm đang làm: có ô đang chạy");
    await sleep(1200);
    await ev(`document.querySelector(".composer button.send, button.send")?.click()`);
    ok(await until(`!${lastAi}.classList.contains("ai-streaming") && !${card}.classList.contains("live")`, 30000),
      "Dừng: lượt thôi chạy");
    ok(await until(`${card}.querySelector(".orc-c.lead")?.classList.contains("stop")`, 15000),
      "ô trưởng nhóm ghi đã dừng");
    const halted = await read();
    const secs = Number(/(\d+)s/.exec(halted.sub)?.[1] ?? 0) + 60 * Number(/(\d+)m/.exec(halted.sub)?.[1] ?? 0);
    ok(!halted.cells.some((c) => /\brun\b/.test(c)) && /Đã dừng/.test(halted.sub) && secs >= 1,
      "sau khi Dừng: không còn ô đang chạy, dòng phụ ghi đã dừng, giữ thời gian đã làm", halted);
    await ev(`${card}.querySelector(".orc-h").click()`);
    const ph = await ev(`${card}.querySelector(".orc-ph")?.innerText ?? ""`);
    ok(/Đã dừng/.test(ph), "chi tiết ghi nhóm đã dừng", ph);
    const busy = await ev(`${card}.querySelectorAll(".orc-m.working, .orc-m .orc-dot.run").length`);
    ok(busy === 0, "sau khi Dừng: sơ đồ không còn thành viên đang làm", busy);
    await view();
    await t.shot(`orchestra-stopped-open-${w}-${theme}`);
    await P("Page.reload", {});
    ok(await until(`!!${card} && ${card}.querySelector(".orc-c.lead")?.classList.contains("stop")`, 30000),
      "tải lại trang: thẻ vẫn ghi đã dừng");
  }

  console.log("━━ chọn tay model");
  await t.size(1280, 860);
  await open("light", "vi", "anthropic/claude-sonnet-5-5");
  // Trang có thể mở lại đoạn chat trước (thẻ cũ đã xong): chờ đúng tin trả lời mới rồi mới đọc thẻ.
  const before = await ev(`document.querySelectorAll(".ai-msg").length`);
  await send(ASK("pick"));
  ok(await until(`document.querySelectorAll(".ai-msg").length > ${before} && !!${card}`, 90000),
    "chọn tay model: thẻ của lượt mới");
  ok(await until(settled, 150000), "chọn tay model, việc nhiều nhánh: vẫn có thẻ Workflow");
  await ev(`${card}.querySelector(".orc-h").click()`);
  const lead = await ev(`${card}.querySelector(".orc-m.boss b")?.innerText ?? ""`);
  ok(/Sonnet/i.test(lead), "model chọn tay là trưởng nhóm", lead);

  console.log("━━ tiếng Anh");
  for (const theme of ["light", "dark"]) {
    await open(theme, "en");
    const n0 = await ev(`document.querySelectorAll(".ai-msg").length`);
    await send(ASK(`en${theme}`));
    ok(await until(`document.querySelectorAll(".ai-msg").length > ${n0} && !!${card}`, 90000), "thẻ hiện");
    await ev(`${card}.querySelector(".orc-h").click()`);
    await view();
    await t.shot(`orchestra-live-open-en-1280-${theme}`);
    ok(await until(settled, 150000), "lượt xong");
    const en = await ev(`${card}.innerText`);
    ok(/^Workflow · \d+ agents · \d+s$/.test((await read())?.sub ?? "") && /The team is done/.test(en)
      && /Lead/.test(en)
      && /Intern/.test(en) && /Assignments/.test(en) && /Team log/.test(en) && /assigned to/.test(en),
    "giao diện tiếng Anh: dòng phụ có số nhiều, nhãn và nhật ký đã dịch", en);
    ok(!/Trưởng nhóm|Thực tập|Nhóm đã xong|Phân công|giao cho|Nhật ký/.test(en), "không sót chữ tiếng Việt", en);
    await view();
    await t.shot(`orchestra-done-open-en-1280-${theme}`);
  }

  console.log("━━ Levitate (/code)");
  await api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto" });
  // Nhóm ở Levitate lấy thành viên trong đội hình code của tài khoản (agent viết code của gói trước,
  // server/codemodels.ts), không phải đội hình chat: đăng nhập gói Claude giả lập (Claude Code, nhiều model) như người
  // dùng có gói. Bộ API trước đó có thể đã đăng xuất mọi gói; xong phần này thì trả lại đúng trạng thái cũ.
  const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
  const hadClaude = (await api("GET", "/api/engines/claude/status"))?.loggedIn === true;
  if (!hadClaude) {
    await api("POST", "/api/engines/claude/login/start", {});
    const code = /id="code"[^>]*>([^<]+)</.exec(await fetch(`${MOCK}/mock-login/claude`).then((r) => r.text()))?.[1];
    const done = (await api("POST", "/api/engines/claude/login/code", { code }))?.state === "done";
    ok(done, "đăng nhập gói Claude cho Levitate");
  }
  // Lỗi giữa chừng cũng phải trả gói Claude về như cũ, không thì các bộ sau chạy với tài khoản đã có gói.
  try {
    const team = `[...document.querySelectorAll('[data-testid="agent-response"]')].at(-1)
      ?.querySelector('[data-testid="cs-team"]')`;
    for (const [w, h] of [[1280, 860], [390, 780]]) {
      await t.size(w, h, w < 500);
      await P("Page.navigate", { url: B + "/code" });
      ok(await until(`!!document.querySelector('[data-testid="cs-editor"]')`, 60000), "mở Levitate");
      await until(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000);
      await ev(`document.querySelector('[data-testid="new-conversation-button"]')?.click()`);
      await sleep(600);
      // Bấm thật vào ô soạn: Prism chặn focus() bằng mã vào ô soạn khi chưa có cú bấm của người dùng, và phần tiếng
      // Anh ngay trước đó làm ô soạn không tự nhận tiêu điểm lúc mở trang.
      const ed = await ev(`(() => { const b = document.querySelector('[data-testid="cs-editor"]')
        .getBoundingClientRect(); return [b.x + 40, b.y + b.height / 2]; })()`);
      await t.click(ed[0], ed[1]);
      await t.type("Viết API backend kiểm tra đầu vào cho form đăng ký, rồi thêm giao diện frontend hiện lỗi,"
        + ` sau đó viết unit tests và cập nhật README cho nhiều file. #slow ${R}r${w}`);
      await sleep(200);
      await t.key("Enter", "Enter", 13);
      ok(await until(`!!${team}`, 120000), "Levitate: thẻ nhóm trong lượt agent");
      ok(await until(`/Thêm kiểm tra đầu vào/.test(${team}?.innerText ?? "")`, 60000), "thẻ mang tên việc của nhóm",
        await ev(`${team}?.innerText`));
      await ev(`${team}.querySelector('[data-testid="coordinator-section-header"]').click()`);
      ok(await until(`${team}.querySelectorAll('[data-testid="subagent-node"]').length >= 2`, 60000),
        "mở thẻ: mỗi thành viên một dòng subagent-node");
      await ev(`${team}.querySelector('[data-testid="subagent-node"]').click()`);
      ok(await until(`!!${team}.querySelector('[data-testid="cs-sub-pop"]')`, 5000), "bấm thành viên: kể các nhánh");
      await ev(`${team}.scrollIntoView({ block: "center" })`);
      await t.shot(`orchestra-levitate-${w}`);
      ok(await until(`!document.querySelector('[data-testid="input-cancel-button"]')`, 180000), "lượt Levitate xong");
      const box = await fits(w, team);
      ok(box && box.l >= 0 && box.r <= w + 0.5, "thẻ ở Levitate nằm trọn chiều ngang", box);
      await t.shot(`orchestra-levitate-done-${w}`);
    }
  } finally {
    if (!hadClaude) await api("POST", "/api/engines/claude/logout");
  }

  console.log("━━ cuộc gọi giọng nói và Code không workspace: lời gọi chờ kết quả, thẻ theo mã lượt");
  // Câu đơn giản đi đúng lời gọi chờ kết quả như trước (không lượt nền, không hỏi thêm): không có thẻ nào ghi theo mã.
  const simpleTag = `voice-${R}s`;
  const sj = await ev(`fetch("/api/llm", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "auto", effort: "low", system: "Bạn là trợ lý gọi điện", max_tokens: 400,
      orchTag: ${JSON.stringify(simpleTag)}, messages: [{ role: "user", content: "2+2 bằng mấy?" }] }) })
    .then((r) => r.json())`);
  const sState = await ev(`fetch("/api/orchestra?chat=${simpleTag}").then((r) => r.json())`);
  ok(typeof sj?.text === "string" && !sj.run && sState?.state === null,
    "câu đơn giản: trả lời thẳng, không lượt nền, không có nhóm", [sj, sState]);
  // Việc nhiều nhánh qua lời gọi chờ kết quả: thẻ hỏi được trong lúc chờ; hủy lời gọi thì nhóm dừng ở máy chủ.
  const teamTag = `voice-${R}t`;
  await ev(`window.__vc = new AbortController(); window.__vr = fetch("/api/llm", { method: "POST",
    signal: window.__vc.signal, headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "auto", effort: "low", system: "Bạn là trợ lý gọi điện", max_tokens: 400,
      orchTag: ${JSON.stringify(teamTag)}, messages: [{ role: "user", content: ${JSON.stringify(ASK("voice"))} }] }) })
    .then((r) => r.status, (e) => e.name); 1`);
  const teamState = `fetch("/api/orchestra?chat=${teamTag}").then((r) => r.json()).then((j) => j.state)`;
  ok(await until(`${teamState}.then((s) => s?.phase === "work")`, 90000), "lượt chờ kết quả có nhóm: hỏi được thẻ");
  await ev(`window.__vc.abort(); window.__vr`);
  ok(await until(`${teamState}.then((s) => s?.phase === "stopped")`, 30000),
    "gác máy (hủy lời gọi): nhóm dừng ở máy chủ, thẻ ghi đã dừng");

  console.log("━━ Autopilot");
  await t.size(1280, 860);
  await open("light");
  const title = `Orchestra Autopilot ${R}`;
  const schedule = { kind: "daily", time: "07:00", tz: "Asia/Ho_Chi_Minh" };
  const made = await api("POST", "/api/tasks", { title, prompt: ASK("ap"), model: "auto", schedule });
  ok(!!made?.task?.id, "tạo việc Autopilot", made);
  const ran = await api("POST", `/api/tasks/${made.task.id}/run`, {});
  ok(!!ran?.run, "chạy ngay", ran);
  await ev(`[...document.querySelectorAll(".nav-item")].find((e) => /Autopilot/.test(e.textContent))?.click()`);
  await until(`!!document.querySelector(".pl-seg")`, 30000);
  await ev(`[...document.querySelectorAll(".pl-seg button")].find((b) => /Kết quả/.test(b.textContent))?.click()`);
  const row = `[...document.querySelectorAll(".tk-item")]
    .find((e) => e.textContent.includes(${JSON.stringify(title)}))`;
  ok(await until(`!!${row}`, 30000), "lần chạy có trong Kết quả");
  await ev(`${row}.querySelector(".tk-row").click()`);
  const acard = `${row}?.querySelector(".tk-body .orc")`;
  ok(await until(`!!${acard}`, 120000), "thẻ Workflow trong kết quả");
  const doneAp = `!${acard}.classList.contains("live") && [...${acard}.querySelectorAll(".orc-c")].every((x) =>
    x.classList.contains("done"))`;
  ok(await until(doneAp, 150000), "Autopilot xong: mọi ô xám");
  await ev(`${acard}.querySelector(".orc-h").click()`);
  await view(acard);
  await t.shot("orchestra-autopilot-1280-light");
  await api("DELETE", `/api/tasks/${made.task.id}`);
  ok(!t.logs.length, "không có lỗi JavaScript trên trang", t.logs);
} finally {
  t.close();
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
