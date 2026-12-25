#!/usr/bin/env node
// Dựng nội dung repo công khai Synchro-Agent/levitate: CHỈ phần GPL-3.0 của Levitate (danh sách ở
// tools/levitate/scope.mjs) cùng LICENSE, NOTICE, README và mã băm. Không tạo repo, không đẩy gì lên mạng.
//   node tools/export-levitate.mjs <thư mục TRỐNG> [--ref <commit>]
// Đọc từ commit (mặc định HEAD), không đọc cây đang sửa: cùng commit thì ra đúng cùng từng byte. Giấy phép đòi mã nguồn
// của đúng bản đang chạy, nên --ref phải là commit vừa deploy. Mọi kiểm tra chạy trước khi ghi: có một vấn đề là
// thoát 1 và thư mục đích vẫn trống.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importsOf, resolveIn } from "./levitate/imports.mjs";
import { COPYRIGHT_HOLDER, GPL_PATHS, MANIFESTS, isGpl, isPlain, isUpstream, under } from "./levitate/scope.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Tệp chỉ có ở repo công khai (README, NOTICE, package.json, hai lệnh thử). */
const OWN = "tools/levitate/public/";
const OFL = "public/code-space/fonts/";
/** Tệp OFL của tác giả phông, dùng ở cả phần đóng: giấy phép, và Be Vietnam Pro mà Synchro Desktop cũng đóng gói. */
const OFL_SHARED = /^public\/code-space\/fonts\/(OFL-\w+\.txt|BeVietnamPro-\w+\.woff2)$/;
const CODE = /\.(tsx?|[mc]?js|css)$/;
const SPDX = /SPDX-License-Identifier: GPL-3\.0-only/;
const hash = (algo, b) => createHash(algo).update(b).digest("hex");
const text = (b) => b.toString("utf8");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Giữ từng mẫu riêng (không ghép .source thành một): mỗi mẫu có cờ của nó. Tên biến không cần đứng riêng một từ
// (DESKTOP_SECRET, elevenApiKey) và giá trị không cần dấu nháy (dòng kiểu .env).
const SECRET = [/\bsk[-_][\w-]{16}/, /\b(?:gsk|hf|rk_live|pk_live)_\w{16}/, /\bxai-\w{16}/, /\bGOCSPX-[\w-]{16}/,
  /\bBearer\s+[\w.+/=-]{24}/i, /\bgh[pousr]_\w{16}/, /\bgithub_pat_\w{16}/,
  /\bAIza[\w-]{30}/, /\bAKIA[A-Z0-9]{12}/,
  /\bxox[abp]-\w/, /\bya29\.[\w-]{16}/, /\beyJ[\w-]{20,}\.[\w-]{10}/, /\br8_\w{20}/,
  /BEGIN [A-Z ]*PRIVATE KEY/, /(?:api_?key|secret|token|passw(?:or)?d)["']?\s*[:=]\s*["'`]?[\w+/=-]{24}/i,
  /key["']?\s*[:=]\s*["'`]?[0-9a-f]{32}/i];
// Lịch sử làm việc nội bộ: không phải bí mật, nhưng người ngoài đọc không hiểu và không nên ra ngoài.
const PLAN = new RegExp(["blueprint", "\\bplan mục", "khác biệt [A-Z]\\d", "\\bbước [A-Z]\\d", "\\bPROGRESS\\.md",
  "\\b(?:feat|fix|chore|int|lv)/[a-z]+-\\d{4}\\b", "\\bapproved by\\b.{0,40}\\bowner\\b",
  "chủ sở hữu (?:đã )?duyệt", "\\bw\\d{1,2}-(?:shell|polish|look|mini|audit)", "\\bw1223\\b"]
  .join("|"), "i");
const PLACE = new RegExp("/Users/\\w|/home/(?!user/)\\w|[A-Z]:\\\\+Users\\\\+\\w|synchro-work|\\.copilot|/private/"
  + "|/(?:opt|srv|var/www)/\\w");
const HOST = new RegExp("\\b[\\w-]*\\.?synchro\\.net|"
  + "\\b(?!127\\.|0\\.|10\\.|192\\.168\\.|172\\.(?:1[6-9]|2\\d|3[01])\\.|169\\.254\\.)(?:\\d{1,3}\\.){3}\\d{1,3}\\b");
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/;

function gitIn(from) {
  const run = (args, o = {}) => execFileSync("git", ["-C", from, ...args], { maxBuffer: 512 << 20, ...o });
  return {
    line: (...a) => text(run(a)).trim(),
    tree: (commit) => text(run(["ls-tree", "-r", "-z", "--full-tree", commit])).split("\0").filter(Boolean)
      .map((l) => { const m = /^(\d+) (\w+) (\w+)\t(.*)$/s.exec(l); return { mode: m[1], id: m[3], file: m[4] }; }),
    // Một tiến trình cho mọi tệp: vài trăm lần `git show` chậm khi máy bận.
    blobs: (ids) => {
      const b = run(["cat-file", "--batch"], { input: ids.join("\n") + "\n" }), out = [];
      for (let at = 0; out.length < ids.length;) {
        const nl = b.indexOf(10, at), size = Number(text(b.subarray(at, nl)).split(" ")[2]);
        out.push(b.subarray(nl + 1, nl + 1 + size));
        at = nl + size + 2;
      }
      return out;
    },
  };
}

/** Bỏ dấu: tên người có thể ghi có dấu ở chỗ này, không dấu ở chỗ kia. */
const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D");

/**
 * Phép thử một dòng có tên máy, tên đăng nhập, địa chỉ thư hay họ tên của người làm. Lấy từ máy và lịch sử git lúc
 * chạy, để tệp này không tự ghi chúng ra.
 */
function personal(git, commit) {
  // Cả lịch sử của commit được xuất lẫn của nhánh đang mở.
  const log = (fmt) => git.line("log", `--format=${fmt}`, "-n", "5000", "HEAD", commit).split("\n");
  const skip = /^(root|runner|ubuntu|admin|user|node|build|localhost|.{0,3})$/i;
  const mails = log("%ae%n%ce")
    .filter((m) => m && !/^noreply@|@users\.noreply\./.test(m));
  const names = [os.userInfo().username, os.hostname().split(".")[0], ...mails.map((m) => m.split("@")[0])]
    .filter((n) => !skip.test(n));
  // Họ tên: từ hai chữ trở lên (một chữ như "Claude", "GitHub" là từ thường). So không dấu chỉ với tên từ ba chữ: tên
  // hai chữ bỏ dấu rồi thì trùng với chữ thường gặp.
  const people = log("%an%n%cn").map((n) => n.trim().normalize("NFC"))
    .filter((n) => /\s/.test(n) && !/\[bot\]$/.test(n));
  const any = (list) => (list.length ? new RegExp([...new Set(list)].map(esc).join("|"), "i") : /$^/);
  const exact = any([...mails, ...names, ...people]);
  const bare = any(people.map(plain).filter((n) => n.split(/\s+/).length > 2));
  return (l) => exact.test(l.normalize("NFC")) || bare.test(plain(l));
}

/** Bảng các mô-đun của Synchro mà phần nối nhập: người dựng một chủ nhà khác phải tự có chúng. */
function hostTable(files) {
  const has = (f) => files.has(f), need = new Map();
  for (const [f, b] of files) {
    if (!/\.(tsx?|mjs)$/.test(f) || /^(vendor|public|tests|tools)\//.test(f)) continue;
    for (const { spec, names } of importsOf(f, text(b))) {
      if (!/^(\.|@\/)/.test(spec) || resolveIn(f, spec, has)) continue;
      const at = spec.startsWith("@/") ? spec.slice(2) : path.posix.join(path.posix.dirname(f), spec);
      const e = need.get(at) ?? { names: new Set(), by: new Set() };
      e.by.add(f);
      for (const n of names) e.names.add(n);
      need.set(at, e);
    }
  }
  const cmp = ([a], [b]) => (a < b ? -1 : 1);
  return [...need].sort(cmp).map(([m, e]) => `| \`${m}\` | ${[...e.names].sort().join(", ")} | ${e.by.size} |`);
}

/**
 * Dựng trong bộ nhớ: { files: Map(đường dẫn → nội dung), problems, commit }. `holder` mặc định là hằng số ở scope.mjs.
 */
export function buildExport({ from = ROOT, ref = "HEAD", holder = COPYRIGHT_HOLDER } = {}) {
  const git = gitIn(from), problems = [];
  const commit = git.line("rev-parse", "--verify", `${ref}^{commit}`);
  const tree = git.tree(commit);
  const picked = tree.filter((e) => isGpl(e.file)), own = tree.filter((e) => e.file.startsWith(OWN));
  for (const e of [...picked, ...own]) {
    if (!/^100/.test(e.mode)) problems.push(`không phải tệp thường (liên kết hoặc kho con): ${e.file}`);
  }
  const blobs = git.blobs([...picked, ...own].map((e) => e.id));
  const files = new Map(picked.map((e, i) => [e.file, blobs[i]]));
  for (const [p] of GPL_PATHS) {
    if (![...files.keys()].some((f) => under(f, p))) problems.push(`danh sách có đường dẫn không còn tệp nào: ${p}`);
  }

  // ── Tệp đóng lọt vào một thư mục của phần GPL ──
  const closed = new Map(tree.filter((e) => !isGpl(e.file) && !e.file.startsWith(OWN)).map((e) => [e.id, e.file]));
  for (const e of picked) {
    if (isUpstream(e.file) || e.file === `${OFL}fonts.css`) continue;
    const b = files.get(e.file);
    if (!CODE.test(e.file)) {
      if (!isPlain(e.file)) problems.push(`không phải mã và chưa có trong isPlain của scope.mjs: ${e.file}`);
    } else if (!SPDX.test(text(b.subarray(0, 600)))) {
      problems.push(`thiếu dòng SPDX GPL-3.0-only ở đầu tệp (mã đóng đặt nhầm chỗ?): ${e.file}`);
    }
    // Cùng phông thì có cùng tệp của tác giả phông, không phải mã đóng của Synchro lọt vào.
    if (OFL_SHARED.test(e.file)) continue;
    if (b.length && closed.has(e.id)) problems.push(`trùng từng byte với tệp đóng ${closed.get(e.id)}: ${e.file}`);
  }

  // ── Mã băm của hai cây upstream, và một danh sách chung theo đường dẫn đầy đủ ──
  const sums = [];
  for (const [man, dir] of MANIFESTS) {
    const listed = new Set();
    for (const l of text(files.get(man) ?? Buffer.alloc(0)).split("\n").filter(Boolean)) {
      const f = `${dir}/${l.slice(66).replace(/^\.\//, "")}`, b = files.get(f);
      listed.add(f);
      sums.push(`${l.slice(0, 64)}  ${f}`);
      if (!b || hash("sha256", b) !== l.slice(0, 64)) problems.push(`tệp upstream khác mã băm trong ${man}: ${f}`);
    }
    for (const f of files.keys()) {
      if (f.startsWith(dir + "/") && !listed.has(f)) problems.push(`tệp không có trong ${man}: ${f}`);
    }
  }

  // ── Tệp chỉ có ở repo công khai ──
  if (!holder.trim()) {
    problems.push("chưa có người giữ bản quyền: điền COPYRIGHT_HOLDER trong tools/levitate/scope.mjs "
      + "(chủ sở hữu quyết định tên), rồi commit và chạy lại");
  }
  const names = tree.find((e) => e.file === "shared/spacename.ts");
  const source = names && /CODE_SPACE_SOURCE = "([^"]+)"/.exec(text(git.blobs([names.id])[0]))?.[1];
  if (!source) problems.push("không đọc được CODE_SPACE_SOURCE trong shared/spacename.ts");
  const fill = { HOLDER: holder.trim(), SOURCE: source ?? "" };
  own.forEach((e, i) => {
    const name = e.file.slice(OWN.length).replace(/^gitignore$/, ".gitignore");
    files.set(name, Buffer.from(text(blobs[picked.length + i]).replace(/\{\{(\w+)\}\}/g, (m, k) => {
      if (!(k in fill)) problems.push(`chỗ điền không biết trong ${e.file}: ${m}`);
      return fill[k] ?? m;
    })));
  });
  files.set("LICENSE", files.get("vendor/obsidian-prism/LICENSE") ?? Buffer.alloc(0));
  files.set("PRISM.sha256", Buffer.from(sums.join("\n") + "\n"));
  files.set("HOST_INTERFACES.md", Buffer.from(`# Modules the adapter expects from its host

Generated by the export. These modules belong to the host application (Synchro) and are not in this repository. Another
host supplies its own versions with the same names.

| Module | Imported names | Files |
| --- | --- | --- |
${hostTable(new Map(picked.map((e) => [e.file, files.get(e.file)]))).join("\n")}
`));
  files.set("FILES.md", Buffer.from(`# What is in this repository

| Path | What it is | Files |
| --- | --- | --- |
${GPL_PATHS.map(([p, w]) => `| \`${p}\` | ${w} | ${picked.filter((e) => under(e.file, p)).length} |`).join("\n")}

Everything under these paths is a byte-for-byte copy of the running application at the commit in \`SOURCE.json\`.
`));
  files.set("SOURCE.json", Buffer.from(JSON.stringify({ synchroCommit: commit,
    committed: git.line("show", "-s", "--format=%cs", commit), upstream: "https://github.com/RMvdesi/obsidian-prism",
    upstreamCommit: "f7568cea57672d0d51dcee96d4f2e52b4a87601e", license: "GPL-3.0-only", files: picked.length },
  null, 2) + "\n"));

  // ── Bí mật, thông tin cá nhân, đường dẫn nội bộ, tên kế hoạch ──
  const me = personal(git, commit);
  for (const [f, b] of files) {
    if (me(f) || PLACE.test("/" + f)) problems.push(`tên tệp mang thông tin riêng: ${f}`);
    if (b.includes(0)) continue; // ảnh và phông
    // Tệp upstream đã công khai sẵn và khớp mã băm (hoặc là bài thử của họ, có khóa giả): chỉ soát thông tin của ta.
    const theirs = isUpstream(f) || f === "LICENSE", copied = isGpl(f);
    for (const [i, l] of text(b).split("\n").entries()) {
      // Người giữ bản quyền được nêu tên trong NOTICE một cách có chủ ý, kể cả khi đó là người làm.
      const ours = f === "NOTICE" && holder.trim() ? l.replaceAll(holder.trim(), "") : l;
      const hit = me(ours) ? "thông tin cá nhân" : theirs ? null
        : SECRET.some((r) => r.test(l)) ? "giống khóa bí mật"
          : PLACE.test(l) ? "đường dẫn nội bộ"
            : PLAN.test(l) ? "tên kế hoạch nội bộ"
              // README của repo này nêu trang công khai của sản phẩm một cách có chủ ý.
              : copied && HOST.test(l) ? "địa chỉ máy chủ"
                : copied && !f.startsWith(OFL) && MAIL.test(l) ? "địa chỉ thư" : null;
      // Không in nội dung dòng: dòng đó có thể chính là bí mật.
      if (hit) problems.push(`${hit}: ${f}:${i + 1}`);
    }
  }
  return { files, problems, commit };
}

function main(argv) {
  const at = argv.indexOf("--ref"), ref = at >= 0 ? argv[at + 1] : "HEAD";
  const [out, extra] = at >= 0 ? argv.filter((_, i) => i !== at && i !== at + 1) : argv;
  if (!out || extra || !ref || out.startsWith("--")) {
    console.error("Cách dùng: node tools/export-levitate.mjs <thư mục trống> [--ref <commit>]");
    return 2;
  }
  const dir = path.resolve(out);
  if (fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length)) {
    console.error(`Không ghi: ${dir} phải là một thư mục trống (hoặc chưa có).`);
    return 2;
  }
  const { files, problems, commit } = buildExport({ ref });
  if (problems.length) {
    for (const p of problems) console.error("VẤN ĐỀ", p);
    console.error(`Không ghi gì: ${problems.length} vấn đề ở commit ${commit.slice(0, 8)}.`);
    return 1;
  }
  for (const [f, b] of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), b);
  }
  console.log(`${files.size} tệp trong ${dir}, từ commit ${commit}. Chưa đưa gì lên mạng.`);
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
