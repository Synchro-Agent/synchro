import { bodyOf, handle, requireUser, sameOrigin } from "../../../server/authstore";
import {
  addMemory, clearMemory, deleteMemory, editMemory, listMemory, memCfg, restoreMemory, setMemCfg,
} from "../../../server/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Bộ nhớ của chính người dùng: xem, thêm (nhập từ trợ lý AI khác), sửa, xóa từng mục (hoàn tác được) / xóa hết, bật tắt
// chủ đề nhạy cảm.
export const GET = handle(async (req) => {
  const { user } = requireUser(req);
  return Response.json({ items: listMemory(user.id), cfg: memCfg(user.id) });
});
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  type Body = { items?: unknown; text?: unknown; restore?: { content?: unknown; createdAt?: unknown; source?: unknown }; cfg?: { sens?: unknown; autoIns?: unknown } };
  const b = (await bodyOf(req)) as Body;
  // gen (học từ đoạn chat) không còn đổi được: luôn bật.
  if (b.cfg) {
    setMemCfg(user.id, {
      ...(typeof b.cfg.sens === "boolean" ? { sens: b.cfg.sens } : {}),
      ...(typeof b.cfg.autoIns === "boolean" ? { autoIns: b.cfg.autoIns } : {}),
    });
  }
  if (typeof b.restore?.content === "string") {
    restoreMemory(user.id, { content: b.restore.content, createdAt: Number(b.restore.createdAt) || 0,
      source: String(b.restore.source) });
  }
  // Nhập: mỗi dòng là một mục, bỏ dấu danh sách ở đầu dòng. Dấu phải có khoảng trắng theo sau: "18 tuổi",
  // "2007 là…", "3.5 triệu" là nội dung, cắt số đi thì điều được nhớ thành sai. Dòng không có chữ hay số nào
  // ("---") thì bỏ. Mục tự thêm (items) giữ như đã gõ.
  const bare = (x: string) => x.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/, "");
  const raw: unknown[] = Array.isArray(b.items) ? b.items : typeof b.text === "string"
    ? b.text.split(/\n+/).map(bare).filter((x) => /[\p{L}\p{N}]/u.test(x)) : [];
  const items = raw.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean)
    .slice(0, 200);
  const added = items.length ? addMemory(user.id, items, typeof b.text === "string" ? "import" : "manual") : [];
  return Response.json({ items: listMemory(user.id), cfg: memCfg(user.id), added: added.length });
});
export const PATCH = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  const b = (await bodyOf(req)) as { id?: unknown; content?: unknown };
  const why = editMemory(user.id, String(b.id ?? ""), typeof b.content === "string" ? b.content : "");
  if (why) return Response.json({ error: why }, { status: 400 });
  return Response.json({ items: listMemory(user.id), cfg: memCfg(user.id) });
});
export const DELETE = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  const id = new URL(req.url).searchParams.get("id");
  if (id) deleteMemory(user.id, id); else clearMemory(user.id);
  return Response.json({ items: listMemory(user.id), cfg: memCfg(user.id) });
});
