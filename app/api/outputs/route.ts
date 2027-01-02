import { AuthError, handle, requireUser } from "../../../server/authstore";
import { outputRoom, saveOutputs, sniffImageMime } from "../../../server/outputs";
import { genImageUrl } from "../../../shared/artdoc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX = 12 * 1048576;

// Ảnh người dùng đặt vào artifact lúc tự chỉnh: giữ như ảnh Synchro đã tạo, trả địa chỉ viết được vào mã của artifact.
export const POST = handle(async (req: Request) => {
  const uid = requireUser(req).user.id;
  if (Number(req.headers.get("content-length") ?? 0) > MAX) throw new AuthError("Ảnh quá lớn (tối đa 12 MB).", 413);
  const data = Buffer.from(await req.arrayBuffer()), mime = sniffImageMime(data);
  if (data.length > MAX) throw new AuthError("Ảnh quá lớn (tối đa 12 MB).", 413);
  if (!mime) throw new AuthError("Chỉ dùng được ảnh PNG, JPEG, WebP hay GIF.", 415);
  if (outputRoom(uid) < data.length) throw new AuthError("Hết chỗ lưu tệp. Xóa bớt tệp cũ rồi thử lại.", 507);
  const [o] = saveOutputs(uid, [{ path: `anh.${mime.slice(6).replace("jpeg", "jpg")}`, data }]);
  if (!o) throw new AuthError("Máy chủ chưa lưu được ảnh. Thử lại sau.", 507);
  return Response.json({ url: genImageUrl(o.id) });
});
