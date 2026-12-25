// Lượt lỗi, nút "Dùng model khác" trỏ tới model mạnh nhất của hãng: có một dòng nói model đó tốn hơn, đúng theo gói hay
// khóa API; model khác thì không có dòng nào. Trang chat THẬT (tests/lib/homepage.mjs), máy chủ do bài kiểm đóng vai.
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const H = await openHome({ name: "heavy-switch" });
const { S } = H;
const next = async (n) => {
  for (let i = 0; i < 150 && S.runs.length <= n; i++) await sleep(80);
  return S.runs[n];
};
const FABLE = { model: "sub-claude/fable", name: "Claude Fable", heavy: true };
const CASES = [
  ["gói", FABLE, "Claude Fable mạnh hơn nhưng dùng hết hạn mức của gói nhanh hơn."],
  ["khóa API", { ...FABLE, model: "anthropic/claude-fable-5-1" },
    "Claude Fable mạnh hơn nhưng mỗi lượt tốn nhiều tiền API hơn."],
  ["model không tốn hơn", { model: "sub-claude/sonnet", name: "Claude Sonnet" }, ""],
];
try {
  const d = await H.device(), t = await d.tab();
  await t.load();
  const note = () => t.ev(`document.querySelector(".msg-err .msg-err-n")?.textContent ?? ""`);
  for (const [what, switchTo, want] of CASES) {
    const n = S.runs.length;
    await t.send(`Việc khó, ${what}`);
    (await next(n)).done({ error: "Claude Opus đã hết hạn mức.", switchTo }, 429);
    await t.busy(false);
    const btn = await t.until(`!!${t.button(`Dùng model khác: ${switchTo.name}`)}`);
    ok(btn && await note() === want, what, { btn, note: await note() });
    await t.shot(`doi-model-${CASES.findIndex((c) => c[0] === what)}`);
  }
  // Điện thoại, tối, tiếng Anh.
  await t.P("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await t.P("Page.addScriptToEvaluateOnNewDocument", { source: `try {
    for (const k of Object.keys(localStorage)) if (/uilang$/.test(k)) localStorage.setItem(k, '"en"');
    localStorage.setItem("p:uilang", '"en"'); localStorage.setItem("theme", "dark") } catch {}` });
  await t.load();
  const n = S.runs.length;
  await t.send("Hard task");
  (await next(n)).done({ error: "Claude Opus đã hết hạn mức.", switchTo: FABLE }, 429);
  const EN = "Claude Fable is more capable, but uses up your plan's limits faster.";
  ok(await t.until(`document.querySelector(".msg-err .msg-err-n")?.textContent === ${JSON.stringify(EN)}`),
    "tiếng Anh, điện thoại", await note());
  ok(await t.ev(`(() => { const p = document.querySelector(".msg-err-n").getBoundingClientRect(),
    b = document.querySelector(".msg-err-a").getBoundingClientRect(), c = document.querySelector(".msg-err")
      .getBoundingClientRect(); return p.top >= b.bottom && p.right <= c.right && p.bottom <= c.bottom
      && document.documentElement.scrollWidth <= innerWidth; })()`), "dòng nằm trọn trong thẻ, dưới hàng nút");
  await t.shot("doi-model-dien-thoai");
  await d.close();
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
} finally { await H.close(); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
