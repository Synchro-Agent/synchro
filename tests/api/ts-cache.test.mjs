// Bản dịch tạm của tests/lib/ts.mjs: tiến trình thoát thì dọn bản của mình, tiến trình bị giết giữa chừng thì tiến trình
// sau dọn hộ, và không bao giờ đụng bản của tiến trình còn chạy (các bài thử chạy song song). Không cần máy chủ.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sleep } from "../lib/wait.mjs";

const CACHE = path.join(process.cwd(), "node_modules", ".cache"), TAG = `tscache${process.pid}`;
const dirs = () => fs.readdirSync(CACHE).filter((d) => d.startsWith(`synchro-ts-${TAG}-`));
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 600));
};
// Bài thử con: nạp mã, báo sẵn sàng, chờ một dòng ở stdin, nạp tiếp một mô-đun của bản dịch rồi thoát.
const CODE = `const T = await import("./tests/lib/ts.mjs");
  await T.loadTs(["shared/steer"]);
  console.log("sẵn sàng");
  await new Promise((r) => process.stdin.once("data", r));
  await import(T.madeDirs[0] + "/shared/steer.mjs?lần=2");
  console.log("nạp lại được");
  process.exit(0);`;
const start = async () => {
  const p = spawn(process.execPath, ["--input-type=module", "-e", CODE],
    { env: { ...process.env, SYNCHRO_TS_TAG: TAG }, stdio: ["pipe", "pipe", "inherit"] });
  const c = { p, out: "", gone: new Promise((r) => { p.once("exit", r); }) };
  p.stdout.on("data", (x) => { c.out += x; });
  await Promise.race([c.gone, (async () => { while (!c.out.includes("sẵn sàng")) await sleep(20); })()]);
  return c;
};
const go = async (c) => { c.p.stdin.write("đi\n"); await c.gone; return c.out.includes("nạp lại được"); };

try {
  const all = await Promise.all(Array.from({ length: 4 }, start));
  ok(dirs().length === 4, "bốn bài chạy song song: mỗi bài một thư mục", dirs());
  const [a, b, c, d] = all;
  ok(await go(a), "bài thứ nhất chạy hết");
  ok(dirs().length === 3, "bài thoát thì bản dịch của nó hết", dirs());
  b.p.kill("SIGKILL");
  await b.gone;
  ok(dirs().length === 3, "bài bị giết: còn sót lại (không kịp dọn)", dirs());
  const late = await start();
  ok(dirs().length === 3, "bài sau dọn hộ bản của bài đã chết, không đụng bản đang dùng", dirs());
  ok((await Promise.all([c, d, late].map(go))).every(Boolean), "các bài còn chạy vẫn nạp được mã của mình");
  ok(!dirs().length, "xong hết: không còn thư mục nào", dirs());
} finally {
  for (const x of dirs()) fs.rmSync(path.join(CACHE, x), { recursive: true, force: true });
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
