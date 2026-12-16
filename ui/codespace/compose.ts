// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần thuần (không React) của ô soạn tin Levitate: lời dặn model cho một lượt, @ nhắc đến, dán nhiều dòng, hàng chờ
// tin nhắn gửi trong lúc agent đang làm, làm gọn và xuất phiên. Tách riêng để kiểm thử không cần trình duyệt, và để
// lượt có workspace lẫn lượt không có workspace dặn model y như khung Code cũ.
import { MODE_SYS, PRESETS, guessMode } from "../codeconst";
import { analyzePaste, SLASH, type Pill } from "../devtools";
import { STYLE_SYS, type CodeStyle } from "../../shared/codestyle";

/** Phần đính kèm bằng chữ: đoạn dán dài, log lỗi, trích dẫn code (kèm số dòng). */
export type Att = { k?: "paste" | "error" | "quote"; name: string; text: string; pills?: Pill[] };
/** Tệp / thư mục gửi kèm (tên thẻ trong ui/filestate.ts; máy chủ chép nguyên vào workspace .synchro/uploads). */
export type Sent = { name: string; folder?: boolean; count?: number; id?: string };
/** Tệp / tài liệu làm ngữ cảnh của phiên: bật tắt, ghim, xóa ở bảng ngữ cảnh. */
export type Ctx = { id: number; name: string; text: string; size: number; kind: "file" | "doc"; pinned?: boolean;
  off?: boolean };
export type Rules = { preset: string; custom: string };
/** Tin nhắn gửi trong lúc agent đang làm: steer = đang ghép vào lượt, later = gửi thành lượt mới khi lượt xong. */
export type Queued = { id: number; text: string; mode: "steer" | "later"; hid?: string; atts?: Att[]; files?: Sent[];
  strict?: boolean };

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
const NO_WS = "Bạn là Synchro Code, trợ lý lập trình. Lượt này không có workspace: bạn không đọc hay sửa được tệp nào "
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
  ctx?: { name: string; text: string }[]; noWs?: boolean; snips?: { file: string; name: string; code: string }[];
};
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
      + live.map((c) => `--- ${c.name} ---\n${c.text.slice(0, 6000)}`).join("\n"),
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
  const m = text.slice(0, caret).match(/(^|\s)@([\w.#\-/]*)$/);
  return m ? { q: m[2], start: caret - m[2].length - 1 } : null;
}
// Tên hàm trong tệp: function / def / func, hay const / let gán một hàm.
const FN_RE = /(?:function\s+|def\s+|func\s+)(\w+)|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\(/g;
export type MentionItem = { g: "Codebase" | "File" | "Folder" | "Hàm" | "Docs"; label: string; ins: string;
  ctxId?: number };
/** Gợi ý cho @: tệp trong ngữ cảnh, thư mục của chúng, hàm trong tệp, cả codebase, tài liệu từ liên kết. */
export function mentionItems(q0: string, ctx: Ctx[]): MentionItem[] {
  const q = q0.toLowerCase();
  const items: MentionItem[] = [];
  const files = ctx.filter((c) => c.kind === "file");
  const short = (n: string) => n.split("/").pop() ?? n;
  for (const c of files.filter((x) => x.name.toLowerCase().includes(q)).slice(0, 6)) {
    items.push({ g: "File", label: c.name, ins: short(c.name), ctxId: c.id });
  }
  const dirOf = (n: string) => n.split("/").slice(0, -1).join("/");
  const dirs = [...new Set(files.filter((c) => c.name.includes("/")).map((c) => dirOf(c.name)))];
  for (const f of dirs.filter((d) => d.toLowerCase().includes(q)).slice(0, 4)) {
    items.push({ g: "Folder", label: f + "/", ins: f + "/" });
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
export type SlashItem = { cmd: string; desc: string };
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
/** Làm gọn phiên: một lượt tóm tắt các yêu cầu trước và tệp trong ngữ cảnh, thay cho cả luồng. */
export function summaryText(path: Turn[], ctx: { name: string }[], show: (t: string) => string = (t) => t) {
  return "**Tóm tắt phiên trước (đã làm gọn):**\n"
    + path.map((n) => "- " + show(n.user).replace(/\s+/g, " ").slice(0, 90)).join("\n")
    + (ctx.length ? `\n\nTệp trong ngữ cảnh: ${ctx.map((c) => c.name.split("/").pop()).join(", ")}` : "");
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
export function ctxUse(o: { hist: number; files: number; sys: number; draft: number }) {
  const total = o.hist + o.files + o.sys + o.draft;
  return { ...o, total, free: Math.max(0, MAX_TOK - total), pct: Math.min(100, (total / MAX_TOK) * 100) };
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
