import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { countView, publicShare, shareForView } from "../../../server/sharestore";
import { CodeShareView } from "../../../ui/codeshareview";
import { ShareView } from "../../../ui/shareview";

export const dynamic = "force-dynamic";

// Trang công khai của một liên kết chia sẻ: không cần đăng nhập, chỉ đọc. Mọi nội dung lấy từ bản chụp đã lọc (sharesnap.ts).
// noindex + no-referrer: không vào công cụ tìm kiếm, và mã liên kết không lọt sang trang khác qua link trong bài.
type P = { params: Promise<{ token: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const s = publicShare((await params).token);
  return { title: s ? `${s.snap.title} – Synchro` : "Synchro", robots: { index: false, follow: false }, referrer: "no-referrer", openGraph: null, twitter: null };
}
export default async function SharePage({ params }: P) {
  const token = (await params).token, s = await shareForView(token);
  if (!s) notFound();
  countView(token);
  // Bản chia sẻ của Levitate mang đúng phông của Levitate.
  if (s.snap.kind === "code") {
    return (
      <>
        <link rel="stylesheet" href="/code-space/fonts/fonts.css" precedence="default" />
        <CodeShareView snap={s.snap} at={s.at} token={token} />
      </>
    );
  }
  return <ShareView snap={s.snap} at={s.at} token={token} />;
}
