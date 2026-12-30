// Phần Levitate giữ hộ người dùng ở trình duyệt, chạy với localStorage / sessionStorage và máy chủ giả: khóa đã che
// (số không trùng sau khi tải lại, chỉ điền khi được phép), nút Chấp nhận của code block (không đè tệp đã khác),
// tin chờ gửi còn sau khi tải lại, xóa phiên khi mất mạng thì xóa nốt sau.
import { loadTs } from "../lib/ts.mjs";
import { checks } from "../lib/wslab.mjs";

const { ok, end } = checks();
class Store {
  getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }
  setItem(k, v) { this[k] = String(v); }
  removeItem(k) { delete this[k]; }
  key(i) { return Object.keys(this)[i] ?? null; }
  get length() { return Object.keys(this).length; }
}
globalThis.localStorage = new Store();
globalThis.sessionStorage = new Store();
const files = new Map(), calls = [];
let down = false, gone = false;
const hash = (t) => (t === undefined ? "" : `h${t.length}:${t.slice(0, 40)}`);
const reply = (o, status = 200) => Response.json(o, { status });
const TAG = /<REDACTED_KEY_\d+>/g;
globalThis.fetch = async (url, o = {}) => {
  if (down) throw new TypeError("mất mạng");
  const b = o.body ? JSON.parse(o.body) : {};
  calls.push({ url: String(url), method: o.method ?? "GET", b });
  if (String(url).startsWith("/api/code/sessions"))
    return gone ? reply({ gone: true }, 410) : reply({ ok: true, updated: 5 });
  const now = files.get(b.path);
  if (b.op === "read") return now === undefined
    ? reply({ error: "Không tìm thấy tệp" }, 400) : reply({ hash: hash(now), content: now });
  if (b.op === "write") {
    if (b.base !== hash(now)) return reply({ error: "Tệp đã đổi", conflict: true, hash: hash(now), content: now }, 409);
    files.set(b.path, b.content); return reply({ ok: true, hash: hash(b.content) });
  }
  if (b.op === "tags") return reply({ files: [...files].flatMap(([path, t]) => {
    const tags = [...new Set(t.match(TAG) ?? [])]; return tags.length ? [{ path, tags }] : [];
  }) });
  if (b.op === "untag") { files.set(b.path, now.replace(TAG, (t) => b.values[t] ?? "")); return reply({ ok: true }); }
  return reply({ error: "?" }, 400);
};
const MODS = ["ui/devtools", "ui/codespace/solid/keys", "ui/codespace/solid/accept", "ui/codespace/solid/drafts",
  "ui/codesync", "ui/userscope"];
const open = async () => {
  const m = await loadTs(MODS, { lazy: true });
  m["ui/userscope"].setUserScope("u1"); return MODS.map((k) => m[k]);
};
let [D, K, A, Q, Y] = await open();

console.log("— khóa đã che");
const key = (c) => "sk-" + c.repeat(40);
const one = D.redact(`dùng ${key("a")}`).text, tagA = one.match(TAG)[0];
ok(!one.includes(key("a")) && D.unredact(one).includes(key("a")), "khóa được che, trang vẫn hiện lại được");
[D, K, A, Q, Y] = await open();
const two = D.redact(`giờ dùng ${key("b")}`).text, tagB = two.match(TAG)[0];
ok(tagA !== tagB && D.unredact(one) === one, "tải lại trang: khóa mới không nhận số của khóa cũ", { tagA, tagB });
D.noteTags("phiên từ máy khác còn <REDACTED_KEY_5000000>");
ok(Number(D.redact(key("c")).text.match(/\d+/)[0]) > 5_000_000, "phiên vừa mở có số lớn hơn thì khóa mới đi sau số đó");
files.set(".env", `A=${tagB}\nB=${tagA}\n`);
const r = await K.keysAfterTurn(1, 9, []);
ok(files.get(".env").includes(tagB) && r.ask?.files[0] === ".env",
  "khóa còn giữ: hỏi trước, chưa điền gì", files.get(".env"));
ok(r.lost.join() === ".env", "khóa không còn giữ: báo tệp nào", r);
ok(!calls.some((c) => JSON.stringify(c.b).includes(key("b"))),
  "trước khi người dùng đồng ý, khóa không rời trình duyệt");
await r.ask.run(true);
ok(files.get(".env") === `A=${key("b")}\nB=\n`,
  "đồng ý: khóa đúng chỗ, khóa đã mất để trống chứ không để nhãn", files.get(".env"));
files.set(".env", `A=${tagB}\n`);
await (await K.keysAfterTurn(1, 9, [])).ask.run(false);
ok(files.get(".env") === "A=\n", "chọn Để trống: nhãn không nằm lại trong tệp", files.get(".env"));
files.clear();
ok(await K.keysAfterTurn(1, 9, []) === null, "không tệp nào mang nhãn thì không hỏi");

console.log("— nút Chấp nhận của code block");
const code = "// filepath: src/a.ts\nconst a = 2;\n";
let g = await A.acceptCode(1, "src/a.ts", code, {});
ok(g.done && files.get("src/a.ts") === "const a = 2;\n",
  "tệp chưa có: tạo tệp, bỏ dòng filepath", { g, f: files.get("src/a.ts") });
g = await A.acceptCode(1, "src/a.ts", "const a = 3;", { prev: "const a = 2;" });
ok(g.done && files.get("src/a.ts") === "const a = 3;\n", "tệp đúng như bản đã so sánh: ghi luôn", g);
files.set("src/a.ts", "// người dùng tự viết\n");
g = await A.acceptCode(1, "src/a.ts", "const a = 4;", { prev: "const a = 3;" });
ok(g.ask && files.get("src/a.ts") === "// người dùng tự viết\n", "tệp đã khác bản so sánh: hỏi, chưa ghi đè", g);
g = await A.acceptCode(1, "src/a.ts", "const a = 4;", { prev: "const a = 3;", force: true });
ok(g.done && files.get("src/a.ts") === "const a = 4;\n", "người dùng chọn ghi đè");
down = true;
ok((await A.acceptCode(1, "src/a.ts", "x", {})).error, "mất mạng: nói lỗi, không báo đã ghi");
down = false;

console.log("— tin chờ gửi");
Q.keepQueue([{ id: 1, sid: 7, text: "chạy test", mode: "later" }, { id: 2, sid: 8, text: "sửa màu", mode: "steer" }]);
[D, K, A, Q, Y] = await open();
let k = Q.keptQueue();
ok(k.items.length === 2 && k.items.find((x) => x.sid === 7).text === "chạy test",
  "tải lại trang: tin chờ của mọi phiên còn đó", k);
ok(!Q.undelivered(k.items.filter((x) => x.sid === 8), [{ steps: [{ k: "steer", text: "sửa màu" }] }]).length,
  "tin đã vào lượt trước khi tải lại thì không gửi lần nữa");
ok(Q.undelivered(k.items, []).length === 2, "tin chưa vào lượt thì giữ");
Q.keepQueue([{ id: 3, sid: 7, text: "x", mode: "later", files: [{ name: "to.pdf" }] }]);
k = Q.keptQueue();
ok(k.lost.join() === "to.pdf" && !k.items[0].files.length, "tệp chỉ có trong bộ nhớ trang cũ: nói tên tệp đã mất", k);
Q.dropSessionDrafts(7);
ok(!Q.keptQueue().items.length, "xóa phiên thì tin chờ của nó cũng đi");

console.log("— xóa phiên");
down = true;
ok(await Y.deleteServerSession(11, 12) === false && Y.deleteOwed(11), "mất mạng: báo chưa xóa, nhớ lại để xóa sau");
[D, K, A, Q, Y] = await open();
down = false; calls.length = 0;
ok(Y.deleteOwed(12) && await Y.retryDeletes() && !Y.deleteOwed(12), "mở lại trang khi có mạng: xóa nốt");
ok(calls[0]?.method === "DELETE" && calls[0].url.endsWith("id=11,12"), "một yêu cầu cho cả danh sách", calls);
let told = 0;
Y.onSessionGone((id) => { told = id; });
gone = true;
Y.pushSession(21, "Phiên", { nodes: [] });
await Y.flushSession(21);
ok(told === 21, "phiên đã bị xóa ở nơi khác: trang được báo để đóng, không tạo lại");
end();
