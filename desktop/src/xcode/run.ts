// Chạy một công cụ của Xcode và đọc đầu ra (danh sách scheme, máy giả lập, kết quả dựng). Việc dài (dựng, chạy, kiểm
// thử) không đi qua đây mà chạy trong tab Terminal của đoạn chat, để người dùng thấy và dừng được.
import { execFile } from "node:child_process";

export type RunOut = { code: number; out: string; err: string };
export type RunOpts = { cwd?: string; env?: Record<string, string>; timeout?: number; signal?: AbortSignal;
  /** Từng cụm chữ ngay lúc lệnh in ra, cho việc dài cần báo đang tới đâu. */
  onOut?(s: string): void };
export type Runner = (file: string, args: string[], o?: RunOpts) => Promise<RunOut>;

/** Không ném lỗi khi lệnh thoát khác 0: nơi gọi đọc mã và chữ để nói đúng nguyên nhân. */
export const run: Runner = (file, args, o = {}) =>
  new Promise((ok) => {
    const opt = { cwd: o.cwd, env: o.env, timeout: o.timeout ?? 60_000, signal: o.signal, maxBuffer: 32 * 1048576 };
    const c = execFile(file, args, opt, (e, out, err) => {
      const code = !e ? 0 : typeof e.code === "number" ? e.code : -1;
      const why = code === -1 ? (e?.killed ? "Quá thời gian chờ." : (e?.message ?? "")) : "";
      ok({ code, out: String(out), err: String(err) || why });
    });
    if (o.onOut) c.stdout?.on("data", (b) => o.onOut!(String(b)));
  });

/** Dòng lỗi có nghĩa cuối cùng của công cụ ("xcodebuild: error: …"), bỏ dòng nhật ký có giờ. */
export function reason(r: RunOut): string {
  const lines = `${r.out}\n${r.err}`.split("\n").map((l) => l.trim()).filter(Boolean);
  const hit = lines.findLast((l) => /error:/i.test(l)) ?? lines.findLast((l) => !/^\d{4}-\d\d-\d\d /.test(l)) ?? "";
  return hit.replace(/^(?:xcodebuild|xcrun|simctl|error): (?:error: )?/i, "").slice(0, 400);
}

/** Ghép một dòng lệnh an toàn cho shell của người dùng. */
export const sh = (args: string[]) =>
  args.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`)).join(" ");
