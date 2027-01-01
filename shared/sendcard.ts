// Nội dung sắp gửi của một lời gọi công cụ đang chờ duyệt: gửi cho ai, tiêu đề, nội dung, tệp kèm. Giao diện hiện và
// sửa theo đúng đường dẫn trong tham số, máy chủ gửi đúng tham số đó, nên thứ người dùng thấy là thứ được gửi.
import { actionWords, actRest, appName, slugParts } from "./cxactions";

type Rec = Record<string, unknown>;
export type SendKey = "to" | "cc" | "bcc" | "subject" | "body" | "files" | "when";
/** path: chỗ của giá trị trong tham số. list: giá trị là danh sách chữ, sửa bằng cách ngăn bởi dấu phẩy. key trống:
 *  tham số khác, hiện bằng tên gốc. fixed: không sửa được ở ô (đối tượng lồng nhau, tệp). */
export type SendField = {
  key: SendKey | ""; name: string; path: (string | number)[]; value: string; list?: boolean; fixed?: boolean;
};
export type SendPart = { app: string; act: string; fields: SendField[] };
/** via: đường thực thi của lời gọi; trống là công cụ connector. */
export type HeldCall = {
  via?: "code" | "bash" | "git" | "desk"; tool: string; input: Rec; connector?: string; act?: string; device?: string;
  head?: string; branch?: string; repo?: string; commits?: string[]; sid?: string; conv?: string; edited?: boolean;
  /** Công cụ chỉ đọc mà người dùng để "hỏi trước": giao diện nói là chạy, không nói là gửi. */
  read?: boolean;
};

const NAMES: [SendKey, RegExp][] = [
  ["cc", /^(cc|cc_?emails?|cc_?recipients?)$/], ["bcc", /^(bcc|bcc_?emails?|bcc_?recipients?)$/],
  ["to", new RegExp("^(to|recipients?|recipient_?(email|id)s?|extra_recipients|to_?(emails?|address|number|phone)"
    + "|emails?|channel|channel_?(id|name)|chat_?id|user_?id|phone(_?number)?|attendees|guests|invitees|assignees"
    + "|url|webhook_?url|repo)$")],
  ["subject", /^(subject|title|summary|headline)$/],
  ["body", new RegExp("^(body|html_?body|text_?body|message|message_?(body|text)|text|content|markdown(_text)?|html"
    + "|comment|commentary|description|caption|status|tweet|note)$")],
  ["files", /^(attachments?|attachment_?(url|id)s?|files?|file_?(url|path|id)s?|media(_?(url|id)s?)?|images?)$/],
  ["when", /^((start|end)(_?(time|date|datetime))?|event_?duration.*|due_?(date|on)|time_?zone)$/],
];
const ORDER = ["to", "cc", "bcc", "subject", "when", "body", "files", ""];
const obj = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const parsed = (v: unknown): Rec | null => {
  if (typeof v !== "string") return obj(v);
  // Không phải JSON thì chỉ là không tách được thành từng ô; giao diện vẫn hiện nguyên tham số.
  try { return obj(JSON.parse(v)); } catch { return null; }
};

// Tệp kèm dạng đối tượng: tên, đường dẫn và địa chỉ là thứ người duyệt cần đọc; không có thì để nguyên tham số.
function fileText(v: unknown): string | null {
  const one = (x: unknown) => (typeof x === "string" ? x : Object.entries(obj(x) ?? {})
    .filter(([k, y]) => /name|url|path|key/i.test(k) && typeof y === "string" && y).map(([, y]) => y).join(" · "));
  const all = (Array.isArray(v) ? v : [v]).map(one);
  return all.every(Boolean) ? all.join(", ") : null;
}

function fieldsOf(args: Rec, at: (string | number)[]): SendField[] {
  const out: SendField[] = [];
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined || v === null || v === "") continue;
    const low = k.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    const key = NAMES.find(([, re]) => re.test(low))?.[0] ?? "", path = [...at, k];
    const list = Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string");
    const plain = typeof v === "string" || list;
    out.push({ key, name: k, path, value: list ? (v as string[]).join(", ") : typeof v === "string" ? v
      : (key === "files" && fileText(v)) || JSON.stringify(v),
      ...(list ? { list } : {}), ...(!plain || key === "files" ? { fixed: true } : {}) });
  }
  return out.sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
}

const CORE = new Set(["tool_slug", "arguments"]);
/** Từng thứ sẽ gửi trong một lời gọi. Composio gộp nhiều thao tác vào một lời gọi: mỗi thao tác một phần. */
export function sendParts(c: Pick<HeldCall, "tool" | "input" | "connector" | "act">): SendPart[] {
  const input = obj(c.input) ?? {}, tools = input.tools;
  if (c.tool.endsWith("COMPOSIO_MULTI_EXECUTE_TOOL") && Array.isArray(tools)) {
    return tools.map((x, i) => {
      const o = obj(x) ?? {}, slug = String(o.tool_slug ?? ""), p = slugParts(slug), args = parsed(o.arguments);
      // Thứ đi kèm ngoài tham số (tài khoản sẽ gửi chẳng hạn): người duyệt phải thấy, nhưng không đổi được ở đây.
      const beside = fieldsOf(Object.fromEntries(Object.entries(o).filter(([k]) => !CORE.has(k))), ["tools", i])
        .map((f) => ({ ...f, key: "" as const, fixed: true }));
      return { app: appName(p.kit), act: actionWords(actRest(p)) || slug,
        fields: [...(args ? fieldsOf(args, ["tools", i, "arguments"])
          : [{ key: "" as const, name: "arguments", path: ["tools", i, "arguments"], value: String(o.arguments ?? ""),
            fixed: true }]), ...beside] };
    });
  }
  const zap = /(^|_)execute_zapier_write_action$/.test(c.tool) ? parsed(input.params) : null;
  const rest = zap ? Object.fromEntries(Object.entries(input).filter(([k]) => k !== "params")) : input;
  return [{ app: c.connector ?? "", act: c.act ?? c.tool,
    fields: zap ? [...fieldsOf(zap, ["params"]), ...fieldsOf(rest, []).map((f) => ({ ...f, key: "" as const }))]
      : fieldsOf(input, []) }];
}
/** Tham số mới sau khi sửa một ô; không đụng tới phần khác. */
export function withField(input: Rec, f: Pick<SendField, "path" | "list">, value: string): Rec {
  const v = f.list ? value.split(",").map((x) => x.trim()).filter(Boolean) : value;
  const put = (x: unknown, path: (string | number)[]): unknown => {
    if (!path.length) return v;
    const [k, ...rest] = path;
    if (Array.isArray(x)) return x.map((y, i) => (i === k ? put(y, rest) : y));
    const o = parsed(x) ?? {};
    return { ...o, [k]: put(o[k as string], rest) };
  };
  return put(input, f.path) as Rec;
}
/** Tên của mục trong danh sách Cần duyệt: thao tác, rồi người nhận hay tiêu đề nếu biết. */
export function sendTitle(parts: SendPart[]): string {
  const p = parts[0];
  if (!p) return "";
  const line = (v?: string) => v?.replace(/\s+/g, " ").trim() ?? "";
  const pick = (k: SendKey) => line(p.fields.find((f) => f.key === k)?.value).slice(0, 80);
  // Lệnh dài bị cắt thì phải thấy là còn nữa: phần đuôi có thể là phần gửi đi.
  const cmd = line(p.fields.find((f) => f.name === "command")?.value);
  const more = parts.length > 1 ? ` (+${parts.length - 1})` : "", what = pick("subject") || pick("to")
    || (cmd.length > 60 ? `${cmd.slice(0, 59)}…` : cmd);
  return `${p.app}: ${p.act}${more}${what ? ` · ${what}` : ""}`.slice(0, 200);
}
