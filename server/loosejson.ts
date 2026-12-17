// Đọc JSON do model viết. Model (nhất là model rẻ của việc nền) hay viết gần đúng: khóa không có ngoặc kép, ngoặc đơn,
// dư dấu phẩy, xuống dòng ngay trong chuỗi, kèm lời dẫn có dấu ngoặc nhọn. JSON.parse bỏ cả câu trả lời vì một ký tự,
// tức bỏ phí một lượt của gói người dùng. Mô-đun này đọc theo nghĩa; câu trả lời bị cắt giữa chừng thì KHÔNG nhận (nửa
// danh sách mà coi là đủ thì phần còn lại của người dùng bị xóa mất).
import "server-only";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const WORDS: Obj = { true: true, false: false, null: null, True: true, False: false, None: null, undefined: null };
const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" };
const CLOSE: Record<string, string> = { '"': '"', "'": "'", "“": "”\"", "‘": "’'" };
const MAX_DEPTH = 40;

class Bad extends Error {}
/** Đọc một giá trị bắt đầu ở vị trí i; sai tới mức không hiểu được hoặc bị cắt thì ném lỗi. */
function read(s: string, at: number): unknown {
  let i = at;
  const ws = () => {
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      const end = s.startsWith("//", i) ? "\n" : s.startsWith("/*", i) ? "*/" : null;
      if (!end) return;
      const e = s.indexOf(end, i);
      i = e < 0 ? s.length : e + end.length;
    }
  };
  // Dấu ngoặc kép nằm giữa câu ("anh ấy nói "được" rồi đi"): chỉ là dấu đóng khi ngay sau đó là , } ] : hoặc khi dòng
  // kế tiếp mở một chuỗi mới (quên dấu phẩy ở cuối dòng).
  const closes = (k: number) => /^\s*(?:[,}\]:]|\n\s*["“'])/.test(s.slice(k, k + 200));
  const str = (): string => {
    const end = CLOSE[s[i++]];
    let out = "";
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === "\\") {
        const n = s[++i];
        const hex = n === "u" ? /^[0-9a-fA-F]{4}/.exec(s.slice(i + 1, i + 5))?.[0] : undefined;
        if (hex) { out += String.fromCharCode(parseInt(hex, 16)); i += 4; } else out += ESC[n] ?? n ?? "";
      } else if (end.includes(c) && closes(i + 1)) { i++; return out; } else out += c;
    }
    throw new Bad("cut");
  };
  const key = (): string => {
    if (CLOSE[s[i]]) return str();
    const m = /^[\p{L}_$][\p{L}\p{N}_$-]*/u.exec(s.slice(i, i + 80));
    if (!m) throw new Bad("key");
    i += m[0].length;
    return m[0];
  };
  const value = (depth: number): unknown => {
    if (depth > MAX_DEPTH) throw new Bad("depth");
    ws();
    const c = s[i];
    if (c === "{" || c === "[") {
      const obj: Obj = {}, arr: unknown[] = [], end = c === "{" ? "}" : "]";
      i++;
      for (;;) {
        ws();
        while (s[i] === ",") { i++; ws(); }
        if (i >= s.length) throw new Bad("cut");
        if (s[i] === end) { i++; return c === "{" ? obj : arr; }
        if (c === "[") arr.push(value(depth + 1));
        else {
          const k = key();
          ws();
          if (s[i++] !== ":") throw new Bad("colon");
          const v = value(depth + 1);
          if (k !== "__proto__") obj[k] = v;
        }
        ws();
        // Quên dấu phẩy giữa hai phần tử thì đọc tiếp; ký tự lạ thì thôi, không đoán.
        if (i < s.length && s[i] !== "," && s[i] !== end && !CLOSE[s[i]] && s[i] !== "{") throw new Bad("char");
      }
    }
    if (CLOSE[c]) return str();
    const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z]+)(?![\w.])/.exec(s.slice(i, i + 60))?.[0];
    if (m === undefined || (/^[A-Za-z]/.test(m) && !Object.hasOwn(WORDS, m))) throw new Bad("value");
    i += m.length;
    return Object.hasOwn(WORDS, m) ? WORDS[m] : Number(m);
  };
  return value(0);
}

/**
 * Đối tượng JSON trong câu trả lời của model, hoặc null khi không đọc được. want: các khóa ở tầng ngoài cùng, có ít
 * nhất một khóa mới nhận; không có nó thì câu trả lời bị cắt sẽ bị nhận nhầm một đối tượng con nằm bên trong.
 */
export function looseObject(text: string, want: string[]): Obj | null {
  const raw = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (isObj(v)) return v;
  } catch { /* không đúng chuẩn: đọc theo nghĩa ở dưới */ }
  for (let i = text.indexOf("{"), n = 0; i >= 0 && n < 50; i = text.indexOf("{", i + 1), n++) {
    try {
      const v = read(text, i);
      if (isObj(v) && want.some((k) => Object.hasOwn(v, k))) return v;
    } catch (e) {
      // Dấu { của lời dẫn, hoặc chỗ bị cắt: thử dấu { kế tiếp. Lỗi khác là lỗi của mô-đun này, không được nuốt.
      if (!(e instanceof Bad)) throw e;
    }
  }
  return null;
}
