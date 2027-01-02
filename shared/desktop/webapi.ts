// API mà Synchro Desktop lộ cho trang web Synchro (preload web.js). Không có hàm nào đọc tệp, gõ vào terminal,
// trả lời thẻ duyệt hay bỏ tạm dừng: những việc đó chỉ làm được ở view cục bộ của app. Phần cài đặt của máy (mục
// "Máy Mac này" trong Cài đặt, "Nâng cao → Trên máy này" trong Connectors) cũng đi qua đây; việc nào nới quyền (tắt
// "Hỏi trước khi thao tác", cho phép từ thiết bị khác, thêm máy chủ MCP chạy lệnh trên máy) luôn qua hộp xác nhận gốc
// của macOS mà trang không bấm thay được.
import type { ScanEntry } from "./folderscan";
import type { DeskPlugin } from "./protocol";

export type DeskPhase = "signed-out" | "unpaired" | "connecting" | "online" | "offline" | "paused" | "locked";
// issue: máy chưa tự nối được với tài khoản (máy chủ đòi đăng nhập lại, máy bị gỡ, tài khoản chưa được dùng Desktop).
// signin: cách gỡ là đăng nhập lại (signIn()).
export type DeskIssue = { text: string; signin: boolean };
// Phần của cửa sổ app (cửa sổ tràn viền, không có thanh tiêu đề riêng): khung nào đã có trên máy và khung nào đang mở
// (thanh công cụ khung của trang), toàn màn hình (trang bỏ khoảng chừa cho đèn giao thông), máy chủ không phải máy chủ
// chính thức (dòng "Máy chủ thử nghiệm" trong Cài đặt → Máy Mac này). slot: app đặt được khung vào chỗ trang chỉ ra
// (bản app cũ không có: khung mở ở cột riêng của app).
export type DeskShell = {
  panels: PanelId[]; panel: PanelId | null; fullscreen: boolean; testServer: boolean; slot?: boolean;
};
/** Màu của Levitate cho các khung của app nằm trong trang: mã #rrggbb, app kiểm lại từng màu. */
export type DeskPalette = { bg: string; card: string; text: string; border: string; accent: string };
/** Chỗ của một khung trong trang, tính theo điểm ảnh CSS của cửa sổ trang. */
export type DeskSlot = { panel: PanelId; x: number; y: number; width: number; height: number };
export type DeskStatus = {
  phase: DeskPhase;
  device: { id: string; name: string } | null;
  user: { id: string; email: string } | null;
  pending: number;
  server: string;
  issue?: DeskIssue | null;
  shell?: DeskShell;
};
// secrets: người dùng đã cho Synchro thấy tệp bí mật (.env, khóa) trong thư mục (mặc định không).
// tree: phiên đang làm trong bản làm việc riêng (git worktree) tách từ thư mục from, trên nhánh branch.
export type FolderChip = {
  id: string; name: string; path: string; mode: "ro" | "rw"; secrets?: boolean;
  tree?: { branch: string; from: string };
};
// Phiên Levitate trên thư mục của máy: số tệp và số dòng khác với bản người dùng đã đồng ý. Nội dung không bao giờ đi
// qua trang: xem từng dòng, giữ hay bỏ chỉ ở khung Thay đổi của app. git: thư mục là repo git (tách bản riêng được).
// error: chưa theo dõi được (thư mục quá lớn, máy chưa có git…).
export type DeskCode = {
  folder: FolderChip | null; git: boolean; branch: string; files: number; add: number; del: number; error?: string;
};
export type DeskTreeResult = { done: boolean; left?: number; files?: number; clash?: string[]; kept?: string | null };
// Bản quét một thư mục đã kết nối (trang gửi lên máy chủ trước mỗi lượt): tên tệp, cỡ, mốc sửa, không có nội dung.
// skipped: số mục bỏ qua (liên kết tượng trưng, tệp bí mật chưa cho phép, không đọc được). error: thư mục không còn
// (bị xóa, đổi tên, ổ ngoài đã rút).
export type FolderScan = FolderChip & {
  entries: ScanEntry[];
  truncated: boolean;
  skipped: number;
  at: number;
  error?: string;
};
// bytes: tệp ≤ 100 MB (đưa vào luồng đính kèm sẵn có). ref: tệp lớn hơn, model đọc dần qua fs_read (cấp quyền chỉ đọc).
export type PickedFile = { name: string; mime: string; size: number; bytes?: ArrayBuffer; ref?: string };
// chat: khóa đoạn chat (hay khóa nháp "new:…") mà thư mục trong folder đã được cấp theo; đoạn chat mới tạo xong thì web
// gọi rebindChat(chat, id thật) để quyền đi theo.
export type ComposeRequest = {
  text: string;
  files: PickedFile[];
  folder: FolderChip | null;
  send: boolean;
  chat?: string;
  /** Mở hộp Đưa lên web của phiên, với tệp này đứng đầu ("" là chưa chọn tệp nào). */
  ship?: string;
  /** Lưu tệp này của phiên thành artifact; files là CSS, JS, hình nó dùng, tên là đường dẫn trong thư mục. */
  keep?: { path: string; text: string };
};
export type PanelId = "terminal" | "files" | "computer" | "simulator" | "preview" | "diff" | "scan"
  | "data";

// Cài đặt của máy. ask: "Hỏi trước khi thao tác" (mặc định tắt: chế độ Tự động). rules: số quyền "Luôn cho phép" đã
// nhớ. tampered: tệp quyền bị sửa ngoài app nên đã chuyển sang Hỏi.
export type DeskSettings = {
  ask: boolean;
  remote: boolean;
  rules: number;
  tampered: boolean;
  openAtLogin: boolean;
  hideDock: boolean;
  hotkeys: { quick: string; pause: string; quickOk: boolean; pauseOk: boolean };
};
export type DeskSettingsPatch = Partial<{
  ask: boolean;
  remote: boolean;
  openAtLogin: boolean;
  hideDock: boolean;
  quick: string;
  pause: string;
  forgetRules: true;
}>;
// chat: khóa đoạn chat của quyền ("" với thư mục dùng cho mọi đoạn chat).
export type DeskGrant = FolderChip & { chat: string; scope: "chat" | "all"; at: number };
export type DeskActivityLine = {
  ts: number;
  chat: string | null;
  tool: string;
  cls: string;
  target: string;
  decision: string;
  ok: boolean;
  summary: string;
  err?: string;
};
// broken: dòng đầu tiên của ngày bị sửa ngoài app (chuỗi băm gãy), null nếu nguyên vẹn.
export type DeskActivity = { days: string[]; day: string | null; lines: DeskActivityLine[]; broken: number | null };
export type DeskUpdate = {
  status: "idle" | "checking" | "none" | "available" | "downloading" | "ready" | "error" | "unsupported";
  version: string | null;
  current: string;
  signed: boolean;
  error: string | null;
  at: number;
  channel: "stable" | "beta";
};
export type DeskPermKind = "screen" | "ax" | "automation";
export type DeskMcpServer = {
  id: string;
  name: string;
  kind: "mcp" | "mcpb";
  source: "manual" | "import" | "mcpb";
  command: string;
  version?: string;
  author?: string;
  description?: string;
  allChats: boolean;
  disabled: boolean;
  secrets: string[];
  status: "stopped" | "starting" | "ready" | "error";
  error?: string;
  tools: string[];
};
export type DeskMcpField = {
  key: string;
  type: "string" | "number" | "boolean" | "directory" | "file";
  title: string;
  description?: string;
  required: boolean;
  sensitive: boolean;
  multiple: boolean;
  default?: string | number | boolean;
};
// Gói .mcpb vừa chọn bằng hộp chọn gốc, chờ người dùng điền user_config rồi cài. Tên, tác giả do gói tự khai.
export type DeskMcpOffer = {
  token: string;
  name: string;
  version: string;
  author: string;
  description: string;
  source: string;
  tools: string[];
  fields: DeskMcpField[];
  replaces: { name: string; author: string; version: string } | null;
};
export type DeskMcpImport = { added: string[]; skipped: { name: string; why: string }[] } | null;
export interface DeskMcpApi {
  list(): Promise<DeskMcpServer[]>;
  onChange(cb: () => void): () => void;
  /** Hộp chọn tệp JSON gốc (định dạng mcpServers chuẩn), rồi hộp xác nhận gốc liệt kê lệnh sẽ chạy. */
  importConfig(): Promise<DeskMcpImport>;
  pickBundle(): Promise<DeskMcpOffer | null>;
  /** Gói vừa tải qua liên kết synchro://mcpb (đã được người dùng đồng ý tải ở hộp gốc), chờ điền và cài. */
  takeOffer(): Promise<DeskMcpOffer | null>;
  pickPath(token: string, key: string): Promise<string | null>;
  install(token: string, values: Record<string, unknown>, allChats: boolean): Promise<{ id: string } | null>;
  cancel(token: string): Promise<void>;
  /** Nới (bật lại, mọi đoạn chat) cần người dùng bấm trong hộp gốc: false khi họ bấm Hủy. */
  set(id: string, p: { disabled?: boolean; allChats?: boolean }): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  restart(id: string): Promise<void>;
  /** Thay khóa đã có cần người dùng bấm trong hộp gốc: false khi họ bấm Hủy. */
  setSecret(id: string, name: string, value: string): Promise<boolean>;
  log(id: string): Promise<string>;
}

// Mức quyền của Levitate trên máy này. full: phiên vừa hỏi (hay phiên mới, chat null) đang ở Toàn quyền. granted: người
// dùng đã bật cho máy này chưa, null là chưa được hỏi. mode: chế độ chung của máy.
export type DeskMachine = { full: boolean; granted: boolean | null; mode: "auto" | "edits" | "ask" };
/** Trang chỉ đọc, hạ và xin cho thẻ hiện: bật Toàn quyền chỉ bằng nút trên thẻ trong cửa sổ của app. */
export type DeskMachineApi = {
  state(chat: string | null): Promise<DeskMachine>;
  onChange(cb: () => void): () => void;
  lower(chat: string): Promise<DeskMachine>;
  /** Hiện thẻ Toàn quyền; true khi phiên này đang ở Toàn quyền sau câu trả lời của người dùng. */
  askFull(chat: string | null): Promise<boolean>;
  /** Bỏ Toàn quyền của cả máy. */
  turnOff(): Promise<DeskMachine>;
};

export interface SynchroDesktopWebApi {
  readonly api: 1;
  readonly version: string;
  readonly platform: "darwin" | "win32";
  status(): Promise<DeskStatus>;
  onStatus(cb: (s: DeskStatus) => void): () => void;
  /** Đoạn chat đang mở, ngôn ngữ, giao diện: để app đặt tấm duyệt đúng chỗ, dịch menu gốc, đổi theme. */
  setView(v: {
    chat: string | null; lang: "vi" | "en"; theme: "light" | "dark" | "system"; palette?: DeskPalette;
  }): void;
  /** Đặt khung của app vào một chỗ trong trang Levitate (null: cất đi). Chỉ nhận khi đoạn đang mở là phiên Levitate;
   *  trang không đọc được nội dung khung. Bản app cũ không có. */
  slot?: {
    set(s: DeskSlot | null): void;
    /** App (agent mở trang xem trước, menu của app) xin trang mở một khung. */
    onOpen(cb: (panel: PanelId) => void): () => void;
  };
  pickFiles(o?: { images?: boolean }): Promise<PickedFile[]>;
  /** chat: id đoạn chat, hoặc khóa nháp "new:<ngẫu nhiên>" khi đoạn chat chưa có id. */
  addFolder(chat: string): Promise<FolderChip | null>;
  folders(chat: string): Promise<FolderChip[]>;
  removeFolder(chat: string, id: string): Promise<void>;
  rebindChat(from: string, to: string): Promise<void>;
  onFolders(cb: (chat: string, list: FolderChip[]) => void): () => void;
  // Ba hàm dưới chỉ có từ bản app có thư mục kết nối bền theo đoạn chat; bản cũ hơn không có (trang kiểm trước
  // khi gọi).
  /** Quét lại mọi thư mục của đoạn chat (chỉ trong thư mục đã cấp, không đi theo liên kết tượng trưng). */
  scanFolders?(chat: string): Promise<FolderScan[]>;
  /** Mở thư mục đã cấp của đoạn chat trong Finder. */
  revealFolder?(chat: string, id: string): Promise<void>;
  /** Cho thấy tệp bí mật trong thư mục: bật cần người dùng bấm trong hộp gốc (false khi họ bấm Hủy); tắt thì ngay. */
  setFolderSecrets?(chat: string, id: string, on: boolean): Promise<boolean>;
  /** Phiên Levitate (khóa code-<mã>) làm trên thư mục của máy. Bản app cũ hơn không có. */
  code?: {
    status(chat: string): Promise<DeskCode>;
    onChange(cb: (chat: string, s: DeskCode) => void): () => void;
    /** on: tách bản làm việc riêng. merge, drop: nhập về, bỏ; hỏi bằng hộp gốc trước (done false khi bấm Hủy). */
    tree(chat: string, op: "on" | "merge" | "drop"): Promise<DeskTreeResult>;
  };
  plugins(chat: string): Promise<DeskPlugin[]>;
  setPlugin(chat: string, id: string, on: boolean): Promise<void>;
  /** Chụp vùng màn hình do người dùng tự chọn (screencapture -i), trả về như một tệp đính kèm. */
  capture(): Promise<PickedFile | null>;
  openPanel(id: PanelId): void;
  /** Mở khung, hay đóng nếu chính khung đó đang mở (thanh công cụ khung của trang). */
  togglePanel(id: PanelId): void;
  showApprovals(): void;
  pause(): Promise<void>;
  /** Hỏi người dùng bằng hộp thoại gốc có tiếp tục không; true khi họ bấm Tiếp tục. Trang không tự bỏ tạm dừng được. */
  askResume(): Promise<boolean>;
  onCompose(cb: (c: ComposeRequest) => void): () => void;
  /** Gắn vào thân yêu cầu của lượt chat: { desktop: { device } }. null: máy này chưa kết nối. */
  turn(chat: string): Promise<{ device: string } | null>;
  /** Đăng nhập lại qua trình duyệt của máy (máy chủ đòi xác minh lại trước khi nối máy, máy vừa bị gỡ). */
  signIn(): Promise<void>;
  /** Mở đúng trang Quyền riêng tư của Cài đặt hệ thống khi người dùng đã từ chối quyền macOS trước đó. */
  openPrivacy(kind: DeskPermKind): void;
  settings(): Promise<DeskSettings>;
  setSettings(p: DeskSettingsPatch): Promise<DeskSettings>;
  /** Mọi thư mục đã cấp trên máy này (mọi đoạn chat). Gỡ bằng removeFolder(chat, id). */
  grants(): Promise<DeskGrant[]>;
  activity(q?: { day?: string; decision?: string }): Promise<DeskActivity>;
  /** Hộp lưu tệp gốc: xuất nhật ký một ngày ra CSV. */
  exportActivity(day: string): Promise<boolean>;
  update(): Promise<DeskUpdate>;
  checkUpdate(): Promise<DeskUpdate>;
  installUpdate(): Promise<void>;
  onUpdate(cb: (u: DeskUpdate) => void): () => void;
  mcp: DeskMcpApi;
  machine?: DeskMachineApi;
}
declare global {
  interface Window { synchroDesktop?: SynchroDesktopWebApi }
}
