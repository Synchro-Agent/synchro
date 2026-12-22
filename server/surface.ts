// Yêu cầu này đến từ web hay từ Synchro Desktop. App desktop nạp đúng trang web nên không phân biệt được qua địa chỉ:
// xem cách đăng nhập của phiên (phiên tạo qua app), hoặc đuôi SynchroDesktop/<bản> mà app đã gắn sẵn vào User-Agent
// (desktop/src/main/webguard.ts) khi người dùng đăng nhập ngay trong cửa sổ app. Giả User-Agent chỉ đổi được nhãn.
import "server-only";
import type { Surface } from "../shared/surface";

const DESKTOP_UA = /\bSynchroDesktop\//;
export const surfaceOf = (req: Request, session?: { method?: string | null } | null): Surface =>
  session?.method === "desktop" || DESKTOP_UA.test(req.headers.get("user-agent") ?? "") ? "desktop" : "web";
