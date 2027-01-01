// Tìm bí mật trong chữ: khóa riêng, khóa API của dịch vụ quen, chuỗi kết nối có mật khẩu, giá trị trong tệp .env của dự
// án. Dùng ở mọi nơi có thể làm lộ khóa: ô soạn Code (ui/devtools.ts che trước khi gửi model), kết quả công cụ và nhật
// ký trên máy Mac (desktop/src/agent/secrets.ts), trang đưa lên web và phiên chia sẻ (server/codeship.ts,
// server/codeshare.ts). Thuần chữ vào chữ ra: không đọc tệp, không gọi mạng, chạy được ở trình duyệt, máy chủ, máy Mac.

/** Mẫu của từng loại khóa. Mỗi nơi chọn loại mình cần che: model của ô soạn cần giữ chữ còn lại đọc được, còn trang
 *  công khai thì chặn mọi loại. Biểu thức luôn có cờ g: nơi dùng gọi replace / matchAll. */
export const SECRET_PATTERNS = {
  pem: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  db: /\b(?:postgres(?:ql)?|mongodb(?:\+srv)?|redis|mysql|amqp):\/\/[^\s'"`<>]+/g,
  sk: /\bsk-[A-Za-z0-9_-]{16,}/g,
  skrkpk: /\b(?:sk|rk|pk)-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
  aws: /\bAKIA[0-9A-Z]{16}\b/g,
  github: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  slack: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  google: /\bAIza[0-9A-Za-z_-]{30,}/g,
  synchro: /\bsxt_[A-Za-z0-9_-]{20,}\b/g,
  jwt: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  bearer: /(\bBearer\s+)[A-Za-z0-9._~+/-]{20,}=*/gi,
} satisfies Record<string, RegExp>;

/** Dòng TÊN=giá trị mà tên nói đó là bí mật (tệp .env dán vào ô soạn). */
export const SECRET_ENV_LINE =
  /^(\s*(?:export\s+)?[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PWD)[A-Z0-9_]*\s*=\s*)(["']?)([^\s"'#]{4,})\2/gm;

// ------------------------------------------------------------------ quét nội dung sắp công khai
/** block: không được công khai; tick: khóa vốn để trang web dùng, người dùng phải đồng ý; hint: chỉ nhắc. */
export type SecretLevel = "block" | "tick" | "hint";
export type SecretHit = {
  level: SecretLevel;
  /** Loại, để giao diện nói bằng lời: "pem", "db", "env:TÊN"… */
  what: string;
  /** Dòng đầu tiên thấy nó, tính từ 1. */
  line: number;
  /** Vài ký tự đầu, phần còn lại là chấm. */
  mask: string;
};
export type EnvValue = { name: string; value: string; open: boolean };

// Khóa của dịch vụ quen. Loại nào lẫn vào mã đã rút gọn (chuỗi băm, tên tệp) thì không có ở đây.
const KEYS: [string, RegExp][] = [
  ["pem", SECRET_PATTERNS.pem],
  // Khóa bị cắt cụt, không còn dòng kết thúc: lấy cả những dòng thân khóa ngay sau dòng mở đầu.
  ["pem", /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:(?:["'`,\s]|\\[nr]|\+(?=\s))+[A-Za-z0-9+/=]{16,})*/g],
  ["openai", /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g],
  ["stripe", /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ["stripe", /\bwhsec_[A-Za-z0-9+/]{24,}/g],
  ["aws", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["github", /\bgh[pousr]_[A-Za-z0-9]{30,}/g],
  ["github", /\bgithub_pat_[A-Za-z0-9_]{20,}/g],
  ["gitlab", /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ["slack", /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g],
  ["slack", /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/g],
  ["discord", /https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/g],
  ["google", /\bAIza[0-9A-Za-z_-]{35}/g],
  ["google", /\bGOCSPX-[A-Za-z0-9_-]{20,}/g],
  ["npm", /\bnpm_[A-Za-z0-9]{36}\b/g],
  ["sendgrid", /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g],
  ["telegram", /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g],
  ["huggingface", /\bhf_[A-Za-z0-9]{30,}/g],
  ["replicate", /\br8_[A-Za-z0-9]{30,}/g],
  ["groq", /\bgsk_[A-Za-z0-9]{40,}/g],
  ["xai", /\bxai-[A-Za-z0-9]{40,}/g],
  ["synchro", SECRET_PATTERNS.synchro],
  ["jwt", SECRET_PATTERNS.jwt],
];
// Chuỗi kết nối: chỉ chặn khi có mật khẩu thật. "postgres://user:password@localhost" trong tài liệu là ví dụ.
const CONN = /\b([a-z][a-z0-9+.-]{2,20}):\/\/([^\s'"`<>/:@]*):([^\s'"`<>/@]+)@([^\s'"`<>/?#]+)/gi;
const SAMPLE =
  /^(?:password|pass|pwd|secret|changeme|example|user|root|postgres|admin|test|x+|\*+|•+|\.+|<.*|\$\{?.*|%.*)$/i;
/** Khóa web của Firebase, khóa công khai của bản đồ: Google thiết kế để nằm trong trang, giới hạn bằng tên miền. */
const FIREBASE = /["']?apiKey["']?\s*[:=]\s*["'`]$/;

const NOT_SECRET =
  /^(?:true|false|null|none|undefined|yes|no|on|off|\d+|development|production|test|local|info|debug)$/i;
const SECRET_NAME =
  /KEY|SECRET|TOKEN|PASS|PWD|PRIVATE|CREDENTIAL|DSN|SALT|AUTH|WEBHOOK|DATABASE_URL|_DB$|CONNECTION/i;
/** Tiền tố mà công cụ dựng trang cố ý đưa vào trang (Vite, Next, SvelteKit, Astro, Nuxt, Expo, CRA, Gatsby). */
const OPEN_NAME = /^(?:VITE_|NEXT_PUBLIC_|PUBLIC_|NUXT_PUBLIC_|EXPO_PUBLIC_|REACT_APP_|GATSBY_|VUE_APP_)/;

/** Đọc tệp .env: tên, giá trị (đã bỏ nháy và chú thích cuối dòng), có phải giá trị cố ý công khai không. */
export function envValues(text: string): EnvValue[] {
  const out: EnvValue[] = [];
  // Khóa riêng trong .env trải nhiều dòng trong nháy kép: đọc theo cả đoạn chứ không theo dòng.
  const re =
    /^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.]*)[ \t]*=[ \t]*(?:"((?:\\.|[^"\\])*)"|'([^']*)'|([^\r\n]*))/gm;
  for (const m of text.matchAll(re)) {
    const raw = m[2] !== undefined ? m[2].replace(/\\n/g, "\n").replace(/\\(.)/g, "$1")
      : m[3] ?? (m[4] ?? "").replace(/\s+#.*$/, "");
    const value = raw.trim();
    if (value) out.push({ name: m[1], value, open: OPEN_NAME.test(m[1]) });
  }
  return out;
}

/** Số bit trung bình mỗi ký tự: khóa ngẫu nhiên từ khoảng 3,5 trở lên, câu chữ và tên thường thấp hơn. */
export function entropy(s: string): number {
  const n = new Map<string, number>();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= (k / s.length) * Math.log2(k / s.length);
  return h;
}
const looksRandom = (v: string) => v.length >= 16 && !/\s/.test(v) && /\d/.test(v) && /[A-Za-z]/.test(v)
  && !/^https?:\/\/[^@]*$/.test(v) && entropy(v) >= 3.5;
/** Giá trị .env đáng tìm trong nội dung sắp công khai, kèm mức khi tìm thấy. null: quá ngắn hay quá thường. */
export function envLevel(e: EnvValue): SecretLevel | null {
  if (e.value.length < 6 || NOT_SECRET.test(e.value)) return null;
  if (e.open) return "tick";
  // Tên nói là bí mật, hay giá trị trông như khóa, hay địa chỉ có mật khẩu: chặn. Còn lại (tên cửa hàng, địa chỉ trang)
  // thường nằm trong trang một cách bình thường: chặn thì không trang nào đưa lên được.
  if (SECRET_NAME.test(e.name) || looksRandom(e.value) || /:\/\/[^/\s]*:[^/\s]+@/.test(e.value)) return "block";
  return e.value.length >= 12 ? "tick" : null;
}

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};
/** Các dạng một giá trị hay xuất hiện trong mã đã dựng: nguyên văn, trong JSON, trong địa chỉ, base64; giá trị nhiều
 *  dòng (khóa riêng) thì thêm từng dòng, vì nơi dùng hay ghép từng dòng hay chỉ giữ vài dòng. */
export function secretForms(v: string): string[] {
  const json = JSON.stringify(v).slice(1, -1);
  const enc = b64(v).replace(/=+$/, "");
  const rows = v.includes("\n") ? v.split("\n").map((l) => l.trim()).filter(looksRandom) : [];
  return [...new Set([v, json, encodeURIComponent(v), v.replace(/\n/g, "\\n"), ...(v.length >= 12 ? [enc] : []),
    ...rows])];
}
export const maskSecret = (v: string) => `${v.replace(/\s+/g, " ").slice(0, v.length > 12 ? 4 : 1)}••••••`;

function jwtRole(t: string): string {
  try {
    const p = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String((JSON.parse(atob(p)) as { role?: unknown }).role ?? "");
  } catch { return ""; } // không phải JSON: không đọc được vai, coi như thẻ thường.
}

const lineAt = (text: string, i: number) => {
  let n = 1;
  for (let k = text.indexOf("\n"); k >= 0 && k < i; k = text.indexOf("\n", k + 1)) n++;
  return n;
};

/** Quét một tệp chữ sắp công khai. env: giá trị trong các tệp .env của dự án. Mỗi giá trị chỉ báo một lần. */
export function scanSecrets(text: string, env: EnvValue[] = []): SecretHit[] {
  const out: SecretHit[] = [], seen = new Set<string>();
  const add = (level: SecretLevel, what: string, v: string, at: number) => {
    if (seen.has(v)) return;
    seen.add(v);
    out.push({ level, what, line: lineAt(text, at), mask: maskSecret(v) });
  };
  const openVals = new Set(env.filter((e) => e.open).map((e) => e.value));
  for (const e of env) {
    const level = envLevel(e);
    if (!level) continue;
    for (const f of secretForms(e.value)) {
      const i = text.indexOf(f);
      if (i < 0) continue;
      if (!seen.has(e.value)) add(level, `env:${e.name}`, e.value, i);
      seen.add(f);
      break;
    }
  }
  for (const [what, re] of KEYS) for (const m of text.matchAll(re)) {
    const v = m[0], at = m.index;
    if (openVals.has(v)) { add("tick", what, v, at); continue; }
    if (what === "jwt") { add(jwtRole(v) === "service_role" ? "block" : "tick", what, v, at); continue; }
    // "sk-" trong mã rút gọn: tên lớp CSS (sk-loading-indicator-wrapper) toàn chữ thường, khóa thật luôn lẫn chữ và số.
    if (what === "openai" && !(/\d/.test(v) && /[A-Z]/.test(v))) continue;
    const web = what === "google" && FIREBASE.test(text.slice(Math.max(0, at - 24), at));
    add(web ? "tick" : "block", what, v, at);
  }
  for (const m of text.matchAll(CONN)) {
    let pass = m[3];
    try { pass = decodeURIComponent(pass); } catch { /* dấu % lẻ: dùng nguyên chữ */ }
    if (SAMPLE.test(pass) || SAMPLE.test(m[4]) || /^(?:https?|wss?)$/i.test(m[1]) && pass.length < 6) continue;
    add("block", "db", m[0], m.index);
  }
  hints(text, (what, v, at) => add("hint", what, v, at));
  return out;
}

const EMAIL = /\b[\w.+-]{2,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,10}\b/gi;
const PHONE = /(?<![\w.-])(?:\+84|0)(?:[ .-]?\d){9}(?![\w-])/g;
const LOCAL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(?::\d+)?/g;
function hints(text: string, add: (what: string, v: string, at: number) => void) {
  for (const [what, re] of [["email", EMAIL], ["phone", PHONE], ["local", LOCAL]] as const) {
    let n = 0;
    for (const m of text.matchAll(re)) {
      // Tên gói kèm phiên bản và ảnh (icon@2x.png) không phải thư; mỗi loại ba dòng là đủ để nhắc.
      if (what === "email" && /\.(?:png|jpe?g|webp|svg|gif|js|css)$|@example\.|^git@/i.test(m[0])) continue;
      add(what, m[0], m.index);
      if (++n >= 3) break;
    }
  }
}

/** Thay mọi bí mật bằng chấm, cho phiên chia sẻ: ở đó không hỏi, chỉ che và đếm. */
export function dropSecrets(text: string, env: EnvValue[] = [], mark = "••••"): { text: string; count: number } {
  let out = text, count = 0;
  const sub = (re: RegExp, f: (m: string, ...g: string[]) => string | null) => {
    out = out.replace(re, (m: string, ...g: string[]) => {
      const r = f(m, ...g);
      if (r === null) return m;
      count++;
      return r;
    });
  };
  const vals = env.filter((e) => envLevel(e) === "block").flatMap((e) => secretForms(e.value));
  for (const v of vals.sort((a, b) => b.length - a.length)) {
    const parts = out.split(v);
    count += parts.length - 1;
    out = parts.join(mark);
  }
  for (const [what, re] of KEYS) {
    sub(re, (m) => (what === "openai" && !(/\d/.test(m) && /[A-Z]/.test(m)) ? null : mark));
  }
  sub(SECRET_PATTERNS.google, () => mark);
  sub(SECRET_PATTERNS.skrkpk, (m) => (/\d/.test(m) ? mark : null));
  sub(CONN, (_m, scheme, user, pass, host) => (SAMPLE.test(pass) ? null : `${scheme}://${user}:${mark}@${host}`));
  sub(SECRET_PATTERNS.bearer, (_m, pre) => `${pre}${mark}`);
  sub(SECRET_ENV_LINE, (_m, pre, q, v) =>
    (v.startsWith(mark) || NOT_SECRET.test(v) || v.startsWith("<REDACTED") ? null : `${pre}${q}${mark}${q}`));
  return { text: out, count };
}

// Một dòng chỉ có thân khóa, kể cả khi nằm trong nháy và được nối bằng dấu cộng.
const KEY_ROW = /^[\s"'`]*[A-Za-z0-9+/=]{8,}(?:\\[nr]|[\s"'`,;+\\])*$/;
const fullRow = (l: string) => {
  const v = /^[\s"'`]*([A-Za-z0-9+/]{60,76}={0,2})(?:\\[nr]|[\s"'`,;+\\])*$/.exec(l)?.[1];
  return !!v && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v);
};
/** Che một khúc thay đổi của code (mỗi dòng mở đầu bằng dấu +, - hay khoảng trắng). Số dòng giữ nguyên. Khóa riêng trải
 *  nhiều dòng mà che từng dòng thì chỉ dòng mở đầu khớp mẫu, còn thân khóa vẫn nguyên: phải nhìn cả khúc. */
export function dropDiffSecrets(lines: string[], env: EnvValue[] = [], mark = "••••"): string[] {
  const rows = lines.map((l) => l.slice(1)), hide = new Set<number>();
  const until = (i: number, step: number) => {
    for (let k = i + step; k >= 0 && k < rows.length && KEY_ROW.test(rows[k]); k += step) hide.add(k);
  };
  let open = -1;
  for (const [i, r] of rows.entries()) {
    const starts = /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(r), ends = /-----END [A-Z ]*PRIVATE KEY-----/.test(r);
    if (starts && ends) continue;
    if (starts) { open = i; hide.add(i); until(i, 1); }
    if (ends) {
      hide.add(i);
      if (open >= 0) for (let k = open; k < i; k++) hide.add(k);
      else until(i, -1);
      open = -1;
    }
    // Khúc thay đổi nằm giữa khóa: không thấy dòng mở đầu lẫn dòng kết thúc.
    if (fullRow(r)) hide.add(i);
  }
  // Cả khóa mang một dấu, để nơi đếm số khóa đã che không đếm theo dòng.
  return lines.map((l, i) => (!hide.has(i) ? dropSecrets(l, env, mark).text
    : `${l.slice(0, 1)}${hide.has(i - 1) ? "••••" : mark}`));
}

/** Chữ nằm trong địa chỉ data: của một tệp (bản đồ mã nguồn dựng kèm, tệp JSON nhúng): mắt không đọc được, nhưng ai tải
 *  trang cũng giải ra được. */
export function inlineTexts(text: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  for (const m of text.matchAll(/data:([\w.+/-]*)(?:;[\w=.-]+)*;base64,([A-Za-z0-9+/]{40,}={0,2})/g)) {
    if (/^(?:image\/(?!svg)|font|audio|video)/i.test(m[1])) continue;
    try {
      const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      out.push({ text: new TextDecoder().decode(bytes), line: lineAt(text, m.index) });
    } catch { /* độ dài lẻ: không phải base64 thật, trình duyệt cũng không đọc được. */ }
  }
  return out;
}
