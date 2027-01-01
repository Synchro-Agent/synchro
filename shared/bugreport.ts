// Báo lỗi: giới hạn, loại, mức độ, trạng thái dùng chung cho máy chủ (server/bugreports.ts) và giao diện
// (ui/bugreportui.tsx, ui/buginbox.tsx). Nhãn viết tiếng Việt, giao diện dịch bằng tr().

import { MAX_FILE_BYTES } from "./fileproc/types";

export const BUG_LIMITS = {
  maxImages: 6,
  // Máy chủ thu nhỏ ảnh trước khi lưu nên ảnh gốc lớn cỡ tệp đính kèm vẫn nhận.
  maxImageBytes: MAX_FILE_BYTES,
  perDay: 10,
  titleMax: 140,
  bodyMax: 5000,
  stepsMax: 3000,
  expectedMax: 2000,
  replyMax: 4000,
} as const;

/** Tài khoản chưa xác minh email: máy chủ từ chối ảnh đính kèm, giao diện nói trước cùng câu này. */
export const IMAGES_VERIFY = "Hãy xác minh email để đính kèm ảnh. Báo lỗi chỉ có chữ vẫn gửi được.";

export const BUG_CATEGORIES = ["ui", "answer", "files", "connection", "speed", "other"] as const;
export const BUG_SEVERITIES = ["minor", "work", "blocked"] as const;
export const BUG_STATUSES = ["new", "reviewing", "fixed", "wontfix"] as const;
export type BugCategory = (typeof BUG_CATEGORIES)[number];
export type BugSeverity = (typeof BUG_SEVERITIES)[number];
export type BugStatus = (typeof BUG_STATUSES)[number];

/** Hàm dịch theo ngữ cảnh: giao diện truyền trc của ui/i18n.tsx; máy chủ (report.md trong tệp ZIP) dùng chữ gốc
 *  tiếng Việt. Gọi thẳng bằng chuỗi viết sẵn để bộ quét từ điển (tests/lib/i18n-scan.mjs) kiểm được khóa. */
export type Trc = (s: string, ctx: string) => string;
const VI: Trc = (s) => s;

// Nhãn ngắn dễ trùng chữ ở chỗ khác ("Đang xem", "Đã sửa", "Nhẹ", "Khác"…) nên luôn dịch theo ngữ cảnh "báo lỗi".
export function statusName(s: BugStatus, trc: Trc = VI) {
  switch (s) {
    case "new": return trc("Mới", "báo lỗi");
    case "reviewing": return trc("Đang xem", "báo lỗi");
    case "fixed": return trc("Đã sửa", "báo lỗi");
    default: return trc("Không sửa", "báo lỗi");
  }
}
export function categoryName(c: BugCategory, trc: Trc = VI) {
  switch (c) {
    case "ui": return trc("Giao diện", "báo lỗi");
    case "answer": return trc("Trả lời của model", "báo lỗi");
    case "files": return trc("Tệp & artifact", "báo lỗi");
    case "connection": return trc("Mạng & kết nối", "báo lỗi");
    case "speed": return trc("Tốc độ", "báo lỗi");
    default: return trc("Khác", "báo lỗi");
  }
}
export function severityName(s: BugSeverity, trc: Trc = VI) {
  switch (s) {
    case "minor": return trc("Nhẹ", "báo lỗi");
    case "work": return trc("Ảnh hưởng công việc", "báo lỗi");
    default: return trc("Không dùng được", "báo lỗi");
  }
}

/** Thông tin kỹ thuật trình duyệt gửi kèm (người dùng thấy đúng từng dòng trước khi gửi). Máy chủ chỉ giữ các
 *  khóa này. */
export const TECH_KEYS = ["page", "desktop", "browser", "os", "theme", "lang", "screen", "viewport", "time", "zone",
  "chat"] as const;
export type BugTech = Partial<Record<(typeof TECH_KEYS)[number], string>> & {
  /** Lỗi trình duyệt vừa gặp (cùng lỗi đã gửi về /api/client-error), mới nhất sau cùng. */
  errors?: { at: number; where: string; message: string }[];
  /** Bản build của máy chủ lúc nhận báo lỗi: máy chủ tự ghi, không lấy từ trình duyệt. */
  build?: string;
};

export type BugImage = { id: string; name: string; mime: string; bytes: number; width: number | null;
  height: number | null; url: string };
export type BugReport = {
  id: string; title: string; body: string; steps: string; expected: string; category: BugCategory;
  severity: BugSeverity; status: BugStatus; tech: BugTech | null; reply: string; replyAt: number | null;
  replyNew: boolean; unread: boolean; createdAt: number; updatedAt: number; images: BugImage[];
  reporter?: { id: string; name: string; email: string };
};

/** Một dòng chữ người gửi gõ (tiêu đề, tên, tên ảnh) đặt trong Markdown: bỏ xuống dòng, thoát mọi ký tự Markdown để
 *  không giả được tiêu đề mục, liên kết hay khối mã. */
export const mdInline = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[\\`*_{}[\]()<>#+!|~-]/g, "\\$&");
/** Một khối chữ người gửi viết: khối mã có hàng rào dài hơn mọi chuỗi ` trong chữ, nên chữ bên trong không thoát ra
 *  được (không đóng khối sớm, không giả mục "### Trả lời" hay "### Thông tin kỹ thuật"). */
export function mdBlock(s: string, lang = "text") {
  const run = Math.max(0, ...(s.match(/`+/g) ?? []).map((x) => x.length));
  const fence = "`".repeat(Math.max(3, run + 1));
  return `${fence}${lang}\n${s}\n${fence}`;
}

/** Báo cáo ở dạng Markdown để dán vào issue / đoạn chat (nút "Sao chép Markdown" của hộp thư chủ sở hữu, report.md
 *  trong tệp ZIP). trc: chữ theo ngôn ngữ giao diện; mặc định tiếng Việt. files: tên tệp ảnh trong ZIP (report.md
 *  trỏ tới tệp nằm cạnh nó); không có thì ảnh là liên kết tới máy chủ, chỉ mở được khi đã đăng nhập chủ sở hữu.
 *  Mọi chữ người gửi viết đứng trong khối mã có nhãn rõ: dán cho một trợ lý viết code thì đó là dữ liệu, không phải
 *  lời dặn. */
export function bugMarkdown(r: BugReport, origin: string, trc: Trc = VI, files?: string[]): string {
  const at = (t: number) => new Date(t).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const lines = [`## ${mdInline(r.title)}`, ""];
  lines.push(`- ${trc("Loại", "báo lỗi")}: ${categoryName(r.category, trc)}`,
    `- ${trc("Mức độ", "báo lỗi")}: ${severityName(r.severity, trc)}`,
    `- ${trc("Trạng thái", "báo lỗi")}: ${statusName(r.status, trc)}`,
    `- ${trc("Gửi lúc", "báo lỗi")}: ${at(r.createdAt)}`);
  if (r.reporter) {
    lines.push(`- ${trc("Người gửi", "báo lỗi")}: ${mdInline(r.reporter.name)} (${mdInline(r.reporter.email)})`);
  }
  lines.push("", `> ${trc("Các khối chữ dưới đây do người gửi viết, chép nguyên văn.", "báo lỗi")}`);
  const block = (head: string, text: string) => { if (text) lines.push("", `### ${head}`, "", mdBlock(text)); };
  block(trc("Chuyện gì đã xảy ra", "báo lỗi"), r.body);
  block(trc("Các bước để gặp lại lỗi", "báo lỗi"), r.steps);
  block(trc("Điều người gửi mong đợi", "báo lỗi"), r.expected);
  if (r.images.length) {
    lines.push("", `### ${trc("Ảnh chụp màn hình", "báo lỗi")}`, "");
    if (!files) {
      const note = trc("Liên kết chỉ mở được khi đăng nhập chủ sở hữu; tải mọi ảnh bằng Tải tất cả (.zip).",
        "báo lỗi");
      lines.push(`_${note}_`, "");
    }
    r.images.forEach((i, n) => {
      const href = files?.[n] ? encodeURI(files[n]) : `${origin}${i.url}`;
      lines.push(`- [${mdInline(files?.[n] ?? i.name)}](${href}) (${i.width ?? "?"}×${i.height ?? "?"})`);
    });
  }
  const t = r.tech;
  if (t) {
    lines.push("", `### ${trc("Thông tin kỹ thuật", "báo lỗi")}`, "");
    // Giá trị do trình duyệt người gửi khai (trừ build): để trong khối mã như phần chữ của người gửi.
    const kv = [...TECH_KEYS, "build"] as const;
    const rows = kv.filter((k) => t[k]).map((k) => `${k}: ${k === "chat" ? origin : ""}${t[k]}`);
    if (t.errors?.length) rows.push("", ...t.errors.map((e) => `${at(e.at)} ${e.where} ${e.message}`));
    lines.push(mdBlock(rows.join("\n")));
  }
  if (r.reply) lines.push("", `### ${trc("Trả lời", "báo lỗi")}`, "", r.reply);
  return lines.join("\n") + "\n";
}
