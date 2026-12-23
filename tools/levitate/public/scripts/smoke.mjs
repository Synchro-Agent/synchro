// SPDX-License-Identifier: GPL-3.0-only
// Runs the Prism daemon the way the adapter runs it (own process, own home folder, no access to processes or network),
// shows it one page, and checks that it asks that page to run Prism. Uses a temporary folder; no browser and no host.
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureCh1View } from "../server/prismbuild.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tree = path.join(ROOT, "vendor", "obsidian-prism");
const acct = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "levitate-smoke-")));
const home = path.join(acct, "home"), tmp = path.join(acct, "tmp");
const root = path.join(home, ".gemini", "config", "plugins", "obsidian-prism");
for (const d of [root, tmp]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
// The account's install folder: links to the shared tree, own configuration (see ensureInstallView in codeprism.ts).
for (const n of fs.readdirSync(tree)) {
  if (!n.startsWith(".") && n !== "config.json") fs.symlinkSync(path.join(tree, n), path.join(root, n));
}
ensureCh1View(tree, path.join(root, "config.json"));

const p = fork(path.join(ROOT, "server", "prismdaemon.mjs"), [], { cwd: root, silent: true,
  env: { HOME: home, USERPROFILE: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp, LANG: "en_US.UTF-8", PATH: "" } });
let log = "";
for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { log += d; });
const PAGE = "levitate-smoke://page";
const seen = { ready: false, bindings: new Set(), scripts: 0, bytes: 0 };
const finish = (error) => {
  clearTimeout(timer);
  p.kill("SIGKILL");
  fs.rmSync(acct, { recursive: true, force: true });
  if (error) { console.error("FAILED:", error, "\n" + log.slice(-2000)); process.exit(1); }
  console.log(`ok: daemon ready, ${seen.bindings.size} bindings, ${seen.scripts} scripts (${
    (seen.bytes / 1024).toFixed(0)} KB) sent to the page`);
  process.exit(0);
};
const timer = setTimeout(() => finish("no Prism script reached the page within 60 s"), 60_000);
p.on("exit", (c) => finish(`the daemon stopped (${c})`));
p.on("message", (m) => {
  if (m.t === "fatal") return finish(m.error);
  if (m.t === "ready") {
    seen.ready = true;
    p.send({ t: "targets", list: [{ live: true, desc: { id: "smoke", type: "page", url: "http://localhost/code",
      title: "smoke", attached: true, webSocketDebuggerUrl: PAGE } }] });
  }
  if (m.t !== "send") return;
  const c = JSON.parse(m.raw);
  if (c.method === "Runtime.addBinding") seen.bindings.add(c.params.name);
  const code = c.params?.expression ?? c.params?.source ?? "";
  if (code.length > 1000) { seen.scripts++; seen.bytes += code.length; }
  // Answer like a page where nothing is installed yet.
  const result = c.method === "Runtime.evaluate" ? { result: { type: "undefined" } }
    : c.method === "Page.addScriptToEvaluateOnNewDocument" ? { identifier: "1" } : {};
  p.send({ t: "msg", sid: m.sid, data: JSON.stringify({ id: c.id, result }) });
  if (seen.ready && seen.bindings.size && seen.bytes > 300_000) finish();
});
p.send({ t: "init", rootDir: root, tree, localeHint: "en-US", omniBase: "", localPorts: "",
  secretKey: randomBytes(32).toString("base64") });
