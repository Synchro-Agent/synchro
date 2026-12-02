// Công cụ `notify_user`: thông báo macOS; bấm vào thì mở đúng đoạn chat (shell lo phần mở).
import type { ShellHooks, LocalTool, PermSpec, ToolCtx, ToolResult } from "../../contracts";
import { NONE, perm, reqStr, str } from "../common";

export class NotifyTool implements LocalTool {
  readonly def = {
    name: "notify_user",
    family: "notify" as const,
    readOnly: false,
    label: "Thông báo: {title}",
    description: "Gửi thông báo macOS cho người dùng (ví dụ khi việc chạy lâu đã xong).",
    input_schema: {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string" } },
      required: ["title"],
    },
  };

  constructor(private readonly notify: ShellHooks["notify"]) {}

  async classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> {
    void ctx;
    return [perm("notify", NONE, "notify", "Gửi thông báo?", reqStr(input, "title", 120))];
  }

  async run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> {
    const title = reqStr(input, "title", 120);
    const body = str(input, "body", 500) ?? "";
    this.notify({ title, body, chat: ctx.env.conv ?? undefined });
    return { content: "Đã gửi thông báo." };
  }
}
