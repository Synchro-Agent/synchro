import {
  AuthError, bodyOf, handle, limit, requireUser, sameOrigin,
} from "../../../server/authstore";
import {
  buildState, changeVisibility, checkCloud, checkText, hashCloud, keepPage, planCloud, publishDraft, siteState,
  startBuild, takeDown, visOf,
} from "../../../server/codeship";
import { buildMac, buildStateMac, checkMac, hashMac, isMac, planMac } from "../../../server/codeshipmac";
import { jobResult, later } from "../../../server/shipjobs";
import { ShipError } from "../../../shared/shipcollect";
import { siteOf } from "../../../server/appfiles";
import { AppError } from "../../../server/appstore";
import type { CallOrigin } from "../../../shared/desktop/protocol";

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
  const { user, session } = requireUser(req);
  const b = await bodyOf(req), sid = sidOf(b?.sid), op = str(b?.op, 20);
  limit(`codeship:${user.id}:${op === "status" || op === "buildlog" ? "read" : "do"}`, op === "buildlog" ? 1200 : 120,
    10 * 60_000);
  // Phiên mở thư mục trên máy Mac: đọc, quét và hỏi người dùng ở app, gói tệp về bằng đường riêng của app.
  const mac = op !== "status" && isMac(user, sid);
  const from: CallOrigin = session?.method === "desktop" ? "desktop" : "remote";
  const hash = (choice: string) => (mac ? hashMac(user, sid, choice, from) : hashCloud(user, sid, choice));
  try {
    switch (op) {
      case "job": return Response.json(await jobResult(user.id, str(b.job, 60), b.stop === true));
      case "status": return Response.json({ site: siteState(user.id, sid) });
      case "plan": {
        const path = str(b.path, 300);
        const plan = await (mac ? planMac(user, sid, path, from) : planCloud(user, sid, path));
        return Response.json({ plan, site: siteState(user.id, sid) });
      }
      case "stale": {
        const site = siteOf(user.id, sid);
        // Trang nằm trong câu trả lời không có tệp nào để so.
        if (!site?.source_hash || !site.source || site.source.startsWith("t:")) return Response.json({ stale: false });
        return Response.json({ stale: await hash(site.source) !== site.source_hash });
      }
      case "check": {
        if (typeof b.text === "string") {
          return Response.json(await checkText(user, sid, { lang: str(b.lang, 10), text: b.text }));
        }
        const choice = str(b.choice, 302);
        return Response.json(await (mac ? later(user.id, (stop) => checkMac(user, sid, choice, from, stop))
          : checkCloud(user, sid, choice)));
      }
      case "publish": {
        const choice = str(b.choice, 302), seen = str(b.hash, 64), visibility = visOf(user, b.visibility);
        // Đọc lại dự án ngay trước khi công khai: người dùng chỉ đồng ý với đúng danh sách họ đã thấy.
        const now = choice.startsWith("t:") ? seen : await hash(choice);
        const ticks = Array.isArray(b.ticks) ? b.ticks.filter((x: unknown): x is string => typeof x === "string") : [];
        const title = str(b.title, 400);
        return Response.json({ site: publishDraft(user, sid, { hash: seen, now, title, visibility, ticks }) });
      }
      case "visibility": return Response.json({ site: changeVisibility(user, sid, b.visibility) });
      case "detach": return Response.json({ ok: keepPage(user, sid) });
      case "down": return Response.json({ ok: takeDown(user, sid) });
      case "build": return Response.json(await (mac ? buildMac(user, sid, from) : startBuild(user, sid)));
      case "buildlog": case "buildstop":
        return Response.json(await (mac ? buildStateMac : buildState)(user, sid, op === "buildstop"));
      default: throw new AuthError("Thao tác không hợp lệ.", 400);
    }
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof ShipError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
});
