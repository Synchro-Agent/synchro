import { handle, requireUser, sameOrigin } from "../../../server/authstore";
import { addMemory, clearMemory, deleteMemory, listMemory, memCfg, setMemCfg } from "../../../server/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Bộ nhớ của chính người dùng: xem, thêm (nhập từ trợ lý AI khác), xóa từng mục / xóa hết, bật tắt tự rút và chủ đề nhạy cảm.
export const GET = handle(async (req) => {
  const { user } = requireUser(req);
  return Response.json({ items: listMemory(user.id), cfg: memCfg(user.id) });
});
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  type Body = { items?: unknown; text?: unknown; cfg?: { sens?: unknown; autoIns?: unknown } };
  const b = (await req.json().catch(() => ({}))) as Body;
  // gen (học từ đoạn chat) không còn đổi được: luôn bật.
  if (b.cfg) {
    setMemCfg(user.id, {
      ...(typeof b.cfg.sens === "boolean" ? { sens: b.cfg.sens } : {}),
      ...(typeof b.cfg.autoIns === "boolean" ? { autoIns: b.cfg.autoIns } : {}),
    });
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
export const DELETE = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  const id = new URL(req.url).searchParams.get("id");
  if (id) deleteMemory(user.id, id); else clearMemory(user.id);
  return Response.json({ items: listMemory(user.id), cfg: memCfg(user.id) });
});
