// Antigravity 1.5.x chặn công cụ của Synchro (lỗi trên máy chủ 9/12: "McpSynchroRunCode"): matcher của hook PreToolUse
// so với tên loại bước ("mcp_tool"), không phải tên công cụ. Tự chạy được, không cần dev:mock. Kiểm:
// 1. Matcher chỉ khớp bước MCP (và tìm web khi bật): bước dựng sẵn khác giữ chính sách mặc định của agy. Đoạn hook cho
//    phép đúng công cụ của máy chủ "synchro", từ chối công cụ khác kể cả khi tham số có chữ "mcp_synchro_", ghi lại
//    conversationId.
// 2. CLI giả lập theo 1.5.x: hook mới để run_code tới cầu nối; hook cũ làm run_code bị chặn (đúng lỗi trên máy chủ).
// 3. agy đứng chờ sau lời từ chối (như 1.5.22): lượt dừng trong vài giây, không phải 10 phút.
// 4. Dòng khởi động của nhật ký không phải hoạt động; bước MCP bắt đầu (hook ghi mã phiên) mới là hoạt động và mã
//    phiên. Lượt có công cụ vẫn xem được tệp đính kèm và tạo ảnh bằng agy.
// 5. Lời nhắc / thông báo lỗi khi bị chặn; thời gian thử bản CLI mới tính lượt bị chặn là lỗi; việc phụ chạy được
//    không tính, lỗi của việc phụ vẫn tính.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 800));
};
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-agyhook-")));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, {
  DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, SYNCHRO_ENGINE_USER: "", DATA_KEY: "agyhook-test",
  SYNCHRO_AGY_PEEK_MS: "300",
});
delete process.env.SYNCHRO_ENGINE_BWRAP;
fs.mkdirSync(BIN, { recursive: true });
fs.mkdirSync(path.join(DATA, "engine-tokens"), { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9" }));
const BR = 4700 + Math.floor(Math.random() * 300);
process.env.SYNCHRO_INTERNAL_URL = `http://127.0.0.1:${BR}`;
const M = await loadTs(["ai/cli_engines", "ai/cli_auth", "mcpbridge", "stall", "ai/cliupdate", "authstore"]);
const { "ai/cli_engines": E, "ai/cli_auth": A, mcpbridge: MB, stall: ST, "ai/cliupdate": CU, authstore: AS } = M;
const srv = http.createServer(async (q, a) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const headers = { "content-type": "application/json", accept: q.headers.accept ?? "" };
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const req = new Request(`http://x${q.url}`, { method: q.method, headers, body });
  const r = await MB.bridgeRoute(req, q.url.split("/").pop());
  a.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" });
  a.end(await r.text());
}).listen(BR, "127.0.0.1");
srv.unref();

/** Chạy lệnh của hook như agy (sh -c, thư mục của hooks.json, JSON trên stdin). */
const runHook = (hookJson, payload, cwd) => {
  const cmd = Object.values(JSON.parse(hookJson))[0].PreToolUse[0].hooks[0].command;
  const input = typeof payload === "string" ? payload : JSON.stringify(payload);
  const r = spawnSync("/bin/sh", ["-c", cmd], { cwd, input, encoding: "utf8" });
  try { return JSON.parse(r.stdout).decision; } catch { return `bad:${r.stdout}${r.stderr}`; }
};
const call = (name, args = {}) => ({ toolCall: { id: "t1", name, args } });

try {
  console.log("1. Hook của Synchro quyết định theo công cụ thật");
  {
    const dir = fs.mkdtempSync(path.join(tmp, "hook-"));
    const h = E.AGY_HOOK(false), hw = E.AGY_HOOK(true);
    const mcp = (ServerName, ToolName) => ({
      conversationId: "conv-12345678", ...call("mcp_tool", { ServerName, ToolName }),
    });
    const hit = (hk, step) => new RegExp(`^(?:${JSON.parse(hk)["synchro-bridge"].PreToolUse[0].matcher})$`).test(step);
    ok(["mcp_tool", "CallMcpTool", "mcp_synchro_run_code"].every((st) => hit(h, st)),
      "matcher khớp bước MCP (agy 1.5.x so matcher với loại bước mcp_tool, giữ tên của 1.4.x)");
    ok(["view_file", "generate_image", "run_command", "search_web"].every((st) => !hit(h, st)) && hit(hw, "search_web"),
      "bước dựng sẵn không qua hook (giữ chính sách mặc định của agy); tìm web chỉ khi bật");
    ok(runHook(h, mcp("synchro", "run_code"), dir) === "allow", "công cụ MCP của máy chủ synchro: cho phép");
    ok(fs.readFileSync(path.join(dir, "synchro-conv"), "utf8") === "conv-12345678",
      "ghi lại conversationId cho Synchro (cắt / nối tiếp giữa lượt)");
    ok(runHook(h, mcp("github", "create_issue"), dir) === "ask", "công cụ MCP của máy chủ khác: không cho");
    const names = ["McpSynchroRunCode", "mcp_synchro_run_code"].map((n) => runHook(h, call(n), dir));
    ok(names.every((d) => d === "allow"),
      "tên công cụ kiểu 1.4.x / tên xác nhận của 1.5.x vẫn được nhận");
    const sneaky = call("run_command", { CommandLine: "cat ~/.ssh/id_rsa # mcp_synchro_bash",
      name: "mcp_synchro_bash" });
    ok(runHook(h, sneaky, dir) === "ask", "công cụ dựng sẵn bị chặn kể cả khi tham số có chữ mcp_synchro_");
    const web = call("search_web", { Query: "x" });
    ok(runHook(h, web, dir) === "ask" && runHook(hw, web, dir) === "allow",
      "tìm web của agy chỉ được khi người dùng bật");
    const locked = fs.mkdtempSync(path.join(tmp, "hook-ro-"));
    fs.chmodSync(locked, 0o500);
    ok(runHook(h, mcp("synchro", "run_code"), locked) === "allow",
      "không ghi được mã phiên (đĩa đầy, thiếu quyền): vẫn cho phép công cụ của Synchro");
    ok(runHook(h, "không phải json", dir) === "ask", "stdin hỏng: không cho phép");
  }

  // Tài khoản agy giả lập, cầu nối thật của Synchro.
  const U = "agyhook";
  const dir = path.join(HOME, "logins", "agy", U);
  const tok = path.join(dir, ".gemini/antigravity-cli/antigravity-oauth-token");
  fs.mkdirSync(path.dirname(tok), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tok, "{}");
  fs.writeFileSync(path.join(DATA, "engine-tokens", `agy-${U}.login`), "1");
  A.forget("agy", U);
  const env = A.engineEnv("agy", U), work = path.join(HOME, "work", U);
  fs.mkdirSync(work, { recursive: true });
  const tools = [{ name: "run_code", description: "", input_schema: {} }];
  let calls = 0;
  const run = async () => { calls++; return { content: "đã chạy code", is_error: false }; };
  const bridge = MB.openBridge({ uid: U, tools, call: run });
  const mcpOf = { url: bridge.url, alive: bridge.alive, onPark: bridge.onPark };
  const turn = async (prompt) => {
    const ev = [], t0 = Date.now();
    for await (const e of new E.AntigravityEngine().runTurn({ prompt, env, workdir: work, mcp: mcpOf })) {
      ev.push({ ...e, at: Date.now() - t0 });
    }
    const final = ev.find((e) => e.kind === "final"), err = ev.find((e) => e.kind === "error");
    return { ev, ms: Date.now() - t0, final, err };
  };

  console.log("2. CLI giả lập theo 1.5.x: run_code tới cầu nối");
  {
    const r = await turn("#tool=run_code #args={\"code\":\"print(1)\"}");
    ok(calls === 1 && /đã chạy code/.test(r.final?.text ?? "") && !r.final?.denied,
      "run_code tới cầu nối của Synchro, không bị chặn", r.final ?? r.err);
    ok(r.ev.some((e) => e.kind === "session"), "có mã phiên", r.ev.map((e) => e.kind));
  }

  console.log("3. Hook cũ (matcher mcp_synchro_.*) trên agy 1.5.x: đúng lỗi trên máy chủ");
  {
    const allow = "cat >/dev/null; printf '{\"decision\":\"allow\"}'";
    const group = { matcher: "mcp_synchro_.*|CallMcpTool", hooks: [{ type: "command", command: allow, timeout: 10 }] };
    const cfg = path.join(dir, ".gemini/config");
    fs.mkdirSync(cfg, { recursive: true });
    const servers = { mcpServers: { synchro: { serverUrl: bridge.url } } };
    fs.writeFileSync(path.join(cfg, "mcp_config.json"), JSON.stringify(servers));
    fs.writeFileSync(path.join(cfg, "hooks.json"), JSON.stringify({ "synchro-bridge": { PreToolUse: [group] } }));
    const before = calls, log = path.join(work, "old.log");
    // Chạy thẳng CLI giả lập với cấu hình cũ (runTurn ghi hook mới). Bất đồng bộ: cầu nối chạy trong tiến trình này.
    await new Promise((done) => {
      const args = ["--output-format", "json", "--log-file", log, "-p", "#tool=run_code"];
      const opt = { env: { ...process.env, ...env }, cwd: work, stdio: "ignore" };
      spawn(path.join(BIN, "agy"), args, opt).on("close", done);
    });
    const logText = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    ok(calls === before && /soft-denying tool confirmation "McpSynchroRunCode"/.test(logText),
      "hook cũ: run_code bị chặn với tên McpSynchroRunCode", logText.slice(-300));
    fs.rmSync(path.join(cfg, "hooks.json"));
    fs.rmSync(path.join(cfg, "mcp_config.json"));
  }

  console.log("3b. Hook trả allow nhưng không có luật quyền: đúng lỗi của agy 1.5.27 trên máy chủ; có luật thì chạy");
  {
    const cfg = path.join(dir, ".gemini/config");
    const servers = { mcpServers: { synchro: { serverUrl: bridge.url } } };
    fs.writeFileSync(path.join(cfg, "mcp_config.json"), JSON.stringify(servers));
    fs.writeFileSync(path.join(cfg, "hooks.json"), E.AGY_HOOK(false));
    const raw = async (extra, name) => {
      const before = calls, log = path.join(work, `${name}.log`);
      await new Promise((done) => {
        const args = ["--output-format", "json", "--log-file", log, ...extra, "-p", "#tool=run_code"];
        spawn(path.join(BIN, "agy"), args, { env: { ...process.env, ...env }, cwd: work, stdio: "ignore" })
          .on("close", done);
      });
      return { ran: calls - before, log: fs.readFileSync(log, "utf8") };
    };
    const no = await raw([], "norule"), yes = await raw(["--settings", E.AGY_SETTINGS], "rule");
    ok(no.ran === 0 && /soft-denying tool confirmation "McpSynchroRunCode"/.test(no.log),
      "chỉ có hook: run_code vẫn bị chặn", no.log.slice(-200));
    ok(yes.ran === 1 && !/soft-denying/.test(yes.log), "thêm luật của lượt: run_code chạy", yes.log.slice(-200));
    const allow = JSON.parse(E.AGY_SETTINGS).permissions.allow;
    ok(allow.length === 1 && allow[0] === "mcp(synchro/*)", "luật chỉ mở máy chủ MCP của Synchro, không mở gì khác",
      allow);
    const other = await raw(["--settings", '{"permissions":{"allow":["mcp(github/*)"]}}'], "other");
    ok(other.ran === 0, "(đối chứng) luật của máy chủ khác không mở công cụ của Synchro");
    fs.rmSync(path.join(cfg, "hooks.json"));
    fs.rmSync(path.join(cfg, "mcp_config.json"));
  }

  console.log("3c. Lượt không nối công cụ của Synchro không được thêm quyền; công cụ bị chặn để lại một dòng nhật ký");
  {
    const bare = path.join(BIN, "agy"), keep = fs.readFileSync(bare);
    const seen = path.join(tmp, "args.json");
    fs.writeFileSync(bare, `#!${process.execPath}\nrequire("fs").writeFileSync(${JSON.stringify(seen)}, `
      + 'JSON.stringify(process.argv.slice(2)));console.log(JSON.stringify({status:"SUCCESS",response:"ok"}))\n');
    for await (const e of new E.AntigravityEngine().runTurn({ prompt: "chào", env, workdir: work })) void e;
    fs.writeFileSync(bare, keep);
    const args = JSON.parse(fs.readFileSync(seen, "utf8"));
    ok(args.includes("-p") && !args.includes("--settings"), "lượt không công cụ: không có luật quyền", args);

    const warn = console.warn, lines = [];
    console.warn = (...x) => lines.push(x.join(" "));
    try { await turn("#tool=run_code [mock:deny] bí mật của người dùng"); } finally { console.warn = warn; }
    const line = lines.find((l) => l.includes("[agy]") && l.includes("run_command")) ?? "";
    ok(line && !line.includes("bí mật") && line.length < 300, "nhật ký có tên công cụ bị chặn, không có nội dung",
      lines);
  }

  console.log("4. Bị chặn rồi agy đứng chờ (1.5.22): dừng ngay, không chờ 10 phút");
  {
    const r = await turn("#tool=run_code [mock:denyall] [mock:denyhang]");
    ok(r.final?.denied?.includes("run_command") && r.ms < 8000, `lượt dừng sau ${r.ms} ms, kèm công cụ bị chặn`,
      { ms: r.ms, final: r.final, err: r.err });
  }

  console.log("5. Nhật ký khởi động không phải hoạt động; bước MCP bắt đầu thì có hoạt động và mã phiên");
  {
    const r = await turn("#tool=run_code [mock:slowtool=1800] [mock:slowafter=1500]");
    const acts = r.ev.filter((e) => e.kind === "activity"), fin = r.ev.find((e) => e.kind === "final");
    ok(acts.length === 1 && acts[0].at >= 1500 && acts[0].at < fin.at - 500,
      "dòng khởi động (file_watcher) không tính; hoạt động khi bước công cụ bắt đầu, trước khi CLI xong",
      acts.map((e) => e.at));
    const sess = r.ev.filter((e) => e.kind === "session");
    ok(sess.length >= 1 && sess[0].at < fin.at - 500 && /đã chạy code/.test(fin.text),
      "mã phiên (hook ghi) tới trước khi CLI xong, công cụ vẫn chạy", { sess, fin });
    const rr = [], t0 = Date.now();
    const resumed = { prompt: "#tool=run_code [mock:slowtool=1200]", env, workdir: work, mcp: mcpOf,
      sessionId: "conv-resume-1234" };
    for await (const e of new E.AntigravityEngine().runTurn(resumed)) rr.push({ ...e, at: Date.now() - t0 });
    ok(!rr.some((e) => e.kind === "session" && e.at < 1000),
      "lượt nối tiếp chưa tới bước MCP: chưa báo mã phiên (chưa chắc agy đã đọc yêu cầu mới)",
      rr.map((e) => [e.kind, e.at]));
  }

  console.log("5b. Lượt có công cụ: xem tệp đính kèm và tạo ảnh của agy không bị chặn");
  {
    const img = path.join(work, "anh-dinh-kem.png");
    fs.writeFileSync(img, Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex"));
    const r = await turn(`<attachments>\n1. ${img} (image/png)\n</attachments>\n#media #tool=run_code mô tả ảnh`);
    ok(!r.final?.denied && /view_file/.test(r.final?.text ?? "") && !/bị chặn/.test(r.final?.text ?? ""),
      "agy mở được tệp đính kèm bằng view_file", r.final ?? r.err);
    const n = await turn("#tool=run_code [mock:nativeimage] vẽ quả táo");
    ok(!n.final?.denied && /native_/.test(n.final?.text ?? ""), "agy tự tạo ảnh được trong lượt chat có công cụ",
      n.final ?? n.err);
    // Đối chứng: hook khớp mọi bước (bản trước của bản sửa này) thì CLI giả lập chặn view_file như agy thật.
    const all = E.AGY_HOOK(false).replace(/"matcher":"[^"]*"/, '"matcher":".*"');
    ok(runHook(all, call("view_file", { AbsolutePath: img }), work) === "ask",
      "(đối chứng) hook trả \"ask\" cho view_file");
    const cfg = path.join(dir, ".gemini/config"), log = path.join(work, "all.log");
    fs.mkdirSync(cfg, { recursive: true });
    fs.writeFileSync(path.join(cfg, "hooks.json"), all);
    await new Promise((done) => {
      const args = ["--output-format", "json", "--log-file", log, "-p",
        `<attachments>\n1. ${img} (image/png)\n</attachments>\n#media`];
      const opt = { env: { ...process.env, ...env }, cwd: work, stdio: "ignore" };
      spawn(path.join(BIN, "agy"), args, opt).on("close", done);
    });
    const logText = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    ok(/soft-denying tool confirmation "view_file"/.test(logText),
      "(đối chứng) matcher \".*\": CLI giả lập chặn view_file, đúng lỗi bản sửa này tránh", logText.slice(-300));
    fs.rmSync(path.join(cfg, "hooks.json"));
  }

  console.log("6. Lời nhắc và thông báo khi agy chặn công cụ");
  {
    ok(ST.deniedNudge(["McpSynchroRunCode"]) === null && ST.deniedNudge(["mcp_tool"]) === null,
      "công cụ của Synchro bị chặn: không nhắc model (nhắc vô ích)");
    const n = ST.deniedNudge(["run_command", "McpSynchroBash"]) ?? "";
    ok(/run_command/.test(n) && !/McpSynchroBash/.test(n) && !/mcp_synchro_browser/.test(n),
      "công cụ dựng sẵn bị chặn: nhắc, không kể tên công cụ của Synchro theo một cách đặt tên cố định", n);
    const e = ST.deniedError(["McpSynchroRunCode"]);
    ok(/chọn model khác/.test(e) && /của Synchro/.test(e), "báo rõ công cụ của Synchro bị chặn", e);
  }

  console.log("6b. Tin nhắn thêm giữa lượt: cắt sau công cụ khi đã có mã phiên, nối tiếp đúng hội thoại");
  {
    const ctl = new AbortController(), ev = [];
    let conv = "", acts = 0;
    const req = { prompt: "#tool=run_code [mock:slowafter=4000] làm báo cáo", env, workdir: work, mcp: mcpOf };
    for await (const e of new E.AntigravityEngine().runTurn({ ...req, signal: ctl.signal })) {
      ev.push(e);
      if (e.kind === "session") conv = e.id;
      if (e.kind === "activity") acts++;
      // Như clisteer: bước MCP đã bắt đầu (hoạt động, mã phiên do hook ghi) thì cắt.
      if (conv && acts >= 1 && !ctl.signal.aborted) ctl.abort();
    }
    ok(conv && ctl.signal.aborted && !ev.some((e) => e.kind === "final"), "cắt giữa lượt sau khi biết mã phiên",
      ev.map((e) => e.kind));
    const next = [];
    const more = "<user_followup>\nThêm phần so sánh giá\n</user_followup>";
    for await (const e of new E.AntigravityEngine().runTurn({ ...req, prompt: more, sessionId: conv })) next.push(e);
    const fin = next.find((e) => e.kind === "final");
    const ids = next.filter((e) => e.kind === "session").map((e) => e.id);
    const turns = JSON.parse(fs.readFileSync(path.join(dir, ".gemini", "mock-sessions.json"), "utf8"));
    ok(fin && ids.length && ids.every((x) => x === conv) && turns[conv] === 2,
      "lượt làm tiếp chạy --conversation đúng hội thoại đã cắt (lượt thứ hai của hội thoại)",
      { fin, ids, turns, conv });
  }

  console.log("7. Thời gian thử bản CLI mới");
  {
    const turn200 = (json, o) => CU.classifyTurn({ status: 200, json }, o);
    const own = turn200({ text: "", denied: ["McpSynchroRunCode"] });
    const builtin = turn200({ text: "x", denied: ["run_command"] });
    ok(own === false && builtin === true,
      "lượt 200 mà CLI chặn công cụ của Synchro tính là lỗi; chặn công cụ dựng sẵn thì không");
    const side = [
      turn200({ text: "tên" }, { tooled: false }), CU.classifyTurn({ status: 502, json: {} }, { tooled: false }),
    ];
    ok(side[0] === null && side[1] === false,
      "lượt không có công cụ (đặt tên, bộ não): chạy được không tính, CLI chết vẫn tính là lỗi");
    if (globalThis.__synchroCliUpdate) globalThis.__synchroCliUpdate.st = null;
    const probation = { since: Date.now(), ok: 0, fail: 0, errors: [] };
    const agy = { active: null, prev: null, probation, bad: [], last: null };
    AS.setSetting("cli_update", JSON.stringify({ on: true, clis: { agy } }));
    for (let i = 0; i < 6; i++) {
      const v = turn200({ text: "ok" }, { tooled: false });
      if (v !== null) CU.noteCliOutcome("agy", v);
    }
    for (let i = 0; i < 2; i++) {
      CU.noteCliOutcome("agy", turn200({ denied: ["McpSynchroRunCode"] }, { tooled: true }), "chặn");
    }
    // Không có bản trước trong kiểm thử nên lần trả về báo lỗi; trạng thái trong bộ nhớ cho thấy đã tới ngưỡng trả về.
    const pr = globalThis.__synchroCliUpdate?.st?.clis?.agy?.probation;
    ok(pr?.fail === 2 && pr?.ok === 0,
      "như 1.5.22: việc phụ không che lỗi, hai lượt bị chặn là tới ngưỡng trả về bản trước", pr);
  }
  bridge.close();
} catch (e) {
  fail++;
  console.log("  ✗", e.stack ?? e.message);
}
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
