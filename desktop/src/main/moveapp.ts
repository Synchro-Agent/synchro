// Người tải dmg hay bấm đúp app ngay trong cửa sổ dmg. App chạy từ đó (hoặc từ bản chép tạm mà macOS dựng cho app chưa
// được kéo đi) nằm trên ổ chỉ đọc: không tự cập nhật được, và đẩy dmg ra là app mất. Đề nghị chuyển vào Applications
// một lần lúc mở; từ chối thì app vẫn chạy.
import { app, dialog } from "electron";
import { t } from "../i18n";

export const onDiskImage = (exe: string): boolean =>
  exe.startsWith("/Volumes/") || exe.includes("/AppTranslocation/");

/** true: đang chuyển và app sẽ tự mở lại từ Applications, phiên này không cần làm gì thêm. */
export async function offerMove(): Promise<boolean> {
  if (!app.isPackaged || !onDiskImage(process.execPath)) return false;
  const { response } = await dialog.showMessageBox({
    message: t("Chuyển Synchro vào Applications?"),
    detail: t("Synchro đang chạy từ tệp tải về. Ở trong Applications, app mới tự cập nhật được."),
    buttons: [t("Chuyển vào Applications"), t("Để sau")],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return false;
  try {
    // Bản cũ đang nằm đó thì thay (Electron đưa nó vào Thùng rác); bản cũ đang chạy thì mở bản đang chạy lên.
    return app.moveToApplicationsFolder({ conflictHandler: (kind) => kind === "exists" });
  } catch (e) {
    console.error("[moveapp] không chuyển được vào Applications:", e);
    await dialog.showMessageBox({
      type: "warning",
      message: t("Chưa chuyển được Synchro"),
      detail: t("Hãy kéo Synchro vào thư mục Applications trong Finder rồi mở lại."),
    });
    return false;
  }
}
