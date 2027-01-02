import { AuthError, bodyOf, handle, requireUser, sameOrigin } from "../../../../server/authstore";
import {
  siteAt, siteBase, siteEdits, siteKeep, sitePages, sitePorts, siteShot, siteShots, siteSources, siteStamp,
} from "../../../../server/codesite";
import { requireWs, sdir } from "../../../../server/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Việc của khung Xem trước: { op, sid, page? }
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  requireWs(user);
  const b = (await bodyOf(req)) as Record<string, unknown>, d = sdir(b.sid);
  switch (b.op) {
    case "base": return Response.json({ base: siteBase(user.id, d, siteAt(b.at)) });
    case "pages": return Response.json(await sitePages(user.id, d));
    case "ports": return Response.json(await sitePorts(user.id, d));
    case "edits": return Response.json(await siteEdits(user.id, d));
    case "keep": return Response.json(await siteKeep(user.id, d, b));
    case "shot": return Response.json(await siteShot(user.id, d, b));
    case "shots": return Response.json(await siteShots(user.id, d, b.id));
    case "stamp": return Response.json(await siteStamp(user.id, d, b.page));
    case "sources": return Response.json(await siteSources(user.id, d, b.page, b.needles));
    default: throw new AuthError("Thao tác không hợp lệ.", 400);
  }
});
