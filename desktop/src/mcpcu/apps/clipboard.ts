// Công cụ `clipboard`: đọc bộ nhớ tạm (hỏi lần đầu trong đoạn chat, chỉ "trong phiên này") và ghi (tự chạy).
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../../contracts";
import { cut, NONE, oneOf, perm, str } from "../common";

export type Clip = { readText(): string | Promise<string>; writeText(s: string): void | Promise<void> };

export class ClipboardTool implements LocalTool {
  readonly def = {
    name: "clipboard",
    family: "clipboard" as const,
    readOnly: false,
    label: "Bộ nhớ tạm: {action}",
    description: "Đọc (read) hoặc ghi (write) chữ trong bộ nhớ tạm của máy Mac.",
    input_schema: {
      type: "object",
      properties: { action: { type: "string", enum: ["read", "write"] }, text: { type: "string" } },
      required: ["action"],
    },
  };

  constructor(private readonly clip: Clip) {}

  async classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> {
    void ctx;
    if (oneOf(input, "action", ["read", "write"]) === "write") {
      return [perm("clipboard-write", NONE, "clipboard-write", "Ghi vào bộ nhớ tạm?", str(input, "text", 200) ?? "")];
    }
    return [
      perm("clipboard-read", NONE, "clipboard-read", "Cho Synchro đọc bộ nhớ tạm?", "Đọc chữ bạn vừa sao chép.", {
        always: false,
      }),
    ];
  }

  async run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> {
    void ctx;
    if (oneOf(input, "action", ["read", "write"]) === "write") {
      const text = str(input, "text", 1_000_000) ?? "";
      await this.clip.writeText(text);
      return { content: `Đã chép ${text.length} ký tự vào bộ nhớ tạm.` };
    }
    const text = await this.clip.readText();
    return { content: text ? cut(text, 100_000) : "Bộ nhớ tạm đang trống (hoặc không chứa chữ)." };
  }
}
