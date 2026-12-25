// Tên công cụ của hai connector trùng tên không đổi khi một trong hai mất kết nối, bị tắt hay có công cụ bị chặn:
// tên đổi thì lượt sau của đoạn chat gọi nhầm vào tài khoản kia. Chạy ConnectorSession thật trên cơ sở dữ liệu tạm.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 700)); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-names-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "names-key";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { connectors: C, authstore: AS, providers: PR } = await loadTs(["connectors", "authstore", "providers"]);
const uid = AS.createUser({ email: "names@x.test", name: "N", verified: true }).id;
const pol = { custom: true, allowed: ["*"], destructive: true };
const d = AS.db();

const tool = (name) => ({ name, description: name, inputSchema: { type: "object", properties: {} } });
const TOOLS = [tool("search"), tool("create_page"), tool("get.page"), tool("get_page")];
let at = 1000;
const add = (id, name, tools = TOOLS) => d.prepare(`INSERT INTO connectors
  (id, user_id, name, url, dir, enabled, status, enc_auth, tools, created_at, updated_at, checked_at)
  VALUES (?, ?, ?, ?, NULL, 1, 'ok', ?, ?, ?, ?, ?)`)
  .run(id, uid, name, `https://${id}.example.test/mcp`, PR.sealSecret(JSON.stringify({ mode: "none" })),
    JSON.stringify(tools), at++, at, Date.now());
const set = (id, sql, ...v) => d.prepare(`UPDATE connectors SET ${sql} WHERE id = ?`).run(...v, id);
const names = (cid) => Object.fromEntries(new C.ConnectorSession(uid, { pol }).tools.filter((t) => t.cid === cid)
  .map((t) => [t.tool.name, t.fq]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

add("cn_first", "Notion"); add("cn_second", "Notion"); add("cn_long", "Notion"); add("cn_docs", "Docs");
const a = names("cn_first"), b = names("cn_second"), c = names("cn_long");
ok(a.search === "notion__search" && names("cn_docs").search === "docs__search", "connector gắn trước giữ tên gọn", a.search);
const all = [a, b, c, names("cn_docs")].flatMap((x) => Object.values(x));
ok(all.length === 16 && new Set(all).size === 16, "mười sáu công cụ, không tên nào trùng", all.join(" "));
ok(all.every((n) => /^[a-zA-Z0-9_-]+$/.test(n) && n.length <= C.FQ_MAX), "tên hợp lệ với mọi hãng, vừa giới hạn");

for (const [label, sql, back] of [
  ["mất kết nối", "status = 'needs_auth'", "status = 'ok'"],
  ["bị tắt", "enabled = 0", "enabled = 1"],
  ["tắt trong chat", "settings = '{\"chat\":false}'", "settings = '{}'"],
]) {
  set("cn_first", sql);
  ok(!Object.keys(names("cn_first")).length && same(names("cn_second"), b) && same(names("cn_long"), c),
    `cái đầu ${label}: tên của hai cái còn lại giữ nguyên`, JSON.stringify(names("cn_second")));
  set("cn_first", back);
  set("cn_second", sql);
  ok(same(names("cn_first"), a) && same(names("cn_long"), c), `cái thứ hai ${label}: tên của hai cái còn lại giữ nguyên`);
  set("cn_second", back);
}

set("cn_first", "perms = ?", JSON.stringify({ "get.page": "block" }));
ok(names("cn_first").get_page === a.get_page, "chặn một công cụ: công cụ cùng tên rút gọn không nhận tên của nó",
  `${a.get_page} → ${names("cn_first").get_page}`);
set("cn_first", "perms = '{}'");
set("cn_first", "tools = ?", JSON.stringify([...TOOLS].reverse().filter((t) => t.name !== "get.page")
  .concat(tool("new_tool"))));
ok(names("cn_first").search === a.search && names("cn_first").create_page === a.create_page,
  "hãng đổi thứ tự, thêm công cụ: tên các công cụ khác giữ nguyên");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
