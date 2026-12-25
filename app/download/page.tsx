import type { Metadata } from "next";
import { desktopRelease } from "../../server/releases";
import { DownloadView } from "../../ui/download/view";

// Bản đang phát hành đọc từ đĩa ở mỗi lần mở trang: phát hành bản mới không phải dựng lại web.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Tải ứng dụng – Synchro", description: "Synchro cho macOS, Windows, iPhone và Android." };

export default function Download() {
  return <DownloadView mac={desktopRelease()} />;
}
