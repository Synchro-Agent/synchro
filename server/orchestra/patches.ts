// Bản vá của các nhánh Orchestra ở Synchro Code. Thành viên không có công cụ và không chạm workspace: nhánh đổi code
// nộp bản vá (unified diff), trưởng nhóm là người duy nhất áp vào workspace. Trước khi chuyển cho trưởng nhóm, Synchro
// kiểm từng bản vá theo thứ tự kế hoạch bằng git apply --check (không ghi gì, kể cả index): từng bản một trên workspace
// hiện tại, rồi cộng dồn với các bản trước đã khớp, để biết bản nào không khớp tệp và bản nào đụng nhánh trước. Kết
// quả hiện thẳng trên thẻ của nhóm thay vì để trưởng nhóm áp mù rồi hỏng giữa chừng.
import "server-only";

/** ok: bản vá áp được (cộng dồn với các bản trước); with: nhánh trước mà nó đụng; file: tệp có vấn đề. */
export type PatchCheck = { id: string; ok: boolean; with?: string; file?: string };
/** Chạy git apply --check với bản vá ở stdin; ok khi mã thoát 0, err là chữ lỗi của git. */
export type ApplyCheck = (patch: string) => Promise<{ ok: boolean; err: string }>;

const FENCE = /```(?:diff|patch)[^\n]*\n([\s\S]*?)```/g;
// Dòng mở đầu của một bản vá khi model không bọc trong khối ```diff.
const HEAD = /^(?:diff --git |--- (?:a\/|\/dev\/null))/m;

/** Bản vá trong chữ của một nhánh: các khối ```diff, hoặc phần từ dòng diff đầu tiên; không có thì chuỗi rỗng. */
export function patchOf(text: string): string {
  let parts = [...text.matchAll(FENCE)].map((m) => m[1]);
  if (!parts.length) {
    const i = text.search(HEAD);
    if (i >= 0) parts = [text.slice(i)];
  }
  return parts.filter((p) => /^@@ /m.test(p) && /^\+\+\+ /m.test(p)).map((p) => `${p.trimEnd()}\n`).join("");
}

/** Các tệp một bản vá sửa (đường dẫn sau a/ hay b/, bỏ /dev/null). */
export function filesOf(diff: string): string[] {
  const out = new Set<string>();
  for (const m of diff.matchAll(/^(?:---|\+\+\+) (?:[ab]\/)?(\S+)/gm)) if (m[1] !== "/dev/null") out.add(m[1]);
  return [...out];
}

// "error: patch failed: src/a.ts:12" / "error: src/a.ts: does not exist in index" / "error: src/a.ts: already exists".
const errFile = (err: string) => /error: (?:patch failed: )?([^\s:]+)(?::\d+)?:?/.exec(err)?.[1];

/**
 * Kiểm các bản vá theo đúng thứ tự (thứ tự trưởng nhóm sẽ áp). Bản không khớp workspace hiện tại: ok false, không có
 * with. Bản khớp riêng nhưng hỏng khi cộng với các bản trước: ok false, with là nhánh trước sửa cùng tệp. Bản hỏng
 * không được cộng vào phần dồn, để một bản hỏng không kéo các bản sau cùng báo lỗi.
 */
export async function checkPatches(items: { id: string; diff: string }[], apply: ApplyCheck): Promise<PatchCheck[]> {
  const kept: { id: string; diff: string; files: string[] }[] = [];
  const out: PatchCheck[] = [];
  for (const it of items) {
    const files = filesOf(it.diff);
    const alone = await apply(it.diff);
    if (!alone.ok) {
      out.push({ id: it.id, ok: false, file: errFile(alone.err) ?? files[0] });
      continue;
    }
    if (kept.length) {
      const both = await apply([...kept.map((k) => k.diff), it.diff].join(""));
      if (!both.ok) {
        const hit = errFile(both.err);
        const clash = [...kept].reverse().find((k) => k.files.some((f) => f === hit || files.includes(f)));
        out.push({ id: it.id, ok: false, with: clash?.id ?? kept[kept.length - 1].id, file: hit ?? files[0] });
        continue;
      }
    }
    kept.push({ ...it, files });
    out.push({ id: it.id, ok: true });
  }
  return out;
}

/**
 * Sau khi trưởng nhóm làm xong: bản vá nào đã qua bước kiểm mà chưa có trong workspace (trưởng nhóm bỏ sót hay sửa
 * khác đi). back: git apply --check -R với bản vá ở stdin (không ghi gì); áp ngược được nghĩa là thay đổi của bản vá
 * đang nằm trong workspace. Cả bộ áp ngược được thì mọi bản đều đã vào; không thì kiểm từng bản. Lỗi workspace: null
 * (chưa biết, thẻ giữ nguyên).
 */
export async function missingAfter(items: { id: string; diff: string }[], back: (patch: string) => Promise<boolean>) {
  if (!items.length) return [];
  try {
    if (await back(items.map((x) => x.diff).join(""))) return [];
    const out: string[] = [];
    for (const it of items) if (!(await back(it.diff))) out.push(it.id);
    return out;
  } catch (e) {
    console.warn("[orchestra] chưa kiểm lại được bản vá sau khi áp:", (e as Error).message);
    return null;
  }
}
