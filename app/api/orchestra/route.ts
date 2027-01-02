import { current } from "../../../server/authstore";
import { listServerFlows, serverFlowState, serverPart } from "../../../server/orchestra/flows";
import { patchOf } from "../../../server/orchestra/patches";
import { timed } from "../../../server/servertiming";

export const dynamic = "force-dynamic";

// Nhóm Orchestra đang chạy và vừa xong của tài khoản trên mọi đoạn chat, phiên Code, việc Autopilot (ui/orchflows.ts).
// ?chat=<nơi chạy>: bản chụp đủ của nhóm ở đó, cho lượt chờ kết quả (cuộc gọi, Code không workspace) vẽ thẻ khi
// đang chạy.
// ?id=<nhóm>&part=<nhánh>: phần nhánh đó đã nộp, chỉ của chính tài khoản; diff là bản vá nằm trong phần đó.
export const GET = timed(async (req: Request) => {
  const c = current(req);
  if (!c) return Response.json({ error: "Bạn cần đăng nhập." }, { status: 401 });
  const q = new URL(req.url).searchParams, chat = q.get("chat"), id = q.get("id");
  if (id) {
    const text = serverPart(c.user.id, id, q.get("part") ?? "");
    if (text === null) return Response.json({ error: "Synchro không còn giữ kết quả của phần này." }, { status: 404 });
    return Response.json({ text, diff: patchOf(text) });
  }
  if (chat) return Response.json({ state: serverFlowState(c.user.id, chat.slice(0, 80)) });
  return Response.json({ flows: listServerFlows(c.user.id) });
});
