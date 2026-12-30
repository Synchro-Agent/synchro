// Việc phải chờ người dùng trả lời thẻ trên máy Mac (tới mười phút), dài hơn hạn chờ của một yêu cầu HTTP: chạy tiếp ở
// máy chủ, trang hỏi lại bằng mã. Xong trong vài giây thì trả lời thẳng, không cần hỏi lại.
import "server-only";
import crypto from "node:crypto";
import { AuthError } from "./authstore";

type Job = { uid: string; end: number; p: Promise<unknown>; stop: AbortController };
const jobs = new Map<string, Job>();
const FIRST = 4000, KEEP = 15 * 60_000;
const nap = (ms: number) => new Promise<"later">((ok) => setTimeout(() => ok("later"), ms));

export async function later<T>(uid: string, run: (signal: AbortSignal) => Promise<T>): Promise<T | { job: string }> {
  const now = Date.now();
  for (const [k, j] of jobs) if (now > j.end) { j.stop.abort(); jobs.delete(k); }
  const stop = new AbortController(), p = run(stop.signal);
  // Lỗi được đọc ở lần hỏi sau; không có dòng này Node coi là lỗi không ai nhận.
  p.catch(() => undefined);
  const r = await Promise.race([p, nap(FIRST)]);
  if (r !== "later") return r as T;
  const job = crypto.randomBytes(18).toString("base64url");
  jobs.set(job, { uid, end: now + KEEP, p, stop });
  return { job };
}
export async function jobResult(uid: string, job: string, stop = false): Promise<unknown> {
  const j = jobs.get(job);
  if (!j || j.uid !== uid) throw new AuthError("Việc này không còn, hãy làm lại từ đầu.", 404);
  if (stop) { j.stop.abort(); jobs.delete(job); return { ok: true }; }
  const r = await Promise.race([j.p.finally(() => jobs.delete(job)), nap(FIRST)]);
  return r === "later" ? { job } : r;
}
