// Hãng gỡ model đang chọn: người dùng chỉ được báo một lần. Đang xem đoạn chat đó thì có dòng ghi dưới câu trả lời,
// không thêm thông báo nổi; đang ở đoạn chat hay trang khác thì thông báo nổi nói cả hai điều. Trang chat THẬT
// (tests/lib/homepage.mjs), máy chủ do bài kiểm đóng vai.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const H = await openHome({ name: "gone-once" });
const { S } = H;
const next = async (n) => {
  for (let i = 0; i < 150 && S.runs.length <= n; i++) await sleep(80);
  return S.runs[n];
};
const LINE = "Claude Cũ không còn được hãng cung cấp, nên Synchro đã trả lời bằng Claude Mới.";
const PICK = "Claude Cũ không còn dùng được nên Synchro đã chuyển sang Claude Mới";
const list = (...ms) => ({ ...S.models, default: `anthropic/${ms[0][0]}`,
  providers: [{ ...S.models.providers[0], models: ms.map(([id, name]) => ({ key: `anthropic/${id}`, id, name })) }] });
const NEWCHAT = 'document.querySelector(".side-brand")', PICKER = 'document.querySelector(".model-btn")';
const OLD = ["cu", "Claude Cũ"], NEW = ["moi", "Claude Mới"];
/** Ghi lại mọi thông báo nổi đã hiện, kể cả cái đã tắt hay bị cái sau thay. */
const spy = (t) => t.ev(`(() => { window.__said = []; const see = () => {
  for (const e of document.querySelectorAll(".toast")) { const x = e.textContent.trim();
    if (x && window.__said.at(-1) !== x) window.__said.push(x); } };
  new MutationObserver(see).observe(document.body, { childList: true, subtree: true, characterData: true }); see();
})()`);
const said = (t) => t.ev("window.__said");
const lines = (t) => t.ev("[...document.querySelectorAll('.msg-notice')].map((e) => e.textContent)");
try {
  S.models = list(OLD, NEW);
  const d = await H.device(), t = await d.tab();
  await t.load();
  await spy(t);

  // Đang xem đoạn chat: máy chủ vừa trả lời bằng model khác, danh sách model mới về ngay trong lúc đó.
  await t.send("Câu một");
  let r = await next(0);
  r.write("Trả lời một.");
  r.done({ switched: LINE, notice: LINE });
  await t.busy(false);
  await sleep(600);
  ok((await lines(t)).filter((x) => x.includes(LINE)).length === 1, "đang xem: có một dòng dưới câu trả lời",
    await lines(t));
  ok(!(await said(t)).length, "đang xem: không thêm thông báo nổi", await said(t));

  // Lượt xong trong khi người dùng ở đoạn chat mới: chỉ thông báo nổi mới tới được họ.
  await t.send("Câu hai");
  r = await next(1);
  await t.click(NEWCHAT);
  await sleep(300);
  r.write("Trả lời hai.");
  r.done({ switched: LINE, notice: LINE });
  const both = `window.__said.some((x) => x.includes("đã trả lời xong") && x.includes(${JSON.stringify(LINE)}))`;
  ok(await t.until(both, 8000), "ở chỗ khác: thông báo nổi nói đã xong và đã đổi model", await said(t));
  ok(!(await lines(t)).length, "ở chỗ khác: trang đang mở không có dòng đó", await lines(t));
  await d.close();

  // Danh sách model về giữa lượt, trước khi dòng dưới câu trả lời hiện.
  for (const away of [false, true]) {
    S.models = list(OLD, NEW);
    const d2 = await H.device(), u = await d2.tab();
    await u.load();
    await spy(u);
    const n = S.runs.length;
    await u.send("Câu ba");
    r = await next(n);
    S.models = { ...list(NEW), replaced: { "anthropic/cu": { to: "anthropic/moi", name: "Claude Cũ", why: "gone" } } };
    if (away) { await u.click(NEWCHAT); await sleep(300); }
    // Mở bộ chọn model: trang đọc lại danh sách.
    await u.click(PICKER);
    const has = `window.__said.some((x) => x.includes(${JSON.stringify(PICK)}))`;
    if (away) {
      ok(await u.until(has, 8000), "model đã chọn bị thay lúc ở chỗ khác: thông báo nổi", await said(u));
    } else {
      await sleep(1000);
      r.write("Trả lời ba.");
      r.done({ switched: LINE, notice: LINE });
      await u.busy(false);
      await sleep(600);
      ok((await lines(u)).some((x) => x.includes(LINE)) && !(await said(u)).length,
        "danh sách model về giữa lượt: vẫn chỉ có dòng dưới câu trả lời", { l: await lines(u), s: await said(u) });
    }
    ok(await u.until(`(${PICKER})?.innerText.includes("Claude Mới")`), "lựa chọn chuyển sang model mới",
      await u.ev(`(${PICKER})?.innerText`));
    await d2.close();
  }
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally { await H.close(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
