// Repo GitHub của mọi nơi người dùng truy cập được (server/ghrepos.ts), với GitHub giả lập ngay trong bài thử:
// 1. Danh sách đọc hết mọi trang (Link rel="next"), không theo trang kế trỏ sang máy chủ khác.
// 2. Repo của tổ chức: tổ chức chỉ thấy qua team, tổ chức chặn OAuth App (GraphQL báo lý do), tổ chức bật SAML SSO
//    (header X-GitHub-SSO) — mỗi loại chặn có đúng trang GitHub để gỡ.
// 3. Nhóm theo chủ (cá nhân trước), chia trang 50, tìm trên toàn bộ danh sách.
// 4. Thiếu quyền: kết nối cũ chỉ có "repo" thì thiếu read:org; token GitHub App không tính scope.
// 5. Clone thất bại: chỉ ra tổ chức chặn / thiếu quyền repo / hết hạn, còn repo không tồn tại thì giữ thông báo chung.
// 6. GitHub App: tổ chức chưa cài app có nút cài app.
// 7. Không gửi token sang máy chủ khác; bộ nhớ tạm, "Tải lại" liên tục không đọc lại GitHub mỗi lần.
// 8. Kết nối GitHub xin thêm quyền read:org.
// 9. Trang sau đứt kết nối / hết giờ: giữ phần đã đọc, đánh dấu chưa đủ.
// 10. Tổ chức chặn OAuth App mà /user/orgs giấu hẳn (như github.com với ứng dụng chưa được duyệt): nhận ra qua
//     GraphQL viewer (lỗi FORBIDDEN có tên tổ chức) hay tư cách thành viên công khai, vẫn có nút Cấp quyền;
//     lỗi chặn ở repo chỉ từng góp không biến tổ chức đó thành của mình; rất nhiều tổ chức vẫn không che tổ chức
//     bị giấu; quay lại từ trang cấp quyền thì đọc lại dù vừa đọc.
// Tự chạy được: thư mục dữ liệu riêng, không gọi ra ngoài.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};

const ME = "owner-dev";
const restrictMsg = (o) => `Although you appear to have the correct authorization credentials, the \`${o}\``
  + " organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited.";
const RESTRICT_MSG = restrictMsg("locked");
// Tổ chức chặn OAuth App mà GitHub giấu khỏi /user/orgs (các nguồn khác cũng có thể giấu):
// hiddenco chỉ lộ ra qua lỗi của GraphQL viewer.organizations,
// pubco qua tư cách thành viên công khai (/users/{login}/orgs, có một repo công khai),
// memco chỉ qua /user/memberships/orgs.
// opensrc, contribco: dự án mã nguồn mở người dùng từng góp (repo công khai), không phải thành viên; GitHub có thể
// trả nút chủ repo thành công (opensrc) hoặc lỗi chặn OAuth App tại nút đó (contribco).
const HIDDEN = ["hiddenco", "contribco", "pubco", "memco"];
const VISIBLE_ORGS = ["acme", "teamonly", "locked", "ssoorg", "emptyorg"];
let hideViewer = false;
// Tài khoản có hơn 40 tổ chức đã duyệt Synchro trong /user/orgs.
let manyOrgs = false;
const BULK = Array.from({ length: 45 }, (_, i) => `bulk${i}`);
const viewerQueries = [];
const repo = (full, o = {}) => ({
  full_name: full, private: !!o.private, default_branch: "main", description: o.desc ?? null,
  pushed_at: o.pushed ?? "2026-01-01T00:00:00Z", html_url: `https://github.com/${full}`, permissions: { push: true },
  owner: { login: full.split("/")[0], type: o.org ? "Organization" : "User" } });
// 220 repo cá nhân (3 trang), 2 repo của acme (có repo riêng tư), 1 repo cộng tác của người khác.
const PERSONAL = Array.from({ length: 220 }, (_, i) => repo(`${ME}/p${String(i).padStart(3, "0")}`,
  { pushed: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
    desc: i === 7 ? "needle in description" : null }));
const USER_REPOS = [...PERSONAL, repo("acme/web", { org: true, private: true }), repo("acme/docs", { org: true }),
  repo("friend/shared", { private: true })];
const seen = [];
let scopes = "repo, read:org, read:user, user:email";
const installs = ["acme"];
let evilNext = false;
// Trang 2 của /user/repos: đứt kết nối giữa chừng (như hết 15 giây hay mạng reset).
let dropPage2 = false;

const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const p = u.pathname;
  seen.push(`${req.method} ${p}${u.search}`);
  const tok = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
  const send = (code, body, h = {}) => {
    const sc = tok.startsWith("ghu_") ? "" : scopes;
    res.writeHead(code, { "content-type": "application/json", "x-oauth-scopes": sc, ...h });
    res.end(JSON.stringify(body));
  };
  if (tok === "gho_expired") return send(401, { message: "Bad credentials" });
  let body = "";
  for await (const c of req) body += c;
  if (p === "/user/repos") {
    // Token GitHub App chỉ thấy repo của nơi đã cài app (ở đây: acme).
    const all = !tok.startsWith("ghu_") ? USER_REPOS
      : USER_REPOS.filter((r) => r.owner.login === "acme" || r.owner.login === ME);
    const page = Number(u.searchParams.get("page") ?? 1), per = 100;
    if (dropPage2 && page === 2) return req.socket.destroy();
    const last = Math.ceil(all.length / per);
    const nextUrl = evilNext ? "https://evil.example/user/repos?page=2"
      : `${BASE}/user/repos?page=${page + 1}&per_page=100`;
    const link = `<${nextUrl}>; rel="next", <${BASE}/user/repos?page=${last}>; rel="last"`;
    return send(200, all.slice((page - 1) * per, page * per), page < last ? { link } : {});
  }
  if (p === "/user/orgs") return send(200, [...VISIBLE_ORGS, ...(manyOrgs ? BULK : [])].map((login) => ({ login })));
  if (/^\/orgs\/bulk\d+\/repos$/.test(p)) return send(200, []);
  // GitHub App: token không đọc được tư cách thành viên khi chưa cài app (bài thử ở mục 6 kiểm tra không gọi).
  if (p === "/user/memberships/orgs") {
    const mem = [...VISIBLE_ORGS, "memco"];
    return send(200, mem.map((login) => ({ state: "active", role: "member", organization: { login } })));
  }
  if (p === `/users/${ME}/orgs`) return send(200, [{ login: "acme" }, { login: "pubco" }]);
  if (p === "/orgs/pubco/repos") return send(200, [repo("pubco/site", { org: true })]);
  if (["hiddenco", "contribco", "memco"].some((o) => p === `/orgs/${o}/repos`)) return send(200, []);
  if (p === "/orgs/teamonly/repos") {
    return send(200, [repo("teamonly/api", { org: true, private: true }), repo("teamonly/cli", { org: true })]);
  }
  if (p === "/orgs/locked/repos") return send(200, []);
  if (p === "/orgs/emptyorg/repos") return send(200, []);
  if (p === "/orgs/ssoorg/repos") {
    return send(403, { message: "Resource protected by organization SAML enforcement." },
      { "x-github-sso": "required; url=https://github.com/orgs/ssoorg/sso?authorization_request=abc" });
  }
  if (p === "/graphql") {
    const q = JSON.parse(body || "{}");
    if (/viewer/.test(q.query ?? "")) {
      viewerQueries.push(q.query);
      if (hideViewer) return send(502, { message: "Server Error" });
      const orgs = [...VISIBLE_ORGS, "hiddenco"].map((login) => (login === "hiddenco" ? null : { login }));
      const viewer = { organizations: { nodes: orgs },
        repositoriesContributedTo: { nodes: [{ owner: { login: "opensrc" } }, null] } };
      const forbid = (where, i, o) =>
        ({ type: "FORBIDDEN", path: ["viewer", where, "nodes", i], message: restrictMsg(o) });
      return send(200, { data: { viewer }, errors: [forbid("organizations", orgs.length - 1, "hiddenco"),
        forbid("repositoriesContributedTo", 1, "contribco"),
        { type: "FORBIDDEN", message: restrictMsg("bad/../name") }] });
    }
    const v = q.variables ?? {};
    if (HIDDEN.includes(v.o)) {
      return send(200, { data: null, errors: [{ type: "FORBIDDEN", message: restrictMsg(v.o) }] });
    }
    if (v.o === "locked") return send(200, { data: null, errors: [{ type: "FORBIDDEN", message: RESTRICT_MSG }] });
    if (v.o === "emptyorg") return send(200, { data: { organization: { repositories: { totalCount: 0 } } } });
    if (v.o === ME) return send(200, { data: null, errors: [{ type: "NOT_FOUND", message: "Could not resolve" }] });
    return send(200, { data: { organization: { repositories: { totalCount: 0 } } } });
  }
  if (p === "/user/installations") {
    return send(200, { installations: installs.map((login) => ({ account: { login } })) });
  }
  // Như github.com: token GitHub App chỉ đọc được tư cách thành viên qua bản cài app có quyền Members,
  // tổ chức chưa cài app thì 403.
  const mem = /^\/user\/memberships\/orgs\/(.+)$/.exec(p)?.[1];
  if (mem) {
    if (tok.startsWith("ghu_") && !installs.includes(mem)) {
      return send(403, { message: "Resource not accessible by integration" });
    }
    return send(200, { state: "active", role: "member" });
  }
  const usr = /^\/users\/([^/]+)$/.exec(p)?.[1];
  if (usr) {
    const orgs = [...VISIBLE_ORGS, ...HIDDEN, "opensrc", ...BULK];
    if (orgs.includes(usr)) return send(200, { login: usr, type: "Organization" });
    if (usr === ME || usr === "friend") return send(200, { login: usr, type: "User" });
    return send(404, { message: "Not Found" });
  }
  if (p === "/repos/blocked403/x") return send(403, { message: RESTRICT_MSG });
  if (p.startsWith("/repos/")) return send(404, { message: "Not Found" });
  return send(404, { message: "Not Found" });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${srv.address().port}`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-ghrepos-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "gh-repos-key";
process.env.GITHUB_API_URL = BASE;
process.env.GITHUB_WEB_URL = "https://github.com";
process.env.GITHUB_CLIENT_ID = "Iv1.testclient";
process.env.GITHUB_CLIENT_SECRET = "secret";
process.env.GITHUB_APP_SLUG = "synchro-test";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const { "server/ghrepos": G, "server/oauth": O } = await loadTs(["server/ghrepos", "server/oauth"]);
try {
  console.log("1. Đọc hết các trang");
  const l = await G.listAll("gho_full", ME);
  const pages = seen.filter((s) => s.startsWith("GET /user/repos")).length;
  ok(pages === 3, "đọc đủ 3 trang của /user/repos theo Link rel=next", seen.filter((s) => s.includes("/user/repos")));
  ok(l.repos.filter((r) => r.owner === ME).length === 220, "đủ 220 repo cá nhân (không dừng ở 100)", l.repos.length);
  ok(seen.some((s) => s.includes("affiliation=owner,collaborator,organization_member")),
    "hỏi cả repo cộng tác và repo tổ chức");
  ok(l.scopes === scopes, "đọc quyền thật của token từ header X-OAuth-Scopes", l.scopes);

  console.log("2. Repo và chặn của từng tổ chức");
  const has = (f) => l.repos.some((r) => r.full === f);
  ok(has("acme/web") && has("acme/docs"), "repo của tổ chức có trong danh sách chung");
  ok(has("teamonly/api") && has("teamonly/cli"), "tổ chức chỉ thấy qua team: đọc thêm /orgs/{org}/repos");
  ok(has("friend/shared"), "repo được mời cộng tác của người khác");
  ok(!seen.includes("GET /orgs/acme/repos?type=all&per_page=100&sort=pushed"),
    "tổ chức đã có repo trong danh sách chung thì không đọc lại");
  const g = Object.fromEntries(l.groups.map((x) => [x.owner, x]));
  ok(g.locked?.block === "oauth" && g.locked.count === 0 && g.locked.type === "org",
    "tổ chức chặn OAuth App được nhận ra qua GraphQL", g.locked);
  ok(g.locked?.fixUrl === "https://github.com/settings/connections/applications/Iv1.testclient",
    "nút sửa mở trang cấp quyền của đúng ứng dụng (Grant cạnh tổ chức)", g.locked?.fixUrl);
  ok(g.ssoorg?.block === "sso" && g.ssoorg.fixUrl === "https://github.com/orgs/ssoorg/sso?authorization_request=abc",
    "tổ chức bật SAML SSO: nút mở đúng trang cho phép token", g.ssoorg);
  ok(!g.emptyorg && !g.acme?.block && !g.teamonly?.block,
    "tổ chức không chặn (kể cả chưa có repo) không bị báo nhầm", l.groups);

  console.log("3. Nhóm, chia trang, tìm kiếm");
  ok(l.groups[0].owner === ME && l.groups[0].type === "user" && l.groups[0].count === 220,
    "nhóm cá nhân đứng đầu", l.groups[0]);
  ok(g.acme?.type === "org" && g.acme.count === 2 && g.friend?.type === "user",
    "nhóm theo chủ: tổ chức / người cộng tác", l.groups);
  ok(l.repos[0].full === `${ME}/p219`, "trong nhóm, repo mới đẩy code gần nhất lên đầu", l.repos[0]);
  const p1 = G.pageOf(l, "", 1), p5 = G.pageOf(l, "", 5);
  ok(p1.repos.length === 50 && p1.more && p1.total === l.repos.length,
    "trang 1: 50 repo, còn trang sau", { n: p1.repos.length, more: p1.more });
  ok(p5.repos.length === l.repos.length - 200 && !p5.more,
    "trang cuối: phần còn lại, hết trang", { n: p5.repos.length });
  ok(p1.groups.some((x) => x.owner === "locked" && x.block), "tổ chức bị chặn vẫn hiện (để thấy nút gỡ chặn)");
  const s1 = G.pageOf(l, "p007", 1), s2 = G.pageOf(l, "NEEDLE", 1), s3 = G.pageOf(l, "teamonly", 1);
  ok(s1.repos.length === 1 && s1.repos[0].full === `${ME}/p007`, "tìm thấy repo ở trang thứ ba của GitHub", s1.repos);
  ok(s2.repos.length === 1, "tìm theo mô tả, không phân biệt hoa thường", s2.repos);
  ok(s3.groups.length === 1 && s3.groups[0].owner === "teamonly" && s3.groups[0].count === 2,
    "nhóm theo kết quả tìm", s3.groups);
  ok(!G.pageOf(l, "p007", 1).groups.some((x) => x.owner === "locked"),
    "tìm repo khác thì không kèm tổ chức bị chặn không liên quan");

  console.log("4. Quyền còn thiếu");
  ok(JSON.stringify(G.missingScopes("oauth", "repo,read:user,user:email")) === '["read:org"]',
    "kết nối cũ (chỉ repo): thiếu read:org");
  ok(G.missingScopes("oauth", "repo, admin:org").length === 0, "admin:org bao gồm read:org");
  ok(JSON.stringify(G.missingScopes("oauth", "")) === '["repo","read:org"]', "không có quyền nào: thiếu cả hai");
  ok(G.tokenKind("ghu_abc") === "app" && G.missingScopes("app", "").length === 0, "token GitHub App: không tính scope");
  ok(G.tokenKind("gho_abc") === "oauth" && G.tokenKind("0123abcd") === "oauth", "token OAuth App (kể cả kiểu cũ)");

  console.log("5. Clone thất bại: vì sao");
  const d1 = await G.diagnoseRepo("gho_full", "locked", "secret", scopes);
  ok(d1?.status === 403 && d1.extra?.fix?.block === "oauth" && d1.extra.fix.org === "locked"
    && d1.extra.fix.url.endsWith("/applications/Iv1.testclient"),
  "repo riêng tư của tổ chức chặn OAuth App (trông như 404): nút Cấp quyền", d1 && { m: d1.message, x: d1.extra });
  ok(/chặn ứng dụng bên ngoài/.test(d1?.message ?? ""), "thông báo một câu, nói rõ cách sửa", d1?.message);
  const d2 = await G.diagnoseRepo("gho_full", "blocked403", "x", scopes);
  ok(d2?.extra?.fix?.block === "oauth", "GitHub trả thẳng 403 kèm lý do chặn", d2?.extra);
  scopes = "read:user";
  const d3 = await G.diagnoseRepo("gho_old", "acme", "web", "read:user");
  ok(d3?.extra?.reconnect === true && !d3.extra.fix,
    "thiếu quyền repo: mời kết nối lại", d3 && { m: d3.message, x: d3.extra });
  scopes = "repo, read:org, read:user, user:email";
  const d4 = await G.diagnoseRepo("gho_full", ME, "khong-co", scopes);
  ok(d4 === null, "repo không tồn tại thật: giữ thông báo chung (không đổ lỗi cho tổ chức)", d4?.message);
  const d5 = await G.diagnoseRepo("gho_expired", "acme", "web", scopes);
  ok(d5?.status === 401 && d5.extra?.reconnect, "token hết hạn: mời kết nối lại", d5?.extra);
  let threw = null;
  try { await G.listAll("gho_expired", ME); } catch (e) { threw = e; }
  ok(threw?.status === 401 && threw.extra?.reconnect,
    "danh sách với token hết hạn: lỗi 401 kèm kết nối lại", threw?.message);

  console.log("6. GitHub App");
  seen.length = 0;
  const la = await G.listAll("ghu_apptoken", ME);
  const ga = Object.fromEntries(la.groups.map((x) => [x.owner, x]));
  ok(!ga.acme?.block && ga.acme?.count === 2, "tổ chức đã cài app: thấy repo, không báo chặn", ga.acme);
  ok(ga.locked?.block === "app" && ga.locked.fixUrl === "https://github.com/apps/synchro-test/installations/new",
    "tổ chức chưa cài app: nút cài app vào tổ chức", ga.locked);
  const d6 = await G.diagnoseRepo("ghu_apptoken", "teamonly", "api", "");
  ok(d6?.extra?.fix?.block === "app" && d6.extra.fix.org === "teamonly",
    "clone repo của tổ chức chưa cài app: nút cài (theo danh sách cài đặt, GitHub chặn hỏi thành viên)", d6?.extra);
  ok(!seen.some((s) => s.startsWith("GET /user/memberships/")), "không dựa vào /user/memberships (403 khi chưa cài)");
  ok(await G.diagnoseRepo("ghu_apptoken", "acme", "khong-co", "") === null,
    "tổ chức đã cài app, repo không có: thông báo chung");
  ok(await G.diagnoseRepo("ghu_apptoken", "nguoi-la", "x", "") === null,
    "chủ không tồn tại (gõ nhầm): không đổ cho việc cài app");
  ok(await G.diagnoseRepo("ghu_apptoken", "friend", "shared", "") === null,
    "chủ là người dùng, không phải tổ chức: không mời cài app vào tổ chức");

  console.log("7. Không gửi token sang máy chủ khác; bộ nhớ tạm");
  evilNext = true;
  seen.length = 0;
  const le = await G.listAll("gho_full", ME);
  ok(le.repos.filter((r) => r.owner === ME).length === 100
    && seen.filter((s) => s.includes("/user/repos")).length === 1,
    "trang kế trỏ sang máy chủ khác: dừng, không theo", seen);
  evilNext = false;
  seen.length = 0;
  const c1 = await G.cachedListing("u1", "gho_full", ME), n1 = seen.length;
  const c2 = await G.cachedListing("u1", "gho_full", ME);
  ok(c1 === c2 && seen.length === n1, "mở lại hộp thoại trong vài phút: không đọc lại GitHub");
  const c3 = G.cachedListing("u1", "gho_full", ME, true), c4 = G.cachedListing("u1", "gho_full", ME, true);
  ok(await c3 === c1 && await c4 === c1 && seen.length === n1,
    "bấm Tải lại liên tục ngay sau khi vừa đọc: dùng bản vừa đọc, không đọc lại GitHub");
  globalThis.__synchroGhRepos.get("u1").at -= 21_000;
  const c5 = G.cachedListing("u1", "gho_full", ME, true), c6 = G.cachedListing("u1", "gho_full", ME, true);
  await c5;
  ok(seen.length > n1 && c5 === c6, "Tải lại sau 20 giây: đọc lại từ GitHub, một lượt cho nhiều lần bấm");
  const n2 = seen.length;
  await G.cachedListing("u1", "gho_new", ME);
  ok(seen.length > n2, "kết nối lại (token mới): đọc danh sách mới");

  console.log("8. Kết nối GitHub xin đủ quyền");
  const st = O.start(new Request("https://synchro.test/api/github/connect"), "github", "link");
  const sc = new URL(st.url).searchParams.get("scope") ?? "";
  ok(sc.split(" ").includes("repo") && sc.split(" ").includes("read:org"), "xin quyền repo và read:org", sc);
  const login = O.start(new Request("https://synchro.test/api/auth/oauth/github"), "github", "login");
  const lg = new URL(login.url).searchParams.get("scope");
  ok(!/repo|read:org/.test(lg ?? ""), "đăng nhập thường không xin quyền repo", lg);

  console.log("9. Trang sau đứt kết nối");
  dropPage2 = true;
  seen.length = 0;
  const lp = await G.listAll("gho_full", ME);
  ok(lp.repos.filter((r) => r.owner === ME).length === 100 && lp.truncated,
    "giữ 100 repo của trang đầu, đánh dấu danh sách chưa đủ", { n: lp.repos.length, t: lp.truncated });
  ok(lp.groups.some((x) => x.owner === "teamonly"), "vẫn đọc tiếp repo của các tổ chức");
  ok(G.pageOf(lp, "", 1).truncated === true, "trang trả về cho giao diện mang cờ chưa đủ");
  dropPage2 = false;
  ok(!(await G.listAll("gho_full", ME)).truncated, "đọc đủ thì không đánh dấu");

  console.log("10. Tổ chức bị GitHub giấu khỏi /user/orgs");
  seen.length = 0;
  const lh = await G.listAll("gho_full", ME);
  const gh = Object.fromEntries(lh.groups.map((x) => [x.owner, x]));
  const app = "https://github.com/settings/connections/applications/Iv1.testclient";
  ok(gh.hiddenco?.block === "oauth" && gh.hiddenco.count === 0 && gh.hiddenco.type === "org"
    && gh.hiddenco.fixUrl === app,
  "chỉ GraphQL viewer báo (lỗi FORBIDDEN có tên): nhóm bị chặn có nút Cấp quyền", gh.hiddenco);
  ok(!gh.contribco && !seen.some((s) => s.includes("contribco")),
    "lỗi chặn ở repo công khai chỉ từng góp: không thành nhóm bị chặn của mình", lh.groups.map((x) => x.owner));
  ok(viewerQueries.length > 0 && viewerQueries.every((x) => !/repositoriesContributedTo/.test(x)),
    "không hỏi repo đã góp (không chứng tỏ là thành viên)", viewerQueries);
  ok(gh.memco?.block === "oauth" && gh.memco.fixUrl === app,
    "chỉ /user/memberships/orgs liệt kê: cũng có nhóm bị chặn kèm nút Cấp quyền", gh.memco);
  ok(gh.pubco?.block === "oauth" && gh.pubco.count === 1 && lh.repos.some((r) => r.full === "pubco/site"),
    "thành viên công khai: repo công khai vẫn hiện, kèm nút Cấp quyền", gh.pubco);
  ok(!gh.opensrc && !seen.some((s) => s.includes("opensrc")),
    "dự án mã nguồn mở từng góp (repo công khai) không bị coi là tổ chức của mình", lh.groups.map((x) => x.owner));
  ok(!seen.some((s) => /bad|%2F/.test(s)), "tên lạ trong lời báo lỗi không ghép vào đường dẫn API",
    seen.filter((s) => /bad|%2F/.test(s)));
  ok(seen.filter((s) => s.startsWith("GET /orgs/locked/repos")).length === 1,
    "tổ chức có ở nhiều nguồn chỉ đọc một lần", seen.filter((s) => s.includes("/orgs/locked/")));
  ok(G.pageOf(lh, "", 1).groups.some((x) => x.owner === "hiddenco" && x.block),
    "trang trả về giao diện có nhóm bị chặn");
  hideViewer = true;
  const lv = await G.listAll("gho_fresh", ME);
  const gv = Object.fromEntries(lv.groups.map((x) => [x.owner, x]));
  ok(!gv.hiddenco && gv.pubco?.block === "oauth" && gv.locked?.block === "oauth",
    "GraphQL viewer lỗi: vẫn dùng các nguồn còn lại, danh sách không hỏng", lv.groups.map((x) => x.owner));
  hideViewer = false;
  manyOrgs = true;
  seen.length = 0;
  const lm = await G.listAll("gho_many", ME);
  const gm = Object.fromEntries(lm.groups.map((x) => [x.owner, x]));
  ok(gm.hiddenco?.block === "oauth" && gm.memco?.block === "oauth" && gm.pubco?.block === "oauth",
    "hơn 40 tổ chức đã duyệt: tổ chức bị giấu vẫn được kiểm tra trước khi cắt", Object.keys(gm));
  ok(seen.filter((s) => /^GET \/orgs\/[^/]+\/repos/.test(s)).length <= 40, "vẫn giữ trần số tổ chức đọc",
    seen.filter((s) => s.startsWith("GET /orgs/")).length);
  manyOrgs = false;

  console.log("11. Quay lại từ trang cấp quyền");
  seen.length = 0;
  const b1 = await G.cachedListing("u2", "gho_full", ME), nb = seen.length;
  globalThis.__synchroGhRepos.get("u2").at -= 6_000;
  ok(await G.cachedListing("u2", "gho_full", ME, true) === b1 && seen.length === nb,
    "Tải lại sau 6 giây: vẫn dùng bản vừa đọc");
  const b2 = G.cachedListing("u2", "gho_full", ME, "back"), b3 = G.cachedListing("u2", "gho_full", ME, "back");
  ok(await b2 !== b1 && seen.length > nb && b2 === b3,
    "quay lại sau khi bấm Grant (6 giây): đọc lại từ GitHub, một lượt cho nhiều lần chuyển cửa sổ");
  const nb2 = seen.length;
  ok(await G.cachedListing("u2", "gho_full", ME, "back") === await b2 && seen.length === nb2,
    "chuyển cửa sổ liên tục trong vài giây: không đọc lại GitHub mỗi lần");
} finally {
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
