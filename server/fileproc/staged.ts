// Tệp gửi lên theo khúc: mở phiên, nhận từng khúc, ghép trên đĩa, rồi đọc nội dung ở nền trong lúc trình duyệt
// hỏi thăm.
// Mọi trạng thái nằm trên đĩa (.cache/uploads/<mã phiên>/), không giữ trong bộ nhớ: hai màu của bản triển khai dùng
// chung thư mục ứng dụng, nên đổi màu giữa chừng thì khúc sau tới tiến trình mới vẫn ghép tiếp được.
//   meta.json       chủ phiên, tên, cỡ, lúc mở
//   <n>-<sha256>    khúc n, ghi ra tệp tạm rồi mới đổi tên nên khúc dở không bao giờ được tính
//   whole           bản đã ghép
//   beat            nhịp của tiến trình đang đọc tệp; job.json: kết quả
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, openAsBlob, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, open, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { AuthError } from "../authstore";
import { diskLow, freeMB, MIN_FREE_MB } from "../diskfloor";
import { isDraining, longJob } from "../drain";
import { onTick } from "../tasks";
import { partCount, partSize, STAGED_FIELD, type JobState,
  type StagedRef } from "../../shared/fileproc/chunks";
import { FileError, IN_MEMORY_BYTES, MAX_FILE_BYTES } from "../../shared/fileproc/types";
import { checkQuota } from "./owners";
import { withPackSlot } from "./sandbox";

const ROOT = () => path.join(process.cwd(), ".cache", "uploads");
/** Đủ cho một tin 20 tệp, hay 25 đoạn mẫu của một giọng; nhiều hơn là script. Cả máy: 200 phiên là hàng chục người
 * cùng gửi tệp lớn một lúc. */
const PER_USER = Number(process.env.SYNCHRO_UPLOADS_USER) || 30;
const PER_HOST = Number(process.env.SYNCHRO_UPLOADS_HOST) || 200;
/** Số khúc một người gửi cùng lúc (trình duyệt gửi 4, chừa chỗ cho vài thẻ khác). Khúc đang nhận chưa tính vào phần
 * đĩa đã hứa, nên vài trăm khúc cùng lúc sẽ lấp qua sàn đĩa. */
const PARTS_AT_ONCE = 16;
/** Tệp của biểu mẫu đang gửi cùng lúc của một người: báo lỗi kèm 6 ảnh lớn nhất. */
const FORM_BYTES = 6 * MAX_FILE_BYTES;
/** Phiên không ai đụng tới chừng này thì dọn: đủ để máy ngủ hay mất mạng một lúc rồi gửi tiếp. */
const IDLE_MS = 2 * 3_600_000;
/** Phiên chưa có khúc nào thì không có gì để gửi tiếp: dọn sớm. */
const EMPTY_MS = 10 * 60_000;
/** Chỉ phiên vừa có byte tới mới được giữ chỗ trên đĩa và tính vào số phiên của cả máy: mở vài trăm phiên rồi bỏ đó
 * không được khóa đường tải tệp của mọi người. */
const LIVE_MS = 5 * 60_000;
const BEAT_MS = 5_000;
/** Quá ba nhịp không thấy gì: tiến trình đang đọc tệp đã dừng. */
const LOST_MS = 20_000;
/** Người gửi không hỏi thăm nữa (đóng tab): dừng việc còn đang chờ lượt, chép lời tốn credit. */
const UNSEEN_MS = 3 * 60_000;

/** file: tệp đính kèm, tính vào hạn mức của tài khoản. form: tệp của một biểu mẫu khác, dùng xong là xóa. */
export type StagedUse = "file" | "form";
export type Meta = { uid: string; name: string; type: string; size: number; mtime: number; raw: boolean; use: StagedUse;
  at: number };
const okId = (id: string) => /^[a-f0-9]{32}$/.test(id);
const dirOf = (id: string) => path.join(ROOT(), id);
const GONE = "Phiên tải lên không còn. Hãy tải tệp lên lại.";
const BAD_PART = "Một phần của tệp tới nơi không nguyên vẹn, đang gửi lại phần đó.";
const DONE = "Tệp này đã tải lên xong.";
const TWIN = "Có tệp khác cùng tên và cỡ đang tải lên. Hãy tải tệp này lên lại.";

function readMeta(id: string): Meta | null {
  if (!okId(id)) return null;
  try { return JSON.parse(readFileSync(path.join(dirOf(id), "meta.json"), "utf8")) as Meta; } catch (e) {
    // Phiên đã hủy hoặc đang được tạo; lỗi khác (đĩa hỏng) thì ghi lại.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[upload] không đọc được phiên", id, e);
    return null;
  }
}
/** Phiên của đúng người này. Mã của người khác trả lời y như mã không có, để không dò được. */
export function stagedOf(uid: string, id: string): Meta {
  const m = readMeta(id);
  if (!m || m.uid !== uid) throw new AuthError(GONE, 404);
  return m;
}
/** Xóa cả phiên. Đổi tên trước: khúc hay kết quả đang ghi dở lúc đó không làm thư mục sống lại hoặc xóa lỗi giữa
 * chừng. */
async function removeDir(id: string) {
  const old = `${dirOf(id)}.bo`;
  await rename(dirOf(id), old).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
  await rm(old, { recursive: true, force: true, maxRetries: 5 });
}
/** Các khúc đã nhận đủ: số khúc và mã băm. */
function partsOf(id: string): Map<number, string> {
  const out = new Map<number, string>();
  let names: string[] = [];
  try { names = readdirSync(dirOf(id)); } catch { return out; /* phiên vừa bị hủy: coi như chưa có khúc nào */ }
  for (const f of names) { const m = /^(\d{1,4})-([a-f0-9]{64})$/.exec(f); if (m) out.set(Number(m[1]), m[2]); }
  return out;
}
const DISK_LOW = "Máy chủ sắp hết dung lượng nên tạm thời chưa nhận tệp mới. Hãy thử lại sau.";
const isDone = (id: string) => existsSync(path.join(dirOf(id), "job.json"));
type Open = { id: string; meta: Meta; got: number };
/** Các phiên chưa xong. got: số byte đã nằm trên đĩa. */
function active(): Open[] {
  let ids: string[] = [];
  try { ids = readdirSync(ROOT()); } catch { return []; /* chưa ai tải tệp lớn */ }
  return ids.flatMap((id) => {
    const meta = readMeta(id);
    if (!meta || isDone(id)) return [];
    let got = 0;
    for (const n of partsOf(id).keys()) got += partSize(meta.size, n);
    return [{ id, meta, got }];
  });
}

export type NewUpload = { name: string; type?: string; size: number; mtime?: number; raw?: boolean; use: StagedUse;
  /** Luôn mở phiên mới: phiên dở cùng tên, cỡ hóa ra là của một tệp khác nội dung (putPart trả 412). */
  fresh?: boolean };
/**
 * Mở phiên, hoặc trả lại phiên dở của đúng tệp đó (cùng người, tên, cỡ, lần sửa cuối) cùng các khúc đã có: kéo lại tệp
 * sau khi tải lại trang thì gửi tiếp. Mọi từ chối nằm ở đây, trước khi nhận byte đầu tiên.
 */
export type Opened = { id: string; have: [number, string][]; full?: boolean };
export async function openUpload(uid: string, o: NewUpload): Promise<Opened> {
  if (!Number.isSafeInteger(o.size) || o.size <= 0) throw new AuthError("Cỡ tệp không hợp lệ.", 400);
  if (o.size > MAX_FILE_BYTES) {
    throw new AuthError(`"${o.name}" vượt quá giới hạn ${MAX_FILE_BYTES / 1048576}MB.`, 413);
  }
  const all = active(), mine = all.filter((x) => x.meta.uid === uid);
  const again = o.fresh ? undefined : mine.find(({ meta: m }) => m.name === o.name && m.size === o.size
    && m.mtime === (o.mtime ?? 0) && m.use === o.use && m.raw === !!o.raw);
  // full: đã ghép (đang đọc, hay tiến trình đọc dở đã dừng), không còn khúc nào để gửi, chỉ cần gọi ghép lại.
  if (again) {
    await touch(again.id);
    return { id: again.id, have: [...partsOf(again.id)], full: beatAge(again.id) !== null };
  }
  if (mine.length >= PER_USER) {
    throw new AuthError("Bạn đang tải lên quá nhiều tệp lớn cùng lúc. Hãy chờ các tệp trước xong rồi thử lại.", 429);
  }
  const live = all.filter((x) => Date.now() - seenAt(x.id) < LIVE_MS);
  if (live.length >= PER_HOST) throw new AuthError("Máy chủ đang nhận nhiều tệp lớn. Hãy thử lại sau ít phút.", 503);
  const waiting = mine.reduce((n, x) => n + x.meta.size, 0);
  // Tệp đính kèm nằm lại nên tính cả phần các phiên đang mở; tệp của biểu mẫu chỉ đi qua, chặn theo số đang gửi.
  if (o.use === "file") checkQuota(uid, o.size + waiting);
  else if (waiting + o.size > FORM_BYTES) {
    throw new AuthError("Bạn đang tải lên quá nhiều tệp lớn cùng lúc. Hãy chờ các tệp trước xong rồi thử lại.", 429);
  }
  // Mỗi phiên cần chỗ cho các khúc và bản ghép. Tính cả phần đã hứa cho người khác, kẻo nhiều phiên cùng mở lúc đĩa còn
  // vừa đủ một tệp rồi cùng lấp đầy.
  const owed = live.reduce((n, x) => n + 2 * x.meta.size - x.got, 2 * o.size) / 1048576, free = freeMB(process.cwd());
  if (free !== null && free - owed < MIN_FREE_MB()) {
    throw new AuthError(DISK_LOW, 507);
  }
  const id = randomBytes(16).toString("hex");
  const meta: Meta = { uid, name: o.name, type: o.type ?? "", size: o.size, mtime: o.mtime ?? 0, raw: !!o.raw,
    use: o.use, at: Date.now() };
  await mkdir(dirOf(id), { recursive: true });
  await writeFile(path.join(dirOf(id), "meta.json"), JSON.stringify(meta));
  return { id, have: [] };
}
// Mở phiên lần lượt từng người một: hai yêu cầu cùng lúc không cùng đọc một số đếm rồi cùng lọt qua hạn mức.
let turn: Promise<unknown> = Promise.resolve();
export function openInTurn(uid: string, o: NewUpload) {
  const mine = turn.then(() => openUpload(uid, o));
  // Lỗi của người trước đã trả cho chính họ, không chặn người sau.
  turn = mine.catch(() => {});
  return mine;
}
/** Lần cuối có người đụng tới phiên: giờ sửa của meta.json. */
const touch = async (id: string) => {
  const now = new Date();
  await utimes(path.join(dirOf(id), "meta.json"), now, now).catch(() => { /* phiên vừa bị hủy */ });
};
const seenAt = (id: string) => {
  try { return statSync(path.join(dirOf(id), "meta.json")).mtimeMs; } catch { return 0; /* phiên đã hủy */ }
};

const sending = ((globalThis as unknown as { __synchroUploadParts?: Map<string, number> }).__synchroUploadParts
  ??= new Map());
/** Nhận khúc n, ghi thẳng xuống đĩa. Thừa, thiếu byte hay sai mã băm thì bỏ khúc đó, trình duyệt gửi lại riêng nó. */
export async function putPart(uid: string, id: string, n: number, body: ReadableStream<Uint8Array> | null,
  sha?: string) {
  const now = sending.get(uid) ?? 0;
  if (now >= PARTS_AT_ONCE) {
    throw new AuthError("Bạn đang tải lên quá nhiều tệp lớn cùng lúc. Hãy chờ các tệp trước xong rồi thử lại.", 429);
  }
  sending.set(uid, now + 1);
  try { return await takePart(uid, id, n, body, sha); } finally {
    const left = (sending.get(uid) ?? 1) - 1;
    if (left > 0) sending.set(uid, left); else sending.delete(uid);
  }
}
async function takePart(uid: string, id: string, n: number, body: ReadableStream<Uint8Array> | null,
  sha?: string) {
  const meta = stagedOf(uid, id), dir = dirOf(id);
  if (!Number.isInteger(n) || n < 0 || n >= partCount(meta.size) ||
    !body) throw new AuthError("Khúc không hợp lệ.", 400);
  const joined = () => beatAge(id) !== null || isDone(id);
  if (joined()) throw new AuthError(DONE, 409);
  // Phiên nằm im lâu không còn giữ chỗ, nên đĩa có thể đã đầy từ lúc mở.
  if (diskLow(process.cwd())) throw new AuthError(DISK_LOW, 507);
  const want = partSize(meta.size, n), tmp = path.join(dir, `t${n}-${randomBytes(6).toString("hex")}`);
  const h = createHash("sha256");
  let got = 0;
  try {
    const fh = await open(tmp, "wx");
    try {
      for await (const c of body as unknown as AsyncIterable<Uint8Array>) {
        got += c.byteLength;
        if (got > want) break;
        h.update(c);
        await fh.appendFile(c);
      }
    } finally { await fh.close(); }
    const sum = h.digest("hex");
    if (got !== want || (sha && sha !== sum)) throw new AuthError(BAD_PART, 422);
    // Khúc cũ tới muộn sau khi đã ghép: để lại thì lần đọc lại sau này ghép nhầm nó.
    if (joined()) throw new AuthError(DONE, 409);
    // Khúc đã nhận không bao giờ đổi. Nội dung khác nghĩa là một tệp khác cùng tên, cỡ và giờ sửa (hai thư mục cùng có
    // "ban-ghi.wav"): nhận vào thì hai tệp trộn làm một mà không ai biết. Xét lại sau khi đặt tên, cho hai khúc
    // khác nhau tới cùng lúc.
    const mine = `${n}-${sum}`;
    const twin = async () => (await readdir(dir)).some((f) => f.startsWith(`${n}-`) && f !== mine);
    if (await twin()) throw new AuthError(TWIN, 412);
    await rename(tmp, path.join(dir, mine));
    if (await twin()) { await rm(path.join(dir, mine), { force: true }); throw new AuthError(TWIN, 412); }
    await touch(id);
    return { n, sha: sum };
  } catch (e) {
    await rm(tmp, { force: true });
    // Thư mục biến mất giữa chừng: người gửi vừa hủy.
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new AuthError(GONE, 404);
    if (e instanceof AuthError) throw e;
    // Mạng đứt giữa khúc: không phải lỗi máy chủ, trình duyệt gửi lại khúc.
    if (got < want) throw new AuthError(BAD_PART, 422);
    throw e;
  }
}

const hashed = async (file: string) => {
  const h = createHash("sha1");
  for await (const c of createReadStream(file) as AsyncIterable<Buffer>) h.update(c);
  return { file, sha1: h.digest("hex") };
};
/** Ghép các khúc thành tệp whole, vừa ghép vừa băm. Mã băm là của đúng các byte vừa ghi nên kho tệp không thể lệch.
 * whole chỉ hiện ra khi đã ghép xong (đổi tên từ tệp tạm riêng): tiến trình cũ treo lâu rồi chạy tiếp cùng lúc với tiến
 * trình thay nó thì không bên nào đọc phải bản dở của bên kia. */
async function join(id: string, meta: Meta): Promise<{ file: string; sha1: string }> {
  const dir = dirOf(id), parts = partsOf(id), total = partCount(meta.size), file = path.join(dir, "whole");
  // Tiến trình trước ghép xong (chỉ khi đó các khúc mới bị xóa) rồi dừng giữa lúc đọc: dùng lại bản ghép.
  if (parts.size < total && existsSync(file) && statSync(file).size === meta.size) return hashed(file);
  for (let n = 0; n < total; n++) if (!parts.has(n)) throw new AuthError("Tệp chưa tải lên đủ. Hãy thử lại.", 409);
  const tmp = path.join(dir, `j-${randomBytes(6).toString("hex")}`), h = createHash("sha1");
  const out = await open(tmp, "wx");
  let size = 0;
  try {
    for (let n = 0; n < total; n++) {
      for await (const c of createReadStream(path.join(dir, `${n}-${parts.get(n)}`)) as AsyncIterable<Buffer>) {
        h.update(c); size += c.length;
        await out.appendFile(c);
      }
    }
    if (size !== meta.size) throw new AuthError("Tệp tải lên không đúng cỡ đã báo. Hãy tải lên lại.", 422);
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    // Tiến trình kia vừa ghép xong và xóa các khúc: dùng bản của nó.
    if ((e as NodeJS.ErrnoException).code === "ENOENT" && existsSync(file)) return hashed(file);
    throw e;
  } finally { await out.close(); }
  for (const [n, s] of parts) await rm(path.join(dir, `${n}-${s}`), { force: true });
  return { file, sha1: h.digest("hex") };
}

/** live: phiên còn đó. Không còn nghĩa là người gửi đã hủy hay tài khoản vừa bị xóa: đừng cất kết quả vào đâu nữa. */
export type Whole = { file: string; sha1: string; meta: Meta; signal: AbortSignal; live: () => boolean };
const running = ((globalThis as unknown as { __synchroUploadJobs?: Map<string, AbortController> }).__synchroUploadJobs
  ??= new Map());
const beatAge = (id: string) => {
  try { return Date.now() - statSync(path.join(dirOf(id), "beat")).mtimeMs; } catch { return null; /* chưa bắt đầu */ }
};
/**
 * Nhận đủ khúc: ghép rồi chạy work ở nền. Trả về ngay, vì Cloudflare cắt yêu cầu im lặng quá khoảng 100 giây mà chép
 * lời một video dài hơn thế. Gọi lần nữa khi đang chạy thì không làm gì; khi tiến trình trước đã dừng thì làm lại từ
 * bản ghép.
 */
export async function finishUpload(uid: string, id: string, work: (w: Whole) => Promise<unknown>): Promise<JobState> {
  const meta = stagedOf(uid, id), dir = dirOf(id), age = beatAge(id);
  if (isDone(id) || running.has(id) || (age !== null && age < LOST_MS)) return uploadState(uid, id);
  if (isDraining()) throw new AuthError("Synchro đang khởi động lại để cập nhật. Thử lại sau vài giây.", 503);
  const have = partsOf(id);
  if (!existsSync(path.join(dir, "whole")) && have.size < partCount(meta.size)) {
    throw new AuthError("Tệp chưa tải lên đủ. Hãy thử lại.", 409);
  }
  const stop = new AbortController(), beat = path.join(dir, "beat");
  running.set(id, stop);
  await writeFile(beat, "");
  const t = setInterval(() => {
    const now = new Date();
    if (!existsSync(dir) || Date.now() - seenAt(id) > UNSEEN_MS) return stop.abort();
    void utimes(beat, now, now).catch(() => { /* phiên vừa bị hủy, nhịp sau thấy thư mục không còn */ });
  }, BEAT_MS);
  // longJob: đang đổi phiên bản thì tiến trình này chờ đọc xong tệp rồi mới thoát, khỏi chép lời lần hai.
  void longJob(async () => {
    let end: JobState;
    try {
      const j = await join(id, meta);
      stop.signal.throwIfAborted();
      end = { state: "done", result: await work({ ...j, meta, signal: stop.signal, live: () => existsSync(dir) }) };
    } catch (e) {
      // Người gửi đã hủy hay đóng tab: không ai chờ kết quả. Quay lại thì phiên hiện là lost và được đọc lại từ đầu.
      if (stop.signal.aborted) return new Response(null);
      end = failed(e, meta.name);
    } finally {
      clearInterval(t);
      running.delete(id);
    }
    await rm(path.join(dir, "whole"), { force: true });
    // Qua tệp tạm: trình duyệt đang hỏi thăm không bao giờ đọc phải kết quả ghi dở.
    const tmp = path.join(dir, "job.tmp"), out = path.join(dir, "job.json");
    await writeFile(tmp, JSON.stringify(end)).then(() => rename(tmp, out)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e; // vừa bị hủy: thư mục không còn, không có chỗ ghi
    });
    return new Response(null);
  }).catch((e) => console.error("[upload] không ghi được kết quả", id, e));
  return { state: "run" };
}
const failed = (e: unknown, name: string): JobState => {
  if (e instanceof AuthError) return { state: "error", error: e.message, status: e.status };
  if (e instanceof FileError) return { state: "error", error: e.message, status: 422 };
  console.error("[upload] không xử lý được tệp", e);
  // Lỗi của hệ thống tệp mang đường dẫn trên máy chủ: chỉ báo mã lỗi.
  const { path: at, code, message } = e as NodeJS.ErrnoException;
  return { state: "error", error: `Không xử lý được "${name}": ${String(at ? code : message ?? e).slice(0, 200)}`,
    status: 500 };
};
export async function uploadState(uid: string, id: string): Promise<JobState> {
  stagedOf(uid, id);
  await touch(id);
  if (isDone(id)) return JSON.parse(readFileSync(path.join(dirOf(id), "job.json"), "utf8")) as JobState;
  const age = beatAge(id);
  return { state: age === null ? "open" : age > LOST_MS ? "lost" : "run" };
}
/** Người gửi gỡ thẻ tệp, hoặc đã nhận kết quả: xóa hết phần đã nhận và dừng việc đang chờ. */
export async function dropUpload(uid: string, id: string) {
  stagedOf(uid, id);
  running.get(id)?.abort();
  await removeDir(id);
}

/** Dọn phiên bỏ dở. Thư mục không có meta.json (máy tắt đúng lúc tạo) tính theo giờ của chính nó. */
export async function sweepUploads(now = Date.now()) {
  let ids: string[] = [];
  try { ids = await readdir(ROOT()); } catch { return 0; /* chưa có thư mục */ }
  let n = 0;
  for (const id of ids) {
    if (running.has(id)) continue;
    let at = seenAt(id);
    if (!at) try { at = statSync(dirOf(id)).mtimeMs; } catch { continue; /* vừa bị hủy */ }
    if (now - at < (partsOf(id).size || beatAge(id) !== null ? IDLE_MS : EMPTY_MS)) continue;
    await rm(dirOf(id), { recursive: true, force: true });
    n++;
  }
  return n;
}
/** Xóa tài khoản: các tệp đang gửi dở của người này cũng đi theo. */
export async function dropUserUploads(uid: string) {
  let ids: string[] = [];
  try { ids = await readdir(ROOT()); } catch { return; /* chưa ai tải tệp lớn */ }
  for (const id of ids) if (readMeta(id)?.uid === uid) await dropUpload(uid, id);
}
let sweptAt = 0;
onTick("upload-sweep", (now) => {
  if (now - sweptAt < 10 * 60_000) return;
  sweptAt = now;
  void sweepUploads(now).catch((e) => console.error("[upload] không dọn được phiên cũ", e));
});

/** Đọc cả gói zip vào bộ nhớ rồi chạy work; gói lớn thì lần lượt, kẻo vài gói 100 MB cùng lúc ăn hết RAM máy chủ. */
export async function withPack<T>(uid: string, f: File, work: (buf: Buffer) => Promise<T>): Promise<T> {
  const run = async () => work(Buffer.from(await f.arrayBuffer()));
  if (f.size <= IN_MEMORY_BYTES) return run();
  return withPackSlot(uid, run).catch((e) => {
    if (e instanceof FileError) throw new AuthError(e.message, 429);
    throw e;
  });
}

/**
 * Biểu mẫu có thể kèm tệp đã gửi trước theo khúc (ui/chunkup.ts stageForm): trả lại đúng biểu mẫu như khi gửi một
 * lần, tệp lớn đọc từ đĩa khi cần. done: gọi khi handler xong, để xóa tệp tạm.
 */
export async function stagedForm(from: Request | FormData, uid: string) {
  const form = from instanceof Request ? await from.formData() : from, ids: string[] = [];
  const done = async () => { for (const id of ids) { running.delete(id); await removeDir(id); } };
  try {
    for (const v of form.getAll(STAGED_FIELD)) {
      let ref: StagedRef;
      try { ref = JSON.parse(String(v)) as StagedRef;
      } catch { throw new AuthError(GONE, 400); /* không phải của ta */ }
      const id = String(ref.id), meta = stagedOf(uid, id);
      // Mỗi mã dùng một lần: nhắc lại một mã hàng nghìn lần trong biểu mẫu là bắt máy chủ băm lại 100 MB từng ấy lần.
      if (ids.includes(id)) throw new AuthError(GONE, 400);
      if (meta.use !== "form" || running.has(id) || beatAge(id) !== null) throw new AuthError(GONE, 404);
      ids.push(id);
      // Giữ phiên cho yêu cầu này: yêu cầu thứ hai cùng mã không được ghép hay xóa tệp đang đọc.
      running.set(id, new AbortController());
      const { file } = await join(id, meta);
      form.append(String(ref.field), new File([await openAsBlob(file)], meta.name, { type: meta.type }));
    }
  } catch (e) { await done(); throw e; }
  form.delete(STAGED_FIELD);
  return { form, done };
}
