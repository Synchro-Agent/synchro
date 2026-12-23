// Thân yêu cầu hỏng (null, mảng, chữ trơn, JSON dở dang) nhận 400 có lời giải thích ở mọi route ghi, không thành lỗi
// 500 của máy chủ; thân trống và thân đúng vẫn chạy như trước. Gọi thẳng handler thật với phiên đăng nhập thật trên cơ
// sở dữ liệu tạm, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-body-"));
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), DATA_KEY: "body-key", ADMIN_EMAILS: "owner@body.test", SYNCHRO_MIN_FREE_MB: "1",
  SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"),
  WS_AGENT_URL: "http://127.0.0.1:9", WS_AGENT_SECRET: "s".repeat(40),
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

// [route, phương thức, tham số đường dẫn]
const ROUTES = [
  ["llm"], ["agent"], ["agent/steer"], ["approve"], ["title"], ["warm"], ["ws"], ["context/compact"], ["files/context"],
  ["auth/login"], ["auth/signup"], ["auth/check"], ["auth/forgot"], ["auth/reset"], ["auth/verify"],
  ["auth/password"], ["auth/email"], ["auth/account", "DELETE"], ["auth/profile", "PATCH"], ["auth/sessions", "DELETE"],
  ["auth/identities"], ["auth/identities", "DELETE"], ["auth/passkey"], ["auth/mfa"],
  ["admin/settings", "PATCH"], ["admin/usage", "PATCH"], ["admin/models"], ["admin/health"], ["admin/apikeys"],
  ["admin/apikeys/test"], ["admin/cliupdate"], ["admin/backup"],
  ["connectors"], ["connectors/composio"], ["tasks"], ["tasks/plan"], ["autopilot"], ["autopilot/proposals"],
  ["memory"], ["memory/project"], ["brain/note"], ["brain/instructions"], ["brain/task"], ["brain/import"],
  ["brain/distill"], ["skills/[name]", "PATCH", { name: "x" }], ["skills/import"], ["skill-scan"],
  ["plugins"], ["plugins/catalog"], ["plugins/studio"], ["apps"], ["apps/data"], ["caps"], ["feedback"],
  ["scrape"], ["voice/brief"], ["client-error"],
  ["engines/[cli]/use-api", "POST", { cli: "claude" }], ["engines/[cli]/login/start", "POST", { cli: "claude" }],
  ["engines/[cli]/login/code", "POST", { cli: "claude" }], ["speech/[...op]", "POST", { op: ["items", "names"] }],
];
const BAD = [["null", "null"], ["mảng", "[]"], ["chữ", "\"x\""], ["JSON dở dang", "{\"a\":"]];

try {
  const mod = (r) => `app/api/${r}/route`;
  const M = await loadTs(["authstore", ...new Set(ROUTES.map(([r]) => mod(r)))]);
  const { authstore: A } = M;
  const owner = A.createUser({ email: "owner@body.test", name: "Owner", verified: true });
  const cookie = A.createSession(owner, new Request("http://x.test/"), "password").split(";")[0];
  const send = async ([r, method = "POST", params = {}], body) => {
    const req = new Request(`http://x.test/api/${r}`, {
      method, body, headers: { cookie, host: "x.test", origin: "http://x.test", "content-type": "application/json" },
    });
    const handler = M[mod(r)][method] ?? M[mod(r)].POST ?? M[mod(r)].PATCH ?? M[mod(r)].PUT;
    const res = await handler(req, { params: Promise.resolve(params) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const quiet = console.error, crashes = [];
  console.error = (...a) => crashes.push(a.map((x) => x?.stack ?? String(x)).join(" ").slice(0, 300));
  for (const row of ROUTES) {
    const got = [];
    for (const [name, body] of BAD) {
      const r = await send(row, body).catch((e) => ({ status: "ném lỗi", json: e.message }));
      if (r.status !== 400 || !/không đúng định dạng/.test(r.json?.error ?? "")) got.push([name, r.status, r.json]);
    }
    ok(!got.length, `${row[1] ?? "POST"} /api/${row[0]}: thân hỏng → 400 có lời giải thích`, got);
  }
  console.error = quiet;
  ok(!crashes.length, "không có lỗi máy chủ nào ghi ra nhật ký", crashes);

  let r = await send(["brain/distill"], "");
  ok(r.status === 200, "thân trống vẫn được nhận như {}", r);
  r = await send(["auth/check"], JSON.stringify({ email: "owner@body.test" }));
  ok(r.status === 200, "thân đúng chạy như trước", r);
  r = await send(["auth/login"], "{}");
  ok(r.status === 400 || r.status === 401, "thiếu trường: lời báo của chính route, không phải 500", r);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
