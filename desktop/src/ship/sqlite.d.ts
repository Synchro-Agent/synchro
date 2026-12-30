// Phần của node:sqlite mà app dùng (Node của Electron có, @types/node ở đây còn cũ hơn).
declare module "node:sqlite" {
  export const constants: Record<string, number>;
  export class StatementSync {
    all(...a: unknown[]): unknown[];
    iterate(...a: unknown[]): IterableIterator<unknown[]>;
    columns(): { name: string }[];
    setReturnArrays(on: boolean): void;
    setReadBigInts(on: boolean): void;
  }
  export class DatabaseSync {
    constructor(path: string | URL, o?: { readOnly?: boolean; allowExtension?: boolean; timeout?: number });
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    function(name: string, o: { deterministic?: boolean }, f: (s: unknown) => unknown): void;
    setAuthorizer(f: ((action: number, a: string | null, b: string | null) => number) | null): void;
    close(): void;
  }
}
