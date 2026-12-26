export type Post = (m: Record<string, unknown>) => void;
export function pagePicker(post: Post, opt: { props: readonly string[] }): (m: Record<string, unknown>) => void;
export function frameBoot(picker: typeof pagePicker, o: { ch: string; rev: string; props: readonly string[];
  base: string }): void;
