// Dựng chung cho các bài thử tốc độ mở CLI: nhà engine tạm, CLI giả bọc thêm một lớp ghi lại tham số, hướng dẫn hệ thống,
// lúc mở và lúc thoát của từng tiến trình; cầu nối MCP thật của Synchro chạy trên cổng trống.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function counter() {
  const n = { pass: 0, fail: 0 };
  const ok = (c, name, x = "") => {
    c ? n.pass++ : n.fail++;
    console.log(c ? "  ✓" : "  ✗", name, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
  };
  return { n, ok };
}
// exitMs (mock-cli.json): đã in kết quả mà còn chừng ấy mới thoát, như CLI thật dọn dẹp và ghi nốt phiên.
const WRAP = (cli) => `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), a = process.argv.slice(2), F = path.join(__dirname, "proc.log");
const note = (o) => fs.appendFileSync(F, JSON.stringify({ cli: ${JSON.stringify(cli)}, pid: process.pid, at: Date.now(), ...o }) + "\\n");
const val = (f) => { const i = a.indexOf(f); return i < 0 ? "" : a[i + 1]; };
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
const sys = val("--system-prompt") || read(val("--system-prompt-file"));
const home = process.env.GROK_HOME || process.env.HOME || "";
note({ ev: "start", a, nice: require("os").getPriority(), sys, mcp: read(val("--mcp-config")), toml: ${cli === "grok"} ? read(path.join(home, "config.toml")) : "" });
const ms = JSON.parse(read(path.join(__dirname, "mock-cli.json")) || "{}").exitMs || 0;
const w = process.stdout.write.bind(process.stdout);
process.stdout.write = (s, ...r) => {
  if (ms && /"type":"(result|end)"/.test(String(s))) setTimeout(() => {}, ms);
  return w(s, ...r);
};
process.on("exit", () => note({ ev: "exit", a }));
require("./real-${cli}.cjs");
`;
export function engineHome(tag, env = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `synchro-${tag}-`)));
  const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
  for (const k of ["SYNCHRO_ENGINE_USER", "SYNCHRO_ENGINE_BWRAP", "SYNCHRO_CLI_TURN_HOME"]) delete process.env[k];
  const port = 5500 + Math.floor(Math.random() * 400);
  Object.assign(process.env, { DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: tag,
    SYNCHRO_INTERNAL_URL: `http://127.0.0.1:${port}`, ...env });
  fs.mkdirSync(DATA, { recursive: true });
  fs.mkdirSync(BIN, { recursive: true });
  for (const f of fs.readdirSync("tools/mock-cli")) {
    const cli = ["claude", "grok"].includes(f);
    fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, cli ? `real-${f}.cjs` : f));
    if (cli) fs.writeFileSync(path.join(BIN, f), WRAP(f));
    fs.chmodSync(path.join(BIN, f), 0o755);
  }
  const cfg = (o = {}) => fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9", ...o }));
  cfg();
  const log = () => { try { return fs.readFileSync(path.join(BIN, "proc.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  const account = (cli, name) => {
    const d = path.join(HOME, "logins", cli, name);
    fs.mkdirSync(path.join(d, ".grok"), { recursive: true });
    if (cli === "claude") fs.writeFileSync(path.join(d, ".mock-login"), "1");
    else fs.writeFileSync(path.join(d, ".grok", "auth.json"), "{}");
    const env = cli === "claude" ? { CLAUDE_CONFIG_DIR: d } : { HOME: d, GROK_HOME: path.join(d, ".grok") };
    return { env, workdir: path.join(HOME, "work", name) };
  };
  return { tmp, HOME, BIN, port, cfg, log, account };
}
export function serveBridge(MB, port) {
  const srv = http.createServer(async (q, a) => {
    const chunks = [];
    for await (const c of q) chunks.push(c);
    const headers = { "content-type": "application/json", accept: q.headers.accept ?? "" };
    const req = new Request(`http://x${q.url}`, { method: q.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const r = await MB.bridgeRoute(req, q.url.split("/").pop());
    a.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" });
    a.end(await r.text());
  }).listen(port, "127.0.0.1");
  srv.unref();
}
/** Chạy một lượt của engine; first: ms tới chữ đầu, ms: tới lúc lượt xong. */
export async function run(eng, req) {
  const t0 = Date.now(), o = { t0, first: 0, texts: [], final: null, err: null, session: null, state: null, ms: 0 };
  for await (const e of eng.runTurn(req)) {
    if (e.kind === "text") { o.first ||= Date.now() - t0; o.texts.push(e.text); }
    else if (e.kind === "final") o.final = e.text;
    else if (e.kind === "error") o.err = e.message;
    else if (e.kind === "session") o.session = e.id;
    else if (e.kind === "pool") o.state = e.state;
  }
  o.ms = Date.now() - t0;
  return o;
}
export async function until(f, ms = 8000) {
  for (const t = Date.now(); Date.now() - t < ms;) { if (f()) return true; await sleep(25); }
  return false;
}
