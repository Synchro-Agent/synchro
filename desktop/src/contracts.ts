// Giao diện giữa ba phần của tiến trình chính: shell (cửa sổ, khung, cài đặt, liên kết sâu), agent (cầu nối, quyền,
// tệp, shell) và mcpcu (MCP cục bộ, computer use, ứng dụng). Đổi tệp này phải qua đề xuất hợp đồng.
import type { BaseWindow, MessagePortMain, Rectangle, WebContents, WebContentsView } from "electron";
import type { CallEnvelope, DeskImage, DeskPerm, DeskPlugin, DeskToolDef } from "../../shared/desktop/protocol";
import type {
  ComposeRequest, DeskMachine, DeskStatus, FolderChip, PanelId, PickedFile,
} from "../../shared/desktop/webapi";

export type RiskClass =
  | "fs-read" | "fs-secret" | "fs-write" | "fs-overwrite" | "fs-delete"
  | "exec-read" | "exec" | "exec-danger" | "elevated"
  | "app-launch" | "app-control" | "automation" | "screen" | "clipboard-read" | "clipboard-write" | "notify"
  | "mcp-read" | "mcp-write" | "simulator" | "code"
  // Gửi thư, tin nhắn hay tiền thay người dùng: không bao giờ "luôn cho phép".
  | "send";
export type PermTarget = { kind: "path" | "command" | "app" | "server" | "url" | "none"; id: string; label: string };
// key: khóa của "trong phiên này" / "luôn" (ví dụ "exec:npm test@/Users/a/proj", "app:com.apple.Numbers").
// session / always: thẻ có được đưa hai lựa chọn này không. blocked: lý do từ chối ngay, không hỏi.
// irreversible: xóa vĩnh viễn, không qua Thùng rác (rm ngoài thư mục đã cấp, xóa ổ đĩa, dọn Thùng rác): không chế độ
// nào cho chạy mà không hỏi, vì lời hứa "xóa luôn vào Thùng rác" không còn đúng với việc này.
// Tắt máy giả lập đang có việc dở của người dùng cũng vậy: mất là không lấy lại được. Gửi tệp của dự án ra khỏi máy
// (đưa lên web, chia sẻ phiên) cũng thế: đã gửi thì không rút về được.
// guard: việc không đọc trước được hậu quả (gõ vào tab của người dùng, vào chương trình không phải shell): như lớp
// nguy hiểm, hỏi mỗi lần khi đoạn chat vừa đọc nội dung lạ hay lượt không đến từ chính máy này.
export type PermSpec = {
  cls: RiskClass;
  target: PermTarget;
  key: string;
  title: string;
  detail: string;
  session: boolean;
  always: boolean;
  blocked?: string;
  irreversible?: boolean;
  guard?: boolean;
  // readOnly: việc chỉ đọc dữ liệu trong app (tìm ghi chú, xem lịch): chế độ Tự động không hỏi lại sau nội dung lạ,
  // vì đọc thêm không đưa được gì ra ngoài; việc ghi, gửi, mở của cùng app vẫn hỏi.
  readOnly?: boolean;
};
export type GrantView = { id: string; root: string; name: string; mode: "ro" | "rw"; scope: "chat" | "all" };
export type ToolCtx = {
  env: CallEnvelope;
  signal: AbortSignal;
  progress(text: string): void;
  grants(): GrantView[];
  draftDir: string;
  // Phân giải đường dẫn trong thư mục đã cấp (quy tắc R4); ném lỗi bằng lời khi ra ngoài.
  resolve(p: string, need: "ro" | "rw"): Promise<string>;
};
// taint: kết quả mang nội dung từ bên ngoài (trang web, tệp tải về, thư, đầu ra lệnh mạng, máy chủ MCP): từ đó đoạn
// chat bị coi là đã đọc nội dung lạ, máy Mac hỏi lại cả việc đã cho phép trong phiên.
// perm: lỗi vì quyền macOS người dùng đã từ chối (chat hiện dòng "Mở Cài đặt").
export type ToolResult = { content: string; isError?: boolean; images?: DeskImage[]; taint?: boolean; perm?: DeskPerm };
export interface LocalTool {
  def: DeskToolDef;
  classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]>;
  run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult>;
  // Công cụ có mặt trong lượt của đoạn chat này không (máy chủ MCP tắt ở menu Plugins thì không). Bridge bỏ công cụ trả
  // false khi dựng manifest; không khai thì luôn có mặt.
  available?(conv: string | null): boolean;
  // Chỉ dành cho cú bấm của người dùng ở trang (đưa lên web, chia sẻ phiên): chạy được qua invoke() với đủ cổng, thẻ và
  // nhật ký, nhưng không danh sách nào khai nó, nên model không biết và không gọi tới.
  hidden?: true;
}
export interface ToolRegistry {
  register(t: LocalTool): () => void;
  list(): DeskToolDef[];
}
// Chỉ pickers.ts (shell) tạo được PickedPath; grants.ts (agent) kiểm lại bằng WeakSet lúc chạy.
export type PickedPath = { readonly path: string; readonly brand: "picked" };
export interface GrantStore {
  add(p: PickedPath, chat: string, mode: "ro" | "rw", scope: "chat" | "all"): Promise<FolderChip>;
  list(chat: string): FolderChip[];
  remove(chat: string, id: string): void;
  // Chỉ từ khóa nháp sang id đoạn chat thật chưa có quyền nào (rebindRefusal ở chatkeys.ts); trái luật thì ném lỗi.
  rebind(from: string, to: string): void;
  onChange(cb: (chat: string, list: FolderChip[]) => void): () => void;
}
// Chỉ khay, menu gốc, phím tắt và hộp thoại gốc (shell) tạo được LocalGesture, khi người dùng thao tác thật.
export type LocalGesture = { readonly brand: "gesture"; readonly at: number };
export type AgentSnapshot = DeskStatus & { mode: "ask" | "edits" | "auto" };
// Kho bí mật của máy (vault.bin, khóa trong Keychain). Không hàm nào đưa giá trị ra IPC.
export interface SecretStore {
  get(name: string): string | null;
  set(name: string, value: string): void;
  remove(name: string): void;
  names(): string[];
}
export interface AgentHandle {
  snapshot(): AgentSnapshot;
  onState(cb: (s: AgentSnapshot) => void): () => void;
  pause(by: "tray" | "hotkey" | "web" | "lock"): void;
  resume(g: LocalGesture): void;
  tools: ToolRegistry;
  grants: GrantStore;
  /** Đoạn chat (phiên) trang vừa mở: theo dõi thay đổi trong thư mục của đúng phiên đó. */
  view(chat: string | null): void;
  loginEnv(): Promise<NodeJS.ProcessEnv>;
  // Tín hiệu hủy chung: hủy khi tạm dừng, khóa máy, đổi tài khoản.
  haltSignal(): AbortSignal;
  // Kho bí mật dùng chung; mcpcu lưu bí mật của máy chủ MCP và khóa ký tệp cấu hình ở đây.
  secrets?: SecretStore;
  shutdown(): Promise<void>;
}
export interface McpcuHandle {
  plugins(chat: string): Promise<DeskPlugin[]>;
  setPlugin(chat: string, id: string, on: boolean): Promise<void>;
  capture(): Promise<PickedFile | null>;
  shutdown(): Promise<void>;
}
// when: khung chỉ có mặt (nút trên thanh công cụ, menu) khi trả true; nơi đăng ký tự báo trạng thái đổi.
export type PanelSpec = { id: PanelId; title: string; icon: string; url: string; order: number; when?(): boolean;
  // Khung cần bề ngang riêng (màn hình điện thoại): lần đầu mở ít nhất chừng này, sau đó nhớ bề ngang riêng của nó.
  width?: number };
export interface PanelHost {
  register(p: PanelSpec): void;
  open(id: PanelId, arg?: unknown): void;
  close(id: PanelId): void;
  current(): PanelId | null;
  // Đặt một view của nhóm lên trên trang của khung (trang web đang xem trước), rect tính trong khung. rect null: chỉ
  // gắn vào cửa sổ, chưa hiện; view null: ẩn view đang hiện.
  // gone: view sắp bị hủy, gỡ khỏi cửa sổ.
  guest(id: PanelId, view: WebContentsView | null, rect: Rectangle | null, gone?: boolean): void;
  /** Khung chiếm cả cửa sổ (true) hay về chỗ của nó (false). */
  fill(id: PanelId, on: boolean): void;
}
// Cài đặt của app nằm trong Cài đặt của trang Synchro (mục "This Mac", Connectors → Nâng cao): open mở đúng mục.
export interface SettingsHost {
  open(page?: string): void;
}
// Kênh cục bộ: chỉ view app://local/<view>/ trong danh sách views gọi được. Kênh "desk:*" dành cho preload web.
export interface LocalIpc {
  handle(channel: string, views: string[], fn: (payload: unknown) => unknown | Promise<unknown>): void;
  send(view: string, channel: string, payload: unknown): void;
  // Luồng liên tục: trang mở một cổng riêng, gửi nhận hai chiều tới khi một bên đóng.
  onPort(channel: string, views: string[], fn: (port: MessagePortMain, payload: unknown) => void): void;
}
/** Mức Toàn quyền của Levitate do cầu nối giữ. set chỉ được gọi từ thẻ trong cửa sổ của app (main/fullaccess.ts). */
export type FullPolicy = {
  state(chat: string | null): DeskMachine;
  set(on: boolean, chat: string | null): void;
  lower(chat: string): void;
};
export interface DeepLinks {
  on(route: "signin" | "chat" | "new" | "mcpb" | "settings", fn: (u: URL) => void | Promise<void>): void;
}
export type ShellHooks = {
  panels: PanelHost;
  settings: SettingsHost;
  ipc: LocalIpc;
  links: DeepLinks;
  mainWindow(): BaseWindow | null;
  web(): WebContents | null;
  // Đưa tấm duyệt lên (đúng đoạn chat) hoặc cửa sổ duyệt nổi khi cửa sổ chính đang ẩn.
  showApproval(chat: string | null): void;
  notify(o: { title: string; body: string; chat?: string }): void;
  // Đưa nội dung vào ô soạn tin của trang (send: gửi luôn vào đúng đoạn chat trong chat nếu nó đang mở).
  compose(c: ComposeRequest): void;
  t(s: string, vars?: Record<string, string | number>): string;
  lang(): "vi" | "en";
  // Máy chủ của lần chạy này do shell chọn (bản đóng gói bỏ qua SYNCHRO_URL, máy chủ tự chọn phải có dấu xác nhận):
  // cầu nối đăng nhập, ghép nối và nối WebSocket đúng máy chủ mà view web đang mở.
  server(): string;
};
// Kênh preload web → tiến trình chính (tên cố định): desk:status, desk:setView, desk:pickFiles, desk:addFolder,
// desk:folders, desk:removeFolder, desk:rebindChat, desk:plugins, desk:setPlugin, desk:capture, desk:openPanel,
// desk:showApprovals, desk:pause, desk:askResume, desk:turn, desk:composePull, desk:settings, desk:setSettings,
// desk:update*. Sự kiện: desk:onStatus, desk:onFolders, desk:onCompose. Lời xin chạm tới người dùng (askResume chỉ
// hiện hộp hỏi gốc, showApprovals chỉ tấm duyệt trong cửa sổ đang hiện, openPanel chỉ đóng khung chính trang mở) theo
// luật ở main/webasks.ts.
export declare function createAgent(h: ShellHooks): AgentHandle;
export declare function initMcpcu(a: AgentHandle, h: ShellHooks): McpcuHandle;
