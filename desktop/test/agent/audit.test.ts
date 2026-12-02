// R11: mọi lời gọi đều ghi nhật ký (kể cả bị từ chối, bị chặn, tạm dừng); chuỗi băm phát hiện dòng bị sửa hay xóa.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Audit, type AuditInput } from "../../src/agent/audit";
import { tmpDir } from "./helpers";

const line = (decision: AuditInput["decision"], summary = ""): AuditInput => ({
  uid: "u1",
  device: "d1",
  chat: "c",
  turn: "t",
  origin: "desktop",
  tool: "shell_run",
  cls: "exec",
  target: "/p",
  decision,
  ms: 1,
  ok: decision === "auto",
  summary,
});

test("chuỗi băm: nguyên vẹn thì ok; sửa, xóa hay chèn dòng thì chỉ ra dòng đầu tiên bị đổi", () => {
  const dir = tmpDir("audit");
  const a = new Audit(dir, (s) => s.replace(/secret/g, "[bí mật]"));
  for (const d of ["auto", "denied", "blocked", "paused", "bad_mac"] as const) a.append(line(d, `secret ${d}`));
  const day = a.days()[0];
  assert.deepEqual(a.verify(day), { ok: true });
  // Mở lại app: nối tiếp đúng chuỗi.
  new Audit(dir, (s) => s).append(line("once"));
  assert.deepEqual(a.verify(day), { ok: true });
  const file = path.join(dir, `${day}.jsonl`);
  const lines = fs.readFileSync(file, "utf8").trim().split("\n");
  assert.ok(!lines.join("").includes("secret"));
  fs.writeFileSync(file, [lines[0], lines[1].replace("denied", "auto"), ...lines.slice(2)].join("\n") + "\n");
  assert.deepEqual(a.verify(day), { ok: false, line: 3, day });
  fs.writeFileSync(file, [lines[0], ...lines.slice(2)].join("\n") + "\n");
  assert.deepEqual(a.verify(day), { ok: false, line: 2, day });
});

test("lọc, xuất CSV, dọn tệp cũ hơn 90 ngày", () => {
  const dir = tmpDir("audit");
  let now = Date.now() - 100 * 86_400_000;
  const a = new Audit(
    dir,
    (s) => s,
    () => now,
  );
  a.append(line("auto"));
  now = Date.now();
  a.append(line("denied"));
  a.append(line("auto"));
  const today = a.days().at(-1)!;
  assert.equal(a.read(today, { decision: "denied" }).length, 1);
  assert.match(a.csv(today).split("\n")[0], /^ts,seq,chat/);
  assert.equal(a.days().length, 2);
  a.prune();
  assert.equal(a.days().length, 1);
});
