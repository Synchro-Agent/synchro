// Speech → ElevenLabs đổi gì: quản trị viên xem những gì Synchro vừa đọc được từ ElevenLabs, bật công cụ mới, ghim
// model mặc định, chặn model. Mọi việc trả lại trạng thái mới (SpeechAdmin); kiểm tra ngay trả thêm changed.
import { AuthError, audit, bodyOf, clientIp, handle, requireAdmin, sameOrigin } from "../../../../server/authstore";
import { hasKey, plan } from "../../../../server/speechapi";
import { adminView, blockModel, check, markSeen, pinDefault, setTool } from "../../../../server/speechfollow";
import { voices } from "../../../../server/speechvoices";
import { TOOL_KEYS } from "../../../../shared/speech/follow/tools";
import type { ToolKey } from "../../../../shared/types/speechfollow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req) => { requireAdmin(req); return Response.json(adminView()); });

const STATES = ["admin", "open", "off"] as const;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const need = (ok: boolean, error: string) => { if (!ok) throw new AuthError(error, 400); };
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireAdmin(req), b = (await bodyOf(req)) as Record<string, unknown>;
  const log = (detail: string) => audit("admin_speech_follow", { actor: user, ip: clientIp(req),
    detail: detail.slice(0, 200) });
  if (b.action === "seen") markSeen();
  else if (b.action === "check") {
    // Người bấm muốn đọc thật: chỉ bỏ qua khi vừa đọc xong vài giây trước (bấm đúp), không đợi đủ một phút như lịch.
    const { changed } = await check(["fast", "slow"], 5_000);
    // Gói và giọng của tài khoản đọc luôn: "kiểm tra ngay" là mọi thứ. Hỏng thì các nguồn ở trên vẫn đã đọc xong.
    if (hasKey()) {
      await plan({ fresh: true }).then(() => voices({ fresh: true }))
        .catch((e: Error) => console.warn("[speech] kiểm tra ngay, chưa đọc được gói hay giọng:", e.message));
    }
    log("check");
    return Response.json({ ...adminView(), changed });
  } else if (b.action === "tool") {
    const id = text(b.id, 100), state = STATES.find((s) => s === b.state);
    need(!!state, "Chọn mở cho quản trị, mở cho mọi người, hoặc tắt.");
    const words = (k: "name" | "desc") => (typeof b[k] === "string" ? b[k] : undefined);
    need(setTool(id, state!, words("name"), words("desc")), "Công cụ này không bật được: Synchro chỉ liệt kê nó.");
    log(`tool ${id} ${state}`);
  } else if (b.action === "default") {
    const tool = TOOL_KEYS.find((k) => k === b.tool) as ToolKey | undefined, id = b.id === null ? null : text(b.id, 80);
    need(!!tool && id !== "" && pinDefault(tool, id), "Model này không dùng làm mặc định được với gói hiện tại.");
    log(`default ${tool} ${id ?? "auto"}`);
  } else if (b.action === "block") {
    const model = text(b.model, 80);
    need(typeof b.on === "boolean" && blockModel(model, b.on), "Không có model này.");
    log(`block ${model} ${b.on ? "on" : "off"}`);
  } else need(false, "Không có thao tác này.");
  return Response.json(adminView());
});
