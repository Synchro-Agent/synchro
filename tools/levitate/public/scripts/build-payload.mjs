// SPDX-License-Identifier: GPL-3.0-only
// Builds the scripts that the daemon sends to a page, one file per Prism channel, into dist/. The upstream builders do
// the work; server/prismbuild.mjs only gives them a configuration file and a language instead of those of this machine.
//   node scripts/build-payload.mjs [language, for example vi-VN]
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(ROOT);
const { createPrismBuildRoot } = await import("../server/prismbuild.mjs");
const tree = path.join(ROOT, "vendor", "obsidian-prism"), dist = path.join(ROOT, "dist");
const schema = createRequire(path.join(tree, "cdp.js"))("./src/config/schema.cjs");
fs.mkdirSync(dist, { recursive: true });
const configFile = path.join(dist, "config.json");
fs.writeFileSync(configFile, JSON.stringify(schema.createFreshInstallConfig(), null, 2) + "\n");
const { cdp } = createPrismBuildRoot({ tree, configFile, localeHint: process.argv[2] ?? "en-US" });

const names = Object.keys(cdp).filter((k) => /^build\w*(Channel|InjectExpression)$/.test(k)
  && typeof cdp[k] === "function").sort();
let built = 0;
for (const name of names) {
  let code;
  try { code = cdp[name](cdp.readConfig()); }
  catch (e) { console.log(`  ${name}: needs arguments that only a running daemon has (${e.message})`); continue; }
  if (typeof code !== "string") { console.log(`  ${name}: not a script on its own`); continue; }
  if (code.length < 100) { console.log(`  ${name}: off in the settings of a new install`); continue; }
  new vm.Script(code); // must at least parse
  fs.writeFileSync(path.join(dist, `${name}.js`), code);
  console.log(`  ${name}: ${(Buffer.byteLength(code) / 1024).toFixed(1)} KB`);
  built++;
}
console.log(`${built} scripts in dist/`);
process.exit(built ? 0 : 1);
