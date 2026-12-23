// SPDX-License-Identifier: GPL-3.0-only
// Mã hội thoại của Levitate theo dạng mà Obsidian Prism đọc ở chủ nhà gốc. Prism nhận ra một hội thoại (thanh bên,
// khung hội thoại, kho trạng thái, Home Studio, bản ghi mức dùng) bằng mã GUID 8-4-4-4-12 (GUID_RE của upstream) và bỏ
// qua mọi mã khác. Phiên Levitate có mã số (mốc tạo phiên, mili giây), nên chủ nhà đưa cho Prism một GUID suy ra đúng
// một-một từ mã số đó: 12 chữ số hex cuối là mã phiên, nhóm thứ tư mang số agent con (0: chính phiên). Máy chủ và
// trang cùng dùng tệp này nên hai phía luôn khớp.
const PREFIX = "1e5a7e00-0000-4000-";
const RE = /^1e5a7e00-0000-4000-8([0-9a-f]{3})-([0-9a-f]{12})$/i;
/** Số agent con lớn nhất mang được trong nhóm thứ tư (3 chữ số hex, 0 là chính phiên). */
export const MAX_SUB = 0xfff;

/** GUID của phiên sid (sub = 0) hay của agent con thứ sub của phiên. */
export function cascadeOf(sid: number, sub = 0): string {
  if (!Number.isSafeInteger(sid) || sid < 0 || sid > 0xffffffffffff) throw new Error(`mã phiên không hợp lệ: ${sid}`);
  if (!Number.isInteger(sub) || sub < 0 || sub > MAX_SUB) throw new Error(`số agent con không hợp lệ: ${sub}`);
  return `${PREFIX}8${sub.toString(16).padStart(3, "0")}-${sid.toString(16).padStart(12, "0")}`;
}

/** Phiên và số agent con của một GUID do cascadeOf tạo; null với mọi chuỗi khác. */
export function sidOfCascade(id: string): { sid: number; sub: number } | null {
  const m = RE.exec(String(id ?? "").trim());
  return m ? { sid: parseInt(m[2], 16), sub: parseInt(m[1], 16) } : null;
}
