import { apView } from "../../../../server/apview";
import { handle, requireUser } from "../../../../server/authstore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trục giờ của Autopilot. GET ?back=18&ahead=18 (số giờ, nhiều nhất 168) → { marks, latest, fires }.
export const GET = handle(async (req: Request) => {
  const { user } = requireUser(req);
  const q = new URL(req.url).searchParams;
  return Response.json(apView(user.id, { back: q.get("back"), ahead: q.get("ahead") }));
});
