// Lượt chat có công cụ find_images, chạy thật từ lúc gửi tới CLI giả và hãng API giả (không cần máy chủ Next): công cụ
// có trong danh sách của cả hai đường, gọi được, ảnh và nguồn tới model; tắt đúng lượt; script tự đi tìm ảnh bị chặn 60
// giây còn script dựng video thì không.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { flakyVendor } from "../lib/flakyvendor.mjs";
import { file, startPicMock } from "../lib/picmock.mjs";
import { startMock } from "../../tools/mock-providers.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1200));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-picturn-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), LOG = path.join(tmp, "cli.log");
const PORT = 6100 + Math.floor(Math.random() * 180), BR = PORT + 1;
await startMock(PORT);
/** Dịch vụ chạy code giả: chỉ ghi thời hạn được giao rồi báo đã chạy hết giờ. */
const runs = [];
const agent = http.createServer(async (q, a) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/run") runs.push(JSON.parse(b));
  a.writeHead(200, { "content-type": "application/json" });
  a.end(JSON.stringify({ code: 124, out: "", err: "", timedOut: true, files: [] }));
}).listen(0, "127.0.0.1");
await new Promise((r) => agent.once("listening", r));
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "pic-turn", SYNCHRO_MODEL_CHECK: "0",
  SYNCHRO_INTERNAL_URL: `http://127.0.0.1:${BR}`, SYNCHRO_CLAUDE_POOL_MAX: "0", MOCK_BROWSER: "fake",
  CODE_RUN: "workspace", WS_AGENT_URL: `http://127.0.0.1:${agent.address().port}`,
  WS_AGENT_SECRET: "pictures-turn-test-secret-0123456789",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: `http://127.0.0.1:${PORT}` }));
// CLI giả ghi lại công cụ và lời dặn nó nhận trong lượt, rồi gọi công cụ mà câu hỏi nêu.
const cli = path.join(BIN, "claude"), src = fs.readFileSync(cli, "utf8"), HOOK = "    const ask = C.toolAsk(prompt)";
if (src.split(HOOK).length !== 2) throw new Error("CLI giả đã đổi: không thấy chỗ chèn");
fs.writeFileSync(cli, src.replace(HOOK, `    if (/#pic|Cảm ơn bạn nhé/.test(prompt)) {
      const want = C.toolAsk(prompt), got = mcpUrl ? await C.mcp(mcpUrl, want) : { tools: [] };
      require("node:fs").appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({
        tools: got.tools.map((t) => t.name), sys: SYS ?? "", got: got.result?.content ?? null }) + "\\n");
      await delta("Đã xong.");
      result({ subtype: "success", is_error: false, result: "Đã xong.", usage: {} });
      return;
    }\n${HOOK}`));

const names = Array.from({ length: 6 }, (_, i) => `Panda ${i + 1}.jpg`);
const P = await startPicMock({
  files: names.map((n) => file(n)), articles: { "en:Red panda": { files: names, lead: names[0] } },
});
const net = globalThis.fetch, PICS = /\.(?:wikipedia|wikimedia)\.org$|^api\.openverse\.org$|\.staticflickr\.com$/;
const fake = P.fetcher(() => { throw new Error("địa chỉ lạ"); });
globalThis.fetch = (u, init) => (PICS.test(new URL(String(u?.url ?? u)).hostname)
  ? fake(String(u), init ?? {}) : net(u, init));

const M = await loadTs(["chatengine", "authstore", "providers", "runs", "ai/cli_auth", "mcpbridge", "caps",
  "shared/i18n-dict"]);
const { chatengine: CH, authstore: AU, providers: PV, runs: RN, "ai/cli_auth": A, mcpbridge: MB, caps: CP } = M;
const { "shared/i18n-dict": I } = M;
http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const r = await MB.bridgeRoute(new Request(`http://x${q.url}`, {
    method: q.method, headers: { "content-type": "application/json" },
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  }), q.url.split("/").pop());
  a.writeHead(r.status, { "content-type": "application/json" });
  a.end(await r.text());
}).listen(BR, "127.0.0.1").unref();
const V = await flakyVendor(`http://127.0.0.1:${PORT}`);
await PV.saveProvider({ id: "anthropic", key: "sk-mock-0123456789", baseUrl: `${V.base}/anthropic` });

const user = (n) => {
  const u = AU.createUser({ email: `${n}@synchro.test`, name: n, verified: true });
  CP.setUserCaps(u.id, { art: true, code: true });
  return u;
};
const sub = user("sub"), api = user("api");
async function run(u, text, o = {}) {
  fs.writeFileSync(LOG, "");
  const body = { skills: true, art: true, noFast: true, messages: [{ role: "user", content: text }], ...o };
  const log = () => fs.readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).at(-1);
  // Màn hình viết mã có bộ chạy riêng: ở đây chỉ cần lượt model của nó.
  if (o.feature === "code") {
    const r = await CH.chatPost(body, { user: u }, { feature: "code" });
    return { status: r.status, j: await r.json(), ev: [], cli: log() };
  }
  const id = RN.startRun(u, "chat", body, null);
  for (let i = 0; i < 1200 && RN.getRun(id, u.id).status === "running"; i++) await sleep(50);
  const r = RN.getRun(id, u.id);
  return { status: r.status, j: r.result ?? {}, ev: r.events ?? [], cli: log() };
}
const web = (u, on) => {
  const p = AU.permsOf(u);
  AU.db().prepare("UPDATE users SET perms = ? WHERE id = ?")
    .run(JSON.stringify({ ...p, features: { ...p.features, web: on } }), u.id);
  return AU.getUser(u.id);
};
const INPUT = { queries: [{ q: "red panda", article: "en:Red panda", count: 6 }] };
const CLAUDE = { model: "sub-claude/opus" };

try {
  await A.startLogin("claude", sub.id, "oauth");
  await A.submitCode("claude", sub.id, "MOCK-CLAUDE-OK");
  await A.status("claude", sub.id, { fresh: true });

  console.log("1. Đường gói đăng ký (cầu nối MCP)");
  let r = await run(sub, `Làm trang web về gấu trúc đỏ #pic #tool=find_images #args=${JSON.stringify(INPUT)}`, CLAUDE);
  ok(r.status === "done" && r.cli?.tools.includes("find_images"), "có trong danh sách công cụ của CLI",
    { j: r.j, t: r.cli?.tools });
  ok(/<real_pictures>/.test(r.cli?.sys) && /generate_image, find_images/.test(r.cli?.sys), "lời dặn đi cùng công cụ");
  const text = r.cli?.got?.find((c) => c.type === "text")?.text ?? "";
  ok(/<pictures count="6">/.test(text) && /CC BY-SA 4\.0/.test(text) && /\/1280px-Panda/.test(text),
    "model nhận đủ địa chỉ nhúng và giấy phép", text);
  ok(r.cli?.got?.some((c) => c.type === "image" && c.mimeType === "image/jpeg"), "model nhìn thấy tấm ghép");
  const label = r.ev.find((e) => /tìm ảnh/i.test(e.text ?? ""))?.text ?? "";
  ok(/Đang tìm ảnh: red panda/.test(label), "người dùng thấy đang tìm gì", r.ev.map((e) => e.text));
  const en = (t) => I.VI2EN[t]
    ?? I.RULES_EN.map(([re, f]) => { const m = t.match(re); return m && f(m); }).find(Boolean);
  ok(en("Đang tìm ảnh: red panda") === "Looking for pictures: red panda"
    && en("6 ảnh có giấy phép mở") === "6 openly licensed pictures", "nhãn và kết quả có bản tiếng Anh");

  console.log("2. Lượt không bật");
  const off = async (name, u, o) => {
    const x = await run(u, "Làm trang web về gấu trúc đỏ #pic", { ...CLAUDE, ...o });
    ok(x.cli && !x.cli.tools.includes("find_images") && !/find_images/.test(x.cli.sys), name,
      { j: x.j, t: x.cli?.tools, s: /.{60}find_images.{40}/.exec(x.cli?.sys ?? "")?.[0] });
  };
  await off("tài khoản không được dùng web", web(sub, false));
  web(sub, true);
  await off("màn hình viết mã", AU.getUser(sub.id), { feature: "code" });
  r = await run(AU.getUser(sub.id), "Cảm ơn bạn nhé", { ...CLAUDE, noFast: undefined });
  ok(r.cli && !r.cli.tools.includes("find_images"), "đường nhanh của câu chat ngắn", r.cli?.tools);

  console.log("3. Đường khóa API");
  const key = { model: "anthropic/claude-haiku-4-5" };
  V.reset();
  V.plan.anthropic = [{ text: "Tìm ảnh.", tool: { name: "find_images", input: INPUT } }, { text: "Trang đã xong." }];
  r = await run(api, "Làm trang web về gấu trúc đỏ", key);
  const sent = V.seen[0]?.body;
  ok(r.status === "done" && sent?.tools.some((t) => t.name === "find_images"), "có trong danh sách gửi cho hãng",
    { j: r.j, t: sent?.tools.map((t) => t.name) });
  const back = JSON.stringify(V.seen[1]?.body.messages.at(-1) ?? "");
  ok(/pictures count=/.test(back) && /"type":"image"/.test(back), "kết quả và tấm ghép về tới model", back);
  V.reset();
  r = await run(web(api, false), "Làm trang web về gấu trúc đỏ", key);
  ok(V.seen.length && !V.seen[0].body.tools.some((t) => t.name === "find_images"), "không được dùng web: không có");
  web(api, true);

  console.log("4. Script tự đi tìm ảnh");
  const code = async (src, more) => {
    V.reset();
    runs.length = 0;
    const input = { language: "python", code: src, ...more };
    V.plan.anthropic = [{ text: "Chạy.", tool: { name: "run_code", input } }];
    await run(AU.getUser(api.id), "Làm trang web về gấu trúc đỏ", key);
    return { t: runs[0]?.timeout, back: JSON.stringify(V.seen[1]?.body.messages.at(-1) ?? "") };
  };
  const GET = "import requests\nrequests.get('https://commons.wikimedia.org/w/api.php')";
  let c = await code(GET, { timeout: 420 });
  ok(c.t === 60 && /use_find_images/.test(c.back), "dừng sau 60 giây, kết quả chỉ sang find_images", c);
  c = await code(`${GET}\nimport subprocess\nsubprocess.run(['ffmpeg', '-i', 'a.jpg', 'b.mp4'])`, { timeout: 600 });
  ok(c.t === 600 && !/use_find_images/.test(c.back), "script dựng video giữ nguyên 600 giây", c);
  const cite = "# Ảnh: Wikimedia Commons, https://en.wikipedia.org/wiki/Hue\nprint('tạo tệp')";
  c = await code(cite, { timeout: 300 });
  ok(c.t === 300 && !/use_find_images/.test(c.back), "script chỉ ghi nguồn ảnh: không bị coi là đi tìm ảnh", c);
  c = await code(`${GET}\nfrom pptx import Presentation\nPresentation().save('a.pptx')`, { timeout: 300 });
  ok(c.t === 300, "script dựng tệp PowerPoint giữ nguyên giới hạn", c);
  c = await code("print(1)", {});
  ok(c.t === 120 && !/use_find_images/.test(c.back), "script khác giữ mặc định 120 giây", c);
} catch (e) {
  ok(false, "lỗi bất ngờ", e.stack);
} finally {
  await P.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
