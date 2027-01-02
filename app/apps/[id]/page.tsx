import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { countOpen, filesBase, siteById, siteFor } from "../../../server/appfiles";
import { current } from "../../../server/authstore";
import { AppRunner } from "../../../ui/appsui";
import { SitePage } from "../../../ui/sitepage";

export const dynamic = "force-dynamic";

// Trang chạy một ứng dụng nội bộ (artifact đã xuất bản): toàn màn hình, có kho dữ liệu và gọi được AI theo quyền người
// dùng. Trang đưa lên web từ Levitate (nhiều tệp) thì mở trong khung riêng, người có đường dẫn không cần tài khoản.
type P = { params: Promise<{ id: string }> };
const viewer = async () => current(new Request("http://synchro.local/", { headers: await headers() }))?.user.id ?? null;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const s = siteFor((await params).id, await viewer());
  if (!s || s === "in") return {};
  return { title: s.title, description: null, robots: { index: false, follow: false }, referrer: "no-referrer",
    openGraph: null, twitter: null };
}
export default async function AppPage({ params }: P) {
  const { id } = await params;
  if (!siteById(id)) return <AppRunner id={id} />;
  const uid = await viewer(), s = siteFor(id, uid);
  // Cần tài khoản mà chưa đăng nhập: AppRunner đưa qua màn đăng nhập rồi quay lại đây.
  if (s === "in") return <AppRunner id={id} />;
  if (!s) notFound();
  const mine = s.owner === uid;
  if (!mine) countOpen(id);
  return <SitePage id={id} title={s.title} src={`${filesBase(s, s.rev)}/${encodeURI(s.entry!)}`} mine={mine} />;
}
