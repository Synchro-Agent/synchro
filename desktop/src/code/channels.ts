// Kênh của phiên Levitate. Trang web chỉ nhận số tệp, số dòng và xin tách / nhập về / bỏ bản làm việc riêng (hai việc
// sau đổi thư mục của người dùng nên qua hộp gốc mà trang không bấm thay được). Nội dung thay đổi, Giữ, Bỏ, quay lại
// chỉ có ở khung Thay đổi của app.
import { dialog } from "electron";
import type { Core } from "../agent/core";
import { isCodeKey } from "../chatkeys";
import type { ShellHooks } from "../contracts";
import { bridgeEn } from "../i18n/bridge";

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const text = (v: unknown, n: number) => (typeof v === "string" && v.length <= n ? v : undefined);

export function registerCodeChannels(h: ShellHooks, core: Core) {
  const tr = (s: string) => (h.lang() === "en" ? bridgeEn(s) : s);
  const key = (p: unknown) => {
    const c = obj(p).chat;
    if (!isCodeKey(c)) throw new Error("Phiên không hợp lệ");
    return c as string;
  };
  const sure = async (message: string, detail: string, yes: string) => {
    const win = h.mainWindow();
    const o = { type: "question" as const, buttons: [tr("Hủy"), tr(yes)], defaultId: 0, cancelId: 0, message, detail };
    const r = win ? await dialog.showMessageBox(win, o) : await dialog.showMessageBox(o);
    return r.response === 1;
  };
  core.code.onChange((chat, s) => {
    h.web()?.send("desk:onCode", chat, s);
    h.ipc.send("diff", "code:changed", { chat });
  });

  h.ipc.handle("desk:code.status", ["web"], (p) => core.code.status(key(p)));
  h.ipc.handle("desk:code.tree", ["web"], async (p) => {
    const chat = key(p);
    const op = obj(p).op;
    if (op === "on") return core.code.tree(chat, "on");
    if (op !== "merge" && op !== "drop") throw new Error("Việc không hợp lệ");
    const n = String(await core.code.treeFiles(chat));
    const from = core.grants.list(chat)[0]?.tree?.from ?? "";
    const ok = op === "merge"
      ? await sure(tr("Nhập {n} tệp về thư mục gốc?").replace("{n}", n),
        tr("Thay đổi vào {p} nhưng chưa commit, để bạn xem lại. Bản làm việc riêng sau đó vào Thùng rác.")
          .replace("{p}", from), "Nhập về")
      : await sure(tr("Bỏ bản làm việc riêng?"),
        tr("{n} tệp đã đổi trong bản riêng sẽ không vào thư mục gốc. Bản riêng nằm trong Thùng rác nếu bạn cần lại.")
          .replace("{n}", n), "Bỏ bản riêng");
    return ok ? core.code.tree(chat, op) : { done: false };
  });

  const D = ["diff"];
  h.ipc.handle("code:status", D, (p) => core.code.status(key(p)));
  h.ipc.handle("code:list", D, (p) => core.code.list(key(p)));
  h.ipc.handle("code:points", D, (p) => core.code.points(key(p)));
  h.ipc.handle("code:patch", D, (p) => core.code.patch(key(p), text(obj(p).file, 4096) ?? ""));
  // Thiếu tên tệp chỉ có nghĩa "tất cả" khi khung nói rõ all: một lời gọi hỏng không được thành Bỏ hết.
  const part = (p: unknown): [string?, string?] => {
    const o = obj(p);
    if (o.all === true) return [];
    const file = text(o.file, 4096);
    if (!file || (o.hunk !== undefined && !text(o.hunk, 64))) throw new Error("Phần thay đổi không hợp lệ");
    return [file, text(o.hunk, 64)];
  };
  h.ipc.handle("code:keep", D, (p) => core.code.keep(key(p), ...part(p)));
  h.ipc.handle("code:drop", D, (p) => core.code.drop(key(p), ...part(p)));
  h.ipc.handle("code:restore", D, (p) => core.code.restore(key(p), text(obj(p).id, 40) ?? ""));
}
