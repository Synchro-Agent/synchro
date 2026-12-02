// Tự ghép nối: đăng nhập Synchro trong app là máy tự nối với tài khoản (khóa Ed25519 vào kho bí mật, máy chủ giữ khóa
// công khai), không nút, không mã. Máy chủ đòi đăng nhập lại thì chờ người dùng; đổi tài khoản thì nối lại cho tài
// khoản mới; máy bị gỡ ở trang web thì không tự nối lại cho tới khi người dùng đăng nhập lại.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import test from "node:test";
import { adoptMessage } from "../../../shared/desktop/canon";
import type { Http } from "../../src/agent/channel";
import { Core } from "../../src/agent/core";
import { fakeCipher, forkPty, SCRIPTS, tmpDir } from "./helpers";

type Reply = { status: number; json: Record<string, unknown> | null };
type Seen = { path: string; body: Record<string, unknown>; cookie: boolean; header: string | undefined };

function makeCore(reply: (body: Record<string, unknown>, n: number) => Reply) {
  const seen: Seen[] = [];
  const adopts: Seen[] = [];
  const http: Http = async (p, body, o = {}) => {
    if (p === "/api/desktop/adopt") {
      adopts.push({ path: p, body: (body ?? {}) as Record<string, unknown>, cookie: !!o.cookie,
        header: o.headers?.["X-Synchro-Desktop"] });
      return { status: 200, json: { method: "desktop" } };
    }
    if (p !== "/api/desktop/pair") return { status: 503, json: null };
    const b = (body ?? {}) as Record<string, unknown>;
    seen.push({ path: p, body: b, cookie: !!o.cookie, header: o.headers?.["X-Synchro-Desktop"] });
    return reply(b, seen.length);
  };
  const core = new Core({
    dataDir: path.join(tmpDir("pair"), "data"),
    server: "http://test.invalid",
    cipher: fakeCipher(),
    http,
    ws: () => {
      throw new Error("không có mạng trong kiểm thử");
    },
    pty: forkPty,
    scripts: SCRIPTS(),
    trash: async () => {},
    ui: { show: () => {}, hide: () => {}, changed: () => {} },
    confirmElevated: async () => false,
    meta: { name: "Mac thử", os: "darwin", arch: process.arch, app: "0.0.0-test" },
    // Bài thử không đụng dấu sudo thật của máy.
    sudoReset: async () => {},
  });
  return { core, seen, adopts };
}

const settle = async (core: Core) => {
  for (let i = 0; i < 100 && core.phase() === "connecting" && !core.keys.paired(); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  await new Promise((r) => setTimeout(r, 10));
};
const ok = (uid: string) => () => ({ status: 200, json: { deviceId: `dk_${crypto.randomUUID()}`, uid, name: "Mac" } });

test("đăng nhập là tự ghép nối: một lời gọi /api/desktop/pair bằng cookie phiên, khóa riêng vào kho", async () => {
  const { core, seen } = makeCore(ok("u1"));
  try {
    assert.equal(core.phase(), "signed-out");
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].cookie, true, "dùng cookie phiên của view web");
    assert.equal(seen[0].header, "1", "header buộc trình duyệt preflight (chống CSRF)");
    assert.match(String(seen[0].body.pubkey), /^[\w-]{40,}$/);
    assert.equal(core.keys.paired(), true);
    assert.equal(core.keys.uid(), "u1");
    assert.notEqual(core.phase(), "unpaired");
    assert.equal(core.status().issue, null);
    assert.ok(core.vault.get("device.key")?.includes("PRIVATE KEY"), "khóa riêng nằm trong kho bí mật");
    // Đăng nhập lại cùng tài khoản: không ghép nối lần hai.
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    assert.equal(seen.length, 1);
  } finally {
    await core.shutdown();
  }
});

test("máy chủ đòi đăng nhập lại: chờ người dùng (không thử lại vô ích), trạng thái nói cách gỡ", async () => {
  const { core, seen } = makeCore(() => ({ status: 403, json: { error: "Hãy xác minh lại", reauth: true } }));
  try {
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    assert.equal(seen.length, 1);
    assert.equal(core.phase(), "unpaired");
    assert.deepEqual(core.status().issue, { text: "Hãy xác minh lại", signin: true });
    assert.equal(core.keys.paired(), false);
  } finally {
    await core.shutdown();
  }
});

test("đổi tài khoản trong app: bỏ khóa của tài khoản cũ, nối lại cho tài khoản mới", async () => {
  const { core, seen } = makeCore((_b, n) => ok(n === 1 ? "u1" : "u2")());
  try {
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    const first = core.keys.id();
    core.setWho({ id: "u2", email: "b@synchro.test" });
    await settle(core);
    assert.equal(seen.length, 2);
    assert.equal(core.keys.uid(), "u2");
    assert.notEqual(core.keys.id(), first);
  } finally {
    await core.shutdown();
  }
});

test("máy bị gỡ ở trang web: không tự nối lại; người dùng đăng nhập lại thì nối lại", async () => {
  const { core, seen } = makeCore(ok("u1"));
  try {
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    (core as unknown as { onBye(r: string): void }).onBye("revoked");
    assert.equal(core.keys.paired(), false);
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    assert.equal(seen.length, 1, "không tự nối lại sau khi bị gỡ");
    assert.equal(core.status().issue?.signin, true);
    core.autoPair(true);
    await settle(core);
    assert.equal(seen.length, 2);
    assert.equal(core.keys.paired(), true);
  } finally {
    await core.shutdown();
  }
});

test("lỗi mạng: báo lý do nhưng không đòi đăng nhập lại (máy tự thử lại sau)", async () => {
  const { core } = makeCore(() => ({ status: 503, json: null }));
  try {
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    assert.equal(core.keys.paired(), false);
    assert.equal(core.status().issue?.signin, false);
  } finally {
    await core.shutdown();
  }
});

test("phiên đăng nhập trong app (email, mật khẩu) thành phiên của máy: cookie phiên kèm chữ ký của máy", async () => {
  const { core, seen, adopts } = makeCore(ok("u1"));
  try {
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await settle(core);
    await core.adopt();
    assert.equal(seen.length, 1);
    assert.ok(adopts.length >= 1, "ghép nối xong là nhận phiên ngay");
    const a = adopts[0];
    assert.equal(a.cookie, true);
    assert.equal(a.header, "1");
    assert.equal(a.body.deviceId, core.keys.id());
    // Chữ ký đúng khóa của máy: máy chủ kiểm bằng khóa công khai đã nhận lúc ghép nối.
    const pub = crypto.createPublicKey({ key: Buffer.from(String(seen[0].body.pubkey), "base64url"), format: "der",
      type: "spki" });
    const msg = adoptMessage(String(a.body.deviceId), Number(a.body.ts), String(a.body.nonce));
    assert.ok(crypto.verify(null, Buffer.from(msg), pub, Buffer.from(String(a.body.sig), "base64url")));
    // Đăng xuất rồi đăng nhập lại bằng mật khẩu trong app (cookie đổi, cùng tài khoản): nhận phiên mới, không ghép lại.
    const before = adopts.length;
    core.setWho(null);
    core.setWho({ id: "u1", email: "a@synchro.test" });
    await core.adopt();
    assert.equal(seen.length, 1);
    assert.ok(adopts.length > before);
    assert.notEqual(adopts.at(-1)!.body.nonce, a.body.nonce, "mỗi lần một nonce mới");
  } finally {
    await core.shutdown();
  }
});
