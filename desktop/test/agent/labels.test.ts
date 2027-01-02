// Mọi công cụ của máy Mac có tên việc bằng tiếng Anh, ở cả hai dạng máy chủ gửi về: "Đang … · tên máy" trong chat và
// nhãn đứng một mình ở phiên Levitate. Công cụ mới mà quên tên tiếng Anh thì bài này báo.
import assert from "node:assert/strict";
import test from "node:test";
import { deskLabelEn } from "../../../shared/desktop/steps";
import { RULES_EN, VI2EN } from "../../../shared/i18n-dict";
import type { LocalTool } from "../../src/contracts";
import { AppUiTool } from "../../src/mcpcu/apps/appui";
import { AppsTool } from "../../src/mcpcu/apps/apps";
import { AppleScriptTool } from "../../src/mcpcu/apps/applescript";
import { ClipboardTool } from "../../src/mcpcu/apps/clipboard";
import { macAppTools } from "../../src/mcpcu/apps/macapps";
import { NotifyTool } from "../../src/mcpcu/apps/notify";
import { ComputerTool } from "../../src/mcpcu/cu/cutools";
import { McpToolBridge } from "../../src/mcpcu/mcp/tools";
import { previewTools } from "../../src/preview/tools";
import { simTools } from "../../src/xcode/simtools";
import { xcodeTools } from "../../src/xcode/tools";
import { testCore } from "./helpers";

// Chỉ đọc phần khai báo của công cụ nên những thứ nó cần để chạy được thay bằng đối tượng rỗng.
const none = {} as never;
const VIET = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
const english = (s: string) => {
  if (Object.hasOwn(VI2EN, s)) return VI2EN[s];
  for (const [re, f] of RULES_EN) {
    const m = re.exec(s);
    if (m) return f(m);
  }
  return s;
};

test("mọi công cụ của máy có tên việc bằng tiếng Anh", async () => {
  const t = testCore();
  try {
    const many = Array.from({ length: 50 }, (_x, i) => ({ name: `viec_${i}`, inputSchema: {} }));
    const mcp: LocalTool[] = [];
    new McpToolBridge({ register: (x: LocalTool) => {
      mcp.push(x);
      return () => {};
    } } as never, { state: () => ({ status: "ready", tools: many }) } as never,
    { list: () => [{ id: "kho", name: "Kho" }] } as never).sync();
    const defs = [...t.core.registry.list(), ...[
      ...xcodeTools(none, () => true, none), ...simTools(none, none, () => true, none, none),
      ...previewTools({ get: () => undefined, open: () => none, folders: () => true } as never),
      ...macAppTools({ helper: none, denyRead: [], finder: none, deny: [] }), ...mcp,
      new ComputerTool({ helper: none, tiers: none, control: none, feed: none, skipWindows: () => [] }),
      new AppsTool(none, none), new AppUiTool(none, none), new AppleScriptTool(none, none, []),
      new ClipboardTool(none), new NotifyTool(none)].map((x) => x.def)];
    assert.ok(defs.length > 45, `${defs.length} công cụ`);
    for (const d of defs) {
      for (const value of ["com.example.app", ""]) {
        const label = d.label.replace(/\{\w+\}/g, value).trim();
        const alone = deskLabelEn(label);
        assert.ok(alone && !VIET.test(alone), `${d.name}: nhãn "${label}" → ${alone}`);
        const step = english(`Đang ${label.charAt(0).toLowerCase()}${label.slice(1)} · MacBook`);
        assert.ok(step === `${alone} · MacBook`, `${d.name}: "Đang ${label}" → ${step}`);
      }
    }
    assert.equal(deskLabelEn("Đọc tệp /a/Báo cáo.txt"), "Reading file /a/Báo cáo.txt", "đường dẫn giữ nguyên");
    assert.equal(deskLabelEn("Đọc tệpx"), null);
  } finally {
    await t.close();
  }
});
