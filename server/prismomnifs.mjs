// SPDX-License-Identifier: GPL-3.0-only
// Phần `node:fs` mà omni-server.mjs của upstream dùng, đọc tệp trong workspace của phiên thay ổ đĩa của máy chủ
// Synchro (xem server/prismhooks.mjs). Máy chủ (server/prismtransport.ts) quyết đường dẫn nào được đọc: chỉ thư mục
// của phiên đang mở trong tab của chính người dùng; ngoài ra là lỗi như tệp không có. omni-server.mjs chỉ dùng
// promises.realpath / stat / open(...).read và createReadStream; readFileSync chỉ để đọc package.json của cây vendored
// (số phiên bản), nên là hàm thật.
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";

const ws = () => globalThis.__synPrismWorkspace;
// Một lượt mở tệp của upstream hỏi realpath rồi stat rồi đọc; mỗi lần hỏi là một lệnh trong container. Giữ câu trả lời
// rất ngắn để gộp các lần hỏi của cùng một yêu cầu; tệp đổi sau đó vẫn thấy ngay ở yêu cầu kế tiếp.
const LOOK_MS = 1500, LOOK_MAX = 200;
// Đầu ra của một lệnh trong workspace có trần 2 MB chữ; base64 dài hơn 4/3 lần.
export const CHUNK = 1_350_000;
const looks = new Map();

const fail = (code, p) => Object.assign(new Error(`${code}: workspace, '${p}'`), { code, path: p });

async function look(p) {
  const path = String(p), wsUrl = ws().where()?.wsUrl ?? null, key = `${wsUrl ?? ""}\0${path}`, now = Date.now();
  const hit = looks.get(key);
  if (hit && now - hit.at < LOOK_MS) return hit.v;
  const v = ws().call("omni-look", { wsUrl, path });
  looks.delete(key);
  looks.set(key, { at: now, v });
  v.catch(() => looks.delete(key));
  if (looks.size > LOOK_MAX) looks.delete(looks.keys().next().value);
  const r = await v;
  // realpath là tên thật của cùng tệp đó: lần hỏi kế tiếp của upstream dùng tên này.
  if (r.real) looks.set(`${wsUrl ?? ""}\0${r.real}`, { at: now, v });
  return r;
}
async function seen(p) {
  const r = await look(p);
  if (!r.real) throw fail(r.code || "ENOENT", p);
  return r;
}
async function chunk(p, start, length) {
  const r = await ws().call("omni-read", { wsUrl: ws().where()?.wsUrl ?? null, path: String(p), start, length });
  if (typeof r?.data !== "string") throw fail(r?.code || "EIO", p);
  return Buffer.from(r.data, "base64");
}

const realpath = async (p) => (await seen(p)).real;
async function stat(p) {
  const r = await seen(p);
  return { size: r.size, mtimeMs: r.mtimeMs, isFile: () => r.file === true, isDirectory: () => r.dir === true };
}
/** Tay cầm chỉ đọc: đủ phần omni-server.mjs dùng (read theo vị trí, close). */
async function open(p) {
  await seen(p);
  return {
    async read(buf, offset, length, position) {
      let done = 0;
      while (done < length) {
        const b = await chunk(p, position + done, Math.min(CHUNK, length - done));
        if (!b.length) break;
        b.copy(buf, offset + done);
        done += b.length;
      }
      return { bytesRead: done, buffer: buf };
    },
    async close() { /* không giữ gì mở giữa hai lần đọc */ },
  };
}

/** Luồng đọc từng khúc; start / end như node:fs (end tính cả byte cuối). Bên nhận chậm thì ngừng đọc tiếp. */
export function createReadStream(p, o = {}) {
  let at = o.start ?? 0;
  const end = o.end ?? Infinity;
  return new Readable({
    highWaterMark: CHUNK,
    read() {
      if (at > end) { this.push(null); return; }
      chunk(p, at, Math.min(CHUNK, end - at + 1)).then((b) => {
        at += b.length;
        this.push(b.length ? b : null);
      }, (e) => this.destroy(e));
    },
  });
}

export const promises = { realpath, stat, open };
export { readFileSync };
export default { readFileSync, createReadStream, promises };
