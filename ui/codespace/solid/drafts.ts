// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chữ đang gõ và tin chờ gửi của từng phiên: đổi phiên, mở phiên mới hay tải lại trang đều còn. Giữ trong tab
// (ui/formdraft.ts), khóa bí mật được che trước khi giữ.
import { useEffect, useRef } from "react";
import { draftNames, keepDraft, readDraft } from "../../formdraft";
import { getStatus } from "../../filestate";
import { redact, unredact } from "../../devtools";
import type { Att, Queued } from "../compose";
import type { Pick } from "../powers/picks";
import type { CNode, QItem } from "../session";

type Draft = { text: string; atts: Att[]; files: string[]; picks: Pick[] };
const EMPTY: Draft = { text: "", atts: [], files: [], picks: [] };
const textKey = (sid: number | null) => `codeText:${sid ?? "new"}`;
const QUEUE = "codeQueue:";

let born: number | null = null;
/** Phiên trống vừa được tạo từ màn phiên mới (mở Terminal, chọn thư mục): chữ đang gõ ở đó đi theo sang phiên. */
export const draftFollows = (sid: number) => { born = sid; };

/** Giữ và trả lại phần đang soạn theo phiên. Trả về hàm bỏ nháp, gọi ngay khi gửi: ô soạn ở màn phiên mới biến mất
 *  trước khi kịp vẽ lại với chữ trống. */
export function useDraft(sid: number | null, now: Draft, put: (d: Draft) => void) {
  const cur = useRef(now); cur.current = now;
  const at = useRef<number | null | undefined>(undefined);
  const putRef = useRef(put); putRef.current = put;
  const save = useRef(() => {
    const d = cur.current;
    if (at.current === undefined) return;
    const some = d.text.trim() || d.atts.length || d.files.length || d.picks.length;
    keepDraft(textKey(at.current), some ? { ...d, text: redact(d.text).text } : null);
  }).current;
  useEffect(() => {
    const from = at.current;
    at.current = sid;
    // Chỉ một lần, ngay lúc phiên ra đời: lần sau từ màn phiên mới mở lại phiên đó là hai bản nháp riêng.
    const follows = sid !== null && sid === born;
    if (follows) born = null;
    if (from === null && follows) {
      keepDraft(textKey(null), null);
      save();
      return save;
    }
    const old = readDraft<Draft>(textKey(sid));
    // Tệp chỉ còn trong bộ nhớ của trang: sau khi tải lại thì thẻ tệp không còn gì để gửi.
    const next = old ? { ...old, text: unredact(old.text), files: old.files.filter((f) => getStatus(f)),
      picks: old.picks ?? [] } : EMPTY;
    const some = (d: Draft) => d.text || d.atts.length || d.files.length || d.picks.length;
    if (some(next) || some(cur.current)) putRef.current(next);
    // Hội thoại vừa nạp xong thì ô soạn được dựng lại ở chỗ khác, có khi trước lúc ô này kịp vẽ chữ vừa trả lại: phần
    // cần giữ là chữ đó, không phải ô trống.
    cur.current = next;
    return save;
  }, [sid, save]);
  // Không ghi ở từng phím: chờ tay dừng một nhịp.
  useEffect(() => {
    const t = setTimeout(save, 400);
    return () => clearTimeout(t);
  }, [now.text, now.atts, now.files, now.picks, save]);
  useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [save]);
  return () => { cur.current = EMPTY; save(); };
}

/** Tin chờ của mọi phiên từ lần mở trang trước, và tên các tệp của chúng đã mất vì tải lại trang. */
export function keptQueue(): { items: QItem[]; lost: string[] } {
  const lost: string[] = [];
  const items = draftNames(QUEUE).flatMap((k) => readDraft<QItem[]>(k) ?? []).map((x) => {
    const gone = (x.files ?? []).filter((f) => !f.id && !getStatus(f.name));
    lost.push(...gone.map((f) => f.name));
    return gone.length ? { ...x, files: x.files!.filter((f) => !gone.includes(f)) } : x;
  });
  return { items, lost };
}
export function keepQueue(queue: QItem[]) {
  const by = new Map<string, QItem[]>(draftNames(QUEUE).map((k) => [k, []]));
  for (const x of queue) by.set(QUEUE + x.sid, [...(by.get(QUEUE + x.sid) ?? []), x]);
  for (const [k, list] of by) keepDraft(k, list.length ? list : null);
}
/** Tin nhắn thêm đã vào lượt trước khi trang tải lại: nó nằm trong các bước của lượt, đừng gửi lần nữa. */
export const undelivered = <T extends Queued>(q: T[], nodes: CNode[]) => q.filter((x) => x.mode !== "steer"
  || !nodes.some((n) => n.steps?.some((s) => s.k === "steer" && s.text === x.text)));

/** Phiên đã xóa: bỏ luôn phần đang soạn và tin chờ của nó. */
export function dropSessionDrafts(sid: number) {
  keepDraft(textKey(sid), null);
  keepDraft(QUEUE + sid, null);
}
