// Dạng dữ liệu của Autopilot như máy chủ trả về (server/tasks.ts).
import type { OrchState } from "../../shared/orchestra";
import type { Used } from "../../shared/taskused";

export type Schedule = {
  kind: "once" | "hourly" | "daily" | "weekdays" | "weekly" | "cron"; time?: string; weekday?: number; every?: number;
  at?: string; cron?: string; tz: string;
};
export type BrowserPref = "auto" | "synchro" | "user";
export type Engine = "chat" | "code";
export type Last = { run: string; status: string; at: number; chat?: number } | null;
export type Task = {
  id: string; title: string; prompt: string; schedule: Schedule; model: string | null; enabled: boolean;
  next_run_at: number | null; last_run_at: number | null; created_at: number; runs: number; browser: BrowserPref;
  memory: boolean; email: boolean; wait_since: number | null; retries: number; last: Last; pending: number;
  engine: Engine; sid: string | null; relogin: string | null; effort?: string | null;
  /** true: tự gửi ra ngoài; false: chờ duyệt từng lần; null: việc có từ trước khi có lựa chọn này. acts: trang web việc
   *  này được bấm và gõ. */
  send: boolean | null; acts: string[];
};
// chat: đoạn chat máy chủ đã tạo cho kết quả (mở ra hỏi tiếp được).
export type Item = {
  run: string; task: string; title: string; at: number; read: boolean; status: string; text: string; error?: string;
  kind?: "task" | "notice" | "action"; link?: string; note?: string; model?: string; proposals?: number;
  waiting?: number; chat?: number; orch?: OrchState; relogin?: boolean;
  /** line: câu đầu của kết quả; end: lúc chạy xong; did: việc đã làm ra bên ngoài; used: đã dùng những gì. Kết quả cũ
   *  có thể thiếu, thiếu thì giao diện bỏ dòng đó. */
  line?: string; end?: number; did?: string[]; used?: Used[];
};
/** Mở kết quả thành đoạn chat: chat = đoạn chat máy chủ đã tạo; chưa có (kết quả cũ) thì dựng đoạn chat mới từ chữ
 *  của kết quả. */
export type OpenChat = (title: string, text: string, chat?: number, art?: string) => void;
export type Proposal = {
  id: string; task: string | null; taskTitle: string | null; run: string | null;
  kind: "skill" | "action" | "site" | "tool"; title: string; summary: string; payload: Record<string, unknown>;
  status: "pending" | "running" | "done" | "failed" | "rejected" | "unsure"; result: string | null; at: number;
  decidedAt: number | null;
};
export type Plan = {
  title: string; prompt: string; schedule: Schedule; browser: BrowserPref; engine: Engine; approvals: string[];
  needs: string[];
};
export type RunEv = { seq: number; at: number; kind: string; text: string };

/** Thứ đang mở ở khung đọc. at: mốc của lần chạy, giúp tải lần cũ không còn trong danh sách. */
export type Sel = null | { k: "run"; id: string; at?: number } | { k: "need"; id: string }
  | { k: "job"; id: string; part?: "model" } | { k: "new" };
/** Một việc cần người dùng, cùng quy tắc với số ở thanh bên (server/tasks.ts, needsCount). */
export type Need = {
  id: string; kind: Proposal["kind"] | "login" | "chrome" | "error"; at: number; title: string; line: string;
  /** busy: đã đồng ý, Synchro đang làm; bad: đã đồng ý nhưng công cụ báo lỗi. */
  busy?: boolean; bad?: boolean;
  p?: Proposal; item?: Item; task?: Task; tasks?: Task[]; plan?: string;
};
/** Dữ liệu trang đưa cho khung đọc. */
export type ReadData = {
  items: Item[]; tasks: Task[]; needs: Need[]; proposals: Proposal[]; sending: ReadonlySet<string>;
  /** Lần chạy đang mở: undefined là đang tải, null là không còn. again: chưa tải được, gọi để thử lại. */
  run?: Item | null; again?: () => void;
};
/** Việc khung đọc nhờ trang làm; mỗi hàm tự báo lỗi, tự tải lại danh sách. */
export type Act = {
  say: (m: string) => void; reload: () => Promise<void>;
  run: (t: Task) => Promise<void>; stop: (run: string) => Promise<void>; flip: (t: Task) => Promise<void>;
  del: (t: Task) => void;
  /** Trả về máy chủ đã ghi chưa. */
  read: (runs: string[], on?: boolean) => Promise<boolean>; remove: (runs: string[]) => Promise<void>;
  openChat: (x: Item, art?: string) => void;
  /** Chỉ hiện kết quả của một việc ở danh sách. */
  only: (task: string) => void;
  /** Đã quyết xong một mục: mở lượt vừa chạy, không có thì mở mục kế. */
  settled: (id: string, run?: string) => void;
  /** Đã tạo việc mới. ran: lượt đầu đang chạy. */
  made: (t: Task, ran: boolean) => void;
};
