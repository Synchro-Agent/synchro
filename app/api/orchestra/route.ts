import { current } from "../../../server/authstore";
import { listServerFlows, serverFlowState } from "../../../server/orchestra/flows";
import { timed } from "../../../server/servertiming";

export const dynamic = "force-dynamic";

// Nhóm Orchestra đang chạy và vừa xong của tài khoản trên mọi đoạn chat, phiên Code, việc Autopilot (ui/orchflows.ts).
// ?chat=<nơi chạy>: bản chụp đủ của nhóm ở đó, cho lượt chờ kết quả (cuộc gọi, Code không workspace) vẽ thẻ khi
// đang chạy.
export const GET = timed(async (req: Request) => {
  const c = current(req);
  if (!c) return Response.json({ error: "Bạn cần đăng nhập." }, { status: 401 });
  const chat = new URL(req.url).searchParams.get("chat");
  if (chat) return Response.json({ state: serverFlowState(c.user.id, chat.slice(0, 80)) });
  return Response.json({ flows: listServerFlows(c.user.id) });
});
