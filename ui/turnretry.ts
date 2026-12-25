import { backOnline, isOff } from "./online";

/** onWait: báo đang chờ mạng. live: lượt còn được theo dõi; người dùng bấm Dừng thì không gửi nữa. */
export type NetWait = { onWait?: () => void; live?: () => boolean };

// Gửi yêu cầu bắt đầu lượt (trình duyệt). Bản đang tắt để nhường bản mới (deploy xanh/lam, server/drain.ts) trả 503 kèm Retry-After:
// chờ đúng chừng đó rồi gửi lại (nginx đã chuyển sang bản mới), người dùng không thấy lỗi. 503 khác (máy bận) không có Retry-After nên trả nguyên.
// Có net: mất mạng thì chờ có mạng lại rồi gửi, tin vừa bấm gửi không thành lỗi "không kết nối được tới model".
export async function postTurn(url: string, init: RequestInit, tries = 4, net?: NetWait): Promise<Response> {
  for (let i = 0; ; i++) {
    if (net && isOff()) await held(net);
    let r: Response;
    try { r = await fetch(url, init); }
    catch (e) {
      // Rớt mạng đúng lúc gửi. Trình duyệt vẫn báo có mạng thì là lỗi khác: để nơi gọi nói.
      if (!net || !isOff() || init.signal?.aborted) throw e;
      continue;
    }
    const after = Number(r.headers.get("retry-after"));
    if (r.status !== 503 || !(after > 0) || i >= tries || init.signal?.aborted) return r;
    await new Promise<void>((ok) => { setTimeout(ok, Math.min(after, 30) * 1000); });
  }
}
async function held(net: NetWait) {
  net.onWait?.();
  if (!await backOnline(undefined, net.live)) throw new DOMException("Đã dừng khi đang chờ mạng", "AbortError");
}
