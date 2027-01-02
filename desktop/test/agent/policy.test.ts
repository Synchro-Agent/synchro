// R1 (đúng tài khoản), R7 (lớp nguy hiểm không bao giờ có "luôn"), R12 (lượt từ thiết bị khác, việc tự động),
// taint, chế độ Tự động (mặc định) và Hỏi trước khi thao tác, policy.json bị sửa ngoài app.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { CallOrigin } from "../../../shared/desktop/protocol";
import type { PermSpec, RiskClass } from "../../src/contracts";
import { gate, Policy } from "../../src/agent/policy";
import { env, tmpDir } from "./helpers";

const open = { paused: false, locked: false, by: null, since: null };
const ok = { whoami: { uid: "u1" }, device: { id: "d1", uid: "u1" }, pause: open, remote: false };
const spec = (cls: RiskClass, key = `${cls}:k`, more: Partial<PermSpec> = {}): PermSpec => ({
  cls,
  key,
  target: { kind: "none", id: key, label: key },
  title: cls,
  detail: "",
  session: true,
  always: true,
  ...more,
});
const fresh = () => new Policy(path.join(tmpDir("pol"), "policy.json"), () => "k".repeat(32));
// Người dùng bật "Hỏi trước khi thao tác".
const asking = () => {
  const p = fresh();
  p.setMode("ask");
  return p;
};

test("R1: lời gọi phải của đúng tài khoản đang đăng nhập và đúng thiết bị", () => {
  assert.equal(gate(env({ tool: "x" }), ok), null);
  assert.equal(gate(env({ tool: "x", uid: "u2" }), ok)?.code, "wrong_account");
  assert.equal(gate(env({ tool: "x", device: "d2" }), ok)?.code, "wrong_account");
  assert.equal(gate(env({ tool: "x" }), { ...ok, whoami: { uid: "u2" } })?.code, "wrong_account");
  assert.equal(gate(env({ tool: "x" }), { ...ok, whoami: null })?.code, "wrong_account");
  assert.equal(gate(env({ tool: "x" }), { ...ok, device: { id: "d1", uid: "u9" } })?.code, "wrong_account");
});

test("R3 ở cổng: tạm dừng và khóa máy chặn trước mọi kiểm tra khác", () => {
  assert.equal(gate(env({ tool: "x" }), { ...ok, pause: { ...open, paused: true, by: "tray" } })?.code, "paused");
  assert.equal(
    gate(env({ tool: "x" }), { ...ok, pause: { ...open, paused: true, locked: true, by: "lock" } })?.code,
    "locked",
  );
});

test("R12: lượt từ thiết bị khác và việc tự động cần bật 'Cho phép từ thiết bị khác'", () => {
  assert.equal(gate(env({ tool: "x", origin: "remote" }), ok)?.code, "blocked");
  assert.equal(gate(env({ tool: "x", origin: "task" }), ok)?.code, "blocked");
  assert.equal(gate(env({ tool: "x", origin: "remote" }), { ...ok, remote: true }), null);
  // Nguồn lạ (máy chủ mới hơn app, phong bì dựng sai) không được coi như lượt từ chính cửa sổ này.
  const odd = env({ tool: "x", origin: "code" as CallOrigin });
  assert.equal(gate(odd, ok)?.code, "blocked");
  assert.equal(fresh().decide([spec("exec-danger")], odd).kind, "ask");
  const p = asking();
  // Việc tự động chỉ chạy những gì đã "Luôn": lớp tự chạy mặc định thì được, lớp cần hỏi thì bị chặn ngay.
  assert.equal(p.decide([spec("fs-read")], env({ tool: "x", origin: "task" })).kind, "auto");
  assert.equal(p.decide([spec("exec")], env({ tool: "x", origin: "task" })).kind, "blocked");
  p.remember([spec("exec")], env({ tool: "x" }), "always");
  assert.equal(p.decide([spec("exec")], env({ tool: "x", origin: "task" })).kind, "rule");
});

test("R7: elevated, exec-danger, fs-secret, send không bao giờ có 'luôn' hay 'trong phiên', dù công cụ khai gì", () => {
  const p = asking();
  for (const cls of ["elevated", "exec-danger", "fs-secret", "send"] as RiskClass[]) {
    const s = spec(cls, `${cls}:same`);
    p.remember([s], env({ tool: "x" }), "always");
    p.remember([s], env({ tool: "x" }), "session");
    const v = p.decide([s], env({ tool: "x" }));
    assert.equal(v.kind, "ask", cls);
    assert.equal(v.kind === "ask" && (v.specs[0].always || v.specs[0].session), false, cls);
  }
  assert.equal(p.listRules().length, 0);
});

test("mặc định Tự động: việc bình thường lẫn lớp nguy hiểm đều chạy không hỏi khi chưa đọc nội dung lạ", () => {
  const p = fresh();
  assert.equal(p.mode, "auto");
  for (const cls of ["exec", "fs-overwrite", "fs-delete", "app-launch", "app-control", "automation", "screen",
    "clipboard-read", "mcp-write", "exec-danger", "elevated", "fs-secret", "send"] as RiskClass[]) {
    assert.equal(p.decide([spec(cls)], env({ tool: "x" })).kind, "auto", cls);
  }
  // Spec có lý do chặn (app nhạy cảm, chính cửa sổ Synchro) vẫn bị chặn ở mọi chế độ.
  assert.equal(p.decide([spec("app-control", "k", { blocked: "Keychain" })], env({ tool: "x" })).kind, "blocked");
});

test("chắn ngầm sau nội dung lạ: lớp nguy hiểm hỏi mỗi lần, chạy mã hay điều khiển app hỏi một lần", () => {
  const p = fresh();
  for (const cls of ["exec-danger", "elevated", "fs-secret", "send"] as RiskClass[]) {
    const v = p.decide([spec(cls)], env({ tool: "x", taint: true }));
    assert.equal(v.kind, "ask", cls);
    // Hỏi một lần: thẻ không có "trong phiên" hay "luôn".
    assert.equal(v.kind === "ask" && (v.specs[0].session || v.specs[0].always), false, cls);
  }
  // Chạy lệnh, AppleScript, điều khiển hay mở app, đọc bộ nhớ tạm, MCP ghi: hỏi, cho "trong phiên này" theo khóa.
  for (const cls of ["exec", "automation", "app-control", "app-launch", "clipboard-read", "mcp-write"] as RiskClass[]) {
    const e = env({ tool: "x", taint: true, conv: `c-${cls}` });
    const v = p.decide([spec(cls)], e);
    assert.equal(v.kind, "ask", cls);
    p.remember([spec(cls)], e, "session");
    assert.equal(p.decide([spec(cls)], e).kind, "session", cls);
  }
  // Việc chỉ đọc trong app (tìm ghi chú, xem lịch) sau nội dung lạ: vẫn chạy.
  assert.equal(p.decide([spec("automation", "automation:notes", { readOnly: true })], env({ tool: "x", taint: true,
    conv: "c-ro" })).kind, "auto");
  // Hoàn tác được (bản sao, Thùng rác) hay chỉ đọc: vẫn chạy.
  for (const cls of ["fs-overwrite", "fs-delete", "fs-read", "exec-read", "screen"] as RiskClass[]) {
    assert.equal(p.decide([spec(cls)], env({ tool: "x", taint: true })).kind, "auto", cls);
  }
  // Dấu đã đọc nội dung lạ giữ theo đoạn chat dù lượt sau máy chủ không báo.
  p.noteTaint("c1");
  assert.equal(p.decide([spec("send")], env({ tool: "x", conv: "c1" })).kind, "ask");
  assert.equal(p.decide([spec("send")], env({ tool: "x", conv: "c2" })).kind, "auto");
  // Việc tự động không có ai để hỏi: việc cần hỏi sau nội dung lạ bị chặn, việc hoàn tác được vẫn chạy.
  assert.equal(p.decide([spec("exec-danger")], env({ tool: "x", origin: "task", taint: true })).kind, "blocked");
  assert.equal(p.decide([spec("exec")], env({ tool: "x", origin: "task", taint: true })).kind, "blocked");
  assert.equal(p.decide([spec("fs-overwrite")], env({ tool: "x", origin: "task", taint: true })).kind, "auto");
});

test("xóa vĩnh viễn luôn hỏi, ở mọi chế độ, không 'trong phiên', không 'luôn'; việc tự động bị chặn", () => {
  const gone = (key = "rm:k") => spec("exec-danger", key, { irreversible: true });
  for (const p of [fresh(), asking()]) {
    p.remember([gone()], env({ tool: "x" }), "always");
    p.remember([gone()], env({ tool: "x" }), "session");
    const v = p.decide([gone()], env({ tool: "x" }));
    assert.equal(v.kind, "ask", p.mode);
    assert.equal(v.kind === "ask" && (v.specs[0].session || v.specs[0].always), false, p.mode);
    assert.equal(p.decide([gone()], env({ tool: "x", origin: "task" })).kind, "blocked", p.mode);
  }
  // Lệnh exec thường đi kèm vẫn tự chạy ở chế độ Tự động, chỉ phần xóa vĩnh viễn hỏi.
  const v = fresh().decide([spec("exec"), gone()], env({ tool: "x" }));
  assert.equal(v.kind === "ask" && v.specs.length, 1);
});

test("guard: gõ vào tab của người dùng hỏi mỗi lần sau nội dung lạ hay từ thiết bị khác, dù đã cho trong phiên", () => {
  const typed = spec("exec", "user-tab:t1@c1", { guard: true, always: false });
  const p = fresh();
  assert.equal(p.decide([typed], env({ tool: "x", conv: "c1" })).kind, "auto");
  p.remember([typed], env({ tool: "x", conv: "c1", taint: true }), "session");
  assert.equal(p.decide([typed], env({ tool: "x", conv: "c1", taint: true })).kind, "ask");
  assert.equal(p.decide([typed], env({ tool: "x", conv: "c9", origin: "remote" })).kind, "ask");
  const q = asking();
  q.remember([typed], env({ tool: "x", conv: "c1" }), "session");
  assert.equal(q.decide([typed], env({ tool: "x", conv: "c1" })).kind, "session");
  assert.equal(q.decide([typed], env({ tool: "x", conv: "c1", origin: "remote" })).kind, "ask");
});

test("Tự động, lượt từ thiết bị khác: việc thường chạy, lớp nguy hiểm hỏi trên máy Mac; việc tự động bị chặn", () => {
  const p = fresh();
  for (const cls of ["exec", "fs-overwrite", "automation", "app-control"] as RiskClass[])
    assert.equal(p.decide([spec(cls)], env({ tool: "x", origin: "remote" })).kind, "auto", cls);
  for (const cls of ["exec-danger", "elevated", "fs-secret", "send"] as RiskClass[]) {
    assert.equal(p.decide([spec(cls)], env({ tool: "x", origin: "remote" })).kind, "ask", cls);
    assert.equal(p.decide([spec(cls)], env({ tool: "x", origin: "task" })).kind, "blocked", cls);
  }
});

test("policy.json của bản dựng trước (v1, Hỏi là mặc định) chuyển sang Tự động, giữ quy tắc Luôn", () => {
  const file = path.join(tmpDir("pol"), "policy.json");
  const key = () => "k".repeat(32);
  const p = new Policy(file, key);
  p.setMode("ask");
  p.remember([spec("exec", "exec:git push@/p")], env({ tool: "x" }), "always");
  const o = JSON.parse(fs.readFileSync(file, "utf8"));
  const body = JSON.stringify({ ...JSON.parse(o.body), v: 1 });
  const sig = crypto.createHmac("sha256", key()).update(body).digest("base64url");
  fs.writeFileSync(file, JSON.stringify({ body, sig }));
  const q = new Policy(file, key);
  assert.equal(q.mode, "auto");
  assert.equal(q.listRules().length, 1);
  // Người dùng tự chọn "Hỏi" ở bản mới thì giữ qua lần mở sau.
  q.setMode("ask");
  assert.equal(new Policy(file, key).mode, "ask");
});

test("Hỏi trước khi thao tác: trong phiên này theo đoạn chat; taint tạm bỏ quyền phiên, quy tắc Luôn vẫn giữ", () => {
  const p = asking();
  const s = spec("exec", "exec:npm test@/p");
  assert.equal(p.decide([s], env({ tool: "x" })).kind, "ask");
  p.remember([s], env({ tool: "x" }), "session");
  assert.equal(p.decide([s], env({ tool: "x" })).kind, "session");
  assert.equal(p.decide([s], env({ tool: "x", conv: "khác" })).kind, "ask");
  assert.equal(p.decide([s], env({ tool: "x", taint: true })).kind, "ask");
  p.remember([s], env({ tool: "x" }), "always");
  assert.equal(p.decide([s], env({ tool: "x", taint: true })).kind, "rule");
});

test("taint giữ theo đoạn chat qua các lượt; quyền cho sau khi đã đọc nội dung lạ thì vẫn dùng được", () => {
  const p = asking();
  const s = spec("exec", "exec:npm test@/p");
  p.remember([s], env({ tool: "x" }), "session");
  p.noteTaint("chat1");
  assert.ok(p.isTainted("chat1") && !p.isTainted("khác"));
  // Lượt sau máy chủ không báo taint, máy Mac vẫn nhớ đoạn chat này đã đọc nội dung lạ.
  assert.equal(p.decide([s], env({ tool: "x", taint: false })).kind, "ask");
  p.remember([s], env({ tool: "x" }), "session");
  assert.equal(p.decide([s], env({ tool: "x" })).kind, "session");
  assert.equal(p.decide([s], env({ tool: "x", conv: "khác" })).kind, "ask");
  p.clearSession("chat1");
  assert.equal(p.decide([s], env({ tool: "x" })).kind, "ask");
});

test("chế độ Tự sửa tệp: ghi đè và Thùng rác tự chạy, lệnh vẫn hỏi", () => {
  const p = fresh();
  p.setMode("edits");
  assert.equal(p.decide([spec("fs-overwrite")], env({ tool: "x" })).kind, "auto");
  assert.equal(p.decide([spec("fs-delete")], env({ tool: "x" })).kind, "auto");
  assert.equal(p.decide([spec("exec")], env({ tool: "x" })).kind, "ask");
});

test("spec có lý do chặn thì bị chặn, không hỏi", () => {
  const v = fresh().decide([spec("elevated", "k", { blocked: "root shell" })], env({ tool: "x" }));
  assert.deepEqual(v, { kind: "blocked", reason: "root shell" });
});

test("policy.json sửa ngoài app: bỏ qua quy tắc, chuyển sang Hỏi trước khi thao tác, báo tampered", () => {
  const file = path.join(tmpDir("pol"), "policy.json");
  const p = new Policy(file, () => "k".repeat(32));
  p.setMode("auto");
  p.remember([spec("exec", "exec:git push@/p")], env({ tool: "x" }), "always");
  const o = JSON.parse(fs.readFileSync(file, "utf8"));
  o.body = o.body.replace('"mode":"auto"', '"mode":"auto","x":1');
  fs.writeFileSync(file, JSON.stringify(o));
  const q = new Policy(file, () => "k".repeat(32));
  assert.equal(q.tampered, true);
  assert.equal(q.mode, "ask");
  assert.equal(q.listRules().length, 0);
});

const CLASSES: RiskClass[] = ["fs-read", "fs-secret", "fs-write", "fs-overwrite", "fs-delete", "exec-read", "exec",
  "exec-danger", "elevated", "app-launch", "app-control", "automation", "screen", "clipboard-read", "clipboard-write",
  "notify", "mcp-read", "mcp-write", "simulator", "code", "send"];
// Các lớp mà Toàn quyền thôi hỏi sau khi đoạn chat đã đọc web hay thư. Lớp nào không có ở đây phải y hệt Tự động.
const FREED = new Set<RiskClass>(["exec", "app-launch", "app-control", "automation", "clipboard-read", "mcp-write",
  "simulator", "code"]);

test("Toàn quyền: mọi lớp × chế độ × nội dung lạ × nguồn × loại đoạn chat; chỉ FREED của Levitate trên máy đổi", () => {
  for (const mode of ["auto", "edits", "ask"] as const) {
    const base = fresh();
    const full = fresh();
    full.setFull(true);
    base.setMode(mode);
    full.setMode(mode);
    for (const cls of CLASSES) for (const taint of [false, true]) {
      for (const origin of ["desktop", "remote", "task"] as CallOrigin[]) for (const conv of ["chat1", "code-7"]) {
        for (const guard of [false, true]) {
          const e = env({ tool: "x", conv, origin, taint });
          const s = spec(cls, `${cls}:k`, guard ? { guard } : {});
          const was = base.decide([s], e).kind;
          const now = full.decide([s], e).kind;
          const at = `${cls} ${mode} ${taint ? "lạ" : ""} ${origin} ${conv} ${guard ? "guard" : ""}`;
          const never = ["exec-danger", "elevated", "fs-secret", "send"].includes(cls);
          const on = mode === "auto" && origin === "desktop" && conv === "code-7" && taint && !never;
          if (on && (FREED.has(cls) || guard)) assert.equal(now, "auto", at);
          else assert.equal(now, was, at);
        }
        const gone = spec(cls, "rm:k", { irreversible: true });
        assert.notEqual(full.decide([gone], env({ tool: "x", conv, origin, taint })).kind, "auto", `${cls} xóa hẳn`);
        const no = spec(cls, "k", { blocked: "Keychain" });
        assert.equal(full.decide([no], env({ tool: "x", conv, origin, taint })).kind, "blocked", `${cls} bị chặn`);
      }
    }
  }
});

test("Toàn quyền: chưa hỏi thì chưa có; hạ một phiên giữ qua lần mở sau; sửa tệp ngoài app là mất", () => {
  const file = path.join(tmpDir("pol"), "policy.json");
  const key = () => "k".repeat(32);
  const at = (conv: string) => ({ origin: "desktop" as const, conv });
  const p = new Policy(file, key);
  assert.equal(p.full, null);
  assert.equal(p.fullFor(at("code-7")), false);
  p.setFull(true);
  assert.equal(p.fullFor(at("code-7")), true);
  // Khóa trông giống phiên Levitate mà không phải.
  for (const c of ["code-", "code-x", "xcode-7", "code-7/../8"]) assert.equal(p.fullFor(at(c)), false, c);
  p.lower("code-7");
  for (let i = 100; i < 599; i++) p.lower(`code-${i}`);
  const q = new Policy(file, key);
  assert.equal(q.fullFor(at("code-7")), false);
  assert.equal(q.fullFor(at("code-8")), true);
  // Danh sách giữ 500 phiên gần nhất, không phình mãi.
  q.lower("code-600");
  assert.equal(new Policy(file, key).isLowered("code-7"), false);
  assert.equal(new Policy(file, key).isLowered("code-600"), true);

  const o = JSON.parse(fs.readFileSync(file, "utf8"));
  o.body = o.body.replace('"lowered":', '"x":1,"lowered":');
  fs.writeFileSync(file, JSON.stringify(o));
  const bad = new Policy(file, key);
  assert.equal(bad.tampered, true);
  assert.equal(bad.full, false);
  assert.equal(bad.fullFor(at("code-8")), false);
});
