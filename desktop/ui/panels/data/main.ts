// Khung Dữ liệu (view cục bộ app://local/panels/data/): bảng của thư mục mà phiên đang mở, chỉ đọc. Cùng trình xem với
// trang web (shared/datagrid); dữ liệu đi từ tiến trình đọc tới thẳng khung này, trang và máy chủ không thấy.
import { DataExplorer, type DataApi, type DataSource } from "../../../../shared/datagrid/explorer";
import { DataFail } from "../../../../shared/datagrid/types";
import "../../../../shared/datagrid/datagrid.css";
import { applyTheme, h, icon, invoke, lang, on, said, t } from "../../approval/local";
import { followSpace } from "../../kit/space";
import "./data.css";

const root = document.getElementById("root")!;
let chat = "", view: DataExplorer | null = null, note: ReturnType<typeof setTimeout> | undefined;

const ask = async <T>(name: string, src?: DataSource, more?: object): Promise<T> => {
  let r: { ok: T } | { fail: { code: string; detail: string } };
  try { r = await invoke(`data:${name}`, { chat, src, ...more }); } catch (e) { throw new Error(said(e)); }
  if ("fail" in r) throw new DataFail(r.fail.code, r.fail.detail);
  return r.ok;
};
const api: DataApi = {
  sources: () => ask("sources"), tables: (s) => ask("tables", s), rows: (s, a) => ask("rows", s, a),
  query: (s, sql, offset) => ask("query", s, { sql, offset }), csv: (s, a, name) => ask("csv", s, { ...a, name }),
};
const say = (m: string) => {
  document.querySelector(".da-say")?.remove();
  clearTimeout(note);
  const box = h("div", { class: "da-say", role: "status" }, m);
  document.body.append(box);
  note = setTimeout(() => box.remove(), 2600);
};
const past = {
  get: (): string[] => {
    try {
      const l: unknown = JSON.parse(localStorage.getItem(`sql:${chat}`) ?? "[]");
      return Array.isArray(l) ? l.filter((x) => typeof x === "string") : [];
    } catch (e) {
      console.warn("[data] danh sách câu đã chạy hỏng", e);
      return [];
    }
  },
  set: (l: string[]) => localStorage.setItem(`sql:${chat}`, JSON.stringify(l)),
};
function follow(v: unknown) {
  const next = (v as { chat?: string | null } | null)?.chat ?? "";
  if (next === chat && view) return;
  chat = next;
  view?.destroy();
  view = new DataExplorer({ api, t, say, cloud: false, history: past, icon: (n) => icon(n, 15),
    number: (n) => n.toLocaleString(lang() === "en" ? "en-US" : "vi-VN"),
    seed: (text) => void ask("seed", undefined, { text }).catch((e: unknown) => say(said(e))) });
  root.append(view.el);
}

applyTheme();
followSpace("/panels/levitate.css");
on("panel:view", follow);
void invoke("panel:view").then(follow, (e: unknown) => say(said(e)));
