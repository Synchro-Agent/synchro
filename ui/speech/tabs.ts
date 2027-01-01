// Ba trang của Speech và các công cụ xếp theo việc người dùng muốn làm. Một mục là một cặp (công cụ, mục con), nên chỗ
// đã lưu, đường dẫn và bảng lệnh vẫn dùng khóa SpeechTool như trước. Tệp thuần, không React: kiểm thử chạy thẳng được.
import type { Feat, Plan } from "../../shared/types/speech";
import type { MoreTool } from "../../shared/types/speechfollow";
import type { SpeechTool } from "../../shared/speech/data";

export type GroupKey = "say" | "write" | "fix" | "music" | "talk";
export type Tab = {
  /** Khóa riêng của mục, cũng là khóa hướng dẫn nhanh. */
  k: string;
  /** Nhóm ở trang Công cụ; voice: nằm ở trang Giọng, không có hàng ở danh sách. */
  group: GroupKey | "voice"; name: string;
  /** Một câu nói công cụ làm gì, dưới tên ở danh sách. */
  about: string; tool: SpeechTool; sub?: string; icon: string;
  /** Tính năng của gói mà mục cần; trống: luôn có. */
  feat?: Feat[];
  /** Loại sản phẩm công cụ này làm ra (trang Đã tạo). */
  kinds?: string[]; isNew?: boolean;
};
export type Group = { k: GroupKey; name: string };

export const GROUPS: Group[] = [
  { k: "say", name: "Chữ thành tiếng" },
  { k: "write", name: "Tiếng thành chữ" },
  { k: "fix", name: "Sửa bản thu" },
  { k: "music", name: "Nhạc và tiếng động" },
  { k: "talk", name: "Nói chuyện" },
];

export const TABS: Tab[] = [
  { k: "tts", group: "say", name: "Đọc văn bản", about: "Dán chữ vào, nghe bằng giọng bạn chọn", tool: "tts",
    icon: "text-aa", feat: ["tts", "dialogue"], kinds: ["tts", "dialogue"] },
  { k: "podcast", group: "say", name: "Làm podcast", about: "Hai người trò chuyện về bài bạn đưa", tool: "studio",
    sub: "podcast", icon: "microphone", feat: ["podcast"], kinds: ["podcast"] },
  { k: "book", group: "say", name: "Làm sách nói", about: "Đọc trọn một cuốn sách", tool: "studio", sub: "book",
    icon: "book-open", feat: ["book"], kinds: ["book"] },
  { k: "native", group: "say", name: "Trình đọc cho trang web", about: "Thêm nút nghe bài vào web của bạn",
    tool: "native", icon: "browser", feat: ["native"], kinds: ["native"] },
  { k: "dict", group: "say", name: "Dạy cách đọc tên riêng", about: "Tên người, chữ viết tắt, đơn vị", tool: "dict",
    icon: "book-bookmark", feat: ["dict"] },
  { k: "stt", group: "write", name: "Chép lời từ tệp", about: "Âm thanh hoặc video thành chữ", tool: "stt",
    sub: "file", icon: "text-align-left", feat: ["stt"], kinds: ["stt"] },
  { k: "live", group: "write", name: "Chép lời trực tiếp", about: "Nói tới đâu hiện chữ tới đó", tool: "stt",
    sub: "live", icon: "waveform", feat: ["live"], kinds: ["live"] },
  { k: "align", group: "write", name: "Làm phụ đề từ lời có sẵn", about: "Ghép lời của bạn khớp với tiếng",
    tool: "stt", sub: "align", icon: "subtitles", feat: ["align"], kinds: ["align"] },
  { k: "changer", group: "fix", name: "Đổi giọng", about: "Giữ cách nói, thay người nói", tool: "changer",
    icon: "arrows-left-right", feat: ["changer"], kinds: ["changer"] },
  { k: "isolate", group: "fix", name: "Lọc tạp âm", about: "Bỏ tiếng ồn, giữ lại giọng nói", tool: "isolate",
    icon: "funnel-simple", feat: ["isolate"], kinds: ["isolate"] },
  { k: "dub", group: "fix", name: "Lồng tiếng", about: "Cùng video đó, nói thứ tiếng khác", tool: "dub",
    icon: "translate", feat: ["dub"], kinds: ["dub"] },
  { k: "stems", group: "fix", name: "Tách giọng hát và nhạc", about: "Chia bài hát thành từng phần", tool: "music",
    sub: "stems", icon: "vinyl-record", feat: ["music"], kinds: ["stems"] },
  { k: "music", group: "music", name: "Tạo nhạc", about: "Tả bài nhạc bạn muốn nghe", tool: "music", sub: "gen",
    icon: "music-notes", feat: ["music"], kinds: ["music"] },
  { k: "vmusic", group: "music", name: "Làm nhạc cho video", about: "Nhạc đi theo nhịp từng cảnh", tool: "music",
    sub: "video", icon: "film-strip", feat: ["music"] },
  { k: "sfx", group: "music", name: "Tạo tiếng động", about: "Tiếng mưa, tiếng cửa, tiếng còi tàu", tool: "sfx",
    icon: "speaker-simple-high", feat: ["sfx"], kinds: ["sfx"] },
  { k: "agent", group: "talk", name: "Gọi trợ lý giọng nói", about: "Trò chuyện bằng lời như gọi điện",
    tool: "agent", icon: "headset", feat: ["agent"], kinds: ["call"] },
  { k: "mine", group: "voice", name: "Giọng của tôi", about: "", tool: "voices", sub: "mine", icon: "user-sound",
    feat: ["tts"] },
  { k: "lib", group: "voice", name: "Thư viện", about: "", tool: "voices", sub: "lib", icon: "users", feat: ["tts"] },
  { k: "create", group: "voice", name: "Tạo giọng mới", about: "", tool: "create", icon: "user-plus",
    feat: ["design", "ivc", "pvc", "remix"] },
];

/** Hàng của một công cụ dựng từ danh mục. Phần lớn công cụ mới nhận một bản thu nên đứng cuối nhóm Sửa bản thu. */
const moreTab = (m: MoreTool): Tab => ({ k: `more:${m.id}`, group: "fix", name: m.name, about: m.desc ?? "",
  tool: "more", sub: m.id, icon: "sparkle", isNew: m.isNew });

/** Các mục gói hiện có. Chưa đọc được gói (plan null) hay chưa nối: bày đủ, để trang có ngay khi mở. */
export function openTabs(plan: Plan | null, more: MoreTool[] = []): Tab[] {
  const live = plan?.connected ? plan : null;
  const ok = (t: Tab) => !live || !t.feat || t.feat.some((f) => live.features[f]);
  return [...TABS.filter(ok), ...more.map(moreTab)];
}

/**
 * Mục ứng với (công cụ, mục con); mục con lạ thì mục mang tên công cụ, rồi mục đầu của nó. Trang Công cụ và
 * Đã tạo không có mục.
 */
export function tabOf(tabs: Tab[], tool: SpeechTool, sub = ""): Tab | undefined {
  const mine = tabs.filter((t) => t.tool === tool);
  return mine.find((t) => t.sub === sub) ?? mine.find((t) => t.k === tool) ?? mine[0];
}

export type PageKey = "tools" | "made" | "voices";
/** Trang trên hàng đầu mà một công cụ thuộc về. */
export const pageOf = (tool: SpeechTool): PageKey =>
  (tool === "made" ? "made" : tool === "voices" || tool === "create" ? "voices" : "tools");
