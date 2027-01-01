// Tin đang soạn dở (chữ, tệp) là bản nháp của đúng đoạn chat đó: đi đoạn chat khác, trang khác hay tải lại trang rồi
// quay về vẫn còn, kể cả lúc câu trả lời đang chạy; không lẫn sang đoạn chat khác; gửi, xóa đoạn chat, đăng xuất thì
// hết. Trang chat THẬT (tests/lib/homepage.mjs), máy chủ do bài kiểm đóng vai.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const s = JSON.stringify;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : s(x)).slice(0, 700));
};
const H = await openHome({ name: "chat-drafts" });
const { S } = H;
const next = async (n) => {
  for (let i = 0; i < 150 && S.runs.length <= n; i++) await sleep(80);
  return S.runs[n];
};
try {
  const d = await H.device(), t = await d.tab();
  const box = () => t.ev(`document.querySelector("textarea")?.value ?? null`);
  const cards = () => t.ev(`[...document.querySelectorAll(".composer .ft, .att-strip .ft")].map((e) => e.title)`);
  const shows = (text, names = []) => t.until(`document.querySelector("textarea")?.value === ${s(text)}
    && [...document.querySelectorAll(".composer .ft, .att-strip .ft")].map((e) => e.title).join() === ${s(names.join())}
    && !document.querySelector(".composer .ft-prog, .att-strip .ft-prog")`);
  const seen = async () => ({ box: await box(), cards: await cards() });
  const open = (title) => t.click(`[...document.querySelectorAll(".sidebar .chat-item, .sidebar .chat-wrap button")]
    .find((e) => e.textContent.trim() === ${s(title)})`);
  const fresh = () => t.click(`document.querySelector(".side-brand")`);
  const store = () => t.ev("JSON.stringify(Object.entries(sessionStorage))");
  await t.load();

  await t.send("Bếp");
  (await next(0)).write("Đang viết về bếp…");
  await t.busy();
  await t.type("Nhớ thêm phần lò nướng");
  await t.attach("bep.txt", "số đo bếp");
  ok(await shows("Nhớ thêm phần lò nướng", ["bep.txt"]), "đang chạy: soạn được chữ và tệp", await seen());

  await fresh();
  ok(await shows(""), "trang Mới: ô trống, không lẫn chữ hay tệp của Bếp", await seen());
  await t.type("Nháp ở trang Mới");
  await t.attach("bep.txt", "bản khác hẳn");
  await t.until("document.querySelectorAll('.composer .ft').length === 1");
  ok(!(await cards()).includes("bep.txt"), "tệp trùng tên với tệp của nháp khác nhận tên riêng", await cards());

  await open("Bếp");
  ok(await shows("Nhớ thêm phần lò nướng", ["bep.txt"]), "quay lại Bếp khi còn đang chạy: đủ chữ và tệp", await seen());
  await t.click(`[...document.querySelectorAll(".sidebar button, .sidebar a")]
    .find((e) => e.textContent.trim() === "Artifacts")`);
  await t.until(`!document.querySelector("textarea[aria-label^='Tin nhắn cho']")`);
  await open("Bếp");
  ok(await shows("Nhớ thêm phần lò nướng", ["bep.txt"]), "sang trang khác rồi về: còn nguyên", await seen());

  await t.reload();
  ok(await shows("Nhớ thêm phần lò nướng", ["bep.txt"]), "tải lại trang: còn nguyên", await seen());
  await fresh();
  await t.until(`document.querySelector("textarea")?.value === "Nháp ở trang Mới"`);
  ok(await box() === "Nháp ở trang Mới" && (await cards()).length === 1, "trang Mới giữ nháp riêng sau khi tải lại",
    await seen());

  // Gửi bản nháp của trang Mới thành đoạn chat khác: đúng nội dung tệp, và nháp đó hết.
  const other = (await cards())[0];
  await t.type("Vườn");
  await t.key("Enter", 13);
  let r = await next(1);
  const id2 = [...S.files].find(([, f]) => String(f.data) === "bản khác hẳn")?.[0];
  ok(id2 && s(r.body.messages).includes(`"type":"file_ref","id":"${id2}","name":"${other}"`), "gửi: tệp của nháp sau khi tải lại vẫn tới model",
    { other, body: r.body.messages });
  ok(await shows(""), "gửi xong: ô trống", await seen());
  r.write("Xong.");
  r.done();
  await t.busy(false);
  await fresh();
  ok(await shows(""), "trang Mới: nháp đã gửi không hiện lại", await seen());
  await t.reload();
  ok(await shows(""), "tải lại trang Mới: vẫn trống", await seen());

  // Gửi thêm vào việc đang chạy: nháp của Bếp hết, tải lại cũng không về.
  await open("Bếp");
  await shows("Nhớ thêm phần lò nướng", ["bep.txt"]);
  await t.busy();
  await t.key("Enter", 13);
  ok(await shows(""), "gửi thêm: ô trống", await seen());
  for (let i = 0; i < 60 && !S.runs[0].steers.length; i++) await sleep(80);
  ok(S.runs[0].steers[0] === "Nhớ thêm phần lò nướng" && S.runs[0].metas[0].files?.[0] === "bep.txt",
    "tin thêm tới lượt đang chạy, kèm tệp", S.runs[0].metas);
  await open("Vườn");
  await open("Bếp");
  ok(await shows(""), "quay lại: nháp đã gửi không hiện lại", await seen());

  // Bấm Dừng, gõ tiếp trước khi máy chủ trả tin thêm về: nối vào chữ đang gõ, không đè.
  let letGo = null;
  S.extra = async (q) => {
    if (q.method === "DELETE") await new Promise((go) => { letGo = go; });
    return false;
  };
  await t.stop();
  for (let i = 0; i < 60 && !letGo; i++) await sleep(80);
  await t.type("Chữ mới gõ");
  letGo?.();
  S.extra = null;
  ok(await t.until(`(document.querySelector("textarea")?.value ?? "").includes("Chữ mới gõ")
    && document.querySelector("textarea").value.includes("Nhớ thêm phần lò nướng")`),
    "bấm Dừng: tin thêm về ô soạn, chữ đang gõ còn nguyên", await seen());

  // Tệp chưa tải xong mà tải lại trang: nói rõ, không giả vờ còn.
  await fresh();
  S.holdUploads = true;
  await t.type("Chờ tệp");
  await t.attach("dang-tai.txt", "x");
  await t.until("!!document.querySelector('.ft-prog')");
  await sleep(200);
  await t.reload();
  ok(await t.until(`[...document.querySelectorAll(".toast")].some((e) => e.textContent.includes("dang-tai.txt"))`),
    "tệp chưa tải xong khi tải lại: báo tên tệp", await t.ev("document.querySelector('.toast')?.textContent ?? ''"));
  ok(await shows("Chờ tệp"), "chữ còn, thẻ tệp hỏng không ở lại", await seen());
  S.holdUploads = false;
  for (const u of S.uploads.splice(0)) u.go();

  // Đoạn chat ẩn danh: rời đi rồi quay lại vẫn còn, nhưng không ghi xuống trình duyệt.
  await t.type("");
  await t.click(`[...document.querySelectorAll("button")].find((b) => /ẩn danh/i.test(b.getAttribute("aria-label")
    ?? b.dataset.tip ?? ""))`);
  await t.type("Chuyện riêng");
  await sleep(200);
  ok(!(await store()).includes("Chuyện riêng"), "ẩn danh: chữ đang gõ không nằm trong sessionStorage", await store());
  await open("Vườn");
  await shows("");
  await fresh();
  ok(await shows("Chuyện riêng"), "ẩn danh: quay lại vẫn còn chữ", await seen());
  await t.type("");

  // Xóa đoạn chat, đăng xuất: nháp đi theo.
  await open("Vườn");
  await t.type("Nháp của vườn");
  await sleep(200);
  ok((await store()).includes("Nháp của vườn"), "nháp của Vườn được giữ", await store());
  await t.click(`[...document.querySelectorAll(".sidebar .chat-wrap")].find((e) => e.textContent.includes("Vườn"))
    ?.querySelector("button[aria-haspopup], .icon-btn")`);
  await t.click(`[...document.querySelectorAll(".menu-item")].find((b) => /^Xóa/.test(b.textContent.trim()))`);
  await t.click(`[...document.querySelectorAll(".overlay button")].find((b) => b.textContent.trim() === "Xóa")`);
  ok(await t.until(`!JSON.stringify(Object.entries(sessionStorage)).includes("Nháp của vườn")`),
    "xóa đoạn chat: nháp hết", await store());
  await fresh();
  await t.type("Nháp trước khi đăng xuất");
  await t.attach("rieng.txt", "riêng");
  await t.until("document.querySelectorAll('.composer .ft').length === 1");
  await sleep(300);
  await t.click(`document.querySelector("button.user")`);
  await t.click(`[...document.querySelectorAll(".usermenu .menu-item")]
    .find((b) => b.textContent.trim() === "Đăng xuất")`);
  // Giữ dữ liệu trên máy (bỏ dấu "Xóa dữ liệu trên thiết bị này"): chữ đang soạn vẫn không để lại cho người sau.
  await t.click(`document.querySelector(".overlay input[type=checkbox]")`);
  await t.click(`[...document.querySelectorAll(".overlay button")].find((b) => b.textContent.trim() === "Đăng xuất")`);
  ok(await t.until(`!/Nháp trước khi|rieng[.]txt/.test(JSON.stringify(Object.entries(sessionStorage)))
    && !document.querySelector("textarea")?.value && !document.querySelector(".composer .ft")`),
    "đăng xuất: chữ và tệp đang soạn không còn", { ...await seen(), store: await store() });
  await d.close();
  ok(!H.errors.length, "trang không có lỗi", H.errors);
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally { await H.close(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
