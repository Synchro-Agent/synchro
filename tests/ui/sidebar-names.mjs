// Tên đoạn chat dài ở thanh bên, không cần máy chủ Synchro: thanh bên THẬT (ui/Sidebar.tsx) đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, kho đoạn chat do bài kiểm gieo.
// - Hàng thường, đang mở, đang trả lời, chờ duyệt, trong dự án đã ghim: tên dài cắt bằng "…" ngay trên chữ của tên,
//   chữ không chạm dấu đang chạy, nhãn "Cần bạn" hay nút ⋮.
// - Tên ngắn không bị cắt; chữ đứng giữa hàng, hàng không cao thêm.
// - Đoạn chat trong dự án: chấm đầu hàng không đè lên chữ.
// - Chọn hàng loạt: ô chọn còn nguyên cỡ, đứng trước tên.
// Chạy tay: node tests/ui/sidebar-names.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 600));
};
const LONG = "Phân tích thị trường bất động sản nghỉ dưỡng ở Việt Nam năm nay và dự báo";
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { Sidebar } from "./ui/Sidebar";
import { useChatStore } from "./ui/chatstore.client";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
const L = ${JSON.stringify(LONG)};
const chat = (id, title, o) => ({ id, title, msgs: [{ role: "user", text: "a", time: id }], ...o });
const st = useChatStore.getState();
st.setProjects([{ id: 90, name: "Dự án có tên cũng khá là dài để xem cắt ra sao", pinned: true, files: [] }]);
st.setChats([chat(6, L), chat(5, "Đang mở: " + L), chat(4, "Đang chạy: " + L), chat(3, "Chờ duyệt: " + L),
  chat(2, "Ngắn"), chat(1, "Trong dự án: " + L, { project: 90 })]);
st.setBusy(4, true);
const hx = { current: new Proxy({}, { get: () => () => {} }) };
createRoot(document.getElementById("app")).render(<div className="app"><aside className="sidebar">
  <Sidebar view="chat" cur={5} curProj={null} approvalChat={3} hx={hx} />
</aside></div>);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const server = http.createServer((q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname))
    : /^\/fonts\/[\w.-]+$/.test(pathname) ? path.join("public", pathname) : null;
  if (file && fs.existsSync(file)) {
    r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2" });
    return r.end(fs.readFileSync(file));
  }
  r.writeHead(pathname === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  r.end(pathname !== "/" ? "" : `<!doctype html><html lang="vi" data-theme="light"><head><style>${CSS}</style></head>
<body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `sidenames-${process.pid}`, shots: process.env.SHOTS });

// Đo từng hàng: tên có bị cắt không, "…" nằm trên phần tử nào, mép phải của tên so với thứ đứng sau nó.
const ROWS = `[...document.querySelectorAll(".chat-wrap")].filter((w) => w.querySelector(".ct-t")).map((w) => {
  const n = w.querySelector(".ct-t"), row = w.querySelector(".chat-item"), a = n.getBoundingClientRect();
  const b = row.getBoundingClientRect(), after = [".ct-run", ".ct-need"].map((s) => w.querySelector(s)).find(Boolean);
  const dots = w.querySelector(".dots"), shown = dots && getComputedStyle(dots).opacity !== "0"
    && getComputedStyle(dots).visibility !== "hidden" && getComputedStyle(dots).display !== "none";
  const next = [after, shown ? dots : null].filter(Boolean).map((e) => e.getBoundingClientRect().left);
  const tick = w.querySelector(".bk-check")?.getBoundingClientRect();
  return { text: n.textContent, cut: n.scrollWidth > n.clientWidth, dots: getComputedStyle(n).textOverflow,
    left: a.left - b.left, right: a.right, limit: Math.min(b.right, ...next), h: b.height, off: Math.abs((a.top + a.bottom - b.top - b.bottom) / 2),
    tick: tick ? [tick.width, tick.right <= a.left] : null };
})`;
const check = (rows, what) => {
  const long = rows.filter((r) => r.text !== "Ngắn"), short = rows.find((r) => r.text === "Ngắn");
  ok(long.length === 5 && long.every((r) => r.cut && r.dots === "ellipsis" && r.right <= r.limit),
    `${what}: tên dài có "…" trên chữ, không chạm thứ đứng sau`, long);
  ok(short && !short.cut, `${what}: tên ngắn hiện đủ`, short);
  ok(rows.every((r) => r.h === 30 && r.off <= 1), `${what}: hàng cao 30px, chữ ở giữa`, rows.map((r) => [r.h, r.off]));
};
try {
  await t.size(1280, 800, false);
  for (const theme of ["light", "dark"]) {
    await t.P("Page.navigate", { url: `${B}/?${theme}` });
    if (!(await t.until(`window.ready && document.querySelectorAll(".ct-t").length === 6`, 20000)))
      throw new Error("thanh bên không dựng được: " + t.logs.join(" | "));
    await t.theme(theme);
    await sleep(700);
    // Khung của biểu tượng cắt phần thừa: khung co lại thì hình bị xén dù svg vẫn đủ cỡ, nên đo khung.
    const all = await t.ev(ROWS), icon = await t.ev(`document.querySelector(".pj-ic").getBoundingClientRect().width`);
    check(all, theme);
    ok(all[0].left >= 20 && icon === 16, `${theme}: trong dự án, chấm đầu hàng không đè chữ, biểu tượng dự án đủ cỡ`,
      [all[0].left, icon]);
    await t.shot(`side-${theme}`);
    for (const [i, name] of [[0, "hàng trong dự án"], [1, "hàng thường"], [3, "hàng đang chạy"], [4, "hàng chờ duyệt"]]) {
      const [x, y] = await t.ev(`(() => { const b = [...document.querySelectorAll(".chat-wrap")]
        .filter((w) => w.querySelector(".ct-t"))[${i}].getBoundingClientRect(); return [b.x + 40, b.y + b.height / 2]; })()`);
      await t.hover(x, y);
      await sleep(250);
      const r = (await t.ev(ROWS))[i];
      ok(r.cut && r.right <= r.limit, `${theme}: rê chuột ${name}, tên nhường chỗ cho nút ⋮`, r);
      if (i === 1) await t.shot(`side-${theme}-hover`);
    }
    await t.hover(900, 400);
    await t.ev(`document.querySelector(".bk-side").click(); 1`);
    await t.until(`document.querySelectorAll(".chat-item .bk-check").length >= 6`, 4000);
    await sleep(400);
    const rows = await t.ev(ROWS);
    check(rows, `${theme}, chọn hàng loạt`);
    ok(rows.every((r) => r.tick?.[0] === 18 && r.tick[1]), `${theme}: ô chọn giữ cỡ, đứng trước tên`, rows.map((r) => r.tick));
    await t.shot(`side-${theme}-bulk`);
  }
  if (t.logs.length) console.log("Lỗi trong trang:", t.logs.join(" | ").slice(0, 600));
} catch (e) {
  fail++;
  console.log("  ✗", e.message);
} finally {
  t.close();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
