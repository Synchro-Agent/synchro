// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần thuần (không React) của ô soạn tin Levitate: lời dặn model cho một lượt, @ nhắc đến, dán nhiều dòng, hàng chờ
// tin nhắn gửi trong lúc agent đang làm, làm gọn và xuất phiên. Tách riêng để kiểm thử không cần trình duyệt, và để
// lượt có workspace lẫn lượt không có workspace dặn model y như khung Code cũ.
import { MODE_SYS, PRESETS, guessMode } from "../codeconst";
import { analyzePaste, SLASH, type Pill } from "../devtools";
import { STYLE_SYS, type CodeStyle } from "../../shared/codestyle";
import type { ConnRow } from "./powers/catalog";
import type { Pick } from "./powers/picks";
import type { ProjRef } from "./powers/projects";

/** Phần đính kèm bằng chữ: đoạn dán dài, log lỗi, trích dẫn code (kèm số dòng). */
export type Att = { k?: "paste" | "error" | "quote"; name: string; text: string; pills?: Pill[] };
/** Tệp / thư mục gửi kèm (tên thẻ trong ui/filestate.ts; máy chủ chép nguyên vào workspace .synchro/uploads). */
export type Sent = { name: string; folder?: boolean; count?: number; id?: string };
/** Tệp / tài liệu làm ngữ cảnh của phiên: bật tắt, ghim, xóa ở bảng ngữ cảnh. */
export type Ctx = { id: number; name: string; text: string; size: number; kind: "file" | "doc"; pinned?: boolean;
  off?: boolean };
export type Rules = { preset: string; custom: string };
export const RULES0: Rules = { preset: "none", custom: "" };
/** Tin nhắn gửi trong lúc agent đang làm: steer = đang ghép vào lượt, later = gửi thành lượt mới khi lượt xong. */
export type Queued = { id: number; text: string; mode: "steer" | "later"; hid?: string; atts?: Att[]; files?: Sent[];
  strict?: boolean; picks?: Pick[] };

/** Cửa sổ ngữ cảnh khi chưa biết model nào sẽ trả lời (Tự động, model của gói), tính bằng token. */
export const MAX_TOK = 128_000;
export const RULES_SYS = [
  "Mọi code block PHẢI có dòng đầu tiên là `// filepath: đường/dẫn/tệp.ext` (dùng `# filepath:` cho Python/shell).",
  "Khi chỉ sửa một phần tệp có sẵn, được phép dùng `// ... existing code ...` cho phần không đổi.",
  "Nếu viết thuật toán, cuối câu trả lời thêm một dòng ẩn: "
    + "<!-- meta:{\"time\":\"O(n)\",\"space\":\"O(1)\",\"canOptimize\":false} -->",
  "Các giá trị dạng <REDACTED_KEY_N> là bí mật đã được che; giữ nguyên chúng trong code, không đoán giá trị.",
].join("\n");
export const STRICT_SYS = "CHỈ trả về code block, không giải thích, không lời dẫn.";
export const SECRET_NOTE = "Các giá trị dạng <REDACTED_KEY_N> là bí mật đã được che; giữ nguyên, không đoán giá trị.";
const NO_WS = "Bạn là Levitate, trợ lý lập trình. Lượt này không có workspace: bạn không đọc hay sửa được tệp nào "
  + "của người dùng, đừng nói như đã làm.";

/** Luật dự án đang áp dụng (bộ có sẵn, luật tự viết, hay không có luật). */
export const ruleText = (r: Rules) => (r.preset === "custom" ? r.custom.trim()
  : PRESETS.find((p) => p.k === r.preset)?.rule ?? "");
export const ruleLabel = (r: Rules) => (r.preset === "custom" ? "Luật tùy chỉnh" : r.preset === "none"
  ? "Không có luật" : PRESETS.find((p) => p.k === r.preset)?.label ?? "");
/** Lời dặn riêng của lệnh / ở đầu tin (/review, /test…). */
export const slashSys = (text: string) => {
  const t = text.trimStart();
  return SLASH.find((x) => t === x.cmd || t.startsWith(x.cmd + " "))?.sys;
};

export type SysIn = {
  mode: string; text: string; atts?: Att[]; style: CodeStyle; strict?: boolean; rule?: string;
  ctx?: CtxFile[]; noWs?: boolean; snips?: { file: string; name: string; code: string }[];
  /** Chỗ dành cho tệp ngữ cảnh, tính bằng chữ (ctxRoom). */
  room?: number;
};
type CtxFile = { name: string; text: string };
export type Fitted = CtxFile & { /** Số dòng gửi đi và số dòng của cả tệp, khi tệp bị cắt. */ cut?: [number, number] };
// Trung bình 3 chữ một token: tiếng Việt và mã nguồn đều tốn hơn tiếng Anh, ước lượng thiếu thì hãng từ chối cả lượt.
const CHARS_PER_TOK = 3, ROOM_MIN = 12_000, ROOM_MAX = 450_000, REPLY_TOK = 16_000;
/** Chỗ còn lại cho tệp ngữ cảnh sau hội thoại, lời nhắc hệ thống và phần để model viết câu trả lời. */
export const ctxRoom = (max: number, used: number) =>
  Math.max(ROOM_MIN, Math.min(ROOM_MAX, (max - used - REPLY_TOK) * CHARS_PER_TOK));
/** Chia chỗ cho các tệp: tệp ngắn gửi nguyên, phần còn lại chia đều cho tệp dài và cắt ở cuối dòng. */
export function fitFiles(files: CtxFile[], room: number): Fitted[] {
  let left = room, n = files.length;
  const give = new Map<CtxFile, number>();
  for (const f of [...files].sort((a, b) => a.text.length - b.text.length)) {
    const mine = Math.min(f.text.length, Math.floor(left / n--));
    give.set(f, mine); left -= mine;
  }
  return files.map((f) => {
    const mine = give.get(f)!;
    if (mine >= f.text.length) return { name: f.name, text: f.text };
    const end = f.text.lastIndexOf("\n", mine);
    const text = f.text.slice(0, end > 0 ? end : mine);
    return { name: f.name, text, cut: [text.split("\n").length, f.text.split("\n").length] };
  });
}
const fileBlock = (f: Fitted) => `--- ${f.name} ---\n${f.text}`
  + (f.cut ? `\n[Đã cắt vì hết chỗ: chỉ có dòng 1-${f.cut[0]} trên ${f.cut[1]}. Cần phần sau thì nói với người dùng.]`
    : "");
/** Lời dặn hệ thống của một lượt. noWs: lượt trả lời không có workspace (thêm quy tắc code block và @Codebase). */
export function systemFor(o: SysIn): string {
  const live = o.ctx ?? [];
  return [
    o.noWs && NO_WS,
    MODE_SYS[o.mode] ?? MODE_SYS.auto,
    o.mode === "auto" && `Gợi ý giai đoạn mở đầu cho yêu cầu này: ${guessMode(o.text, o.atts)} (tự đổi nếu thấy cần).`,
    STYLE_SYS[o.style],
    o.noWs && RULES_SYS,
    o.strict && STRICT_SYS,
    slashSys(o.text),
    o.snips?.length && "Đoạn code liên quan (@Codebase):\n"
      + o.snips.map((x) => `--- ${x.file} · ${x.name} ---\n${x.code}`).join("\n"),
    o.rule && `Luật dự án: ${o.rule}`,
    !o.noWs && SECRET_NOTE,
    live.length && (o.noWs ? "Tệp ngữ cảnh:\n" : "Tệp người dùng đính kèm làm ngữ cảnh (không nằm trong workspace):\n")
      + fitFiles(live, o.room ?? ctxRoom(MAX_TOK, 0)).map(fileBlock).join("\n"),
  ].filter(Boolean).join("\n\n");
}

/** Nội dung tin của người dùng gửi cho model: chữ, phần ẩn (lời nhờ của nút), các đính kèm bằng chữ. */
export const userContent = (n: { user: string; hid?: string; atts: Att[] }) =>
  n.user + (n.hid ? "\n\n" + n.hid : "") + n.atts.map((a) => `\n\n[${a.name}]\n${a.text}`).join("");
/** Tệp đã gửi kèm ở lượt trước đã nằm trong workspace: chỉ nhắc đường dẫn. */
export const sentNote = (files?: Sent[]) => (files?.length ? "\n\n[Đã gửi kèm, nằm trong workspace: "
  + files.map((f) => `.synchro/uploads/${f.name}${f.folder ? "/" : ""}`).join(", ") + "]" : "");

// ------------------------------------------------------------------------------------------------- @ nhắc đến
export type Mention = { q: string; start: number };
/** Đang gõ một @ nhắc đến ở vị trí con trỏ: phần đã gõ sau @ và vị trí của @. */
export function mentionAt(text: string, caret: number): Mention | null {
  // Tên ghi chú, dự án và tệp có thể là tiếng Việt: nhận mọi chữ cái, kể cả dấu ghép rời.
  const m = text.slice(0, caret).match(/(^|\s)@([\p{L}\p{M}\p{N}_.#\-/]*)$/u);
  return m ? { q: m[2], start: caret - m[2].length - 1 } : null;
}
// Tên hàm trong tệp: function / def / func, hay const / let gán một hàm.
const FN_RE = /(?:function\s+|def\s+|func\s+)(\w+)|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\(/g;
export type MentionItem = { g: "Codebase" | "File" | "Folder" | "Hàm" | "Docs" | "Connector" | "Brain" | "Dự án";
  label: string; ins: string; ctxId?: number;
  /** Chọn thành chip gửi kèm tin (powers/pickmenus.ts), không chèn chữ. login: connector đang mất kết nối. */
  pick?: Pick; project?: ProjRef; login?: ConnRow };
/** Gợi ý cho @: tệp trong ngữ cảnh, thư mục của chúng, hàm trong tệp, cả codebase, tài liệu từ liên kết. */
export function mentionItems(q0: string, ctx: Ctx[]): MentionItem[] {
  const q = q0.toLowerCase();
  const items: MentionItem[] = [];
  const files = ctx.filter((c) => c.kind === "file");
  const short = (n: string) => n.split("/").pop() ?? n;
  for (const c of files.filter((x) => x.name.toLowerCase().includes(q)).slice(0, 6)) {
    items.push({ g: "File", label: c.name, ins: short(c.name), ctxId: c.id });
  }
  if (q) {
    let n = 0;
    for (const c of files) {
      for (const m of c.text.matchAll(FN_RE)) {
        const fn = m[1] || m[2];
        if (n < 5 && (fn + short(c.name)).toLowerCase().includes(q)) {
          items.push({ g: "Hàm", label: `${fn}()  ·  ${short(c.name)}`, ins: `${short(c.name)}#${fn}`, ctxId: c.id });
          n++;
        }
      }
    }
  }
  const dirOf = (n: string) => n.split("/").slice(0, -1).join("/");
  const dirs = [...new Set(files.filter((c) => c.name.includes("/")).map((c) => dirOf(c.name)))];
  for (const f of dirs.filter((d) => d.toLowerCase().includes(q)).slice(0, 4)) {
    items.push({ g: "Folder", label: f + "/", ins: f + "/" });
  }
  if (files.length && (!q || "codebase".startsWith(q))) {
    items.push({ g: "Codebase", label: "Codebase — tự chọn đoạn liên quan", ins: "codebase" });
  }
  if (!q || "docs".startsWith(q)) items.push({ g: "Docs", label: "Dán link tài liệu…", ins: "" });
  return items;
}
/** Chèn @ nhắc đến thay cho phần đang gõ: chữ mới và vị trí con trỏ sau chỗ chèn. */
export function insertMention(text: string, m: Mention, caret: number, ins: string) {
  const next = text.slice(0, m.start) + "@" + ins + " " + text.slice(caret);
  return { text: next, caret: m.start + ins.length + 2 };
}
/** pick: kỹ năng, chọn thành chip gửi kèm tin; lib: cả một thư viện kỹ năng. */
export type SlashItem = { cmd: string; desc: string; pick?: Pick; lib?: boolean };
// Lệnh của chính agent, gửi nguyên văn, không kèm lời dặn nào (slashSys không có). Chủ nhà gốc cũng có mục /compact
// trong bảng lệnh: "Thu gọn ngay" của context-guard (Prism) chọn đúng mục này rồi mới gửi.
const AGENT_CMDS: SlashItem[] = [{ cmd: "/compact", desc: "Nén ngữ cảnh của hội thoại" }];
/** Lệnh / gợi ý khi ô soạn chỉ có một từ bắt đầu bằng /. */
export const slashItems = (text: string): SlashItem[] => (/^\/[a-z]*$/.test(text)
  ? [...SLASH, ...AGENT_CMDS].filter((x) => x.cmd.startsWith(text)) : []);
/** Tên ngắn của tài liệu thêm từ liên kết. */
export function docName(url: string) {
  const u = url.trim();
  try {
    const x = new URL(/^https?:/.test(u) ? u : "https://" + u);
    return x.hostname + (x.pathname !== "/" ? x.pathname : "");
  } catch (e) {
    // Không phải địa chỉ hợp lệ: giữ nguyên chữ người dùng dán làm tên.
    void e;
    return u;
  }
}

// ------------------------------------------------------------------------------------------------- dán
/** Đoạn dán dài hơn 15 dòng thành thẻ gọn kèm gợi ý hành động; ngắn hơn thì để nguyên trong ô soạn. */
export function pasteAtt(text: string): Att | null {
  const lines = text.split("\n").length;
  if (lines <= 15) return null;
  const info = analyzePaste(text);
  return { k: info.type === "Stack trace" ? "error" : "paste", name: `${info.type} | Đã dán: ${lines} dòng`, text,
    pills: info.pills };
}
export const errorAtt = (text: string): Att => ({
  k: "error", name: `Stack trace | Đã dán: ${text.trim().split("\n").length} dòng`, text,
});
/** Tên tệp cho ảnh dán từ bộ nhớ tạm (trình duyệt đặt mọi ảnh là image.png). */
export function pastedName(name: string, type: string, now = new Date()) {
  if (name && name !== "image.png") return name;
  const ext = (type.split("/")[1] || "png").replace("jpeg", "jpg");
  return `anh-dan-${now.toTimeString().slice(0, 8).replace(/:/g, "")}.${ext}`;
}

// ------------------------------------------------------------------------------------------------- hàng chờ
/** Máy chủ báo một tin nhắn thêm đã vào lượt (bước "Bạn nhắn thêm"): bỏ đúng một tin steer cùng chữ khỏi hàng chờ. */
export function steerDelivered(q: Queued[], text: string): Queued[] {
  const k = q.findIndex((x) => x.mode === "steer" && x.text === text);
  return k < 0 ? q : q.filter((_, j) => j !== k);
}
/** Lượt xong: tin steer chưa kịp vào lượt và tin máy chủ trả lại (left) thành tin gửi sau, không mất tin nào. */
export function afterDone(q: Queued[], left: string[], now = Date.now()): Queued[] {
  const moved = q.map((x) => (x.mode === "steer" ? { ...x, mode: "later" as const } : x));
  const extra = left.filter((t) => !q.some((x) => x.text === t))
    .map((t, k) => ({ id: now + k, text: t, mode: "later" as const }));
  return [...moved, ...extra];
}
/** Máy chủ không nhận tin nhắn thêm (lượt vừa xong, mất mạng): tin thành gửi sau, không bao giờ thành lệnh dừng. */
export const steerRefused = (q: Queued[], id: number): Queued[] =>
  q.map((x) => (x.id === id ? { ...x, mode: "later" as const } : x));
export const nextLater = (q: Queued[]) => q.find((x) => x.mode === "later");

// ------------------------------------------------------------------------------------------------- phiên
type Turn = { user: string; ai: string };
/** Số lượt gần nhất vẫn gửi nguyên văn sau khi làm gọn: việc đang làm dở nằm ở đó. */
export const KEEP_TURNS = 2;
/**
 * Các lượt gửi cho model. Làm gọn phiên không xóa gì trong luồng: nó thêm một lượt mang bản tóm tắt (sum), và từ đó
 * model nhận bản tóm tắt cùng vài lượt ngay trước nó thay cho cả đoạn đầu.
 */
export function histOf<T extends { ai: string; sum?: boolean }>(path: T[]): T[] {
  let i = path.length - 1;
  while (i >= 0 && !(path[i].sum && path[i].ai)) i--;
  const turns = (a: T[]) => a.filter((n) => !n.sum);
  return i < 0 ? turns(path) : [path[i], ...turns(path.slice(0, i)).slice(-KEEP_TURNS), ...turns(path.slice(i + 1))];
}
/** Phần sẽ được tóm tắt khi làm gọn lúc này; rỗng khi phiên còn quá ngắn. */
export function toSummarize<T extends { ai: string; sum?: boolean }>(path: T[]): T[] {
  const old = histOf(path).slice(0, -KEEP_TURNS);
  return old.some((n) => !n.sum) ? old : [];
}
export const SUMMARY_SYS = [
  "Bạn viết bản tóm tắt một phiên lập trình để chính bạn đọc rồi làm tiếp: phần hội thoại này sẽ không còn được gửi.",
  "Giữ: yêu cầu và ý thích người dùng đã nói, quyết định đã chốt và vì sao, tệp đã tạo hay sửa (đường dẫn, sửa gì),",
  "lệnh quan trọng và kết quả, lỗi còn lại, việc chưa xong. Giữ nguyên tên, số, đường dẫn, các giá trị <REDACTED_KEY_N>.",
  "Không thêm điều không có trong hội thoại. Viết gạch đầu dòng, tối đa 600 từ, bằng ngôn ngữ của người dùng.",
].join(" ");
/** Hội thoại dạng chữ cho lượt tóm tắt: lượt dài bị bớt phần giữa, vì yêu cầu ở đầu và kết luận ở cuối. */
export function transcript(turns: Turn[], room = 240_000) {
  const each = Math.max(2000, Math.floor(room / Math.max(1, turns.length) / 2));
  const mid = (t: string) => (t.length <= each ? t : `${t.slice(0, each / 2)}\n[…]\n${t.slice(-each / 2)}`);
  return turns.map((n) => `Người dùng:\n${mid(n.user)}\n\nLevitate:\n${mid(n.ai)}`).join("\n\n----\n\n");
}
/** Cuộc trò chuyện dạng Markdown để tải về. */
export const exportText = (path: Turn[], name: string, show: (t: string) => string = (t) => t) =>
  path.map((n) => `## Bạn\n\n${show(n.user)}\n\n## ${name}\n\n${show(n.ai)}\n`).join("\n");
/** Code block cuối cùng trong luồng (⌘⇧C). */
export function lastCode(path: Turn[]) {
  for (let i = path.length - 1; i >= 0; i--) {
    const b = [...path[i].ai.matchAll(/```\w*\n([\s\S]*?)```/g)];
    if (b.length) return b[b.length - 1][1].replace(/\n$/, "");
  }
  return "";
}

/** Phần ngữ cảnh đã dùng theo từng nhóm (token), để bảng ngữ cảnh vẽ thanh và chú thích. */
export function ctxUse(o: { hist: number; files: number; sys: number; draft: number }, max = MAX_TOK) {
  const total = o.hist + o.files + o.sys + o.draft;
  return { ...o, total, max, free: Math.max(0, max - total), pct: Math.min(100, (total / max) * 100) };
}
export const fmtK = (n: number) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k"
  : String(n));

// ------------------------------------------------------------------------------------------------- luồng
const PHASE_RE = /<!--\s*mode:\s*(plan|code|debug)\s*-->/g;
/** Các giai đoạn model đã đi qua trong câu trả lời (chế độ Tự động), theo thứ tự, bỏ trùng liền kề. */
export const phasesOf = (text: string) => [...text.matchAll(PHASE_RE)].map((m) => m[1])
  .filter((x, i, a) => x !== a[i - 1]);
/** Code block đã đóng trong một câu trả lời (ngôn ngữ, nội dung), để so Diff với lượt trước. */
export const blocksOf = (t: string) => Array.from(t.matchAll(/```(\w*)\n([\s\S]*?)```/g))
  .map((m) => ({ lang: m[1], code: m[2].replace(/\n$/, "") }));
/** Trích một đoạn đang bôi chọn trong code block thành đính kèm có số dòng (dòng tính trong cả khối). */
export function quoteAtt(full: string, text: string): Att {
  const at = full.indexOf(text);
  const a = at >= 0 ? full.slice(0, at).split("\n").length : 1;
  const lines = text.split("\n");
  const b = a + lines.length - 1;
  return { k: "quote", name: `Trích dẫn: dòng ${a === b ? a : `${a}-${b}`}`,
    text: lines.map((l, i) => `${a + i}: ${l}`).join("\n") };
}
/** Lời nhờ đi kèm đoạn trích: giải thích, hay báo lỗi dòng đó. */
export const QUOTE_ASK = {
  explain: "Giải thích đoạn này giúp tôi", bug: "Dòng này bị lỗi, hãy tìm nguyên nhân và sửa: ",
};
/** Inline Edit: tin gửi đi (câu nhờ đã dịch theo ngôn ngữ giao diện, vì nó hiện trong bong bóng của người dùng), đoạn
 *  trích và lời dặn trả về code block có đường dẫn để so Diff. */
export const inlineEdit = (ask: string, text: string) => ({
  text: ask,
  atts: [{ k: "quote" as const, name: "Trích dẫn: Inline Edit", text }],
  hid: "Trả về kết quả dạng một code block có dòng `// filepath:` để so sánh Diff.",
});
/** Thời gian làm của một lượt: "12s", "3m 05s". */
export const fmtDur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};
/** Số lượt hiện một lần trong luồng dài; "Xem tin cũ hơn" mở thêm từng chừng ấy. */
export const PAGE_TURNS = 60;
