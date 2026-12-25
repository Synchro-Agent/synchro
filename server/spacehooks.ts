// Chỗ Synchro và phần máy chủ của Levitate (GPL-3.0, repo công khai riêng) gặp nhau khi xóa tài khoản. Synchro không
// nhập tệp nào của phần GPL (tests/api/levitate-boundary.test.mjs): nó chỉ biết tên thư mục dữ liệu ở đây, còn việc
// dừng tiến trình nền do phần đó tự đăng ký lúc được nạp. Chưa nạp trong tiến trình này tức là chưa mở tiến trình nền
// nào, nên không có gì để dừng, và thư mục vẫn được xóa.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./authstore";

type Stop = (uid: string) => Promise<void>;
// Dùng chung giữa các route (mỗi route có thể là một gói riêng của Next).
const g = globalThis as { __synchroSpaceStop?: Map<string, Stop> };
const stops = (g.__synchroSpaceStop ??= new Map());

/** Thư mục riêng của tài khoản: cấu hình, khóa nhà cung cấp AI, bản nháp, bộ đệm của không gian lập trình. */
export const spaceDir = (uid: string) => path.join(DATA_DIR, "code-prism", uid);

/** Đăng ký việc dừng tiến trình nền của một tài khoản; cùng tên thì thay cái cũ (nạp lại mã khi phát triển). */
export function onSpacePurge(name: string, stop: Stop) { stops.set(name, stop); }

/** Xóa tài khoản: dừng tiến trình nền của nó rồi xóa cả thư mục. Dừng lỗi thì vẫn xóa, và lỗi được báo lên. */
export async function purgeSpace(uid: string) {
  try { for (const stop of stops.values()) await stop(uid); }
  finally { fs.rmSync(spaceDir(uid), { recursive: true, force: true }); }
}
