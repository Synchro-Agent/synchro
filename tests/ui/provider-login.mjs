// Cài đặt → Providers: đăng nhập lại gói ChatGPT đã bị hãng thu hồi phiên. Mã một lần phải còn trên màn hình tới khi
// người dùng cho phép (từng biến mất sau 2 giây kèm lời báo đã đăng nhập), không mất khi thu gọn thẻ, đổi mục Cài đặt
// hay tải lại trang, và thẻ tự đổi sau khi cho phép. Bấm làm mới không được biến phiên đã chết thành "Đã đăng nhập".
// Chạy tay (npm run dev:mock đang chạy, ở thư mục chứa data-mock của nó): node tests/ui/provider-login.mjs
import { existsSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openChrome, sleep, waitFor } from "../lib/cdp.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const M = process.env.MOCK ?? "http://127.0.0.1:4010";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
  return c;
};
const u = await tempUser(B, "pv-login");
const status = async (cli) => (await u.api("GET", `/api/engines/${cli}/status`)).j;
const approve = (code) => fetch(`${M}/mock-login/codex/approve?code=${code}`);
const t = await openChrome({ base: B, port: Number(process.env.CDP_PORT ?? 9397), name: "pv-login",
  shots: process.env.SHOTS ?? path.join(tmpdir(), "synchro-ui", "provider-login") });
try {
  // Đăng nhập lần đầu, rồi một lượt bị hãng từ chối đăng nhập trong khi tệp phiên vẫn còn trên đĩa.
  const first = (await u.api("POST", "/api/engines/codex/login/start", {})).j;
  await approve(first.userCode);
  await waitFor(async () => (await status("codex")).login?.state === "done", 20_000, { every: 500 });
  const auth = path.join(process.cwd(), "data-mock", "engine", "logins", "codex", u.uid, "auth.json");
  if (!existsSync(auth)) throw new Error(`không thấy ${auth}: chạy ở thư mục của bản dev:mock đang mở`);
  const model = (await u.api("GET", "/api/models")).j.providers.flatMap((p) => p.models)
    .find((m) => m.key.startsWith("sub-codex/"))?.key;
  /** Một lượt bị từ chối đăng nhập: tệp phiên vắng mặt đúng trong lúc lượt đó chạy. */
  const rejected = async () => {
    renameSync(auth, `${auth}.tmp`);
    let text;
    try {
      const r = await fetch(`${B}/api/agent`, { method: "POST",
        headers: { "content-type": "application/json", origin: B, cookie: u.cookie },
        body: JSON.stringify({ sid: String(Date.now()), model, messages: [{ role: "user", content: "chào" }] }) });
      text = await r.text();
    } finally { renameSync(`${auth}.tmp`, auth); }
    // Máy chủ nhớ trạng thái một phút: đọc lại khi tệp phiên đã về chỗ.
    await u.api("GET", "/api/engines/codex/status?fresh=1");
    return text;
  };
  const said = await rejected();
  ok(/"relogin":"codex"|Đăng nhập lại ở/.test(said), "một lượt bị hãng từ chối đăng nhập", said);

  const CARD = `document.querySelector('.pv-vendor[data-vendor="openai"]')`;
  const at = async (expr) => {
    const p = await t.ev(`(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: "center" });
      const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!p) throw new Error(`không thấy ${expr}`);
    await t.click(p[0], p[1]);
    await sleep(250);
  };
  const btn = (re) => `[...${CARD}.querySelectorAll("button")].find((b) => ${re}.test(b.innerText))`;
  const head = `${CARD}.querySelector(".pv-vendor-h")`;
  const code = () => t.ev(`${CARD}?.querySelector(".pv-code code")?.innerText ?? ""`);
  const badge = () => t.ev(`${CARD}?.querySelector(".api-badge")?.innerText.trim() ?? ""`);
  const tag = () => t.ev(`${CARD}?.querySelector(".pv-tag")?.innerText.trim() ?? ""`);
  const toast = () => t.ev(`[...document.querySelectorAll(".toast")].map((e) => e.innerText).join(" ")`);
  const goto = async (tab) => { await t.ev(`location.hash = "#s=${tab}"`); await sleep(400); };
  const AGAIN = /Sign in again|Cần đăng nhập lại/, IN = /^(Signed in|Đã đăng nhập)$/;
  const DONE = /Signed in to|Đã đăng nhập ChatGPT/;

  await t.P("Network.setCookie", { name: "synchro_session", value: u.cookie.split("=")[1], url: B });
  await t.P("Page.navigate", { url: `${B}/` });
  await t.until(`!!document.querySelector("textarea")`, 180_000);
  await goto("Providers");
  await t.until(`!!${CARD}`, 60_000);
  await waitFor(async () => AGAIN.test(await tag()), 20_000, { every: 200 });
  ok(AGAIN.test(await tag()), "đầu thẻ nói cần đăng nhập lại", await tag());
  await at(head);
  await at(`${CARD}.querySelector(".pv-opt")`);
  await at(`${CARD}.querySelector('.api-btns .icon-btn')`);
  await t.until(`!!${CARD}.querySelector('.api-btns .icon-btn:not(:disabled)')`, 30_000);
  await sleep(500);
  ok(AGAIN.test(await badge()) && await t.ev(`!!${btn("/^(Sign in|Đăng nhập)$/")}`),
    "bấm làm mới: vẫn cần đăng nhập lại, vẫn có nút Đăng nhập", await badge());
  await t.shot("1-refused");

  if (await t.ev(`!${btn("/^(Sign in|Đăng nhập)$/")}`)) {
    // Bản lỗi: mất nút Đăng nhập. Đánh dấu lại để thử tiếp phần mã một lần.
    await rejected();
    await goto("General");
    await goto("Providers");
    await t.until(`!!${CARD}`, 20_000);
    await sleep(3000);
    await at(head);
    await at(`${CARD}.querySelector(".pv-opt")`);
  }
  await at(btn("/^(Sign in|Đăng nhập)$/"));
  await waitFor(code, 30_000, { every: 100 });
  const c0 = await code();
  ok(/^[A-Z0-9]{4}-[A-Z0-9]{5}$/.test(c0), "bấm Đăng nhập: hiện mã một lần", c0);
  await sleep(8000);
  ok(await code() === c0 && !DONE.test(await toast()), "8 giây sau: mã vẫn còn, không báo đã đăng nhập",
    [await code(), await toast()]);
  await t.shot("2-code");

  await at(head);
  ok(await code() === "" && /Signing in|Đang đăng nhập/.test(await tag()),
    "thu gọn thẻ: đầu thẻ nói đang đăng nhập", await tag());
  await at(head);
  ok(await code() === c0, "mở lại thẻ: đúng mã đó", await code());
  await goto("General");
  await goto("Providers");
  ok(await waitFor(async () => await code() === c0, 15_000, { every: 200 }),
    "đổi mục Cài đặt rồi quay lại: đúng mã đó", await code());
  await t.P("Page.reload", {});
  await t.until(`!!document.querySelector("textarea")`, 120_000);
  await goto("Providers");
  ok(await waitFor(async () => await code() === c0, 20_000, { every: 200 }),
    "tải lại trang: đúng mã đó", await code());
  await sleep(600);
  await t.shot("3-after-reload");

  await approve(c0);
  const changed = await waitFor(async () => IN.test(await badge()), 15_000, { every: 200 });
  ok(changed && await code() === "", "cho phép trên trang của hãng: thẻ tự đổi sang đã đăng nhập", await badge());
  ok(await waitFor(async () => DONE.test(await toast()), 10_000, { every: 100 }),
    "có lời báo đã đăng nhập", await toast());
  const s = await status("codex");
  ok(s.loggedIn && !s.refused && !s.relogin, "máy chủ hết dấu cần đăng nhập lại", s);
  await t.shot("4-signed-in");

  // Cho phép trong lúc đang ở mục Cài đặt khác (thẻ không còn để theo dõi): quay lại là thẻ đúng, đủ model của gói.
  await rejected();
  await goto("General");
  await goto("Providers");
  await waitFor(async () => AGAIN.test(await tag()), 20_000, { every: 200 });
  await at(head);
  await at(`${CARD}.querySelector(".pv-opt")`);
  await at(btn("/^(Sign in|Đăng nhập)$/"));
  await waitFor(code, 30_000, { every: 100 });
  const c1 = await code();
  await goto("General");
  await t.ev(`(() => { window.__models = 0; const f = window.fetch;
    window.fetch = (...a) => { if (String(a[0]).startsWith("/api/models")) window.__models++; return f(...a); }; })()`);
  await approve(c1);
  await waitFor(async () => (await status("codex")).login?.state === "done", 20_000, { every: 300 });
  await goto("Providers");
  ok(await waitFor(async () => IN.test((await tag()).replace(/^.*?: /, "")), 15_000, { every: 200 }),
    "cho phép khi đang ở mục khác: quay lại thẻ đã đăng nhập", await tag());
  ok(await waitFor(() => t.ev(`window.__models > 0`), 10_000, { every: 200 }), "danh sách model được đọc lại");

  // Tab khác hủy lượt đang chờ: nói đúng lý do, không đổ cho máy chủ khởi động lại.
  await u.api("POST", "/api/engines/codex/login/start", {});
  await goto("General");
  await goto("Providers");
  await waitFor(code, 20_000, { every: 200 });
  await u.api("DELETE", "/api/engines/codex/login/start");
  const note = () => t.ev(`${CARD}?.querySelector(".api-err")?.innerText ?? ""`);
  ok(await waitFor(async () => /cancelled elsewhere|bị hủy ở nơi khác/.test(await note()), 10_000, { every: 200 })
    && await code() === "", "tab khác hủy: thẻ thôi chờ và nói rõ", await note());

  // Claude: người dùng dán mã. Link và ô dán mã cũng phải còn sau khi tải lại; Hủy thì hết.
  const cl = (await u.api("POST", "/api/engines/claude/login/start", {})).j;
  await t.P("Page.reload", {});
  await t.until(`!!document.querySelector("textarea")`, 120_000);
  await goto("Providers");
  const CL = `document.querySelector('.pv-vendor[data-vendor="anthropic"]')`;
  const link = () => t.ev(`${CL}?.querySelector(".pv-open")?.href ?? ""`);
  ok(await waitFor(async () => await link() === cl.url, 20_000, { every: 200 })
    && await t.ev(`!!${CL}.querySelector(".pv-paste input")`),
  "Claude: tải lại vẫn đúng link và ô dán mã", await link());
  await at(`${CL}.querySelector(".pv-paste input")`);
  await t.type("SAI-MA");
  await at(`${CL}.querySelector(".pv-paste button")`);
  const err = () => t.ev(`${CL}.querySelector(".api-err")?.innerText ?? ""`);
  ok(await waitFor(async () => /OAuth/.test(await err()), 20_000, { every: 200 }),
    "mã sai: báo lỗi của Claude, không báo đã đăng nhập", await t.ev(`${CL}.innerText`));
  await at(`[...${CL}.querySelectorAll("button")].find((b) => /^(Sign in|Đăng nhập)$/.test(b.innerText))`);
  const other = await waitFor(async () => { const l = await link(); return !!l && l !== cl.url; }, 20_000,
    { every: 200 });
  ok(other, "bấm Đăng nhập lại: link mới");
  await at(`[...${CL}.querySelectorAll("button")].find((b) => /^(Cancel|Hủy)$/.test(b.innerText))`);
  await sleep(3000);
  ok(await link() === "" && !(await err()) && !(await status("claude")).login,
    "bấm Hủy: hết lượt, không báo lỗi nhầm", await t.ev(`${CL}.innerText`));
  ok(!t.logs.length, "không có lỗi JavaScript trên trang", t.logs);
} finally {
  await t.close();
  await u.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
