// Lượt chat biết máy Mac có những công cụ nào (manifest do chính máy khai), và chạy một công cụ trên máy: dựng
// CallEnvelope, ký HMAC bằng callKey của kết nối hiện tại, gửi qua dịch vụ chuyển tiếp, chờ kết quả (kể cả lúc người
// dùng đang duyệt trên máy Mac). Máy chủ không bao giờ quyết thay việc duyệt: mọi quyết định nằm ở máy Mac.
import "server-only";
import crypto from "node:crypto";
import { signEnvelope } from "../../shared/desktop/canon";
import type {
  CallEvent, CallOrigin, CallResult, DeskImage, DeskManifest, DeskPerm,
} from "../../shared/desktop/protocol";
import { DESK_LIMITS, isConvId, isDeskPerm } from "../../shared/desktop/protocol";
import type { UserRow } from "../authstore";
import { callKeyFor, desktopAllowed, deviceRow, noteRemote } from "./devices";
import { takeFolderChanges, type FolderChanges } from "./folders";
import { relayCall, relayManifest, relayStatus } from "./relay";
import { DESKTOP_RULES } from "./rules";

export type DeskTool = { name: string; description: string; input_schema: Record<string, unknown> };
export type DeskTurn = {
  uid: string;
  device: string;
  name: string;
  origin: CallOrigin;
  turn: string;
  tools: DeskTool[];
  /** Coi phần đổi thư mục đã báo trong lời nhắc của lượt này là model đã thấy: chỉ gọi khi lượt trả lời xong. */
  seen: () => void;
  names: Set<string>;
  readOnly: Set<string>;
  labels: Map<string, string>;
  rules: string;
  paused: boolean;
  /** Máy Mac nói phiên này đang ở Toàn quyền (người dùng bật trên máy); thiếu hoặc không rõ: không. */
  full: boolean;
  /** Phần của manifest để nơi gọi tự viết lời nhắc riêng (lượt của Levitate, server/desktop/codeturn.ts). */
  folders: DeskManifest["folders"];
  draft: string;
  tree: string;
  changes: string;
};

/**
 * Công cụ desktop cho lượt này, hoặc null. origin: "desktop" khi lượt gửi từ chính cửa sổ desktop (phiên đăng nhập tạo
 * qua Synchro Desktop), "remote" từ thiết bị khác, "task" việc tự động. Lượt không do desktop gửi chỉ dùng máy đã bật
 * "Cho phép từ thiết bị khác" (máy tự báo, máy cũng tự kiểm lại). chrome(): lượt có công cụ browser_* và tiện ích
 * Synchro đang dùng được, để hướng dẫn chỉ đúng công cụ cho việc trong Chrome; chỉ hỏi khi có máy Mac để dùng.
 */
export async function desktopTurn(
  u: UserRow,
  body: { desktop?: unknown },
  conv: string | undefined,
  origin: CallOrigin,
  chrome: () => Promise<boolean> = async () => false,
): Promise<DeskTurn | null> {
  if (!desktopAllowed(u)) return null;
  // Mã đoạn chat dựng thư mục nháp và khóa quyền trên máy Mac: mã lạ ("..", "/") không bao giờ được gửi đi.
  if (conv !== undefined && !isConvId(conv)) return null;
  const want =
    body.desktop && typeof body.desktop === "object" ? String((body.desktop as { device?: unknown }).device ?? "") : "";
  if (!want && origin === "desktop") return null;
  const live = await relayStatus(u.id);
  const pick = want
    ? live.find((l) => l.id === want)
    : live.filter((l) => l.remote).sort((a, b) => b.since - a.since)[0];
  if (!pick) return null;
  if (origin !== "desktop" && !pick.remote) return null;
  const row = deviceRow(u.id, pick.id);
  if (!row || !callKeyFor(row)) return null;
  if (!!row.remote !== pick.remote) noteRemote(u.id, row.id, pick.remote);
  const [m, viaExt] = await Promise.all([relayManifest(u.id, row.id, conv ?? null, origin), chrome()]);
  if (!m) return null;
  // Thư mục đã kết nối có gì mới từ lượt trước: chỉ báo khi lượt này đọc được máy, để máy tạm dừng không làm model lỡ
  // mất phần đổi. Coi như đã thấy thì để tới lúc lượt trả lời xong (DeskTurn.seen).
  const changes = m.state === "online" ? folderChanges(u.id, conv, row.id) : NO_FOLDER_CHANGES;
  return fromManifest(u.id, row.id, row.name, origin, m, viaExt, changes);
}

const NO_FOLDER_CHANGES: FolderChanges = { text: "", commit: () => undefined };
function folderChanges(uid: string, conv: string | undefined, device: string): FolderChanges {
  try {
    const c = takeFolderChanges(uid, conv, device);
    return {
      text: c.text,
      commit: () => {
        try {
          c.commit();
        } catch (e) {
          // Không ghi được: lượt sau báo lại cùng phần đổi, không mất gì.
          console.error("[desktop] ghi phần đổi thư mục đã báo:", e);
        }
      },
    };
  } catch (e) {
    // Bảng thư mục lỗi không được làm hỏng cả lượt: model vẫn tự xem thư mục bằng fs_list.
    console.error("[desktop] phần đổi của thư mục:", e);
    return NO_FOLDER_CHANGES;
  }
}

function fromManifest(
  uid: string, device: string, name: string, origin: CallOrigin, m: DeskManifest, chrome: boolean,
  changes: FolderChanges = NO_FOLDER_CHANGES,
): DeskTurn {
  const paused = m.state !== "online";
  const defs = paused ? [] : m.tools.slice(0, DESK_LIMITS.directTools);
  const tools = defs.map((t) => ({
    name: t.name,
    description: t.description.slice(0, 4000),
    input_schema: t.input_schema,
  }));
  const tree = m.tree.slice(0, 8 * 1024);
  const rules = DESKTOP_RULES({
    name: m.device.name || name,
    tree,
    draft: m.draft,
    paused,
    origin,
    chrome,
    folders: m.folders.map((f) => ({ name: f.name, path: f.path, mode: f.mode })),
    tools: defs.map((t) => t.name),
    changes: changes.text,
  });
  return {
    uid,
    device,
    name: m.device.name || name,
    origin,
    turn: crypto.randomBytes(8).toString("base64url"),
    tools,
    seen: changes.commit,
    rules,
    paused,
    full: !paused && origin === "desktop" && m.full === true,
    folders: m.folders,
    draft: m.draft,
    tree,
    changes: changes.text,
    names: new Set(defs.map((t) => t.name)),
    readOnly: new Set(defs.filter((t) => t.readOnly).map((t) => t.name)),
    labels: new Map(defs.map((t) => [t.name, t.label])),
  };
}

/** Nhãn bước trong chat: "Đọc tệp {path}" → "Đọc tệp báo cáo.xlsx" (cắt gọn đường dẫn dài). */
export function deskLabel(d: DeskTurn, name: string, input: Record<string, unknown>) {
  const tpl = d.labels.get(name) || `Dùng ${name}`;
  return tpl
    .replace(/\{(\w+)\}/g, (_m, k: string) => {
      const v = input?.[k];
      const s = typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v);
      return s.length > 80 ? `…${s.slice(-77)}` : s;
    })
    .trim();
}

// taint: máy Mac báo kết quả là nội dung bên ngoài. perm: quyền macOS người dùng đã từ chối.
export type DeskRun = { content: string; is_error: boolean; images: DeskImage[]; taint?: boolean; perm?: DeskPerm };

/** Chạy một công cụ trên máy Mac. onWait: thẻ duyệt đang chờ người dùng trên máy (hiện dòng ghi chú trong chat). */
export async function runDesktopTool(
  d: DeskTurn,
  conv: string | null,
  tool: string,
  input: Record<string, unknown>,
  o: {
    taint: boolean;
    signal?: AbortSignal;
    budgetMs?: number;
    onWait?: (title: string) => void;
    onProgress?: (t: string) => void;
  },
): Promise<DeskRun> {
  if (conv !== null && !isConvId(conv)) return { content: "Mã đoạn chat không hợp lệ.", is_error: true, images: [] };
  const row = deviceRow(d.uid, d.device);
  const k = row && callKeyFor(row);
  if (!k) return { content: "Máy Mac này đã bị gỡ khỏi Synchro hoặc chưa kết nối lại.", is_error: true, images: [] };
  const now = Date.now();
  const env = signEnvelope(k.key, {
    v: 1,
    id: crypto.randomBytes(12).toString("base64url"),
    uid: d.uid,
    device: d.device,
    conv,
    turn: d.turn,
    origin: d.origin,
    tool,
    input,
    taint: o.taint,
    iat: now,
    exp: now + 2 * 60_000,
  });
  // Thời gian chờ: hạn duyệt 10 phút cộng thời gian chạy (shell_run tới 10 phút), trong phần còn lại của lượt.
  const timeout = Math.min(o.budgetMs ?? 25 * 60_000, DESK_LIMITS.approvalWaitMs + 11 * 60_000);
  const onEvent = (e: CallEvent) => {
    if (e.t === "wait") o.onWait?.(e.title);
    else if (e.t === "progress") o.onProgress?.(e.text);
  };
  const r: CallResult = await relayCall(d.uid, d.device, env, timeout, onEvent, o.signal);
  if (!r.ok) return { content: `[${r.code}] ${r.message}`, is_error: true, images: [] };
  const images = (r.images ?? []).slice(0, DESK_LIMITS.images);
  return {
    content: r.content,
    is_error: !!r.isError,
    images,
    ...(r.taint ? { taint: true } : {}),
    // Máy Mac tự khai: chỉ nhận đúng dạng (kind cố định, tên app ngắn) trước khi đưa vào nhật ký lượt.
    ...(isDeskPerm(r.perm) ? { perm: { kind: r.perm.kind, ...(r.perm.app ? { app: r.perm.app } : {}) } } : {}),
  };
}
