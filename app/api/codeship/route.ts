import {
  AuthError, bodyOf, handle, limit, requireUser, sameOrigin,
} from "../../../server/authstore";
import {
  buildState, changeVisibility, checkCloud, checkText, hashCloud, keepPage, planCloud, publishDraft, siteState,
  startBuild,
  takeDown, visOf,
} from "../../../server/codeship";
import { ShipError } from "../../../shared/shipcollect";
import { AppError } from "../../../server/appstore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sidOf = (v: unknown) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new AuthError("Phiên không hợp lệ.", 400);
  return n;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

// "Đưa lên web" của một phiên Levitate. Chỉ trang của Synchro gọi được (sameOrigin, cookie của người dùng): công cụ của
// model, tiện ích trình duyệt và trang đã đưa lên web đều không tới được đây.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  const b = await bodyOf(req), sid = sidOf(b?.sid), op = str(b?.op, 20);
  limit(`codeship:${user.id}:${op === "status" || op === "buildlog" ? "read" : "do"}`, op === "buildlog" ? 1200 : 120,
    10 * 60_000);
  try {
    switch (op) {
      case "status": return Response.json({ site: siteState(user.id, sid) });
      case "plan": {
        const plan = await planCloud(user, sid, str(b.path, 300));
        return Response.json({ plan, site: siteState(user.id, sid) });
      }
      case "stale": {
        const site = siteState(user.id, sid);
        if (!site?.source || site.source.startsWith("t:")) return Response.json({ stale: false });
        return Response.json({ stale: await hashCloud(user, sid, site.source) !== str(b.hash, 64) });
      }
      case "check": return Response.json(typeof b.text === "string"
        ? await checkText(user, sid, { lang: str(b.lang, 10), text: b.text })
        : await checkCloud(user, sid, str(b.choice, 302)));
      case "publish": {
        const choice = str(b.choice, 302), hash = str(b.hash, 64);
        const visibility = visOf(user, b.visibility);
        // Đọc lại dự án ngay trước khi công khai: người dùng chỉ đồng ý với đúng danh sách họ đã thấy.
        const now = choice.startsWith("t:") ? hash : await hashCloud(user, sid, choice);
        const ticks = Array.isArray(b.ticks) ? b.ticks.filter((x: unknown): x is string => typeof x === "string") : [];
        const title = str(b.title, 400);
        return Response.json({ site: publishDraft(user, sid, { hash, now, title, visibility, ticks }) });
      }
      case "visibility": return Response.json({ site: changeVisibility(user, sid, b.visibility) });
      case "detach": return Response.json({ ok: keepPage(user, sid) });
      case "down": return Response.json({ ok: takeDown(user, sid) });
      case "build": return Response.json(await startBuild(user, sid));
      case "buildlog": return Response.json(await buildState(user, sid));
      case "buildstop": return Response.json(await buildState(user, sid, true));
      default: throw new AuthError("Thao tác không hợp lệ.", 400);
    }
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof ShipError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
});
