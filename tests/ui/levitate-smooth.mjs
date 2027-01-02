// Levitate chạy nhẹ và tự vừa sức máy:
//  1. Gõ chữ, ở màn mở đầu và trong một phiên dài, chỉ tính lại kiểu của vài phần tử quanh ô soạn, không phải cả
//     trang. Đếm bằng dấu vết của trình duyệt chứ không bằng thời gian, nên máy nhanh hay chậm đều cho cùng kết quả.
//  2. Prism Dock mở và thanh hình nền vẫn làm khung nhường chỗ (cờ trên <html> thay cho :has() ở gốc trang).
//  3. Máy trễ kéo dài thì hiệu ứng hạ nấc ở riêng trình duyệt này, nhớ lại sau khi tải trang, không gửi gì lên máy chủ,
//     icon giữ nguyên; người dùng tự chọn mức trong Prism thì lựa chọn đó thắng.
//  4. Chữ đang soạn không đi qua bộ dịch trang.
// Chạy: SYNCHRO_URL=http://localhost:3400 node tests/ui/levitate-smooth.mjs   (dev:mock:fast đang chạy)
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const J = JSON.stringify;
let bad = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "HỎNG"} ${m}`); if (!c) bad++; };

const u = await tempUser(B, "lev-smooth");
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9786), name: "levitate-smooth" });
const { P, ev } = t;
const trace = [];
t.on("Tracing.dataCollected", (p) => { trace.push(...p.value); });

const open = async (hash = "") => {
  await P("Page.navigate", { url: "about:blank" });
  await P("Page.navigate", { url: `${B}/code${hash}` });
  if (!await t.until(`!!document.querySelector(".cs-composer") && ${PRISM_READY}`, 60000)) {
    throw new Error("Levitate hoặc Prism không mở được");
  }
  await sleep(5000); // Prism dựng xong linh vật, viền sáng và thanh số đo
};
/** Bấm vào ô soạn như người dùng (Prism chặn mã tự đặt con trỏ vào ô), rồi gõ từng chữ. */
const type = async (text) => {
  const [x, y] = await ev(`(() => { const r = document.querySelector(".cs-editor").getBoundingClientRect();
    return [r.left + 60, r.top + 10]; })()`);
  await t.click(x, y);
  await sleep(200);
  for (const c of text) { await t.type(c); await sleep(80); }
};
/** Số phần tử phải tính lại kiểu ở lần nặng nhất trong lúc gõ. */
const restyled = async (text) => {
  trace.length = 0;
  const done = new Promise((y) => t.on("Tracing.tracingComplete", y));
  await type(""); // con trỏ vào ô trước khi đo: lần nhấn chuột có việc riêng của nó
  await P("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories:
    ["devtools.timeline", "disabled-by-default-devtools.timeline"] } });
  for (const c of text) { await t.type(c); await sleep(120); }
  await P("Tracing.end");
  await done;
  return Math.max(0, ...trace.filter((e) => e.name === "UpdateLayoutTree").map((e) => e.args?.elementCount ?? 0));
};
const all = () => ev(`document.querySelectorAll("*").length`);

try {
  const [name, ...v] = u.cookie.split("=");
  await P("Network.setCookie", { name, value: v.join("="), url: B });
  await P("Emulation.setFocusEmulationEnabled", { enabled: true });
  await t.size(1440, 900);

  // ---- 1. gõ không tính lại cả trang
  await open();
  const n1 = await restyled("sua loi dang"), a1 = await all();
  ok(n1 > 0 && n1 < 200, `màn mở đầu: gõ tính lại nhiều nhất ${n1} trong ${a1} phần tử`);

  const id = 1_766_600_000_000, F = "```";
  const md = `Đoạn trả lời có \`mã\`.\n\n${F}ts\nexport const a = 1;\n${F}\n`;
  const nodes = Array.from({ length: 30 }, (_, i) => ({ id: id + i, parent: i ? id + i - 1 : 0, user: `Câu hỏi ${i}`,
    atts: [], ai: md, done: true, mode: "auto", time: Date.now(), took: 4000 }));
  await ev(`localStorage.setItem(${J(`u:${u.uid}:codeS:${id}`)}, ${J(J({ nodes, sel: {}, ctx: [] }))});
    localStorage.setItem(${J(`u:${u.uid}:p:codeList`)}, ${J(J([{ id, title: "Phiên dài", upd: Date.now() }]))}); 0`);
  await open(`?x=1#s=${id}`);
  const turns = await ev(`document.querySelectorAll(".cs-turn").length`);
  const n2 = await restyled("sua loi dang"), a2 = await all();
  ok(turns > 5 && n2 > 0 && n2 < 200, `phiên dài (${turns} lượt): gõ tính lại nhiều nhất ${n2} trong ${a2} phần tử`);

  // ---- 2. cờ cho hai lớp nổi của Prism
  const flag = (k) => ev(`document.documentElement.hasAttribute(${J(k)})`);
  ok(!await flag("data-cs-dock-open"), "Dock đóng: không có cờ");
  await ev(`document.querySelector('[data-testid="ag-prism-dock-trigger"]').click(); 0`);
  ok(await t.until(`document.documentElement.hasAttribute("data-cs-dock-open")`, 8000), "Dock mở: có cờ");
  await ev(`document.querySelector('[data-testid="ag-prism-dock-trigger"]').click(); 0`);
  ok(await t.until(`!document.documentElement.hasAttribute("data-cs-dock-open")`, 8000), "Dock đóng lại: hết cờ");
  await ev(`(() => { const d = document.createElement("div"); d.id = "ag-prism-wp-hud"; d.hidden = true;
    document.body.append(d); })()`);
  await sleep(300);
  const hidden = await flag("data-cs-hud");
  await ev(`document.getElementById("ag-prism-wp-hud").hidden = false; 0`);
  ok(!hidden && await t.until(`document.documentElement.hasAttribute("data-cs-hud")`, 3000),
    "thanh hình nền: ẩn thì không có cờ, hiện thì có");

  // ---- 3. hạ nấc theo nhịp khung hình
  const cfg = () => ev(`(() => { const c = __agPrism.getState().cfg;
    return [c.performanceMode, c.homeRipple !== false].join(" "); })()`);
  const kept = () => ev(`localStorage.getItem(${J(`u:${u.uid}:levitateSmooth`)})`).then((s) => JSON.parse(s ?? "null"));
  const icons = () => ev(`[...document.querySelectorAll(".cs-side svg, .cs-head svg")]
    .filter((s) => s.getBoundingClientRect().width).map((s) => s.innerHTML).join("|")`);
  /** Luồng chính bận ms ở mỗi khung hình trong lúc người dùng rê chuột và gõ, tới khi cond đúng. */
  const useSlow = async (ms, cond, limit) => {
    await ev(`(() => { window.__slow = ${ms}; const spin = () => { if (!window.__slow) return;
      const e = performance.now() + window.__slow; while (performance.now() < e); requestAnimationFrame(spin); };
      requestAnimationFrame(spin); })()`);
    const end = Date.now() + limit;
    let hit = false;
    for (let i = 0; Date.now() < end && !hit; i++) {
      await t.hover(500 + (i % 40) * 10, 300 + (i % 7) * 20);
      await sleep(60);
      if (i % 8 === 0) hit = await cond();
    }
    await ev(`window.__slow = 0; 0`);
    return hit;
  };
  await open();
  const before = await cfg(), look = await icons();
  ok(before === "balanced true", `máy khỏe: đủ hiệu ứng (${before})`);
  ok(await useSlow(34, async () => (await kept())?.lv === 1, 60000), "trễ kéo dài: xuống nấc 1");
  ok(await cfg() === "balanced true", "còn đang rê chuột: chưa đổi, vì đổi nấc bắt Prism dò lại cả trang");
  await t.until(`__agPrism.getState().cfg.performanceMode === "performance"`, 5000);
  ok(await cfg() === "performance true", `nấc 1: chế độ tiết kiệm, còn gợn sóng (${await cfg()})`);
  ok(await icons() === look, "nấc 1: icon giữ nguyên");
  const file = await ev(`JSON.parse(localStorage.getItem("ag-prism:lastFileConfig") ?? "{}").performanceMode`);
  ok(file === "balanced", `cấu hình của tài khoản không đổi (${file})`);
  await open();
  ok(await cfg() === "performance true", "tải lại trang: vẫn ở nấc 1");
  await ev(`localStorage.setItem(${J(`u:${u.uid}:levitateSmooth`)},
    ${J(J({ lv: 2, at: Date.now(), next: Date.now() + 1e9, fails: 0 }))}); 0`);
  await open();
  ok(await cfg() === "performance false", `nấc 2: tắt gợn sóng (${await cfg()})`);
  ok(await icons() === look, "nấc 2: icon giữ nguyên");

  // Người dùng chọn lại mức trong Cài đặt của Prism: đúng đường Prism lưu một cài đặt.
  await ev(`__agPrismSetting(${J(J({ id: 1, key: "performanceMode", value: "balanced" }))}); 0`);
  ok(await t.until(`__agPrism.getState().cfg.performanceMode === "balanced"
    && __agPrism.getState().cfg.homeRipple !== false`, 5000), "người dùng chọn mức cân bằng: trả đủ hiệu ứng");
  ok((await kept())?.own === true, "nhớ là người dùng đã tự chọn");
  await useSlow(60, async () => false, 20000);
  ok(await cfg() === "balanced true", "đã tự chọn thì trễ cũng không hạ");

  // Tab này còn nhớ mức cũ, người dùng tự chọn mức ở tab khác (cùng kho nhớ của trình duyệt): không được ghi đè.
  const KEY = J(`u:${u.uid}:levitateSmooth`);
  await ev(`localStorage.setItem(${KEY}, ${J(J({ lv: 0, at: 0, next: 0, fails: 0 }))}); 0`);
  await open();
  await ev(`localStorage.setItem(${KEY}, ${J(J({ lv: 0, at: 0, next: 0, fails: 0, own: true }))}); 0`);
  await useSlow(60, async () => false, 20000);
  ok((await kept())?.own === true && await cfg() === "balanced true", "tự chọn mức ở tab khác: tab này giữ nguyên");

  // Máy không có chip đồ họa: mỗi khung hình hơn nửa giây vẫn phải được tính là chậm.
  await ev(`localStorage.setItem(${KEY}, ${J(J({ lv: 0, at: 0, next: 0, fails: 0 }))}); 0`);
  await open();
  ok(await useSlow(650, async () => (await kept())?.lv === 1, 90000), "khung hình 650 ms: vẫn xuống nấc 1");

  // ---- 4. bản nháp trùng một câu giao diện không bị dịch
  await ev(`localStorage.setItem("p:uilang", '"en"'); 0`);
  await open();
  ok(await ev(`document.querySelector(".cs-side-foot").innerText.includes("Settings")`), "giao diện đang là tiếng Anh");
  await type("Cài đặt");
  await sleep(600);
  const draft = await ev(`document.querySelector(".cs-editor").textContent`);
  // Trang vừa tải lại còn bản nháp gõ ở phần đo trước: chỉ cần chữ mới gõ còn nguyên.
  ok(draft.includes("Cài đặt"), `bản nháp giữ nguyên chữ đã gõ (${draft})`);
} finally {
  t.close();
  await u.remove();
}
console.log(bad ? `\n${bad} chỗ hỏng` : "\nXong, không có chỗ hỏng");
process.exit(bad ? 1 : 0);
