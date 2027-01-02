// Khả năng của Synchro trong Levitate thật, có Prism: model hỏi lại giữa lượt rồi làm tiếp trong đúng lượt đó, chọn
// connector, skill, ghi chú Brain và dự án bằng nút +, các mục Synchro mở trên hội thoại, mức suy luận Tự động và thanh
// kéo. Cần dev:mock: SYNCHRO_URL=http://localhost:3600 node tests/ui/levitate-powers.mjs. Ảnh vào LEVITATE_SHOTS.
import { openLive, seq, sleep } from "../lib/levlive.mjs";

const L = await openLive({ name: "levitate-powers", user: "lvpower" });
const { u, t, ev, ok, must, tid, click, esc, go, rowBy, sid, ws, run, start } = L;
const text = (js) => ev(`${js}?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
const view = `document.querySelector("section.cs-place")`;
const card = tid("interaction-takeover-card"), chip = tid("model-selector-trigger");
const ask = async (s) => {
  await click(tid("cs-editor")); await t.type(s); await sleep(150); await t.key("Enter", "Enter", 13);
};
const done = () => must(`!${tid("input-cancel-button")}`, 90000, "lượt xong");
const theme = async (v) => {
  await ev(`localStorage.setItem("theme", "${v}");
    dispatchEvent(new StorageEvent("storage", { key: "theme" }))`);
  await sleep(900);
};
/** Độ tương phản thấp nhất của chữ nhìn thấy trong một phần của trang, với nền gần nhất có màu. */
const faint = (root) => ev(`(() => {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1);
    return [...cv.getImageData(0, 0, 1, 1).data]; };
  const lum = (c) => { const f = (v) => ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const out = [];
  for (const e of ${root}.querySelectorAll("*")) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !e.offsetParent) continue;
    let p = e, bg = [255, 255, 255, 0], op = 1;
    for (let q = e; q; q = q.parentElement) op *= Number(getComputedStyle(q).opacity);
    if (op < .95 || e.closest(":disabled,[aria-disabled=true]")) continue;
    while (p && bg[3] < 230) { bg = rgb(getComputedStyle(p).backgroundColor); p = p.parentElement; }
    const a = lum(rgb(getComputedStyle(e).color)), b = lum(bg);
    const r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (bg[3] >= 230 && r < 3) out.push([e.innerText.slice(0, 30), Math.round(r * 10) / 10]);
  }
  return out.slice(0, 6); })()`);

await run(async () => {
  await start();
  await must(`document.documentElement.getAttribute("data-ag-cs-style") === "1"`, 60000, "Prism vẽ xong");

  console.log("Mức suy luận");
  await sleep(1500);
  let c = await text(chip);
  ok(/Tự động$/.test(c) && !/Medium|High|Low/.test(c), "đang Tự động thì nút chọn không ghi mức nào khác", c);
  await click(chip); await sleep(700);
  const rows = await text(tid("model-selector-panel"));
  ok(!/Claude[^•]*?(Medium|High|Low)\b/.test(rows.split("Mức suy luận")[0]), "hàng model cũng không", rows.slice(0,
    300));
  await t.shot("suy-luan-auto");
  const track = `(${tid("model-selector-panel")}.querySelector("input[type=range]")
    ?? ${tid("model-selector-panel")}.querySelector("[role=slider]"))`;
  const box = await ev(`(() => { const r = ${track}?.getBoundingClientRect();
    return r && [r.x, r.y + r.height / 2, r.width]; })()`);
  ok(!!box, "có thanh kéo", box);
  if (box) {
    const m = (type, x) => t.P("Input.dispatchMouseEvent", { type, x, y: box[1], button: "left", clickCount: 1,
      buttons: 1 });
    await m("mousePressed", box[0] + box[2] / 2);
    for (let i = 1; i <= 8; i++) await m("mouseMoved", box[0] + box[2] * (.5 + i / 16));
    await m("mouseReleased", box[0] + box[2]); await sleep(600);
    c = await text(chip);
    ok(!/Tự động/.test(c) && /(High|Max|XHigh|Extra High)$/.test(c),
      "kéo tới cùng: nút chọn ghi mức cao nhất của hãng", c);
    await t.shot("suy-luan-keo");
    await click(tid("cs-effort-auto")); await sleep(500);
    ok(/Tự động$/.test(await text(chip)), "bật lại Tự động", await text(chip));
  }
  await esc();

  console.log("Model hỏi giữa lượt");
  await ask(seq(["ask_user", { questions: [
    { q: "Lưu dữ liệu ở đâu?", note: "Đổi về sau sẽ tốn công.", options: [{ label: "SQLite", note: "Gọn, một tệp" },
      { label: "Postgres", note: "Nhiều người dùng cùng lúc" }] },
    { q: "Trang nào làm trước?", multi: true, options: [{ label: "Đặt bàn" }, { label: "Thực đơn" },
      { label: "Liên hệ" }] },
  ] }], ["write_file", { path: "chon.txt", content: "đã hỏi" }]));
  await must(`!!${card}`, 30000, "thẻ câu hỏi"); await sleep(900);
  ok(/Lưu dữ liệu ở đâu\?/.test(await text(card)) && /1\/2/.test(await text(card)), "thẻ câu hỏi hiện giữa lượt",
    await text(card));
  const id = await sid();
  ok(await text(tid("cs-row-note")) === "Cần bạn", "hàng phiên nói Cần bạn", await text(tid("cs-row-note")));
  for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
    await t.size(w, h, w < 500); await sleep(500);
    ok(await ev(`(() => { const r = ${card}.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth + 1; })()`),
      `thẻ vừa màn ${w}`);
    await t.shot(`hoi-${w}`);
  }
  await t.size(1440, 900); await theme("dark"); await t.shot("hoi-dark");
  ok(!(await faint(card)).length, "chữ trong thẻ đọc rõ ở nền tối", await faint(card));
  await theme("light");
  ok(!(await faint(card)).length, "và ở nền sáng", await faint(card));
  // Tải lại giữa lúc chờ: thẻ còn đó vì lượt chờ ở máy chủ.
  await L.reload(); await must(`!!${card}`, 20000, "thẻ sau khi tải lại");
  ok(true, "tải lại trang thì câu hỏi còn đó");
  const opt = (n) => `[...document.querySelectorAll('[data-testid="ask-question-option"]')][${n}]`;
  await click(opt(1)); await click(opt(0)); await click(opt(2)); await click(tid("cs-question-send"));
  await must(`!!${tid("cs-question-done")}`, 15000, "thẻ còn một dòng");
  ok(/Postgres.*Đặt bàn, Liên hệ/.test(await text(tid("cs-question-done"))), "còn một dòng đúng lựa chọn",
    await text(tid("cs-question-done")));
  await done(); await sleep(600);
  const file = await ws("read", id, { path: "chon.txt" });
  ok(/đã hỏi/.test(JSON.stringify(file)), "lượt chạy tiếp sau câu trả lời: việc kế đã làm", file);
  ok(await ev(`document.querySelectorAll(".cs-turn").length`) === 1, "vẫn là một lượt");
  ok(!/ask_user(\.\.\.|…)/.test(await text(`document.querySelector(".cs-turn")`)),
    "câu hỏi không hiện thêm thành một bước lạ");
  await t.shot("hoi-xong");

  console.log("Nút + và các mục của Synchro");
  await u.api("PUT", "/api/chats", { items: [{ kind: "project", id: "701", upd: Date.now(),
    data: JSON.stringify({ id: 701, name: "Hải Âu", desc: "Nhà hàng", upd: Date.now(), pinned: true }) }] });
  await click(tid("cs-plus-button")); await t.shot("nut-cong");
  for (const [k, name] of [["conn", "Connector"], ["skill", "Skill"], ["note", "Brain"], ["project", "Dự án"]]) {
    if (!await ev(`!!${tid("context-menu-popup")}`)) await click(tid("cs-plus-button"));
    if (!await ev(`!!${tid("cs-plus-" + k)}`)) { ok(false, `nút + có ${name}`); continue; }
    await click(tid("cs-plus-" + k));
    await must(`!!${tid("context-menu-submenu-popup")}`, 8000, name); await sleep(900);
    ok(!/Chưa tải được/.test(await text(tid("context-menu-submenu-popup"))), `${name}: danh sách tải được`,
      await text(tid("context-menu-submenu-popup")));
    await t.shot(`nut-cong-${k}`);
    await click(`${tid("context-menu-submenu-popup")}.querySelector(".cs-pk-h button")`);
  }
  const rowOf = (name) => `[...document.querySelectorAll('[data-testid="cs-pick-row"]')]
    .find((e) => e.innerText.includes("${name}"))`;
  if (!await ev(`!!${tid("context-menu-popup")}`)) await click(tid("cs-plus-button"));
  await click(tid("cs-plus-note")); await must(`!!${tid("cs-pick-row")}`, 8000,
    "ghi chú"); await click(tid("cs-pick-row"));
  await click(`${tid("context-menu-submenu-popup")}.querySelector(".cs-pk-h button")`);
  await click(tid("cs-plus-project")); await must(`!!${rowOf("Hải Âu")}`, 8000, "dự án"); await click(rowOf("Hải Âu"));
  await sleep(500); await t.shot("chip");
  ok((await ev(`${tid("cs-picks")}.querySelectorAll(".cs-pick").length`)) === 1, "ghi chú thành chip trong ô soạn");
  await L.send("Chào bạn");
  ok(await ev(`!!${tid("cs-picks-sent")}`) && await ev(`document.querySelectorAll(".cs-turn").length`) === 2,
    "tin gửi đi giữ chip, lượt chạy xong");
  for (const k of ["connectors", "brain", "projects", "artifacts"]) {
    await click(tid("cs-place-" + k)); await must(`${view}?.dataset.place === "${k}"`, 15000, k);
    await sleep(1600);
    const root = view;
    ok((await ev(`${root}.innerText.length`)) > 20 && !(await ev(`${root}.scrollWidth > ${root}.clientWidth + 1`)),
      `${k}: mở được, không tràn ngang`);
    for (const th of ["light", "dark"]) {
      await theme(th); await t.shot(`muc-${k}-${th}`);
      ok(!(await faint(root)).length, `${k}: chữ đọc rõ (${th})`, await faint(root));
    }
    await theme("light");
    await esc();
    ok(await ev(`!${root}`) && /s=/.test(await ev("location.hash")), `${k}: Esc về đúng phiên`,
      await ev("location.hash"));
  }
  await go(`/code#s=${id}`);
  ok(await ev(`!!${rowBy("Làm theo")}`) && await ev(`!!${tid("cs-question-done")}`),
    "mở lại phiên: câu trả lời còn trong lượt");
});
