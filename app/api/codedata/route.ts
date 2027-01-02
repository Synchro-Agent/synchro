import { AuthError, bodyOf, handle, limit, requireUser, sameOrigin } from "../../../server/authstore";
import {
  dataColumns, dataCsv, dataQuery, dataRows, dataSources, dataTables, filtersOf, type Source,
} from "../../../server/codedata";
import { deviceOfConv } from "../../../server/desktop/folders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));

// "Xem dữ liệu" của một phiên Levitate trên đám mây, chỉ đọc. Phiên mở thư mục trên máy Mac đọc ngay trong app, dữ liệu
// không đi qua máy chủ (desktop/src/ship/data.ts).
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit("codedata:" + user.id, 600, 10 * 60_000);
  const b = await bodyOf(req), sid = Number(b?.sid);
  if (!Number.isSafeInteger(sid) || sid <= 0) throw new AuthError("Phiên không hợp lệ.", 400);
  if (deviceOfConv(user.id, `code-${sid}`)) throw new AuthError("Dữ liệu của phiên này chỉ mở được trên máy Mac.", 409);
  if (b.op === "sources") return Response.json(await dataSources(user, sid));
  const s: Source | null = b.file ? { file: str(b.file, 500) } : b.conn ? { conn: str(b.conn, 500) } : null;
  if (!s) throw new AuthError("Chưa chọn cơ sở dữ liệu.", 400);
  const at = { table: str(b.table), sort: str(b.sort) || undefined, filters: filtersOf(b.filters),
    dir: b.dir === "desc" ? "desc" as const : "asc" as const };
  switch (b.op) {
    case "tables": return Response.json(await dataTables(user, sid, s));
    case "columns": return Response.json(await dataColumns(user, sid, s, at.table));
    case "rows": return Response.json(await dataRows(user, sid, s, { ...at, offset: num(b.offset, 1e9),
      limit: num(b.limit, 200) || 100, count: b.count === true }));
    case "query": return Response.json(await dataQuery(user, sid, s, str(b.sql, 20_001), num(b.offset, 1e6)));
    case "csv": return Response.json(await dataCsv(user, sid, s, b.sql ? { sql: str(b.sql, 20_001) } : at));
    default: throw new AuthError("Thao tác không hợp lệ.", 400);
  }
});
