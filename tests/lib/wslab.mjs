// Bàn thử workspace cho mã máy chủ nạp thẳng bằng loadTs: thư mục dữ liệu riêng, workspace giả lập riêng, không cần máy
// chủ đang chạy. Gọi trước khi loadTs, vì server/workspace.ts và server/db đọc biến môi trường lúc nạp.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startMockWs } from "../../tools/mock-workspace.mjs";

export async function wsLab(tag) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `synchro-${tag}-`)));
  const secret = "lab".repeat(16);
  process.env.DATA_DIR = path.join(tmp, "data");
  fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
  const ws = await startMockWs(0, path.join(tmp, "ws"), secret);
  process.env.WS_AGENT_URL = `http://127.0.0.1:${ws.address().port}`;
  process.env.WS_AGENT_SECRET = secret;
  process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
  const U = "lab-user";
  /** Thư mục của một phiên, kèm tiện ích ghi / đọc / chạy lệnh thẳng trên đĩa như chính người dùng làm. */
  const session = (sid) => {
    const root = path.join(tmp, "ws", U, `s${sid}`);
    fs.mkdirSync(root, { recursive: true });
    const at = (p) => path.join(root, p);
    return {
      sid, root, at,
      put: (p, c) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), c); },
      get: (p) => (fs.existsSync(at(p)) ? fs.readFileSync(at(p), "utf8") : null),
      rm: (p) => fs.rmSync(at(p), { recursive: true, force: true }),
      sh: (cmd) => {
        const env = { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "T",
          GIT_COMMITTER_EMAIL: "t@t" };
        const r = spawnSync("bash", ["-c", cmd], { cwd: root, encoding: "utf8", env });
        if (r.status) throw new Error(`${cmd}: ${r.stderr}`);
        return r.stdout;
      },
    };
  };
  return { tmp, U, session, close: () => ws.close() };
}

export function checks() {
  let pass = 0, fail = 0;
  const show = (x) => String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700);
  return {
    ok: (c, name, x = "") => { if (c) pass++; else fail++; console.log(c ? "  ✓" : "  ✗", name, c ? "" : show(x)); },
    end: () => { console.log(`${pass} đạt, ${fail} lỗi`); process.exit(fail ? 1 : 0); },
  };
}
