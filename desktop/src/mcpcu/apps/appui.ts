// Công cụ `app_ui`: đọc và thao tác giao diện app bằng Trợ năng (AX). Đáng tin hơn click theo tọa độ: bấm đúng nút, mục
// menu theo tên, đặt giá trị ô nhập. Phần tử lấy theo id của lần đọc cây gần nhất (tree).
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../../contracts";
import { InputError, NONE, oneOf, perm, reqStr, str } from "../common";
import { controlSpec } from "../cu/control";
import { ExpectMap } from "../cu/cutools";
import type { HelperApi } from "../cu/helper";
import { refusal, type Need } from "../cu/tiers";
import type { TierStore } from "../cu/tierstore";

const ACTIONS = ["tree", "press", "set_value", "menu"] as const;
type Hit = { pid: number; bundleId?: string; name: string; self?: boolean };

const SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: [...ACTIONS] },
    app: { type: "string", description: "Ứng dụng (tên hoặc bundle id); bỏ trống là app đang ở trước" },
    id: { type: "string", description: "press / set_value: id phần tử (e12) từ lần tree gần nhất" },
    value: { type: "string", description: "set_value: giá trị mới" },
    path: {
      type: "array",
      items: { type: "string" },
      description: 'menu: đường dẫn tiêu đề, như ["File", "Export…"]',
    },
  },
  required: ["action"],
};

export class AppUiTool implements LocalTool {
  readonly def = {
    name: "app_ui",
    family: "apps" as const,
    readOnly: false,
    label: "Giao diện ứng dụng: {action}",
    description:
      "Đọc cây giao diện (Trợ năng) của cửa sổ trước rồi bấm nút, đặt giá trị ô nhập, chọn mục menu theo tên. " +
      "Dùng trước computer khi được. tree trả về các dòng 'e12 Button \"Lưu\" [x,y,w,h] {Press}'.",
    input_schema: SCHEMA,
  };

  // App của lần đọc cây gần nhất mỗi đoạn chat: press / set_value thao tác trên đúng app đó.
  private lastApp = new Map<string, Hit>();
  readonly expect = new ExpectMap();

  constructor(
    private readonly helper: HelperApi,
    private readonly tiers: TierStore,
  ) {}

  private async target(input: Record<string, unknown>, ctx: ToolCtx, action: string): Promise<Hit> {
    const app = str(input, "app", 200);
    if (!app && (action === "press" || action === "set_value")) {
      const last = this.lastApp.get(ctx.env.conv ?? "");
      if (!last) throw new InputError("Chưa đọc cây giao diện; gọi action tree trước.");
      return last;
    }
    if (!app) {
      const front = await this.helper.call<Hit | null>("frontmost");
      if (!front) throw new InputError("Không có ứng dụng nào ở trước.");
      return front;
    }
    const running = await this.helper.call<Hit[]>("apps.running");
    const lower = app.toLowerCase();
    const hit = running.find((r) => r.bundleId?.toLowerCase() === lower || r.name.toLowerCase() === lower);
    if (!hit) throw new InputError(`${app} đang không chạy. Mở nó bằng apps (action open) trước.`);
    return hit;
  }

  async classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> {
    const action = oneOf(input, "action", ACTIONS);
    const hit = await this.target(input, ctx, action);
    this.expect.set(ctx.env.id, { pid: hit.pid });
    const info = this.tiers.info(hit);
    // Bấm nút và chọn menu bằng Trợ năng làm được mọi việc của bàn phím (Sửa › Dán, Shell › Lệnh mới…, nút Run), nên
    // xếp mức "rich": terminal không được, app chạy mã thì hỏi từng lần.
    const need: Need = action === "tree" ? "see" : action === "set_value" ? "keys" : "rich";
    if (action === "tree") {
      const blocked = hit.self ? "Synchro không đọc giao diện của chính mình." : refusal(info, need, hit.name);
      return [
        perm("screen", NONE, "screen", "Cho Synchro xem màn hình?", `Đọc giao diện của ${hit.name}`, {
          blocked: blocked ?? undefined,
        }),
      ];
    }
    const menu = (input.path as string[] | undefined)?.join(" › ");
    const what = action === "menu" ? `Chọn menu ${menu}` : `Thao tác ${input.id}`;
    return [controlSpec(hit, info, need, what)];
  }

  async run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> {
    const action = oneOf(input, "action", ACTIONS);
    const expectPid = this.expect.take(ctx.env.id)?.pid;
    const opts = { signal: ctx.signal, timeoutMs: 30_000 };
    if (action === "tree") {
      const r = await this.helper.call<{ app: Hit; tree: string; nodes: number; truncated: boolean }>(
        "ax.tree",
        { pid: expectPid },
        opts,
      );
      this.lastApp.set(ctx.env.conv ?? "", r.app);
      const more = r.truncated ? "\n(Cây đã cắt bớt; dùng menu hoặc computer cho phần còn lại.)" : "";
      return { content: `Cửa sổ của ${r.app.name} (${r.nodes} phần tử):\n${r.tree}${more}` };
    }
    if (action === "menu") {
      const path = Array.isArray(input.path) ? input.path.filter((p): p is string => typeof p === "string") : [];
      if (!path.length) throw new InputError("Thiếu path của menu.");
      const r = await this.helper.call<{ pressed: string }>("ax.menu", { pid: expectPid, expectPid, path }, opts);
      return { content: `Đã chọn menu ${r.pressed}.` };
    }
    const id = reqStr(input, "id", 32);
    if (action === "press") {
      await this.helper.call("ax.press", { id, expectPid }, opts);
      return { content: `Đã bấm ${id}.` };
    }
    await this.helper.call("ax.set", { id, expectPid, value: str(input, "value", 20_000) ?? "" }, opts);
    return { content: `Đã đặt giá trị cho ${id}.` };
  }
}
