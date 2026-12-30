// Những gì một phiên Levitate phải giữ được và nói ra cho đúng, trên giao diện thật với dev:mock, bằng tài khoản tạm:
// - Bản nháp và tin chờ theo từng phiên, còn sau khi đổi phiên và tải lại; tìm thấy phiên theo chữ trong hội thoại.
// - Tệp sửa dở trong trình soạn thật còn nguyên khi đổi phiên; agent sửa đúng tệp đó thì hỏi giữ bản nào.
// - Khung Thay đổi cho thấy phần lượt vừa đổi, cả khi lượt đã tự commit.
// - Bảng lệnh có việc GitHub, gõ không dấu; Alt + mũi tên nhảy giữa các lượt.
// - Điện thoại: bảng tổng quan đóng bằng Esc, chạm ra ngoài, và không tự mở lại sau khi tải trang.
// - Giao diện tiếng Anh không sót chữ tiếng Việt; Dock của Prism nói lý do thay cho nút Cài gói của Windows.
// - Prism không tới được: lời chào không nằm dưới ô soạn, có lời báo.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-keep.mjs   LEVITATE_SHOTS=<thư mục>: giữ ảnh.
import { mkdirSync } from "node:fs";
import os from "node:os";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-keep`;
mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
};
const u = await tempUser(B, "lvkeep", { fullPerms: true, verified: true });
await u.api("PATCH", "/api/code/prefs", { permMode: "auto", suggest: false });
const port = Number(process.env.CDP_PORT ?? 9668);
const t = await openChrome({ base: B, port, name: "levitate-keep", shots: SHOTS });
const { ev } = t, J = JSON.stringify;
const must = async (expr, ms, what) => {
  if (!(await t.until(expr, ms))) throw new Error("chờ mãi: " + (what ?? expr));
};
const tid = (x) => `document.querySelector('[data-testid="${x}"]')`;
const click = async (js, what = js) => {
  await must(`!!${js}`, 15000, what);
  const p = await ev(`(() => { const e = ${js}; e.scrollIntoView({ block: "nearest" });
    const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(p[0], p[1]); await sleep(250);
};
const esc = async () => { await t.key("Escape", "Escape", 27); await sleep(250); };
const editor = () => ev(`${tid("cs-editor")}.innerText.trim()`);
const go = async (url) => {
  await t.P("Page.navigate", { url: "about:blank" }); await sleep(200);
  await t.P("Page.navigate", { url: B + url });
  await must(`!!${tid("cs-editor")} && !document.querySelector(".cs-cover")`, 60000, "Levitate mở");
  await sleep(700);
};
const reload = async () => {
  // Trang cũ còn trả lời một lúc sau lệnh tải lại: chờ tới khi dấu của nó mất.
  await ev("window.cu = 1"); await t.P("Page.reload", {});
  await must(`!window.cu && !!${tid("cs-editor")} && !document.querySelector(".cs-cover")`, 60000, "tải lại");
  await sleep(800);
};
const rowBy = (name) => `[...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')]
  .find((e) => e.innerText.includes(${J(name)}))`;
const sid = () => ev(`Number(/s=(\\d+)/.exec(location.hash)?.[1] ?? 0)`);
const ws = (op, id, body = {}) => u.api("POST", "/api/ws", { op, sid: String(id), ...body });
const send = async (text) => {
  await click(tid("cs-editor")); await t.type(text); await t.key("Enter", "Enter", 13);
  await must(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy");
  await must(`!${tid("input-cancel-button")}`, 90000, "lượt xong");
  await sleep(500);
};
const seq = (...steps) => `Làm theo các bước #seq=${J(steps.map(([tool, args]) => ({ tool, args })))}`;
const monaco = `document.querySelector(".fp-ed .monaco-editor .view-lines")`;
const head = async (k) => {
  if (await ev(`!!${tid("cs-pane-" + k)}?.offsetWidth`)) return click(tid("cs-pane-" + k));
  await click(tid("cs-head-more")); await click(tid("cs-head-" + k));
};
const lang = (v) => ev(`["p:uilang", "u:${u.uid}:p:uilang"].forEach((k) => localStorage.setItem(k, '"${v}"'))`);
const VI = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
// Tên phiên và tin nhắn do bài thử gõ bằng tiếng Việt: giữ nguyên ở mọi ngôn ngữ.
const MINE = /Làm theo các bước|nháp |rồi viết/;
const vietnamese = async () => [...new Set((await ev(`(() => {
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const skip = "[data-notr], script, style, [data-ag-owned], .monaco-editor, .cs-turn, .tp-term, .cs-editor";
  while (w.nextNode()) { const p = w.currentNode.parentElement;
    if (!p.closest(skip) && p.getClientRects().length) out.push(w.currentNode.data.trim()); }
  for (const e of document.querySelectorAll("button, input, a, [role]"))
    if (e.getClientRects().length && (!e.closest(skip) || e.placeholder))
      out.push(...["aria-label", "placeholder", "title"].map((k) => e.getAttribute(k) ?? ""));
  return out; })()`)).filter((x) => VI.test(x) && !MINE.test(x)))];

try {
  await t.P("Network.enable");
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await go("/code");
  await must(`!!document.querySelector("#ag-prism-theme-toggle")`, 180000, "Prism gắn vào trang");
  await must(`fetch("/api/ws").then((r) => r.json()).then((j) => j.available)`, 15000, "workspace giả lập");
  // Kịch bản công cụ của máy giả lập chạy với model gọi thẳng API Anthropic giả lập.
  await click(tid("model-selector-trigger"));
  await click(`document.querySelector('[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]'
    + ':not([aria-disabled="true"])')`, "model Claude");
  await esc(); await esc();

  console.log("— Lượt đổi tệp và khung Thay đổi");
  await send(seq(["write_file", { path: "bang-gia.txt", content: "cà phê 30\ntrà 25\n" }],
    ["bash", { command: "git init -q; git add -A && git -c user.name=a -c user.email=a@a.test commit -qm gia" }]));
  const a = await sid();
  ok(a > 0, "có phiên");
  await head("changes");
  await must(`!!${tid("cs-changes")}`, 15000, "khung Thay đổi");
  ok(await t.until(`${tid("cs-changes")}.innerText.includes("bang-gia.txt")`, 20000),
    "lượt đã tự commit vẫn thấy tệp nó đổi", await ev(`${tid("cs-changes")}.innerText`));
  ok(await t.until(`[...document.querySelectorAll(".cs-chg-p .fp-diff > *")]
    .some((e) => e.innerText.includes("trà 25"))`, 15000), "có từng dòng vừa thêm");
  await t.shot("thay-doi");

  console.log("— Tệp sửa dở");
  await click(tid("cs-chg-open"));
  await must(`!!${monaco} && ${monaco}.innerText.includes("30")`, 40000, "trình soạn mở tệp");
  await click(monaco);
  await t.key("Home", "Home", 36, 4); await t.type("GIÁ MỚI ");
  await must(`${tid("cs-pane")}.innerText.includes("•")`, 8000, "dấu chưa lưu");
  await click(tid("new-conversation-button"));
  await click(tid("cs-editor")); await t.type("nháp của phiên mới");
  await sleep(500);
  await click(rowBy("Làm theo các bước"), "phiên cũ");
  ok(await editor() === "", "phiên cũ không mang bản nháp của phiên khác", await editor());
  if (!await ev(`!!${monaco}`)) await head("files");
  ok(await t.until(`${monaco}?.innerText.includes("GIÁ")`, 15000), "về phiên cũ: phần đang sửa còn trong trình soạn",
    await ev(`${monaco}?.innerText`));
  await send(seq(["write_file", { path: "bang-gia.txt", content: "cà phê 35\n" }]));
  ok(await t.until(`!!${tid("cs-clash")}`, 15000), "agent sửa đúng tệp đang mở: hỏi giữ bản nào");
  await t.shot("trung");
  await click(tid("cs-clash-mine")); await sleep(800);
  const disk = await ws("read", a, { path: "bang-gia.txt" });
  ok(String(disk.j?.content).includes("GIÁ MỚI"), "giữ bản của mình: tệp trong workspace là bản đó", disk.j);

  console.log("— Bản nháp sau khi tải lại");
  await click(tid("cs-editor")); await t.type("nháp phiên giá"); await sleep(900);
  await reload();
  ok(await editor() === "nháp phiên giá", "bản nháp còn sau khi tải lại", await editor());
  await click(tid("new-conversation-button"));
  ok(await editor() === "nháp của phiên mới", "màn phiên mới giữ bản nháp của nó", await editor());
  await t.key("a", "KeyA", 65, 4); await t.key("Backspace", "Backspace", 8);

  console.log("— Tin gửi sau, tải lại giữa lượt");
  await click(rowBy("Làm theo các bước"), "phiên giá");
  await t.key("a", "KeyA", 65, 4); await t.key("Backspace", "Backspace", 8);
  await click(tid("cs-editor"));
  await t.type(seq(["bash", { command: "sleep 12" }])); await t.key("Enter", "Enter", 13);
  await must(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy"); await sleep(800);
  await t.type("rồi viết README"); await t.key("Enter", "Enter", 13, 4);
  const card = `document.querySelector('[data-testid="queued-messages-card"] [data-mode="later"]')`;
  await must(`!!${card}`, 8000, "tin gửi sau"); await sleep(400);
  await reload();
  ok(await t.until(`!!${card} || [...document.querySelectorAll(".cs-turn")]
    .some((e) => e.innerText.includes("rồi viết README"))`, 8000), "tin gửi sau còn sau khi tải lại");
  await t.shot("tin-gui-sau");
  ok(await t.until(`!${card} && [...document.querySelectorAll(".cs-turn")].filter((e) =>
    e.innerText.includes("rồi viết README")).length === 1 && !${tid("input-cancel-button")}`, 90000),
    "lượt cũ xong thì tin đó được gửi, đúng một lần");

  console.log("— Tìm phiên");
  const find = `document.querySelector("input.cs-search")`;
  if (!await ev(`!!${find}`)) await click(tid("sidebar-search-button"));
  await click(find, "ô tìm phiên"); await t.type("bang-gia");
  ok(await t.until(`document.querySelectorAll('[data-testid="conversation-row-sidebar"]').length === 1
    && !!${rowBy("Làm theo các bước")}`, 15000), "tìm thấy phiên theo chữ trong tin nhắn");
  await t.shot("tim-phien");
  await t.key("a", "KeyA", 65, 4); await t.key("Backspace", "Backspace", 8); await sleep(300);

  console.log("— Bảng lệnh");
  await click(rowBy("Làm theo các bước"), "phiên giá");
  await t.key("k", "KeyK", 75, 4); await sleep(300);
  await must(`!!document.querySelector(".cs-pal")`, 5000, "bảng lệnh");
  await t.type("nhanh moi"); await sleep(200);
  ok(await ev(`document.querySelector(".cs-pal-list").innerText.includes("Nhánh mới")`), "gõ không dấu ra việc GitHub",
    await ev(`document.querySelector(".cs-pal-list").innerText`));
  await t.shot("bang-lenh");
  await esc();
  ok(await ev(`!document.querySelector(".cs-pal")`), "Esc đóng bảng lệnh");
  const top = () => ev(`Math.round(document.querySelector('[data-testid="autoscroll-viewport"]').scrollTop)`);
  await t.size(1440, 420); await sleep(400);
  await click(tid("cs-editor"));
  const y0 = await top(); await t.key("ArrowUp", "ArrowUp", 38, 1); await sleep(700);
  const y1 = await top(); await t.key("ArrowDown", "ArrowDown", 40, 1); await sleep(700);
  ok(y1 < y0 && await top() > y1, "Alt ↑ ↓ nhảy giữa các lượt", [y0, y1, await top()]);
  await t.size(1440, 900);

  console.log("— Điện thoại");
  await t.size(390, 844, true); await sleep(600);
  for (const k of ["cs-pane-back", "cs-pane-close"]) if (await ev(`!!${tid(k)}?.offsetWidth`)) await click(tid(k));
  const openOv = async () => { await click(tid("cs-head-more")); await click(tid("cs-head-overview")); };
  const ov = `${tid("overview-panel")}?.offsetWidth > 0`;
  await openOv();
  ok(await ev(ov), "mở bảng tổng quan"); await t.shot("dien-thoai-tong-quan");
  await esc(); ok(!await ev(ov), "Esc đóng bảng tổng quan");
  await openOv(); await click(tid("cs-editor"));
  ok(!await ev(ov), "chạm ra ngoài thì đóng");
  await openOv(); await reload();
  ok(!await ev(ov), "tải lại không tự mở đè lên hội thoại");
  await t.size(1440, 900);

  console.log("— Tiếng Anh");
  await lang("en");
  await go(`/code#s=${a}`);
  await sleep(1500);
  const seen = {};
  const scan = async (k) => { const v = await vietnamese(); if (v.length) seen[k] = v; await t.shot(`en-${k}`); };
  await scan("phien");
  await head("changes");
  ok(await t.until(`!!${tid("cs-chg-all")}`, 20000), "lượt không đổi tệp: mời xem cả phiên"); await scan("thay-doi");
  await click(tid("cs-chg-all"));
  ok(await t.until(`${tid("cs-changes")}.innerText.includes("bang-gia.txt")`, 20000), "cả phiên có tệp đã đổi");
  await head("files"); await sleep(800); await scan("tep");
  await head("browser"); await sleep(3500); await scan("trinh-duyet");
  await click(tid("cs-pane-close")); await openOv(); await sleep(800); await scan("tong-quan"); await openOv();
  await t.key("k", "KeyK", 75, 4); await sleep(400); await scan("bang-lenh"); await esc();
  for (const tab of ["start", "modes", "cmd", "keys", "run", "ctx", "safe"]) {
    if (tab === "start") { await ev(`location.hash = "#guide"`); await sleep(700); }
    await click(tid(`cs-guide-${tab}`)); await scan(`huong-dan-${tab}`);
    if (tab === "start") ok(await ev(`!!${tid("cs-guide")}.querySelector('a[href="/download"]')`),
      "hướng dẫn nói phần chỉ có trong ứng dụng, kèm đường tải");
  }
  await esc();
  ok(!Object.keys(seen).length, "không sót chữ tiếng Việt", seen);

  console.log("— Gói của Prism không chạy được");
  const dock = `document.querySelector('[data-testid="ag-prism-dock-host"]')?.shadowRoot`;
  await click(tid("ag-prism-dock-trigger"));
  await must(`!!${dock}?.querySelector('[data-tab="system"]')`, 20000, "Dock");
  await ev(`${dock}.querySelector('[data-tab="system"]').click()`);
  const pack = `${dock}?.querySelector('[data-dlc-id="wallpaper-scene-engine"].dock-dlc-node')`;
  if (await t.until(`!!${pack}`, 20000)) {
    await sleep(500);
    ok(await ev(`${pack}.innerText.includes("Windows program")
      && !${pack}.querySelector('[data-dock-action="dlc-install"]')`),
      "thẻ của gói nói lý do, không còn nút Cài", await ev(`${pack}.innerText`));
    await ev(`${pack}.scrollIntoView({ block: "center" })`); await sleep(300); await t.shot("goi-prism");
  } else ok(false, "không thấy thẻ của gói trong Dock", await ev(`${dock}?.textContent.slice(0, 600)`));
  await esc();
  await lang("vi");

  console.log("— Prism không tới được");
  await t.P("Network.setBlockedURLs", { urls: ["*/api/code/prism*"] });
  for (const [w, h] of [[1440, 900], [1440, 720], [1024, 768], [390, 844]]) {
    await t.size(w, h, w < 500);
    const t0 = Date.now();
    await go("/code");
    const took = Date.now() - t0;
    const box = await ev(`(() => { const r = (e) => e?.getBoundingClientRect();
      const hi = r(document.querySelector(".cs-hello") ?? ${tid("home-greeting")});
      const c = r(document.querySelector(".cs-composer"));
      return { hi: hi && [hi.top, hi.bottom], c: c && [c.top, c.bottom] }; })()`);
    ok(took < 15000 && box.hi && (box.hi[1] <= box.c[0] + 1 || box.hi[0] >= box.c[1] - 1),
      `${w}×${h}: lời chào không nằm dưới ô soạn`, { took, box });
    await t.shot(`khong-prism-${w}x${h}`);
  }
  ok(await ev(`!!document.querySelector('.cs-toast[role="alert"]')`), "có lời báo Prism chưa vào được");
  ok(await ev(`getComputedStyle(document.querySelector(".cs-brand > svg")).maskImage.includes("svg")`),
    "ô biểu tượng ở đầu thanh bên có dấu, không trống");
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await t.shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
