// Cầu MCP chính thức của Xcode (mcpbridge, có từ Xcode 26.3): Xcode đang mở thì model xem được bản xem trước SwiftUI,
// tra tài liệu Apple, đọc danh sách lỗi của chính Xcode. Người dùng bật trong Cài đặt của Xcode và bấm cho phép trong
// hộp hỏi của Xcode; Synchro không bật hộ. Chương trình này tự mở Xcode khi Xcode đang đóng, nên không bao giờ được
// chạy lúc đó: mở app Synchro không được kéo theo Xcode.
import fs from "node:fs";
import path from "node:path";
import type { LocalIpc } from "../../contracts";
import { findXcode } from "../../xcode/env";
import { run as runTool, type Runner } from "../../xcode/run";
import { chatArg } from "../args";
import type { McpConfigStore, McpServerConfig } from "./config";
import type { McpManager } from "./manager";

export type XcodeBridge = {
  /** none: Xcode này không có cầu. closed: Xcode đang đóng. off: chưa nối. */
  phase: "none" | "closed" | "off" | "starting" | "ready" | "error";
  tools: number;
  error?: string;
};
const CLOSED = "Mở Xcode kèm dự án trước, rồi bấm Nối.";

/** Cả cấu hình người dùng tự nhập ("xcrun mcpbridge") cũng phải qua cùng một chỗ chặn. */
export const isXcodeBridge = (c: Pick<McpServerConfig, "command" | "args">) =>
  path.basename(c.command) === "mcpbridge"
  || (path.basename(c.command) === "xcrun" && c.args.some((a) => path.basename(a) === "mcpbridge"));

export const xcodeOpen = async (run: Runner = runTool) =>
  (await run("/usr/bin/pgrep", ["-x", "Xcode"], { timeout: 5000 })).code === 0;

/** Gọi ngay trước khi chạy một máy chủ MCP. */
export async function guardXcodeBridge(c: McpServerConfig, run: Runner = runTool): Promise<void> {
  if (isXcodeBridge(c) && !(await xcodeOpen(run))) throw new Error(CLOSED);
}

type Deps = {
  ipc: LocalIpc;
  store: McpConfigStore;
  mgr: McpManager;
  env(): Promise<Record<string, string>>;
  run?: Runner;
  places?: string[];
  select?: string;
};
export function registerXcodeBridge(d: Deps) {
  const run = d.run ?? runTool;
  const V = ["simulator"];
  const mine = () => d.store.list().find((c) => isXcodeBridge(c));
  const bin = async () => {
    const x = await findXcode({ run, env: d.env, places: d.places, select: d.select });
    const f = path.join(x.dev, "usr/bin/mcpbridge");
    return x.state === "ok" && fs.existsSync(f) ? f : null;
  };
  const view = async (chat: string): Promise<XcodeBridge> => {
    if (!(await bin())) return { phase: "none", tools: 0 };
    const c = mine();
    const st = c && d.mgr.state(c.id);
    if (c && st?.status === "ready" && d.store.isOn(c.id, chat)) return { phase: "ready", tools: st.tools.length };
    if (st?.status === "starting") return { phase: "starting", tools: 0 };
    if (!(await xcodeOpen(run))) return { phase: "closed", tools: 0 };
    return st?.status === "error" && st.error !== CLOSED ? { phase: "error", tools: 0, error: st.error }
      : { phase: "off", tools: 0 };
  };
  d.ipc.handle("xcode:bridge", V, (p) => view(chatArg(p)));
  d.ipc.handle("xcode:bridge.on", V, async (p) => {
    const chat = chatArg(p);
    const command = await bin();
    if (!command) throw new Error("Xcode này chưa có phần nối. Cần Xcode 26.3 trở lên.");
    if (!(await xcodeOpen(run))) throw new Error(CLOSED);
    const old = mine();
    const c: McpServerConfig = { ...(old ?? { id: d.store.newId("Xcode"), name: "Xcode", kind: "mcp", source: "manual",
      env: {}, secretEnv: [], allChats: false, added: Date.now() }), command, args: [], disabled: false };
    d.store.upsert(c);
    d.store.setChat(chat, c.id, true);
    await d.mgr.restart(c.id);
    return view(chat);
  });
  d.ipc.handle("xcode:bridge.off", V, async (p) => {
    const chat = chatArg(p);
    const c = mine();
    if (c) {
      d.store.upsert({ ...c, allChats: false, disabled: true });
      d.store.setChat(chat, c.id, false);
      await d.mgr.stop(c.id);
    }
    return view(chat);
  });
  return d.mgr.onChange(() => d.ipc.send("simulator", "xcode:bridge.changed", null));
}
