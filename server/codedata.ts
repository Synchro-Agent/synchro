// "Xem dữ liệu" của một phiên trong workspace: tìm cơ sở dữ liệu của dự án rồi đọc bảng, luôn chỉ đọc. Mọi việc chạy
// bên trong workspace của chính người dùng; mật khẩu kết nối được đọc ở đó và không quay về đây. Mở từ cú bấm của người
// dùng (app/api/codedata/route.ts), không công cụ nào của model tới được.
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { AuthError, type UserRow } from "./authstore";
import { SQLITE_PY } from "./codedata-sqlite.py";
import { DRIVER_JS } from "../shared/datadriver";
import { buildCsv } from "../shared/datagrid/csv";
import {
  dataError, DATA_LIMITS, readsOnly, type Column, type DataFilter, type DataPage, type DataSources, type RowsAsk,
  type TableName,
} from "../shared/datagrid/types";
import { exec, requireWs, sdir } from "./workspace";

export type Source = { file: string } | { conn: string };
type Raw = { error?: string; detail?: string };

/** data: mã lỗi cho lưới, để nó dịch câu và biết khi nào mời thêm thư viện. */
const refusal = (code: string, detail = "") =>
  new AuthError(dataError(code, detail), 422, { data: { code, detail } });
let finder = "";
const finderSrc = () => (finder ||= readFileSync(path.join(process.cwd(), "shared/datawalk.cjs"), "utf8"));
async function call<T>(user: UserRow, sid: number, argv: string[], stdin: string): Promise<T> {
  requireWs(user);
  const r = await exec(user.id, sdir(sid), { argv, stdin, timeout: 40 });
  let j: T & Raw;
  try { j = JSON.parse(r.out); } catch (e) {
    console.error("[codedata]", (e as Error).message, r.code, r.err.slice(-300));
    throw new AuthError("Không đọc được dữ liệu trong workspace. Thử lại sau ít giây.", 502);
  }
  if (j.error) throw refusal(j.error, j.detail);
  return j;
}
export const dataSources = (user: UserRow, sid: number) =>
  call<DataSources>(user, sid, ["node", "-e", finderSrc(), "data-run"], "");

const ask = <T>(user: UserRow, sid: number, s: Source, body: Record<string, unknown>) => ("file" in s
  ? call<T>(user, sid, ["python3", "-I", "-c", SQLITE_PY], JSON.stringify({ ...body, file: s.file }))
  : call<T>(user, sid, ["node", "-e", DRIVER_JS, "data-driver", finderSrc()],
    JSON.stringify({ ...body, conn: s.conn })));

export const dataTables = (user: UserRow, sid: number, s: Source) =>
  ask<{ tables: TableName[] }>(user, sid, s, { op: "tables" });
export const dataColumns = (user: UserRow, sid: number, s: Source, table: string) =>
  ask<{ columns: Column[] }>(user, sid, s, { op: "columns", table });
export const dataRows = (user: UserRow, sid: number, s: Source, a: RowsAsk) =>
  ask<DataPage>(user, sid, s, { op: "rows", ...a, limit: Math.min(DATA_LIMITS.page, Math.max(1, a.limit)) });
export function dataQuery(user: UserRow, sid: number, s: Source, sql: string, offset = 0, limit = DATA_LIMITS.page) {
  if (!readsOnly(sql)) throw refusal("denied");
  return ask<DataPage>(user, sid, s, { op: "query", sql: sql.slice(0, DATA_LIMITS.sql), offset, limit });
}
export const dataCsv = (
  user: UserRow, sid: number, s: Source, a: Omit<RowsAsk, "offset" | "limit"> | { sql: string },
) => buildCsv((offset, limit) => ("sql" in a ? dataQuery(user, sid, s, a.sql, offset, limit)
  : ask<DataPage>(user, sid, s, { op: "rows", ...a, offset, limit })));
export function filtersOf(v: unknown): DataFilter[] {
  const OPS = ["has", "eq", "gt", "lt", "empty"];
  return (Array.isArray(v) ? v : []).slice(0, 20).flatMap((f) => (f && typeof f.col === "string" && OPS.includes(f.op)
    ? [{ col: f.col.slice(0, 200), op: f.op, value: String(f.value ?? "").slice(0, 500) }] : []));
}
