// Mảnh dùng chung của kiểm thử mcpcu: thư mục tạm, kho bí mật trong bộ nhớ, ToolCtx giả, helper giả theo bảng.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CallEnvelope } from "../../../shared/desktop/protocol";
import type { ToolCtx } from "../../src/contracts";
import { vaultSigner, type Signer } from "../../src/mcpcu/common";
import type { CallOpts, HelperApi, HelperEvent } from "../../src/mcpcu/cu/helper";
import type { SecretBox } from "../../src/mcpcu/mcp/vault";

export const FIX = path.resolve("test/mcpcu/fixtures");

export function tmp(prefix = "mcpcu-"): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

export class MemVault implements SecretBox {
  m = new Map<string, string>();
  get(n: string) {
    return this.m.get(n) ?? null;
  }
  set(n: string, v: string) {
    this.m.set(n, v);
  }
  remove(n: string) {
    this.m.delete(n);
  }
  names() {
    return [...this.m.keys()];
  }
}

/** Bộ ký dùng chung của một lần chạy kiểm thử (khóa trong kho bộ nhớ), để mở lại tệp đã ký vẫn đọc được. */
export const SIGNER: Signer = vaultSigner(new MemVault());

export function ctx(o: Partial<CallEnvelope> = {}, resolve?: ToolCtx["resolve"]): ToolCtx {
  const env: CallEnvelope = {
    v: 1,
    id: o.id ?? `call-${Math.random().toString(36).slice(2)}`,
    uid: "u1",
    device: "d1",
    conv: o.conv === undefined ? "chat-1" : o.conv,
    turn: o.turn ?? "turn-1",
    origin: "desktop",
    tool: o.tool ?? "x",
    input: {},
    taint: false,
    iat: Date.now(),
    exp: Date.now() + 60_000,
    mac: "",
  };
  return {
    env,
    signal: new AbortController().signal,
    progress: () => undefined,
    grants: () => [],
    draftDir: "/tmp/draft",
    resolve: resolve ?? (async (p) => p),
  };
}

export type Call = { method: string; params: Record<string, unknown> };

/** Helper giả: trả lời theo hàm route, ghi lại mọi lời gọi. */
export class FakeHelper implements HelperApi {
  calls: Call[] = [];
  private cbs = new Set<(e: HelperEvent) => void>();
  constructor(private readonly route: (method: string, params: Record<string, unknown>) => unknown) {}
  async call<T>(method: string, params: Record<string, unknown> = {}, opts?: CallOpts): Promise<T> {
    void opts;
    this.calls.push({ method, params });
    const r = this.route(method, params);
    if (r instanceof Error) throw r;
    return r as T;
  }
  onEvent(cb: (e: HelperEvent) => void) {
    this.cbs.add(cb);
    return () => this.cbs.delete(cb);
  }
  emit(e: HelperEvent) {
    for (const cb of this.cbs) cb(e);
  }
  available() {
    return true;
  }
  cancels = 0;
  pauses: boolean[] = [];
  cancel() {
    this.cancels++;
  }
  pause(on: boolean) {
    this.pauses.push(on);
  }
  stop() {}
}
