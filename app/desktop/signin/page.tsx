// Đăng nhập Synchro Desktop qua trình duyệt hệ thống: /desktop/signin?h=… (app mở trang này bằng trình duyệt mặc định).
import { DesktopSignin } from "../../../ui/desktopsignin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Đăng nhập Synchro Desktop", robots: { index: false } };

export default function Page() {
  return <DesktopSignin />;
}
