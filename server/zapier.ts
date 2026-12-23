// Zapier của từng người: cổng kết nối thứ hai, sau Composio. Người dùng tự bấm liên kết (đăng nhập OAuth của MCP ở
// mcp.zapier.com, hay token ở mục Nâng cao); hàng connector mang dir "zapier" như mọi connector trong danh mục
// (server/connectors.ts). Mọi thao tác đi qua vài công cụ chung cho hàng nghìn ứng dụng, nên không thể đặt quyền theo
// tên công cụ như connector thường: "Luôn cho phép" ở công cụ ghi là cho ghi ở mọi ứng dụng cùng lúc.
import "server-only";
import { argsOf, mainOf, paramsOf } from "./composio";
import type { McpTool } from "./mcp";
import { actionWords, appName, zapWords, type CxCard } from "../shared/cxactions";
import { DIRECTORY } from "../shared/connectordir";

export const ZAPIER = "zapier";
/** ZAPIER_MCP_URL: máy chủ giả lập khi chạy thử. */
export const ZAPIER_URL = process.env.ZAPIER_MCP_URL || DIRECTORY.find((x) => x.id === ZAPIER)!.url;

// Đọc: chạy thao tác tìm / xem của một ứng dụng, xem danh sách ứng dụng và thao tác, xem tham số.
const READ = /^(execute_zapier_read_action$|(inspect|discover|list|get)_)/;
// Luôn hỏi từng lần: thao tác ghi ở bất kỳ ứng dụng nào, viết code chạy trên Zapier, và đổi bộ ứng dụng được dùng.
const ASK = /^((execute_zapier_write_action|write_code_action)$|(enable|disable|manage|auto_provision)_)/;
/** Công cụ chỉ đặt được Hỏi mỗi lần hoặc Chặn. Công cụ lạ (máy chủ thêm sau) theo quy tắc chung của connector. */
export const zapAskOnly = (name: string) => ASK.test(name);
/** Đọc / ghi theo danh sách ở trên, không theo khai báo của máy chủ. */
export const zapAnnotate = <T extends McpTool>(tools: T[]): T[] => tools.map((t) => {
  const ask = ASK.test(t.name);
  if (!ask && !READ.test(t.name)) return t;
  return { ...t, annotations: { ...t.annotations, readOnlyHint: !ask, ...(ask ? {} : { destructiveHint: false }) } };
});

// Mã ứng dụng của Zapier: "google_sheets", "GoogleSheetsV2CLIAPI@2.9.1" → google_sheets.
const appKey = (v: string) => v.replace(/@.*$/, "").replace(/(V\d+)?(CLI)?API$/, "")
  .replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
/** Ứng dụng mà lời gọi chạy thao tác nhắm tới; "" là lời gọi không nói ứng dụng nào. */
export const zapAppOf = (tool: string, input: unknown) => {
  const app = /^execute_zapier_(read|write)_action$/.test(tool) ? argsOf(input).app : null;
  return typeof app === "string" ? appKey(app) : "";
};
const actOf = (action: string) =>
  actionWords(action.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)) || action.slice(0, 80);
/** Nhãn của lời gọi cho dòng công cụ trong chat: "Google Sheets · Tìm hàng", "Zapier · Tìm thao tác". null: tên công cụ. */
export function zapLabel(tool: string, input: unknown): { app: string; act: string } | null {
  const app = zapAppOf(tool, input), { action } = argsOf(input);
  if (app && typeof action === "string" && action.trim()) return { app: appName(app), act: actOf(action) };
  const act = zapWords(tool);
  return act ? { app: app ? appName(app) : "Zapier", act } : null;
}
/**
 * Thẻ duyệt của thao tác ghi: ứng dụng nào, làm gì, với dữ liệu nào. Mọi thao tác ghi đi qua cùng một công cụ và mỗi
 * lần cho phép là một lần duy nhất, nên tên công cụ không nói được gì để quyết. null: thẻ chung kèm dữ liệu gửi đi.
 */
export function zapCard(tool: string, input: unknown): CxCard | null {
  const app = tool === "execute_zapier_write_action" ? zapAppOf(tool, input) : "";
  const { action, params, instructions } = argsOf(input);
  if (!app || typeof action !== "string" || !action.trim()) return null;
  const args = argsOf(params), told = paramsOf({ instructions });
  return { app, name: appName(app), via: "Zapier", act: actOf(action), main: mainOf(args),
    params: [...paramsOf(args), ...told] };
}

/** Lời dặn kèm lượt chat khi có công cụ Zapier. */
export const ZAPIER_PROMPT = "Zapier là cổng thứ hai tới các ứng dụng của người dùng. Ứng dụng nào Composio hay một "
  + "connector riêng làm được thì dùng đường đó trước; dùng Zapier khi người dùng gõ @Zapier, nhắc tới Zapier, hoặc "
  + "ứng dụng chỉ có ở Zapier. Tìm ứng dụng và thao tác, xem tham số bằng các công cụ list_, discover_, inspect_; rồi "
  + "chạy thao tác đọc bằng execute_zapier_read_action, thao tác ghi bằng execute_zapier_write_action (Synchro hỏi "
  + "người dùng từng lần). Ứng dụng chưa có trên Zapier của họ: nói họ thêm ở https://mcp.zapier.com.";
