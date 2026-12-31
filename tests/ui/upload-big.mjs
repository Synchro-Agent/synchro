// Tệp 100 MB ở khung soạn, bằng Chrome ẩn trên npm run dev:mock:fast: phần trăm thật, rớt mạng rồi gửi tiếp, gỡ thẻ là
// xóa dữ liệu trên máy chủ, trang không đứng, gửi tin thì model nhận được nội dung.
// Chạy trong đúng thư mục mã của máy chủ (đọc .cache/uploads): node tests/ui/upload-big.mjs. Ảnh: SHOTS.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeBig } from "../lib/bigfiles.mjs";
import { openChrome, sleep, waitFor } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200", M = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const SHOTS = process.env.SHOTS ?? path.join(os.tmpdir(), "synchro-ui", "upload-big");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-big-ui-"));
const big = makeBig(tmp), UP = path.join(process.cwd(), ".cache", "uploads");
const open = () => (fs.existsSync(UP) ? fs.readdirSync(UP) : []).filter((n) => !n.endsWith(".bo"));
const u = await tempUser(B, "upload-big", { fullPerms: true, verified: true });
let t = null;
const CARD = `(() => { const c = document.querySelector(".attach .ft"); return c && { cls: c.className, text: c.innerText,
  pct: Number(c.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow") ?? NaN) }; })()`;
const net = (mbps, offline = false) => t.P("Network.emulateNetworkConditions",
  { offline, latency: 20, downloadThroughput: -1, uploadThroughput: mbps < 0 ? -1 : mbps * 1048576 });
const pick = async (f) => {
  const inp = await t.P("Runtime.evaluate", { expression: `document.querySelector("input[type=file][multiple]")` });
  await t.P("DOM.setFileInputFiles", { files: [f], objectId: inp.result.objectId });
};
const pct = async () => (await t.ev(CARD))?.pct ?? NaN;
try {
  t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9771), name: "upload-big", shots: SHOTS });
  await t.P("Network.enable");
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1280, 860, false);
  await t.P("Page.navigate", { url: B });
  ok(await t.until(`!!document.querySelector("input[type=file][multiple]")`, 120_000), "trang chủ mở được");
  // Khoảng đứng dài nhất của trang trong lúc gửi.
  await t.ev(`(() => { let a = performance.now(); window.__gap = 0; const f = () => { const b = performance.now();
    window.__gap = Math.max(window.__gap, b - a); a = b; requestAnimationFrame(f); }; f(); })()`);
  const before = open().length;

  console.log("1. Phần trăm thật và rớt mạng");
  await net(12);
  await pick(big.csvFile);
  const seen = [];
  ok(await waitFor(async () => { const p = await pct(); if (p && p !== seen.at(-1)) seen.push(p); return p >= 30; },
    90_000),
    "phần trăm tăng dần", await t.ev(CARD));
  ok(seen.length >= 3 && seen.every((p, i) => !i || p >= seen[i - 1]), "phần trăm đi từng nấc, không lùi", seen);
  ok(/\d+%/.test((await t.ev(CARD)).text), "phần trăm hiện bằng số trên thẻ", await t.ev(CARD));
  await t.shot("1-dang-gui");
  await net(12, true);
  await sleep(4000);
  const stuck = await pct();
  ok(/Mất kết nối, sẽ gửi tiếp/.test((await t.ev(CARD)).text), "mất mạng: thẻ nói đang chờ mạng", await t.ev(CARD));
  ok(!/ft-err/.test((await t.ev(CARD)).cls), "mất mạng: thẻ vẫn chờ, không báo lỗi", await t.ev(CARD));
  await net(-1);
  await t.ev(`window.dispatchEvent(new Event("online"))`);
  ok(await waitFor(async () => /Đang đọc tệp/.test((await t.ev(CARD)).text), 60_000),
    "có mạng lại: gửi tiếp tới hết, rồi báo đang đọc",
    { stuck, now: await t.ev(CARD) });
  await t.shot("2-dang-doc");
  ok(await waitFor(async () => { const c = await t.ev(CARD); return !/ft-err/.test(c.cls) && c.pct === null; },
    240_000),
    "đọc xong, thẻ sẵn sàng", await t.ev(CARD));
  await t.shot("3-xong");
  const gap = await t.ev(`Math.round(window.__gap)`);
  console.log(`  trang đứng lâu nhất ${gap} ms`);
  ok(gap < 1500, "trang không đứng lúc gửi 100 MB", gap);
  ok(await waitFor(() => open().length === before, 10_000), "xong thì phiên tải lên được xóa", open());

  console.log("2. Gửi tin: model nhận nội dung tệp");
  await t.ev(`document.querySelector("textarea").focus()`);
  await t.type("Tóm tắt bảng này giao-dien-100");
  await t.key("Enter", "Enter", 13);
  const got = await waitFor(async () => {
    const h = await (await fetch(`${M}/_debug/hist`)).json();
    return Object.values(h).flat().map((b) => JSON.stringify(b)).find((x) =>
      x.includes("giao-dien-100") && x.includes("don-hang.csv"));
  }, 90_000);
  ok(!!got && got.includes("dòng dữ liệu"), "yêu cầu tới hãng có phần đọc của tệp", String(got).slice(0, 400));

  console.log("3. Gỡ thẻ giữa chừng");
  await t.P("Page.navigate", { url: `${B}/?moi=1` });
  await t.until(`!!document.querySelector("input[type=file][multiple]")`, 60_000);
  await net(6);
  await pick(big.zip);
  ok(await waitFor(async () => await pct() >= 10 && open().length === before + 1, 60_000), "đang gửi, có một phiên",
    open());
  await t.ev(`document.querySelector(".attach .ft .ft-x").click()`);
  ok(await waitFor(() => open().length === before, 15_000), "gỡ thẻ: dữ liệu trên máy chủ bị xóa ngay", open());
  ok(!(await t.ev(CARD)), "thẻ biến mất");

  console.log("4. Tệp quá 100 MB");
  const over = path.join(tmp, "qua-nang.zip");
  fs.writeFileSync(over, "");
  fs.truncateSync(over, 101 * 1048576);
  await pick(over);
  ok(await waitFor(async () => /Nặng 101 MB, tối đa 100 MB/.test((await t.ev(CARD))?.text ?? ""), 10_000),
    "thẻ nói rõ nặng bao nhiêu, tối đa bao nhiêu", await t.ev(CARD));
  ok(!/Thử lại/.test((await t.ev(CARD)).text) && /Bỏ/.test((await t.ev(CARD)).text),
    "không mời thử lại một tệp không thể gửi", await t.ev(CARD));
  await t.shot("4-qua-nang");
  await t.ev(`document.querySelector(".attach .ft .ft-x").click()`);

  console.log("5. Gửi tin khi tệp còn đang lên");
  await pick(big.zip);
  await waitFor(async () => await pct() >= 5, 60_000);
  await t.ev(`document.querySelector("textarea").focus()`);
  await t.type("Gói này có gì");
  await t.key("Enter", "Enter", 13);
  const main = `document.querySelector("main").innerText`;
  ok(await t.until(`/Đang chờ tệp tải lên xong/.test(${main})`, 10_000), "câu trả lời nói đang chờ tệp",
    await t.ev(main));
  await t.shot("5-cho-tep");
  await net(-1);
  ok(await t.until(`!/Đang chờ tệp tải lên xong/.test(${main})`, 60_000), "tệp lên xong thì thôi nói đang chờ");
} catch (e) { ok(false, "bài thử chạy hết", e.stack); await t?.shot("loi").catch(() => {}); } finally {
  await t?.close?.();
  await u.remove();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
