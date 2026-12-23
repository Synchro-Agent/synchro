// SPDX-License-Identifier: GPL-3.0-only
// Dịch vụ hội thoại của chủ nhà mà Obsidian Prism đọc trên cây React của /code (ui/codespace/hoststore.tsx gọi tới
// đây): POST { method, body } với method là một phương thức của đối tượng dịch vụ ở chủ nhà gốc. Trả về đúng hình
// dạng chủ nhà gốc trả (server/prismls.ts). Chỉ đọc dữ liệu của chính tài khoản đang đăng nhập.
import { AuthError, handle, sameOrigin } from "../../../../../server/authstore";
import { codeUser } from "../../../../../server/prismroute";
import { allTrajectories, quotaSummary, trajectory, userStatus } from "../../../../../server/prismls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req) => {
  sameOrigin(req);
  const user = codeUser(req);
  const j = await req.json().catch(() => null) as { method?: unknown; body?: Record<string, unknown> } | null;
  const body = j?.body && typeof j.body === "object" ? j.body : {};
  const headers = { "cache-control": "no-store" };
  switch (j?.method) {
    case "getUserStatus": return Response.json(await userStatus(user), { headers });
    case "getAllCascadeTrajectories":
      return Response.json(allTrajectories(user, { excludeSubtrajectories: body.excludeSubtrajectories === true }),
        { headers });
    case "getCascadeTrajectory":
      if (typeof body.cascadeId !== "string" || body.cascadeId.length > 64) {
        throw new AuthError("Thiếu mã hội thoại.", 400);
      }
      return Response.json(await trajectory(user, body.cascadeId), { headers });
    case "retrieveUserQuotaSummary":
      return Response.json(await quotaSummary(user, { forceRefresh: body.forceRefresh === true }), { headers });
    default: throw new AuthError("Phương thức không hỗ trợ.", 400);
  }
});
