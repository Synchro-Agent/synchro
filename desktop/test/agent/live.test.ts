// Kịch bản "Xong khi" của nhóm bridge trên máy chủ thật (dev-mock, model giả) với lõi thật của app: đăng nhập qua
// "trình duyệt" (PKCE), ghép nối khóa Ed25519, kênh WebSocket qua dịch vụ chuyển tiếp, lượt chat thật gọi công cụ trên
// máy (fs_list, fs_read .xlsx, fs_write vào nháp, shell_run "git status" không hỏi, "npm test" hỏi rồi "Trong phiên
// này"), tạm dừng (không còn công cụ, lời gọi trả paused), gỡ máy ở web (app về "chưa ghép nối").
// Cần dev-mock đang chạy: SYNCHRO_URL=http://localhost:3200 npm test -- live. Không có SYNCHRO_URL thì bỏ qua.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { signEnvelope } from "../../../shared/desktop/canon";
import { localGesture, pickedPath } from "../../src/agent/brands";
import type { CardView } from "../../src/agent/approvals";
import type { Http, WsLike } from "../../src/agent/channel";
import { Core } from "../../src/agent/core";
import { fakeCipher, forkPty, SCRIPTS, tmpDir } from "./helpers";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const XLSX = require("xlsx") as typeof import("xlsx");

const B = process.env.SYNCHRO_URL ?? "";
const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const WS_AGENT = process.env.WS_AGENT_URL ?? "http://127.0.0.1:4012";
const WS_SECRET = "mock-workspace-secret-for-dev-only-0123456789";
const MODEL = "anthropic/claude-haiku-5-5";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type J = Record<string, unknown> & { error?: string };

/** Một "trình duyệt" có hũ cookie riêng. origin: gửi Origin như trang Synchro thật (view web cùng nguồn). */
function browser(origin = true) {
  let cookie = "";
  const f = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { "content-type": "application/json", ...headers };
    if (origin) h.origin = B;
    if (cookie) h.cookie = cookie;
    const r = await fetch(B + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    let j: J = {};
    try {
      j = (await r.json()) as J;
    } catch (e) {
      // Thân không phải JSON (ví dụ 204): kiểm thử đọc mã trạng thái.
      j = { error: (e as Error).message };
    }
    return { s: r.status, j };
  };
  return Object.assign(f, {
    cookie: () => cookie,
    set: (c: string) => {
      cookie = c;
    },
  });
}
type Browser = ReturnType<typeof browser>;

async function member(): Promise<{ me: Browser; email: string }> {
  const me = browser();
  const email = `live-${crypto.randomBytes(3).toString("hex")}@synchro.test`;
  const profile = { fullName: "Live Desk", birthDate: "2000-01-01" };
  await me("POST", "/api/auth/signup", { email, password: "Member-pass-123", profile });
  await me("POST", "/api/auth/login", { email, password: "Member-pass-123" });
  const admin = browser();
  await admin("POST", "/api/auth/login", { email: "admin@synchro.test", password: "synchro-mock-123" });
  const users = (await admin("GET", "/api/admin")).j.users as { id: string; email: string; perms: J }[];
  const u = users.find((x) => x.email === email)!;
  const features = Object.fromEntries(Object.keys(u.perms.features as J).map((k) => [k, true]));
  await admin("PATCH", `/api/admin/users/${u.id}`, { action: "set_perms", perms: { models: ["*"], features } });
  return { me, email };
}

/** Lõi của app nối máy chủ thật: HTTP qua fetch (cookie của "view web" chỉ gửi khi cần), WebSocket qua ws. */
function liveCore(web: Browser) {
  const dir = tmpDir("live");
  const cards: CardView[] = [];
  const http: Http = async (p, body, o = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json", ...(o.headers ?? {}) };
    if (o.cookie) headers.cookie = web.cookie();
    const r = await fetch(B + p, { method: "POST", headers, body: JSON.stringify(body ?? {}) });
    let json: J | null = null;
    try {
      json = (await r.json()) as J;
    } catch (e) {
      console.error("[live] trả lời không phải JSON:", p, (e as Error).message);
    }
    return { status: r.status, json };
  };
  const core = new Core({
    dataDir: path.join(dir, "data"),
    server: B,
    cipher: fakeCipher(),
    http,
    ws: (url) => new WebSocket(url, { maxPayload: 8 * 1048576 }) as unknown as WsLike,
    pty: forkPty,
    scripts: SCRIPTS(),
    trash: async (p) => fs.rmSync(p, { recursive: true, force: true }),
    ui: {
      show: (c) => {
        const i = cards.findIndex((x) => x.id === c.id);
        if (i >= 0) cards[i] = c;
        else cards.push(c);
      },
      hide: (id) => {
        const i = cards.findIndex((x) => x.id === id);
        if (i >= 0) cards.splice(i, 1);
      },
      changed: () => {},
    },
    confirmElevated: async () => false,
    meta: { name: "Mac thử thật", os: "darwin", arch: process.arch, app: "0.0.0-live" },
    // Bài thử không đụng dấu sudo thật của máy.
    sudoReset: async () => {},
    env: async () => ({ PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: os.homedir(), LANG: "en_US.UTF-8" }),
  });
  return { core, cards, http, dir };
}

async function until(f: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error(`hết giờ chờ: ${what}`);
    await sleep(50);
  }
}

test("kịch bản Xong khi của nhóm bridge với dev-mock", { skip: !B && "cần SYNCHRO_URL (dev-mock)" }, async () => {
  const { me } = await member();
  const app = browser();
  const L = liveCore(app);
  const { core, cards } = L;
  // Kịch bản này kiểm thẻ duyệt, nên bật "Hỏi trước khi thao tác" như người dùng bật trong Cài đặt; chế độ Tự động
  // mặc định (lệnh chạy ngay, không thẻ) đã có bài đầu-cuối riêng ở test/e2e/desktop.e2e.mjs.
  core.setMode("ask");
  try {
    // 1. Đăng nhập qua trình duyệt hệ thống: app mở /desktop/signin?h=…, người dùng bấm Đăng nhập trong trình duyệt.
    let opened = "";
    const h = await core.signin.start(L.http, "Mac thử thật", (url) => {
      opened = url;
    });
    assert.ok(opened.includes(`/desktop/signin?h=${h}`), opened);
    const ok = await me("POST", "/api/desktop/signin/approve", { h });
    const link = new URL(String(ok.j.redirect));
    assert.equal(link.protocol, "synchro:");
    const fin = await core.signin.finish(L.http, h, link.searchParams.get("code")!);
    app.set(`${fin.cookie.name}=${fin.cookie.value}`);
    core.setWho(fin.user);

    // 2. setWho vừa rồi tự ghép nối (không bước ghép nối nào cho người dùng): khóa riêng vào kho, vé ký Ed25519,
    // WebSocket tới relay. Gọi thêm core.pair() ở đây sẽ thành hai máy của cùng một app.
    await until(() => core.phase() === "online", 10_000, "kết nối");
    const own = (await (await fetch(`${B}/api/desktop`, { headers: { cookie: me.cookie() } })).json()) as J;
    assert.equal((own.devices as unknown[]).length, 1, "đúng một máy sau khi đăng nhập");

    // 3. Gắn thư mục dự án (đúng đường của hộp chọn) cho đoạn chat.
    const conv = `live-${crypto.randomBytes(3).toString("hex")}`;
    const proj = tmpDir("proj");
    execFileSync("git", ["init", "-q"], { cwd: proj });
    const pkg = { name: "p", scripts: { test: "echo LIVE-TEST-OK" } };
    fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify(pkg));
    const wb = XLSX.utils.book_new();
    const rows = [
      ["Tháng", "Doanh thu"],
      ["1", 120],
      ["2", 150],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Q1");
    XLSX.writeFile(wb, path.join(proj, "báo cáo.xlsx"));
    await core.grants.add(pickedPath(proj), conv, "rw", "chat");
    const draft = core.draftDir(conv);

    const turn = (steps: unknown[]) =>
      app("POST", "/api/llm", {
        system: "",
        model: MODEL,
        skills: true,
        conv,
        messages: [{ role: "user", content: `#seq=${JSON.stringify(steps)}` }],
        desktop: { device: core.keys.id() },
      });
    const sums = (r: { j: J }) =>
      ((r.j.trace as { summary?: string }[] | undefined) ?? []).map((x) => x.summary).join("\n");
    const lastTools = async () => {
      const last = (await (await fetch(`${MOCK}/_debug/last`)).json()) as {
        anthropic?: { tools?: { name: string }[] };
      };
      return (last.anthropic?.tools ?? []).map((t) => t.name);
    };

    // 4. fs_list, fs_read .xlsx, fs_write vào nháp, shell_run "git status": không thẻ duyệt nào.
    const r1 = await turn([
      { tool: "fs_list", args: { path: proj } },
      { tool: "fs_read", args: { path: path.join(proj, "báo cáo.xlsx") } },
      { tool: "fs_write", args: { path: path.join(draft, "tóm tắt.md"), content: "# Tóm tắt" } },
      { tool: "shell_run", args: { command: "git status", why: "xem trạng thái", cwd: proj } },
    ]);
    assert.equal(r1.s, 200, JSON.stringify(r1.j));
    const t1 = sums(r1);
    assert.ok(t1.includes("báo cáo.xlsx") && t1.includes("package.json"), t1);
    assert.ok(/Q1/.test(t1) && t1.includes("150"), t1);
    assert.ok(fs.existsSync(path.join(draft, "tóm tắt.md")), "tệp nháp đã ghi trên máy");
    assert.ok(/No commits yet|On branch/.test(t1), t1);
    assert.equal(cards.length, 0, "không hỏi việc chỉ đọc, ghi nháp, git status");
    assert.ok((await lastTools()).includes("shell_run"), "model thấy công cụ của máy");

    // 5. "npm test": thẻ duyệt hiện trên máy, chat nhận "đang chờ duyệt"; chọn "Trong phiên này".
    const p2 = turn([{ tool: "shell_run", args: { command: "npm test", why: "chạy kiểm thử", cwd: proj } }]);
    await until(() => cards.length > 0, 15_000, "thẻ duyệt");
    assert.match(cards[0].items[0].title, /Chạy lệnh trong Terminal/);
    const shown = cards[0];
    const items = shown.items.map((i) => i.id);
    assert.ok(core.approvals.answer({ id: shown.id, ticket: shown.ticket, choice: "session", items }));
    const r2 = await p2;
    assert.ok(sums(r2).includes("LIVE-TEST-OK"), sums(r2));
    const r3 = await turn([{ tool: "shell_run", args: { command: "npm test", why: "chạy lại", cwd: proj } }]);
    assert.ok(sums(r3).includes("LIVE-TEST-OK"), sums(r3));
    assert.equal(cards.length, 0, "lần sau trong phiên không hỏi lại");

    // 6. Tạm dừng: lượt mới không có công cụ của máy; lời gọi gửi thẳng qua relay trả paused.
    core.doPause("web");
    await sleep(200);
    await turn([{ tool: "fs_list", args: { path: proj } }]);
    assert.ok(!(await lastTools()).includes("fs_list"), "tạm dừng: model không thấy công cụ của máy");
    const st = (await (await fetch(`${B}/api/desktop`, { headers: { cookie: me.cookie() } })).json()) as J;
    const dev = (st.devices as { state: string }[])[0];
    assert.equal(dev.state, "paused");
    core.pause.resume(localGesture());
    assert.equal(core.phase(), "online");

    // HMAC sai qua relay: máy từ chối, có dòng nhật ký.
    const now = Date.now();
    const forged = signEnvelope("khóa-đoán", {
      v: 1,
      id: crypto.randomBytes(6).toString("hex"),
      uid: fin.user.id,
      device: core.keys.id()!,
      conv,
      turn: "t",
      origin: "desktop",
      tool: "fs_list",
      input: { path: proj },
      taint: false,
      iat: now,
      exp: now + 60_000,
    });
    const rr = await fetch(`${WS_AGENT}/desktop`, {
      method: "POST",
      headers: { authorization: `Bearer ${WS_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ u: fin.user.id, d: core.keys.id(), op: "call", env: forged, timeout: 5000 }),
    });
    const lines = (await rr.text()).trim().split("\n");
    const res = JSON.parse(lines[lines.length - 1]) as { r: { ok: boolean; code?: string } };
    assert.equal(res.r.code, "bad_mac", JSON.stringify(res));

    // 7. Gỡ máy ở web: app nhận bye revoked, xóa khóa riêng, về "chưa ghép nối".
    const id = core.keys.id();
    const rm = await me("POST", "/api/desktop", { op: "remove", id });
    assert.equal(rm.s, 200, JSON.stringify(rm.j));
    await until(() => !core.keys.paired(), 10_000, "về chưa ghép nối");
    assert.equal(core.phase(), "unpaired");
  } finally {
    await core.shutdown();
  }
});
