// Một báo lỗi. GET: chủ sở hữu hoặc chính người gửi (người khác nhận 404, không biết báo lỗi có tồn tại hay không).
// PATCH { status?, reply?, seen? }: chủ sở hữu đổi trạng thái / trả lời / đánh dấu đã đọc; người gửi chỉ gửi
// { seen: true } khi đã đọc trả lời. DELETE: chỉ chủ sở hữu, xóa cả ảnh.
import { handle, requireUser } from "../../../../server/authstore";
import { route } from "../../../../server/route";
import { BugError, deleteReport, getReport, updateReport } from "../../../../server/bugreports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type P = { id: string };
type Ctx = { params: Promise<P> };
const NOT_FOUND = () => Response.json({ error: "Không tìm thấy báo lỗi này." }, { status: 404 });

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { user } = requireUser(req);
  const r = getReport(user, (await params).id);
  return r ? Response.json({ report: r }) : NOT_FOUND();
});

export const PATCH = route<P>({ json: true, limit: { key: "bug-report-edit", max: 120, windowMs: 10 * 60_000 } },
  async ({ req, user, params }) => {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      const r = updateReport(user, params.id, { status: b.status, reply: b.reply, seen: b.seen });
      return r ? Response.json({ report: r }) : NOT_FOUND();
    } catch (e) {
      if (e instanceof BugError) return Response.json({ error: e.message }, { status: e.status });
      throw e;
    }
  });

export const DELETE = route<P>({ auth: "owner" }, async ({ params }) =>
  (deleteReport(params.id) ? Response.json({ ok: true }) : NOT_FOUND()));
