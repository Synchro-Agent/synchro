// Việc chuẩn bị của một lượt chat (bộ skill, bộ nhớ, máy Mac, thiết kế): mỗi việc bắt đầu sớm nhất có thể, chạy cùng
// lúc với việc khác, và chỉ chạy một lần cho cả lượt dù lượt phải thử lại hay đổi model. Khóa là đối tượng scope, mỗi
// tin nhắn của người dùng một đối tượng (deskSeen trong routing.ts cũng vậy): không lượt nào thấy phần của lượt khác.
import "server-only";

type Step = { key: string; from: number; to: number; p: Promise<unknown> };
const turns = new WeakMap<object, Map<string, Step>>();

/** Kết quả của bước name, chạy f nếu lượt này chưa chạy bước đó với đúng key. key: mọi thứ làm kết quả khác đi. */
export function once<T>(scope: object, name: string, key: unknown, f: () => Promise<T>): Promise<T> {
  const all = turns.get(scope) ?? new Map<string, Step>();
  turns.set(scope, all);
  const k = JSON.stringify(key), had = all.get(name);
  if (had?.key === k) return had.p as Promise<T>;
  const s: Step = { key: k, from: Date.now(), to: 0, p: f().finally(() => { s.to = Date.now(); }) };
  all.set(name, s);
  // Bước chạy trước lúc cần nên lỗi có thể tới khi chưa ai đợi: lỗi vẫn báo ở chỗ đợi, còn lần thử sau thì chạy lại.
  s.p.catch(() => { if (all.get(name) === s) all.delete(name); });
  return s.p as Promise<T>;
}
/** Các bước khác bước name mà lượt này còn đang chờ; không còn bước nào thì null. */
export function others(scope: object, name: string): Promise<unknown> | null {
  const left = [...(turns.get(scope) ?? [])].filter(([n, s]) => n !== name && !s.to).map(([, s]) => s.p);
  return left.length ? Promise.allSettled(left) : null;
}
/** Quên vài bước: công cụ của lần thử trước có thể đã đổi thứ các bước đó đọc. */
export function redo(scope: object, ...names: string[]) {
  for (const n of names) turns.get(scope)?.delete(n);
}
/** Dòng [timing]: mỗi bước mất bao lâu, và phần chuẩn bị nói chung chiếm bao lâu của lượt (các bước chồng lên nhau). */
export function prepLine(scope: object): string {
  const all = [...(turns.get(scope) ?? [])].filter(([, s]) => s.to);
  if (!all.length) return "";
  const total = Math.max(...all.map(([, s]) => s.to)) - Math.min(...all.map(([, s]) => s.from));
  return `[timing] chat prep=${total}ms ${all.map(([n, s]) => `${n}=${s.to - s.from}ms`).join(" ")}`;
}
