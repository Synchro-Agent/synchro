// Cây phần tử đọc từ mã nguồn, chung cho HTML, Vue, Svelte và JSX. Chỉ giữ vị trí ký tự: việc sửa cắt đúng đoạn đó
// trong tệp, không bao giờ in lại cả cây.
import { read, type Lang } from "./text";

/** value null: giá trị là biểu thức, không phải chữ có sẵn. [from, to) là phần trong dấu nháy. */
export type Attr = { name: string; at: number; end: number; from: number; to: number; q: string; value: string | null };
/** Đoạn chữ trực tiếp trong phần tử. q: chữ nằm trong chuỗi {"…"} của JSX, kèm dấu nháy của nó. */
export type Bit = { from: number; to: number; lang: Lang; q: string };
export type El = {
  name: string; lang: "html" | "jsx";
  /** Vị trí "<", hết tên thẻ, hết thẻ mở, đầu thẻ đóng, hết phần tử. Thẻ không có phần thân: shut = end = open. */
  at: number; name1: number; open: number; shut: number; end: number;
  attrs: Attr[]; kids: El[]; bits: Bit[]; up: El | null;
  /** Có nội dung sinh từ mã ({…}, {{…}}). */
  code: boolean;
  /** Nằm trong đoạn lặp (map, v-for, {#each}): một chỗ trong mã, nhiều phần tử trên trang. */
  loop: boolean;
  /** Là một phần của biểu thức ({cond && <p/>}, giá trị trả về): cắt hay thêm bên cạnh nó thì mã hỏng. */
  expr: boolean;
};
export const attr = (e: El, name: string) => e.attrs.find((a) => a.name.toLowerCase() === name);
export const lit = (e: El, name: string) => attr(e, name)?.value ?? "";
export const classAttr = (e: El) => (e.lang === "jsx" ? attr(e, "classname") ?? attr(e, "class") : attr(e, "class"));
export const words = (s: string) => s.split(/\s+/).filter(Boolean);
export const classes = (e: El) => words(classAttr(e)?.value ?? "");
export const bitText = (src: string, b: Bit) => read(src, b.from, b.to, b.lang);
/** Các đoạn chữ nhìn thấy được (bỏ đoạn chỉ có khoảng trắng). */
export const seen = (src: string, e: El) => e.bits.filter((b) => bitText(src, b));
export function each(list: El[], f: (e: El) => void) {
  for (const e of list) { f(e); each(e.kids, f); }
}
export function flat(list: El[]): El[] {
  const out: El[] = [];
  each(list, (e) => out.push(e));
  return out;
}
