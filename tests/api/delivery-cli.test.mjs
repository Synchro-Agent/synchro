// Đường gói đăng ký (Claude Code): câu trả lời bị cắt vì chạm trần đầu ra, artifact chưa đóng, tệp nêu tên không có.
// chatPost chạy trong tiến trình với một CLI giả viết ngay ở đây; phần đăng nhập nhờ CLI giả lập chung.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeRender, openCheckbox } from "../lib/checkbox.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-dlcli-"));
// Máy dựng artifact giả: chỉ mục 11 bật nó (CODE_RUN).
const tall = [], box = await openCheckbox({ fake: await fakeRender(tall) });
Object.assign(process.env, { WS_AGENT_URL: box.url, WS_AGENT_SECRET: "x".repeat(40), APP_URL: box.url });
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "dlcli", SYNCHRO_MOCK_OFFLINE: "1",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
fs.copyFileSync("tools/mock-cli/mock-cli-common.cjs", path.join(BIN, "mock-cli-common.cjs"));
fs.copyFileSync("tools/mock-cli/claude", path.join(BIN, "login.cjs"));
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9", startMs: 0 }));
// Mỗi lượt đọc một phần tử của plan.json: các tin model viết liền nhau trong lượt (text, stop) hoặc lỗi. Như CLI thật,
// kết quả cuối ("result") chỉ mang chữ của tin cuối cùng.
fs.writeFileSync(path.join(BIN, "claude"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
if (!process.argv.includes("-p")) return require("./login.cjs");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const sid = require("crypto").randomUUID(), file = (f) => path.join(__dirname, f);
out({ type: "system", subtype: "init", session_id: sid, model: "claude-sonnet-5-5" });
const turn = (raw) => {
  fs.appendFileSync(file("asked.log"), JSON.stringify(raw) + "\\n");
  const plan = JSON.parse(fs.readFileSync(file("plan.json"), "utf8")), t = plan.shift() ?? [{ text: "?" }];
  fs.writeFileSync(file("plan.json"), JSON.stringify(plan));
  if (t.error) return out({ type: "result", subtype: "error", is_error: true, result: t.error, session_id: sid });
  for (const m of t) {
    out({ type: "stream_event", event: { type: "message_start", message: {} } });
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: m.text } } });
    if (m.tool) {
      const content_block = { type: "tool_use", id: "t1", name: "mcp__synchro__run_code", input: {} };
      out({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block } });
    }
    const delta = { stop_reason: m.stop ?? "end_turn" };
    out({ type: "stream_event", event: { type: "message_delta", delta } });
    out({ type: "assistant", message: { content: [{ type: "text", text: m.text }] } });
  }
  const capped = t.at(-1).capped && "API Error: Claude's response exceeded the 128000 output token maximum.";
  const result = capped || t.at(-1).text;
  out({ type: "result", subtype: "success", is_error: !!capped, result, session_id: sid, usage: {} });
};
if (process.argv.includes("--input-format")) {
  require("readline").createInterface({ input: process.stdin }).on("line", (l) => l.trim() && turn(l));
} else {
  let s = "";
  process.stdin.on("data", (d) => { s += d; }).on("end", () => turn(s));
}
`);
for (const f of ["claude", "login.cjs"]) fs.chmodSync(path.join(BIN, f), 0o755);
const mods = ["chatengine", "authstore", "ai/cli_auth", "caps", "artifacts", "runs", "server/runs/addmsg"];
const { chatengine: CH, authstore: AU, "ai/cli_auth": A, caps: CP, artifacts: AR, runs: RN, ...M } = await loadTs(mods);

const asked = path.join(BIN, "asked.log");
const PAGE = `<!doctype html><html><body><h1 class="tieu-de">Kế hoạch</h1><p>${"Bước tiếp theo. ".repeat(30)}</p>`
  + "</body></html>";
const OPEN = '<artifact identifier="ke-hoach" type="text/html" title="Kế hoạch">';
const arts = (t) => AR.splitArtifacts(t).filter((s) => s.kind === "art").map((s) => s.art);

try {
  const u = AU.createUser({ email: `dlcli${Date.now()}@synchro.test`, name: "D", verified: true });
  await A.startLogin("claude", u.id, "oauth");
  await A.submitCode("claude", u.id, "MOCK-CLAUDE-OK");
  await A.status("claude", u.id, { fresh: true });
  CP.setUserCaps(u.id, { art: true });
  const turn = async (plan, more = {}) => {
    fs.rmSync(asked, { force: true });
    fs.writeFileSync(path.join(BIN, "plan.json"), JSON.stringify(plan));
    const body = {
      skills: true, feature: "chat", model: "sub-claude/sonnet", noFast: true, conv: `dl-${Math.random()}`,
      messages: [{ role: "user", content: "Viết kế hoạch giúp mình" }], ...more,
    };
    const r = await CH.chatPost(body, { user: u }, { feature: "chat" });
    const calls = fs.existsSync(asked) ? fs.readFileSync(asked, "utf8").trim().split("\n").length : 0;
    return { status: r.status, calls, ...(await r.json()) };
  };
  const half = PAGE.indexOf("tieu-de") + 3;

  console.log("1. CLI tự cho model viết tiếp sau khi chạm trần đầu ra: ghép đủ cả hai tin");
  {
    const r = await turn([[
      { text: `Kế hoạch đây:\n\n${OPEN}${PAGE.slice(0, half)}`, stop: "max_tokens" },
      { text: `${PAGE.slice(half)}</artifact>\n\nXong.` },
    ]]);
    const a = arts(r.text ?? "");
    ok(r.calls === 1 && a.length === 1 && a[0].complete && a[0].content === PAGE, "artifact trọn vẹn từng ký tự", r);
    ok(r.text?.startsWith("Kế hoạch đây:") && r.text.endsWith("Xong.") && !r.gap, "lời trước và sau còn đủ", r.text);
  }
  console.log("2. Artifact chưa đóng: nhắc viết tiếp trong cùng phiên");
  {
    const first = [{ text: `${OPEN}${PAGE.slice(0, half)}` }];
    const r = await turn([first, [{ text: `${PAGE.slice(half)}</artifact>` }]]);
    ok(r.calls === 2 && arts(r.text)[0]?.content === PAGE && !r.gap, "nối liền thành bản đủ", r);
    const bad = await turn([first, { error: "invalid_request: x" }, { error: "invalid_request: x" }]);
    ok(bad.status === 200 && bad.gap?.art === "Kế hoạch" && bad.text.includes("Kế hoạch"),
      "lần viết tiếp lỗi: giữ phần đã có và nói là chưa xong", bad);
  }
  console.log("3. Nói đã tạo tệp mà không có");
  {
    const lie = [{ text: "Mình đã tạo ke-hoach.docx cho bạn." }];
    const r = await turn([lie, [{ text: "Mình chưa tạo được tệp Word." }]]);
    ok(r.calls === 2 && r.text === "Mình chưa tạo được tệp Word." && !r.gap,
      "nhắc một lần, người dùng đọc câu thật", r);
    const again = await turn([lie, lie]);
    ok(again.calls === 2 && again.gap?.files?.[0] === "ke-hoach.docx", "vẫn nói sai: báo tệp không có", again);
  }
  console.log("4. Đường nhanh (không công cụ) nói đã tạo tệp: chạy lại ở lượt đầy đủ");
  {
    const lie = [{ text: "Mình đã tạo loi-chao.docx cho bạn." }], real = [{ text: "Đây là lời chào của bạn." }];
    const r = await turn([lie, real], { noFast: undefined, messages: [{ role: "user", content: "xin chào" }] });
    ok(r.text === "Đây là lời chào của bạn." && r.calls === 2, "không giao lời hứa suông", r);
    const over = { error: "Claude AI usage limit reached|1893456000" };
    const hi = { noFast: undefined, messages: [{ role: "user", content: "xin chào" }] };
    const down = await turn([lie, over, over], hi);
    ok(down.status === 200 && down.text === lie[0].text && down.gap?.files?.[0] === "loi-chao.docx",
      "lượt đầy đủ hết hạn mức: vẫn giao câu đã viết, nói rõ thiếu tệp", down);
  }
  console.log("5. Lời nhắc ẩn về tệp hỏng: câu trả lời đã viết xong không thành lượt lỗi");
  {
    const body = `# Báo cáo\n\n${"Doanh thu quý ba tăng đều ở cả ba miền. ".repeat(20)}`;
    const long = [{ text: `${body}\n\nMình đã lưu vào bao-cao.docx.` }];
    const LIMIT = { error: "Claude AI usage limit reached|1893456000" };
    for (const [name, bad] of [["hết hạn mức", LIMIT], ["lỗi tạm thời", { error: "API Error: 500 api_error" }]]) {
      const r = await turn([long, bad, bad, bad]);
      ok(r.status === 200 && !r.error && !r.partial && r.text?.includes("Doanh thu quý ba")
        && r.gap?.files?.[0] === "bao-cao.docx", `${name}: giao câu trả lời kèm lời báo thiếu tệp`, r);
    }
    AU.db().prepare("DELETE FROM engine_turns").run();
    const auto = await turn([long, LIMIT, long, long], { model: "auto" });
    ok(auto.status === 200 && auto.calls === 2 && !/hết hạn mức/.test(auto.notice ?? "")
      && auto.text.split("# Báo cáo").length === 2, "Tự động: không đổi model để trả lời lại câu đã xong", auto);
  }
  console.log("6. Câu nhắc tới tệp người khác gửi: không gọi lại model");
  {
    const about = "Hôm qua anh Nam đã gửi bao-gia.xlsx cho công ty, tổng giá trị là 5 tỷ đồng.";
    const r = await turn([[{ text: about }], [{ text: "Câu trên nói về tệp anh Nam gửi." }]]);
    ok(r.calls === 1 && r.text === about && !r.gap, "một lần gọi, đúng câu trả lời", r);
  }
  console.log("7. Chạm trần đầu ra nhiều lần: CLI dừng với lỗi sau khi đã viết rất dài");
  {
    const part = (n) => ({ text: `Phần ${n}. ${"Nội dung chi tiết của phần này. ".repeat(20)}`, stop: "max_tokens" });
    const r = await turn([[part(1), part(2), part(3), { ...part(4), capped: true }], [{ text: "Viết lại từ đầu." }]]);
    ok(r.status === 200 && r.calls === 1 && [1, 2, 3, 4].every((n) => r.text.includes(`Phần ${n}.`)),
      "giữ đủ bốn phần, không chạy lại từ đầu", r);
    ok(r.gap?.cut === true, "nói rõ là chưa hết", r.gap);
  }
  console.log("8. Bị cắt giữa lời gọi công cụ");
  {
    const lead = { text: "Để mình ghi ra tệp.", stop: "max_tokens", tool: true };
    const r = await turn([[lead, { text: "Kết quả: doanh thu 5 tỷ." }]]);
    ok(r.text === "Kết quả: doanh thu 5 tỷ.", "lời dẫn không dính vào câu trả lời", r.text);
    const body = "Phân tích chi tiết từng miền. ".repeat(30).trim();
    const mid = body.length - 40;
    const r2 = await turn([[{ text: body.slice(0, mid), stop: "max_tokens" },
      { text: body.slice(mid), tool: true, stop: "tool_use" }, { text: "Kết luận: ổn." }]]);
    ok(r2.text === `${body}\n\nKết luận: ổn.`, "phân tích dài viết trước công cụ không mất", r2.text);
  }
  console.log("9. Bộ slide đánh số lệch: nhắc sửa, câu trả lời đã viết không mất");
  {
    const at = ["", "01 / 04", "02 / 04", "04 / 04"];
    const slides = at.map((n, i) => `<section class="slide"><h2>Phần ${i}</h2><div class="page">${n}</div></section>`);
    const deck = `<!doctype html><html><body>${slides.join("")}</body></html>`;
    const open = '<artifact identifier="pitch" type="text/html" title="Pitch">';
    const text = `Bộ slide đây.\n\n${open}${deck}</artifact>\n\nXong.`;
    const kept = await turn([[{ text }], [{ text: "<keep/>" }]]);
    ok(kept.calls === 2 && kept.text === text && !kept.gap, "model thấy không cần sửa: giữ nguyên câu trả lời", kept);
    const err = { error: "invalid_request: x" };
    const bad = await turn([[{ text }], err, err]);
    ok(bad.status === 200 && bad.calls > 1 && bad.text === text, "lần sửa hỏng: vẫn giao câu trả lời gốc", bad);
  }
  console.log("10. Trang Artifacts có sản phẩm dù không trình duyệt nào nhận câu trả lời");
  {
    const { artifactstore: ST } = await loadTs(["artifactstore"]);
    const text = `${OPEN}${PAGE}</artifact>`;
    const run = async (conv, more = {}) => {
      fs.writeFileSync(path.join(BIN, "plan.json"), JSON.stringify([[{ text }]]));
      return CH.chatExec({ skills: true, feature: "chat", model: "sub-claude/sonnet", noFast: true, conv,
        messages: [{ role: "user", content: "Viết kế hoạch giúp mình" }], ...more }, u);
    };
    const r = await run("901");
    ok(r.http === 200 && ST.getArtifactByIdent(u.id, "901", "ke-hoach")?.versions[0].content === PAGE,
      "lượt chạy ở nền xong: artifact đã lưu", r);
    await run("902", { incognito: true });
    ok(!ST.getArtifactByIdent(u.id, "902", "ke-hoach"), "Chat ẩn danh: không lưu gì");
  }

  console.log("11. Câu trả lời có bộ slide: tới người dùng trước, soát sau (như đường khóa API, rendercache.test.mjs)");
  {
    process.env.CODE_RUN = "workspace";
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const slides = (k) => Array.from({ length: 4 }, (_, i) => `<section class="slide"><h2>${k} ${i}</h2></section>`).join("");
    const deck = (k) => `Bộ slide đây.\n\n<artifact identifier="pitch" type="text/html" title="Pitch"><!doctype html>`
      + `<html><body>${slides(k)}</body></html></artifact>\n\nXong.`;
    /** Một lượt thật (sổ lượt, nhật ký). during: việc làm ngay khi có báo đã xong. */
    const live = async (plan, during) => {
      const kind = `dl${Math.random()}`, at = { runs: box.runs };
      let id = null, out, end;
      const over = new Promise((r) => { end = r; });
      RN.registerExec(kind, async () => {
        while (!id) await sleep(5);
        try { out = await turn(plan); } finally { end(); }
        return { http: 200, json: { text: "xong" } };
      });
      id = RN.startRun(u, kind, {}, `c-${kind}`);
      const off = RN.watch(id, (m) => {
        if (m.event?.kind !== "ready" || at.ready) return;
        at.ready = Date.now();
        at.shown = RN.liveText(id).text;
        const type = (t) => M["server/runs/addmsg"].addMessage(id, u, t);
        during?.({ stop: () => RN.cancelRun(id, u.id), type });
      });
      await over;
      off();
      return { ...out, runs: box.runs - at.runs, shown: at.shown, wait: Date.now() - (at.ready ?? Date.now()) };
    };
    const good = await live([[{ text: deck("Tốt") }]]);
    ok(good.text === deck("Tốt") && good.runs === 1 && /<\/artifact>/.test(good.shown ?? "") && good.calls === 1,
      "bộ slide tốt: báo đã xong rồi mới soát, dựng một lần", { ...good, text: good.text?.slice(0, 80) });
    tall.push(2);
    const fix = await live([[{ text: deck("Tràn") }], [{ text: "<keep/>" }]]);
    ok(fix.calls === 2 && fix.text === deck("Tràn") && /slide 2 TRÀN/.test(fs.readFileSync(asked, "utf8")),
      "có slide tràn: vẫn nhắc CLI sửa", { ...fix, text: fix.text?.slice(0, 80) });
    tall.length = 0;
    box.delay = 20_000;
    const stop = await live([[{ text: deck("Dừng") }]], (c) => setTimeout(c.stop, 100));
    ok(stop.text === deck("Dừng") && !stop.cancelled && stop.wait < 8000,
      "bấm Dừng trong lúc soát: nhận ngay câu trả lời đã xong", { w: stop.wait, c: stop.cancelled });
    box.delay = 3000;
    const more = await live([[{ text: deck("Thêm") }], [{ text: "Đã đổi màu." }]],
      (c) => setTimeout(() => c.type("đổi màu nền"), 100));
    ok(more.calls === 2 && /đổi màu nền/.test(fs.readFileSync(asked, "utf8")) && /Đã đổi màu\.$/.test(more.text)
      && more.text.includes("Thêm 3"), "nhắn thêm trong lúc soát: làm luôn tin mới, bộ slide không mất",
    { calls: more.calls, text: more.text?.slice(-200) });
    delete process.env.CODE_RUN;
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
} finally { box.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
