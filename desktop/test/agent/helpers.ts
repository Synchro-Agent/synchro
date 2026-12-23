// Đồ dùng chung cho kiểm thử cầu nối: thư mục tạm, bộ mã hóa giả thay safeStorage, phong bì lời gọi đã ký, Core chạy
// bằng Node (PtyHost fork như utilityProcess), kênh HTTP/WebSocket giả.
import { fork } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { signEnvelope } from "../../../shared/desktop/canon";
import type { CallEnvelope, CallOrigin } from "../../../shared/desktop/protocol";
import { pickedPath } from "../../src/agent/brands";
import type { CardView } from "../../src/agent/approvals";
import { Core } from "../../src/agent/core";
import type { Cipher } from "../../src/agent/secrets";
import type { Transport } from "../../src/agent/shell/ptyclient";

export function tmpDir(tag = "t") {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `synchro-${tag}-`)));
}

/** Mã hóa giả nhưng thật sự đổi byte (XOR), để kiểm thử thấy được tệp kho không chứa chữ rõ. */
export const fakeCipher = (on = true): Cipher => {
  const k = crypto.randomBytes(32);
  const x = (b: Buffer) => Buffer.from(b.map((v, i) => v ^ k[i % k.length]));
  return { available: () => on, encrypt: (s) => x(Buffer.from(s, "utf8")), decrypt: (b) => x(b).toString("utf8") };
};

export const KEY = "test-call-key";
let n = 0;
export function env(
  o: Partial<CallEnvelope> & { tool: string; input?: Record<string, unknown> },
  key = KEY,
): CallEnvelope {
  const now = Date.now();
  return signEnvelope(key, {
    v: 1,
    id: `c${++n}-${crypto.randomBytes(3).toString("hex")}`,
    uid: "u1",
    device: "d1",
    conv: "chat1",
    turn: "t1",
    origin: "desktop" as CallOrigin,
    input: {},
    taint: false,
    iat: now,
    exp: now + 60_000,
    ...o,
  });
}

export function forkPty(): Transport {
  const p = fork(path.join(process.env.SYNCHRO_TEST_OUT!, "ptyhost.process.js"), [], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  return {
    send: (m) => p.send(m),
    onMessage: (f) => p.on("message", (m) => f(m as never)),
    kill: () => p.kill(),
  };
}

export const SCRIPTS = () => path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "src/agent/shell/scripts");

// sudoResets: số lần lõi xóa dấu sudo trước một lệnh của model (bài thử không đụng sudo thật của máy).
export type TestCore = {
  core: Core;
  cards: CardView[];
  trashed: string[];
  sudoResets: { n: number };
  dir: string;
  close(): Promise<void>;
};
/**
 * Core đã "ghép nối" (khóa thiết bị trong kho), tài khoản u1, thiết bị d1; thẻ duyệt gom vào cards. Mặc định ở chế độ
 * "Hỏi trước khi thao tác", vì phần lớn kiểm thử ở đây xét đường đi của thẻ duyệt; chế độ mặc định của app ("Tự
 * động") có kiểm thử riêng (mode: "auto"). trashMs: máy bận, việc bỏ vào Thùng rác xong chậm chừng đó.
 */
export function testCore(
  o: { env?: Record<string, string>; elevated?: boolean; mode?: "ask" | "auto"; trashMs?: number } = {},
): TestCore {
  const dir = tmpDir("core");
  const cards: CardView[] = [];
  const trashed: string[] = [];
  const sudoResets = { n: 0 };
  const trashDir = path.join(dir, "Trash");
  const core = new Core({
    dataDir: path.join(dir, "data"),
    home: dir,
    server: "http://test.invalid",
    cipher: fakeCipher(),
    http: async () => ({ status: 503, json: null }),
    ws: () => {
      throw new Error("không có mạng trong kiểm thử");
    },
    pty: forkPty,
    scripts: SCRIPTS(),
    trash: async (p) => {
      fs.mkdirSync(trashDir, { recursive: true });
      fs.renameSync(p, path.join(trashDir, `${Date.now()}-${path.basename(p)}`));
      trashed.push(p);
      if (o.trashMs) await new Promise((r) => setTimeout(r, o.trashMs));
    },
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
    confirmElevated: async () => o.elevated ?? false,
    meta: { name: "Mac thử", os: "darwin", arch: process.arch, app: "0.0.0-test" },
    sudoReset: async () => {
      sudoResets.n++;
    },
    env: async () =>
      o.env ?? {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: process.env.HOME ?? os.homedir(),
        LANG: "en_US.UTF-8",
      },
  });
  core.vault.set("device.id", "d1");
  core.vault.set("device.uid", "u1");
  core.vault.set("device.key", "x");
  core.setWho({ id: "u1", email: "u1@synchro.test" });
  core.setMode(o.mode ?? "ask");
  return { core, cards, trashed, sudoResets, dir, close: () => core.shutdown() };
}

/** Thư mục đã cấp qua "hộp chọn" (đúng đường mà pickers.ts của app đi). */
export async function grant(core: Core, dir: string, mode: "ro" | "rw" = "rw", chat = "chat1") {
  return core.grants.add(pickedPath(dir), chat, mode, "chat");
}

/** Đợi thẻ duyệt xuất hiện rồi trả lời bằng đúng vé của thẻ. */
export async function answer(t: TestCore, choice: "once" | "session" | "always" | "deny", ms = 5000) {
  const end = Date.now() + ms;
  while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  const c = t.cards[0];
  if (!c) throw new Error("không có thẻ duyệt");
  // Như view thẻ duyệt: gửi đúng các mục đang hiện.
  return t.core.approvals.answer({ id: c.id, ticket: c.ticket, choice, items: c.items.map((i) => i.id) });
}

export const noop = () => {};
