// Phần chung của các route đường truyền Prism (app/api/code/prism/**): ai được dùng, thư mục của tài khoản.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { AuthError, can, DATA_DIR, requireUser } from "./authstore";
import { dropHost } from "./prismtransport";

/** Người dùng đã đăng nhập và được dùng Levitate (/code). */
export function codeUser(req: Request) {
  const { user } = requireUser(req);
  if (!can(user, "code")) throw new AuthError("Tài khoản này không dùng được Levitate.", 403);
  return user;
}

/** Thư mục Prism của tài khoản: thư mục nhà (trong đó có thư mục cài, installDir) và thư mục tạm của daemon. */
export const acctDir = (uid: string) => path.join(DATA_DIR, "code-prism", uid);

/** Xóa tài khoản: dừng daemon của nó rồi xóa cả thư mục (cấu hình, khóa nhà cung cấp AI, bản nháp, bộ đệm). */
export async function removeUserPrism(uid: string) {
  await dropHost(uid);
  fs.rmSync(acctDir(uid), { recursive: true, force: true });
}

/** Tên máy trang đang mở (như sameOrigin đọc): bước chặn của Prism chỉ nhận tên nằm trong danh sách của Synchro. */
export const pageHost = (req: Request) =>
  req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;

export const ID = /^[A-Za-z0-9_-]{8,40}$/;
export const JS_HEADERS = { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store",
  "x-content-type-options": "nosniff" };
