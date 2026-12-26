// Bộ skill đưa cho model (danh sách, mục lục, thư viện, gợi ý) trùng từng chữ với bản đối chiếu ghi từ mã trước khi có
// bộ nhớ đệm theo người, ở lượt đầu lẫn lượt sau, kể cả khi kho được dựng ở nền. Bản đối chiếu đổi có chủ đích (thêm
// mục lục, sửa câu chữ) thì ghi lại: UPDATE=1 node tests/api/skill-set-ref.test.mjs. Không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { cases, digest, setup } from "../lib/skillcases.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 700));
};
const FILE = "tests/fixtures/skillset.json";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-ref-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "k", SKILLS_DIR: path.join(tmp, "skills") });

try {
  const m = await loadTs(["server/chat/skillset", "authstore", "plugins", "skillstudio"]);
  const { skillSet } = m["server/chat/skillset"], users = setup(m.authstore);
  const run = async (c) => digest(await skillSet(users[c.who], { skills: true, ...c.body },
    [{ role: "user", content: c.text }], c.body.studio ?? null));
  const all = async () => { const out = []; for (const c of cases) out.push(await run(c)); return out; };
  const first = await all();
  if (process.env.UPDATE) fs.writeFileSync(FILE, `[\n${first.map((x) => `  ${JSON.stringify(x)}`).join(",\n")}\n]\n`);
  const want = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const diff = (got) => cases.map((c, i) => ({ c, got: got[i], want: want[i] }))
    .filter((x) => JSON.stringify(x.got) !== JSON.stringify(x.want));
  ok(want.length === cases.length && !diff(first).length,
    `${cases.length} lượt đầu trùng bản đối chiếu`, diff(first)[0]);
  const again = diff(await all());
  ok(!again.length, "các lượt sau dùng bản đã giữ: vẫn trùng", again[0]);
  // Kho báo đổi mà nội dung như cũ: dựng lại ở nền, kết quả không đổi.
  m.skillstudio.bumpTags();
  const built = diff(await all());
  ok(!built.length, "sau khi kho được dựng lại ở nền: vẫn trùng", built[0]);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
