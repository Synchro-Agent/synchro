// Zapier, cổng kết nối thứ hai: các route connector THẬT gọi máy chủ Zapier giả lập (tools/mock-zapier.mjs) qua http.
// Liên kết bằng đăng nhập (401 → đăng ký → PKCE → chuyển về) và bằng token; đọc chạy luôn, ghi luôn hỏi dù ai xin gì;
// ngắt liên kết quên token; người này không thấy liên kết của người kia; quyền quản trị viên. Tự chạy, không ra ngoài.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { ZAP, ZAP_TOKENS, zapierHandler } from "../../tools/mock-zapier.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 600));
};
const mock = http.createServer(async (q, w) => {
  const parts = [];
  for await (const c of q) parts.push(c);
  q.__raw = Buffer.concat(parts);
  let b = {};
  // /zapier/token nhận thân dạng form: đọc ở zapierHandler, không phải JSON.
  try { b = JSON.parse(q.__raw.toString("utf8") || "{}"); } catch { b = {}; }
  if (!await zapierHandler(q, w, new URL(q.url, "http://x").pathname, b)) { w.writeHead(404); w.end(); }
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const M = `http://127.0.0.1:${mock.address().port}`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-zapier-"));
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "zap-key", MCP_ALLOW_PRIVATE: "1",
  ZAPIER_MCP_URL: `${M}/zapier/mcp` });
delete process.env.APP_URL;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { authstore: AS, connectors: C, catalog: CAT, "api/connectors/route": LIST, "api/connectors/[id]/route": ONE,
  "api/connectors/[id]/connect/route": CONNECT, "api/connectors/oauth/callback/route": BACK, "chat/approvals": AP,
  connlogos: LG, cxactions: CX } = await loadTs([
  "chat/approvals", "connlogos", "cxactions",
  "authstore", "connectors", "catalog", "api/connectors/route", "api/connectors/[id]/route",
  "api/connectors/[id]/connect/route", "api/connectors/oauth/callback/route"]);

const S = "http://localhost";
AS.createUser({ email: "owner@z.test", name: "Chủ", verified: true });
const A = AS.createUser({ email: "a@z.test", name: "An", verified: true });
const B = AS.createUser({ email: "b@z.test", name: "Bình", verified: true });
const cookies = new Map([A, B].map((u) => [u.id, AS.createSession(u, new Request(S), "password").split(";")[0]]));
const call = async (R, u, method, url, body, id) => {
  const r = await R[method](new Request(S + url, { method,
    headers: { cookie: cookies.get(u.id), origin: S, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const list = (u) => call(LIST, u, "GET", "/api/connectors");
const add = (u, body) => call(LIST, u, "POST", "/api/connectors", { dir: "zapier", ...body });
const patch = (u, id, body) => call(ONE, u, "PATCH", `/api/connectors/${id}`, body, id);
const del = (u, id) => call(ONE, u, "DELETE", `/api/connectors/${id}`, undefined, id);
const connect = (u, id, body = {}) => call(CONNECT, u, "POST", `/api/connectors/${id}/connect`, body, id);
/** Người dùng bấm ở trang đăng nhập của Zapier rồi trình duyệt quay về Synchro. */
const signIn = async (u, url, decision = "allow") => {
  const as = encodeURIComponent(u.email.split("@")[0]);
  const back = (await fetch(`${url}&decision=${decision}&as=${as}`, { redirect: "manual" })).headers.get("location");
  const r = await BACK.GET(new Request(back, { headers: { cookie: cookies.get(u.id) } }));
  return r.text();
};
const zap = (r) => r.j.connectors.find((c) => c.dir === "zapier");

try {
  console.log("1. Liên kết bằng đăng nhập");
  let r = await list(A);
  ok(r.s === 200 && !zap(r), "chưa liên kết: không có hàng Zapier nào được tạo sẵn", r);
  r = await add(A);
  const url = r.j?.authorizeUrl ?? "";
  ok(r.s === 200 && url.startsWith(`${M}/zapier/authorize`) && zap(r)?.status === "needs_auth",
    "máy chủ trả 401: Synchro đăng ký rồi đưa địa chỉ đăng nhập", r);
  const q = new URL(url || S).searchParams;
  ok(q.get("code_challenge_method") === "S256" && !!q.get("code_challenge") && !!q.get("state"),
    "có PKCE S256 và state");
  ok(ZAP.clients.size === 1, "đăng ký ứng dụng một lần", ZAP.clients.size);
  await signIn(A, url, "deny");
  r = await list(A);
  ok(zap(r).status === "needs_auth" && !!zap(r).error, "từ chối ở trang Zapier: vẫn chưa liên kết, có lý do", zap(r));
  const id = zap(r).id;
  r = await connect(A, id);
  await signIn(A, r.j.authorizeUrl);
  r = await list(A);
  ok(zap(r).status === "ok" && zap(r).tools.length === 6 && zap(r).error === null,
    "liên kết lại: chạy, có công cụ", zap(r));
  const tool = (n) => zap(r).tools.find((t) => t.name === n);
  const W = "execute_zapier_write_action", RD = "execute_zapier_read_action", EN = "enable_zapier_action";
  ok(tool(RD).readOnly && tool(RD).perm === "allow" && !tool(RD).askOnly, "đọc: chạy luôn", tool(RD));
  ok(!tool(W).readOnly && tool(W).perm === "ask" && tool(W).askOnly && tool(EN).askOnly,
    "ghi, và đổi bộ ứng dụng: luôn hỏi dù máy chủ khai là chỉ đọc", [tool(W), tool(EN)]);

  console.log("2. Đọc chạy, ghi luôn hỏi");
  const pol = CAT.FULL_CONN;
  let s = new C.ConnectorSession(A.id, { conv: "c1", pol });
  const fq = (n) => s.tools.find((t) => t.tool.name === n).fq;
  const args = { app: "google_sheets", action: "find_row", params: {} };
  ok(s.perm(fq(RD), args) === "allow" && s.perm(fq(W), args) === "ask", "quyền trong lượt chat đúng như trên thẻ");
  const got = await s.call(fq(RD), args);
  ok(!got.is_error && got.content.includes("Row of a"), "gọi thao tác đọc: có kết quả của đúng tài khoản Zapier", got);
  ok(s.onceOnly(fq(W), args) && !s.onceOnly(fq(RD), args), "thẻ duyệt thao tác ghi chỉ cho phép một lần");
  s.allowAlways(fq(W), args);
  s.allowChat(fq(W), args);
  ok(s.perm(fq(W), args) === "ask", "máy chủ bỏ qua yêu cầu Luôn cho phép / cho phép cả đoạn chat");
  const card = (n, input) => AP.cardOf(s.tools.find((t) => t.tool.name === n), input, A.id);
  const row = { app: "google_sheets", action: "add_row", params: { title: "Tổng", row: "42" },
    instructions: "vào cuối" };
  const want = { app: "google_sheets", name: "Google Sheets", via: "Zapier", act: "Thêm hàng", main: "Tổng",
    params: [["title", "Tổng"], ["row", "42"], ["instructions", "vào cuối"]] };
  ok(JSON.stringify(card(W, row)) === JSON.stringify(want),
    "thẻ duyệt nói ứng dụng nào, làm gì, dữ liệu gì", card(W, row));
  const long = card(W, { app: "LinkedInCLIAPI@1.2.0", action: "send_message",
    params: JSON.stringify({ text: "Chào" }) });
  ok(long.name === "LinkedIn" && long.act === "Gửi tin nhắn" && long.main === "Chào",
    "mã ứng dụng dài, tham số dạng chuỗi JSON", long);
  ok(card(W, { app: "slack" }) === null && card(W, {}) === null && card(EN, row) === null,
    "thiếu thao tác, hay công cụ bật ứng dụng: thẻ chung kèm dữ liệu gửi đi, không đoán");
  // Dòng công cụ và viên "Đã dùng" trong chat nói việc bằng lời, không hiện tên mã của công cụ chung.
  const used = (n, input) => AP.usedName({ tool: { name: n }, zapier: true, cname: "Zapier" }, input, A.id);
  for (const [n, input, vi, en] of [
    [RD, args, "Google Sheets · Tìm hàng", "Find row"], [W, row, "Google Sheets · Thêm hàng", "Add row"],
    [W, { app: "slack" }, "Slack · Chạy thao tác", "Run actions"], [RD, {}, "Zapier · Chạy thao tác", "Run actions"],
    ["discover_zapier_actions", { query: "x" }, "Zapier · Tìm thao tác", "Find actions"],
    ["inspect_zapier_actions", row, "Zapier · Xem cách dùng thao tác", "View action details"],
    [EN, row, "Zapier · Bật thao tác", "Turn on an action"], ["cong_cu_la", {}, "Zapier: cong_cu_la", ""],
  ]) {
    const act = used(n, input).split(" · ")[1];
    ok(used(n, input) === vi && (!en || CX.cxActEn(act, (s) => CX.CX_VI2EN[s] ?? s) === en), `nhãn: ${vi}`,
      used(n, input));
  }
  const logo = (n, input) => JSON.stringify(AP.callLogo(s.tools.find((t) => t.tool.name === n), input, A.id));
  ok(logo(W, row) !== logo(W, {}) && logo(W, row) === JSON.stringify(LG.appLogo("google_sheets")),
    "biểu tượng trên thẻ là của ứng dụng", logo(W, row));
  await s.close();
  r = await patch(A, id, { perms: { [W]: "allow" } });
  ok(r.s === 400 && /luôn hỏi/.test(r.j.error), "Cài đặt cũng không đặt được Luôn cho phép", r);
  r = await patch(A, id, { group: { kind: "write", perm: "allow" } });
  ok(zap(r).tools.find((t) => t.name === W).perm === "ask", "đặt cả nhóm: công cụ ghi giữ Hỏi mỗi lần");
  r = await patch(A, id, { perms: { [W]: "block" } });
  s = new C.ConnectorSession(A.id, { conv: "c1", pol });
  ok(s.tools.length > 0 && !s.tools.some((t) => t.tool.name === W), "chặn công cụ ghi: model không còn thấy nó");
  await s.close();
  await patch(A, id, { perms: { [W]: "ask" } });
  s = new C.ConnectorSession(A.id, { conv: "c2", pol });
  const prompt = C.connectorsPrompt(s);
  ok(/Composio/.test(prompt) && /@Zapier/.test(prompt), "model được dặn dùng Composio trước, Zapier là đường thứ hai");
  await s.close();

  console.log("3. Mỗi người một liên kết");
  r = await list(B);
  ok(!zap(r), "người khác không thấy liên kết của An", r);
  ok((await patch(B, id, { enabled: false })).s === 404 && (await del(B, id)).s === 404
    && (await connect(B, id)).s === 404, "người khác không sửa, xóa hay kết nối lại được");
  r = await add(B, { token: "sai-token" });
  ok(r.s >= 400 && !zap(await list(B)), "token sai: báo lỗi, không để lại hàng nào", r);
  r = await add(B, { token: ZAP_TOKENS.bob });
  ok(zap(r)?.status === "ok" && zap(r).auth === "token" && !JSON.stringify(r.j).includes(ZAP_TOKENS.bob),
    "liên kết bằng token: chạy, token không trả về trình duyệt", r);
  s = new C.ConnectorSession(B.id, { conv: "c1", pol });
  ok((await s.call(fq(RD), args)).content.includes("Row of bob"), "Bình gọi bằng token của mình");
  await s.close();
  const raw = fs.readdirSync(process.env.DATA_DIR).filter((f) => /\.db/.test(f))
    .some((f) => fs.readFileSync(path.join(process.env.DATA_DIR, f)).includes(ZAP_TOKENS.bob));
  ok(!raw, "token lưu dạng mã hóa trong cơ sở dữ liệu");

  console.log("4. Ngắt liên kết, quyền quản trị viên");
  r = await del(A, id);
  ok(r.s === 200 && !zap(r) && AS.db().prepare("SELECT COUNT(*) n FROM connectors WHERE id = ?").get(id).n === 0,
    "ngắt liên kết: hàng và token bị xóa", r);
  s = new C.ConnectorSession(A.id, { conv: "c1", pol });
  ok(!s.tools.length && !!zap(await list(B)), "đoạn chat của An hết công cụ Zapier, Bình không ảnh hưởng");
  await s.close();
  const no = { custom: true, allowed: ["composio"], destructive: true };
  s = new C.ConnectorSession(B.id, { conv: "c1", pol: no });
  ok(!s.tools.length, "quản trị viên tắt Zapier: đoạn chat không dùng được");
  await s.close();
  const e = await C.addConnector(new Request(S), A.id, { dir: "zapier" }, no).catch((x) => x);
  ok(e.status === 403, "và không liên kết mới được", e);
} finally {
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
