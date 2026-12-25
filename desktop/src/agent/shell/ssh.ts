// Máy chủ SSH của người dùng: đọc tên máy trong ~/.ssh/config (không bao giờ mở tệp khóa) để chọn nhanh ở khung
// Terminal và để model biết tên. Kết nối là lệnh ssh của hệ thống trong tab Terminal: khóa và mật khẩu do người dùng
// và ssh giữ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TabInfo } from "./pty";
import type { PtyClient } from "./ptyclient";

export type SshHost = { name: string; host: string; user: string; port: string };

const MAX_DEPTH = 8;
const MAX_BYTES = 512 * 1024;

// "Từ khóa giá trị" hay "Từ khóa = giá trị"; giá trị có thể nằm trong ngoặc kép; # đầu dòng là chú thích.
function words(line: string): string[] {
  const s = line.trim();
  if (!s || s.startsWith("#")) return [];
  const m = /^(\w+)(?:\s*=\s*|\s+)(.*)$/.exec(s);
  if (!m) return [];
  return [m[1].toLowerCase(), ...[...m[2].matchAll(/"([^"]*)"|(\S+)/g)].map((x) => x[1] ?? x[2])];
}

/** Tệp của dòng Include: đường dẫn tương đối tính từ ~/.ssh, có thể có * ở tên tệp. */
function included(spec: string, home: string): string[] {
  const full = path.resolve(path.join(home, ".ssh"), spec.replace(/^~(?=\/|$)/, home));
  if (!/[*?]/.test(path.basename(full))) return [full];
  const re = new RegExp(`^${path.basename(full).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
    .replace(/\?/g, ".")}$`);
  try {
    const names = fs.readdirSync(path.dirname(full)).filter((f) => re.test(f)).sort();
    return names.map((f) => path.join(path.dirname(full), f));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[ssh] Include:", (e as Error).message);
    return [];
  }
}

function lines(file: string, home: string, depth: number, seen: Set<string>): string[][] {
  if (depth > MAX_DEPTH || seen.has(file)) return [];
  seen.add(file);
  let text: string;
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return [];
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    // Chưa có tệp cấu hình là chuyện thường: danh sách rỗng.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[ssh] cấu hình:", (e as Error).message);
    return [];
  }
  return text.split(/\r?\n/).flatMap((l) => {
    const w = words(l);
    if (w[0] !== "include") return w.length ? [w] : [];
    return w.slice(1).flatMap((x) => included(x, home)).flatMap((f) => lines(f, home, depth + 1, seen));
  });
}

/** Tên máy đặt trong cấu hình (bỏ mẫu có * ? !), kèm địa chỉ, người dùng, cổng; như ssh, giá trị gặp trước thắng. */
export function sshHosts(home = os.homedir()): SshHost[] {
  const out = new Map<string, SshHost>();
  let cur: SshHost[] = [];
  for (const [key, ...v] of lines(path.join(home, ".ssh/config"), home, 0, new Set())) {
    if (key === "host" || key === "match") {
      cur = [];
      // Match so theo điều kiện, không đặt tên máy nào.
      for (const name of key === "host" ? v.filter((x) => sshTarget(x) && !x.includes("@")) : []) {
        const had = out.get(name) ?? { name, host: "", user: "", port: "" };
        out.set(name, had);
        cur.push(had);
      }
    } else if (v[0] && (key === "hostname" || key === "user" || key === "port")) {
      const f = key === "hostname" ? "host" : key;
      for (const h of cur) h[f] ||= v[0];
    }
  }
  return [...out.values()];
}

/**
 * Tách "người-dùng@máy:cổng" thành tham số của ssh; null khi chữ có gì khác tên máy, để nó không thành tùy chọn hay
 * lệnh trong shell.
 */
export function sshTarget(s: string): { host: string; port: string } | null {
  const m = /^((?:[A-Za-z0-9_][\w.-]*@)?[A-Za-z0-9_][\w.-]*)(?::(\d{1,5}))?$/.exec(s.trim());
  return m && Number(m[2] ?? 1) > 0 && Number(m[2] ?? 1) < 65536 ? { host: m[1], port: m[2] ?? "" } : null;
}

/** Mở tab mới rồi chạy ssh như người dùng gõ: hết phiên ssh thì tab trở lại shell của máy này. */
export async function openSsh(
  pty: PtyClient, o: { cwd: string; env: Record<string, string>; scripts: string }, t: { host: string; port: string },
): Promise<TabInfo> {
  const x = await pty.open({ ...o, title: t.host, chat: null });
  // Shell khởi động chậm hơn 8 giây thì chữ nằm chờ ở dòng lệnh, không mất.
  await pty.call({ op: "ready", tab: x.id, ms: 8000 });
  await pty.call({ op: "input", tab: x.id, data: `ssh ${t.port ? `-p ${t.port} ` : ""}${t.host}\r` });
  return x;
}
