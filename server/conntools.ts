// Công cụ connector gửi cho model và phần chạy chung của một lời gọi: khung chat (chat/tools.ts) và lượt Levitate
// (agentconnect.ts) dùng cùng một bộ. show: nơi báo thẻ kết nối lại, link liên kết, đồng hồ giới hạn tốc độ.
import "server-only";
import { type ConnectorSession, type OfflineConn, RECONNECT_TOOL } from "./connectors";
import { connectLinks } from "./composio";
import { appLogo } from "./connlogos";
import { callArgs, compactSchema, rankTools, resolveTool } from "./connproxy";
import { normalizeSchema } from "../shared/connschema";

type Call = { id: string; name: string; input: Record<string, unknown> };
export type ConnShow = (kind: "conn" | "link" | "rate", data: Record<string, unknown>) => void;

// Schema công cụ MCP → schema gửi cho model (connschema.ts). Công cụ không chuẩn hóa được thì bỏ qua và ghi log: một schema sai có thể làm hỏng cả lượt của tài khoản.
function connectorToolDefs(sess: ConnectorSession, gemini: boolean) {
  return sess.tools.flatMap((ct) => {
    const input_schema = normalizeSchema(ct.tool.inputSchema ?? {}, gemini ? "gemini" : "other");
    if (!input_schema) { console.warn(`[connector] bỏ công cụ ${ct.fq}: schema không phải object`); return []; }
    return [{
      name: ct.fq,
      description: `[${ct.cname}] ${ct.tool.title || ct.tool.annotations?.title || ct.tool.name}${ct.tool.description ? `: ${ct.tool.description}` : ""}`.slice(0, 1024),
      input_schema,
    }];
  });
}
// Connector có hàng trăm công cụ (Vercel ~240, Higgsfield ~190): gửi đủ định nghĩa mỗi lượt là hàng trăm nghìn token (đo trên máy chủ:
// 530 công cụ ≈ 465.000 token), câu đầu của đoạn chat mới chờ ~18 giây và tốn hạn mức gói. Quá ngưỡng thì model chỉ nhận danh mục tên
// công cụ trong hướng dẫn cùng hai công cụ: connector_tools (tìm, trả định nghĩa đầy đủ) và connector_call (gọi). Lời gọi qua
// connector_call được đổi thành lời gọi công cụ thật trước mọi bước kiểm tra (quyền, hỏi duyệt, dấu vết), như gọi trực tiếp.
const CONN_DIRECT_MAX = 40_000;
export const CONN_FIND = "connector_tools", CONN_CALL = "connector_call";
const proxyOf = new WeakMap<ConnectorSession, boolean>();
export function connProxy(s: ConnectorSession) {
  let p = proxyOf.get(s);
  if (p === undefined) { p = JSON.stringify(connectorToolDefs(s, false)).length > CONN_DIRECT_MAX; proxyOf.set(s, p); }
  return p;
}
// gemini: Gemini từ chối tham số kiểu object không khai báo thuộc tính, nên nhận tham số dạng chuỗi JSON.
const connProxyTools = (gemini: boolean) => [
  { name: CONN_FIND, description: "Tìm công cụ của các connector người dùng đã kết nối (danh mục tên ở phần connector trong hướng dẫn). Trả về tên đầy đủ, mô tả và tham số của các công cụ khớp nhất. Gọi trước connector_call khi chưa có định nghĩa của công cụ cần dùng. Cần query, hoặc tool để xem đủ định nghĩa một công cụ.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Việc cần làm hoặc tên công cụ, tiếng Anh cho khớp tên (vd. \"list deployments\", \"create page\")" }, connector: { type: "string", description: "Tên connector để chỉ tìm trong đó (vd. Vercel, Notion); bỏ trống để tìm tất cả" }, tool: { type: "string", description: "Tên đầy đủ của một công cụ để xem đủ định nghĩa (khi kết quả tìm báo là bản gọn)" }, offset: { type: "integer", description: "Xem tiếp danh sách khi query là * (kết quả có ghi offset cần dùng)" } } } },
  { name: CONN_CALL, description: "Gọi một công cụ connector bằng tên đầy đủ (dạng connector__tên, lấy từ connector_tools) với tham số đúng định nghĩa của nó.",
    input_schema: { type: "object", properties: { tool: { type: "string", description: "Tên đầy đủ của công cụ, vd. vercel__list_deployments" },
      ...(gemini ? { input_json: { type: "string", description: "Tham số của công cụ, dạng một đối tượng JSON" } } : { input: { type: "object", description: "Tham số của công cụ theo định nghĩa connector_tools trả về", additionalProperties: true } }) }, required: ["tool"] } },
];
export const connTools = (s: ConnectorSession, gemini: boolean) => [...(connProxy(s) ? connProxyTools(gemini) : connectorToolDefs(s, gemini)), ...(s.offline.some((o) => o.why !== "vendor") ? [RECONNECT_TOOL] : [])];
/** Lời gọi qua connector_call thành lời gọi công cụ thật. */
export function unwrapConn(sess: ConnectorSession | null, c: Call): Call {
  if (c.name !== CONN_CALL || !sess) return c;
  const ct = resolveTool(sess.tools, String(c.input?.tool ?? ""));
  if (!ct) return c;
  // Tham số hỏng thì giữ nguyên lời gọi connector_call: runCall báo lỗi cho model, không chạy công cụ với tham số rỗng.
  const a = callArgs(c.input, ct.tool.inputSchema);
  return "error" in a ? c : { id: c.id, name: ct.fq, input: a.args };
}
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
export function findConnTools(s: ConnectorSession, query: string, connector: string, one = "", offset = 0) {
  const defs = connectorToolDefs(s, false);
  const by = new Map(defs.map((d) => [d.name, d]));
  // Xem đủ định nghĩa của đúng một công cụ (khi bản gọn đã bỏ bớt chi tiết).
  if (one) {
    const ct = resolveTool(s.tools, one);
    const d = ct && by.get(ct.fq);
    if (!d) return `Không có công cụ "${one}". Tìm đúng tên bằng ${CONN_FIND} với query.`;
    const full = JSON.stringify(d.input_schema);
    return `## ${d.name}\n${d.description}\nTham số: ${full.length <= 40_000 ? full : JSON.stringify(compactSchema(d.input_schema, 40_000).schema)}\n\nGọi bằng ${CONN_CALL} với tool là tên sau dấu ##.`;
  }
  if (!query.trim()) return `Hãy cho biết việc cần làm (query), hoặc tên công cụ (tool) để xem đủ định nghĩa.`;
  const { hits, note, more } = rankTools(s.tools.filter((t) => by.has(t.fq)), query, connector, 8, offset);
  if (!hits.length) return `${note}Không có công cụ connector nào khớp "${query}"${connector ? ` trong ${connector}` : ""}. Thử từ khóa khác (tiếng Anh, theo tên công cụ trong danh mục).`;
  return note + hits.map((ct) => {
    const d = by.get(ct.fq)!;
    const { schema, trimmed } = compactSchema(d.input_schema);
    return `## ${d.name}\n${d.description}\nTham số: ${JSON.stringify(schema)}${trimmed ? `\n(Bản gọn. Xem đủ: ${CONN_FIND} với tool="${d.name}".)` : ""}`;
  }).join("\n\n") + `\n\nGọi bằng ${CONN_CALL} với tool là tên sau dấu ##.${more ? ` Còn ${more} công cụ khác: gọi lại ${CONN_FIND} với offset=${offset + hits.length} để xem tiếp.` : ""}`;
}

/** Nút "Kết nối lại": mỗi connector hiện một lần trong lượt (seen). */
export function showReconnect(c: OfflineConn, seen: Set<string>, show: ConnShow) {
  if (seen.has(c.id)) return;
  seen.add(c.id);
  show("conn", { id: c.id, name: c.name, logo: c.logo, color: c.color, ...(c.site ? { site: c.site } : {}), auth: c.auth,
    ...(c.refused ? { refused: true } : {}), ...(c.why === "link" ? { link: true } : {}) });
}
/** connector_tools, connector_call sai tên hay sai tham số, connector_reconnect; null: là lời gọi công cụ thật. */
export function connMeta(
  s: ConnectorSession, name: string, input: Record<string, unknown> | undefined, seen: Set<string>, show: ConnShow,
): { content: string; is_error: boolean } | null {
  if (s.get(name)) return null;
  const v = (k: string) => String(input?.[k] ?? "");
  if (name === CONN_FIND) {
    const offset = Math.max(0, Number(input?.offset) || 0);
    return { content: findConnTools(s, v("query"), v("connector"), v("tool"), offset), is_error: false };
  }
  if (name === CONN_CALL) {
    const bad = resolveTool(s.tools, v("tool")) ? callArgs(input) : null;
    return { content: bad && "error" in bad ? bad.error
      : `Không có công cụ connector "${v("tool")}". Tìm đúng tên bằng ${CONN_FIND} rồi gọi lại.`, is_error: true };
  }
  if (name !== RECONNECT_TOOL.name) return null;
  const want = fold(v("connector")).trim(), can = s.offline.filter((o) => o.why !== "vendor");
  const hit = can.find((o) => fold(o.name) === want || fold(o.name).includes(want))
    ?? (s.offline.length === 1 ? can[0] : undefined);
  if (!hit) return { content: `Không có connector "${v("connector")}" đang chờ kết nối lại.`, is_error: true };
  showReconnect(hit, seen, show);
  return { content: `Đã hiện nút "${hit.why === "link" ? "Liên kết Composio" : "Kết nối lại"}" cho ${hit.name} trong khung `
    + "chat. Hãy nói một câu ngắn để người dùng bấm nút rồi nhắc lại yêu cầu (không chép link).", is_error: false };
}
/** Gọi công cụ connector (đã qua duyệt) và báo những gì người dùng cần bấm: kết nối lại, liên kết ứng dụng, chờ hãng. */
export async function callConn(s: ConnectorSession, c: { name: string; input: Record<string, unknown> }, o: {
  signal?: AbortSignal; timeout?: number; seen: Set<string>; show: ConnShow;
}) {
  const ct = s.get(c.name)!, r = await s.call(c.name, c.input, o.signal, o.timeout);
  if (r.reconnect) showReconnect(r.reconnect, o.seen, o.show);
  if (r.rateUntil) o.show("rate", { name: ct.cname, until: r.rateUntil });
  if (ct.composio) for (const l of connectLinks(r.content)) {
    if (o.seen.has(l.url)) continue;
    o.seen.add(l.url);
    o.show("link", { ...l, ...appLogo(l.app) });
  }
  return r;
}
/** Người dùng đã sửa tham số trên thẻ duyệt: model biết công cụ chạy với tham số nào. */
export const editedNote = (input: unknown) => "[Người dùng đã sửa tham số trước khi cho phép. Công cụ đã chạy với tham số: "
  + `${JSON.stringify(input).slice(0, 1500)}]\n`;
