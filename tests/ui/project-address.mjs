// Địa chỉ của một dự án, không cần máy chủ Synchro: trang THẬT (ui/home.tsx) đóng gói bằng webpack (tests/lib/uibundle.mjs)
// trong Chrome ẩn, API do bài kiểm đóng vai.
// - Mở dự án thì địa chỉ có mã dự án; tải lại trang vẫn ở dự án đó. Back về danh sách, Forward vào lại dự án.
// - Mã không còn (dự án đã xóa, liên kết của người khác): về danh sách, không hiện trang trống.
// Chạy tay: node tests/ui/project-address.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import Home from "./ui/home";
import { useChatStore } from "./ui/chatstore.client";
import { FULL_PERMS } from "./shared/catalog";
window.store = useChatStore;
const boot = window.BOOT;
boot.user.perms = FULL_PERMS;
createRoot(document.getElementById("app")).render(<Home boot={boot} />);
window.ready = true;
`);
const BOOT = { user: { id: "U1", email: "an@synchro.test", name: "An", isAdmin: false, role: "member",
  profile: { fullName: "An", callName: "An", work: "", instructions: "" } }, providers: [], signupOpen: false,
  speechReady: false, plansOnly: false, turnstile: null, support: null,
  models: { providers: [], allowed: ["*"], default: null }, caps: null, studios: null, inboxCount: 0, codePrefs: null };
const API = { "/api/auth/me": BOOT, "/api/models": BOOT.models, "/api/skills": { skills: [] } };
const server = http.createServer((q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  if (pathname.startsWith("/api/")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify(API[pathname] ?? {}));
  }
  const f = pathname.startsWith("/b/") && path.join(bundle.dir, path.basename(pathname));
  if (f && fs.existsSync(f)) { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(fs.readFileSync(f)); }
  r.writeHead(pathname === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  r.end(pathname !== "/" ? "" : `<!doctype html><html lang="vi"><body><div id="app"></div>
<script>window.BOOT=${JSON.stringify(BOOT)}</script><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)), name: `projaddr-${process.pid}` });
const see = (e, ms = 15000) => t.until(`!!(${e})`, ms);
const hash = () => t.ev("location.hash");
const PAGE = `document.querySelector(".sy-projpage")`, NAME = `${PAGE}?.textContent.includes("Ra mắt mùa xuân")`;
const LIST = `document.querySelector(".pj-gcard")`;
const visit = async (h) => {
  await t.P("Page.navigate", { url: "about:blank" });
  await t.P("Page.navigate", { url: `${B}/${h}` });
  await see(`window.ready && document.querySelector("#app > *")`);
};
try {
  await visit("");
  await see(`document.querySelector("textarea")`);
  await t.ev(`store.getState().setProjects([{ id: 5, name: "Ra mắt mùa xuân", upd: Date.now(), ctx: [], mem: [] }]); 1`);
  await t.ev(`location.hash = "#v=projects"; 1`);
  ok(await see(LIST), "danh sách dự án", await hash());
  await t.ev(`(${LIST}.querySelector("button") ?? ${LIST}).click(); 1`);
  ok(await see(NAME) && await hash() === "#v=projects&p=5", "mở dự án: địa chỉ có mã dự án", await hash());
  await new Promise((r) => setTimeout(r, 1500)); // chờ kho trên máy ghi xong
  await t.P("Page.reload");
  ok(await see(`window.ready && ${NAME}`) && await hash() === "#v=projects&p=5", "tải lại trang: vẫn ở dự án đó", await hash());
  await visit("#v=projects");
  await see(LIST);
  await t.ev(`(${LIST}.querySelector("button") ?? ${LIST}).click(); 1`);
  await see(NAME);
  await t.ev("history.back(); 1");
  ok(await see(`${LIST} && !${PAGE}`) && await hash() === "#v=projects", "Back: về danh sách", await hash());
  await t.ev("history.forward(); 1");
  ok(await see(NAME) && await hash() === "#v=projects&p=5", "Forward: vào lại dự án", await hash());
  await visit("#v=projects&p=999");
  ok(await see(LIST) && await t.until(`location.hash === "#v=projects"`, 5000), "mã không còn: về danh sách", await hash());
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "bước bị ngắt: " + e.message, await t.ev("document.body.innerText.slice(0, 300)")); }
t.close(); server.close(); bundle.remove();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
