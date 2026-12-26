import { AuthError, handle, requireUser, sameOrigin } from "../../../../server/authstore";
import { downloadFile, UPLOAD_MAX, uploadFile } from "../../../../server/codefiles";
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

// Tải một tệp lên thư mục của phiên: ?sid=&dir=&name= , thân là tệp. name gồm cả thư mục con khi kéo thư mục vào.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  requireWs(user);
  const u = new URL(req.url), d = sdir(u.searchParams.get("sid"));
  if (Number(req.headers.get("content-length")) > UPLOAD_MAX) throw new AuthError("Tệp quá lớn (tối đa 100 MB).", 413);
  const path = await uploadFile(user.id, d, text(u, "dir"), text(u, "name"), Buffer.from(await req.arrayBuffer()));
  return Response.json({ path });
});
