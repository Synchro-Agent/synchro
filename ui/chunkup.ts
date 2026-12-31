// Gửi tệp lớn theo khúc (server/fileproc/staged.ts). Khúc lỗi thì chỉ khúc đó gửi lại; mất mạng thì chờ rồi gửi tiếp
// từ chỗ dở, kể cả sau khi tải lại trang và kéo lại đúng tệp đó.
import { ONE_SHOT_BYTES, PART_BYTES, partCount, partSize, STAGED_FIELD,
  type JobState } from "../shared/fileproc/chunks";
import { NO_SERVER, statusText } from "./apierr";
import { tf } from "./i18n";
import { setSending } from "./sending";
import { postTurn } from "./turnretry";

const URL_ = "/api/files/upload";
/** Hai khúc cùng lúc: nhanh hơn khi đường truyền xa máy chủ, mà vẫn chừa băng thông cho cuộc trò chuyện. */
const LANES = 2;
/** Số tệp gửi cùng lúc trong trang; các tệp sau chờ lượt. Kéo 20 tệp vào mà gửi hết một lượt thì mỗi khúc chỉ được một
 * phần 40 đường truyền, và các yêu cầu khác của trang không còn chỗ chạy. */
const FILES = 2;
/** Chừng này không nhích thêm byte nào thì coi như đứt. Không tính cả khúc: đường truyền chậm mà vẫn chạy thì để nó
 * chạy. */
const STALL_MS = 120_000;
/** Mỗi khúc thử lại chừng này lần, giãn dần tới 15 giây: khoảng hai phút mất mạng vẫn gửi tiếp được. */
const TRIES = 12;
const POLL_MS = 1_000;
type Fail = Error & { status?: number };
const fail = (m: string, status?: number): Fail => Object.assign(new Error(m), { status });
const gone = () => new DOMException("Đã hủy", "AbortError");

/** Chờ rồi thử lại; mạng vừa có lại thì thử ngay, người dùng hủy thì thôi. */
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  const end = (f: () => void) => () => {
    clearTimeout(t); window.removeEventListener("online", go); signal?.removeEventListener("abort", stop); f();
  };
  const go = end(ok), stop = end(() => no(gone())), t = setTimeout(go, ms);
  window.addEventListener("online", go);
  signal?.addEventListener("abort", stop);
});
let going = 0;
const line: (() => void)[] = [];
/** Chờ tới lượt gửi rồi chạy run; người dùng hủy lúc đang chờ thì rời hàng ngay. */
async function inTurn<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (going >= FILES) {
    await new Promise<void>((ok, no) => {
      const go = () => { signal?.removeEventListener("abort", stop); ok(); };
      const stop = () => { line.splice(line.indexOf(go), 1); no(gone()); };
      line.push(go);
      signal?.addEventListener("abort", stop, { once: true });
    });
  // Tới lượt từ hàng chờ thì nhận luôn chỗ của tệp vừa xong, going không đổi.
  } else going++;
  try { return await run(); } finally {
    const next = line.shift();
    if (next) next(); else going--;
  }
}
// 501: máy chủ chưa cài công cụ, thử lại cũng vậy.
const retryable = (s?: number) => s === undefined || s === 408 || s === 422 || s === 429 || (s >= 500 && s !== 501);
/** onWait: không tới được máy chủ, đang chờ để gửi tiếp. */
async function patient<T>(run: () => Promise<T>, { signal, onWait }: BigOpts): Promise<T> {
  for (let i = 1; ; i++) {
    if (signal?.aborted) throw gone();
    try { return await run(); } catch (e) {
      const s = (e as Fail).status;
      // 507: đĩa máy chủ đầy, thử lại ngay không giúp gì.
      if ((e as Error).name === "AbortError" || !retryable(s) || s === 507 || i >= TRIES) throw e;
      if (s === undefined) onWait?.();
      await pause(Math.min(15_000, 500 * 2 ** (i - 1)), signal);
    }
  }
}
async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { method, signal, ...(body === undefined ? {}
    : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }).catch((e: Error) => {
    throw e.name === "AbortError" ? e : fail(NO_SERVER);
  });
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw fail(j.error || statusText(r.status), r.status);
  return j;
}
async function sha256(b: Blob): Promise<string | undefined> {
  // Trang mở qua http thường (máy trong mạng nhà) không có crypto.subtle: máy chủ vẫn kiểm đúng số byte.
  if (!globalThis.crypto?.subtle) return undefined;
  const d = await crypto.subtle.digest("SHA-256", await b.arrayBuffer());
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** Một khúc, qua XHR vì fetch không báo được số byte đã gửi. */
const putPart = (url: string, b: Blob, sha: string | undefined, onSent: (n: number) => void, signal?: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const x = new XMLHttpRequest(), stop = () => x.abort();
    let t = setTimeout(stop, STALL_MS), cut = false;
    const end = (f: () => void) => { clearTimeout(t); signal?.removeEventListener("abort", quit); f(); };
    const quit = () => { cut = true; stop(); };
    x.open("PUT", url);
    x.setRequestHeader("content-type", "application/octet-stream");
    if (sha) x.setRequestHeader("x-chunk-sha256", sha);
    x.upload.onprogress = (e) => { clearTimeout(t); t = setTimeout(stop, STALL_MS); onSent(e.loaded); };
    x.onload = () => end(() => {
      if (x.status >= 200 && x.status < 300) return ok();
      let m = "";
      try { m = (JSON.parse(x.responseText) as { error?: string }).error ?? ""; } catch {
        // Trang lỗi của nginx hay Cloudflare không phải JSON: báo theo mã trạng thái.
      }
      no(fail(m || statusText(x.status), x.status));
    });
    x.onerror = () => end(() => no(fail(NO_SERVER)));
    x.onabort = () => end(() => no(cut ? gone() : fail(NO_SERVER)));
    signal?.addEventListener("abort", quit);
    x.send(b);
  });

export type BigOpts = { signal?: AbortSignal; onProgress?: (sent: number, total: number) => void; onWait?: () => void };
type Ask = { raw?: boolean; use?: "form"; feature?: string; to?: "markdown" };
/** Phiên dở trùng tên, cỡ và giờ sửa nhưng là của một tệp khác nội dung: máy chủ trả 412, tệp này cần phiên riêng. */
const TWIN = 412;
/** Máy chủ trả khi phiên đã ghép: một thẻ trình duyệt khác vừa gửi xong đúng tệp này. */
const JOINED = 409;
type Opened = { id: string; have: [number, string][]; full?: boolean };
/** Gửi hết các khúc, trả mã phiên. used: các phiên tệp khác của cùng biểu mẫu đang giữ. */
async function sendParts(f: File, ask: Ask, o: BigOpts, fresh = false, used?: Set<string>): Promise<string> {
  // Tới lượt gửi: thẻ đổi từ "Chờ lượt" sang 0%.
  o.onProgress?.(0, f.size);
  const { id, have, full } = await patient(() => call<Opened>("POST", URL_,
    { name: f.name, type: f.type, size: f.size, mtime: f.lastModified, ...ask, fresh }, o.signal), o);
  if (used?.has(id)) return sendParts(f, ask, o, true, used);
  if (full) return id;
  const kept = new Map(have), sent = new Map<number, number>(), total = partCount(f.size);
  const tell = () => o.onProgress?.([...sent.values()].reduce((a, b) => a + b, 0), f.size);
  let next = 0, joined = false, broken: unknown;
  const lane = async () => {
    while (next < total && !broken && !joined) {
      const n = next++, size = partSize(f.size, n), b = f.slice(n * PART_BYTES, n * PART_BYTES + size);
      let sha: string | undefined;
      try { sha = await sha256(b); } catch (e) {
        // Tệp trên máy vừa bị sửa hoặc xóa: trình duyệt không đọc tiếp được, gửi lại cũng vậy.
        console.warn("[upload] không đọc được tệp", e);
        throw fail(tf("Không đọc được \"{name}\" trên máy của bạn. Tệp có thể vừa bị sửa hoặc xóa.", { name: f.name }),
          400);
      }
      if (sha && kept.has(n) && kept.get(n) !== sha) throw fail(NO_SERVER, TWIN);
      if (!sha || !kept.has(n)) {
        await patient(() => putPart(`${URL_}/${id}?n=${n}`, b, sha, (k) => { sent.set(n, Math.min(k, size)); tell(); },
          o.signal), o);
      }
      sent.set(n, size); tell();
    }
  };
  await Promise.all(Array.from({ length: LANES }, () => lane().catch((e) => {
    // Cùng một tệp mở ở hai thẻ thì chung một phiên. Thẻ kia đã gửi đủ: không còn gì để gửi, chỉ chờ kết quả.
    if ((e as Fail).status === JOINED) joined = true; else broken ??= e;
  })));
  if (broken) {
    // Người dùng gỡ thẻ: xóa phần đã gửi. Lỗi khác thì để đó, bấm Thử lại là gửi tiếp.
    if ((broken as Error).name === "AbortError") drop(id);
    throw broken;
  }
  return id;
}
// Không xóa được (mất mạng) thì máy chủ tự dọn phiên bỏ dở sau hai giờ.
const drop = (id: string) => { void fetch(`${URL_}/${id}`, { method: "DELETE", keepalive: true }).catch(() => {}); };

/** Chạy run; phiên hóa ra là của tệp khác hay đã bị dọn thì làm lại từ đầu, lần sau với phiên riêng khi cần. */
async function again<T>(run: (fresh: boolean) => Promise<T>): Promise<T> {
  let fresh = false;
  for (let i = 0; ; i++) {
    try { return await run(fresh); } catch (e) {
      const s = (e as Fail).status;
      if ((s !== 404 && s !== TWIN) || i >= 2) throw e;
      fresh ||= s === TWIN;
    }
  }
}
/**
 * Tải một tệp đính kèm lớn lên và chờ máy chủ đọc xong; kết quả giống hệt POST /api/files. onReading: đã gửi xong, máy
 * chủ bắt đầu đọc.
 */
export async function uploadBig<T>(f: File, ask: Ask, o: BigOpts & { onReading?: () => void; maxMs: number }) {
  // 404: phiên đã bị dọn (máy ngủ qua hai giờ), hoặc thẻ khác của cùng tệp vừa xong.
  return again(async (fresh) => {
    const id = await inTurn(() => sendParts(f, ask, o, fresh), o.signal);
    try { return await finish<T>(id, ask, o); } catch (e) {
      if ((e as Error).name === "AbortError") drop(id);
      throw e;
    }
  });
}
async function finish<T>(id: string, ask: Ask, o: BigOpts & { onReading?: () => void; maxMs: number }): Promise<T> {
  const url = `${URL_}/${id}`, until = Date.now() + o.maxMs;
  const start = () => patient(() => call<JobState>("POST", ask.to ? `${url}?to=${ask.to}` : url, undefined,
    o.signal), o);
  let st = await start();
  o.onReading?.();
  while (st.state === "run" || st.state === "lost") {
    if (Date.now() > until) throw fail(tf("Máy chủ đọc tệp quá lâu (quá {n} phút). Hãy thử lại.",
      { n: o.maxMs / 60_000 }));
    // lost: tiến trình đang đọc đã dừng vì đổi phiên bản; bản ghép còn trên đĩa nên không phải gửi lại.
    if (st.state === "lost") { st = await start(); continue; }
    await pause(POLL_MS, o.signal);
    st = await patient(() => call<JobState>("GET", url, undefined, o.signal), o);
  }
  if (st.state === "open") throw fail(NO_SERVER);
  if (st.state === "error") { drop(id); throw fail(st.error, st.status); }
  // Để kết quả lại thêm vài nhịp hỏi thăm: thẻ trình duyệt khác cùng chờ tệp này cũng lấy được, khỏi gửi lại từ đầu.
  setTimeout(() => drop(id), 4 * POLL_MS);
  return st.result as T;
}

/** Chuyển tệp thành Markdown; tệp lớn gửi theo khúc và máy chủ chuyển ở nền. */
export async function toMarkdown(f: File, o: BigOpts & { onReading?: () => void } = {}): Promise<string> {
  if (f.size > ONE_SHOT_BYTES) {
    const ask: Ask = { use: "form", feature: "files", to: "markdown" };
    return (await uploadBig<{ markdown: string }>(f, ask, { ...o, maxMs: 20 * 60_000 })).markdown;
  }
  const fd = new FormData(); fd.append("file", f);
  const r = await postTurn("/api/markitdown", { method: "POST", body: fd, signal: o.signal });
  // Trang lỗi không phải JSON: báo theo mã trạng thái.
  const j = (await r.json().catch(() => ({}))) as { markdown?: string; error?: string };
  if (!r.ok) throw fail(j.error || statusText(r.status), r.status);
  return String(j.markdown ?? "");
}

/** Tệp nhỏ còn đi chung một yêu cầu tới mức này (nginx nhận 40 MB). */
const FORM_INLINE = 24 * 1024 * 1024;
/**
 * Biểu mẫu có tệp lớn (gói skill, bản ghi âm…): gửi trước từng tệp trên 8 MB theo khúc rồi thay bằng mã, để cả biểu
 * mẫu lọt giới hạn mỗi yêu cầu; nhiều tệp nhỏ cộng lại quá mức đó thì phần dư cũng đi theo khúc. Máy chủ đọc lại bằng
 * stagedForm.
 */
export async function stageForm(fd: FormData, feature: string | null, o: BigOpts = {}): Promise<FormData> {
  let inline = 0;
  const big = [...fd.entries()].filter((e): e is [string, File] => {
    if (!(e[1] instanceof File) || !e[1].size) return false;
    if (e[1].size > ONE_SHOT_BYTES || inline + e[1].size > FORM_INLINE) return true;
    inline += e[1].size;
    return false;
  });
  if (!big.length) return fd;
  const out = new FormData();
  for (const [k, v] of fd.entries()) if (!big.some((b) => b[1] === v)) out.append(k, v);
  const used = new Set<string>(), place = feature ?? "form", total = big.reduce((n, [, f]) => n + f.size, 0);
  let before = 0;
  try {
    for (const [field, f] of big) {
      const base = before;
      const send = { ...o, onProgress: (n: number) => {
        setSending(place, (base + n) / total);
        o.onProgress?.(base + n, total);
      }, onWait: () => { setSending(place, "wait"); o.onWait?.(); } };
      const ask: Ask = feature ? { use: "form", feature } : { use: "form" };
      const id = await again((fresh) => inTurn(() => sendParts(f, ask, send, fresh, used), o.signal));
      used.add(id);
      before += f.size;
      out.append(STAGED_FIELD, JSON.stringify({ field, id }));
    }
  } finally { setSending(place, null); }
  return out;
}
