export type Post = (m: Record<string, unknown>) => void;
export type PickOpt = { props: readonly string[] };
export function pagePicker(post: Post, opt: PickOpt): (m: Record<string, unknown>) => Element | null | undefined | void;
export function frameBoot(picker: typeof pagePicker, o: PickOpt & { ch: string; rev: string; lib: string }): void;
