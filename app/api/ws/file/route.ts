import { handle, requireUser } from "../../../../server/authstore";
import { downloadFile } from "../../../../server/codefiles";
import { requireWs, sdir } from "../../../../server/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const text = (u: URL, k: string) => (u.searchParams.get(k) ?? "").slice(0, 500);

// Tải một tệp của phiên về máy: ?sid=&path=
export const GET = handle(async (req) => {
  const { user } = requireUser(req);
  requireWs(user);
  const u = new URL(req.url);
  const f = await downloadFile(user.id, sdir(u.searchParams.get("sid")), text(u, "path"));
  return new Response(f.body, { headers: {
    "content-type": "application/octet-stream", "content-length": String(f.size), "cache-control": "no-store",
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    "x-content-type-options": "nosniff",
  } });
});
