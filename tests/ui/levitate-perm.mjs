// Quyền chạy lệnh ở Levitate (/code) là của người đang ngồi trước máy: bản phiên do máy chủ gửi về (thiết bị khác vừa
// lưu, lời hỏi định kỳ đang bay) không được đổi "Hỏi trước" người dùng vừa chọn về "Tự động", và lượt kế phải được gửi
// đúng quyền đang thấy trên màn hình. Chrome ẩn trên npm run dev:mock.
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-perm.mjs
import os from "node:os";
import { openChrome, sleep, waitFor } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.SYNCHRO_URL ?? process.env.BASE ?? "http://localhost:3200";
const SHOTS = process.env.LEVITATE_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-perm`;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const u = await tempUser(B, "lvperm", { fullPerms: true, verified: true });
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9764), name: "levitate-perm",
  shots: SHOTS });
const tid = (id) => `document.querySelector('[data-testid="${id}"]')`;
const must = async (expr, ms, what) => { if (!(await t.until(expr, ms))) throw new Error("chờ mãi: " + what); };
const click = async (id) => {
  await must(`!!${tid(id)}`, 15000, id);
  const [x, y] = await t.ev(`(() => { const b = ${tid(id)}.getBoundingClientRect();
    return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await t.click(x, y); await sleep(400);
};
const label = () => t.ev(`${tid("permissions-selector-trigger")}?.getAttribute("aria-label") ?? ""`);
const send = async (text) => {
  await click("cs-editor"); await t.type(text); await sleep(300); await t.key("Enter", "Enter", 13);
};
const turns = [];
t.on("Network.requestWillBeSent", (p) => {
  if (new URL(p.request.url).pathname === "/api/agent" && p.request.method === "POST")
    turns.push(JSON.parse(p.request.postData ?? "{}").perm?.mode);
});
// Giữ một câu trả lời của máy chủ lại trên đường về, để người dùng kịp bấm trong lúc nó đang bay.
let want = null, held = null;
t.on("Fetch.requestPaused", (p) => {
  if (want && p.request.method === want && (want === "PUT" || /[?&]id=/.test(p.request.url))) {
    want = null; held = p.requestId; return;
  }
  void t.P("Fetch.continueRequest", { requestId: p.requestId }).catch((e) => console.log("  (fetch)", e.message));
});
const release = async () => { await t.P("Fetch.continueRequest", { requestId: held }); held = null; };

try {
  await t.P("Network.enable");
  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: B + "/code" });
  await must(`!!${tid("cs-editor")}`, 120000, "trang /code");
  await sleep(4000);
  await click("permissions-selector-trigger");
  await click("permissions-preset-option-ask");
  const ask = await label();
  await click("permissions-selector-trigger");
  // Menu vừa đóng mở lại ngay: chờ danh sách hiện rồi mới đọc.
  await must(`!!document.querySelector('[data-testid^="permissions-preset-option-"]')`, 10000, "menu quyền mở lại");
  const autoId = await t.ev(`[...document.querySelectorAll('[data-testid^="permissions-preset-option-"]')]
    .map((e) => e.dataset.testid).find((x) => /auto/.test(x)) ?? null`);
  ok(!!autoId, "có lựa chọn Tự động để đổi qua lại", autoId);
  await click(autoId);
  const auto = await label();
  ok(ask !== auto, "nhãn quyền đổi theo lựa chọn", { ask, auto });
  await send("Viết hàm chào ngắn");
  await must(`!!${tid("input-cancel-button")}`, 30000, "lượt đang chạy");
  await must(`!${tid("input-cancel-button")}`, 90000, "lượt xong");
  ok(turns[0] === "auto", "lượt đầu gửi quyền Tự động", turns);
  await sleep(3000);
  const id = await t.ev(`Number(/^#s=(\\d+)$/.exec(location.hash)?.[1] ?? 0)`);

  console.log("1. Thiết bị khác vừa lưu, lời hỏi định kỳ đang bay");
  await t.P("Fetch.enable", { patterns: [{ urlPattern: "*/api/code/sessions*", requestStage: "Response" }] });
  const s0 = (await u.api("GET", `/api/code/sessions?id=${id}&since=0`)).j;
  await u.api("PUT", "/api/code/sessions", { id, title: s0.title, base: s0.updated,
    data: { ...s0.data, perm: { mode: "auto", allow: [] } } });
  want = "GET";
  ok(await waitFor(() => held, 15000), "giữ được câu trả lời của máy chủ");
  await click("permissions-selector-trigger");
  await click("permissions-preset-option-ask");
  await release();
  const seen = new Set();
  for (let i = 0; i < 40; i++) { seen.add(await label()); await sleep(300); }
  ok(seen.size === 1 && seen.has(ask), "suốt 12 giây sau vẫn là Hỏi trước", [...seen]);

  console.log("2. Trả lời của lần lưu cũ về sau lần chọn mới");
  await click("permissions-selector-trigger"); await click(autoId);
  want = "PUT";
  ok(await waitFor(() => held, 15000), "giữ được trả lời của lần lưu");
  await click("permissions-selector-trigger"); await click("permissions-preset-option-ask");
  await release();
  await sleep(4000);
  ok((await label()) === ask, "vẫn là Hỏi trước", await label());
  const saved = (await u.api("GET", `/api/code/sessions?id=${id}&since=0`)).j;
  ok(saved.data?.perm?.mode === "ask", "máy chủ cũng giữ Hỏi trước", saved.data?.perm);

  console.log("3. Lượt kế và lần tải lại");
  const before = turns.length;
  await send("tin tiếp theo");
  ok(await waitFor(() => turns.length > before, 15000) && turns.at(-1) === "ask", "lượt kế gửi Hỏi trước", turns);
  await must(`!${tid("input-cancel-button")}`, 90000, "lượt hai xong");
  await sleep(2500);
  await t.P("Page.reload", {});
  await must(`!!${tid("permissions-selector-trigger")}`, 60000, "mở lại");
  await sleep(3000);
  ok((await label()) === ask, "tải lại trang vẫn là Hỏi trước", await label());

  console.log("4. Phiên mới chưa gửi tin nào");
  const home = async () => {
    await t.P("Page.navigate", { url: "about:blank" });
    await t.P("Page.navigate", { url: B + "/code" });
    await must(`!!${tid("permissions-selector-trigger")}`, 60000, "màn phiên mới");
    await sleep(2500);
  };
  const pick = async (id) => { await click("permissions-selector-trigger"); await click(id); };
  await home();
  ok((await label()) === auto, "phiên mới theo mặc định của tài khoản, không theo phiên trước", await label());
  await pick("permissions-preset-option-ask");
  await t.P("Page.reload", {});
  await must(`!!${tid("permissions-selector-trigger")}`, 60000, "mở lại màn phiên mới");
  await sleep(2500);
  ok((await label()) === ask, "tải lại trang trước tin đầu tiên vẫn là Hỏi trước", await label());
  // Mở Terminal ở màn phiên mới thì phiên ra đời ngay, trước cả tin đầu tiên.
  await click("toggle-aux-sidebar");
  await must(`/^#s=\\d+$/.test(location.hash)`, 15000, "phiên trống");
  await sleep(1500);
  ok((await label()) === ask, "mở Terminal tạo phiên trống: vẫn là Hỏi trước", await label());
  const n4 = turns.length;
  await send("tin đầu của phiên này");
  ok(await waitFor(() => turns.length > n4, 15000) && turns.at(-1) === "ask", "lượt đầu gửi Hỏi trước", turns);
  await must(`!${tid("input-cancel-button")}`, 90000, "lượt đầu xong");
  await home();
  ok((await label()) === auto, "phiên kế tiếp lại theo mặc định", await label());
  ok(!(t.logs ?? []).length, "không có lỗi trong trang", t.logs);
} catch (e) {
  ok(false, "lỗi khi chạy " + e.message);
  await t.shot("loi").catch((x) => console.log("không chụp được ảnh lỗi:", x.message));
} finally {
  t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi · ảnh ở ${SHOTS}`);
process.exit(fail ? 1 : 0);
