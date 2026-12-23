import {
  bodyOf, changePassword, getUser, handle, publicUser, requireUser, sameOrigin,
} from "../../../../server/authstore";
import { devicesOf, removeUserDevices } from "../../../../server/browserext";

export const runtime = "nodejs";

// Đặt hoặc đổi mật khẩu. Tài khoản chỉ dùng Google/GitHub/Apple được đặt mật khẩu lần đầu không cần mật khẩu cũ.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user, session } = requireUser(req);
  // lang: ngôn ngữ của app cho thư báo đổi mật khẩu (trình duyệt có thể đang đặt ngôn ngữ khác).
  const { current, password, lang } = await bodyOf(req);
  const { signedOut } = await changePassword(req, user, current, password, session.id, lang);
  // Tiện ích Synchro đã ghép nối điều khiển được Chrome của người dùng: cũng phải ghép lại, như đăng xuất các thiết bị khác.
  const devices = devicesOf(user.id).length;
  if (devices) await removeUserDevices(user.id);
  return Response.json({ user: publicUser(getUser(user.id)!), signedOut, devices });
});
