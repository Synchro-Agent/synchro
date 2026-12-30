// Công cụ preview_* cho model: mở trang web đang chạy trên máy trong khung Xem trước, xem ảnh, đọc lỗi console, bấm và
// gõ thử. Chỉ trang trên chính máy này; trang ngoài người dùng tự mở thì model không đọc và không bấm được. Chữ và ảnh
// của trang có thể chứa nội dung lấy từ mạng, nên luôn bị coi là nội dung bên ngoài.
import path from "node:path";
import type { DeskToolDef } from "../../../shared/desktop/protocol";
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../contracts";
import * as inpage from "./inpage";
import { isSite, SIZES, type Page, type PageSize } from "./pages";
import { isLocal, typedUrl } from "./url";

type Input = Record<string, unknown>;
const str = (v: unknown, n = 1000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
const KEYS = ["Enter", "Tab", "Escape", "Backspace", "Up", "Down", "Left", "Right"];
const SIZE = { type: "string", enum: Object.keys(SIZES),
  description: "Bề rộng trang: phone 390, tablet 768, laptop 1024, desktop 1280, wide 1440, fit theo khung" };
const MORE = {
  elements: { type: "boolean", description: "true: kèm danh sách nút, liên kết, ô nhập và tâm của chúng" },
  text: { type: "boolean", description: "true: kèm chữ trên trang" },
};
const OUT = "Trang đang mở không chạy trên máy này nên chỉ người dùng xem được. Mở trang của dự án bằng preview_open.";

/** Lỗi và cảnh báo trong console của trang, gọn cho model. */
function problems(p: Page) {
  const bad = p.logs.filter((l) => l.level === "error").slice(-15);
  if (!bad.length) return "Console: không có lỗi.";
  return ["Lỗi trong console:", ...bad.map((l) => `- ${l.text.slice(0, 600)}${l.at ? ` (${l.at})` : ""}`)].join("\n");
}
export const listed = (items: inpage.Item[]) => items.map((i) =>
  `- ${i.kind} "${i.name}"${i.value ? ` = ${i.value}` : ""}${i.off ? " (tắt)" : ""} @ ${i.x},${i.y}`).join("\n");

async function report(p: Page, i: Input, say: string): Promise<ToolResult> {
  if (p.dead) return { content: p.error, isError: true };
  if (!p.local()) return { content: `${say} ${p.error || OUT}`, isError: true };
  const s = await p.shot();
  const parts = [`${say} ${p.url()} · "${p.wc.getTitle()}" · ảnh ${s.w}×${s.h}, tọa độ trong ảnh dùng thẳng để bấm.`,
    p.error, problems(p)];
  if (i.elements === true) parts.push("Bấm được:", listed(await p.outline()) || "(không có)");
  if (i.text === true) parts.push("Chữ trên trang:", await p.js(inpage.pageText));
  return { content: parts.filter(Boolean).join("\n"), images: [{ data: s.data, mime: "image/jpeg" }], taint: true };
}

type Spec = { name: string; label: string; description: string; readOnly?: boolean; props: Input; required?: string[];
  title(i: Input, where: string): string;
  run(p: Page, i: Input, ctx: ToolCtx): Promise<ToolResult> };
const SPECS: Spec[] = [
  { name: "preview_open", label: "Mở trang xem trước", required: ["url"],
    props: { url: { type: "string", description: "http://localhost:3000/… hoặc đường dẫn tệp trang/index.html" },
      size: SIZE,
      ...MORE },
    description: "Mở trang web đang chạy trên máy (server dev), hay một tệp HTML, SVG, ảnh, PDF trong thư mục của phiên,"
      + " ở khung Xem trước; trả ảnh trang và lỗi console."
      + " Mở lại đúng địa chỉ để tải lại.",
    title: (_i, where) => `Mở ${where} trong khung Xem trước?`,
    run: async (p, i, ctx) => {
      if (i.size) p.resize(i.size as PageSize);
      await p.load(String(i.url), "model");
      await p.settle(ctx.signal, 800);
      return report(p, i, "Đã mở");
    } },
  { name: "preview_look", label: "Xem trang", readOnly: true, props: { size: SIZE, ...MORE },
    description: "Chụp trang đang mở trong khung Xem trước, kèm lỗi console. Đổi size để kiểm trang ở cỡ điện thoại.",
    title: (_i, where) => `Xem trang ${where}`,
    run: async (p, i, ctx) => {
      if (i.size && i.size !== p.size) {
        p.resize(i.size as PageSize);
        await p.settle(ctx.signal);
      }
      return report(p, i, "Đang xem");
    } },
  { name: "preview_click", label: "Bấm trên trang",
    props: { x: { type: "number", description: "Tọa độ x trong ảnh" }, y: { type: "number" },
      name: { type: "string", description: "Thay cho x, y: chữ trên nút hay liên kết cần bấm (tự cuộn tới)" },
      double: { type: "boolean" }, ...MORE },
    description: "Bấm vào trang đang xem trước rồi trả ảnh sau khi bấm.",
    title: (i, where) => (str(i.name, 60) ? `Bấm "${str(i.name, 60)}" trên ${where}?` : `Bấm trên trang ${where}?`),
    run: async (p, i, ctx) => {
      let at = { x: Number(i.x), y: Number(i.y) };
      const name = str(i.name, 200);
      if (name) {
        const [hit] = await p.outline(name);
        if (!hit) throw new Error(`Không thấy nút hay liên kết "${name}" trên trang.`);
        at = hit;
      }
      if (i.x === undefined && !name) throw new Error("Thiếu tọa độ x, y hoặc name.");
      if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) throw new Error("Tọa độ không hợp lệ.");
      await p.click(at.x, at.y, i.double === true ? 2 : 1);
      await p.settle(ctx.signal);
      return report(p, i, `Đã bấm (${at.x}, ${at.y}).`);
    } },
  { name: "preview_type", label: "Gõ trên trang",
    props: { elements: MORE.elements, text: { type: "string", description: "Chữ cần gõ" },
      clear: { type: "boolean", description: "true: xóa chữ đang có trong ô trước" },
      key: { type: "string", enum: KEYS, description: "Phím bấm sau khi gõ (hoặc chỉ bấm phím)" } },
    description: "Gõ vào ô đang có con trỏ (bấm vào ô trước bằng preview_click). Không gõ được vào ô mật khẩu.",
    title: (_i, where) => `Gõ chữ trên trang ${where}?`,
    run: async (p, i, ctx) => {
      const text = typeof i.text === "string" ? i.text.slice(0, 20_000) : "";
      const key = str(i.key);
      if (!text && !key && i.clear !== true) throw new Error("Thiếu chữ cần gõ hoặc phím cần bấm.");
      if (key && !KEYS.includes(key)) throw new Error(`Không có phím "${key}". Đang có: ${KEYS.join(", ")}`);
      const at = await p.js(inpage.focused);
      if (at === "password") throw new Error("Đây là ô mật khẩu: để người dùng tự nhập trong khung Xem trước.");
      if (text && at === "none") throw new Error("Chưa có ô nào đang được chọn. Bấm vào ô cần gõ trước.");
      await p.type(text, { clear: i.clear === true, key });
      await p.settle(ctx.signal);
      return report(p, { elements: i.elements }, "Đã gõ.");
    } },
  { name: "preview_scroll", label: "Cuộn trang", readOnly: true, required: ["dy"],
    props: { dy: { type: "number", description: "Số điểm cuộn xuống (âm: cuộn lên)" }, ...MORE },
    description: "Cuộn trang đang xem trước rồi trả ảnh.",
    title: (_i, where) => `Cuộn trang ${where}`,
    run: async (p, i, ctx) => {
      const dy = Number(i.dy);
      if (!Number.isFinite(dy)) throw new Error("dy phải là một số.");
      await p.js(inpage.scrollBy, dy);
      await p.settle(ctx.signal, 300);
      return report(p, i, "Đã cuộn.");
    } },
];

export function previewTools(d: { get(chat: string): Page | undefined; open(chat: string): Page;
  show(chat: string): void; folders(chat: string): boolean;
  /** Địa chỉ xem của một tệp trong thư mục đã cấp, null khi không có tệp đó. */
  file(chat: string, path: string): string | null; name(p: Page): string }): LocalTool[] {
  const chatOf = (ctx: ToolCtx) => {
    if (!ctx.env.conv) throw new Error("Lượt này không gắn đoạn chat nào.");
    return ctx.env.conv;
  };
  const now = (ctx: ToolCtx) => {
    const p = d.get(chatOf(ctx));
    if (!p?.url()) throw new Error("Chưa mở trang nào. Dùng preview_open trước.");
    if (!p.local()) throw new Error(OUT);
    return p;
  };
  const goal = (i: Input, ctx: ToolCtx) => {
    const at = str(i.url, 4096) ?? "", file = d.file(chatOf(ctx), at);
    if (file) return { href: file, host: path.basename(at) };
    const u = typedUrl(at);
    if (!u) throw new Error("Địa chỉ không hợp lệ. Ví dụ: http://localhost:3000");
    if (!isLocal(u)) throw new Error("Khung Xem trước chỉ mở trang chạy trên máy này (localhost).");
    return u;
  };
  return SPECS.map((q): LocalTool => {
    const def: DeskToolDef = { name: q.name, label: q.label, description: q.description, readOnly: q.readOnly === true,
      family: "code", input_schema: { type: "object", properties: q.props,
        ...(q.required ? { required: q.required } : {}) } };
    return {
      def,
      available: (conv) => !!conv && d.folders(conv),
      // Cùng lớp với máy giả lập: thử app của chính dự án trong một khung kín, không đụng tới ứng dụng khác của máy.
      classify: async (i, ctx): Promise<PermSpec[]> => {
        if (i.size !== undefined && !(String(i.size) in SIZES)) throw new Error("size không hợp lệ.");
        const page = q.name === "preview_open" ? null : now(ctx);
        const { host } = !page ? goal(i, ctx) : isSite(page.url()) ? { host: path.basename(d.name(page)) }
          : new URL(page.url());
        return [{ cls: "simulator", target: { kind: "url", id: host, label: host }, key: `preview:${host}`,
          title: q.title(i, host), detail: str(i.text, 300) ?? str(i.url, 300) ?? "", session: true, always: true,
          ...(q.readOnly ? { readOnly: true } : {}) }];
      },
      run: async (i, ctx) => {
        if (q.name !== "preview_open") return q.run(now(ctx), i, ctx);
        const to = goal(i, ctx).href, p = d.open(chatOf(ctx));
        d.show(chatOf(ctx));
        return q.run(p, { ...i, url: to }, ctx);
      },
    };
  });
}
