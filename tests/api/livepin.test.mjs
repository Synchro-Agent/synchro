// Phần đã làm xong ở lại trên màn hình suốt lượt (server/runs/live.ts pinLive): bộ slide viết xong rồi model gọi công
// cụ kiểm tra, trước đây bị xóa khỏi khung chat tới tận cuối lượt. Bài này dựng lại đúng chữ mà trình duyệt ghép được
// từ các mẩu, và chữ người mở lại trang nhận được.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const L = (await loadTs(["runs/live"]))["runs/live"];

let n = 0;
/** Một lượt giả và một trình duyệt đang theo dõi nó (ghép chữ như ui/llm.ts). */
function turn(kind = "chat") {
  const id = `r${++n}`;
  L.live.set(id, {
    store: "sqlite", s: 0, text: "", ctl: new AbortController(), conv: "c", uid: "u", inbox: [], kind,
  });
  const view = { s: 0, text: "" };
  L.watch(id, (m) => {
    if (!m.delta) return;
    if (m.delta.reset || m.delta.s !== view.s) view.text = "";
    view.s = m.delta.s;
    view.text += m.delta.t ?? "";
  });
  return { id, view, run: (f) => L.inRun(id, f), snap: () => L.liveText(id).text };
}
const count = (t, x) => t.split(x).length - 1;
const DECK = '<artifact identifier="d" type="html" title="Curie">\n<section class="slide">1</section>\n</artifact>';

console.log("1. Bộ slide viết xong rồi gọi công cụ");
{
  const t = turn();
  t.run(() => {
    for (const x of DECK.match(/[\s\S]{1,7}/g)) L.delta(x);
    ok(t.snap() === DECK && t.view.text === DECK, "đang viết: chữ như cũ");
    L.pinLive(DECK);
    ok(count(t.snap(), "<artifact") === 1, "vừa ghim, chưa sang bước mới: mở lại trang chỉ thấy một bản", t.snap());
    L.deltaStep();
  });
  ok(t.view.text.includes(DECK), "sang bước mới: bộ slide vẫn ở trên màn hình", t.view.text);
  ok(t.run(() => L.liveNow()) === "", "liveNow là chữ của riêng bước mới, không gồm phần ghim");
  t.run(() => { for (const x of ["<", "b", ">Đang kiểm</b>"]) L.delta(x); });
  ok(t.view.text === `${DECK}\n\n<b>Đang kiểm</b>`, "chữ mới nối sau bộ slide", t.view.text);
}
console.log("2. Mở lại trang giữa bước: chữ đầu bước không bị nuốt");
{
  const t = turn();
  t.run(() => { L.delta(DECK); L.pinLive(DECK); L.deltaStep(); L.delta("<"); });
  // "<" có trong phần ghim: bản chụp vẫn phải mang nó, vì các mẩu sau nối tiếp vào bản chụp.
  ok(t.snap() === `${DECK}\n\n<`, "ký tự trùng với phần ghim vẫn có trong bản chụp", t.snap().slice(-20));
  t.run(() => L.delta('artifact identifier="d" mode="patch">'));
  ok(t.snap() === t.view.text, "người mở lại trang và người theo dõi từ đầu thấy cùng một chữ", t.snap());
}
console.log("3. Bản sửa, đổi phần ghim, bỏ ghim");
{
  const t = turn(), patch = '<artifact identifier="d" mode="patch">\n<<<<\n1\n====\n2\n>>>>\n</artifact>';
  t.run(() => {
    L.delta(DECK); L.pinLive(DECK); L.deltaStep();
    L.delta(patch); L.pinLive(`${DECK}\n\n${patch}`); L.deltaStep(); L.delta("Xong.");
  });
  ok(count(t.view.text, 'mode="patch"') === 1 && count(t.view.text, "<artifact") === 2, "bản sửa có đúng một lần",
    t.view.text);
  ok(t.snap() === t.view.text, "bản chụp khớp");
  t.run(() => { L.pinLive(""); L.deltaStep(); });
  ok(t.view.text === "" && t.snap() === "", "bỏ ghim (đổi model làm lại từ đầu): màn hình trống như trước");
}
console.log("4. Lọc dòng ghi chú kiểu cũ giữa bước không làm mất phần ghim");
{
  const t = turn();
  t.run(() => { L.delta(DECK); L.pinLive(DECK); L.deltaStep(); });
  t.run(() => { for (const x of ["Đã áp dụng hướng dẫn của bạn: ", "“ngắn gọn”.\n\n", "Bộ slide xong."]) L.delta(x); });
  ok(t.view.text.startsWith(DECK) && t.view.text === t.snap(), "bộ slide còn nguyên sau khi lọc", t.view.text);
}
console.log("5. Báo khi artifact vừa đóng thẻ");
{
  const t = turn(), seen = [];
  t.run(() => {
    L.onArtDone((x) => seen.push(x));
    for (const x of `Mời xem.\n${DECK}\nHết.`) L.delta(x);
  });
  ok(seen.length === 1 && seen[0] === `Mời xem.\n${DECK}`, "gọi đúng một lần, ngay ở ký tự đóng thẻ", seen);
  t.run(() => { L.deltaStep(); L.delta(`${DECK}${DECK}`); });
  ok(seen.length === 3, "hai artifact trong một mẩu: gọi hai lần", seen.length);
  const bad = turn();
  bad.run(() => { L.onArtDone(() => { throw new Error("thử"); }); L.delta(DECK); });
  ok(bad.snap() === DECK, "việc chạy theo bị lỗi không làm hỏng chữ đang viết");
}
console.log("6. Báo khi model bắt đầu viết artifact");
{
  const t = turn();
  let opened = 0, at = "";
  t.run(() => {
    L.onArtOpen(() => { opened++; at = L.liveNow(); });
    for (const x of ["Để tôi dựng <b>bộ slide</b>. ", "<arti", "fact ident"]) L.delta(x);
  });
  ok(opened === 1 && at.endsWith("<artifact ident"), "thẻ mở bị cắt giữa hai mẩu: vẫn báo, ngay lúc đó", { opened, at });
  t.run(() => { L.delta(`ifier="d">1</artifact>`); L.deltaStep(); L.delta(DECK); });
  ok(opened === 1, "artifact sau trong cùng lượt không báo lại", opened);
}
console.log(`${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
