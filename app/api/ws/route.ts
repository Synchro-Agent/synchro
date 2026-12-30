import { AuthError, bodyOf, can, handle, requireUser, sameOrigin } from "../../../server/authstore";
import {
  findFiles, movePath, newPath, readFile, saveFile, taggedFiles, untagFile,
} from "../../../server/codefiles";
import { gitOp } from "../../../server/codegit";
import { readAt, turnDiff, turnPatch, turnsOf } from "../../../server/codesnap";
import { agent, exec, fsop, requireWs, sdir, ticket, wsConfigured, wsDenied } from "../../../server/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trạng thái workspace của tài khoản: có dùng được không, container đang chạy không.
export const GET = handle(async (req) => {
  const { user } = requireUser(req);
  if (!wsConfigured()) return Response.json({ available: false, reason: "Máy chủ chưa bật workspace." });
  if (!can(user, "code") || !can(user, "sandbox")) return Response.json({ available: false, reason: wsDenied(user) });
  const s = await agent<{ running: boolean; idleMin: number }>("/status", { u: user.id }).catch(() => null);
  return Response.json({ available: !!s, reason: s ? undefined : "Không kết nối được workspace.", running: !!s?.running, idleMin: s?.idleMin });
});

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

// { op, sid, ... }: bật/dừng workspace, vé terminal/trình duyệt, thao tác file và git trong thư mục của phiên.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  requireWs(user);
  const b = (await bodyOf(req)) as Record<string, unknown>;
  const op = str(b.op, 20);
  if (op === "stop") { await agent("/stop", { u: user.id }); return Response.json({ ok: true }); }
  const d = sdir(b.sid);
  const u = user.id;
  switch (op) {
    case "ensure": await agent("/ensure", { u }); await exec(u, d, { cmd: "true" }); return Response.json({ ok: true });
    case "ticket": {
      const k = b.kind === "screen" ? "screen" : b.kind === "log" ? "log" : "term";
      await agent("/ensure", { u });
      return Response.json({ url: ticket(req, u, d, k) });
    }
    case "list": return Response.json(await fsop(u, d, "list", str(b.path) || "."));
    case "tree": return Response.json(await fsop(u, d, "tree", str(b.path) || ".", "3000"));
    case "find": return Response.json(await findFiles(u, d, b.q));
    // read trả thêm hash; write { base: hash } không đè lên tệp đã đổi từ lúc mở (409 kèm bản đang có).
    case "read": return Response.json(await readFile(u, d, str(b.path)));
    case "write": return Response.json(await saveFile(u, d, str(b.path), b.content, b.base));
    case "new": return Response.json(await newPath(u, d, str(b.path), b.dir === true));
    case "mkdir": return Response.json(await fsop(u, d, "mkdir", str(b.path)));
    case "rm": return Response.json(await fsop(u, d, "rm", str(b.path)));
    case "mv": return Response.json(await movePath(u, d, str(b.path), str(b.to)));
    // Khóa đã che mà lượt vừa rồi ghi vào tệp dưới dạng nhãn; untag điền khóa người dùng cho phép, hay để trống.
    case "tags": {
      // Không có bản chụp của lượt (thư mục quá lớn) thì vẫn xem được tệp mà các bước của lượt đã ghi.
      const files = await turnDiff(u, d.slice(1), b.node).catch((e: Error) => {
        console.warn("[ws] tìm khóa đã che không có bản chụp:", e.message);
        return [];
      });
      const told = (Array.isArray(b.paths) ? b.paths : []).filter((x) => typeof x === "string" && x);
      const paths = [...files.filter((f) => f.state !== "gone").map((f) => f.path), ...told];
      return Response.json(await taggedFiles(u, d, paths));
    }
    case "untag": return Response.json(await untagFile(u, d, str(b.path), b.values));
    // Thay đổi của từng lượt, chỉ để xem. node: mã lượt, bỏ trống hay 0 là cả phiên.
    case "snap.turns": return Response.json({ turns: await turnsOf(u, d.slice(1)) });
    case "snap.diff": return Response.json({ files: await turnDiff(u, d.slice(1), b.node) });
    case "snap.patch": return Response.json(await turnPatch(u, d.slice(1), b.node, str(b.path)));
    case "snap.read": return Response.json(await readAt(u, d.slice(1), b.node, str(b.path),
      b.side === "after" ? "after" : "before", { base64: b.base64 === true }));
    case "git": return Response.json(await gitOp(user, d, b));
    default: throw new AuthError("Thao tác không hợp lệ.", 400);
  }
});
