// Kho skill dựng ở nền: máy chủ vẫn phục vụ người khác trong lúc dựng, nhiều lượt chờ chung một lần dựng, kho chỉ hết
// hạn thì dùng ngay bản đang có, kho vừa đổi thì lượt sau thấy bản mới; bộ skill của mỗi người giữ riêng, có trần, và
// bỏ hết khi máy sắp hết RAM. Tự chạy được, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { seedSkills } from "../lib/skillkho.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-build-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "k", SKILLS_DIR: path.join(tmp, "skills") });
const builds = [], log = console.log;
console.log = (...a) => { if (String(a[0]).startsWith("[timing] skills rebuild")) builds.push(a[0]); else log(...a); };
const until = async (f, ms = 60_000) => {
  for (const t = Date.now(); !f() && Date.now() - t < ms;) await sleep(10);
  return f();
};

try {
  const m = await loadTs(["server/chat/skillset", "authstore", "plugins", "skillstudio"]);
  const { skillSet, warmSkillSet } = m["server/chat/skillset"], A = m.authstore, G = globalThis;
  const user = (n) => A.createUser({ email: `${n}@build.test`, name: n, verified: true });
  const a = user("a"), b = user("b");
  seedSkills(A.db(), { every: 5, uid: a.id });
  const ask = (u, text = "tối ưu SEO cho website") =>
    skillSet(u, { skills: true }, [{ role: "user", content: text }], null);
  /** Chạy f, đếm số lần việc khác của máy chủ được chạy xen vào. */
  const during = async (f) => {
    let n = 0, on = true;
    const tick = () => { if (on) { n++; setImmediate(tick); } };
    setImmediate(tick);
    const r = await f();
    on = false;
    return { n, r };
  };

  console.log("1. Kho dựng từng lát, nhiều lượt chờ chung một lần dựng");
  const cold = await during(() => Promise.all([ask(a), ask(b), ask(a)]));
  // Dựng một mạch thì là 0. Lát chia theo thời gian nên máy càng nhanh càng ít lát, không đòi con số lớn.
  ok(cold.n >= 3, "việc khác chạy xen được trong lúc dựng", cold.n);
  ok(builds.length === 1, "ba lượt cùng lúc chỉ dựng một lần", builds);
  const [ra, rb] = cold.r;
  ok(ra.known.has("brand-voice") && !rb.known.has("brand-voice"), "thư viện riêng chỉ chủ của nó thấy");

  console.log("2. Bộ skill của một người dùng lại ở lượt sau, không lẫn sang người khác");
  const a2 = await ask(a, "phân tích dữ liệu"), b2 = await ask(b);
  ok(a2.list === (await ask(a)).list && b2.list !== a2.list, "cùng người thì cùng một bản, khác người khác bản");
  A.db().prepare("INSERT OR REPLACE INTO plugin_prefs (user_id, plugin_id, enabled, everywhere) VALUES (?, ?, 0, NULL)")
    .run(a.id, "pl_two");
  ok(!(await ask(a)).known.has("csv-clean") && (await ask(b)).known.has("csv-clean"),
    "tắt một thư viện: lượt sau của người đó không còn, người khác vẫn có");

  console.log("3. Hết hạn 6 giờ: dùng ngay bản cũ, bản mới dựng ở nền");
  const old = G.__plCache, n0 = builds.length;
  old.at -= 7 * 3600_000;
  const late = await ask(b);
  ok(late.list === (await ask(b)).list && G.__plCache === old, "lượt không chờ dựng lại");
  ok(await until(() => G.__plCache !== old && builds.length === n0 + 1), "bản mới tới sau, dựng đúng một lần", builds);

  console.log("4. Kho vừa đổi");
  const n1 = builds.length;
  A.db().prepare(`INSERT INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report)
    SELECT 'moi', plugin_id, 'zz-vua-cai', 'Vừa cài', body, '', '[]', report FROM plugin_skills LIMIT 1`).run();
  m.skillstudio.bumpTags();
  ok((await ask(b)).known.has("zz-vua-cai"), "lượt ngay sau đó thấy skill mới");
  ok(builds.length === n1 + 1, "chỉ dựng một lần", builds);
  m.skillstudio.bumpTags();
  ok(await until(() => builds.length === n1 + 2), "không ai hỏi thì vẫn dựng sẵn ở nền", builds);
  const ready = await during(() => ask(b));
  ok(builds.length === n1 + 2 && ready.r.known.has("zz-vua-cai"), "lượt sau dùng bản dựng sẵn");

  console.log("5. Có trần, và nhường RAM");
  for (let i = 0; i < 16; i++) await ask(user(`u${i}`));
  const kept = () => [...G.__plCache.memo.keys()].length;
  ok(kept() === 12, "giữ bộ skill của 12 người dùng gần nhất", kept());
  const free = os.freemem, plat = Object.getOwnPropertyDescriptor(process, "platform");
  os.freemem = () => 500 * 1048576;
  Object.defineProperty(process, "platform", { value: "linux" });
  const low = await ask(b), n2 = builds.length;
  ok(low.known.has("zz-vua-cai") && low.route.includes("skill_routing"), "sắp hết RAM: lượt vẫn đủ skill và gợi ý");
  await warmSkillSet(a);
  await ask(a);
  ok(kept() === 0, "sắp hết RAM: không giữ bộ skill của ai", kept());
  m.skillstudio.bumpTags();
  await sleep(400);
  ok(builds.length === n2, "sắp hết RAM: không dựng thêm bản thứ hai ở nền", builds);
  ok((await ask(b)).known.has("zz-vua-cai"), "lượt cần tới thì tự dựng như trước");
  os.freemem = free;
  Object.defineProperty(process, "platform", plat);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
