// Danh sách model cho bộ chọn model (dùng chung cho /api/models và lệnh khởi động /api/bootstrap, trang chủ dựng sẵn ở máy chủ).
// Chỉ những model quản trị viên cho hiện ở màn hình chính, kèm quyền của tài khoản.
import "server-only";
import { isAdmin, permsOf, type UserRow } from "./authstore";
import { sharedKeyBlock } from "./auth/sharedkey";
import { ALL, type ModelInfo } from "../shared/catalog";
import { catalog, defaultModel, shownModels } from "./providers";
import { mergedProviders } from "./ai/subs";
import { maxContext, planReplacements, regMark, replacementOf, replacements, withReplacements } from "./modelreg";
import { withCode } from "./codemodels";

export async function modelsFor(user: UserRow) {
  const cat = await catalog();
  // Model quản trị viên chọn cho màn hình chính mà đã cũ hoặc bị hãng gỡ: bản mới nhất cùng dòng giữ chỗ của nó (bộ chọn model không trống dần).
  const main = shownModels();
  // Quy tắc khóa API chung cho tài khoản thường (auth/sharedkey.ts): model bị chặn trên khóa chung không hiện ở bộ chọn (Opus, Fable… khi quản trị viên chỉ cho tới hạng cân bằng).
  const admin = isAdmin(user);
  const providers = cat.map((p) => ({ ...p, models: (main.includes(ALL) ? p.models : p.models.filter((m) => main.includes(m.key))).filter((m) => !sharedKeyBlock(user.id, admin, m.key)) })).filter((p) => p.models.length);
  const perms = permsOf(user);
  // Gộp theo hãng: nhóm Claude / ChatGPT / Gemini hiện model của gói người dùng đã đăng nhập (Cài đặt → Providers), hoặc model của
  // khóa API dùng chung khi chưa đăng nhập gói hay người dùng đã đồng ý dùng API thay gói. Model của gói luôn dùng được với chính họ.
  // Nhãn "Mới" và ngày thấy lần đầu cho cả model của gói. real: model thật mà tên gọi tắt của gói Claude đang chạy
  // (subs.ts), chỉ dùng ở đây để biết nhãn Mới có đúng với gói của người này không.
  const planInfo = ({ real, ...m }: ModelInfo & { real?: string }): ModelInfo => ({ ...m, ...regMark(m.key, real) });
  const grouped = (await mergedProviders(user, providers).catch((e) => {
    console.warn("[models] gộp nhóm gói", (e as Error).message);
    return providers;
  })).map((p) => (p.source === "plan" ? { ...p, models: p.models.map(planInfo) } : p));
  // Cách mỗi nhóm chạy ở Synchro Code theo tài khoản: agent viết code của hãng, hay model thường kèm lý do.
  const coded = await withCode(user, grouped, providers).catch((e) => {
    console.warn("[models] model của Code", (e as Error).message);
    return grouped;
  });
  const room = (m: ModelInfo): ModelInfo => { const ctx = maxContext(m.key); return ctx ? { ...m, ctx } : m; };
  const merged = coded.map((p) => ({ ...p, models: p.models.map(room) }));
  const subKeys = merged.flatMap((p) => p.plan?.models.map((m) => m.key) ?? []);
  // default: chỉ model quản trị viên đặt; không đặt thì người dùng mới bắt đầu ở Tự động (models.ts), không phải model đầu danh sách.
  // Model mặc định đã cũ hoặc bị hãng gỡ: bản thay thế của nó.
  const d0 = defaultModel(), d = d0 && !cat.some((p) => p.models.some((m) => m.key === d0)) ? replacementOf(d0) ?? d0 : d0;
  // sharedApi: máy chủ có model qua khóa API dùng chung (giao diện chỉ nói về khóa dùng chung khi có thật).
  // replaced: model đã ngừng / đã cũ → bản mới nhất cùng dòng; người đã chọn tay model cũ được chuyển sang và báo một lần (models.ts fitModel).
  const shown = new Set(merged.flatMap((p) => p.models.map((m) => m.key)));
  // Gói: theo danh sách của chính người này. Hãng vừa thay gần hết đội hình thì sổ chưa kết luận gì trong nhiều giờ, mà
  // lựa chọn cũ của họ đã không chạy được.
  const own = merged.filter((p) => p.source === "plan" && !p.plan?.blockedUntil && !p.plan?.relogin)
    .map((p) => p.models.map((m) => m.key));
  const replaced = Object.fromEntries(Object.entries({ ...replacements(), ...planReplacements(own) })
    .filter(([k, r]) => shown.has(r.to) && !shown.has(k)));
  return { providers: merged, replaced, sharedApi: providers.length > 0, default: d && cat.some((p) => p.models.some((m) => m.key === d)) && !sharedKeyBlock(user.id, admin, d) ? d : null, allowed: perms.models.includes(ALL) ? perms.models : [...withReplacements(perms.models), ...subKeys], effort: perms.effort ?? {} };
}
export type ModelsPayload = Awaited<ReturnType<typeof modelsFor>>;

/** Người dùng mở trang: khởi động sẵn tiến trình cho câu đầu tiên (không chờ, lỗi cũng không sao). Chạy ở setImmediate, sau khi đã trả lời,
 *  để phần đồng bộ của prewarmChat (dựng hướng dẫn hệ thống, đọc bộ nhớ) không chen vào giữa lúc trang đang chờ. */
export function prewarmLater(user: UserRow) {
  setImmediate(() => { void import("./chatengine").then((m) => m.prewarmChat(user)).catch(() => {}); });
}
