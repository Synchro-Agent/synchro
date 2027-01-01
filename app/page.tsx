// Trang chủ (server component, blueprint A3): đọc cookie phiên synchro_session, dựng sẵn gói khởi động (tài khoản, danh sách model, khả năng,
// studio, số mục Autopilot) ở máy chủ rồi truyền vào <Home boot>. Trang không còn hai tầng chờ (auth/me rồi bảy lệnh
// song song) trước khi dùng được.
// Thân trang (client component) nằm ở ui/home.tsx.
import { cookies, headers } from "next/headers";
import { COOKIE } from "../server/authstore";
import { bootFor, type BootData } from "../server/bootdata";
import { PAINT_ID, paintData } from "../shared/accountprefs";
import Home from "../ui/home";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Page() {
  const jar = await cookies();
  const sid = jar.get(COOKIE)?.value;
  let boot: BootData | null = null;
  // Không cookie: màn đăng nhập, Home tự hỏi /api/auth/me như trước (không dựng gì ở máy chủ). Lỗi dựng gói: Home cũng tự hỏi lại, không sập trang.
  if (sid) {
    // fast: không chờ việc chậm (model của gói qua CLI, hỏi mạng, dựng lại thư viện skill); phần chưa kịp là null, trình duyệt tự hỏi.
    // user-agent: gói khởi động phân biệt trang web với Synchro Desktop (server/surface.ts).
    const ua = (await headers()).get("user-agent") ?? "";
    const req = new Request("http://synchro.local/", { headers: { cookie: `${COOKIE}=${sid}`, "user-agent": ua } });
    try { boot = await bootFor(req, { fast: true }); } catch (e) { console.error("[page boot]", e); }
  }
  // Màu và ngôn ngữ của tài khoản, <head> đọc ngay khi thẻ này tới nơi (shared/accountprefs.ts).
  return <>
    <script id={PAINT_ID} type="application/json" dangerouslySetInnerHTML={{ __html: paintData(boot?.prefs) }} />
    <Home boot={boot} />
  </>;
}
