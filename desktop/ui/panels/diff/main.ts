// Khung Thay đổi (view cục bộ app://local/panels/diff/): mọi thứ Levitate đã đổi trong thư mục của phiên so với bản
// người dùng đã đồng ý. Giữ hay Bỏ từng đoạn, từng tệp, tất cả; bỏ nhầm thì Hoàn tác; quay lại trước một lượt. Danh
// sách tự cập nhật khi tệp trên đĩa đổi, giữ nguyên tệp đang mở và chỗ đang cuộn.
import type { DeskCode } from "../../../../shared/desktop/webapi";
import type { FileChange, FilePatch, Hunk } from "../../../../shared/types/code";
import type { Point } from "../../../src/code/changes";
import { applyTheme, h, icon, invoke, lang, mount, on, said, t } from "../../approval/local";
import { followSpace } from "../../kit/space";

const root = document.getElementById("root")!;
let chat = "";
const open = new Set<string>();
const patches = new Map<string, FilePatch>();
let files: FileChange[] = [];
let points: Point[] = [];
let state: DeskCode | null = null;
let undo: { text: string; id: string } | null = null;
let undoTimer = 0;
let error = "";
let showPoints = false;
// Lần tải mới nhất thắng: trả lời của phiên cũ tới muộn không vẽ đè phiên đang mở.
let seq = 0;
let busy = false;

const isCode = () => /^code-\d+$/.test(chat);

async function load() {
  const my = ++seq;
  if (!isCode()) {
    state = null;
    files = [];
    points = [];
    return draw();
  }
  try {
    const s = await invoke<DeskCode>("code:status", { chat });
    const list = s.folder && !s.error ? await invoke<FileChange[]>("code:list", { chat }) : [];
    const pts = s.folder && !s.error ? await invoke<Point[]>("code:points", { chat }) : [];
    const want = list.filter((f) => open.has(f.path));
    const got = await Promise.all(want.map((f) => invoke<FilePatch>("code:patch", { chat, file: f.path })));
    if (my !== seq) return;
    // Sang bản riêng hay về lại thư mục gốc: lời mời Hoàn tác của chỗ cũ không còn đúng.
    if (state?.folder?.path !== s.folder?.path) undo = null;
    state = s;
    files = list;
    points = pts;
    patches.clear();
    for (const p of got) patches.set(p.path, p);
    error = s.error ? t(s.error) : "";
  } catch (e) {
    if (my !== seq) return;
    error = said(e);
  }
  draw();
}

/** Làm một việc rồi tải lại; đang làm thì khóa nút để không bấm chồng. */
async function act(channel: string, p: Record<string, unknown>, done?: string) {
  if (busy) return;
  busy = true;
  error = "";
  undo = null;
  draw();
  try {
    await invoke(channel, { chat, ...p });
    if (done) {
      const [last] = await invoke<Point[]>("code:points", { chat });
      if (last) undo = { text: done, id: last.id };
      clearTimeout(undoTimer);
      undoTimer = window.setTimeout(() => {
        undo = null;
        draw();
      }, 12_000);
    }
  } catch (e) {
    error = said(e);
  }
  busy = false;
  const keepError = error;
  await load();
  if (keepError && !error) {
    error = keepError;
    draw();
  }
}

const btn = (label: string, cls: string, f: () => void, name = label) =>
  h("button", { class: `btn ${cls}`, type: "button", disabled: busy, "aria-label": name, onclick: f }, label);

/** "@@ -10,6 +12,8 @@" → "Dòng 12". */
function where(k: Hunk) {
  const m = /\+(\d+)/.exec(k.head);
  return t("Dòng {n}", { n: m?.[1] ?? "?" });
}
function hunk(f: FileChange, k: Hunk) {
  const at = where(k);
  return h("div", { class: "df-hunk" },
    h("div", { class: "df-hh" }, h("span", {}, at),
      btn(t("Bỏ"), "quiet", () => void act("code:drop", { file: f.path, hunk: k.id }, t("Đã bỏ một đoạn")),
        `${t("Bỏ")} ${at}, ${f.path}`),
      btn(t("Giữ"), "", () => void act("code:keep", { file: f.path, hunk: k.id }), `${t("Giữ")} ${at}, ${f.path}`)),
    h("div", { class: "df-code" }, ...k.lines.map((l) =>
      h("div", { class: l[0] === "+" ? "a" : l[0] === "-" ? "d" : l[0] === "\\" ? "n" : "" }, l || " "))));
}
function file(f: FileChange) {
  const cut = f.path.lastIndexOf("/") + 1;
  const isOpen = open.has(f.path);
  const p = patches.get(f.path);
  const tag = f.state === "new" ? t("mới") : f.state === "gone" ? t("đã xóa") : "";
  return h("section", { class: "df-file" },
    h("div", { class: "df-row" },
      h("button", { class: "df-open", type: "button", "aria-expanded": String(isOpen), title: f.path,
        onclick: () => void toggle(f.path) },
      icon("ChevronR", 13), h("span", { class: "df-name" }, f.path.slice(cut)),
      cut ? h("span", { class: "df-dir" }, f.path.slice(0, cut - 1)) : null),
      tag ? h("span", { class: "df-tag" }, tag) : null,
      f.binary ? null : h("span", { class: "df-num" }, h("span", { class: "df-add" }, `+${f.add}`),
        h("span", { class: "df-del" }, `−${f.del}`)),
      btn(t("Bỏ"), "quiet", () => void act("code:drop", { file: f.path }, t("Đã bỏ thay đổi của một tệp")),
        `${t("Bỏ")} ${f.path}`),
      btn(t("Giữ"), "", () => void act("code:keep", { file: f.path }), `${t("Giữ")} ${f.path}`)),
    isOpen && p ? (p.hunks.length ? h("div", {}, ...p.hunks.map((k) => hunk(f, k)))
      : h("div", { class: "df-note" }, p.binary || f.binary ? t("Tệp này không xem được dạng chữ.")
        : t("Tệp trống hoặc chỉ đổi quyền chạy."))) : null);
}
async function toggle(p: string) {
  if (open.has(p)) {
    open.delete(p);
    return draw();
  }
  open.add(p);
  try {
    patches.set(p, await invoke<FilePatch>("code:patch", { chat, file: p }));
  } catch (e) {
    error = said(e);
  }
  draw();
}

function empty(name: string, title: string, sub: string) {
  return h("div", { class: "df-empty" }, icon(name, 22), h("b", {}, title), sub);
}
function draw() {
  const y = document.scrollingElement?.scrollTop ?? 0;
  const focus = (document.activeElement as HTMLElement | null)?.getAttribute("aria-label");
  const err = h("div", { class: "df-err", role: "alert" }, error);
  if (!state?.folder) {
    mount(root, err, empty("Folder", t("Chưa mở thư mục"),
      t("Mở một phiên Levitate rồi chọn thư mục trên máy để xem thay đổi ở đây.")));
    return;
  }
  const add = files.reduce((n, f) => n + f.add, 0);
  const del = files.reduce((n, f) => n + f.del, 0);
  const tree = state.folder.tree;
  mount(root,
    files.length ? h("div", { class: "df-bar" },
      h("div", { class: "df-sum" }, h("span", {}, t("{n} tệp đã đổi", { n: files.length })),
        h("span", { class: "df-add" }, `+${add}`), h("span", { class: "df-del" }, `−${del}`)),
      btn(t("Bỏ hết"), "quiet", () => void act("code:drop", { all: true }, t("Đã bỏ mọi thay đổi"))),
      btn(t("Giữ hết"), "dark", () => void act("code:keep", { all: true }))) : null,
    h("div", { class: "df-where" }, icon(tree ? "Branch" : "Folder", 13),
      h("span", { class: "ell", title: state.folder.path },
        tree ? t("Bản làm việc riêng: {b}", { b: tree.branch }) : state.folder.path)),
    err,
    ...files.map(file),
    files.length || error ? null : empty("Check", t("Không có thay đổi nào chờ xem"),
      t("Khi Levitate sửa tệp trong thư mục này, từng chỗ đổi sẽ hiện ở đây.")),
    points.length ? h("details", { class: "df-points", open: showPoints,
      ontoggle: (e: Event) => { showPoints = (e.target as HTMLDetailsElement).open; } },
    h("summary", {}, t("Quay lại trước đó")),
    ...points.map((p) => h("div", { class: "row" },
      h("time", {}, new Date(p.at).toLocaleString(lang() === "en" ? "en-GB" : "vi-VN",
        { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })),
      h("span", { class: "grow ell", title: t(p.label) }, t(p.label)),
      btn(t("Quay lại"), "", () => void act("code:restore", { id: p.id }, t("Đã quay lại")))))) : null,
    undo ? h("div", { class: "df-undo", role: "status" }, h("span", {}, undo.text),
      btn(t("Hoàn tác"), "", () => void act("code:restore", { id: undo!.id }))) : null);
  if (document.scrollingElement) document.scrollingElement.scrollTop = y;
  if (focus) root.querySelector<HTMLElement>(`[aria-label="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

applyTheme();
followSpace("/panels/levitate.css");
const follow = (p: unknown) => {
  chat = (p as { chat?: string | null } | null)?.chat ?? "";
  open.clear();
  undo = null;
  error = "";
  void load();
};
on("panel:view", follow);
on("code:changed", (p) => {
  if ((p as { chat?: string } | null)?.chat === chat && !busy) void load();
});
void invoke("panel:view").then(follow, (e: unknown) => {
  error = said(e);
  draw();
});
