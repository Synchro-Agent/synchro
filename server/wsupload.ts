// Đưa một tệp từ máy người dùng vào thư mục của phiên Levitate (thả vào cây tệp, hay nút Tải lên của cây).
// Tệp được chép xong ở .synchro/ (git bỏ qua) rồi mới hiện ở chỗ người dùng chọn: đứt giữa chừng thì cây tệp không có
// một tệp dở, và máy chủ thử đang chạy không đọc phải nó.
import "server-only";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { AuthError } from "./authstore";
import { UPLOADS } from "./uploads";
import { cleanPath, exec, putFile } from "./workspace";

// argv: bản đã chép, chỗ muốn đặt. linkSync từ chối khi tên đã có, nên không bao giờ đè lên tệp của người dùng: thêm số
// vào sau tên. Thư mục là liên kết trỏ ra ngoài phiên thì từ chối. In ra đường dẫn đã đặt.
const PLACE_JS = `const fs = require("fs"), path = require("path");
const [tmp, want] = process.argv.slice(1), o = path.parse(want);
let near = o.dir || ".";
while (!fs.existsSync(near)) near = path.dirname(near);
if (!(fs.realpathSync(near) + path.sep).startsWith(fs.realpathSync(".") + path.sep)) process.exit(5);
fs.mkdirSync(o.dir || ".", { recursive: true });
for (let i = 1; i <= 50; i++) {
  const to = i === 1 ? want : path.join(o.dir, o.name + " (" + i + ")" + o.ext);
  try { fs.linkSync(tmp, to); } catch (e) { if (e.code === "EEXIST") continue; throw e; }
  fs.rmSync(tmp);
  process.stdout.write(to);
  process.exit(0);
}
process.exit(4);`;

/** dir: thư mục đích, "." là gốc của phiên. name gồm cả thư mục con khi thả nguyên một thư mục. Trả đường dẫn đã
 *  đặt. */
export async function uploadToSession(u: string, d: string, dir: string, name: string, file: Blob,
  signal?: AbortSignal): Promise<string> {
  const rel = cleanPath(name), want = path.posix.join(cleanPath(dir), rel);
  if (rel === "." || /[\0\n]/.test(want)) throw new AuthError("Tên tệp không hợp lệ.", 400);
  const tmp = `${UPLOADS}/.tai-len-${randomBytes(6).toString("hex")}`;
  try {
    await putFile(u, d, tmp, file);
    // Người dùng đã bấm Hủy trong lúc chép: không để tệp hiện ra sau đó.
    signal?.throwIfAborted();
    const r = await exec(u, d, { argv: ["node", "-e", PLACE_JS, tmp, want], timeout: 30 });
    if (r.code === 4) throw new AuthError("Đã có quá nhiều tệp trùng tên này.", 409);
    if (r.code === 5) throw new AuthError("Đích nằm ngoài thư mục làm việc", 400);
    if (r.code) {
      console.warn("[workspace] không đặt được tệp tải lên", r.err.slice(0, 500));
      throw new AuthError(/ENOTDIR|EEXIST/.test(r.err) ? "Không có thư mục này trong phiên."
        : "Workspace không nhận được tệp này. Hãy thử lại.", 400);
    }
    return r.out;
  } catch (e) {
    // Bản chép dở nặng tới 100 MB, không được nằm lại trong hạn mức đĩa của người dùng.
    await exec(u, d, { cmd: `rm -f ${tmp}`, timeout: 30 })
      .catch((x) => console.warn("[workspace] không dọn được bản chép tạm", x));
    throw e;
  }
}
