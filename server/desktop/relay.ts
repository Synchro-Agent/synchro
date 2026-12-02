// Máy chủ Next → dịch vụ chuyển tiếp desktop (workspace/desktop-relay.mjs) qua HTTP /desktop của dịch vụ workspace.
// Lời gọi công cụ trả NDJSON: sự kiện (chờ duyệt, tiến độ) đến ngay khi có, rồi một dòng kết quả.
import "server-only";
import type {
  CallEnvelope,
  CallEvent,
  CallOrigin,
  CallResult,
  DeskLive,
  DeskManifest,
} from "../../shared/desktop/protocol";
import { agent, wsConfigured } from "../workspace";

const offline = (message: string): CallResult => ({ ok: false, code: "offline", message });

export async function relayCall(
  u: string,
  d: string,
  env: CallEnvelope,
  timeoutMs: number,
  onEvent: (e: CallEvent) => void,
  signal?: AbortSignal,
): Promise<CallResult> {
  if (!wsConfigured()) return offline("Máy chủ chưa bật dịch vụ chuyển tiếp cho Synchro Desktop.");
  try {
    return await agent<CallResult>(
      "/desktop",
      { u, d, op: "call", env, timeout: timeoutMs },
      timeoutMs + 15_000,
      signal,
      (e) => {
        if (e.t === "ev" && e.ev && typeof e.ev === "object") onEvent(e.ev as CallEvent);
      },
    );
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    console.error("[desktop] chuyển tiếp lời gọi:", (e as Error).message);
    return offline("Không liên lạc được với máy Mac qua dịch vụ chuyển tiếp. Thử lại sau ít giây.");
  }
}

export async function relayManifest(
  u: string,
  d: string,
  conv: string | null,
  origin: CallOrigin,
): Promise<DeskManifest | null> {
  if (!wsConfigured()) return null;
  try {
    const r = await agent<{ m: DeskManifest | null }>("/desktop", { u, d, op: "manifest", conv, origin }, 2_500);
    return r.m ?? null;
  } catch (e) {
    console.error("[desktop] manifest:", (e as Error).message);
    return null;
  }
}

export async function relayStatus(u: string): Promise<DeskLive[]> {
  if (!wsConfigured()) return [];
  try {
    return (await agent<{ devices: DeskLive[] }>("/desktop", { u, op: "status" }, 5_000)).devices ?? [];
  } catch (e) {
    console.error("[desktop] trạng thái:", (e as Error).message);
    return [];
  }
}

export async function relayKick(u: string, d: string) {
  if (!wsConfigured()) return;
  await agent("/desktop", { u, d, op: "kick" }, 8_000).catch((e) => console.error("[desktop] gỡ kết nối:", e));
}
export async function relayStop(u: string, d?: string) {
  if (!wsConfigured()) return false;
  return agent("/desktop", { u, d, op: "stopall" }, 8_000).then(
    () => true,
    (e) => {
      console.error("[desktop] dừng mọi việc:", e);
      return false;
    },
  );
}
