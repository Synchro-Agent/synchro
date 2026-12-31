// Trộn hai bản của cùng một đoạn chat (hai thẻ, hai thiết bị cùng viết). Hàm thuần, dùng ở cả trình duyệt
// (chatsync.ts, chatidb.ts) và máy chủ (chatstore.ts). Luật gốc: không bao giờ tự bỏ một tin của người dùng. Một tin
// chỉ biến mất khi có bằng chứng người dùng đã bỏ nó: máy này ghi lại việc bỏ (cut), hoặc máy chủ từng có tin đó mà
// nay không còn (seen).

export type MergeMsg = {
  role?: string; text?: string; time?: number; dur?: number; steer?: boolean; seq?: number; files?: unknown[];
  run?: string; failed?: boolean; parts?: unknown[]; outs?: unknown[];
};
type Compact = { upto: number } & Record<string, unknown>;
export type MergeChat = { id: number; msgs: MergeMsg[]; compact?: Compact; critic?: Record<string, unknown> };
/** Các trường ngoài tin nhắn người dùng đổi được: tên, ghim, dự án, thẻ. */
const FIELDS = ["title", "named", "pinned", "project", "tags", "archived"] as const;
export type Fields = Partial<Record<(typeof FIELDS)[number], unknown>>;
/** Giá trị các trường đó của một bản (vắng thì null, để lưu và so được qua JSON). */
export const fieldsOf = (c: object): Fields =>
  Object.fromEntries(FIELDS.map((k) => [k, (c as Record<string, unknown>)[k] ?? null]));
/** upd: bản máy chủ mà phần sửa ở đây dựa vào (0: không biết); users: tin người dùng của bản đó; cut: tin đã bỏ ở đây
 * từ đó; fields: tên, ghim… của bản đó (để biết bên nào đã đổi chúng). */
export type EditBase = { upd: number; users: string[]; cut: string[]; fields?: Fields };

/**
 * Khóa của một tin người dùng. Mốc giờ là đủ: sửa tin tạo tin mới có mốc mới. Tin nhắn thêm giữa lượt thì mỗi thiết
 * bị đang xem tự đóng dấu giờ của mình, nên nhận ra nó bằng số thứ tự bước ở máy chủ kèm chữ.
 */
export function userKey(m: MergeMsg) {
  const text = (m.text ?? "").slice(0, 60);
  if (m.steer && m.seq) return `s${m.seq}:${text}`;
  return m.time ? String(m.time) : `t:${text}`;
}
export const userKeys = (msgs: readonly MergeMsg[] | undefined) =>
  (msgs ?? []).filter((m) => m?.role === "user").map(userKey);

/** next thiếu tin người dùng mà have đang có. */
export function dropsUserMsgs(have: { msgs?: MergeMsg[] }, next: { msgs?: MergeMsg[] }) {
  const kept = new Set(userKeys(next.msgs));
  return userKeys(have.msgs).some((k) => !kept.has(k));
}

type Turn = { key: string; time: number; msgs: MergeMsg[] };
// Một lượt: tin người dùng cùng mọi thứ theo sau nó (câu trả lời, tin nhắn thêm đã ghép vào lượt).
function turnsOf(msgs: readonly MergeMsg[]) {
  const pre: MergeMsg[] = [], turns: Turn[] = [];
  for (const m of msgs) {
    if (m.role === "user" && (!m.steer || !turns.length)) turns.push({ key: userKey(m), time: m.time ?? 0, msgs: [m] });
    else if (turns.length) turns[turns.length - 1].msgs.push(m);
    else pre.push(m);
  }
  return { pre, turns };
}
const steersOf = (t: Turn) => new Set(userKeys(t.msgs.slice(1)));
/** Bỏ các lượt có tin người dùng mang khóa trong keys (cả câu trả lời của chúng). */
export function withoutTurns<M extends MergeMsg>(msgs: readonly M[], keys: ReadonlySet<string>): M[] {
  const { pre, turns } = turnsOf(msgs);
  return [...pre, ...turns.filter((t) => !keys.has(t.key)).flatMap((t) => t.msgs)] as M[];
}

// Lúc câu trả lời của lượt bắt đầu chạy: time là lúc xong (hoặc lúc bắt đầu khi còn đang chạy), dur là chạy trong bao
// lâu.
const began = (t: Turn) => {
  const m = t.msgs[t.msgs.length - 1];
  return m.role === "user" ? 0 : (m.time ?? 0) - (m.dur ?? 0);
};
/**
 * Lượt đã bị bỏ ở nơi khác (cut: khóa → lúc bỏ) mà ở đây người dùng cho chạy lại SAU lúc bỏ: câu trả lời đó là thứ vừa
 * được hỏi, không phải bản cũ còn sót. Đóng dấu giờ mới cho tin người dùng để nó thành một lượt mới, như vừa gửi lại:
 * lần bỏ chỉ còn nói về bản cũ. Trả lại đúng msgs khi không có lượt nào như thế.
 */
export function renewTurns<M extends MergeMsg>(
  msgs: readonly M[], cut: Readonly<Record<string, number>>,
): readonly M[] {
  const { pre, turns } = turnsOf(msgs);
  const again = (t: Turn) => t.key in cut && began(t) > cut[t.key];
  if (!turns.some(again)) return msgs;
  const fresh = (t: Turn) => (again(t) ? [{ ...t.msgs[0], time: began(t) }, ...t.msgs.slice(1)] : t.msgs);
  return [...pre, ...turns.flatMap(fresh)] as M[];
}

// Câu trả lời nào đầy đủ hơn: xong hẳn > lỗi > đang chạy dở / trống; cùng mức thì bản mới hơn, rồi dài hơn.
function rank(t: Turn): number[] {
  const m = t.msgs[t.msgs.length - 1];
  if (!m || m.role === "user") return [0, 0, 0];
  const some = !!(m.text?.trim() || m.parts?.length || m.outs?.length);
  return [m.run ? (some ? 1 : 0) : m.failed ? 2 : some ? 3 : 0, m.time ?? 0, m.text?.length ?? 0];
}
/** Nội dung của một lượt cả hai bên đều có. null: mỗi bên có tin nhắn thêm mà bên kia không có, không chọn được. */
function pickTurn(a: Turn, b: Turn, seen: ReadonlySet<string>, cut: ReadonlySet<string>, localNewer: boolean) {
  const la = steersOf(a), rb = steersOf(b);
  const onlyA = [...la].filter((k) => !rb.has(k)), onlyB = [...rb].filter((k) => !la.has(k));
  const needA = onlyA.some((k) => !seen.has(k)), needB = onlyB.some((k) => !cut.has(k));
  if (needA && needB) return null;
  if (needA || needB) return needA ? a : b;
  if (onlyB.length || onlyA.length) return onlyB.length ? a : b;
  const ra = rank(a), rr = rank(b);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rr[i]) return ra[i] > rr[i] ? a : b;
  return localNewer ? a : b;
}

/**
 * Trộn bản ở đây (local, có sửa chưa lên máy chủ) với bản mới của máy chủ (remote).
 * Trả đoạn chat đã trộn, hoặc null khi hai bên đã rẽ nhánh: một bên bỏ / sửa lại tin mà bên kia nhắn tiếp sau đó.
 * Ghép lại thì ra một cuộc trò chuyện không ai từng có, nên nơi gọi giữ bản máy chủ và để bản ở đây thành một đoạn
 * chat riêng. live: lượt cuối ở đây đang chạy (trang ghi chữ vào tin cuối), nên nó phải nằm cuối cùng.
 */
export function mergeChats<T extends MergeChat>(
  mine: T, remote: T, base: Pick<EditBase, "users" | "cut" | "fields">,
  o: { localNewer?: boolean; live?: boolean } = {},
): T | null {
  const seen = new Set(base.users), cut = new Set(base.cut), newer = o.localNewer !== false;
  const R = turnsOf(remote.msgs), theirs = new Set(R.turns.map((t) => t.key));
  // Bên kia bỏ tin lúc nào: sớm nhất là lúc nhắn tin đầu tiên mà bản gốc chưa có (sửa tin là bỏ tin cũ ngay lúc gửi
  // tin mới).
  const when = Math.min(...R.turns.filter((t) => !seen.has(t.key)).map((t) => t.time));
  const lost = userKeys(mine.msgs).filter((k) => !theirs.has(k) && seen.has(k));
  const renewed = renewTurns(mine.msgs, Object.fromEntries(lost.map((k) => [k, when])));
  const local = renewed === mine.msgs ? mine : { ...mine, msgs: [...renewed] };
  const L = turnsOf(local.msgs);
  const inL = new Map(L.turns.map((t) => [t.key, t])), inR = new Map(R.turns.map((t) => [t.key, t]));
  const localCut = R.turns.some((t) => !inL.has(t.key) && cut.has(t.key));
  const remoteCut = L.turns.some((t) => !inR.has(t.key) && seen.has(t.key));
  const localNew = L.turns.some((t) => !inR.has(t.key) && !seen.has(t.key));
  const remoteNew = R.turns.some((t) => !inL.has(t.key) && !cut.has(t.key));
  if ((localCut && remoteNew) || (remoteCut && localNew)) return null;

  const out: Turn[] = [];
  for (const r of R.turns) {
    const l = inL.get(r.key);
    if (!l) { if (!cut.has(r.key)) out.push(r); continue; }
    const t = pickTurn(l, r, seen, cut, newer);
    if (!t) return null;
    out.push(t);
  }
  // Lượt chỉ có ở đây: đứng sau đúng lượt trước nó, rồi nhường các lượt của bên kia được nhắn sớm hơn.
  let at = 0;
  for (const l of L.turns) {
    const k = out.findIndex((t) => t.key === l.key);
    if (k >= 0) { at = k + 1; continue; }
    if (seen.has(l.key)) continue;
    while (at < out.length && !inL.has(out[at].key) && out[at].time <= l.time) at++;
    out.splice(at++, 0, l);
  }
  const last = L.turns[L.turns.length - 1];
  if (o.live && last) {
    const k = out.findIndex((t) => t.key === last.key);
    if (k >= 0) out.push({ ...out.splice(k, 1)[0], msgs: last.msgs });
  }
  const msgs = [...(R.pre.length ? R.pre : L.pre), ...out.flatMap((t) => t.msgs)];
  const [first, second] = newer ? [local, remote] : [remote, local];
  const res: T = { ...first, msgs };
  // Bản tóm tắt nói về N tin đầu: chỉ giữ khi N tin đầu vẫn đúng là các tin đó (không thì lượt sau tự tóm tắt lại).
  const same = (c: T) => !!c.compact
    && c.msgs.slice(0, c.compact.upto).every((m, i) => msgs[i]?.role === m.role && msgs[i]?.time === m.time);
  const compact = same(first) ? first.compact : same(second) ? second.compact : undefined;
  if (compact) res.compact = compact; else delete res.compact;
  if (first.critic || second.critic) res.critic = { ...second.critic, ...first.critic };
  // Tên, ghim… lấy theo bên mới hơn, trừ khi chỉ bên kia đổi chúng so với bản gốc: đổi tên ở máy này rồi máy kia
  // (chưa nhận bản đổi tên) nhắn tiếp thì tên mới vẫn còn.
  const was = base.fields;
  if (was) {
    type Rec = Record<string, unknown>;
    const out = res as Rec, a = first as Rec, b = second as Rec;
    const j = (v: unknown) => JSON.stringify(v ?? null);
    for (const k of FIELDS) {
      if (j(a[k]) !== j(was[k]) || j(b[k]) === j(was[k])) continue;
      if (b[k] === undefined) delete out[k]; else out[k] = b[k];
    }
  }
  return res;
}
