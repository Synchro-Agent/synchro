// Thư mục kết nối bền theo đoạn chat (chỉ trong Synchro Desktop, tải chậm cùng hàng thư mục dưới ô soạn tin): quét
// lại thư mục trên máy (desk.scanFolders), gửi bản quét lên máy chủ (/api/chats/folders) để kết nối đi theo đoạn chat
// và model nhận phần đổi ở lượt kế tiếp, giữ trạng thái cho hàng thư mục (số tệp, lúc quét, "3 tệp mới").
// Đoạn chat nháp ("new:…") chưa có id trên máy chủ: chỉ quét trên máy; tin đầu gửi đi thì quyền đổi sang id thật và
// lần đồng bộ sau kết nối nó với máy chủ. Đoạn chat ẩn danh không bao giờ lên máy chủ (chatsync.ts), nên thư mục của
// nó cũng chỉ ở trên máy: không gửi bản quét nào, xóa đoạn chat là không còn gì ở đâu.
"use client";
import type { FolderView } from "../../shared/desktop/folderscan";
import type { FolderChip, FolderScan } from "../../shared/desktop/webapi";
import { desk } from "./bridge";

export type { FolderView };
// here: thư mục đã cấp trên máy này. stale: máy chủ nhớ đoạn chat này dùng thư mục trên máy này nhưng máy không còn
// quyền (đã gỡ trong Cài đặt, cài lại app): bấm chọn lại. other: thư mục trên một máy Mac khác của tài khoản.
export type FolderRow = {
  kind: "here" | "stale" | "other";
  id: string;
  name: string;
  path: string;
  mode: "ro" | "rw";
  secrets: boolean;
  device: string;
  deviceName: string;
  files: number | null;
  truncated: boolean;
  at: number | null;
  error?: string;
  // Máy chủ không nhận thư mục này (đoạn chat đã đủ 8 thư mục, tài khoản giữ quá nhiều): chip báo "chưa lưu".
  refused?: "limit" | "full";
  fresh: { added: number; changed: number; removed: number };
};
export type FolderState = { rows: FolderRow[]; device: string | null; busy: boolean; at: number };

const NONE = { added: 0, changed: 0, removed: 0 };
const isChat = (c: string) => /^(code-)?\d{1,16}$/.test(c);
const states = new Map<string, FolderState>();
const subs = new Map<string, Set<(s: FolderState) => void>>();
const running = new Map<string, Promise<FolderState>>();
const again = new Set<string>();
// Thư mục vừa ngắt kết nối ("máy/id"): lần đồng bộ đang chạy dở (đã đọc danh sách thư mục trên máy trước lúc ngắt)
// không được gửi lại nó lên máy chủ hay vẽ lại nó. Chỉ bỏ khỏi danh sách khi người dùng kết nối lại đúng thư mục đó.
const dropped = new Set<string>();
// Đoạn chat ẩn danh: chỉ quét trên máy, không gửi gì lên máy chủ.
const localOnly = new Set<string>();
// Đoạn chat vừa tạo chưa kịp lên máy chủ: thử kết nối lại sau ít giây, vài lần.
const RETRY_MS = [3000, 8000, 20000];
const retries = new Map<string, number>();

/**
 * Đoạn chat ẩn danh thì thư mục chỉ ở trên máy (gọi trước lần đồng bộ của đoạn chat đó). Một đoạn chat không bao giờ
 * thôi ẩn danh, nên chỉ đánh dấu thêm: một lần vẽ chưa kịp biết cờ không mở lại đường lên máy chủ.
 */
export function setLocalOnly(chat: string, on: boolean) {
  if (on) localOnly.add(chat);
}
/** Người dùng vừa kết nối (lại) thư mục: lần đồng bộ sau được gửi nó lên máy chủ. */
export function undrop(id: string) {
  for (const k of dropped) if (k.endsWith(`/${id}`)) dropped.delete(k);
}

export function folderState(chat: string): FolderState | null {
  return states.get(chat) ?? null;
}
export function onFolderState(chat: string, f: (s: FolderState) => void): () => void {
  let set = subs.get(chat);
  if (!set) subs.set(chat, (set = new Set()));
  set.add(f);
  return () => {
    set.delete(f);
  };
}
function put(chat: string, s: FolderState) {
  states.set(chat, s);
  for (const f of subs.get(chat) ?? []) f(s);
}
function busy(chat: string, on: boolean) {
  const s = states.get(chat);
  if (s && s.busy !== on) put(chat, { ...s, busy: on });
}

// code: lý do máy chủ trả về ("chat": đoạn chat chưa lên máy chủ, "limit": đủ 8 thư mục, "full": tài khoản giữ quá
// nhiều).
class ApiError extends Error {
  constructor(msg: string, readonly status: number, readonly code?: string) {
    super(msg);
  }
}
async function api<T>(method: string, q: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/chats/folders${q}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await r.json().catch((e: unknown) => {
    console.warn("[folders] trả lời không phải JSON:", r.status, e);
    return null;
  })) as (T & { error?: string; code?: string }) | null;
  if (!r.ok || !j) throw new ApiError(j?.error ?? `HTTP ${r.status}`, r.status, j?.code);
  return j;
}
const forgetFolder = (chat: string, dev: string, id: string) =>
  api("DELETE", `?conv=${chat}&device=${encodeURIComponent(dev)}&id=${encodeURIComponent(id)}`);
const isDropped = (dev: string, id: string) => dropped.has(`${dev}/${id}`);

async function deviceId(): Promise<string | null> {
  try {
    return (await desk()?.status())?.device?.id ?? null;
  } catch (e) {
    console.warn("[folders] trạng thái máy:", e);
    return null;
  }
}

const fromScan = (c: FolderChip, s: FolderScan | undefined, dev: string): FolderRow => ({
  kind: "here", id: c.id, name: c.name, path: c.path, mode: c.mode, secrets: !!c.secrets, device: dev,
  deviceName: "", files: s && !s.error ? s.entries.length : null, truncated: !!s?.truncated, at: s?.at ?? null,
  ...(s?.error ? { error: s.error } : {}), fresh: NONE,
});
const fromView = (v: FolderView, kind: FolderRow["kind"]): FolderRow => ({
  kind, id: v.id, name: v.name, path: v.path, mode: v.mode, secrets: v.secrets, device: v.device,
  deviceName: v.deviceName, files: v.files, truncated: v.truncated, at: v.at, fresh: v.fresh,
});

// Lần đồng bộ trọn vẹn gần nhất của mỗi đoạn chat: dấu của bản quét đã nằm trên máy chủ, và lúc xong. Lúc gửi tin chỉ
// quét lại trên máy rồi so dấu; khác một tệp là gửi lại như thường.
const synced = new Map<string, { mark: string; at: number }>();
// Quá chừng này thì hỏi lại máy chủ dù dấu không đổi: thư mục có thể vừa bị ngắt từ máy khác.
const SYNCED_MS = 60_000;
const markOf = (local: FolderChip[], scans: FolderScan[]) =>
  JSON.stringify([local, scans.map((s) => [s.id, s.error, s.truncated, s.entries])]);

async function run(chat: string): Promise<FolderState> {
  const d = desk();
  if (!d) return { rows: [], device: null, busy: false, at: Date.now() };
  busy(chat, true);
  const dev = await deviceId();
  const local = await d.folders(chat);
  const scans = d.scanFolders ? await d.scanFolders(chat) : [];
  const byId = new Map(scans.map((s) => [s.id, s]));
  const rows: FolderRow[] = local.map((c) => fromScan(c, byId.get(c.id), dev ?? ""));
  synced.delete(chat);
  if (!isChat(chat) || !dev || localOnly.has(chat)) return { rows, device: dev, busy: false, at: Date.now() };
  try {
    const { rows: full, whole } = await withServer(chat, dev, local, byId, rows);
    if (whole) {
      if (synced.size > 50) synced.clear();
      synced.set(chat, { mark: markOf(local, scans), at: Date.now() });
    }
    return { rows: full, device: dev, busy: false, at: Date.now() };
  } catch (e) {
    // Máy chủ không trả lời (mạng chập chờn): hàng thư mục vẫn có số tệp của lần quét trên máy.
    console.warn("[folders] máy chủ:", e);
    return { rows, device: dev, busy: false, at: Date.now() };
  }
}

/** Kết nối thư mục chưa có trên máy chủ, gửi bản quét, ghép trạng thái máy chủ (tệp mới, máy khác, cần chọn lại). */
async function withServer(
  chat: string, dev: string, local: FolderChip[], byId: Map<string, FolderScan>, base: FolderRow[],
): Promise<{ rows: FolderRow[]; whole: boolean }> {
  const { folders } = await api<{ folders: FolderView[] }>("GET", `?conv=${chat}`);
  const known = new Map(folders.filter((v) => v.device === dev).map((v) => [v.id, v]));
  const refused = new Map<string, FolderRow["refused"]>();
  let early = false;
  const sent = await Promise.all(local.map(async (c): Promise<FolderView | null> => {
    try {
      const k = known.get(c.id);
      // Ngắt kết nối trong lúc lần này đang quét: không gửi lại (sẽ dựng lại dòng và danh sách tệp vừa xóa).
      if (isDropped(dev, c.id)) return null;
      // Đổi chỗ làm việc (tách bản riêng, nhập về) giữ id mà khác đường dẫn: gửi lại để máy chủ nói đúng chỗ.
      if (!k || k.path !== c.path) await api("POST", "", { conv: chat, device: dev, folder: c });
      // Cờ tệp bí mật do app giữ (người dùng đồng ý trong hộp gốc): máy chủ lọc bản quét theo cờ của nó, nên phải khớp.
      if (k && k.secrets !== !!c.secrets) {
        await api("PATCH", "", { conv: chat, device: dev, id: c.id, secrets: !!c.secrets });
      }
      const s = byId.get(c.id);
      // Thư mục không còn trên máy: giữ bản quét cũ trên máy chủ, hàng thư mục báo cho người dùng chọn lại.
      if (!s || s.error) return folders.find((v) => v.id === c.id && v.device === dev) ?? null;
      if (isDropped(dev, c.id)) return null;
      const r = await api<{ folder: FolderView }>("PUT", "", {
        conv: chat, device: dev, id: c.id, entries: s.entries, truncated: s.truncated,
      });
      return r.folder;
    } catch (e) {
      if (e instanceof ApiError && (e.code === "limit" || e.code === "full")) refused.set(c.id, e.code);
      else if (e instanceof ApiError && e.code === "chat") early = true;
      else console.warn("[folders] đồng bộ thư mục", c.name, e);
      return null;
    }
  }));
  const mine = new Set(local.map((c) => c.id));
  // Đã ngắt trên máy mà lúc đó máy chủ không trả lời: xóa nốt.
  await Promise.all(folders.filter((v) => v.device === dev && !mine.has(v.id) && isDropped(dev, v.id))
    .map((v) => forgetFolder(chat, dev, v.id).catch((e: unknown) => {
      early = true;
      console.warn("[folders] xóa thư mục đã ngắt", v.name, e);
    })));
  if (early) retryLater(chat);
  else retries.delete(chat);
  // Quyền trên máy này đã mất (gỡ trong Cài đặt của app, cài lại app): máy chủ bỏ danh sách tệp, chỉ giữ tên để hiện
  // "cần chọn lại". Thư mục vừa ngắt kết nối đã bị xóa hẳn, không đụng tới.
  await Promise.all(folders.filter((v) => v.device === dev && !mine.has(v.id) && v.at !== null
    && !isDropped(dev, v.id)).map(async (v) => {
    try {
      const r = await api<{ folder: FolderView }>("PATCH", "", { conv: chat, device: dev, id: v.id, forget: true });
      Object.assign(v, r.folder);
    } catch (e) {
      console.warn("[folders] bỏ danh sách tệp của thư mục mất quyền", v.name, e);
    }
  }));
  const rows = local.map((c, i): FolderRow => {
    const v = sent[i];
    const b = base[i];
    const no = refused.get(c.id);
    if (no) return { ...b, refused: no };
    return v ? { ...fromView(v, "here"), name: c.name, path: c.path, mode: c.mode, secrets: !!c.secrets,
      ...(b.error ? { error: b.error, files: null } : {}) } : b;
  });
  for (const v of folders) {
    if (isDropped(v.device, v.id)) continue;
    if (v.device === dev && !mine.has(v.id)) rows.push(fromView(v, "stale"));
    else if (v.device !== dev) rows.push(fromView(v, "other"));
  }
  // whole: mọi thư mục trên máy đều đã có bản quét mới trên máy chủ.
  return { rows, whole: !early && sent.every((v, i) => !!v && !base[i].error) };
}

function retryLater(chat: string) {
  const n = retries.get(chat) ?? 0;
  if (n >= RETRY_MS.length) return;
  retries.set(chat, n + 1);
  setTimeout(() => {
    // Lỗi đã được ghi trong syncFolders; lần thử này không ai chờ.
    void syncFolders(chat).catch(() => undefined);
  }, RETRY_MS[n]);
}
const visible = (s: FolderState): FolderState =>
  ({ ...s, rows: s.rows.filter((r) => !isDropped(r.device, r.id)) });

/**
 * Quét lại và đồng bộ thư mục của đoạn chat. Lần gọi trong lúc đang chạy không chạy chồng: chờ lần đang chạy rồi chạy
 * đúng một lần nữa (thư mục vừa thêm hay tệp vừa đổi không bị bỏ sót).
 */
export function syncFolders(chat: string): Promise<FolderState> {
  const cur = running.get(chat);
  if (cur) {
    again.add(chat);
    return cur.then(() => running.get(chat) ?? syncFolders(chat));
  }
  const p = run(chat)
    .then((s) => {
      const v = visible(s);
      put(chat, v);
      return v;
    })
    .catch((e: unknown) => {
      console.warn("[folders] đồng bộ:", e);
      busy(chat, false);
      throw e;
    })
    .finally(() => {
      running.delete(chat);
      // Lỗi của lần chạy lại đã được ghi ở nhánh catch phía trên; không ai chờ lần chạy này.
      if (again.delete(chat)) void syncFolders(chat).catch(() => undefined);
    });
  running.set(chat, p);
  return p;
}

/**
 * Trước khi gửi một lượt: quét lại để máy chủ có phần đổi mới nhất cho model. Chờ tối đa 4 giây (thư mục rất lớn trên
 * ổ mạng), quá thì lượt vẫn đi, lần quét chạy tiếp ở nền. Dòng "3 tệp mới" chưa tắt ở đây: máy chủ chỉ coi phần đổi là
 * model đã thấy khi lượt trả lời xong (afterTurn đọc lại).
 */
export async function syncBeforeTurn(chat: string, incognito = false): Promise<void> {
  const d = desk();
  setLocalOnly(chat, incognito);
  if (!d?.scanFolders || !(await d.folders(chat)).length) return;
  const done = freshen(chat).then(() => true, () => false);
  await Promise.race([done, new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
}
/** Chờ nốt lần đồng bộ đang chạy (bắt đầu từ lúc gõ), quét lại trên máy; không tệp nào đổi thì máy chủ đã có đúng bản
 *  này, khỏi gửi lại. Có đổi, hay lần trước chưa trọn, thì đồng bộ như thường. */
async function freshen(chat: string): Promise<unknown> {
  await running.get(chat)?.catch(() => undefined);
  const d = desk(), was = synced.get(chat);
  if (d?.scanFolders && was && Date.now() - was.at < SYNCED_MS) {
    const [local, scans] = await Promise.all([d.folders(chat), d.scanFolders(chat)]);
    if (synced.get(chat) === was && markOf(local, scans) === was.mark) return;
  }
  return syncFolders(chat);
}
// Lần gõ gần nhất đã mở đồng bộ: mất mạng thì mỗi phím không mở thêm một lần quét.
let typed = { chat: "", at: 0 };
/** Người dùng bắt đầu gõ: đồng bộ sẵn để lúc gửi chỉ còn phần đổi sau đó. Không lặp lại khi bản gần nhất còn mới. */
export function syncWhileTyping(chat: string) {
  const last = Math.max(synced.get(chat)?.at ?? 0, typed.chat === chat ? typed.at : 0);
  if (running.has(chat) || Date.now() - last < SYNCED_MS / 2) return;
  typed = { chat, at: Date.now() };
  void syncFolders(chat).catch(() => undefined);
}

/**
 * Lượt vừa xong: đồng bộ lại để dòng "3 tệp mới" theo đúng máy chủ (tắt nếu model đã được báo, còn nếu lượt lỗi hay
 * không qua máy Mac), và để đoạn chat vừa tạo (đã lên máy chủ trong lúc trả lời) có kết nối ngay.
 */
export async function afterTurn(chat: string): Promise<void> {
  const d = desk();
  if (!d?.scanFolders || !(await d.folders(chat)).length) return;
  await syncFolders(chat);
}

/** Chờ lần đồng bộ đang chạy (và lần chạy lại nó đã hẹn) của đoạn chat xong hẳn. */
async function settle(chat: string) {
  for (let i = 0; i < 5; i++) {
    const p = running.get(chat);
    if (!p) return;
    // Lần đồng bộ lỗi đã được ghi trong syncFolders; ở đây chỉ cần nó dừng.
    await p.catch(() => undefined);
  }
}

/** Ngắt kết nối: gỡ quyền trên máy (nếu còn) và xóa bản quét trên máy chủ. */
export async function disconnectFolder(chat: string, row: FolderRow): Promise<void> {
  const d = desk();
  // Chip bấm ngay khi trang vừa mở (trước lần đồng bộ đầu) chưa có id máy: hỏi app, nếu không máy chủ vẫn giữ thư mục
  // và lần đồng bộ sau vẽ lại nó thành "cần chọn lại".
  const dev = row.device || (row.kind === "here" ? await deviceId() : null) || "";
  if (dropped.size > 200) dropped.clear();
  dropped.add(`${dev}/${row.id}`);
  const s0 = states.get(chat);
  if (s0) put(chat, visible(s0));
  // Lần đồng bộ đang chạy có thể đã gửi POST / PUT cho thư mục này: chờ nó xong rồi mới xóa, để lệnh xóa là lệnh cuối.
  await settle(chat);
  try {
    // Quyền trên máy trước: chính nó cho model đọc và ghi thư mục, nên phải mất ngay cả khi máy chủ không trả lời.
    // Hàng thư mục đồng bộ lại ngay sau đó không vẽ lại chip vì thư mục đang nằm trong dropped.
    if (row.kind === "here") await d?.removeFolder(chat, row.id);
    if (isChat(chat) && dev && !localOnly.has(chat)) {
      await forgetFolder(chat, dev, row.id).catch((e: unknown) => {
        if (row.kind !== "here") throw e;
        // Máy đã thôi cấp quyền, máy chủ còn nhớ tên: lần đồng bộ sau xóa nốt (withServer).
        console.warn("[folders] máy chủ chưa xóa được thư mục", row.name, e);
        retryLater(chat);
      });
    }
  } catch (e) {
    // Chưa ngắt được thì chip phải quay lại để người dùng bấm lần nữa.
    dropped.delete(`${dev}/${row.id}`);
    const now = states.get(chat);
    if (now && !now.rows.some((r) => r.id === row.id && r.device === dev)) {
      put(chat, { ...now, rows: [...now.rows, { ...row, device: dev }] });
    }
    throw e;
  }
  const s = states.get(chat);
  if (s) put(chat, { ...s, rows: s.rows.filter((r) => !(r.id === row.id && r.device === dev)) });
}

/** Cho thấy / thôi thấy tệp bí mật: máy Mac hỏi bằng hộp gốc khi bật; máy chủ nhận cờ ở lần đồng bộ ngay sau. */
export async function setSecrets(chat: string, row: FolderRow, on: boolean): Promise<boolean> {
  const d = desk();
  if (!d?.setFolderSecrets) return false;
  const yes = await d.setFolderSecrets(chat, row.id, on);
  if (!yes) return false;
  // Lần đồng bộ ghi cờ mới lên máy chủ (withServer) rồi mới gửi bản quét theo cờ đó.
  await syncFolders(chat);
  return true;
}
