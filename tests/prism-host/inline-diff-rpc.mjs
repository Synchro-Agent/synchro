// Diff trong lượt (Prism kênh 6) của /code: trang gọi binding __agPrismInlineDiffCall của Prism, daemon upstream của
// tài khoản xử lý (rpc-dispatcher.mjs: handleInlineDiffBinding), và readSafeInlineDiff của upstream chạy trong máy của
// người dùng, ở thư mục của phiên đang mở trong tab. Kết quả trang nhận (__agPrismInlineDiffResolve) phải TRÙNG kết quả
// gọi thẳng readSafeInlineDiff của cây vendored trên cùng tệp, cùng tùy chọn.
//
// Tệp thử dựng trong thư mục phiên như các bộ test upstream dựng trong thư mục tạm: r2-p0-fixes (Bug B: nhánh .gemini
// được phép / tệp cấu hình bị chặn), w5-diff-and-i112 (W5-3: ngoài git là ảnh chụp có giới hạn, mở rộng, tệp mới, nhị
// phân, tệp nhạy cảm và liên kết tượng trưng bị chặn), v107-redteam-regressions (P0-1/2/4, P1-1/2: gitfile hỏng đóng
// chặt, tên glob không khớp .env, danh sách tệp khóa, cấu hình git nguy hiểm thành ảnh chụp, gợi ý không làm lệch bộ
// đệm). Ngoài ra: lượt sửa thật của agent (git-diff), uri tương đối / UNC / không có / thư mục, và tab không mở phiên.
//
// Chạy (Synchro giả lập làn 2 ở http://localhost:3300): node tests/prism-host/inline-diff-rpc.mjs
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openChrome, sleep } from "../prism-ref/lib.mjs";
import { PRISM_READY } from "../prism-ref/states.mjs";
import { adminId, BADGES, git, levitateDiffSession, ROOT } from "./inline-diff-fixture.mjs";

const BASE = process.env.SYNCHRO_URL ?? "http://localhost:3300";
const WORKROOT = "/home/user/work";
const RUN = mkdtempSync(path.join(os.tmpdir(), "prism-inline-diff-rpc-"));
const svc = await import(pathToFileURL(path.join(ROOT, "vendor/obsidian-prism/src/daemon/inline-diff-service.mjs"))
  .href);

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
};

async function login() {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ email: "admin@synchro.test", password: "synchro-mock-123" }) });
  const s = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="));
  if (!s) throw new Error("không đăng nhập được tài khoản giả lập (" + r.status + ")");
  return s.split(";")[0].slice("synchro_session=".length);
}

/** Gọi binding như inline-diff-client.js (requestDaemon) và chờ __agPrismInlineDiffResolve trả đúng id. */
let seq = 900000;
function pageCall(tab, uri, opts = {}) {
  const id = ++seq;
  const req = { id, action: "readInlineDiff", uri, ...opts };
  return tab.ev(`new Promise((done) => {
    const prev = window.__agPrismInlineDiffResolve;
    const timer = setTimeout(() => { window.__agPrismInlineDiffResolve = prev; done({ timeout: true }); }, 30000);
    window.__agPrismInlineDiffResolve = (id, resp) => {
      if (id !== ${id}) return prev?.(id, resp);
      clearTimeout(timer); window.__agPrismInlineDiffResolve = prev; done(resp);
    };
    window.__agPrismInlineDiffCall(${JSON.stringify(JSON.stringify(req))});
  })`);
}

/** Uri của phiên (như trang ghi) ↔ đường dẫn thật trên máy này (thư mục phiên của workspace giả lập). */
const pageUri = (sid, rel) => `file://${WORKROOT}/s${sid}/${rel.split("/").map(encodeURIComponent).join("/")}`;

let chrome;
try {
  const cookie = await login();
  const uid = adminId();
  chrome = await openChrome({ home: path.join(RUN, "home"), profile: path.join(RUN, "prof"),
    log: path.join(RUN, "chrome.log") });
  const tab = await chrome.newTab();
  await tab.P("Page.enable"); await tab.P("Runtime.enable");
  await tab.size(1440, 900);
  await tab.P("Network.setCookie", { name: "synchro_session", value: cookie, url: BASE });
  await tab.navigate(BASE + "/code", `!!document.querySelector('[data-testid="cs-editor"]')`, 180000);
  assert.ok(await tab.until(PRISM_READY, 90000), "Prism không gắn vào /code");
  assert.ok(await tab.until("typeof window.__agPrismInlineDiffCall === 'function'", 60000),
    "daemon chưa đặt binding diff trong lượt");

  console.log("1. lượt sửa thật của agent");
  const s = await levitateDiffSession(tab, uid);
  const dir = s.dir, sid = s.sid;
  const badges = await tab.ev(`${BADGES}.map((b) => b.getAttribute('data-ag-diff-uri'))`);
  ok(JSON.stringify(badges) === JSON.stringify(["style.css", "host-workbench-enhancer.js", ".env"]
    .map((f) => pageUri(sid, f))), "huy hiệu mang đường dẫn tuyệt đối của tệp trong workspace phiên", badges);
  const payload = await tab.ev(`${BADGES}.map((b) => { const p = window.__agPrismInlineDiff.extractInlineDiffPayload(b,
    b.closest('[data-testid="tool-call-row"], [data-ag-tool-row="1"]')); return [p.source, p.lines.length]; })`);
  ok(payload.every(([src, n]) => src === "" && n === 0),
    "Prism không tự lấy được dòng diff từ trang, nên hỏi daemon (như dòng sửa tệp của chủ nhà gốc)", payload);

  // Tệp thử thêm, dựng thẳng trong thư mục phiên (máy của người dùng) và một thư mục ngoài git.
  const W = (rel, c) => { const f = path.join(dir, rel); mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, c); return f; };
  W("hints.js", "line1\nline2\n");
  W("icon.bin", Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  git(dir, "add", "hints.js", "icon.bin");
  git(dir, "commit", "-qm", "Thêm tệp thử");
  W("hints.js", "line1\nline2_mod\nline3_add\n");
  W("icon.bin", Buffer.from([0x50, 0x4b, 0x00, 0x03, 0x09]));
  W("notes/new-file.md", "# Ghi chú\nmới tạo\n");
  for (const [name, content] of [["unc-gitfile", "gitdir: \\\\attacker.invalid\\share\\repo.git\n"],
    ["oversized-gitfile", "gitdir: ./.git-real\n" + " ".repeat(4200)], ["invalid-gitfile", "not-a-gitdir-pointer\n"]]) {
    W(`${name}/.git`, content);
    W(`${name}/demo.js`, "const ok = 1;\n");
  }
  for (const f of [".gemini/antigravity/config.txt", ".config/gcloud/credentials.db", "auth.json", "token.json",
    "mcp_config.json", "transcript.jsonl", "state.vscdb", "data.sqlite", "bash_history"]) W(f, "SECRET_TOKEN=1\n");
  symlinkSync(".env", path.join(dir, "link-to-env.js"));
  const skill = path.join(dir, ".gemini/config/skills/t3code-dispatcher");
  W(".gemini/config/skills/t3code-dispatcher/SKILL.md", "# T3 Dispatcher\nline-a\n");
  W(".gemini/config/skills/t3code-dispatcher/config.json", '{"secret":"x"}\n');
  git(skill, "init", "-q");
  git(skill, "add", ".");
  git(skill, "commit", "-qm", "init");
  W(".gemini/config/skills/t3code-dispatcher/SKILL.md", "# T3 Dispatcher\nline-b\n");
  const unsafe = path.join(dir, "unsafe");
  W("unsafe/safe.js", "const safe = true;\n");
  git(unsafe, "init", "-q");
  git(unsafe, "add", "safe.js");
  git(unsafe, "commit", "-qm", "init");
  W("unsafe/safe.js", "const safe = false;\n");
  // Như bộ test upstream: nối thêm bộ lọc nguy hiểm vào .git/config của kho con.
  appendFileSync(path.join(unsafe, ".git/config"), '\n[filter "evil"]\n\tclean = touch pwned\n');
  // Ngoài git: thư mục tạm trên máy của người dùng (máy giả lập chạy workspace ngay trên máy này).
  const nongit = mkdtempSync(path.join(os.tmpdir(), "ag-prism-w5-nongit-"));
  const ng = path.join(nongit, ".gemini/config/skills/t3code-dispatcher");
  mkdirSync(ng, { recursive: true });
  writeFileSync(path.join(ng, "SKILL.md"), "# T3 Dispatcher\nLine 2\nLine 3\n");
  writeFileSync(path.join(ng, "long-guide.md"),
    Array.from({ length: 120 }, (_, i) => `row-${i + 1}`).join("\n") + "\n");
  writeFileSync(path.join(ng, "icon.bin"), Buffer.from([0x50, 0x4b, 0x00, 0x03]));
  for (const f of ["config.json", ".env"]) writeFileSync(path.join(ng, f), "SECRET=1\n");

  // [tên, uri trang gửi, đường dẫn/uri cho lần gọi thẳng, tùy chọn, kỳ vọng ngắn]
  const inRepo = (rel, o = {}, want = "") => [rel + (o.expand ? " (expand)" : "") + (o.hints ? " (hints)" : ""),
    pageUri(sid, rel), pathToFileURL(path.join(dir, rel)).href, o, want];
  const cases = [
    inRepo("style.css", {}, "git-diff"),
    inRepo("style.css", { expand: true }, "git-diff"),
    inRepo("host-workbench-enhancer.js", { hints: { additions: 2, deletions: 0 } }, "git-diff"),
    inRepo(".env", {}, "blocked_sensitive"),
    inRepo("link-to-env.js", {}, "blocked_sensitive"),
    inRepo("hints.js", { hints: { additions: 1, deletions: 1 } }, "git-diff"),
    inRepo("hints.js", { hints: { additions: 99, deletions: 1 } }, "git-diff"),
    inRepo("icon.bin", {}, "binary"),
    inRepo("notes/new-file.md", { hints: { additions: 2, deletions: 0, isCreated: true } }, "new-file"),
    inRepo("unc-gitfile/demo.js", {}, "outside_git_repo"),
    inRepo("oversized-gitfile/demo.js", {}, "outside_git_repo"),
    inRepo("invalid-gitfile/demo.js", {}, "outside_git_repo"),
    inRepo("[.][e][n][v]", {}, ""),
    ...[".gemini/antigravity/config.txt", ".config/gcloud/credentials.db", "auth.json", "token.json",
      "mcp_config.json", "transcript.jsonl", "state.vscdb", "data.sqlite", "bash_history"]
      .map((f) => inRepo(f, {}, "blocked_sensitive")),
    inRepo(".gemini/config/skills/t3code-dispatcher/SKILL.md", {}, "git-diff"),
    inRepo(".gemini/config/skills/t3code-dispatcher/config.json", {}, "blocked_sensitive"),
    inRepo("unsafe/safe.js", {}, "snapshot"),
    inRepo("missing.txt", {}, "not_found"),
    inRepo("notes", {}, "not_a_file"),
    ["uri tương đối", "style.css", "style.css", {}, "invalid_uri"],
    ["UNC", "\\\\attacker.invalid\\share\\x.js", "\\\\attacker.invalid\\share\\x.js", {}, "blocked_unc"],
    ...[["SKILL.md", {}, "snapshot"], ["long-guide.md", {}, "snapshot"],
      ["long-guide.md", { expand: true }, "snapshot"],
      ["long-guide.md", { hints: { additions: 120, deletions: 0, isCreated: true }, expand: true }, "new-file"],
      ["icon.bin", {}, "binary"], ["config.json", {}, "blocked_sensitive"], [".env", {}, "blocked_sensitive"]]
      .map(([f, o, want]) => { const u = pathToFileURL(path.join(ng, f)).href;
        return [`ngoài git: ${f} ${JSON.stringify(o)}`, u, u, o, want]; }),
  ];

  console.log(`2. ${cases.length} trường hợp: kết quả qua trang = gọi thẳng readSafeInlineDiff của cây vendored`);
  for (const [name, uri, direct, o, want] of cases) {
    const got = await pageCall(tab, uri, o);
    svc.clearInlineDiffCaches();
    const exp = await svc.readSafeInlineDiff(direct, o);
    const kind = got?.ok ? got.mode : got?.error;
    ok(JSON.stringify(got) === JSON.stringify(exp) && (!want || kind === want),
      `${name}: ${kind}${got?.ok ? ` (+${got.additions} −${got.deletions}, ${got.lines?.length} dòng)` : ""}`,
      { got, exp, want });
  }
  ok(!existsSync(path.join(unsafe, "pwned")), "cấu hình git nguy hiểm không chạy (không có tệp pwned)");
  const glob = await pageCall(tab, pageUri(sid, "[.][e][n][v]"));
  ok(!JSON.stringify(glob).includes("dev-placeholder"), "tên glob không đọc ra nội dung .env", glob);
  const styleRes = await pageCall(tab, pageUri(sid, "style.css"));
  const adds = styleRes.lines?.filter((l) => l.kind === "add").map((l) => [l.ln, l.text]);
  ok(adds?.[0]?.[0] === "693" && adds.length === 4, "dòng thêm của style.css bắt đầu ở dòng 693 như replica ghi", adds);

  console.log("3. đồng thời");
  const burst = await tab.ev(`Promise.all(Array.from({ length: 6 }, (_, i) => new Promise((done) => {
    const id = 990000 + i, prev = window.__agPrismInlineDiffResolve;
    const t = setTimeout(() => done({ timeout: true }), 40000);
    const chain = window.__agPrismInlineDiffResolve;
    window.__agPrismInlineDiffResolve = (rid, resp) => { if (rid === id) { clearTimeout(t); done(resp); }
      else chain?.(rid, resp); };
    window.__agPrismInlineDiffCall(JSON.stringify({ id, action: "readInlineDiff",
      uri: ${JSON.stringify(pageUri(sid, "hints.js"))} }));
  })))`);
  ok(burst.every((r) => r.ok && r.mode === "git-diff"), "6 lần gọi cùng lúc đều trả git-diff",
    burst.map((r) => r.mode));

  console.log("4. ngữ cảnh của tab");
  const bad = await tab.ev(`new Promise((done) => {
    const prev = window.__agPrismInlineDiffResolve, t = setTimeout(() => done({ timeout: true }), 4000);
    window.__agPrismInlineDiffResolve = (id, r) => {
      if (id === 777001) { clearTimeout(t); done(r); } else prev?.(id, r);
    };
    window.__agPrismInlineDiffCall(JSON.stringify({ id: 777001, action: "otherAction", uri: "x" }));
  })`);
  // rpc-dispatcher.mjs bỏ qua lặng lẽ mọi yêu cầu sai dạng (action khác readInlineDiff): không trả lời.
  ok(bad?.timeout === true, "thao tác lạ: daemon upstream bỏ qua, không trả lời", bad);
  await tab.ev(`document.querySelector('[data-testid="new-conversation-button"]').click()`);
  ok(await tab.until(`!document.querySelector(".cs-turn")`, 10000), "mở màn phiên mới (tab không còn phiên)");
  await sleep(1500);
  const noSess = await pageCall(tab, pageUri(sid, "style.css"));
  ok(noSess?.ok === false && noSess.error === "internal_error",
    "tab không mở phiên nào: không đọc tệp, bộ xử lý upstream trả internal_error", noSess);
  const st = (await tab.ev(`fetch('/api/code/prism?state=1').then((r) => r.json())`))?.state;
  ok(!st?.heldBindings?.includes("__agPrismInlineDiffCall"), "binding diff không bị giữ ở tiến trình daemon",
    st?.heldBindings);
  rmSync(nongit, { recursive: true, force: true });
} catch (e) {
  fail++;
  console.error("[inline-diff-rpc]", e);
} finally {
  if (chrome) await chrome.close();
  rmSync(RUN, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
