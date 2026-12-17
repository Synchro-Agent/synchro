// Giữ kết nối GitHub có token hết hạn (GitHub App): làm mới được thì thôi; refresh token bị thu hồi thì đánh dấu hỏng ngay
// lần kiểm tra sau khi token hết hạn (không chờ 7 ngày); mất mạng hay GitHub đang lỗi thì không kết luận gì; liên kết
// đã hỏng thì không gửi lại refresh token chết mỗi nửa giờ. GitHub giả ngay trong bài thử, không gọi ra ngoài.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 400));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-ghkeep-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "gh-key", GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "s",
  GITHUB_WEB_URL: "https://github.test", GITHUB_API_URL: "https://api.github.test" });
const { authstore: A, github: G } = await loadTs(["authstore", "github"]);
const d = A.db();
const calls = { refresh: 0, user: 0 };
let refresh, live;
const json = (status, j) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (url) => {
  if (String(url).includes("/login/oauth/access_token")) { calls.refresh++; return refresh(); }
  calls.user++;
  return live ? json(200, { login: "a" }) : json(401, { message: "Bad credentials" });
};
const dead = () => json(200, { error: "bad_refresh_token" });
const down = () => { throw new TypeError("fetch failed"); };
const link = (name, expiresIn) => {
  const u = A.createUser({ email: `${name}@gh.test`, name, verified: true });
  G.saveLink(u.id, { id: "1", login: name, token: "t0", scopes: "repo", refresh: "r0", expiresIn });
  return u.id;
};
const state = (uid) => G.getLink(uid);
const keep = async () => { calls.refresh = calls.user = 0; await G.keepLinksAlive(); return { ...calls }; };
const warn0 = console.warn;
console.warn = () => {};
try {
  const a = link("a", 600);
  refresh = () => json(200, { access_token: "t1", refresh_token: "r1", expires_in: 28800 }); live = true;
  let n = await keep();
  ok(state(a).token === "t1" && !state(a).broken && n.user === 0, "token sắp hết hạn: làm mới xong là thôi", n);
  n = await keep();
  ok(n.refresh === 0 && n.user === 0, "token còn dài hạn: không hỏi GitHub", n);

  const expire = () => d.prepare("UPDATE github_links SET expires_at = ? WHERE user_id = ?").run(Date.now() - 1000, a);
  expire();
  refresh = down; live = false;
  await keep();
  ok(!state(a).broken, "mất mạng khi làm mới: chưa kết luận là hỏng");
  refresh = () => new Response("<h1>502</h1>", { status: 502 });
  await keep();
  ok(!state(a).broken, "GitHub đang lỗi (502): chưa kết luận là hỏng");
  refresh = () => json(200, { error: "incorrect_client_credentials" });
  await keep();
  ok(!state(a).broken, "máy chủ cấu hình sai client secret: không đổ cho liên kết của người dùng");
  refresh = dead; live = true;
  await keep();
  ok(!state(a).broken, "refresh token bị từ chối nhưng token vẫn dùng được: chưa đánh dấu hỏng");
  live = false;
  n = await keep();
  ok(state(a).broken && n.refresh === 1, "token cũng hết hạn: đánh dấu hỏng ngay để người dùng kết nối lại", n);
  n = await keep();
  ok(n.refresh === 0 && n.user === 0, "đã hỏng rồi: không hỏi lại mỗi nửa giờ", n);
  G.saveLink(a, { id: "1", login: "a", token: "t2", scopes: "repo", refresh: "r2", expiresIn: 28800 });
  ok(!state(a).broken, "kết nối lại thì hết hỏng");
} finally { console.warn = warn0; fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
