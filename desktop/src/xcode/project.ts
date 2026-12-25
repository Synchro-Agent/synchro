// Tìm dự án Xcode trong thư mục đã cấp và đọc scheme của nó. Chỉ nhìn tên tệp, đi nông, bỏ thư mục phụ thuộc và thư mục
// dựng; không theo liên kết ra ngoài thư mục đã cấp.
import fs from "node:fs";
import path from "node:path";
import type { RunOut } from "./run";

export type ProjectKind = "workspace" | "project" | "package";
export type XcodeProject = {
  /** Đường dẫn .xcworkspace, .xcodeproj hoặc Package.swift. */
  path: string;
  /** Tên hiện cho người dùng. */
  name: string;
  kind: ProjectKind;
};
export type Schemes = { schemes: string[]; configs: string[] };

const DEPTH = 4;
const MAX_DIRS = 4000;
const SKIP = new Set(["node_modules", "Pods", "Carthage", "DerivedData", "build", "Build", "dist", "vendor",
  "SourcePackages", "xcuserdata"]);
const RANK: Record<ProjectKind, number> = { workspace: 0, project: 1, package: 2 };

/** Dự án gần gốc trước, workspace trước project cùng chỗ (CocoaPods phải mở bằng workspace). */
export async function findProjects(root: string): Promise<XcodeProject[]> {
  const out: (XcodeProject & { depth: number })[] = [];
  let level = [root];
  let seen = 0;
  for (let depth = 0; depth <= DEPTH && level.length; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      if (++seen > MAX_DIRS) break;
      let ents: fs.Dirent[];
      try {
        ents = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch (e) {
        // Thư mục con không đọc được hay vừa bị xóa: bỏ qua nhánh đó, phần còn lại vẫn tìm.
        console.warn("[xcode] không đọc được thư mục:", (e as NodeJS.ErrnoException).code);
        continue;
      }
      for (const e of ents) {
        const p = path.join(dir, e.name);
        // Tên có ký tự điều khiển sẽ làm hỏng dòng lệnh trong Terminal.
        if (/[\x00-\x1f\x7f]/.test(e.name)) continue;
        if (e.isFile() && e.name === "Package.swift")
          out.push({ path: p, name: path.basename(dir), kind: "package", depth });
        if (!e.isDirectory()) continue;
        const kind = e.name.endsWith(".xcworkspace") ? "workspace" : e.name.endsWith(".xcodeproj") ? "project" : null;
        if (kind) out.push({ path: p, name: e.name.replace(/\.\w+$/, ""), kind, depth });
        else if (!e.name.startsWith(".") && !SKIP.has(e.name) && !path.extname(e.name)) next.push(p);
      }
    }
    level = next;
  }
  const spaces = new Set(out.filter((p) => p.kind === "workspace").map((p) => `${path.dirname(p.path)}/${p.name}`));
  return out
    .filter((p) => p.kind !== "project" || !spaces.has(`${path.dirname(p.path)}/${p.name}`))
    .sort((a, b) => a.depth - b.depth || RANK[a.kind] - RANK[b.kind] || a.path.localeCompare(b.path))
    .slice(0, 40)
    .map(({ depth: _d, ...p }) => p);
}

/** Thư mục chạy xcodebuild và tham số chỉ dự án. Gói Swift không có cờ riêng: chạy ngay trong thư mục của nó. */
export function where(p: XcodeProject): { cwd: string; args: string[] } {
  const cwd = path.dirname(p.path);
  if (p.kind === "package") return { cwd, args: [] };
  return { cwd, args: [p.kind === "workspace" ? "-workspace" : "-project", p.path] };
}

/** Tệp quyết định danh sách scheme: đổi thì đọc lại, không đổi thì dùng bản nhớ (đọc mất vài giây). */
export function stampOf(p: XcodeProject): string {
  const files = p.kind === "package" ? [p.path]
    : [path.join(p.path, p.kind === "project" ? "project.pbxproj" : "contents.xcworkspacedata"),
      path.join(p.path, "xcshareddata/xcschemes")];
  return files.map((f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0).join(":");
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** Đọc `xcodebuild -list -json`. Workspace và gói Swift không có danh sách cấu hình: dùng hai tên mặc định. */
export function parseList(r: RunOut): Schemes | null {
  // Có dòng nhật ký trước phần JSON khi Xcode vừa cập nhật.
  const at = r.out.indexOf("{");
  if (at < 0) return null;
  let j: Record<string, Record<string, unknown>>;
  try {
    j = JSON.parse(r.out.slice(at)) as typeof j;
  } catch (e) {
    console.warn("[xcode] danh sách scheme không đọc được:", (e as Error).message);
    return null;
  }
  const b = j.project ?? j.workspace;
  if (!b) return null;
  const configs = strings(b.configurations);
  return { schemes: strings(b.schemes), configs: configs.length ? configs : ["Debug", "Release"] };
}
