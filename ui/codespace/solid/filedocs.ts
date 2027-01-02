// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các tệp đang mở của từng phiên. Để ngoài thành phần React: đổi phiên, đóng khung hay sang trang khác rồi quay lại thì
// phần đang sửa vẫn còn. Nội dung chỉ nằm trong bộ nhớ của thẻ trình duyệt, không ghi xuống ổ, vì tệp có thể chứa khóa.
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { tf, tr } from "../../i18n";
import { userScope } from "../../userscope";
import { gitOp, WsError, wsOp, type FileNow } from "../../wsclient";

export type FileDoc = {
  /** Mã của thẻ: đường dẫn, bản so sánh thì có "diff:" ở trước. */
  path: string; content: string; orig: string;
  /** Mã băm của tệp lúc đọc hay lưu lần cuối; máy chủ dựa vào nó để không đè lên bản người khác vừa sửa. */
  hash?: string;
  binary?: boolean; diff?: string; truncated?: boolean; size?: number;
  /** Bản đang có trên đĩa khi nó khác bản đã mở: chờ người dùng chọn. */
  clash?: FileNow;
  /** Đang xem hai bản cạnh nhau. */
  compare?: boolean;
};
type Open = { docs: FileDoc[]; act: string | null };
type Say = (m: string) => void;
const NONE: Open = { docs: [], act: null };
const DIFF = "diff:";
export const baseName = (p: string) => p.split("/").pop() || p;
export const isDiff = (d: FileDoc) => d.diff !== undefined;
export const dirty = (d: FileDoc) => !isDiff(d) && !d.binary && d.content !== d.orig;
/** Tên hiện trên thẻ của một tệp đang mở (so sánh: Δ; chưa lưu: •). */
export const docTitle = (d: FileDoc) =>
  (isDiff(d) ? "Δ " : "") + baseName(d.path.replace(DIFF, "")) + (dirty(d) ? " •" : "");

type Store = { by: Record<string, Open>; ask: { sid: number; path: string } | null };
const useStore = create<Store>(() => ({ by: {}, ask: null }));
const keyOf = (sid: number | null) => `${userScope()}:${sid}`;
export const openOf = (sid: number | null): Open => useStore.getState().by[keyOf(sid)] ?? NONE;
const put = (sid: number, f: (o: Open) => Open) =>
  useStore.setState((s) => ({ by: { ...s.by, [keyOf(sid)]: f(s.by[keyOf(sid)] ?? NONE) } }));
const docOf = (sid: number, path: string) => openOf(sid).docs.find((d) => d.path === path);
const patch = (sid: number, path: string, f: (d: FileDoc) => Partial<FileDoc>) =>
  put(sid, (o) => ({ ...o, docs: o.docs.map((d) => (d.path === path ? { ...d, ...f(d) } : d)) }));

type Read = FileNow & { size?: number };
const fresh = (r: Read): Partial<FileDoc> => ({ content: r.content ?? "", orig: r.content ?? "", hash: r.hash,
  binary: r.binary, truncated: r.truncated, size: r.size, clash: undefined, compare: undefined });
const GONE: FileNow = { hash: "", gone: true };
const readNow = (sid: number, path: string) => wsOp<Read>("read", sid, { path }).catch((e: unknown) => {
  if (e instanceof WsError && e.message === "Không tìm thấy tệp") return GONE as Read;
  throw e;
});
const readDiff = async (sid: number, key: string): Promise<Partial<FileDoc>> => {
  const r = await gitOp(sid, "diff", { path: key.slice(DIFF.length) }) as unknown as { diff: string };
  return { content: r.diff || tr("(không có thay đổi)"), orig: "", diff: r.diff };
};

export const setAct = (sid: number, act: string | null) => put(sid, (o) => ({ ...o, act }));
export const editDoc = (sid: number, path: string, content: string) => patch(sid, path, () => ({ content }));
export const compareDoc = (sid: number, path: string, on: boolean) => patch(sid, path, () => ({ compare: on }));

export async function openDoc(sid: number, path: string, diff: boolean, say: Say) {
  const key = diff ? DIFF + path : path;
  if (docOf(sid, key)) { setAct(sid, key); await refreshDoc(sid, key); return; }
  try {
    const r = diff ? await readDiff(sid, key) : await readNow(sid, path);
    if ("gone" in r && r.gone) { say(tf("Không tìm thấy {name}", { name: path })); return; }
    const doc = { path: key, content: "", orig: "", ...(diff ? r as Partial<FileDoc> : fresh(r as Read)) };
    put(sid, (o) => ({ act: key, docs: o.docs.some((d) => d.path === key) ? o.docs : [...o.docs, doc] }));
  } catch (e) {
    console.warn("[code-space] không mở được tệp", e);
    say((e as Error).message);
  }
}

// Mỗi tệp lưu và đọc lại lần lượt: bấm lưu hai lần liền thì lần sau dùng mã băm của lần trước, không tự báo xung đột.
const lanes = new Map<string, Promise<unknown>>();
function inLane<T>(sid: number, path: string, f: () => Promise<T>): Promise<T> {
  const k = `${keyOf(sid)}:${path}`, p = (lanes.get(k) ?? Promise.resolve()).then(f);
  const quiet = p.catch(() => undefined);
  lanes.set(k, quiet);
  void quiet.then(() => { if (lanes.get(k) === quiet) lanes.delete(k); });
  return p;
}

/** Lưu một tệp. Trả về false khi chưa lưu được: lỗi, hay tệp trên đĩa đã khác và người dùng phải chọn. */
export const saveDoc = (sid: number, path: string, say: Say): Promise<boolean> => inLane(sid, path, async () => {
  const d = docOf(sid, path);
  if (!d || !dirty(d)) return true;
  if (d.truncated || d.clash) return false;
  const sent = d.content;
  try {
    const r = await wsOp<{ hash: string; size: number }>("write", sid, { path, content: sent, base: d.hash });
    patch(sid, path, () => ({ orig: sent, hash: r.hash, size: r.size }));
    say(tf("Đã lưu {name}", { name: baseName(path) }));
    // Khung Xem trước đang mở thì nạp lại trang dùng tệp này.
    dispatchEvent(new CustomEvent("synchro:file-saved", { detail: { sid, path } }));
    return true;
  } catch (e) {
    const now = e instanceof WsError ? e.extra.conflict : undefined;
    if (now) patch(sid, path, () => ({ clash: now }));
    else { console.warn("[code-space] không lưu được tệp", e); say((e as Error).message); }
    return false;
  }
});

/** Người dùng chọn giữa bản của mình và bản trên đĩa. */
export async function settle(sid: number, path: string, mine: boolean, say: Say): Promise<boolean> {
  const now = docOf(sid, path)?.clash;
  if (!now) return true;
  if (!mine) {
    // Bản trên đĩa có thể đã đổi thêm từ lúc báo: lấy bản mới nhất.
    try {
      const r = await readNow(sid, path);
      if (r.gone) dropDoc(sid, path); else patch(sid, path, () => fresh(r));
      return true;
    } catch (e) { console.warn("[code-space] không đọc lại được tệp", e); say((e as Error).message); return false; }
  }
  // Giữ bản của mình: từ giờ bản trên đĩa là mốc, nên lần lưu này đè lên đúng bản người dùng vừa được báo, không đè lên
  // một bản nào mới hơn nữa.
  patch(sid, path, (d) => ({ hash: now.hash, clash: undefined, compare: undefined,
    orig: now.content ?? (d.content ? "" : "\0") }));
  return saveDoc(sid, path, say);
}

/** Đọc lại một tệp từ đĩa: chưa sửa gì thì thay luôn, đang sửa dở mà tệp đã khác thì báo để chọn. */
export const refreshDoc = (sid: number, path: string): Promise<void> => inLane(sid, path, async () => {
  const d = docOf(sid, path);
  if (!d) return;
  try {
    if (isDiff(d)) { const r = await readDiff(sid, path); patch(sid, path, () => r); return; }
    const r = await readNow(sid, path);
    patch(sid, path, (x) => {
      if (r.gone) return { clash: r };
      if (r.hash === x.hash) return { clash: undefined, compare: undefined };
      return dirty(x) && r.content !== x.content ? { clash: r } : fresh(r);
    });
  } catch (e) {
    // Mất mạng hay workspace đang bật: bản đang mở vẫn dùng được, lúc lưu máy chủ kiểm lại lần nữa.
    console.warn("[code-space] chưa đọc lại được tệp đang mở", e);
  }
});
/** Lượt vừa xong hay thẻ vừa hiện lại: đọc lại mọi tệp đang mở của phiên. */
export const refreshDocs = (sid: number) => Promise.all(openOf(sid).docs.map((d) => refreshDoc(sid, d.path)));

export function dropDoc(sid: number, path: string) {
  put(sid, (o) => {
    const docs = o.docs.filter((d) => d.path !== path);
    return { docs, act: o.act === path ? docs[docs.length - 1]?.path ?? null : o.act };
  });
}
/** Đóng một thẻ tệp; còn sửa dở thì hỏi trước. */
export function closeDoc(sid: number, path: string) {
  const d = docOf(sid, path);
  if (d && dirty(d)) { setAct(sid, path); useStore.setState({ ask: { sid, path } }); } else dropDoc(sid, path);
}
export async function answerClose(how: "save" | "drop" | "stay", say: Say) {
  const { ask } = useStore.getState();
  useStore.setState({ ask: null });
  if (!ask || how === "stay") return;
  if (how === "drop" || await saveDoc(ask.sid, ask.path, say)) dropDoc(ask.sid, ask.path);
}
/** Phiên đã bị xóa: bỏ mọi tệp đang mở của nó. */
export const dropDocs = (sid: number) => useStore.setState((s) => {
  const { [keyOf(sid)]: _, ...by } = s.by;
  return { by, ask: s.ask?.sid === sid ? null : s.ask };
});

const inside = (p: string, dir: string) => p === dir || p.startsWith(`${dir}/`);
/** Tệp hay thư mục vừa đổi tên: thẻ đang mở đi theo, phần sửa dở còn nguyên. */
export const movedDocs = (sid: number, from: string, to: string) => put(sid, (o) => {
  const name = (p: string) => {
    const d = p.startsWith(DIFF) ? DIFF : "", at = p.slice(d.length);
    return inside(at, from) ? d + to + at.slice(from.length) : p;
  };
  return { docs: o.docs.map((d) => ({ ...d, path: name(d.path) })), act: o.act && name(o.act) };
});
/** Tệp hay thư mục vừa xóa: đóng thẻ của nó. Phần sửa dở thì giữ, người dùng còn có thể lưu lại thành tệp. */
export const removedDocs = (sid: number, path: string) => put(sid, (o) => {
  const docs = o.docs.filter((d) => dirty(d) || !inside(d.path.replace(DIFF, ""), path))
    .map((d) => (dirty(d) && inside(d.path, path) ? { ...d, clash: GONE } : d));
  return { docs, act: docs.some((d) => d.path === o.act) ? o.act : null };
});

const anyDirty = () => Object.values(useStore.getState().by).some((o) => o.docs.some(dirty));
/** Đóng hay tải lại thẻ trình duyệt khi còn sửa dở: trình duyệt hỏi lại. Trả về hàm gỡ. */
export function guardUnload() {
  const ask = (e: BeforeUnloadEvent) => { if (anyDirty()) e.preventDefault(); };
  addEventListener("beforeunload", ask);
  return () => removeEventListener("beforeunload", ask);
}

/** Dải thẻ: chỉ đổi khi tên thẻ hay thẻ đang chọn đổi, nên gõ trong một tệp không vẽ lại cả khung. */
export function useDocTabs(sid: number | null) {
  const list = useStore(useShallow((s) => (s.by[keyOf(sid)] ?? NONE).docs.map((d) => `${d.path}\n${docTitle(d)}`)));
  const act = useStore((s) => (s.by[keyOf(sid)] ?? NONE).act);
  return { tabs: list.map((x) => ({ path: x.split("\n")[0], title: x.split("\n")[1] })), act };
}
export const useCloseAsk = () => useStore((s) => s.ask);
export const useDoc = (sid: number, path: string | null) =>
  useStore((s) => s.by[keyOf(sid)]?.docs.find((d) => d.path === path) ?? null);
