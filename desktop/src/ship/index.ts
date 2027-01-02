// Nối phần "Đưa lên web", "Chia sẻ phiên", "Xem dữ liệu" của Levitate với app: công cụ chỉ dành cho người dùng, khung
// Dữ liệu và kênh của nó. Kênh data:* chỉ khung đó gọi được; trang web không thấy dòng dữ liệu nào.
import fs from "node:fs";
import path from "node:path";
import { app, dialog, utilityProcess } from "electron";
import { DataFail, type DataFilter, type RowsAsk } from "../../../shared/datagrid/types";
import type { DataSource } from "../../../shared/datagrid/explorer";
import type { Http } from "../agent/channel";
import type { Core } from "../agent/core";
import { isCodeKey } from "../chatkeys";
import type { ShellHooks } from "../contracts";
import { bridgeEn } from "../i18n/bridge";
import { LocalData, type DataPort } from "./data";
import { shipTools } from "./pack";

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));
const OPS = ["has", "eq", "gt", "lt", "empty"];

function fork(): DataPort {
  const child = utilityProcess.fork(path.join(__dirname, "data.process.js"), [], { serviceName: "Synchro Data",
    stdio: "inherit" });
  return { send: (m) => child.postMessage(m), onMessage: (f) => child.on("message", (m) => f(m as never)),
    onExit: (f) => child.on("exit", f), kill: () => child.kill() };
}

/** Trả hàm báo đoạn chat đang mở, để khung chỉ có mặt ở phiên Levitate. */
export function registerShip(h: ShellHooks, core: Core, http: Http): (chat: string | null) => void {
  const en = () => h.lang() === "en";
  for (const t of shipTools({ http, code: core.code, en,
    device: () => (core.keys.paired() ? { id: core.keys.id()!, sign: (m) => core.keys.sign(m) } : null) })) {
    core.registry.register(t);
  }
  const data = new LocalData({ spawn: fork, tmp: path.join(app.getPath("userData"), "data-read"),
    finder: () => fs.readFileSync(path.join(__dirname, "datawalk.cjs"), "utf8"), env: () => core.env(),
    deny: core.deny, roots: (chat) => core.grants.views(chat).map((g) => ({ root: g.root, mode: g.mode })) });
  let viewed: string | null = null;
  h.panels.register({ id: "data", title: en() ? bridgeEn("Dữ liệu") : "Dữ liệu", icon: "grid",
    url: "app://local/panels/data/index.html", order: 17, when: () => isCodeKey(viewed) });
  registerDataChannels(h, data, async (name, text) => {
    const win = h.mainWindow(), o = { defaultPath: name };
    const to = win ? await dialog.showSaveDialog(win, o) : await dialog.showSaveDialog(o);
    if (to.canceled || !to.filePath) return false;
    await fs.promises.writeFile(to.filePath, text);
    return true;
  });
  return (chat) => {
    const was = isCodeKey(viewed);
    viewed = chat;
    if (isCodeKey(chat) !== was) core.emit();
  };
}

/** Lỗi đọc đi về dạng { fail }: Electron chỉ giữ chữ của lỗi, mà khung cần mã để dịch và biết mời làm gì. */
export function registerDataChannels(h: Pick<ShellHooks, "ipc" | "compose">, data: LocalData,
  save: (name: string, text: string) => Promise<boolean>) {
  const V = ["data"];
  const on = (name: string, f: (chat: string, p: Record<string, unknown>, s: DataSource) => unknown) =>
    h.ipc.handle(`data:${name}`, V, async (p0) => {
      const p = obj(p0), s = obj(p.src);
      if (!isCodeKey(p.chat)) throw new Error("Phiên không hợp lệ");
      const src: DataSource = typeof s.file === "string" ? { file: str(s.file, 2000) } : { conn: str(s.conn, 500) };
      try { return { ok: await f(p.chat as string, p, src) }; } catch (e) {
        if (e instanceof DataFail) return { fail: { code: e.code, detail: e.detail } };
        throw e;
      }
    });
  const rows = (p: Record<string, unknown>): RowsAsk => ({ table: str(p.table, 1000), sort: str(p.sort, 1000)
    || undefined, dir: p.dir === "desc" ? "desc" : "asc", count: p.count === true, offset: num(p.offset, 1e9),
  limit: num(p.limit, 200) || 200, filters: (Array.isArray(p.filters) ? p.filters : []).slice(0, 20).flatMap((v) => {
    const f = obj(v), op = str(f.op, 10);
    return OPS.includes(op) ? [{ col: str(f.col, 1000), op: op as DataFilter["op"], value: str(f.value, 500) }] : [];
  }) });
  on("sources", (chat) => data.sources(chat));
  on("tables", (chat, _p, s) => data.tables(chat, s));
  on("rows", (chat, p, s) => data.rows(chat, s, rows(p)));
  on("query", (chat, p, s) => data.query(chat, s, str(p.sql, 20_001), num(p.offset, 1e6)));
  on("csv", async (chat, p, s) => {
    const r = await data.csv(chat, s, typeof p.sql === "string" ? { sql: str(p.sql, 20_001) } : rows(p));
    return (await save(path.basename(str(p.name, 200)) || "data.csv", r.text)) ? { rows: r.rows, cut: r.cut } : null;
  });
  // Câu hỏi về bảng: chỉ điền vào ô soạn, người dùng tự gửi.
  on("seed", (chat, p) => h.compose({ text: str(p.text, 8000), files: [], folder: null, send: false, chat }));
}
