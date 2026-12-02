// Dựng lại hello.mcpb từ thư mục hello/: node test/mcpcu/fixtures/make-fixtures.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeZip } from "./zipwriter.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const files = ["manifest.json", "server/index.mjs"];
const zip = makeZip(files.map((name) => ({ name, data: readFileSync(path.join(here, "hello", name)) })));
writeFileSync(path.join(here, "hello.mcpb"), zip);
console.log(`hello.mcpb ${zip.length} byte`);
