// Lượt làm slide có nhóm chuẩn bị chất liệu, chạy thật từ chatPost tới CLI giả và kho ảnh giả (không cần máy chủ Next):
// - Trưởng nhóm bắt đầu khi các nhánh còn chạy, và lấy được dữ kiện, ảnh bằng team_results.
// - Thẻ của nhóm có mặt trước chữ đầu tiên của câu trả lời và kết thúc không còn nhánh nào "đang chạy":
//   xong, lỗi, dừng.
// - Câu hỏi thường và bản sửa vẫn chạy một model.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { file, startPicMock } from "../lib/picmock.mjs";
import { startMock } from "../../tools/mock-providers.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 1500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-liveteam-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), LOG = path.join(tmp, "cli.log");
const PORT = 5800 + Math.floor(Math.random() * 180), BR = PORT + 1;
await startMock(PORT);
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "liveteam-test", SYNCHRO_MODEL_CHECK: "0",
  SYNCHRO_INTERNAL_URL: `http://127.0.0.1:${BR}`, SYNCHRO_CLAUDE_POOL_MAX: "0", MCP_ALLOW_PRIVATE: "1",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: `http://127.0.0.1:${PORT}` }));
// Vai của CLI giả trong lượt này, theo lời nhắc hệ thống nó nhận: người tra cứu, người viết câu tìm ảnh, trưởng nhóm.
const DECK = `<artifact identifier="curie" type="text/html" title="Marie Curie"><!doctype html><html><head>
<style>.slide{width:1280px;height:720px}</style></head><body>${[1, 2, 3].map((i) =>
    `<section class="slide">Slide ${i}</section>`).join("\n")}</body></html></artifact>`;
fs.writeFileSync(path.join(BIN, "team.cjs"), `
const fs = require("node:fs");
const note = (who, what, x) => fs.appendFileSync(${JSON.stringify(LOG)},
  JSON.stringify({ who, what, at: Date.now(), ...(x ? { x } : {}) }) + "\\n");
module.exports = async ({ prompt, sys, delta, mcpUrl, C, out, result, sid }) => {
  const who = /người tra cứu trong Orchestra/.test(sys) ? "facts" : /Viết câu tìm ảnh/.test(sys) ? "pics"
    : /#curie/.test(prompt) ? "lead" : null;
  if (!who) return false;
  const say = async (t) => {
    await delta(t);
    out({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: t }] }, session_id: sid });
  };
  note(who, "start");
  if (who === "facts") {
    // Chỉ nộp bài khi trưởng nhóm đã bắt đầu: chạy lần lượt thì nhánh này không bao giờ xong.
    const lead = () => fs.readFileSync(${JSON.stringify(LOG)}, "utf8").includes('"lead"');
    for (let i = 0; i < 900 && !lead(); i++) await C.sleep(50);
    await C.sleep(/#slowfacts/.test(prompt) ? 60000 : 400);
    if (/#badfacts/.test(prompt)) {
      note(who, "end");
      result({ subtype: "success", is_error: true, result: "API Error: 500" });
      process.exit(1);
    }
    await say("- Sinh ngày 7/11/1867 tại Warszawa (nguồn: https://vi.wikipedia.org/wiki/Marie_Curie)\\n"
      + "- Nobel Vật lý năm 1903 (nguồn: https://www.nobelprize.org/prizes/physics/1903)");
  } else if (who === "pics") {
    await C.sleep(300);
    await say('{"queries":[{"q":"Marie Curie","article":"en:Marie Curie","count":6}]}');
  } else {
    let text = "Mình dựng ý trước. ";
    await say(text);
    if (/#stopme/.test(prompt)) { await C.sleep(30000); return true; }
    if (!/#rush/.test(prompt)) {
      out({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_team",
        name: "mcp__synchro__team_results", input: {} }] }, session_id: sid });
      const r = await C.mcp(mcpUrl, { name: "team_results", args: {} });
      note(who, "got", (r.result?.content ?? []).map((c) => c.text ?? "[ảnh]").join("\\n"));
    }
    note(who, "write");
    await say(${JSON.stringify(DECK)});
    // Còn gọi công cụ sau khi viết xong bộ slide (như lúc tự kiểm tra): bộ slide phải ở lại trên màn hình.
    out({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_more",
      name: "mcp__synchro__update_plan", input: {} }] }, session_id: sid });
    await C.mcp(mcpUrl, { name: "update_plan", args: { items: [{ content: "Soát lại", status: "done" }] } });
    await C.sleep(300);
    text = ${JSON.stringify(DECK)} + "\\n\\nBộ slide đã xong.";
    await say("\\n\\nBộ slide đã xong.");
    note(who, "end");
    result({ subtype: "success", is_error: false, result: text, usage: { input_tokens: 10, output_tokens: 10 } });
    return true;
  }
  note(who, "end");
  result({ subtype: "success", is_error: false, result: "", usage: { input_tokens: 10, output_tokens: 10 } });
  return true;
};
`);
const cli = path.join(BIN, "claude"), code = fs.readFileSync(cli, "utf8"), HOOK = "    const ask = C.toolAsk(prompt)";
if (code.split(HOOK).length !== 2) throw new Error("CLI giả đã đổi: không thấy chỗ chèn vai của nhóm");
fs.writeFileSync(cli, code.replace(HOOK, `    if (await require("./team.cjs")({ prompt, sys: SYS ?? "", delta, mcpUrl,
      C, out: C.out, result, sid })) return;\n${HOOK}`));

const names = Array.from({ length: 6 }, (_, i) => `Curie ${i + 1}.jpg`);
const P = await startPicMock({
  files: names.map((n) => file(n)), articles: { "en:Marie Curie": { files: names, lead: names[0] } }, delay: 20,
});
// Kho ảnh thật không được gọi tới: mọi địa chỉ của chúng đi về kho giả.
const net = globalThis.fetch, PICS = /\.(?:wikipedia|wikimedia)\.org$|^api\.openverse\.org$|\.staticflickr\.com$/;
const fake = P.fetcher(() => { throw new Error("địa chỉ lạ"); });
globalThis.fetch = (u, init) =>
  (PICS.test(new URL(String(u?.url ?? u)).hostname) ? fake(String(u), init ?? {}) : net(u, init));

const M = await loadTs(["chatengine", "authstore", "runs", "ai/cli_auth", "mcpbridge", "shared/artifacts"]);
const { authstore: AU, runs: RN, "ai/cli_auth": A, mcpbridge: MB, "shared/artifacts": AR } = M;
http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const b = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await MB.bridgeRoute(new Request(`http://x${q.url}`, {
    method: q.method, headers: { "content-type": "application/json" }, body: b,
  }), q.url.split("/").pop());
  a.writeHead(r.status, { "content-type": "application/json" });
  a.end(await r.text());
}).listen(BR, "127.0.0.1").unref();

/** Tài khoản có gói Claude. Mỗi phần một tài khoản: gói giả cũng hết dần hạn mức theo số lượt. */
let user = null;
async function account(name) {
  user = AU.createUser({ email: `${name}@synchro.test`, name, verified: true });
  await A.startLogin("claude", user.id, "oauth");
  await A.submitCode("claude", user.id, "MOCK-CLAUDE-OK");
  await A.status("claude", user.id, { fresh: true });
}
let n = 0;
/** Một lượt; seen: thứ tự sự kiện trình duyệt nhận (thẻ nhóm, chữ). */
async function run(text, o = {}, during) {
  fs.writeFileSync(LOG, "");
  const body = {
    skills: true, art: true, messages: [{ role: "user", content: text }], model: "sub-claude/opus", ...o,
  };
  const t0 = Date.now(), id = RN.startRun(user, "chat", body, `c-team-${++n}`), seen = [];
  // Chữ trên màn hình, ghép như trình duyệt; lost: số lần bộ slide đã hiện đủ rồi lại biến mất.
  let s = 0, view = "", had = false, lost = 0;
  const off = RN.watch(id, (m) => {
    if (m.delta) {
      if (m.delta.reset || m.delta.s !== s) view = "";
      s = m.delta.s; view += m.delta.t ?? "";
      const has = view.includes("</artifact>");
      if (had && !has) lost++;
      had ||= has;
    }
    if (m.delta?.t) seen.push({ k: "text", at: Date.now() - t0, t: m.delta.t });
    if (m.event?.kind === "orch") seen.push({ k: "orch", at: Date.now() - t0, s: JSON.parse(m.event.text) });
  });
  await during?.(id);
  for (let i = 0; i < 900 && RN.getRun(id, user.id).status === "running"; i++) await sleep(50);
  off?.();
  const r = RN.getRun(id, user.id);
  const cards = r.events.filter((e) => e.kind === "orch").map((e) => JSON.parse(e.text));
  const log = fs.readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const at = (who, what) => log.find((l) => l.who === who && l.what === what)?.at;
  return { status: r.status, j: r.result ?? {}, cards,
    last: r.result?.orchestra ?? cards.at(-1), log, at, seen, had, lost,
    ms: Date.now() - t0, notes: r.events.filter((e) => e.kind === "note").map((e) => e.text) };
}
const open = (s) => (s?.tasks ?? []).filter((t) => t.status === "run" || t.status === "wait").length;
const status = (s) => Object.fromEntries((s?.tasks ?? []).map((t) => [t.id, t.status]));
const ASK = "Làm bộ slide 10 trang về cuộc đời và sự nghiệp của Marie Curie #curie";

try {
  await account("song-song");
  for (const [name, model] of [["Người dùng chọn model", "sub-claude/opus"], ["Tự động", "auto"]]) {
    console.log(`1. ${name}: nhóm và trưởng nhóm chạy cùng lúc`);
    const r = await run(ASK, { model });
    ok(r.status === "done" && AR.splitArtifacts(r.j.text ?? "").filter((g) => g.kind === "art").length === 1,
      "lượt xong, đúng một bộ slide", { r: r.j, n: r.notes });
    ok(r.had && !r.lost, "bộ slide viết xong ở lại trên màn hình khi model còn gọi công cụ",
      { had: r.had, lost: r.lost });
    ok(r.at("lead", "start") < r.at("facts", "end") && r.at("facts", "start") < r.at("lead", "got"),
      "trưởng nhóm bắt đầu khi nhánh dữ kiện còn chạy", r.log);
    const got = r.log.find((l) => l.what === "got")?.x ?? "";
    ok(/7\/11\/1867/.test(got) && /\.wikimedia\.org/.test(got), "team_results giao đủ dữ kiện và ảnh", got);
    const card = r.seen.findIndex((x) => x.k === "orch"), word = r.seen.findIndex((x) => x.k === "text");
    ok(card >= 0 && card < word, "thẻ có trước chữ đầu tiên", r.seen.slice(0, 3));
    ok(r.seen[card]?.s.kind === "material" && open(r.seen[card].s) === 2, "thẻ đầu tiên: hai nhánh đang chạy",
      r.seen[card]);
    ok(r.last && !open(r.last) && status(r.last).f1 === "done" && status(r.last).p1 === "done",
      "xong: không nhánh treo", r.last);
    const t = r.last?.tasks ?? [];
    ok(t[0]?.got?.facts === 2 && t[0].got.sources === 2 && t[1]?.got?.images === 6, "thẻ ghi số thật", t);
    ok(r.notes.some((x) => /^Orchestra · \d model · trưởng nhóm .+ thiết kế và viết$/.test(x)), "dòng ghi chú",
      r.notes);
    console.log(`  thẻ hiện sau ${r.seen[card]?.at} ms, cả lượt ${r.ms} ms`);
  }

  console.log("2. Nhánh lỗi, nhánh chậm, lượt dừng");
  await account("nhanh-loi");
  let r = await run(`${ASK} #badfacts`);
  ok(r.status === "done" && /Bộ slide đã xong/.test(r.j.text ?? "") && status(r.last).f1 === "fail" && !open(r.last),
    "nhánh dữ kiện hỏng: lượt vẫn xong", { s: r.last, j: r.j });
  ok(/không lấy được: dữ kiện/i.test(r.log.find((l) => l.what === "got")?.x ?? ""), "trưởng nhóm được báo phần thiếu",
    r.log);
  r = await run(`${ASK} #slowfacts #rush`);
  ok(r.status === "done" && status(r.last).f1 === "skip" && !r.at("facts", "end") && !open(r.last),
    "trưởng nhóm viết luôn: nhánh còn chạy bị dừng, không ai chờ nó", { ms: r.ms, s: r.last });
  await account("bam-dung");
  r = await run(`${ASK} #slowfacts #stopme`, {}, async (id) => {
    for (let i = 0; i < 900 && !fs.readFileSync(LOG, "utf8").includes('"lead"'); i++) await sleep(50);
    RN.cancelRun(id, user.id);
  });
  ok(r.last && !open(r.last), "bấm Dừng: không nhánh nào còn chạy", { st: r.status, s: r.last, c: r.cards.length,
    j: r.j, l: r.log });

  ok(r.j.cancelled && Object.values(status(r.last)).every((x) => x === "skip" || x === "done"),
    "thẻ ghi rõ phần chưa làm", { st: status(r.last), j: r.j });

  console.log("3. Lượt chạy một model như trước");
  for (const q of ["Marie Curie sinh năm nào? #curie", "Sửa slide 3 cho ngắn lại #curie #rush",
    "Dịch đoạn này sang tiếng Anh: Marie Curie là nhà khoa học #curie #rush"]) {
    r = await run(q);
    ok(r.status === "done" && !r.cards.length && !r.log.some((l) => l.who !== "lead"), q.slice(0, 40),
      { c: r.cards.length, l: r.log, j: r.j });
  }
} catch (e) {
  ok(false, "lỗi bất ngờ", e.stack);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
