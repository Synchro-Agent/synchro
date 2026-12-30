// Thanh mức suy luận trong bảng chọn model của Levitate, kéo bằng con trỏ thật trên giao diện thật (cả không gian,
// tests/lib/levspace.mjs; ở đây không có Prism nên thanh là của Levitate): kéo tới cùng và kéo về, công tắc Tự động,
// đúng số mức của từng hãng, trần quản trị viên đặt, phím mũi tên, chạm ở 390 px, tải lại còn nguyên, và mức đã chọn
// nằm trong yêu cầu gửi máy chủ. Chạy tay: node tests/ui/levitate-effort.mjs   SHOTS=<thư mục>: giữ ảnh.
import { openSpace, sleep } from "../lib/levspace.mjs";

const one = (id, name, kind, key, label) => ({ id, name, kind, source: "api", models: [{ key, id: key.split("/")[1],
  name: label }] });
const OPUS = "anthropic/claude-opus-5-5", GEM = "google/gemini-3.5-pro", GROK = "xai/grok-5",
  DEEP = "deepseek/deepseek-v4",
  GPT = "openai/gpt-6";
const models = { providers: [one("anthropic", "Claude", "anthropic", OPUS, "Claude Opus 5.5"),
  one("openai", "ChatGPT", "openai", GPT, "GPT-6"), one("google", "Gemini", "google", GEM, "Gemini 3.5 Pro"),
  one("xai", "Grok", "xai", GROK, "Grok 5"), one("deepseek", "DeepSeek", "deepseek", DEEP, "DeepSeek V4")],
default: OPUS, allowed: ["*"], effort: { [GPT]: "high" }, replaced: {}, sharedApi: true };
const L = await openSpace({ port: 9650, name: "leveff", models, api: (a, u) => (u.pathname === "/api/agent"
  && a === "POST"
  ? new Response(`${JSON.stringify({ t: "run", node: null, running: true, count: 0 })}\n${JSON.stringify({ t: "text",
    text: "Xong.", s: 1 })}\n${JSON.stringify({ t: "end", s: 2 })}\n`, { headers: { "content-type": "application/x-ndjson" } })
  : undefined) });
const { t, ev, until, ok, click, tid, text, got } = L;
const bar = `${tid("cs-effort-own")}?.querySelector("input")`;
const value = () => text(tid("cs-effort-value"));
const auto = () => ev(`${tid("cs-effort-auto")}.getAttribute("aria-checked") === "true"`);
const show = async () => {
  if (!await ev(`!!${tid("model-selector-panel")}`)) await click(tid("model-selector-trigger"));
  if (!await until(`!!${bar}`)) throw new Error("không thấy thanh mức suy luận");
  await sleep(120);
};
const hide = () => t.key("Escape", "Escape", 27).then(() => sleep(150));
const pick = async (name) => {
  if (!await ev(`!!${tid("model-selector-panel")}`)) await click(tid("model-selector-trigger"));
  await until(`!!${tid("model-selector-panel")}`);
  await click(`[...document.querySelectorAll("[data-model-base]")].find((e) => e.dataset.modelBase === ${JSON.stringify(name)})`);
  await sleep(200); await show();
};
/** Kéo núm từ chỗ đang đứng tới phần f (0..1) của thanh, qua nhiều điểm như tay người. */
const drag = async (f, touch) => {
  const [x0, x1, y, at] = await ev(`(() => { const e = ${bar}, b = e.getBoundingClientRect(), w = 18;
    const p = (e.value - e.min) / (e.max - e.min || 1);
    return [b.left + w / 2, b.right - w / 2, b.top + b.height / 2, b.left + w / 2 + p * (b.width - w)]; })()`);
  const to = x0 + f * (x1 - x0), seen = [];
  const send = (type, x) => (touch ? t.P("Input.dispatchTouchEvent", { type: { down: "touchStart", move: "touchMove",
    up: "touchEnd" }[type], touchPoints: type === "up" ? [] : [{ x, y }] })
    : t.P("Input.dispatchMouseEvent", { type: { down: "mousePressed", move: "mouseMoved", up: "mouseReleased" }[type],
      x, y,
      button: "left", buttons: type === "up" ? 0 : 1, clickCount: 1 }));
  await send("down", at);
  for (let i = 1; i <= 12; i++) { await send("move", at + ((to - at) * i) / 12); await sleep(16);
    seen.push(await value()); }
  await send("up", to); await sleep(120);
  return [...new Set(seen)];
};

console.log("Kéo và Tự động");
await pick("Claude Opus 5.5");
ok(await auto() && /Tự động/.test(await value()), "mới dùng thì là Tự động", await value());
await t.shot("effort-auto");
{
  // Prism chưa nạp xong (máy chậm) hay không nạp được: bảng vẫn phải đục, chữ của trang không lẫn vào.
  await ev(`document.documentElement.removeAttribute("data-ag-cs-style")`);
  const bg = await ev(`getComputedStyle(${tid("model-selector-panel")}.closest(".cs-overlay")).backgroundColor`);
  ok(/^rgb\(/.test(bg), "không có Prism thì bảng chọn model vẫn có nền đục", bg);
  await t.shot("effort-khong-prism");
  await ev(`document.documentElement.setAttribute("data-ag-cs-style", "1")`);
  // Prism viết tên mức vào span.opacity-70 của nút chọn và vào SPAN đứng ngay sau tên model: lúc Tự động không để hai
  // chỗ đó, không thì người dùng đọc thấy Medium.
  const r = await ev(`(() => { const chip = ${tid("model-selector-trigger")}; return [chip.innerText.replace(/\\s+/g, " "),
    chip.querySelectorAll("span.opacity-70").length, [...document.querySelectorAll('[data-testid="model-selector-effort-group"]')]
      .filter((e) => e.nextElementSibling?.tagName === "SPAN").length]; })()`);
  ok(/Claude Opus 5\.5 Tự động/.test(r[0]) && !r[1] && !r[2], "nút chọn ghi Tự động, hàng model không ghi mức nào", r);
}
{
  const seen = await drag(1);
  ok(await value() === "Max" && !(await auto()), "kéo tới cùng là Max, Tự động tắt theo", [await value(), seen]);
  await t.shot("effort-max");
  const back = await drag(0);
  ok(await value() === "Low" && back.includes("Medium") && back.includes("Extra High"),
    "kéo về đầu, mức đổi theo tay trong lúc kéo",
    [await value(), back]);
  await drag(0.5);
  ok(await value() === "High", "thả ở giữa là High", await value());
  await click(tid("cs-effort-auto"));
  ok(await auto(), "bật lại Tự động");
  const p = await ev(`(() => { const e = ${bar}, b = e.getBoundingClientRect();
    return [b.left + 9 + (e.value - e.min) / (e.max - e.min) * (b.width - 18), b.top + b.height / 2]; })()`);
  await t.click(p[0], p[1]); await sleep(150);
  ok(!(await auto()) && await value() === "Medium", "đang Tự động mà chạm đúng núm là chọn mức đó", await value());
  await ev(`${bar}.focus()`); await t.key("ArrowRight", "ArrowRight", 39); await sleep(100);
  ok(await value() === "High" && await ev(`${bar}.getAttribute("aria-valuetext") === "High"`),
    "phím mũi tên đổi mức và trình đọc màn hình nghe được tên mức", await value());
}

console.log("Từng hãng và trần của quản trị viên");
for (const [name, n, last] of [["GPT-6", 3, "High"], ["Gemini 3.5 Pro", 3, "High"], ["Grok 5", 4, "Extra High"],
  ["DeepSeek V4", 3, "Max"], ["Claude Opus 5.5", 5, "Max"]]) {
  await pick(name);
  await drag(0); await drag(1);
  const got = await ev(`[${tid("cs-effort-own")}.querySelectorAll(".cs-eff-dots i").length, Number(${bar}.max) + 1]`);
  ok(got.join() === `${n},${n}` && await value() === last, `${name}: ${n} mức, cao nhất ${last}`, [got, await value()]);
}

console.log("Lưu và gửi");
{
  await drag(0.5); await hide(); await L.reload(); await show();
  ok(await value() === "High" && !(await auto()), "tải lại còn nguyên", await value());
  await hide();
  await click(tid("cs-editor")); await t.type("Sửa lỗi"); await t.key("Enter", "Enter", 13);
  const sent = () => got.filter((x) => x.url === "/api/agent" && x.method === "POST").map((x) => x.body);
  for (let i = 0; i < 60 && !sent().length; i++) await sleep(100);
  ok(sent()[0]?.effort === "high" && sent()[0].model === OPUS, "yêu cầu mang mức đã chọn", [sent()[0]?.effort,
    sent()[0]?.model]);
  await until(`!${tid("input-cancel-button")}`);
  await show(); await click(tid("cs-effort-auto")); await hide();
  await click(tid("cs-editor")); await t.type("Tiếp"); await t.key("Enter", "Enter", 13);
  for (let i = 0; i < 60 && sent().length < 2; i++) await sleep(100);
  ok(sent()[1]?.effort === "auto", "bật Tự động thì để Synchro chọn", sent()[1]?.effort);
  await until(`!${tid("input-cancel-button")}`);
}

console.log("Chạm ở 390 px");
{
  await t.size(390, 844, true); await t.P("Emulation.setTouchEmulationEnabled", { enabled: true }); await sleep(250);
  await show();
  const b = await ev(`(() => { const p = ${tid("model-selector-panel")}.getBoundingClientRect(), e = ${bar}.getBoundingClientRect();
    return [p.left, p.right, e.height, e.bottom <= innerHeight]; })()`);
  ok(b[0] >= 0 && b[1] <= 390 && b[2] >= 40 && b[3], "bảng vừa màn, thanh cao đủ cho ngón tay", b);
  await drag(1, true);
  ok(await value() === "Max", "kéo bằng ngón tay", await value());
  await t.shot("effort-phone"); await L.theme("dark"); await sleep(400);
  await t.shot("effort-phone-dark");
}
const errs = t.logs.filter((x) => /TypeError|ReferenceError|Minified React/.test(x));
ok(!errs.length, "không có lỗi trong trang", errs);
await L.end();
