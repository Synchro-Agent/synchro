// Phía trình duyệt của tệp gửi theo khúc (ui/chunkup.ts) với máy chủ giả: 20 tệp của một tin trên đường truyền chậm,
// đường truyền đứng im, hai tệp khác nhau trông giống nhau, một tệp nằm hai lần trong biểu mẫu.
import { createHash } from "node:crypto";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const MB = 1048576;
globalThis.window = new EventTarget();
// Hạn chờ tính bằng phút trong mã thật còn 0,4 giây ở đây.
const timer = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => timer(f, ms >= 60_000 ? 400 : ms, ...a);

/** Máy chủ giả giữ đúng luật của staged.ts: khúc đã nhận không đổi, phiên cùng tên và cỡ thì dùng lại. */
const srv = { sessions: new Map(), opens: 0, now: 0, most: 0, openNow: 0, mostOpen: 0, rate: Infinity, stuck: 0 };
const json = (j, status = 200) => new Response(JSON.stringify(j), { status });
globalThis.fetch = async (url, o = {}) => {
  const id = /upload\/(\w+)/.exec(url)?.[1];
  if (o.method === "DELETE") { srv.sessions.delete(id); return json({ ok: true }); }
  if (id) return srv.sessions.has(id) ? json({ state: "done", result: { id } }) : json({ error: "mất" }, 404);
  const b = JSON.parse(o.body), key = `${b.name}|${b.size}|${b.mtime}`;
  srv.opens++;
  const old = !b.fresh && [...srv.sessions].find(([, s]) => s.key === key);
  if (old) return json({ id: old[0], have: [...old[1].parts].map(([n, p]) => [n, p.sha]) });
  const nid = `s${srv.opens}`;
  srv.sessions.set(nid, { key, parts: new Map() });
  srv.mostOpen = Math.max(srv.mostOpen, [...srv.sessions.values()].filter((s) => !s.full).length);
  return json({ id: nid, have: [] });
};
// Đường truyền chung: các khúc đang gửi chia đều srv.rate byte mỗi giây.
globalThis.XMLHttpRequest = class {
  upload = {};
  open(_, url) { this.url = url; }
  setRequestHeader() {}
  abort() { this.off = true; clearTimeout(this.t); srv.now--; this.onabort?.(); }
  async send(b) {
    srv.now++; srv.most = Math.max(srv.most, srv.now);
    if (this.timeout) this.t = setTimeout(() => { this.off = true; srv.now--; this.ontimeout?.(); }, this.timeout);
    if (srv.stuck > 0) { srv.stuck--; return; }
    for (let sent = 0; sent < b.size && !this.off;) {
      await sleep(20);
      sent = Math.min(b.size, sent + (srv.rate === Infinity ? b.size : (srv.rate / srv.now) * 0.02));
      if (!this.off) this.upload.onprogress?.({ loaded: sent });
    }
    if (this.off) return;
    clearTimeout(this.t); srv.now--;
    const [, id, n] = /upload\/(\w+)\?n=(\d+)/.exec(this.url), s = srv.sessions.get(id);
    const h = sha(Buffer.from(await b.arrayBuffer())), had = s?.parts.get(Number(n));
    this.status = !s ? 404 : had && had.sha !== h ? 412 : 200;
    this.responseText = JSON.stringify(this.status === 200 ? {} : { error: String(this.status) });
    if (this.status === 200) { s.parts.set(Number(n), { sha: h }); s.full = s.parts.size === 3; }
    this.onload();
  }
};
const { "ui/chunkup": U } = await loadTs(["ui/chunkup"]);
const file = (name, fill, size = 20 * MB) => new File([new Uint8Array(size).fill(fill)], name, { lastModified: 5 });
const whole = (id, fill, size = 20 * MB) => {
  const p = srv.sessions.get(id)?.parts;
  const want = [8, 8, 4].map((m) => sha(Buffer.alloc(m * MB, fill)));
  return size === 20 * MB && p?.size === 3 && want.every((h, n) => p.get(n)?.sha === h);
};

console.log("1. Hai mươi tệp 20 MB cùng lúc");
let left = 20;
const all = await Promise.all(Array.from({ length: 20 }, (_, i) => U.uploadBig(file(`t${i}.bin`, i), {}, {
  maxMs: 60_000 }).then(() => { left--; }, (e) => e)));
ok(left === 0, "cả 20 tệp lên hết", String(all.find(Boolean)));
ok(srv.most <= 4, "chỉ vài khúc cùng lúc: đường truyền chậm không chia nhỏ tới mức khúc nào cũng hết giờ", srv.most);
ok(srv.mostOpen <= 2, "tệp chưa tới lượt chưa mở phiên, không bị dọn vì nằm im", srv.mostOpen);

console.log("2. Hủy tệp đang chờ lượt");
srv.rate = 60 * MB; srv.opens = 0;
const stop = new AbortController();
const busy = [1, 2].map((n) => U.uploadBig(file(`b${n}.bin`, n), {}, { maxMs: 60_000 }));
await sleep(30);
const queued = U.uploadBig(file("cho.bin", 3), {}, { maxMs: 60_000, signal: stop.signal }).catch((e) => e);
await sleep(30);
stop.abort();
const t0 = Date.now(), why = await queued;
ok(why?.name === "AbortError" && Date.now() - t0 < 200, "rời hàng ngay", String(why));
await Promise.all(busy);
ok(srv.opens === 2, "chưa mở phiên nào cho nó", srv.opens);

console.log("3. Đường truyền chậm nhưng vẫn chạy, và đường truyền đứng im");
srv.rate = 12 * MB;
let r = await U.uploadBig(file("cham.bin", 4), {}, { maxMs: 60_000 }).catch((e) => e);
ok(r?.id, "khúc lâu hơn hạn chờ mà vẫn nhích thì không bị cắt", String(r));
srv.rate = Infinity; srv.stuck = 2;
r = await U.uploadBig(file("dung.bin", 5), {}, { maxMs: 60_000 }).catch((e) => e);
ok(r?.id, "khúc đứng im thì cắt và gửi lại", String(r));

console.log("4. Hai tệp khác nội dung, cùng tên, cỡ và giờ sửa");
srv.rate = 200 * MB;
// Giữ các phiên lại để xem từng phiên chứa gì.
const drop = globalThis.fetch;
globalThis.fetch = (u, o) => (o?.method === "DELETE" ? Promise.resolve(json({})) : drop(u, o));
const two = await Promise.all([6, 7].map((n) => U.uploadBig(file("giong.wav", n), {}, { maxMs: 60_000 })
  .catch((e) => e)));
ok(two[0].id !== two[1].id && whole(two[0].id, 6) && whole(two[1].id, 7), "mỗi tệp ra đúng nội dung của nó",
  two.map(String));

console.log("5. Biểu mẫu có hai tệp trông giống nhau, và một tệp chọn hai lần");
srv.rate = Infinity;
for (const [n, fills] of [["khác nội dung", [8, 9]], ["cùng nội dung", [10, 10]]]) {
  const fd = new FormData();
  for (const x of fills) fd.append("files", file("mau.wav", x));
  const refs = (await U.stageForm(fd, "speech")).getAll("__staged").map((x) => JSON.parse(x).id);
  ok(new Set(refs).size === 2 && refs.every((id, i) => whole(id, fills[i])), `${n}: hai mã riêng, đúng từng tệp`, refs);
}
console.log("6. Thẻ trình duyệt khác vừa gửi xong đúng tệp này");
// Các khúc đều bị trả 409 "đã ghép": phải lấy kết quả của phiên chung, không báo lỗi cho người dùng.
const Xhr = globalThis.XMLHttpRequest;
globalThis.XMLHttpRequest = class {
  upload = {};
  open() {}
  setRequestHeader() {}
  abort() {}
  send() { this.status = 409; this.responseText = JSON.stringify({ error: "Tệp này đã tải lên xong." }); this.onload(); }
};
r = await U.uploadBig(file("chung.zip", 11), {}, { maxMs: 60_000 }).catch((e) => e);
ok(r?.id, "vẫn nhận được tệp", String(r));
globalThis.XMLHttpRequest = Xhr;

console.log("7. Tiến độ của biểu mẫu và lúc mất mạng");
srv.rate = 30 * MB;
const pcts = [], form = new FormData();
form.append("file", file("bieu-mau.bin", 12));
await U.stageForm(form, "skills", { onProgress: (n, of) => pcts.push(n / of) });
ok(pcts.length > 3 && pcts.every((n, i) => n <= 1 && (!i || n >= pcts[i - 1])), "tăng dần tới hết, không quá 100%",
  pcts);
srv.rate = Infinity;
let waits = 0, down = 2;
const online = globalThis.fetch;
globalThis.fetch = (u, o) => (down-- > 0 ? Promise.reject(new TypeError("Failed to fetch")) : online(u, o));
r = await U.uploadBig(file("rot-mang.bin", 13), {}, { maxMs: 60_000, onWait: () => { waits++; } }).catch((e) => e);
ok(r?.id && waits > 0, "báo đang chờ mạng rồi gửi tiếp được", { r: String(r), waits });

console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
