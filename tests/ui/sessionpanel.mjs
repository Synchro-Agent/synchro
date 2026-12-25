// Thanh công cụ của đoạn chat trên trang chat thật (tests/lib/homepage.mjs), không cần máy chủ Next:
// - Danh sách việc: việc của lượt đang chạy, nhóm Orchestra đang chạy nơi khác (bấm là mở), chấm trên nút;
// - Tệp: tệp đã gửi, tệp và artifact Synchro tạo; bấm mở được, tải về được;
// - mở khung này thì khung kia đóng; menu Tùy chọn có đủ mục, điện thoại có thêm các nút không đủ chỗ;
// - không nút nào chồng nhau hay tràn, ba bề rộng × sáng / tối; web không có nút của máy Mac.
// Chạy: node tests/ui/sessionpanel.mjs   (SHOTS=<thư mục> để lưu ảnh)
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 600));
};
const H = await openHome({ name: "sessionpanel" });
const { S } = H;
S.browser = { available: true, control: true };
const now = Date.now();
S.flows = [
  { id: "g1", chat: "autopilot:t1", title: "Tổng hợp tin buổi sáng", started: now - 60_000, phase: "work",
    dots: ["done", "run", "wait"] },
  { id: "g2", chat: "code:77", title: "Sửa trang đăng nhập", started: now - 900_000, ended: now - 600_000,
    phase: "done", dots: ["done", "done"] },
];
const orch = (phase, st) => JSON.stringify({ v: 1, id: "g0", phase, started: now, tokens: 1200, usd: 0,
  title: "So sánh ba nhà cung cấp",
  members: [{ role: "boss", model: "m", name: "M", status: "working", tokens: 200 }],
  tasks: st.map((status, i) => ({ id: `t${i}`, title: `Nhánh ${i + 1}`, role: "staff", model: "m", name: "M", status,
    deps: [], tokens: 10 })) });
const plan = (a, b) => JSON.stringify([{ content: "Đọc bảng giá của từng nhà cung cấp", status: a },
  { content: "Viết bảng so sánh", status: b }]);

const d = await H.device(), t = await d.tab();
const size = (w, h) => t.P("Emulation.setDeviceMetricsOverride",
  { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
const wb = (id) => `document.querySelector('.workbar [data-wb="${id}"]')`;
const seen = (q) => `(() => { const e = ${q}; return !!e && e.getClientRects().length > 0; })()`;
const row = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})]
  .find((e) => e.textContent.includes(${JSON.stringify(text)}) && e.getClientRects().length)`;
const PANELS = `[".ses-panel", ".brw-panel", ".fp", ".art-panel:not(.ses-panel,.fp)"]
  .filter((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length))`;
const panels = () => t.ev(PANELS);
// Nút của thanh trên không chồng nhau, không tràn; khung bên nằm trong màn hình và không đè lên khung soạn.
const LAYOUT = `(() => {
  const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom,
    n: e.getAttribute("aria-label") || e.textContent.slice(0, 30) }; };
  const btns = [...document.querySelectorAll(".topbar :is(button,.btn)")]
    .filter((e) => e.getClientRects().length && !e.closest(".menu")).map(r);
  const cross = (a, b) => a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
  const hits = btns.flatMap((a, i) => btns.slice(i + 1).filter((b) => cross(a, b)).map((b) => [a.n, b.n]));
  const p = document.querySelector(".ses-panel"), box = p && r(p);
  const c = document.querySelector(".dock .composer");
  const full = !!box && box.r - box.l >= innerWidth - 1;
  return { hits, out: btns.filter((b) => b.l < 0 || b.r > innerWidth + 1).map((b) => b.n),
    over: box && !full ? cross(box, r(c)) || btns.some((b) => cross(box, b)) : false,
    wide: document.documentElement.scrollWidth > innerWidth, box,
    cut: p ? [...p.querySelectorAll(".ses-row")].filter((e) => r(e).r > box.r + 1).length : 0 };
})()`;
const VI = /[àáâãèéêìíòóôõùúýăđĩũơưạ-ỹ]/i;
const clean = (m) => !m.hits.length && !m.out.length && !m.over && !m.wide && !m.cut;

try {
  await size(1440, 900);
  await t.load();
  await t.attach("báo giá.txt", "Giá một, giá hai");
  await sleep(600);
  await t.send("So sánh ba nhà cung cấp giúp tôi");
  for (let i = 0; i < 60 && !S.runs.length; i++) await sleep(100);
  const r = S.runs.at(-1);
  // Nút Trình duyệt hiện sau khi máy chủ báo có trình duyệt.
  await t.until(seen(wb("browser")));
  const ids = await t.ev(`[...document.querySelectorAll(".workbar [data-wb]")].map((b) => b.dataset.wb)`);
  ok(JSON.stringify(ids) === JSON.stringify(["tasks", "browser", "chat-files", "more", "share", "code"])
    || JSON.stringify(ids) === JSON.stringify(["tasks", "browser", "chat-files", "more", "share"]),
  "thứ tự nút, không có nút nào của máy Mac trên web", ids);
  ok(!(await t.ev(`!!${wb("tasks")}.querySelector(".brw-dot")`)), "chưa chia việc: nút Danh sách việc không có chấm");

  r.step("plan", plan("completed", "in_progress"));
  r.step("orch", orch("work", ["done", "run"]));
  ok(await t.until(`!!${wb("tasks")}.querySelector(".brw-dot")`), "đang chia việc: chấm trên nút Danh sách việc");
  // Hàng trên điện thoại không còn nút Danh sách việc: chấm chuyển sang nút Tùy chọn và dòng của nó trong menu.
  const dot = seen(`${wb("more")}.querySelector(".brw-dot")`);
  ok(!(await t.ev(dot)), "1440px: chấm chỉ ở nút Danh sách việc");
  await size(390, 844);
  await sleep(300);
  ok(await t.ev(dot), "390px: chấm ở nút Tùy chọn");
  await t.click(wb("more"));
  await sleep(250);
  ok(await t.ev(seen(`${row(".wb-menu .menu-item", "Danh sách việc")}?.querySelector(".wb-live")`)),
    "390px: và ở dòng Danh sách việc trong menu");
  const low = await t.ev(`Math.min(...[...document.querySelectorAll(".wb-menu .menu-item")]
    .map((e) => e.getBoundingClientRect().height).filter((h) => h > 0))`);
  // Trình duyệt trả số lẻ (43,99998) khi menu nằm ở tọa độ lẻ: so tới phần trăm px.
  ok(low >= 43.99, "390px: dòng nào của menu cũng cao từ 44px", low);
  await t.shot("390-dang-chay-more");
  await t.key("Escape", 27);
  await size(1440, 900);
  await sleep(300);
  await t.click(wb("tasks"));
  ok(await t.until(seen(`document.querySelector(".ses-panel .orc.live")`)), "khung có thẻ nhóm đang chạy của lượt này");
  ok(await t.ev(`document.querySelectorAll(".ses-panel .wl-pi").length === 2`), "và danh sách bước của lượt");
  ok(await t.until(seen(`document.querySelector('.ses-panel [data-flow="g1"] .ses-dot.run')`)),
    "nhóm đang chạy ở Autopilot có một dòng đang chạy");
  ok(await t.until(seen(`document.querySelector('.ses-panel [data-flow="g2"]')`)), "nhóm vừa xong nằm ở phần riêng");
  ok((await t.ev(`${wb("tasks")}.getAttribute("aria-pressed")`)) === "true", "nút đang bật");
  ok(await t.ev(`!!document.querySelector(".sidebar:not(.closed)")`), "1440px: bảng đoạn chat vẫn mở");
  let m = await t.ev(LAYOUT);
  ok(clean(m) && Math.round(m.box.r - m.box.l) === 360, "khung rộng 360px, không đè lên gì", m);

  r.step("orch", orch("done", ["done", "done"]));
  r.write(`Xong rồi.\n\n<artifact identifier="so-sanh" type="markdown" title="Bảng so sánh">\n# So sánh\n</artifact>`);
  r.done({ files: [{ id: "o1", name: "bảng giá.csv", size: 2048, mime: "text/csv" }] });
  await t.busy(false);
  await sleep(500);
  ok(await t.ev(`!${wb("tasks")}.querySelector(".brw-dot")`), "xong việc: chấm mất");

  const open = async (id) => { await t.click(wb(id)); await sleep(500); return panels(); };
  // Artifact vừa viết xong tự mở khung của nó; danh sách việc nhường chỗ rồi mở lại được.
  if (!(await panels()).includes(".ses-panel")) await open("tasks");
  ok(JSON.stringify(await panels()) === '[".ses-panel"]', "chỉ còn khung Danh sách việc", await panels());
  ok(JSON.stringify(await open("browser")) === '[".brw-panel"]', "mở trình duyệt thì danh sách đóng", await panels());
  ok(JSON.stringify(await open("chat-files")) === '[".ses-panel"]', "mở Tệp thì trình duyệt đóng", await panels());
  for (const x of ["báo giá.txt", "bảng giá.csv", "Bảng so sánh"]) {
    ok(await t.until(seen(row(".ses-panel .ses-row", x))), `khung Tệp có “${x}”`);
  }
  ok(await t.ev(`[...document.querySelectorAll(".ses-file a[download]")].map((a) => new URL(a.href).pathname).sort()
    .join() === "/api/files/mine,/api/outputs/o1"`), "hai tệp có nút tải về");
  await t.click(row(".ses-panel .ses-row", "báo giá.txt"));
  ok(await t.until(`document.querySelector(".modal.upl")?.innerText.includes("báo giá.txt")`),
    "bấm tệp đã gửi: mở bản xem trước");
  await t.key("Escape", 27);
  ok(await t.ev(seen(`document.querySelector(".ses-panel")`)), "đóng bản xem trước thì vẫn ở khung Tệp");
  await t.click(row(".ses-panel .ses-row", "bảng giá.csv"));
  await sleep(500);
  ok(JSON.stringify(await panels()) === '[".fp"]', "bấm tệp Synchro tạo: khung xem trước thay khung Tệp",
    await panels());
  await t.click(`document.querySelector('.fp button[aria-label="Đóng"]')`);
  await sleep(300);
  ok((await panels()).length === 0, "đóng khung xem trước: về đoạn chat, khung Tệp không tự hiện lại", await panels());
  await open("chat-files");
  ok((await open("chat-files")).length === 0, "bấm nút lần nữa là đóng");

  await t.click(wb("more"));
  const items = `[...document.querySelectorAll(".wb-menu .menu-item")].filter((e) => e.getClientRects().length)
    .map((e) => e.textContent.trim())`;
  await sleep(200);
  const at1440 = await t.ev(items);
  ok(["Ghim", "Đổi tên", "Gắn thẻ", "Xóa"].every((x) => at1440.includes(x)) && !at1440.includes("Chia sẻ"),
    "menu Tùy chọn: ghim, đổi tên, thẻ, xóa; không lặp nút đang hiện", at1440);
  await t.key("Escape", 27);
  ok(await t.until(`!document.querySelector(".wb-menu .menu")`), "Esc đóng menu");
  ok(await t.ev(`document.activeElement === ${wb("more")}`), "tiêu điểm về nút Tùy chọn");
  await t.click(wb("more"));
  await t.click(row(".wb-menu .menu-item", "Ghim"));
  await sleep(300);
  await t.click(wb("more"));
  ok(await t.until(seen(row(".wb-menu .menu-item", "Bỏ ghim"))), "Ghim từ menu có tác dụng");
  // Khung Gắn thẻ dùng chung trạng thái giữa menu Tùy chọn và menu ⋮ của thanh bên: mở ở đâu trang cũng vẽ được.
  await t.click(row(".wb-menu .menu-item", "Gắn thẻ"));
  ok(await t.until(seen(`document.querySelector(".wb-menu .menu input")`)), "Tùy chọn › Gắn thẻ mở khung chọn thẻ");
  await t.key("Escape", 27);
  await t.key("Escape", 27);
  await t.click(`document.querySelector(".chat-wrap .dots")`);
  await t.click(row(".chat-wrap .menu-item", "Gắn thẻ"));
  ok(await t.until(seen(`document.querySelector(".chat-wrap .menu input")`)) && await t.ev(seen(wb("more"))),
    "thanh bên › ⋮ › Gắn thẻ mở khung chọn thẻ, trang còn nguyên");
  await t.key("Escape", 27);
  await t.key("Escape", 27);

  for (const [w, h] of [[1440, 900], [1120, 760], [768, 1024], [390, 844]]) {
    await size(w, h);
    await sleep(400);
    for (const theme of ["light", "dark"]) {
      await t.ev(`document.documentElement.dataset.theme = "${theme}"; 1`);
      for (const [id, label] of [["tasks", "Danh sách việc"], ["chat-files", "Tệp trong đoạn chat"]]) {
        const tag = `${w}px ${theme} ${id}`;
        if (w <= 600) {
          await t.click(wb("more"));
          await sleep(250);
          if (id === "tasks") await t.shot(`${w}-${theme}-more`);
          const b = await t.ev(`(() => { const b = document.querySelector(".wb-menu .menu").getBoundingClientRect();
            return b.left >= 0 && b.right <= innerWidth; })()`);
          ok(b, `${tag}: menu Tùy chọn nằm trong màn hình`);
          ok((await t.ev(items)).includes("Chia sẻ"), `${tag}: Chia sẻ nằm trong menu`);
          await t.click(row(".wb-menu .menu-item", label));
        } else await t.click(wb(id));
        await sleep(600);
        ok(JSON.stringify(await panels()) === '[".ses-panel"]', `${tag}: khung mở`, await panels());
        m = await t.ev(LAYOUT);
        ok(clean(m), `${tag}: không chồng, không tràn`, m);
        if (w <= 600) {
          ok(await t.ev(`!!document.activeElement?.closest(".ses-panel")`), `${tag}: tiêu điểm nằm trong khung`);
          // Trang bên dưới khung kín: Tab đi hết một vòng cũng không rơi vào nút đang bị che.
          const under = [];
          for (let i = 0; i < 14; i++) {
            await t.key("Tab", 9);
            const at = await t.ev(`(() => { const a = document.activeElement;
              return a === document.body || a.closest(".ses-panel") ? "" : a.outerHTML.slice(0, 90); })()`);
            if (at) under.push(at);
          }
          ok(!under.length, `${tag}: Tab không ra phần trang bị che`, under);
        } else if (w === 768) {
          // Tên đoạn chat phải đọc được: hàng hẹp thì nút nhường chỗ, không phải tên.
          const wide = await t.ev(`document.querySelector(".topbar .sel-t").getBoundingClientRect().width`);
          ok(wide >= 90, `${tag}: tên đoạn chat còn đủ chỗ`, wide);
        }
        if (id === "tasks") {
          ok(await t.ev(seen(`document.querySelector('.ses-panel [data-flow="g1"] .ses-dot.run')`)),
            `${tag}: có dòng của nhóm đang chạy`);
        }
        await t.shot(`${w}-${theme}-${id}`);
        if (w > 600) await t.click(`document.querySelector('.ses-panel button[aria-label="Đóng"]')`);
        else {
          await t.ev(`document.querySelector(".ses-panel").focus(); 1`);
          await t.key("Escape", 27);
        }
        await sleep(250);
        if (w <= 600) {
          ok((await panels()).length === 0, `${tag}: Esc đóng khung`);
          ok(await t.ev(`document.activeElement === ${wb("more")}`), `${tag}: tiêu điểm về nút Tùy chọn`);
          ok(!(await t.ev(`!!document.querySelector(".thread, .dock").closest("[inert]")`)),
            `${tag}: trang bên dưới dùng lại được`);
        }
      }
    }
  }
  // Hàng trên hẹp vì cả thanh bên lẫn khung bên đang mở: nút thừa vào menu Tùy chọn thay vì tràn dưới khung.
  await size(1040, 800);
  await t.click(wb("tasks"));
  await sleep(500);
  if (await t.ev(`!!document.querySelector(".app>aside.sidebar.closed")`)) {
    await t.click(`document.querySelector(".side-toggle")`);
  }
  await sleep(700);
  m = await t.ev(LAYOUT);
  ok(clean(m) && !(await t.ev(`!!document.querySelector(".sidebar.closed")`)), "thanh bên và khung cùng mở: không tràn", m);
  ok(!(await t.ev(seen(wb("share")))) && !(await t.ev(seen(wb("tasks")))), "Chia sẻ, Danh sách việc rời hàng trên");
  await t.click(wb("more"));
  await sleep(250);
  const folded = await t.ev(items);
  ok(["Danh sách việc", "Chia sẻ"].every((x) => folded.includes(x)), "và nằm trong menu Tùy chọn", folded);
  await t.shot("hep-gom");
  await t.key("Escape", 27);
  await t.click(`document.querySelector('.ses-panel button[aria-label="Đóng"]')`);

  // Menu nằm trong thanh công cụ (data-notr), bộ dịch của trang bỏ qua: từng nhãn phải tự dịch.
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("p:uilang", '"en"')` });
  S.lang = "en";
  for (const [w, h, all] of [[1440, 900, 5], [390, 844, 8]]) {
    await size(w, h);
    await t.reload();
    await t.until(seen(wb("more")));
    await sleep(500);
    await t.click(wb("more"));
    ok(await t.until(`${items}.includes("Rename")`), `${w}px tiếng Anh: menu đã dịch`, await t.ev(items));
    const en = await t.ev(items);
    ok(en.length >= all && !en.some((x) => VI.test(x)), `${w}px tiếng Anh: không mục nào còn chữ Việt`, en);
    await t.shot(`en-${w}-more`);
    await t.key("Escape", 27);
  }
  S.lang = "vi";
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("p:uilang", '"vi"')` });

  await size(1440, 900);
  await t.reload();
  await t.until(seen(wb("tasks")));
  await t.click(wb("tasks"));
  await t.click(`document.querySelector('.ses-panel [data-flow="g1"]')`);
  ok(await t.until(`location.hash === "#v=autopilot"`), "bấm nhóm của Autopilot: mở trang Autopilot");
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
  await t.shot("loi");
}
ok(!H.errors.length, "trang không có lỗi script", H.errors.slice(0, 3));
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
