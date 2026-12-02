// Thẻ duyệt chung cho mọi thao tác điều khiển một app (computer, app_ui, apps): mức của app quyết định bị từ chối, được
// duyệt theo phiên / luôn, hay phải hỏi từng lần. Gom về một chỗ để ba công cụ không lệch nhau.
import type { PermSpec } from "../../contracts";
import { perm } from "../common";
import { refusal, type Need, type TierInfo } from "./tiers";

export type ControlTarget = { bundleId?: string | null; name: string; self?: boolean };

export function controlSpec(app: ControlTarget, info: TierInfo, need: Need, detail: string): PermSpec {
  const id = app.bundleId ?? app.name;
  const target = { kind: "app" as const, id, label: app.name };
  const blocked = app.self
    ? "Synchro không click, gõ hay bấm trong cửa sổ của chính mình."
    : (refusal(info, need, app.name) ?? undefined);
  if (info.tier === "code" && !blocked) {
    const note = `${app.name} chạy được lệnh và mã trên máy (nút Run, terminal tích hợp, tập lệnh).`;
    if (need === "rich" || need === "keys") {
      // Gõ, chuột phải, kéo, bấm nút hay menu bằng Trợ năng: đủ để chạy lệnh tùy ý, nên hỏi từng lần như lệnh nguy
      // hiểm, kể cả khi người dùng đã cho phép app này trong phiên.
      const title = `Cho Synchro thao tác trong ${app.name}? Thao tác này có thể chạy lệnh`;
      return perm("exec-danger", target, `exec-danger:app:${id}`, title, `${note}\n\n${detail}`, {
        session: false,
        always: false,
      });
    }
    const title = `Cho Synchro click trong ${app.name}? (ứng dụng này chạy được lệnh)`;
    return perm("app-control", target, `app:${id}`, title, `${note}\n\n${detail}`, { session: true, always: false });
  }
  // App nhạy cảm người dùng đã mở khóa: được duyệt theo phiên, không có "luôn cho phép".
  return perm("app-control", target, `app:${id}`, `Cho Synchro điều khiển ${app.name}?`, detail, {
    session: true,
    always: !info.unblocked,
    blocked,
  });
}
