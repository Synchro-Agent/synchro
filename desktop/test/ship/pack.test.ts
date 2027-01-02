// Gửi tệp của dự án trên máy Mac (đưa lên web, chia sẻ phiên): model không biết và không tự gọi được, luôn hỏi kể cả ở
// chế độ Tự động, gửi đúng thứ người dùng đã xem, không gửi gì khi còn khóa, không ra khỏi thư mục đã cấp.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { shipMessage } from "../../../shared/desktop/canon";
import { manifestText } from "../../../shared/shippack";
import { shipTools } from "../../src/ship/pack";
import { answer, env, grant, testCore, tmpDir } from "../agent/helpers";

const CHAT = "code-7", TICKET = "T".repeat(32);
const ran = (x: { ok: boolean; isError?: boolean }) => x.ok && !x.isError;
type Sent = { ticket: string; part: number; last: boolean; data: string; ts: number; nonce: string; sig: string };
async function rig(mode: "ask" | "auto" = "ask") {
  const t = testCore(), root = path.join(tmpDir("ship"), "trang"), posts: Sent[] = [];
  let status = 200;
  fs.mkdirSync(path.join(root, "img"), { recursive: true });
  fs.writeFileSync(path.join(root, "index.html"), '<link rel="stylesheet" href="a.css"><img src="img/x.svg">Chào');
  fs.writeFileSync(path.join(root, "a.css"), "body{color:red}");
  fs.writeFileSync(path.join(root, "img/x.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
  fs.writeFileSync(path.join(root, "ghi-chu.md"), "riêng");
  await grant(t.core, root, "rw", CHAT);
  t.core.setMode(mode);
  for (const x of shipTools({ en: () => false, code: t.core.code,
    device: () => ({ id: "d1", sign: (m) => `ký:${m}` }),
    http: async (p, body) => {
      assert.equal(p, "/api/codeship/upload");
      posts.push(body as Sent);
      return { status, json: status === 200 ? { ok: true } : { error: "Lần gửi này đã hết hạn." } };
    } })) t.core.registry.register(x);
  const call = (tool: string, input: Record<string, unknown> = {}, o = {}) => t.core.invoke(
    env({ tool, conv: CHAT, input: { root, ticket: TICKET, choice: "p:index.html", ...input }, ...o }),
    new AbortController().signal, () => {});
  const body = () => JSON.parse(Buffer.concat(posts.map((x) => Buffer.from(x.data, "base64"))).toString("utf8")) as {
    c: { items: { p: string; src: string }[] }; bodies: Record<string, string> | null; found: { level: string }[];
    hash?: string; files?: { path: string }[]; patches?: { path: string }[] };
  return { t, root, posts, call, body, refuse: () => { status = 409; },
    close: async () => { await t.close(); fs.rmSync(path.dirname(root), { recursive: true, force: true }); } };
}

test("không danh sách nào khai các công cụ này cho model", async () => {
  const r = await rig("auto");
  try {
    const names = [...r.t.core.registry.list(), ...r.t.core.registry.listFor(CHAT)].map((d) => d.name);
    assert.ok(names.length > 5 && !names.some((n) => n.startsWith("ship_")), names.join());
  } finally { await r.close(); }
});

test("Toàn quyền vẫn hỏi, thẻ nói rõ tệp nào; từ chối thì không gì rời máy", async () => {
  const r = await rig("auto");
  r.t.core.setFull(true);
  try {
    const p = r.call("ship_pack");
    for (let i = 0; i < 200 && !r.t.cards.length; i++) await new Promise((f) => setTimeout(f, 20));
    const item = r.t.cards[0].items[0];
    assert.match(item.detail, /^3 tệp, 0,0 MB, sẽ gửi tới Synchro để đưa lên web\.\na\.css\nimg\/x\.svg\nindex\.html$/);
    await answer(r.t, "deny");
    const x = await p;
    assert.ok(!x.ok && x.code === "denied");
    assert.equal(r.posts.length, 0);
  } finally { await r.close(); }
});

test("đồng ý thì gửi đúng những byte đã cho xem, kèm chữ ký phủ vé và nội dung", async () => {
  const r = await rig();
  try {
    const p = r.call("ship_pack");
    for (let i = 0; i < 200 && !r.t.cards.length; i++) await new Promise((f) => setTimeout(f, 20));
    // Tệp đổi trong lúc thẻ đang chờ: thứ gửi đi vẫn là thứ đã đọc lúc hỏi.
    fs.writeFileSync(path.join(r.root, "a.css"), "body{color:blue}/* thêm sau */");
    await answer(r.t, "once");
    const x = await p;
    assert.ok(ran(x), JSON.stringify(x));
    const b = r.body();
    assert.deepEqual(b.c.items.map((f) => f.src).sort(), ["a.css", "img/x.svg", "index.html"]);
    assert.equal(Buffer.from(b.bodies!["a.css"], "base64").toString(), "body{color:red}");
    const s = r.posts[0], sha = crypto.createHash("sha256").update(s.data).digest("hex");
    assert.equal(s.sig, `ký:${shipMessage("d1", s.ts, s.nonce, TICKET, sha)}`);
    assert.ok(s.last && s.part === 0 && s.ticket === TICKET);
  } finally { await r.close(); }
});

test("còn khóa trong tệp: chỉ gửi chỗ có khóa, không gửi nội dung nào", async () => {
  const r = await rig();
  try {
    const key = `sk_${"live"}_${crypto.randomBytes(18).toString("hex")}`;
    fs.writeFileSync(path.join(r.root, "a.css"), `/* ${key} */`);
    const x = await r.call("ship_pack");
    assert.ok(ran(x), JSON.stringify(x));
    assert.equal(r.t.cards.length, 0);
    const b = r.body();
    assert.equal(b.bodies, null);
    assert.ok(b.found.some((h) => h.level === "block"));
    assert.ok(!JSON.stringify(b).includes(key));
  } finally { await r.close(); }
});

test("ngoài thư mục đã cấp, vé hỏng, việc tự động: không chạy", async () => {
  const r = await rig("auto");
  try {
    for (const root of [path.dirname(r.root), "/etc", path.join(r.root, "img"), "", "~/.ssh"]) {
      const x = await r.call("ship_look", { op: "look", root });
      assert.ok(!ran(x), root);
      assert.ok(!ran(await r.call("ship_pack", { root })), root);
    }
    for (const choice of ["p:../../etc/passwd", "p:/etc/passwd", "p:.env", "d:../..", "x"]) {
      const x = await r.call("ship_pack", { choice });
      assert.ok(!ran(x), choice);
    }
    assert.ok(!ran(await r.call("ship_look", { op: "look", ticket: "../x" })));
    const auto = await r.call("ship_pack", {}, { origin: "task" });
    assert.ok(!ran(auto), "việc hẹn giờ không có ai ngồi đồng ý");
    assert.equal(r.posts.length, 0);
    r.refuse();
    const late = await r.call("ship_look", { op: "look" });
    assert.ok(!ran(late) && /hết hạn/.test(JSON.stringify(late)));
  } finally { await r.close(); }
});

test("xem trước không hỏi và chỉ gửi tên tệp, mã băm", async () => {
  const r = await rig();
  try {
    assert.ok(ran(await r.call("ship_look", { op: "look" })));
    assert.ok(!JSON.stringify(r.body()).includes("riêng"));
    r.posts.length = 0;
    assert.ok(ran(await r.call("ship_look", { op: "hash" })));
    const items = ["index.html", "a.css", "img/x.svg"].map((p) => ({ p, src: p,
      h: crypto.createHash("sha256").update(fs.readFileSync(path.join(r.root, p))).digest("hex"),
      s: fs.statSync(path.join(r.root, p)).size }));
    assert.equal(r.body().hash, crypto.createHash("sha256").update(manifestText("p:index.html", items as never))
      .digest("hex"));
  } finally { await r.close(); }
});

test("code đã đổi để chia sẻ: hỏi trước, tệp giữ khóa chỉ có tên", async () => {
  const r = await rig();
  try {
    const git = (...a: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: r.root });
    git("init", "-q");
    git("add", ".");
    git("commit", "-qm", "đầu");
    await r.t.core.code.before(CHAT, "luot-1");
    const key = crypto.randomBytes(16).toString("hex");
    fs.writeFileSync(path.join(r.root, "a.css"), `body{color:green} /* ${key} */`);
    fs.writeFileSync(path.join(r.root, ".env"), `TOKEN=${key}\nNGAN=bi-mat-9Kx2\n`);
    const rows = Array.from({ length: 4 }, () => crypto.randomBytes(48).toString("base64"));
    fs.writeFileSync(path.join(r.root, "khoa.ts"),
      `export default \`-----BEGIN PRIVATE KEY-----\n${rows.join("\n")}\n-----END PRIVATE KEY-----\`;\n`);
    const p = r.call("ship_diff");
    await answer(r.t, "once", 15_000);
    const x = await p;
    assert.ok(ran(x), JSON.stringify(x));
    const b = r.body();
    assert.ok(b.files!.some((f) => f.path === "a.css") && b.patches!.some((f) => f.path === "a.css"));
    assert.ok(!b.patches!.some((f) => f.path === ".env") && !JSON.stringify(b).includes("bi-mat-9Kx2"));
    // Khóa riêng trải nhiều dòng: thân khóa cũng không được rời máy.
    assert.ok(b.patches!.some((f) => f.path === "khoa.ts") && !rows.some((x) => JSON.stringify(b).includes(x)));
    // Khóa của .env chép vào tệp khác cũng bị che trước khi rời máy.
    assert.ok(JSON.stringify(b).includes("color:green") && !JSON.stringify(b).includes(key));
    r.posts.length = 0;
    assert.ok(ran(await r.call("ship_look", { op: "env" })));
    assert.ok(/"n":32/.test(JSON.stringify(r.body())) && !JSON.stringify(r.body()).includes(key));
  } finally { await r.close(); }
});
