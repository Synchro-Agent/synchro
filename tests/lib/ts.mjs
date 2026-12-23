// Nạp các tệp TypeScript thuần của ứng dụng để kiểm thử không cần máy chủ: dịch bằng TypeScript sang .mjs trong thư mục tạm,
// giữ đường dẫn tương đối giữa các tệp (import "./x" → "./x.mjs"). Chỉ dùng cho mô-đun không phụ thuộc Next hay cơ sở dữ liệu.
// Tên mô-đun (H3): "server/x", "ui/x", "shared/x", "app/x" dùng đúng như ghi; tên trần kiểu cũ ("authstore", "ai/cli_auth",
// "api/auth/login/route", "../server/route" tính từ app/) được tìm trong server/, shared/, ui/, app/ — không thấy hoặc thấy hai nơi
// thì báo lỗi, không đoán. Khóa của đối tượng trả về vẫn là đúng chuỗi đã truyền.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isPrevCompat } from "./srcroots.mjs";

const ts = createRequire(path.join(process.cwd(), "package.json"))("typescript");
const P = path.posix;
const LOOKUP = ["server", "shared", "ui", "app"];

/** Đường dẫn tương đối với gốc repo, không đuôi (thư mục có index.ts thì là thư mục), hoặc null. */
const find = (rel) => {
  const root = process.cwd();
  if (existsSync(path.join(root, `${rel}.ts`))) return rel;
  if (existsSync(path.join(root, rel, "index.ts"))) return rel;
  return null;
};

export function resolveTsEntry(entry) {
  let e = P.normalize(entry.replace(/\.ts$/, ""));
  if (e.startsWith("../")) e = P.normalize(P.join("app", e));
  if (/^(app|server|ui|shared)\//.test(e)) {
    const hit = find(e);
    if (!hit) throw new Error(`loadTs: không thấy ${entry}`);
    return hit;
  }
  // Bản sao cho bản trước (app/deckpptx.ts, srcroots.mjs) không phải mã nguồn: tên trần "deckpptx" vẫn chỉ ra ui/deckpptx.ts.
  const hits = LOOKUP.map((r) => find(`${r}/${e}`)).filter((h) => h && !isPrevCompat(`${h}.ts`));
  if (hits.length !== 1) throw new Error(`loadTs: "${entry}" ${hits.length ? `trùng ở ${hits.join(", ")}` : `không có trong ${LOOKUP.join("/, ")}/`}`);
  return hits[0];
}

/**
 * Thư mục tạm mà tiến trình này đã tạo, tự xóa khi thoát. Tên mang pid (synchro-ts-<thẻ>-p<pid>-…) để tiến trình sau dọn
 * hộ thư mục của tiến trình bị giết giữa chừng. Không bao giờ xóa thư mục của tiến trình còn sống: bài thử chạy song
 * song nạp chậm từ đó (ERR_MODULE_NOT_FOUND). SYNCHRO_TS_TAG: để bên gọi nhận ra thư mục của tiến trình con của mình.
 */
export const madeDirs = [];
const drop = (d) => {
  // Hai tiến trình cùng dọn một thư mục, hay đĩa bận: không phải lỗi của bài thử, lần chạy sau dọn tiếp.
  try { rmSync(d, { recursive: true, force: true }); } catch (e) { console.warn(`[ts] chưa dọn được ${d}: ${e.code}`); }
};
const alive = (pid) => {
  // EPERM: còn sống nhưng của người dùng khác.
  try { return process.kill(pid, 0); } catch (e) { return e.code !== "ESRCH"; }
};
function claimCache(cache) {
  process.once("exit", () => { for (const d of madeDirs) drop(d); });
  for (const name of readdirSync(cache)) {
    const pid = Number(/^synchro-ts-(?:[\w-]+-)?p(\d+)-/.exec(name)?.[1]);
    if (pid && !alive(pid)) drop(path.join(cache, name));
  }
}
/** lazy: theo cả import("./x") của mã máy chủ, cho bài thử chạy tới nhánh nạp chậm (lượt dò model, việc nền). */
export async function loadTs(entries, { lazy = false } = {}) {
  // Thư mục tạm nằm trong node_modules/.cache để import gói (better-sqlite3…) vẫn tìm được node_modules của dự án.
  // Cây tạm theo đường dẫn tính từ gốc repo, nên import "../server/x" từ app/ vẫn nằm trong thư mục tạm.
  const root = process.cwd();
  const cache = path.join(root, "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  const tag = (process.env.SYNCHRO_TS_TAG ?? "").replace(/[^\w-]/g, "");
  const dir = mkdtempSync(path.join(cache, `synchro-ts-${tag ? `${tag}-` : ""}p${process.pid}-`));
  if (!madeDirs.length) claimCache(cache);
  madeDirs.push(dir);
  const done = new Set();
  const conv = (rel) => {
    if (done.has(rel)) return;
    done.add(rel);
    // import "./x" trỏ tới thư mục x/index.ts.
    if (!existsSync(path.join(root, `${rel}.ts`)) && existsSync(path.join(root, rel, "index.ts"))) {
      const file = path.join(dir, `${rel}.mjs`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, `export * from "./${P.basename(rel)}/index.mjs";\n`);
      conv(`${rel}/index`);
      return;
    }
    // Mô-đun .tsx được một tệp .ts import (ui/i18n.tsx): dịch kèm JSX.
    const jsx = !existsSync(path.join(root, `${rel}.ts`)) && existsSync(path.join(root, `${rel}.tsx`));
    const src = readFileSync(path.join(root, `${rel}.${jsx ? "tsx" : "ts"}`), "utf8");
    const compilerOptions = {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}),
    };
    const out = ts.transpileModule(src, { compilerOptions, ...(jsx ? { fileName: "x.tsx" } : {}) }).outputText
      // Dấu "chỉ chạy ở máy chủ" (H3): gói server-only chỉ có nghĩa trong bản dựng Next, ngoài đó bỏ đi.
      .replace(/^\s*import\s+["']server-only["'];?[ \t]*$/m, "")
      .replace(/from "(\.{1,2}\/[\w/.-]+)"/g, (_, p) => p.endsWith(".mjs") ? `from "${pathToFileURL(path.resolve(root, P.dirname(rel), p)).href}"` : `from "${p}.mjs"`) // .mjs thật (scripts/zipguard.mjs): dùng nguyên tệp
      // import("./x") chỉ theo ở tệp .tsx (từ điển của ui/i18n.tsx, nạp ngay khi có window); mã máy chủ nạp chậm thì
      // vẫn để nguyên.
      .replace(/import\("(\.{1,2}\/[\w/.-]+)"\)/g, (all, p) => (jsx || lazy ? `import("${p}.mjs")` : all));
    const file = path.join(dir, `${rel}.mjs`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, out);
    for (const m of out.matchAll(/(?:from |import\()"(\.{1,2}\/[\w/.-]+)\.mjs"/g)) conv(P.join(P.dirname(rel), m[1]));
  };
  const resolved = entries.map(resolveTsEntry);
  for (const r of resolved) conv(r);
  const mods = {};
  for (let i = 0; i < entries.length; i++) mods[entries[i]] = await import(pathToFileURL(path.join(dir, `${resolved[i]}.mjs`)).href);
  return mods;
}
