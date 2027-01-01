// Các lối vào Speech trên trang chính thật (tests/lib/homepage.mjs), không cần máy chủ: thanh bên chỉ còn một mục, bảng
// lệnh mở thẳng từng công cụ, địa chỉ và công cụ đã lưu từ trước vẫn mở đúng chỗ.
// Chạy tay: node tests/ui/speech-doors.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openHome } from "../lib/homepage.mjs";
import { SHELF, VOICES, item, plan } from "../lib/speechlab.mjs";
import { loadTs } from "../lib/ts.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const SEED = "shared/speech/follow/seed", { [SEED]: { seedCatalog } } = await loadTs([SEED]);
const H = await openHome({ name: "speech-doors", css: ["speech", "speech-tools"] }), { S } = H;
const ITEMS = [item("c1", "changer", "ghi-am-sang.m4a", 15, { seed: 2 }), item("m1", "music", "Lo-fi ấm", 30)];
S.extra = async (_q, w, u) => {
  const p = u.pathname.replace("/api/speech/", "");
  const reply = { plan: () => plan(), catalog: () => ({ ...seedCatalog(), rev: 7, more: [] }),
    voices: () => ({ voices: u.searchParams.get("lib") ? SHELF : VOICES, more: false }),
    items: () => ({ items: ITEMS }) }[p];
  if (!reply) return false;
  w.writeHead(200, { "content-type": "application/json" }); w.end(JSON.stringify(reply()));
  return true;
};
const SIDE = `document.querySelector('.sidebar [data-nav="speech"]')`;
/** Tên công cụ đang mở; ở ba trang thì là câu đầu trang hoặc tên trang. */
const NAME = `["h1", ".sx-pl.on"].map((q) => document.querySelector(".sx-app " + q)).find(Boolean)?.innerText.trim()`;
const title = (t, want) => t.until(`${NAME} === ${JSON.stringify(want)}`, 15_000);
const size = (t, width, height, mobile = false) =>
  t.P("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
const part = async (name, f) => {
  console.log(name);
  const d = await H.device();
  try { const t = await d.tab(); await t.load(); await size(t, 1440, 900); await f(t); }
  catch (e) { ok(false, "không lỗi giữa chừng", String(e?.stack ?? e)); }
  await d.close();
};

await part("1. Thanh bên: một mục Speech, bấm là về danh sách công cụ", async (t) => {
  ok(await t.until(`!!${SIDE}`), "có mục Speech");
  ok(await t.ev(`document.querySelectorAll('.sidebar [data-nav^="sp"]').length`) === 1,
    "không còn công cụ nào ở thanh bên");
  await t.click(SIDE);
  ok(await title(t, "Bạn muốn làm gì?"), "mở ra danh sách công cụ");
  await t.click(`document.querySelector(".sx-way[data-tool=stt]")`);
  ok(await title(t, "Chép lời từ tệp"), "mở một công cụ");
  await t.click(SIDE);
  ok(await title(t, "Bạn muốn làm gì?"), "bấm lại mục Speech: về danh sách");
  await sleep(500); await t.shot("doors-list-1440");
});

await part("2. Bảng lệnh: gõ tên công cụ thì mở thẳng, chưa gõ thì không bày", async (t) => {
  await t.key("k", 75, 4);
  const rows = `[...document.querySelectorAll(".pal .s-row")].map((r) => r.innerText.trim())`;
  await t.until(`!!document.querySelector(".pal input")`);
  await sleep(400);
  ok(!(await t.ev(rows)).some((r) => r.startsWith("Lồng tiếng")), "chưa gõ gì: không bày từng công cụ",
    await t.ev(rows));
  await t.ev(`(() => { const e = document.querySelector(".pal input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "lam sach noi");
    e.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
  ok(await t.until(`${rows}[0]?.startsWith("Làm sách nói")`), "gõ không dấu: công cụ đứng đầu", await t.ev(rows));
  await t.click(`document.querySelector(".pal .s-row")`);
  ok(await title(t, "Làm sách nói"), "chọn: mở đúng công cụ, kể cả hai công cụ chung một chỗ");
});

await part("3. Địa chỉ và công cụ lưu từ trước", async (t) => {
  await t.click(SIDE); await title(t, "Bạn muốn làm gì?"); // trang đã lưu một giá trị: biết khóa của tài khoản này
  const key = await t.ev(`Object.keys(localStorage).find((x) => x.endsWith("p:spTool"))`);
  ok(!!key, "công cụ đang mở được lưu", key);
  for (const [was, want] of [["home", "Bạn muốn làm gì?"], ["tts", "Đọc văn bản"], ["music", "Tạo nhạc"],
    ["studio", "Làm podcast"], ["dict", "Dạy cách đọc tên riêng"], ["voices", "Giọng"], ["create", "Tạo giọng mới"]]) {
    await t.ev(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(was))});
      location.href = "/?n=${was}#v=speech"; 1`);
    await t.until(`location.search === "?n=${was}" && !!document.querySelector(".sx-app")`, 20_000);
    ok(await title(t, want), `#v=speech, lần trước ở “${was}”: ${want}`, await t.ev(NAME));
  }
});
ok(!H.errors.length, "trang không có lỗi script", H.errors);
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
