// Kiểu cho bộ ghi zip của kiểm thử (zipwriter.mjs).
export type ZipEntry = { name: string; data?: Buffer | string; mode?: number };
export function makeZip(entries: ZipEntry[]): Buffer;
