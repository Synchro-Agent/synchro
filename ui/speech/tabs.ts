// Sáu việc của Speech và các công cụ của từng việc. Một tab là một cặp (công cụ, mục con), nên chỗ đã lưu, đường dẫn
// và bảng lệnh vẫn dùng khóa SpeechTool như trước. Tệp thuần, không React: kiểm thử chạy thẳng được.
import type { Feat, Plan } from "../../shared/types/speech";
import type { MoreTool } from "../../shared/types/speechfollow";
import type { SpeechTool } from "../../shared/speech/data";

export type JobKey = "read" | "write" | "edit" | "make" | "talk" | "voice";
export type Tab = {
  /** Khóa riêng của tab, cũng là khóa hướng dẫn nhanh. */
  k: string; job: JobKey; name: string; tool: SpeechTool; sub?: string; icon: string;
  /** Tính năng của gói mà tab cần; trống: luôn có. */
  feat?: Feat[];
  /** Loại sản phẩm tab này làm ra (lịch sử). */
  kinds?: string[]; isNew?: boolean;
};
export type Job = { k: JobKey; name: string; icon: string };

export const JOBS: Job[] = [
  { k: "read", name: "Đọc", icon: "text-aa" },
  { k: "write", name: "Chép lời", icon: "text-align-left" },
  { k: "edit", name: "Chỉnh tiếng", icon: "waveform" },
  { k: "make", name: "Sáng tác", icon: "music-notes" },
  { k: "talk", name: "Trò chuyện", icon: "headset" },
  { k: "voice", name: "Giọng", icon: "users" },
];

export const TABS: Tab[] = [
  { k: "tts", job: "read", name: "Văn bản", tool: "tts", icon: "text-aa", feat: ["tts", "dialogue"],
    kinds: ["tts", "dialogue"] },
  { k: "podcast", job: "read", name: "Podcast", tool: "studio", sub: "podcast", icon: "microphone", feat: ["podcast"],
    kinds: ["podcast"] },
  { k: "book", job: "read", name: "Sách nói", tool: "studio", sub: "book", icon: "book-open", feat: ["book"],
    kinds: ["book"] },
  { k: "native", job: "read", name: "Nhúng web", tool: "native", icon: "browser", feat: ["native"],
    kinds: ["native"] },
  { k: "stt", job: "write", name: "Từ tệp", tool: "stt", sub: "file", icon: "text-align-left", feat: ["stt"],
    kinds: ["stt"] },
  { k: "live", job: "write", name: "Trực tiếp", tool: "stt", sub: "live", icon: "microphone", feat: ["live"],
    kinds: ["live"] },
  { k: "align", job: "write", name: "Khớp lời", tool: "stt", sub: "align", icon: "subtitles", feat: ["align"],
    kinds: ["align"] },
  { k: "changer", job: "edit", name: "Đổi giọng", tool: "changer", icon: "arrows-left-right", feat: ["changer"],
    kinds: ["changer"] },
  { k: "isolate", job: "edit", name: "Lọc tạp âm", tool: "isolate", icon: "funnel-simple", feat: ["isolate"],
    kinds: ["isolate"] },
  { k: "dub", job: "edit", name: "Lồng tiếng", tool: "dub", icon: "translate", feat: ["dub"], kinds: ["dub"] },
  { k: "stems", job: "edit", name: "Tách nhạc", tool: "music", sub: "stems", icon: "vinyl-record", feat: ["music"],
    kinds: ["stems"] },
  { k: "music", job: "make", name: "Nhạc", tool: "music", sub: "gen", icon: "music-notes", feat: ["music"],
    kinds: ["music"] },
  { k: "sfx", job: "make", name: "Tiếng động", tool: "sfx", icon: "speaker-simple-high", feat: ["sfx"],
    kinds: ["sfx"] },
  { k: "vmusic", job: "make", name: "Nhạc cho video", tool: "music", sub: "video", icon: "film-strip",
    feat: ["music"] },
  { k: "agent", job: "talk", name: "Trợ lý giọng nói", tool: "agent", icon: "headset", feat: ["agent"],
    kinds: ["call"] },
  { k: "mine", job: "voice", name: "Của tôi", tool: "voices", sub: "mine", icon: "user-sound", feat: ["tts"] },
  { k: "lib", job: "voice", name: "Thư viện", tool: "voices", sub: "lib", icon: "users", feat: ["tts"] },
  { k: "create", job: "voice", name: "Tạo giọng", tool: "create", icon: "user-plus",
    feat: ["design", "ivc", "pvc", "remix"] },
  { k: "dict", job: "voice", name: "Từ điển", tool: "dict", icon: "book-bookmark", feat: ["dict"] },
];

/** Tab của một công cụ dựng từ danh mục. Chưa biết nó hợp việc nào nên đứng ở Chỉnh tiếng. */
const moreTab = (m: MoreTool): Tab =>
  ({ k: `more:${m.id}`, job: "edit", name: m.name, tool: "more", sub: m.id, icon: "sparkle", isNew: m.isNew });

/** Các tab gói hiện có. Chưa đọc được gói (plan null) hay chưa nối: bày đủ, để trang có ngay khi mở. */
export function openTabs(plan: Plan | null, more: MoreTool[] = []): Tab[] {
  const live = plan?.connected ? plan : null;
  const ok = (t: Tab) => !live || !t.feat || t.feat.some((f) => live.features[f]);
  return [...TABS.filter(ok), ...more.map(moreTab)];
}

/** Tab ứng với (công cụ, mục con); mục con lạ thì tab đầu của công cụ đó. Trang chính cũ là Đọc, Văn bản. */
export function tabOf(tabs: Tab[], tool: SpeechTool, sub = ""): Tab | undefined {
  const mine = tabs.filter((t) => t.tool === (tool === "home" ? "tts" : tool));
  return mine.find((t) => t.sub === sub) ?? mine[0];
}

/** Tối đa năm tên thành hàng; nhiều hơn thì bốn tên và "Thêm". Tab đang mở luôn đứng trong hàng. */
export function split(tabs: Tab[], open: string, phone: boolean): { head: Tab[]; rest: Tab[] } {
  const max = phone ? 9 : tabs.length > 5 ? 4 : 5;
  if (tabs.length <= max) return { head: tabs, rest: [] };
  const i = tabs.findIndex((t) => t.k === open);
  const head = i < max ? tabs.slice(0, max) : [...tabs.slice(0, max - 1), tabs[i]];
  return { head, rest: tabs.filter((t) => !head.includes(t)) };
}
