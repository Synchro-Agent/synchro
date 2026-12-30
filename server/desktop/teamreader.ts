// Nhóm Orchestra đọc thư mục của phiên trên máy Mac: danh sách tệp, trạng thái git, nội dung tệp và thử bản vá mà không
// ghi vào thư mục đó. Mọi lời gọi đi qua công cụ của máy (fs_*, shell_run) nên quyền thư mục, thẻ duyệt và nhật ký của máy
// áp dụng như khi model của lượt tự gọi. Chỉ dùng lệnh git mà máy coi là lệnh đọc (desktop/src/agent/shell/classify.ts).
import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import { listing, type TeamReader } from "../agentteam";
import type { DeskRun } from "./turn";

type Call = (tool: string, input: Record<string, unknown>) => Promise<DeskRun>;
const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
// Dòng cuối của shell_run; không có thì lệnh chưa chạy (bị từ chối, máy bận) hay chưa xong.
const EXIT = /\n*\[mã thoát (-?\d+)[^\]]*\]\s*$/;

export function macReader(call: Call, root: string, draft: string): TeamReader {
  const sh = async (command: string, why: string) => {
    const r = await call("shell_run", { command, cwd: root, why, wait_ms: 30_000 });
    const m = EXIT.exec(r.content);
    if (!m) throw new Error(r.content.slice(0, 300));
    return { code: Number(m[1]), out: r.content.slice(0, m.index) };
  };
  return {
    list: async () => {
      try {
        const git = await sh("git status --short | head -50; echo '<<files>>'; git ls-files | head -300",
          "Nhóm Orchestra xem tệp nào có trong dự án");
        const got = listing(git.out);
        if (got.files.length && !/^fatal:/m.test(git.out)) return got;
        // Thư mục không dùng git: lấy cây tệp của máy.
        const r = await call("fs_list", { path: root, depth: 4, max: 300 });
        return r.is_error ? null : { status: "", files: r.content.split("\n").map((x) => x.trim()).filter(Boolean) };
      } catch (e) {
        console.warn("[orchestra] chưa đọc được thư mục trên máy Mac:", (e as Error).message);
        return null;
      }
    },
    read: async (f, max) => {
      // Đường dẫn do trưởng nhóm viết trong kế hoạch: chỉ nhận tệp nằm trong thư mục của phiên.
      const at = path.posix.join(root, f);
      if (f.startsWith("~") || path.posix.isAbsolute(f) || !at.startsWith(`${root}/`)) return null;
      const r = await call("fs_read", { path: at });
      if (r.is_error) return null;
      // Máy trả một dòng đầu (đường dẫn, số dòng) rồi "12│chữ của dòng": bản vá phải khớp chữ thật nên bỏ số dòng.
      const rows = r.content.split("\n").filter((x) => /^\s*\d+│/.test(x)).map((x) => x.replace(/^\s*\d+│/, ""));
      return rows.length ? rows.join("\n").slice(0, max) : null;
    },
    apply: async (patch, back) => {
      const file = `${draft}/nhom-${crypto.randomBytes(6).toString("hex")}.patch`;
      const w = await call("fs_write", { path: file, content: patch });
      if (w.is_error) throw new Error(w.content.slice(0, 300));
      const r = await sh(`git apply --check ${back ? "-R " : ""}--recount ${quote(file)}`,
        "Nhóm Orchestra thử bản vá, không ghi vào dự án");
      return { ok: r.code === 0, err: r.out };
    },
  };
}
