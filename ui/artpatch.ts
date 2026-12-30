// Bản người dùng tự chỉnh của một artifact thành phần <artifact> của câu trả lời: các khối sửa gọn nếu áp lại ra đúng
// từng ký tự, không thì cả nội dung mới. Lưu theo đường của mọi phiên bản khác nên model lượt sau thấy ngay bản mới.
import type { ArtBlock } from "../shared/artifacts";
import { applyPatches, patchBody, type Patch } from "../shared/vfs";
import { lineDiff } from "./linediff";

const PAD = 2;
/** Các khối đổi của một bản sửa, mỗi khối nới ra vài dòng quanh nó cho tới khi chỉ khớp một chỗ. */
function hunks(before: string, after: string): Patch[] | null {
  const lines = lineDiff(before, after), at: [number, number][] = [];
  const text = (r: [number, number], drop: "+" | "-") =>
    lines.slice(r[0], r[1] + 1).filter((l) => l.k !== drop).map((l) => l.t).join("\n");
  const once = (s: string) => !!s.trim() && before.indexOf(s) === before.lastIndexOf(s);
  lines.forEach((l, i) => {
    if (l.k === " ") return;
    const last = at[at.length - 1];
    if (last && i - last[1] <= 2 * PAD) last[1] = i; else at.push([i, i]);
  });
  const out: [number, number][] = [];
  for (const r of at) {
    while (!once(text(r, "+"))) {
      if (r[0] === 0 && r[1] === lines.length - 1) return null;
      r[0] = Math.max(0, r[0] - 1); r[1] = Math.min(lines.length - 1, r[1] + 1);
    }
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push(r);
  }
  return out.map((r) => ({ search: text(r, "+"), replace: text(r, "-") }));
}
const q = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const TYPE: Partial<Record<ArtBlock["type"], string>> = { html: "text/html", svg: "image/svg+xml",
  markdown: "text/markdown" };

export function editedArtifact(a: Pick<ArtBlock, "ident" | "title" | "type" | "content">, after: string): string {
  const ps = hunks(a.content, after);
  if (ps?.length) {
    const r = applyPatches(a.content, ps), body = patchBody(ps);
    if (r.ok && r.content === after && body.length < after.length / 2) {
      return `<artifact identifier="${q(a.ident)}" mode="patch">\n${body}\n</artifact>`;
    }
  }
  return `<artifact identifier="${q(a.ident)}" type="${TYPE[a.type] ?? a.type}" title="${q(a.title)}">\n${after}\n</artifact>`;
}

/** Phần chỉnh tay (base → mine) đặt lên một bản mới hơn của artifact; hai bên sửa cùng một chỗ thì null. */
export function rebase(base: string, mine: string, latest: string): string | null {
  if (latest === base) return mine;
  const ps = hunks(base, mine);
  if (!ps) return null;
  const r = applyPatches(latest, ps);
  return r.ok ? r.content : null;
}
