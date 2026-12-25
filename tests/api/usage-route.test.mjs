// /api/usage trả đúng thứ thẻ Mức dùng vẽ: mỗi hãng một dòng, chi phí tháng này của chính người xem, khóa API nào người đó
// dùng được mới có mặt. Gọi thẳng hàm GET thật với phiên đăng nhập thật trên cơ sở dữ liệu tạm. Không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 700));
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-usage-route-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "usage-route-key";
process.env.ADMIN_EMAILS = "owner@route.test";
delete process.env.LLM_API_KEY;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { "app/api/usage/route": R, "server/usage": U, "server/authstore": AS, "server/auth/sessions": S,
  "server/providers": P } = await loadTs(
  ["app/api/usage/route", "server/usage", "server/authstore", "server/auth/sessions", "server/providers"], { lazy: true });

const B = "http://localhost:3999";
const make = (email) => {
  const u = AS.createUser({ email, name: email, verified: true });
  const cookie = S.createSession(u, new Request(B), "password").split(";")[0];
  const get = async (q) => {
    const r = await R.GET(new Request(`${B}/api/usage?${q}`, { headers: { cookie } }));
    return { status: r.status, j: await r.json() };
  };
  return { u, get };
};
const owner = make("owner@route.test"), free = make("free@route.test"), blocked = make("blocked@route.test");

await P.catalog();
const add = AS.db().prepare(`INSERT INTO api_providers (id, kind, name, base_url, enc_key, key_hint, models, status,
  created_at, updated_at) VALUES (?, ?, ?, ?, '', '', ?, 'ok', ?, ?)`);
const key = (id, kind, name, base, models) =>
  add.run(id, kind, name, base, JSON.stringify(models.map((m) => ({ id: m, name: m }))), Date.now(), Date.now());
key("anthropic", "anthropic", "Claude", null, ["claude-sonnet-5-5"]);
key("c-kho", "compatible", "Kho riêng", "http://10.0.0.5/v1", ["llama-4"]);
const now = Date.now();
const spend = (u, model, cost, at = now) => AS.db().prepare(`INSERT INTO usage_events
  (user_id, at, model, feature, input, output, cache_read, cache_write, cost) VALUES (?, ?, ?, 'chat', 1, 1, 0, 0, ?)`)
  .run(u.id, at, model, cost);
spend(free.u, "anthropic/claude-sonnet-5-5", 1.25);
spend(free.u, "c-kho/llama-4", 0.5);
spend(free.u, "anthropic/claude-sonnet-5-5", 40, now - 40 * 86_400_000);
spend(owner.u, "anthropic/claude-sonnet-5-5", 9);
U.setCredit("anthropic", { amount: 20 });

const row = (r, vendor) => r.j.vendors.find((v) => v.vendor === vendor);
let r = await free.get("all=1&tz=-420");
ok(r.status === 200 && row(r, "anthropic")?.mode === "api", "hãng chạy bằng khóa API: có một dòng", r);
ok(row(r, "anthropic")?.cost === 1.25, "chi phí tháng này: đúng người xem, không tính tháng trước", row(r, "anthropic"));
ok(row(r, "c-kho")?.name === "Kho riêng" && row(r, "c-kho").cost === 0.5, "khóa của hãng khác cũng có dòng riêng", r.j);
ok(row(r, "anthropic")?.credit?.amount === 20 && !row(r, "c-kho")?.credit, "số dư chỉ hiện ở hãng đã nhập", r.j.vendors);
ok(row(r, "xai")?.mode === "none", "hãng chưa kết nối: báo chưa kết nối để thẻ không vẽ", row(r, "xai"));
ok(!("rate" in r.j) && !("plan" in r.j) && r.j.admin === false, "không còn trường của bảng cũ", Object.keys(r.j));
r = await owner.get("all=1&tz=-420");
ok(row(r, "anthropic")?.cost === 9 && r.j.admin === true, "quản trị viên: chi phí của chính mình, có cờ quản trị", r.j);

U.setOverride(blocked.u.id, { shared: false });
r = await blocked.get("all=1");
ok(r.status === 200 && r.j.vendors.every((v) => v.mode === "none"), "bị chặn khóa chung: không thấy khóa API nào", r.j);
r = await free.get("provider=anthropic");
ok(r.j.cost === 1.25 && r.j.credit?.amount === 20, "chọn một model khóa API: chi phí và số dư của hãng đó", r.j);
const out = await R.GET(new Request(`${B}/api/usage?all=1`));
ok(out.status === 401, "chưa đăng nhập: 401", out.status);

console.log(`\n${pass}/${pass + fail} đạt`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
