// Trang Artifacts trên app thật: ba thẻ Tất cả / Của bạn / Ứng dụng (không còn thẻ không bao giờ có gì), thẻ Ứng dụng
// mở đúng danh sách ứng dụng, artifact mở ra phóng được toàn màn hình, Esc thu nhỏ trước rồi mới đóng.
// Cần npm run dev:mock.
// Chạy tay: BASE=http://localhost:3200 node tests/ui/gallery-live.mjs
import { login, openChrome, sleep } from "../lib/cdp.mjs";

const B = process.env.BASE ?? "http://localhost:3200";
let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const { cookie } = await login(B);
const H = { "content-type": "application/json", origin: B, cookie };
const id = Date.now(),
  title = `Ghi chú thử ${id}`;
const open = `<artifact identifier="gl-${id}" type="text/markdown" title="${title}">`;
const text = `Đây.\n${open}\n# ${title}\n\nNội dung.\n</artifact>\nXong.`;
const msgs = [
  { role: "user", text: "viết", time: id, done: true },
  { role: "ai", text, time: id + 1, done: true, seq: 1, parts: [] },
];
const put = await fetch(B + "/api/chats", {
  method: "PUT",
  headers: H,
  body: JSON.stringify({
    items: [{ kind: "chat", id: String(id), upd: id, data: JSON.stringify({ id, title, msgs }) }],
  }),
});
ok(put.ok, "tạo đoạn chat có artifact", put.status);
const t = await openChrome({
  base: B,
  port: Number(process.env.CDP_PORT ?? 9357),
  name: "gallery-live",
  shots: process.env.SHOTS,
});
const click = (sel, txt) =>
  t.ev(`(() => {
  const e = [...document.querySelectorAll(${JSON.stringify(sel)})]
    .find((x) => x.textContent.trim().startsWith(${JSON.stringify(txt)}));
  e?.click(); return !!e;
})()`);
try {
  const [n, v] = cookie.split("=");
  await t.P("Network.setCookie", { name: n, value: v, url: B });
  await t.size(1440, 900);
  // Mở đoạn chat một lần để artifact được ghi vào kho, rồi sang trang Artifacts.
  await t.P("Page.navigate", { url: `${B}/#c=${id}` });
  ok(await t.until(`!!document.querySelector(".ai-msg")`, 60000), "mở đoạn chat");
  await sleep(2500);
  await t.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Artifacts")`, 20000);
  ok(await click("button", "Artifacts"), "mở trang Artifacts");
  await t.until(`!!document.querySelector(".ds-seg [role=tab]")`, 20000);
  const tabs = await t.ev(
    `[...document.querySelectorAll(".ds-art .ds-seg [role=tab]")].map((b) => b.textContent.trim())`,
  );
  ok(tabs.join("|") === "Tất cả|Của bạn|Ứng dụng", "ba thẻ, không còn Được chia sẻ", tabs);
  for (const name of ["Tất cả", "Của bạn"]) {
    await click(".ds-art .ds-seg [role=tab]", name);
    const there = await t.until(
      `[...document.querySelectorAll(".art-tile-open")]
      .some((b) => b.textContent === ${JSON.stringify(title)})`,
      20000,
    );
    ok(there, `${name}: có artifact vừa tạo`);
  }
  await click(".ds-art .ds-seg [role=tab]", "Ứng dụng");
  await sleep(1500);
  const apps = await t.ev(`!document.querySelector(".art-tile-open")
    && document.querySelector(".ds-seg [role=tab][aria-selected=true]").textContent.trim() === "Ứng dụng"`);
  ok(apps, "Ứng dụng: danh sách ứng dụng, không phải danh sách artifact");
  await t.shot("gallery-apps");
  await click(".ds-art .ds-seg [role=tab]", "Tất cả");
  await t.until(`!!document.querySelector(".art-tile-open")`, 20000);
  await click(".art-tile-open", title);
  await t.until(`!!document.querySelector(".art-modal .art-panel")`, 20000);
  await sleep(500);
  const box = () =>
    t.ev(`(() => {
    const r = document.querySelector(".art-modal .art-panel")?.getBoundingClientRect();
    return r ? [r.left, r.top, r.width, r.height].map(Math.round).join() : "";
  })()`);
  const before = await box();
  await t.ev(`document.querySelector(".art-modal [aria-label='Toàn màn hình']").click(); 1`);
  await sleep(400);
  ok((await box()) === "0,0,1440,900", "Toàn màn hình phủ cả màn", { before, full: await box() });
  await t.shot("gallery-full");
  await t.key("Escape", "Escape", 27);
  await sleep(400);
  ok((await box()) === before, "Esc lần đầu: thu nhỏ, hộp còn mở", { before, now: await box() });
  await t.key("Escape", "Escape", 27);
  ok(await t.until(`!document.querySelector(".art-modal")`, 3000), "Esc lần hai: đóng hộp");
} catch (e) {
  ok(false, "lỗi khi chạy kiểm thử", e.stack);
}
t.close();
// Dọn đoạn chat thử.
const gone = { items: [{ kind: "chat", id: String(id), upd: Date.now(), deleted: true }] };
await fetch(B + "/api/chats", { method: "PUT", headers: H, body: JSON.stringify(gone) }).catch((e) =>
  console.log("không dọn được đoạn chat thử:", e.message),
);
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
