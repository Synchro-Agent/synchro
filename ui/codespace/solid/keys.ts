// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khóa bí mật được che ở trình duyệt nên model chỉ biết nhãn của nó. Lượt vừa rồi có ghi nhãn vào tệp thì hỏi người
// dùng có điền khóa thật vào workspace không: khóa chỉ rời trình duyệt khi họ đồng ý. Khóa mà trang không còn giữ (đã
// tải lại) thì để trống chỗ đó và nói rõ, không để nhãn nằm lại trong tệp.
import { keysOf } from "../../devtools";
import { wsOp } from "../../wsclient";
import type { AStep } from "../../agentui";

export type KeyAsk = { files: string[]; run: (fill: boolean) => Promise<void> };
type Tagged = { path: string; tags: string[] };

/** Tệp mà các bước của lượt đã ghi (đường dẫn trong đầu vào của công cụ). */
const written = (steps: AStep[] = []) => steps.flatMap((x) => (x.k === "tool" && x.diff ? [x.diff.path] : []));

/**
 * Sau một lượt: null khi không tệp nào mang nhãn. lost: số khóa đã để trống vì không còn giữ. ask: còn khóa điền được,
 * chờ người dùng trả lời.
 */
export async function keysAfterTurn(sid: number, node: number, steps?: AStep[]):
Promise<{ ask?: KeyAsk; lost: string[] } | null> {
  const { files } = await wsOp<{ files: Tagged[] }>("tags", sid, { node, paths: written(steps) });
  if (!files.length) return null;
  const known = keysOf(files.flatMap((f) => f.tags));
  const has = (f: Tagged) => f.tags.some((t) => t in known);
  const lost = files.filter((f) => f.tags.some((t) => !(t in known)));
  for (const f of files.filter((x) => !has(x))) await wsOp("untag", sid, { path: f.path, values: {} });
  const open = files.filter(has);
  const run = async (fill: boolean) => {
    for (const f of open) await wsOp("untag", sid, { path: f.path, values: fill ? known : {} });
  };
  return { lost: lost.map((f) => f.path), ...(open.length ? { ask: { files: open.map((f) => f.path), run } } : {}) };
}
