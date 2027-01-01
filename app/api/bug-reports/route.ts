// Báo lỗi. GET: người dùng nhận báo lỗi của chính mình (kèm trạng thái, trả lời), chủ sở hữu nhận hộp thư có lọc
// (?status=new,reviewing&category=ui&severity=blocked&q=…&page=0). ?count=1: chỉ số đếm cho chấm ở Cài đặt (chủ sở
// hữu: báo lỗi chưa mở, người dùng: trả lời chưa đọc). POST (multipart: data = JSON, images = tối đa 6 ảnh): gửi một
// báo lỗi; chủ sở hữu không gửi (họ là người nhận).
import { AuthError, handle, isOwner, requireUser, verifyLocked } from "../../../server/authstore";
import { stagedForm } from "../../../server/fileproc/staged";
import { route, type RouteCtx } from "../../../server/route";
import {
  BugError, buildId, createReport, inbox, myReports, newReplies, sentToday, unreadForOwner, type Upload,
} from "../../../server/bugreports";
import { BUG_LIMITS, IMAGES_VERIFY } from "../../../shared/bugreport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (e: unknown) => {
  if (e instanceof BugError) return Response.json({ error: e.message }, { status: e.status });
  throw e;
};

export const GET = handle(async (req: Request) => {
  const { user } = requireUser(req);
  const u = new URL(req.url), p = u.searchParams;
  const owner = isOwner(user);
  if (p.get("count") === "1") {
    return Response.json(owner ? { unread: unreadForOwner() } : { replies: newReplies(user.id) });
  }
  if (owner) {
    const q = { status: p.get("status") ?? "", category: p.get("category") ?? "", severity: p.get("severity") ?? "",
      q: p.get("q") ?? "", page: Number(p.get("page")) || 0 };
    return Response.json({ role: "owner", ...inbox(q) });
  }
  const left = Math.max(0, BUG_LIMITS.perDay - sentToday(user.id));
  // images: false khi tài khoản chưa xác minh email (máy chủ từ chối ảnh): giao diện ẩn ô ảnh và nói lý do trước.
  const limits = { ...BUG_LIMITS, left, images: !verifyLocked(user) };
  return Response.json({ role: "user", reports: myReports(user.id), limits, build: buildId() });
});

// Ảnh lớn đi trước theo khúc (ui/chunkup.ts stageForm), yêu cầu này chỉ chở ảnh nhỏ: đúng trần của nginx.
const MAX_BODY = 40 * 1048576;
// Không được đính kèm ảnh (chưa xác minh email): chỉ cần chỗ cho phần chữ.
const MAX_TEXT_BODY = 256 * 1024;
const TOO_BIG = "Ảnh đính kèm quá lớn (tối đa 6 ảnh, mỗi ảnh 100 MB).";

/** Đọc multipart nhưng đếm từng byte: Content-Length có thể vắng (gửi kiểu chunked), mà req.formData() đọc hết thân
 *  vào bộ nhớ trước khi kiểm cỡ từng ảnh. Vượt max thì dừng đọc ngay, trả "too-big". */
async function readForm(req: Request, max: number): Promise<FormData | "too-big" | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return "too-big";
  if (!req.body) return null;
  let n = 0, over = false;
  const counted = req.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      n += chunk.byteLength;
      if (n > max) { over = true; ctl.error(new Error(TOO_BIG)); } else ctl.enqueue(chunk);
    },
  }));
  const copy = new Request(req.url, { method: "POST", headers: { "content-type": req.headers.get("content-type")! },
    body: counted, duplex: "half" } as RequestInit & { duplex: "half" });
  try {
    return await copy.formData();
  } catch (e) {
    if (over) return "too-big";
    console.warn("[bug-reports] formData", e);
    return null;
  }
}
const PER_USER = { key: "bug-report", max: 20, windowMs: 10 * 60_000 };
export const POST = route({ limit: PER_USER }, async (c) => {
  // Tệp tạm của ảnh lớn xóa sau khi báo lỗi đã lưu xong (hay bị từ chối).
  const after: (() => Promise<void>)[] = [];
  try { return await submit(c, after); } finally { for (const f of after) await f(); }
});
async function submit({ req, user }: RouteCtx, after: (() => Promise<void>)[]): Promise<Response> {
  if (isOwner(user)) {
    throw new AuthError("Chủ sở hữu nhận báo lỗi ở Cài đặt → Hộp thư báo lỗi, không gửi báo lỗi.", 403);
  }
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!ct.startsWith("multipart/form-data")) throw new AuthError("Yêu cầu phải là multipart/form-data.", 415);
  const textOnly = verifyLocked(user);
  const sent = await readForm(req, textOnly ? MAX_TEXT_BODY : MAX_BODY);
  if (sent === "too-big") {
    return Response.json({ error: textOnly ? IMAGES_VERIFY : TOO_BIG }, { status: textOnly ? 403 : 413 });
  }
  if (!sent) return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
  const { form, done } = await stagedForm(sent, user.id);
  after.push(done);
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(String(form.get("data") ?? "{}")) as Record<string, unknown>; } catch {
    // Phần data không phải JSON: trình duyệt của Synchro không gửi như vậy, báo dữ liệu hỏng.
    return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  const files = form.getAll("images")
    .filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length > BUG_LIMITS.maxImages) {
    return Response.json({ error: "Tối đa 6 ảnh mỗi báo lỗi." }, { status: 400 });
  }
  const big = files.find((f) => f.size > BUG_LIMITS.maxImageBytes);
  if (big) return Response.json({ error: `Ảnh "${big.name}" lớn hơn 100 MB.` }, { status: 413 });
  const ups: Upload[] = [];
  for (const f of files) {
    ups.push({ name: f.name || "image", size: f.size, read: async () => Buffer.from(await f.arrayBuffer()) });
  }
  try {
    const report = await createReport(user, data, ups);
    return Response.json({ report, left: Math.max(0, BUG_LIMITS.perDay - sentToday(user.id)) });
  } catch (e) { return fail(e); }
}
