// Tệp 100 MB trong Levitate (/code), bằng Chrome ẩn trên npm run dev:mock:fast: hộp tải lên, thả vào ô soạn, thả ra
// ngoài ô soạn, dán; agent mở được từng tệp và mã băm không đổi. Rồi cây tệp: thả vào thư mục, nút Tải lên, hủy, trùng
// tên, cả thư mục. Cuối cùng mở các tệp ấy trong khung Tệp: trang không được đứng.
// Chạy trong thư mục mã của máy chủ: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-upload-big.mjs.
// MOCK_DATA: thư mục dữ liệu của máy chủ giả lập, mặc định data-mock. Ảnh: SHOTS.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BIG, makeBig, sha1File } from "../lib/bigfiles.mjs";
import { openChrome, sleep, waitFor } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", J = JSON.stringify;
const DATA = path.resolve(process.env.MOCK_DATA ?? "data-mock");
const SHOTS = process.env.SHOTS ?? path.join(os.tmpdir(), "synchro-ui", "levitate-upload-big");
// Khoảng đứng lâu nhất chấp nhận được; người dùng thấy trang khựng từ khoảng này.
const STALL = 1500;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : J(x)).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(process.env.BIG_TMP ?? os.tmpdir(), "synchro-big-lev-"));
const big = makeBig(tmp), files = [big.pdf, big.zip, big.csvFile, big.mp4], sums = files.map(sha1File);
// Một dòng dài 100 MB: tệp JSON đã rút gọn, ca khó nhất cho trình soạn mã.
const oneLine = path.join(tmp, "mot-dong.json");
fs.writeFileSync(oneLine, `{"a":"${"xin chao ".repeat(12_000_000).slice(0, BIG - 8)}"}`);
const dir = path.join(tmp, "du-an");
fs.mkdirSync(path.join(dir, "src"), { recursive: true });
fs.writeFileSync(path.join(dir, "src", "a.txt"), "tệp nhỏ trong thư mục\n");
fs.copyFileSync(big.mp4, path.join(dir, "phim.mp4"));
fs.truncateSync(path.join(dir, "phim.mp4"), 90 * 1048576);

const u = await tempUser(B, "lev-big", { fullPerms: true, verified: true });
await u.api("PATCH", "/api/code/prefs", { allowBypass: true, permMode: "auto", suggest: false });
const UP = path.join(process.cwd(), ".cache", "uploads");
const staged = () => (fs.existsSync(UP) ? fs.readdirSync(UP) : []).filter((n) => !n.endsWith(".bo")).length;
const staged0 = staged();
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9520), name: "lev-big", shots: SHOTS });
const { P, ev } = t;
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const box = (expr) => ev(`(() => { const b = ${expr}?.getBoundingClientRect(); return b && b.width
  ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
const click = async (expr) => {
  if (!(await t.until(`!!${expr}`, 20_000))) throw new Error("không thấy " + expr);
  await ev(`${expr}.scrollIntoView({ block: "nearest" })`);
  await t.click(...await box(expr)); await sleep(300);
};
const drop = async (expr, list) => {
  const [x, y] = await box(expr), data = { items: [], files: list, dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver"]) await P("Input.dispatchDragEvent", { type, x, y, data });
  await sleep(200);
  const hot = await ev(`document.querySelectorAll("[data-hot]").length`);
  await P("Input.dispatchDragEvent", { type: "drop", x, y, data });
  return hot;
};
const setFiles = async (expr, list) => {
  const { result } = await P("Runtime.evaluate", { expression: expr });
  await P("DOM.setFileInputFiles", { files: list, objectId: result.objectId });
};
const gapReset = () => ev(`(() => { window.__gap = 0; if (window.__gapOn) return; window.__gapOn = 1;
  let a = performance.now(); const f = () => { const b = performance.now();
    window.__gap = Math.max(window.__gap, b - a); a = b; requestAnimationFrame(f); }; f(); })()`);
const gap = () => ev("Math.round(window.__gap)");
const card = (n) => ev(`(() => { const c = [...document.querySelectorAll('[data-testid="input-attachment"]')]
  .find((x) => x.querySelector(".cs-att-n").textContent === ${J(n)}); return c && { st: c.dataset.state,
  s: c.querySelector(".cs-att-s")?.textContent ?? "", t: c.title }; })()`);
const net = (mbps) => P("Network.emulateNetworkConditions", { offline: false, latency: 5, downloadThroughput: -1,
  uploadThroughput: mbps < 0 ? -1 : mbps * 1048576 });
/** Đưa một tệp vào ô soạn bằng act rồi chờ thẻ sẵn sàng. */
async function attach(how, name, act) {
  await gapReset(); await net(40);
  const t0 = Date.now(), seen = new Set();
  await act();
  const done = await waitFor(async () => { const c = await card(name);
    if (/^\d+%$/.test(c?.s ?? "")) seen.add(parseInt(c.s, 10));
    return c?.st === "ready" || c?.st === "error"; }, 300_000);
  const c = await card(name), g = await gap();
  ok(done && c?.st === "ready" && seen.size >= 3, `${how}: 100 MB vào ô soạn, có phần trăm thật`, { c, n: [...seen] });
  ok(g < STALL, `${how}: trang không đứng`, g);
  console.log(`    ${name}: ${((Date.now() - t0) / 1000).toFixed(1)} giây, trang đứng lâu nhất ${g} ms`);
}
let sid = "";
const inWs = (p) => path.join(DATA, "ws", u.uid, `s${sid}`, p);
const landed = (p, size = BIG) =>
  waitFor(() => fs.existsSync(inWs(p)) && fs.statSync(inWs(p)).size === size, 240_000);

try {
  await P("Network.enable");
  await P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await P("Page.navigate", { url: B + "/code" });
  if (!(await t.until(`!!${tid("cs-editor")} && !document.querySelector(".cs-cover")`, 120_000)))
    throw new Error("/code không mở được");
  await sleep(2500);
  // Kịch bản công cụ (#seq) chỉ có ở API Anthropic giả lập.
  await click(tid("model-selector-trigger"));
  await click(`document.querySelector('[data-testid="model-selector-effort-group-row"][data-key^="anthropic/"]')`);
  for (let i = 0; i < 2; i++) { await t.key("Escape", "Escape", 27); await sleep(200); }

  console.log("1. Bốn cách đính kèm");
  await attach("Hộp tải lên", "khao-sat.pdf", async () => {
    await click(tid("cs-plus-button")); await click(tid("cs-upload"));
    await setFiles(`${tid("cs-upload-zone")}.querySelector("input[multiple]")`, [big.pdf]);
  });
  await attach("Thả vào ô soạn", "goi.zip", () => drop(tid("cs-editor"), [big.zip]));
  await attach("Dán", "don-hang.csv", async () => {
    await ev(`(() => { const i = document.createElement("input"); i.type = "file"; i.id = "pick-paste"; i.hidden = true;
      document.body.append(i); })()`);
    await setFiles(`document.getElementById("pick-paste")`, [big.csvFile]);
    await ev(`(() => { const d = new DataTransfer(), i = document.getElementById("pick-paste"); d.items.add(i.files[0]);
      ${tid("cs-editor")}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true,
        cancelable: true })); i.remove(); })()`);
  });
  const here = await ev("location.href");
  await attach("Thả ra ngoài ô soạn", "phim.mp4", () => drop(tid("project-header"), [big.mp4]));
  ok(await ev("location.href") === here, "trang vẫn ở Levitate");
  await t.shot("1-bon-tep");

  console.log("2. Gửi: agent mở được từng tệp");
  const seq = [{ tool: "bash", args: { command: "shasum .synchro/uploads/*", cmd: "shasum .synchro/uploads/*" } }];
  await click(tid("cs-editor"));
  await t.type(`Kiểm các tệp #seq=${J(seq)}`); await sleep(300);
  await t.key("Enter", "Enter", 13);
  ok(await waitFor(async () => { sid = await ev(`(location.hash.match(/s=(\\d+)/) || [])[1]`); return !!sid; }, 60_000),
    "có phiên");
  await t.until(`!!${tid("input-cancel-button")}`, 30_000);
  ok(await t.until(`!${tid("input-cancel-button")}`, 240_000), "lượt xong");
  const got = files.map((f) => inWs(`.synchro/uploads/${path.basename(f)}`));
  ok(got.every((f, i) => fs.existsSync(f) && sha1File(f) === sums[i]),
    "bốn tệp trong phiên giống bản gốc từng byte", got);
  const M = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
  const hist = J(await (await fetch(`${M}/_debug/hist`)).json());
  ok(sums.every((s) => hist.includes(s)), "model nhận mã băm từ lệnh nó chạy trên từng tệp");
  await t.shot("2-da-gui");

  console.log("3. Cây tệp");
  await u.api("POST", "/api/ws", { op: "mkdir", sid, path: "data" });
  await click(tid("cs-pane-files"));
  const row = (p) => `document.querySelector('.fp-row[title=${J(p)}]')`;
  if (!(await t.until(`!!${row("data")}`, 30_000))) throw new Error("cây tệp không có thư mục data");
  await gapReset(); await net(40);
  let t0 = Date.now();
  ok(await drop(row("data"), [big.zip]) === 1, "kéo qua thư mục: đúng thư mục đó sáng lên");
  ok(await t.until(`/\\d+%/.test(${tid("cs-tree-up")}?.textContent ?? "")`, 20_000), "dòng tiến độ có phần trăm");
  await t.shot("3-dang-tha-vao-cay");
  ok(await landed("data/goi.zip") && sha1File(inWs("data/goi.zip")) === sums[1],
    "tệp vào đúng thư mục, giống từng byte");
  ok(await t.until(`!!${row("data/goi.zip")}`, 20_000), "cây tệp hiện tệp mới");
  console.log(`    thả vào cây: ${((Date.now() - t0) / 1000).toFixed(1)} giây, trang đứng lâu nhất ${await gap()} ms`);
  ok(await gap() < STALL, "trang không đứng", await gap());
  await net(-1);
  await drop(row("data"), [big.zip]);
  ok(await landed("data/goi (2).zip"), "trùng tên: thêm số, không đè");
  await setFiles(tid("cs-files-pick"), [big.csvFile, big.mp4, oneLine, big.pdf]);
  ok(await landed("mot-dong.json") && await landed("khao-sat.pdf") && await landed("phim.mp4"),
    "nút Tải lên: nhiều tệp lần lượt");
  await t.until(`!${tid("cs-tree-up")}`, 20_000);
  await net(10);
  await drop(`document.querySelector(".fp-rows")`, [big.zip]);
  await t.until(`/[1-9]\\d*%/.test(${tid("cs-tree-up")}?.textContent ?? "")`, 30_000);
  await click(`${tid("cs-tree-up")}.querySelector("button")`);
  ok(await waitFor(() => staged() === staged0, 15_000), "bấm Hủy: phần đã gửi trên máy chủ bị xóa", staged());
  ok(!(await ev(`!!${tid("cs-tree-up")}`)) && !fs.existsSync(inWs("goi.zip")), "không có tệp dở trong cây");
  await net(-1);
  await drop(`document.querySelector(".fp-rows")`, [dir]);
  ok(await landed("du-an/phim.mp4", 90 * 1048576) && await landed("du-an/src/a.txt",
    fs.statSync(path.join(dir, "src", "a.txt")).size), "thả cả thư mục: giữ cấu trúc");
  ok(!fs.readdirSync(inWs(".synchro/uploads")).some((f) => f.startsWith(".tai-len")), "không còn bản chép tạm");
  await t.until(`!${tid("cs-tree-up")}`, 20_000);

  console.log("4. Mở tệp 100 MB");
  // Chỉ kiểm khung xem hiện ra và trang không đứng: phim.mp4 là dữ liệu ngẫu nhiên nên không phát được, còn PDF thì
  // Chrome chặn trong khung sandbox của trình xem, tệp nhỏ cũng vậy.
  const doc = tid("cs-files");
  for (const [p, want] of [["don-hang.csv", "phần đầu"], ["mot-dong.json", "phần đầu"], ["goi.zip", ""],
    ["khao-sat.pdf", ""], ["phim.mp4", ""]].map(([p, w]) => [p === "goi.zip" ? "data/goi.zip" : p, w])) {
    await click(tid("cs-pane-tab-files")); await sleep(500);
    await gapReset(); t0 = Date.now();
    await click(row(p));
    const up = await t.until(want ? `${doc}?.textContent.includes(${J(want)}) && !!${doc}.querySelector(".view-line")`
      : `!!${tid("binary-file-no-preview")} || !!${doc}?.querySelector("iframe")`, 60_000);
    const ms = Date.now() - t0;
    await sleep(3000);
    const g = await gap();
    ok(up, `mở ${p}: khung xem hiện`, await ev(`${doc}?.innerText.slice(0, 300)`));
    ok(g < STALL, `mở ${p}: trang không đứng`, g);
    console.log(`    ${p}: hiện sau ${ms} ms, trang đứng lâu nhất ${g} ms`);
    await t.shot(`4-${path.basename(p)}`);
  }

  console.log("5. Đính kèm cả thư mục có tệp nặng");
  await gapReset(); t0 = Date.now();
  await drop(tid("cs-editor"), [dir]);
  ok(await waitFor(async () => (await card("du-an"))?.st === "ready", 240_000), "thư mục 90 MB vào ô soạn",
    await card("du-an"));
  console.log(`    ${((Date.now() - t0) / 1000).toFixed(1)} giây, trang đứng lâu nhất ${await gap()} ms`);
  ok(await gap() < STALL, "nén thư mục: trang không đứng", await gap());
} catch (e) {
  ok(false, "bài thử chạy hết", e.stack);
  await t.shot("loi").catch(() => { /* Chrome đã đóng */ });
} finally {
  t.close();
  await u.remove();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
