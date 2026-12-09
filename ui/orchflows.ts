// Danh sách nhóm Orchestra đang chạy và vừa xong trên mọi đoạn chat, phiên Code, Autopilot của tài khoản: dữ liệu cho
// một mục "danh sách việc" trên thanh công cụ sau này (thanh đó không thuộc tệp này). Hai nguồn: bản chụp các màn hình
// đang mở ghi ngay (noteFlow, không chờ mạng), và danh sách của máy chủ (/api/orchestra) gồm cả nhóm của việc Autopilot
// chạy nền hay phiên Code không mở ở đâu. Máy chủ chỉ được hỏi khi có nơi đang dùng danh sách (useOrchFlows). Không
// nhập nhãn hay giao diện nào để nơi ghi chỉ kéo vài trăm byte; khung chat nạp tệp này lười, khi có nhóm đầu tiên.
import { useSyncExternalStore } from "react";
import { flowDone, flowOf, type OrchFlow } from "../shared/orchflow";
import type { OrchState } from "../shared/orchestra";

export type { OrchFlow };
export type OrchFlows = { active: OrchFlow[]; recent: OrchFlow[] };

// Chỉ giữ trong bộ nhớ của thẻ trình duyệt: đủ cho danh sách gần đây, không lớn dần theo số đoạn chat.
const MAX = 20;
let flows: OrchFlow[] = [];
let snap: OrchFlows = { active: [], recent: [] };
const subs = new Set<() => void>();

function put(list: OrchFlow[]) {
  let changed = false;
  for (const f of list) {
    const old = flows.find((x) => x.id === f.id);
    if (old && JSON.stringify(old) === JSON.stringify(f)) continue;
    // Bản đã xong không bị bản cũ hơn (chưa xong) đè lại khi hai nguồn tới lệch nhau.
    if (old && flowDone(old) && !flowDone(f)) continue;
    flows = [f, ...flows.filter((x) => x.id !== f.id)];
    changed = true;
  }
  if (!changed) return;
  flows = flows.sort((a, b) => b.started - a.started).slice(0, MAX);
  snap = { active: flows.filter((x) => !flowDone(x)), recent: flows.filter(flowDone) };
  for (const k of subs) k();
}

/**
 * Ghi (hay cập nhật) một nhóm theo bản chụp mới nhất. id: khóa dự phòng khi bản chụp chưa có mã nhóm (bản lưu cũ);
 * chat: đoạn chat / phiên chứa nó. live: tin nhắn / lượt chứa nhóm còn đang chạy; false mà bản chụp chưa ghi xong
 * (lượt đứt, bản lưu trước khi có bản chụp lúc dừng) thì nhóm cũng không còn chạy. Nhóm không chia (off) thì bỏ.
 */
export function noteFlow(id: string, o: { chat: string; state: OrchState; live?: boolean }) {
  const f = flowOf(id, o.chat, o.state);
  if (o.state.off) {
    if (!flows.some((x) => x.id === f.id)) return;
    flows = flows.filter((x) => x.id !== f.id);
    snap = { active: flows.filter((x) => !flowDone(x)), recent: flows.filter(flowDone) };
    for (const k of subs) k();
    return;
  }
  const stale = o.live === false && !flowDone(f) && f.phase !== "approval";
  put([stale ? { ...f, phase: "stopped", ended: f.ended ?? f.started } : f]);
}

// Hỏi máy chủ khi có nơi đang dùng danh sách: dày khi còn nhóm đang chạy, thưa khi không; thẻ trình duyệt ẩn thì thôi.
const FAST_MS = 5000, SLOW_MS = 30_000;
let timer: ReturnType<typeof setTimeout> | null = null;
async function poll() {
  timer = null;
  if (!subs.size) return;
  if (typeof document === "undefined" || !document.hidden) {
    try {
      const r = await fetch("/api/orchestra", { cache: "no-store" });
      if (r.ok) put(((await r.json()) as { flows?: OrchFlow[] }).flows ?? []);
    } catch (e) {
      // Mất mạng một lúc: giữ danh sách đang có, lần hỏi sau lấy lại.
      console.warn("[orchflows] chưa đọc được danh sách nhóm:", (e as Error).message);
    }
  }
  if (subs.size) timer = setTimeout(poll, snap.active.length ? FAST_MS : SLOW_MS);
}

const sub = (k: () => void) => {
  subs.add(k);
  if (!timer) timer = setTimeout(poll, 0);
  return () => {
    subs.delete(k);
    if (!subs.size && timer) { clearTimeout(timer); timer = null; }
  };
};
const get = () => snap;
/** Nhóm đang chạy và vừa xong, mới nhất trước (cả nhóm của Autopilot chạy nền, phiên Code không mở). */
export const useOrchFlows = () => useSyncExternalStore(sub, get, get);
