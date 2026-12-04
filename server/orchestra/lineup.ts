// Model nào được vào nhóm Orchestra ở từng nơi. Một hàm duy nhất cho "đội hình của nơi này" để mọi đường chạy nhóm
// (khung chat, Autopilot, Synchro Code, tự sửa pull request) lấy thành viên cùng một cách.
import "server-only";
import type { UserRow } from "../authstore";
import { usableModels } from "../ai/anymodel";
import { codeModels } from "../codemodels";
import type { OrchSurface } from "../../shared/orchestra";

/**
 * Các model được nhận việc trong nhóm ở nơi này, trong các model tài khoản đang dùng được (bỏ model hết hạn mức, cần
 * đăng nhập lại; không còn model nào dùng được thì danh sách được phép, như bộ chọn model).
 * chat: danh sách nơi gọi đã đọc cho khung chat (tránh đọc lại); không có thì tự đọc.
 * Synchro Code: đội hình code của tài khoản (server/codemodels.ts), không phải đội hình chat. Agent viết code của gói
 * và model riêng cho code của khóa API đứng trước; gói đã biết là không có agent / model nào (Claude Free, lời từ chối
 * đã ghi) thì model thường cùng hãng của khóa API thay chỗ, đúng như Tự động của Code chọn. lead: model của lượt khi
 * người dùng chọn tay (hay model lượt Code đang chạy, đã qua bước kiểm quyền): luôn ở đội hình, vì nó viết câu trả lời
 * cuối dù không phải model viết code. code: đội hình code nơi gọi đã đọc (tên model cho thẻ, kiểm model chọn tay),
 * để mỗi lượt chỉ dựng nhóm model của Code một lần.
 */
export async function lineupFor(
  user: UserRow, surface: OrchSurface, chat?: string[], lead?: string, code?: CodeSet,
): Promise<string[]> {
  if (surface === "code") return codeLineup(user, lead, code);
  return chatLineup(user, chat);
}

export type CodeSet = { allowed: string[]; usable: string[] };

/**
 * Model người dùng chọn tay có dẫn nhóm được không: có trong danh sách của chat hay trong đội hình code. Bộ chọn của
 * Code vẫn liệt kê model thường (khóa API hãng khác cạnh gói) dù đội hình code chỉ gồm model viết code; model đó vẫn
 * dẫn nhóm được vì codeLineup thêm model chọn tay vào đầu đội hình.
 */
export function pickable(model: string, chat: string[], code?: CodeSet | null): boolean {
  const own = code ? (code.usable.length ? code.usable : code.allowed) : [];
  return chat.includes(model) || own.includes(model);
}

async function chatLineup(user: UserRow, chat?: string[]): Promise<string[]> {
  if (chat) return [...chat];
  const all = await usableModels(user);
  return all.usable.length ? [...all.usable] : [...all.allowed];
}

async function codeLineup(user: UserRow, lead?: string, known?: CodeSet): Promise<string[]> {
  // Đọc đội hình code lỗi (danh mục model, khóa API) chỉ làm lượt này không chia nhóm, không làm hỏng cả lượt chat.
  const code = known ?? await codeModels(user).catch((e: Error) => {
    console.warn("[orchestra] chưa đọc được đội hình code:", e.message);
    return null;
  });
  if (!code) return [];
  const list = code.usable.length ? [...code.usable] : [...code.allowed];
  return lead && !list.includes(lead) ? [lead, ...list] : list;
}
