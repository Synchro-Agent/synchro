// Nhóm Orchestra trong phiên Levitate mở một thư mục trên máy Mac: route thật chạy cả lượt, thành viên thấy đúng mã trong
// thư mục đó (chữ đã bỏ số dòng), bản vá được thử bằng git thật mà không ghi gì vào dự án, và mọi lần đọc đi qua công cụ
// của máy (nên quyền, thẻ duyệt, nhật ký của máy áp dụng). Tệp giữ khóa không tới thành viên. Máy từ chối đọc thì nhóm
// vẫn làm và nói rõ bản vá chưa kiểm được. Phiên ở workspace đám mây vẫn đọc như trước. Máy Mac là một tiến trình giả
// chạy lệnh thật trong một thư mục git tạm.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { counter, openPowers } from "../lib/powerlab.mjs";

const { ok, end } = counter();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "synchro-orchmac-")));
process.once("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const ROOT = path.join(tmp, "du-an"), DRAFT = path.join(tmp, "nhap");
fs.mkdirSync(path.join(ROOT, "src"), { recursive: true });
fs.mkdirSync(DRAFT);
const LICH = "export const thu = [\n  \"hai\",\n  \"ba\",\n];\n";
fs.writeFileSync(path.join(ROOT, "src/lich.ts"), LICH);
fs.writeFileSync(path.join(ROOT, "src/gia.ts"), "export const gia = 10;\n");
fs.writeFileSync(path.join(ROOT, ".env"), "KHOA=sieu-bi-mat\n");
const git = (...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=T", ...a], { cwd: ROOT, encoding: "utf8" });
git("init", "-q"); git("add", "-A"); git("commit", "-qm", "đầu");

const live = { devices: [], calls: [], cloud: [], deny: false };
const t = (name, readOnly = false) => ({ name, description: name, readOnly, label: `${name} {path}`,
  input_schema: { type: "object", properties: {} } });
const say = (content, isError = false) => ({ t: "result", r: { ok: true, content, ...(isError ? { isError } : {}) } });
const relay = (url, b) => {
  if (url !== "/desktop") { live.cloud.push(JSON.stringify(b)); return null; }
  if (b.op === "status") return { devices: live.devices };
  if (b.op === "manifest") return { m: { device: { id: "dk1", name: "MacBook Air" }, state: "online",
    folders: [{ name: "du-an", path: ROOT, mode: "rw" }], draft: DRAFT, tree: "",
    tools: [t("fs_read", true), t("fs_list", true), t("fs_write"), t("shell_run")] } };
  const { tool, input } = b.env;
  live.calls.push({ tool, input });
  if (live.deny) return say("Người dùng không cho phép việc này.", true);
  if (tool === "fs_read") {
    if (!fs.existsSync(input.path)) return say("Không có tệp.", true);
    const rows = fs.readFileSync(input.path, "utf8").split("\n");
    return say(`${input.path} · ${rows.length} dòng\n${rows.map((l, i) => `${i + 1}│${l}`).join("\n")}`);
  }
  if (tool === "fs_write") { fs.writeFileSync(input.path, input.content); return say("Đã ghi."); }
  if (tool === "shell_run") {
    const r = spawnSync("bash", ["-c", input.command], { cwd: input.cwd, encoding: "utf8" });
    return say(`${r.stdout}${r.stderr}\n\n[mã thoát ${r.status} · thư mục ${input.cwd} · tab 1]`, r.status !== 0);
  }
  return say("xong");
};
const L = await openPowers({ relay, plan: false, more: ["server/codestore", "server/desktop/folders", "server/orchestra/flows"] });
const uid = L.user.id, now = Date.now();
L.m.authstore.db().prepare(`INSERT INTO desktop_devices
  (id, user_id, pubkey, name, os, arch, app_version, remote, created_at, last_seen, revoked_at)
  VALUES ('dk1', ?, 'pk', 'MacBook Air', 'darwin', 'arm64', '0.1.0', 0, ?, ?, NULL)`).run(uid, now, now);
live.devices = [{ id: "dk1", since: 1, remote: false }];

const ASK = "Thêm thứ tư vào src/lich.ts cho phần giao diện, tăng giá ở src/gia.ts cho API, sau đó viết kiểm thử rồi "
  + "kiểm tra lại toàn bộ";
const PATCH = "--- a/src/lich.ts\n+++ b/src/lich.ts\n@@ -1,4 +1,5 @@\n export const thu = [\n   \"hai\",\n   \"ba\",\n+  \"tư\",\n ];\n";
const BAD = "--- a/src/gia.ts\n+++ b/src/gia.ts\n@@ -1 +1 @@\n-export const gia = 99;\n+export const gia = 20;\n";
const PLAN = { split: true, title: "Lịch và giá", tasks: [
  { id: "t1", title: "Thêm thứ tư", role: "staff", needs: ["code"], size: "m", do: "Thêm thứ tư", out: "bản vá", deps: [],
    files: ["src/lich.ts", ".env", "../ngoai.txt"] },
  { id: "t2", title: "Tăng giá", role: "staff", needs: ["code"], size: "m", do: "Nhân đôi con số", out: "bản vá", deps: [], files: ["src/gia.ts"] },
] };
const seen = [];
L.lab.say = (q) => {
  const sys = JSON.stringify(q.system ?? ""), all = JSON.stringify(q.messages);
  if (/CHIA VIỆC/.test(sys)) { seen.push({ k: "plan", all }); return JSON.stringify(PLAN); }
  if (/unified diff/.test(sys)) {
    seen.push({ k: "work", all });
    return `Xong.\n\`\`\`diff\n${/Nhân đôi con số/.test(all) ? BAD : PATCH}\`\`\`\n`;
  }
  if (/quản lý/i.test(sys) && !q.tools?.length) return "[]";
  seen.push({ k: "lead", all });
  return "Đã làm xong hai phần.";
};
const sidOf = (n) => String(1733300000000 + n);
const open = (sid) => {
  L.m["server/codestore"].patchSession(uid, Number(sid), { title: "Phiên thử" });
  L.m["server/desktop/folders"].connectFolder(uid, `code-${sid}`, "dk1", { id: "g1", name: "du-an", path: ROOT, mode: "rw" });
};
const go = async (sid, o = {}) => {
  seen.length = live.calls.length = live.cloud.length = 0;
  const r = await L.turn({ sid, text: ASK, body: { team: true, perm: { mode: "auto", allow: [] }, ...o }, from: "desktop" });
  return { ...r, orch: r.of("orch").at(-1)?.state, work: seen.filter((x) => x.k === "work"), lead: seen.find((x) => x.k === "lead") };
};

console.log("1. Nhóm làm trên thư mục của máy Mac");
let last;
{
  open(sidOf(1));
  const r = await go(sidOf(1), { desktop: { device: "dk1" } });
  ok(r.orch?.phase === "done" && r.orch.tasks.length === 2, "nhóm chạy và xong", [r.orch?.phase, r.of("error"), r.text]);
  ok(!r.evs.some((e) => e.t === "think" && /một model làm/.test(e.text)), "không còn báo phiên trên máy chỉ có một model làm");
  ok(!live.cloud.some((c) => /git (status|ls-files)|--check/.test(c)), "không đọc nhầm sang workspace đám mây", live.cloud);
  const src = r.work.find((x) => /src\/lich.ts ---/.test(x.all))?.all ?? "";
  ok(src.includes("export const thu") && !src.includes("1│"), "thành viên thấy chữ thật của tệp, không kèm số dòng", src.slice(0, 900));
  ok(!JSON.stringify(seen).includes("sieu-bi-mat"), "tệp giữ khóa không tới thành viên");
  ok(!live.calls.some((c) => /\.env$|ngoai/.test(String(c.input.path))), "không đọc tệp khóa hay tệp ngoài thư mục",
    live.calls.map((c) => c.input.path));
  last = r.orch;
  const t1 = r.orch.tasks[0], t2 = r.orch.tasks[1];
  ok(!t1.conflict && t2.conflict && /gia\.ts/.test(t2.note ?? ""), "bản vá khớp thì qua, bản không khớp ghi rõ tệp", r.orch.tasks);
  ok(t1.unapplied === true, "trưởng nhóm chưa áp bản vá đã qua kiểm: thẻ nói rõ", t1);
  ok(git("status", "--porcelain") === "" && fs.readFileSync(path.join(ROOT, "src/lich.ts"), "utf8") === LICH,
    "thử bản vá không ghi gì vào dự án", git("status", "--porcelain"));
  ok(live.calls.filter((c) => c.tool === "fs_write").every((c) => c.input.path.startsWith(`${DRAFT}/`)),
    "bản vá thử nằm ở thư mục nháp");
  ok(/orchestra_results/.test(r.lead?.all ?? ""), "trưởng nhóm nhận kết quả của nhóm trong cùng lượt");
}

// Bấm vào một phần trên thẻ của Levitate: route trả đúng chữ và bản vá phần đó đã nộp, chỉ cho chủ của nhóm.
{
  const part = async (id, p) => {
    const r = await L.call("GET", `/api/orchestra?id=${encodeURIComponent(id)}&part=${p}`);
    return { status: r.status, json: await r.json() };
  };
  const t1 = await part(last.id, "t1");
  ok(t1.status === 200 && /^Xong/.test(t1.json.text) && t1.json.diff.includes("+  \"tư\""), "xem được kết quả và bản vá của một phần", t1);
  ok((await part(last.id, "t9")).status === 404 && (await part("nhom-la", "t1")).status === 404, "phần hay nhóm lạ: không có");
  const F = L.m["server/orchestra/flows"], other = "nguoi-khac";
  ok(F.serverPart(other, last.id, "t1") === null, "tài khoản khác không đọc được");
  ok(!JSON.stringify(F.listServerFlows(uid)).includes("+  \\\"tư"), "danh sách nhóm không kèm chữ các phần");
  F.noteServerFlow(uid, "chat:c1", { ...last, id: "chat-1" });
  F.noteServerPart(uid, "chat-1", "t1", "chữ của khung chat");
  ok(F.serverPart(uid, "chat-1", "t1") === null, "nhóm của khung chat: không giữ chữ nào");
}

console.log("\n2. Máy không cho đọc");
{
  open(sidOf(2));
  live.deny = true;
  const r = await go(sidOf(2), { desktop: { device: "dk1" } });
  live.deny = false;
  ok(r.of("done").length === 1 && !r.of("error").length, "lượt vẫn xong", r.of("error"));
  ok(r.orch?.tasks.every((x) => x.note === "Bản vá chưa kiểm được"), "thẻ nói bản vá chưa kiểm được", r.orch?.tasks);
}

console.log("\n3. Phiên ở workspace đám mây");
{
  const r = await go(sidOf(3));
  ok(r.orch?.phase === "done" && live.cloud.some((c) => /git ls-files/.test(c)), "nhóm đọc workspace như trước", [r.orch?.phase, live.cloud]);
  ok(!live.calls.some((c) => c.tool === "shell_run"), "không đụng tới máy Mac", live.calls);
}
end();
