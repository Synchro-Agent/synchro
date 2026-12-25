import { AuthError, handle, limit, requireUser, sameOrigin } from "../../../../server/authstore";
import {
  connectFolder, forgetFolderScan, listFolders, removeFolder, scanFolder, setFolderSecrets,
} from "../../../../server/desktop/folders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Thư mục trên máy Mac kết nối với đoạn chat (chỉ trang chạy trong Synchro Desktop gọi; server/desktop/folders.ts).
// GET ?conv=: thư mục của đoạn chat ở mọi máy Mac. POST { conv, device, folder }: kết nối. PUT { conv, device, id,
// entries, truncated }: bản quét mới (trước mỗi lượt, hay khi bấm Làm mới). PATCH { conv, device, id, secrets }: cho
// đọc tệp bí mật; PATCH { conv, device, id, forget: true }: máy không còn quyền, bỏ danh sách tệp. DELETE
// ?conv=&device=&id=: ngắt kết nối, xóa bản quét trên máy chủ.

// Bản quét tối đa 5.000 tệp, mỗi dòng dưới 1,1 KB: thân lớn hơn thế không phải của máy Mac.
const BODY_MAX = 6 * 1048576;
async function body(req: Request): Promise<Record<string, unknown>> {
  const n = Number(req.headers.get("content-length") ?? 0);
  if (n > BODY_MAX) throw new AuthError("Bản quét thư mục quá lớn.", 413);
  const t = await req.text();
  if (t.length > BODY_MAX) throw new AuthError("Bản quét thư mục quá lớn.", 413);
  try {
    const v = JSON.parse(t) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch (e) {
    console.warn("[folders] thân yêu cầu không phải JSON:", (e as Error).message);
  }
  throw new AuthError("Yêu cầu không hợp lệ.", 400);
}

export const GET = handle(async (req) => {
  const { user } = requireUser(req);
  return Response.json({ folders: listFolders(user.id, new URL(req.url).searchParams.get("conv")) });
});

export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit(`folders:${user.id}`, 600, 60 * 60_000);
  const b = await body(req);
  return Response.json({ folder: connectFolder(user.id, b.conv, b.device, b.folder) });
});

export const PUT = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  // Mỗi lượt chat quét lại một lần cho mỗi thư mục, thêm lần bấm Làm mới.
  limit(`folders-scan:${user.id}`, 3000, 60 * 60_000);
  const b = await body(req);
  return Response.json({ folder: scanFolder(user.id, b.conv, b.device, b.id, b) });
});

export const PATCH = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit(`folders:${user.id}`, 600, 60 * 60_000);
  const b = await body(req);
  if (b.forget === true) return Response.json({ folder: forgetFolderScan(user.id, b.conv, b.device, b.id) });
  if (typeof b.secrets !== "boolean") throw new AuthError("Yêu cầu không hợp lệ.", 400);
  return Response.json({ folder: setFolderSecrets(user.id, b.conv, b.device, b.id, b.secrets) });
});

export const DELETE = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  const q = new URL(req.url).searchParams;
  return Response.json({ ok: removeFolder(user.id, q.get("conv"), q.get("device"), q.get("id")) });
});
