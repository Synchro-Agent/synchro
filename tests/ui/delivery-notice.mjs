// Lượt "xong" mà thiếu tệp hay artifact viết dở: lời báo dưới câu trả lời, thẻ artifact không quay mãi, tải lại trang
// vẫn còn, và model của lượt sau cũng được cho biết. Trang chat THẬT (tests/lib/homepage.mjs), máy chủ do bài kiểm đóng
// vai.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const H = await openHome({ name: "delivery" });
const { S } = H;
const next = async (n) => {
  for (let i = 0; i < 100 && S.runs.length <= n; i++) await sleep(80);
  return S.runs[n];
};
const HALF = '<artifact identifier="bao-cao" type="text/html" title="Báo cáo quý"><!doctype html><html><body><h1>Báo';
const MISS = "Model nói đã có bao-cao.docx nhưng Synchro không nhận được tệp đó.";
try {
  const d = await H.device(), t = await d.tab();
  await t.load();
  await t.send("Làm báo cáo Word");
  let r = await next(0);
  r.write("Mình đã tạo bao-cao.docx.");
  await sleep(200);
  r.done({ gap: { files: ["bao-cao.docx"] } });
  await t.busy(false);
  ok((await t.text()).includes(MISS), "nói rõ tệp nào không có", await t.text());
  await t.shot("thieu-tep");
  await t.reload();
  await sleep(800);
  ok((await t.text()).includes(MISS), "tải lại trang vẫn còn lời báo", await t.text());

  await t.send("Tạo lại tệp");
  r = await next(1);
  ok(JSON.stringify(r.body.messages).includes("không nhận được tệp đó"), "lượt sau: model biết tệp chưa có",
    r.body.messages);
  r.write(HALF);
  await sleep(400);
  const spin = () => t.ev("document.querySelectorAll('.art-card .art-spin').length");
  ok(await spin() === 1, "đang viết: thẻ artifact có vòng quay", await spin());
  // Trang mở lại giữa lượt cũng phải nhận được lời báo khi lượt xong.
  await t.reload();
  await t.busy();
  r.done({ gap: { art: "Báo cáo quý" } });
  await t.busy(false);
  await sleep(400);
  const text = await t.text();
  ok(text.includes("“Báo cáo quý” chưa viết xong. Nhắn “làm nốt” để model hoàn thành."),
    "nói artifact chưa xong", text);
  ok(await spin() === 0 && text.includes("Chưa viết xong") && !text.includes("Đang tạo…"),
    "đã xong lượt: thẻ ghi chưa viết xong, không quay mãi", { spin: await spin(), text });
  await t.shot("artifact-do");
  await d.close();
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally { await H.close(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
