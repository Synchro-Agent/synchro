// SPDX-License-Identifier: GPL-3.0-only
// Không gian lập trình riêng Levitate (/code): server component đọc cookie phiên, dựng gói khởi động như trang chủ rồi
// giao cho ui/codespace/space.tsx. Chưa đăng nhập, hay tài khoản không được dùng Code, thì về trang chủ (màn đăng nhập
// ở đó).
// Obsidian Prism (vendor/obsidian-prism) chạy ở máy chủ và được giao vào tab qua ui/codespace/prismhost.ts, không vào
// gói JS của trang chủ.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE } from "../../server/authstore";
import { bootFor, type BootData } from "../../server/bootdata";
import { PAINT_ID, paintData } from "../../shared/accountprefs";
import "../../ui/styles/toprow.css";
import CodeSpace from "../../ui/codespace/space";
import { CODE_SPACE_NAME } from "../../ui/codespace/brand";
import { HOST_THEME_BOOT } from "../../ui/codespace/hostthemeboot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: CODE_SPACE_NAME };

export default async function Page() {
  const sid = (await cookies()).get(COOKIE)?.value;
  let boot: BootData | null = null;
  if (sid) {
    const req = new Request("http://synchro.local/code", { headers: { cookie: `${COOKIE}=${sid}` } });
    try { boot = await bootFor(req, { fast: true }); }
    catch (e) { console.error("[code boot]", e); }
  }
  // Có tài khoản mà chưa được dùng Code: trang chủ đọc địa chỉ này rồi nói lý do.
  if (boot?.user && boot.user.perms.features.code === false) redirect("/#v=code");
  if (!boot?.user) redirect("/");
  return <>
    {/* Màu và ngôn ngữ của tài khoản, vừa đổi ở máy khác thì có ngay từ lần vẽ đầu. */}
    <script id={PAINT_ID} type="application/json" dangerouslySetInnerHTML={{ __html: paintData(boot.prefs) }} />
    {/* Màu sáng / tối đúng ngay lần vẽ đầu (ui/codespace/hostthemeboot.ts). */}
    <script dangerouslySetInnerHTML={{ __html: HOST_THEME_BOOT }} />
    {/* Phông chữ của Levitate (Google Sans Flex như trang chat, bản mà Prism cũng gọi tên) tải trước, để chữ
        không nhảy khi phông về. */}
    {["GoogleSansFlex-latin.woff2", "GoogleSansFlex-vietnamese.woff2"].map((f) => <link key={f} rel="preload" as="font"
      type="font/woff2" crossOrigin="" href={`/code-space/fonts/${f}`} />)}
    {/* Chữ và cỡ icon riêng của Levitate: thắng CSS của trang chat, thua khung và Prism ở hai dòng dưới. */}
    <link rel="stylesheet" href="/code-space/adapter/type.css" precedence="default" />
    {/* Bố cục khung (của Synchro) nạp trước style.css của Prism, để màu và chữ của Prism thắng ở chỗ trùng. */}
    <link rel="stylesheet" href="/code-space/adapter/structure.css" precedence="default" />
    {/* Mỗi mảng của Levitate một tệp, sau khung và trước Prism. */}
    {["frame", "powers", "machine", "studio", "solid", "ship"].map((f) => <link key={f} rel="stylesheet"
      href={`/code-space/adapter/${f}.css`} precedence="default" />)}
    {/* Phông chữ là phần chủ nhà cấp cho Prism: style.css của Prism chỉ gọi tên họ phông, nên thiếu tệp thì thẻ Cài
        đặt, Dock… rơi về phông hệ thống. Bản tự lưu trữ, không gọi máy chủ phông ngoài. */}
    <link rel="stylesheet" href="/code-space/fonts/fonts.css" precedence="default" />
    <CodeSpace boot={boot} />
  </>;
}
