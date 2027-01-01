// Thẻ tệp của các tin đang soạn dở khi có chuyện xen vào: hai nơi soạn cùng giữ một tệp, tải lỗi rồi thử lại, tệp bị từ
// chối, trang không có ô soạn, trang dự án khi bật ẩn danh. Trang chat THẬT (tests/lib/homepage.mjs), máy chủ do bài
// kiểm đóng vai.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const s = JSON.stringify;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : s(x)).slice(0, 700));
};
const H = await openHome({ name: "chat-draft-files" });
const { S } = H;
const next = async (n) => {
  for (let i = 0; i < 150 && S.runs.length <= n; i++) await sleep(80);
  return S.runs[n];
};
try {
  const d = await H.device(), t = await d.tab();
  const FT = ".composer .ft, .att-strip .ft";
  const seen = () => t.ev(`({ thẻ: [...document.querySelectorAll(${s(FT)})].map((e) => e.title),
    tên: [...document.querySelectorAll(".ft-name")].map((e) => e.textContent),
    lỗi: [...document.querySelectorAll(".ft-err-msg")].map((e) => e.textContent),
    báo: [...document.querySelectorAll(".toast")].map((e) => e.textContent) })`);
  const cards = (...names) => t.until(`[...document.querySelectorAll(${s(FT)})].map((e) => e.title).join()
    === ${s(names.join())}`);
  const loaded = () => t.until("!!document.querySelector('.ft') && !document.querySelector('.ft-prog, .ft-err-msg')");
  const side = (title) => t.click(`[...document.querySelectorAll(".sidebar button, .sidebar a")]
    .find((e) => e.textContent.trim() === ${s(title)})`);
  const fresh = async () => { await t.click(`document.querySelector(".side-brand")`); await sleep(150); };
  const store = () => t.ev("JSON.stringify(Object.entries(sessionStorage))");
  // Cùng tên, cùng cỡ, cùng lần sửa cuối: trang coi là đúng một tệp.
  const drop = (name) => t.ev(`(() => { const d = new DataTransfer();
    d.items.add(new File(["nội dung"], ${s(name)}, { type: "text/plain", lastModified: 1 }));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: d, bubbles: true, cancelable: true })); })()`);
  const chat = async (title) => {
    const n = S.runs.length;
    await fresh();
    await t.send(title);
    const r = await next(n);
    r.write("Xong.");
    r.done();
    await t.busy(false);
  };
  await t.load();
  await chat("Alpha");
  await chat("Beta");

  console.log("1. Hai nơi soạn cùng giữ một tệp đang tải lên");
  await side("Alpha");
  S.holdUploads = true;
  await drop("chung.txt");
  await cards("chung.txt");
  await fresh();
  await drop("chung.txt");
  ok(await cards("chung.txt") && S.uploads.length === 1, "trang Mới nhận lại đúng thẻ đó, không tải lần hai",
    { ...await seen(), n: S.uploads.length });
  await t.click("document.querySelector('.ft-x')");
  ok(await cards(), "bỏ thẻ ở trang Mới", await seen());
  await side("Alpha");
  for (const u of S.uploads.splice(0)) u.go();
  S.holdUploads = false;
  ok(await cards("chung.txt") && await loaded(), "Alpha: tệp vẫn tải xong", await seen());
  let n = S.runs.length;
  await t.send("Gửi tệp chung");
  let r = await next(n);
  ok(/"type":"file_ref","id":"f\d+","name":"chung\.txt"/.test(s(r.body.messages)) && !r.body.rejected?.length,
    "gửi từ Alpha: tệp tới model", { m: r.body.messages, x: r.body.rejected });
  r.done();
  await t.busy(false);

  // Tin đã gửi còn chờ tệp tải lên: bỏ cùng tệp đó ở nơi khác cũng không được làm hỏng nó.
  S.holdUploads = true;
  await drop("sau.txt");
  await cards("sau.txt");
  n = S.runs.length;
  await t.send("Gửi khi đang tải");
  await fresh();
  await drop("sau.txt");
  await cards("sau.txt");
  await t.click("document.querySelector('.ft-x')");
  for (const u of S.uploads.splice(0)) u.go();
  S.holdUploads = false;
  r = await next(n);
  ok(r && /"type":"file_ref","id":"f\d+","name":"sau\.txt"/.test(s(r.body.messages)),
    "tin đã gửi còn chờ tệp: tệp vẫn tới model",
    r?.body);
  r?.done();

  console.log("2. Tải lỗi, bị từ chối");
  await side("Alpha");
  await t.busy(false);
  let no = { status: 500, error: "Máy chủ đang bận" };
  S.extra = async (q, w, u) => {
    if (u.pathname !== "/api/files" || q.method !== "POST" || !no) return false;
    w.writeHead(no.status, { "content-type": "application/json" });
    w.end(s({ error: no.error }));
    return true;
  };
  await t.attach("lai.txt", "lần hai mới được");
  await t.until("!!document.querySelector('.ft-retry')");
  no = null;
  await t.click("document.querySelector('.ft-retry')");
  await loaded();
  await t.reload();
  ok(await cards("lai.txt") && await loaded() && !(await seen()).báo.length,
    "thử lại được rồi tải lại trang: thẻ còn, không báo mất", { ...await seen(), store: await store() });
  await t.click("document.querySelector('.ft-x')");
  const card = () => t.ev(`document.querySelector(".composer .ft")?.textContent ?? ""`);
  await drop("hai.txt");
  await cards("hai.txt");
  await loaded();
  await t.until(`/1 dòng/.test(document.querySelector(".composer .ft")?.textContent)`);
  const was = await card();
  await t.reload();
  ok(await cards("hai.txt") && await loaded() && await card() === was, "tải lại trang: thẻ còn đủ số dòng",
    { was, now: await card() });
  await drop("hai.txt");
  await sleep(500);
  ok(await cards("hai.txt") && !(await seen()).báo.some((e) => e.includes("khác nội dung")),
    "kéo lại đúng tệp đó: vẫn một thẻ, không báo khác nội dung", await seen());
  await t.click("document.querySelector('.ft-x')");
  no = { status: 415, error: "Chưa hỗ trợ loại tệp này" };
  await t.attach("la.xyz", "??");
  await t.until("!!document.querySelector('.ft-err-msg')");
  await t.reload();
  let x = await seen();
  // Thẻ lỗi mang lý do ở title, tên tệp nằm trong thẻ.
  ok(x.thẻ.length === 1 && x.tên.at(-1) === "la.xyz" && x.lỗi[0] === no.error && !x.báo.length,
    "tệp bị từ chối: tải lại trang vẫn nói đúng lý do, không nói là chưa tải xong", x);
  no = null;
  S.extra = null;
  await t.attach("la.xyz", "giờ thì được");
  ok(await loaded() && await cards("la.xyz"), "đính kèm lại: thế chỗ thẻ lỗi, không thành tệp thứ hai", await seen());
  await t.click("document.querySelector('.ft-x')");

  console.log("3. Thả tệp ở trang không có ô soạn");
  await side("Beta");
  await side("Artifacts");
  await t.until("!document.querySelector('.composer')");
  await drop("tha.txt");
  await sleep(300);
  await side("Beta");
  ok(await cards("tha.txt"), "tệp nằm ở đoạn chat vừa mở trước đó", await seen());
  await fresh();
  ok(await cards(), "trang Mới không có tệp đó", await seen());

  console.log("4. Ẩn danh");
  await t.ev(`fetch("/api/chats", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ items: [{ kind: "project", id: "77", upd: Date.now(),
      data: JSON.stringify({ id: 77, name: "Dự án mật", desc: "", upd: Date.now(), pinned: true }) }] }) })
    .then((r) => r.status)`);
  await t.reload();
  await fresh();
  const ghost = () => t.click(`[...document.querySelectorAll("button")].find((b) => /ẩn danh/i.test(
    b.getAttribute("aria-label") ?? b.dataset.tip ?? ""))`);
  await ghost();
  const PROJ = `[...document.querySelectorAll(".sidebar button, .sidebar a")]
    .find((e) => e.textContent.trim() === "Dự án mật")`;
  ok(await t.until(`!!(${PROJ})`), "có dự án để mở", await t.ev("document.querySelector('.sidebar').innerText"));
  await t.click(PROJ);
  await t.until("!!document.querySelector('.composer')");
  await t.attach("mat-rieng.txt", "riêng tư");
  await cards("mat-rieng.txt");
  await loaded();
  await sleep(200);
  ok(!(await store()).includes("mat-rieng"), "trang dự án: tên tệp không ghi xuống trình duyệt", await store());

  // Đoạn chat ẩn danh đã đóng thì tệp đang soạn trong đó cũng không được ghi xuống ở lần ghi sau.
  // "Đoạn chat mới" đưa về chế độ thường, nên bật ẩn danh lại cho đoạn chat này.
  await fresh();
  await ghost();
  n = S.runs.length;
  await t.send("Chuyện kín");
  r = await next(n);
  r.write("Vâng.");
  r.done();
  await t.busy(false);
  await t.attach("kin.txt", "kín");
  await cards("kin.txt");
  await loaded();
  ok(await t.ev(`!/^#c=/.test(location.hash) && !document.querySelector(".sidebar")?.innerText.includes("Chuyện kín")`),
    "đang ở đoạn chat ẩn danh: không có địa chỉ, không có ở thanh bên");
  await fresh();
  await t.attach("thuong.txt", "bình thường");
  await loaded();
  await sleep(200);
  x = await store();
  ok(x.includes("thuong.txt") && !x.includes("kin.txt"), "đoạn chat ẩn danh đã đóng: không để lại tên tệp", x);
  await d.close();
  ok(!H.errors.length, "trang không có lỗi", H.errors);
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally { await H.close(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
