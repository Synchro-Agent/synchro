// Tiến trình riêng đọc dữ liệu cho khung "Dữ liệu" (utilityProcess của Electron; fork khi kiểm thử): tìm cơ sở dữ liệu
// của dự án và đọc SQLite. Câu hỏi chạy mãi hay tệp hỏng nặng chỉ làm dừng tiến trình này, không đụng tới app.
import { DataFail } from "../../../shared/datagrid/types";
import { sources } from "../../../shared/datawalk.cjs";
import { readData, type ReadAsk } from "./reader";

export type DataAsk = { id: number; tmp: string } & ({ op: "sources"; root: string } | ReadAsk);
export type DataReply = { id: number; opened?: true; r?: unknown; code?: string; detail?: string };

type Port = { postMessage(m: DataReply): void; on(e: "message", f: (m: { data: DataAsk }) => void): void };
const port = (process as unknown as { parentPort?: Port }).parentPort;
const say = (m: DataReply) => (port ? port.postMessage(m) : process.send!(m));
function take(q: DataAsk) {
  try {
    const r = q.op === "sources" ? sources(q.root) : readData(q, q.tmp, () => say({ id: q.id, opened: true }));
    say({ id: q.id, r });
  } catch (e) {
    if (!(e instanceof DataFail)) console.error("[data]", e);
    say({ id: q.id, code: e instanceof DataFail ? e.code : "unknown", detail: e instanceof DataFail ? e.detail : "" });
  }
}
if (port) port.on("message", (m) => take(m.data));
else process.on("message", (m) => take(m as DataAsk));
