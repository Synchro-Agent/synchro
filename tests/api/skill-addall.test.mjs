// Tải lên gói nhiều skill rồi bấm "Thêm tất cả": một yêu cầu, một lượt tải lên. Trước đây mỗi skill một lượt nên gói 70
// skill dừng ở skill thứ 60. Gọi thẳng route thật trên cơ sở dữ liệu tạm, không cần máy chủ.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

const JSZip = createRequire(path.join(process.cwd(), "package.json"))("jszip");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-addall-"));
Object.assign(process.env, {
  DATA_DIR: tmp, SKILLS_DIR: path.join(tmp, "skills"), DATA_KEY: "k", ADMIN_EMAILS: "o@all.test",
});

const md = (name) => `---\nname: ${name}\ndescription: Việc ${name} của bộ thử.\n---\n# ${name}\n\nLàm việc này.\n`;
const pack = async (n, extra = {}, prefix = "viec") => {
  const z = new JSZip();
  for (let i = 1; i <= n; i++) z.file(`bo/skills/${prefix}-${i}/SKILL.md`, md(`${prefix}-${i}`));
  for (const [p, t] of Object.entries(extra)) z.file(p, t);
  return z.generateAsync({ type: "nodebuffer" });
};
try {
  const { authstore: A, "app/api/skills/route": R } = await loadTs(["authstore", "app/api/skills/route"]);
  const owner = A.createUser({ email: "o@all.test", name: "Owner", verified: true });
  const other = A.createUser({ email: "b@all.test", name: "B", verified: true });
  const cookieOf = (u) => A.createSession(u, new Request("http://x.test/"), "password").split(";")[0];
  const [ca, cb] = [cookieOf(owner), cookieOf(other)];
  const post = async (cookie, buf, fields = []) => {
    const body = new FormData();
    body.append("file", new File([buf], "bo.zip"));
    for (const [k, v] of fields) body.append(k, v);
    const headers = { cookie, host: "x.test", origin: "http://x.test" };
    const r = await R.POST(new Request("http://x.test/api/skills", { method: "POST", headers, body }));
    return { s: r.status, j: await r.json() };
  };
  const mine = async (cookie) => {
    const r = await R.GET(new Request("http://x.test/api/skills", { headers: { cookie, host: "x.test" } }));
    return (await r.json()).skills.map((s) => s.name);
  };

  console.log("1. Gói 70 skill");
  const big = await pack(70);
  const dry = await post(ca, big, [["dry", "1"]]);
  ok(dry.j.choices?.length === 70, "xem trước thấy đủ 70 skill", dry.j);
  const all = await post(ca, big, dry.j.choices.map((c) => ["all", c.dir]));
  ok(all.s === 200 && all.j.saved?.length === 70 && all.j.failed?.length === 0, "thêm đủ 70 trong một yêu cầu", all.j);
  ok((await mine(ca)).length === 70, "danh sách có đủ 70 skill");
  ok(all.j.saved?.every((s) => s.created && s.version === 1), "đều là skill mới, bản 1");

  console.log("2. Skill hỏng không chặn skill khác");
  const bad = await pack(3, { "bo/skills/hong/SKILL.md": "không có phần đầu" });
  const dirs = ["bo/skills/viec-1", "bo/skills/hong", "bo/skills/khong-co", "bo/skills/viec-3"];
  const mix = await post(ca, bad, dirs.map((d) => ["all", d]));
  ok(mix.j.saved?.map((s) => s.name).join() === "viec-1,viec-3", "hai skill tốt được lưu", mix.j);
  ok(mix.j.saved?.every((s) => !s.created && s.version === 2), "skill đã có thành bản mới");
  ok(mix.j.failed?.length === 2 && mix.j.failed.every((f) => f.name && f.error), "skill hỏng kèm lý do", mix.j.failed);

  console.log("3. Giới hạn vẫn giữ nguyên");
  const names = Array.from({ length: 140 }, (_, i) => ["all", `bo/skills/them-${i + 1}`]);
  const over = await post(ca, await pack(140, {}, "them"), names);
  ok(over.j.saved?.length === 130 && over.j.failed?.length === 10, "tối đa 200 skill mỗi tài khoản",
    over.j.failed?.[0]);
  const long = Array.from({ length: 201 }, (_, i) => ["all", `x${i}`]);
  ok((await post(ca, big, long)).s === 400, "không nhận danh sách quá 200");
  ok((await mine(cb)).length === 0, "tài khoản khác không thấy skill nào");
  const one = await pack(1);
  let last = 200;
  for (let i = 0; i < 61 && last === 200; i++) last = (await post(cb, one, [["all", "bo/skills/viec-1"]])).s;
  ok(last === 429, "vẫn tối đa 60 lượt tải lên mỗi giờ", last);
  ok((await post("", big, [["all", "bo/skills/viec-1"]])).s === 401, "chưa đăng nhập thì không nhận");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
