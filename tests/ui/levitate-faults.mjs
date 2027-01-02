// Những chỗ Levitate từng nói một đằng làm một nẻo, đi lại đúng từng bước trên giao diện thật với dev:mock:
// - Khóa bí mật đã che: model viết nhãn vào tệp thì trang hỏi rồi điền khóa thật; tải lại trang, khóa mới có nhãn khác.
// - Chấp nhận một code block: tệp có thật trong workspace; tệp đã khác thì hỏi trước khi ghi đè.
// - Xóa phiên: khi mất mạng thì có mạng lại là xóa nốt; khi tắt đồng bộ thì lượt đang chạy dừng thật; bị xóa ở thiết bị
//   khác thì trang đang mở báo và không làm nó sống lại.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-faults.mjs   LEVITATE_SHOTS=<thư mục>: giữ ảnh.
import { openLive, seq, sleep } from "../lib/levlive.mjs";

const L = await openLive({ name: "levitate-faults", user: "lvfault" });
const { u, t, ev, ok, must, tid, click, editor, reload, rowBy, sid, ws, send } = L;
const read = async (id, path) => (await ws("read", id, { path })).j?.content;
/** Tệp trong workspace có đúng nội dung này sau một lúc. */
const becomes = async (id, path, want) => {
  for (let i = 0; i < 20; i++, await sleep(400)) if (await read(id, path) === want) return true;
  return false;
};
const toast = (s) =>
  `[...document.querySelectorAll(".cs-toast")].some((e) => e.innerText.includes(${JSON.stringify(s)}))`;
const fresh = async () => { await click(tid("new-conversation-button")); await sleep(300); };
const far = async (id) => (await u.api("GET", "/api/code/sessions?since=0")).j?.sessions?.find((x) => x.id === id);
const waitFar = async (id, want, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) if (want(await far(id))) return true;
  return false;
};
const drop = async (name) => {
  await t.P("Input.dispatchMouseEvent", { type: "mouseMoved", ...await ev(`(() => {
    const b = ${rowBy(name)}.getBoundingClientRect(); return { x: b.x + 40, y: b.y + 12 }; })()`) });
  await click(`${rowBy(name)}.querySelector('[data-testid="cs-row-menu-button"]')`, "menu của hàng");
  await click(tid("cs-row-delete"));
  await must(`${tid("cs-row-delete-ok")} && !${tid("cs-row-delete-ok")}.disabled`, 15000, "nút Xóa");
  await click(tid("cs-row-delete-ok"));
};
const offline = (on) => t.P("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1,
  uploadThroughput: -1 });

await L.run(async () => {
  await L.start();

  console.log("— Khóa đã che");
  const k1 = "sk-ant-api03-" + "Aa1".repeat(18), k2 = "sk-ant-api03-" + "Bb2".repeat(18);
  await send(seq(["write_file", { path: ".env", content: `KHOA=${k1}\n` }]));
  const a = await sid();
  ok(!(await read(a, ".env"))?.includes(k1), "model không nhận khóa thật", await read(a, ".env"));
  ok(await t.until(`!!${tid("cs-key-note")}`, 15000), "trang hỏi có điền khóa không");
  await t.shot("khoa");
  await click(`${tid("cs-key-note")}.querySelector("button")`, "Điền khóa");
  ok(await becomes(a, ".env", `KHOA=${k1}\n`), "đồng ý thì tệp có khóa thật", await read(a, ".env"));
  await reload();
  await send(seq(["write_file", { path: "hai.env", content: `KHOA=${k2}\n` }]));
  const tags = await ev(`[...document.querySelectorAll('[data-testid="user-message"]')].map((e) => e.innerText)`);
  const n = (await read(a, "hai.env"))?.match(/REDACTED_KEY_(\d+)/)?.[1];
  ok(Number(n) > 1, "tải lại trang rồi: khóa mới mang nhãn khác", await read(a, "hai.env"));
  ok(!tags[0]?.includes("Bb2"), "tin cũ không hiện khóa của tin mới", tags[0]);
  await click(`${tid("cs-key-note")}.querySelectorAll("button")[1]`, "Để trống");
  ok(await becomes(a, "hai.env", "KHOA=\n"), "để trống: không còn nhãn trong tệp", await read(a, "hai.env"));

  console.log("— Chấp nhận code block");
  await fresh();
  const F = "src/lib/greet.ts";
  await send(`Viết lời chào #khoi=${F}|export const chao = "một";`);
  await send(`Sửa lời chào #khoi=${F}|export const chao = "hai";`);
  const g = await sid();
  const last = `[...document.querySelectorAll(".cs-turn")].at(-1)`, tail = () => ev(`${last}.innerText.slice(-300)`);
  const yes = `${last}.querySelector('[data-testid="cb-accept"] .ok')`;
  const compare = () => click(`${last}.querySelector(".cb-pm").closest("button")`, "nút so sánh");
  await compare(); await click(yes);
  ok(await t.until(toast(`Đã ghi ${F}`), 10000), "báo đã ghi, kèm tên tệp", await tail());
  ok(await becomes(g, F, 'export const chao = "hai";\n'), "tệp có thật trong workspace", await read(g, F));
  const mine = "// tôi tự sửa\n";
  await ws("write", g, { path: F, content: mine, base: (await ws("read", g, { path: F })).j?.hash });
  await send(`Sửa lần nữa #khoi=${F}|export const chao = "ba";`);
  await compare(); await click(yes);
  ok(await t.until(`/khác bản vừa so sánh/.test(${last}.innerText)`, 10000), "tệp đã khác: hỏi trước", await tail());
  ok(await read(g, F) === mine, "chưa trả lời thì chưa ghi đè", await read(g, F));
  await t.shot("chap-nhan");
  await click(yes);
  ok(await becomes(g, F, 'export const chao = "ba";\n'), "Ghi đè thì mới ghi", await read(g, F));

  console.log("— Xóa lúc mất mạng");
  ok(await waitFar(g, (x) => x && !x.deleted), "phiên đã ở máy chủ");
  await offline(true);
  await drop("Viết lời chào");
  ok(await t.until(`!${rowBy("Viết lời chào")}`, 5000), "hàng biến mất");
  ok(await t.until(toast("Máy chủ chưa nhận được"), 8000), "nói rõ máy chủ chưa nhận được");
  await t.shot("xoa-mat-mang");
  await offline(false); await ev(`window.dispatchEvent(new Event("online"))`);
  ok(await waitFar(g, (x) => !x || x.deleted), "có mạng lại: máy chủ xóa nốt");
  await reload();
  ok(!await ev(`!!${rowBy("Viết lời chào")}`), "tải lại không hiện trở lại");

  console.log("— Bị xóa ở thiết bị khác");
  await fresh(); await send("Phiên hai máy cùng mở");
  const h = await sid();
  ok(await waitFar(h, (x) => x && !x.deleted), "phiên đã ở máy chủ");
  await u.api("DELETE", `/api/code/sessions?id=${h}`);
  ok(await t.until(`!${rowBy("Phiên hai máy")} && !/s=${h}/.test(location.hash)`, 30000), "trang đang mở rời phiên đó");
  ok(await ev(toast("đã bị xóa ở nơi khác")), "và nói lý do");
  await sleep(2500);
  ok(!!(await far(h))?.deleted, "không lưu nào làm nó sống lại", await far(h));

  console.log("— Tắt đồng bộ, xóa lúc đang chạy");
  await u.api("PATCH", "/api/code/prefs", { sync: false });
  await reload(); await fresh();
  await click(tid("cs-editor"));
  await t.type("Việc hai bước. " + seq(["bash", { command: "sleep 8" }],
    ["write_file", { path: "buoc-hai.txt", content: "x" }]));
  await t.key("Enter", "Enter", 13);
  await must(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy"); await sleep(1500);
  const o = await sid();
  await drop("Việc hai bước");
  await sleep(12000);
  ok((await ws("read", o, { path: "buoc-hai.txt" })).s !== 200, "agent dừng thật: bước sau không chạy",
    (await ws("read", o, { path: "buoc-hai.txt" })).j);
  ok(await editor() === "", "ô soạn về màn phiên mới, trống");
});
