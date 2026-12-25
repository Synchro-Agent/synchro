// Khung Tệp (view cục bộ app://local/panels/files/): cây thư mục đã cấp cho đoạn chat đang mở và ô sửa mã trên tệp
// thật. Tệp đổi ở chỗ khác thì khung theo kịp: chưa sửa gì thì tự tải bản mới, đang sửa dở thì hỏi. Chữ chưa lưu nằm
// lại trong trình duyệt của khung, nên đổi đoạn chat, đổi ngôn ngữ hay thoát app không làm mất.
import type { GrantView } from "../../../src/contracts";
import type { BackupEntry } from "../../../src/agent/fs/backup";
import type { FileEntry, FileList, FileText, SaveResult } from "../../../src/agent/fs/filepanel";
import { applyTheme, h, icon, invoke, lang, mount, on, said, t } from "../../approval/local";
import { followSpace } from "../../kit/space";
import { Editor, makeModel, type Model, paint, replaceText, textOf } from "./editor";
import "./files.css";

type Doc = { chat: string; path: string; model: Model; rev: string | null; clean: number; writable: boolean;
  secret: boolean; note: "" | "changed" | "gone" };
type Draft = { text: string; rev: string | null };
type Item = { label: string; icon: string; run: () => void; danger?: boolean };

const root = document.getElementById("root")!;
const tree = h("div", { class: "fp-tree" });
const side = h("div", { class: "fp-side" });
let chat = "";
let roots: { grants: GrantView[]; draft: string } = { grants: [], draft: "" };
let backups: BackupEntry[] = [];
const open = new Set<string>();
const dirs = new Map<string, FileList>();
const seen = new Map<string, number>();
const docs = new Map<string, Doc>();
const last = new Map<string, string>();
let doc: Doc | null = null;
// Tệp mở không được (ảnh, tệp lớn…): vẫn chọn được để mở bằng app khác.
let blocked: { path: string; why: string } | null = null;
let naming: { at: string; dir: boolean; from: string; box?: HTMLInputElement } | null = null;

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const parent = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
const keyOf = (c: string, p: string) => `tep:${c}:${p}`;
const dirty = (d: Doc) => d.model.getAlternativeVersionId() !== d.clean;
const call = <T>(name: string, o: Record<string, unknown> = {}) => invoke<T>(`files:${name}`, { chat, ...o });

const err = h("div", { id: "err", class: "fp-err", role: "alert" });
const fail = (e: unknown) => {
  err.textContent = said(e);
};
const act = (f: () => Promise<unknown>) => {
  err.textContent = "";
  void f().catch(fail);
};

// ---- chữ chưa lưu ----
// Tệp chứa khóa hay mật khẩu chỉ giữ trong phiên này, không để lại bản nháp trên đĩa.
const store = (d: { secret: boolean }) => (d.secret ? sessionStorage : localStorage);
function keep(d: Doc) {
  const k = keyOf(d.chat, d.path);
  if (!dirty(d)) return void store(d).removeItem(k);
  try {
    store(d).setItem(k, JSON.stringify({ text: textOf(d.model), rev: d.rev } satisfies Draft));
  } catch (e) {
    // Hết chỗ của trình duyệt: chữ vẫn còn trong ô sửa, chỉ là thoát app thì mất.
    fail(new Error("Chưa giữ được bản nháp. Hãy lưu tệp trước khi thoát.", { cause: e }));
  }
}
const draftOf = (p: string): Draft | null => {
  const raw = sessionStorage.getItem(keyOf(chat, p)) ?? localStorage.getItem(keyOf(chat, p));
  return raw ? (JSON.parse(raw) as Draft) : null;
};
const unsaved = (p: string) => {
  const d = docs.get(keyOf(chat, p));
  return d ? dirty(d) : draftOf(p) !== null;
};
const unsavedIn = (p: string) =>
  [...Object.keys(localStorage), ...Object.keys(sessionStorage), ...docs.keys()].some((k) => {
    const pre = keyOf(chat, "");
    const at = k.slice(pre.length);
    return k.startsWith(pre) && (at === p || at.startsWith(`${p}/`)) && unsaved(at);
  });

// ---- ô sửa ----
const editor = new Editor(() => act(save));
const head = h("div", { class: "fp-head" });
const note = h("div", { class: "fp-note", role: "status" });
const blank = h("div", { class: "fp-blank" });
side.append(head, note, editor.find, editor.box, blank);

function drop(d: Doc) {
  store(d).removeItem(keyOf(d.chat, d.path));
  docs.delete(keyOf(d.chat, d.path));
  if (doc === d) {
    doc = null;
    editor.show(null, true);
  }
  d.model.dispose();
}

let turn = 0;
async function show(p: string, focus = true) {
  const me = ++turn;
  const k = keyOf(chat, p);
  blocked = null;
  let d = docs.get(k);
  const old = d;
  if (!d) {
    const saved = draftOf(p);
    let f: FileText;
    try {
      f = await call<FileText>("read", { path: p });
    } catch (e) {
      if (me !== turn) return;
      doc = null;
      editor.show(null, true);
      blocked = { path: p, why: said(e) };
      return draw();
    }
    if (me !== turn) return;
    seen.set(p, f.at);
    const model = makeModel(p, f.text);
    const made: Doc = { chat, path: p, model, rev: f.rev, clean: model.getAlternativeVersionId(), writable: f.writable,
      secret: f.secret, note: "" };
    d = made;
    if (saved && saved.text !== f.text) {
      replaceText(model, saved.text);
      made.note = saved.rev === f.rev ? "" : "changed";
    }
    docs.set(k, made);
    let timer = 0;
    model.onDidChangeContent(() => {
      drawHead();
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!model.isDisposed()) keep(made);
      }, 300);
    });
  }
  doc = d;
  last.set(chat, p);
  sessionStorage.setItem(`mo:${chat}`, p);
  editor.show(d.model, !d.writable);
  draw();
  if (focus) editor.focus();
  if (!old) return;
  // Tệp đã mở từ trước, lúc nằm phía sau thì không ai canh: xem nó có đổi trên đĩa không.
  const [at] = await call<number[]>("stat", { paths: [p] });
  if (at === seen.get(p)) return;
  seen.set(p, at);
  await moved(old, at);
}

async function save() {
  const d = doc;
  if (!d || !d.writable || (!dirty(d) && d.note !== "gone")) return;
  const at = d.model.getAlternativeVersionId();
  const r = await invoke<SaveResult>("files:save", { chat: d.chat, path: d.path, text: textOf(d.model), rev: d.rev });
  if ("changed" in r) {
    d.note = "changed";
    return drawHead();
  }
  d.rev = r.rev;
  seen.set(d.path, r.at);
  d.clean = at;
  d.note = "";
  keep(d);
  draw();
  await refresh();
}

/** Lấy bản trên đĩa. mine: giữ chữ đang sửa, coi như đã biết bản mới; lần lưu tới ghi đè lên bản đó. */
async function sync(d: Doc, mine: boolean) {
  const f = await invoke<FileText>("files:read", { chat: d.chat, path: d.path });
  d.rev = f.rev;
  seen.set(d.path, f.at);
  d.writable = f.writable;
  d.note = "";
  if (!mine && f.text !== textOf(d.model)) replaceText(d.model, f.text);
  if (!mine || f.text === textOf(d.model)) d.clean = d.model.getAlternativeVersionId();
  keep(d);
  if (doc === d) editor.show(d.model, !d.writable);
  draw();
}

/** Tệp đang mở vừa có lần sửa mới trên đĩa. */
async function moved(d: Doc, mtime: number) {
  if (!mtime) {
    d.note = "gone";
    return drawHead();
  }
  const f = await invoke<FileText>("files:read", { chat: d.chat, path: d.path });
  if (f.rev === d.rev) {
    if (d.note === "gone") d.note = "";
    return drawHead();
  }
  if (!dirty(d)) return sync(d, false);
  d.note = "changed";
  drawHead();
}

// ---- cây thư mục ----
const top = () => [...roots.grants.map((g) => g.root), roots.draft].filter(Boolean);
async function refresh() {
  const c = chat;
  const paths = [...new Set([...top(), ...open])];
  const lists = await Promise.all(paths.map((p) => call<FileList>("list", { path: p }).catch((e: unknown) => {
    // Thư mục con vừa bị xóa: thu lại. Gốc mất thì hiện lý do ngay trong khung.
    if (open.delete(p)) console.warn("[files]", p, e);
    else fail(e);
    return { list: [], more: 0, at: 0 } satisfies FileList;
  })));
  backups = await invoke<BackupEntry[]>("files:backups");
  if (c !== chat) return;
  dirs.clear();
  paths.forEach((p, i) => {
    dirs.set(p, lists[i]);
    seen.set(p, lists[i].at);
  });
  draw();
}

async function toggle(p: string) {
  if (open.delete(p)) return drawTree();
  const l = await call<FileList>("list", { path: p });
  dirs.set(p, l);
  seen.set(p, l.at);
  open.add(p);
  drawTree();
}

let closeMenu = () => {};
function menu(from: HTMLElement, items: Item[]) {
  closeMenu();
  const box = h("div", { class: "fp-menu", role: "menu" });
  closeMenu = () => {
    if (!box.isConnected) return;
    const inside = box.contains(document.activeElement);
    box.remove();
    from.setAttribute("aria-expanded", "false");
    if (inside) from.focus();
  };
  for (const it of items)
    box.append(h("button", { class: it.danger ? "danger" : "", role: "menuitem", type: "button", onclick: () => {
      closeMenu();
      it.run();
    } }, icon(it.icon, 14), it.label));
  box.addEventListener("keydown", (e) => {
    const all = [...box.children] as HTMLElement[];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") all[(i + 1) % all.length].focus();
    else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length].focus();
    else if (e.key === "Escape" || e.key === "Tab") closeMenu();
    else return;
    e.preventDefault();
  });
  document.body.append(box);
  const r = from.getBoundingClientRect();
  const up = r.bottom + box.offsetHeight + 8 > innerHeight;
  box.style.top = `${Math.max(8, up ? r.top - box.offsetHeight - 4 : r.bottom + 4)}px`;
  box.style.left = `${Math.max(8, Math.min(r.right - box.offsetWidth, innerWidth - box.offsetWidth - 8))}px`;
  from.setAttribute("aria-expanded", "true");
  (box.firstElementChild as HTMLElement).focus();
}
document.addEventListener("pointerdown", (e) => {
  if (!(e.target as HTMLElement).closest(".fp-menu")) closeMenu();
});
addEventListener("blur", () => closeMenu());

function startNew(dir: string) {
  act(async () => {
    if (!top().includes(dir) && !open.has(dir)) await toggle(dir);
    naming = { at: dir, dir: true, from: "" };
    drawTree();
  });
}
function rename(p: string) {
  if (unsavedIn(p)) return fail(new Error("Có chữ chưa lưu ở đây. Lưu trước rồi thử lại."));
  naming = { at: p, dir: false, from: base(p) };
  drawTree();
}
function toTrash(p: string) {
  if (unsavedIn(p)) return fail(new Error("Có chữ chưa lưu ở đây. Lưu trước rồi thử lại."));
  act(async () => {
    await call("trash", { path: p });
    forget(p);
    await refresh();
  });
}
/** Đường dẫn này không còn (đổi tên, bỏ đi): đóng những tệp đang mở bên trong. */
function forget(p: string) {
  for (const d of [...docs.values()])
    if (d.chat === chat && (d.path === p || d.path.startsWith(`${p}/`))) drop(d);
  for (const o of [...open]) if (o === p || o.startsWith(`${p}/`)) open.delete(o);
  if (blocked?.path.startsWith(p)) blocked = null;
}

function nameBox(depth: number): HTMLElement {
  const n = naming!;
  const input = h("input", { type: "text", spellcheck: "false", value: n.from,
    "aria-label": n.dir ? t("Tên tệp mới") : t("Tên mới") });
  n.box = input;
  let done = false;
  const end = (go: boolean) => {
    if (done) return;
    done = true;
    naming = null;
    const name = input.value.trim();
    if (!go || !name || name === n.from) return drawTree();
    act(async () => {
      try {
        const to = await call<string>(n.dir ? "create" : "rename", { path: n.at, name });
        const was = doc?.path === n.at;
        if (!n.dir) forget(n.at);
        await refresh();
        if (n.dir || was) await show(to);
      } catch (e) {
        drawTree();
        throw e;
      }
    });
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") end(true);
    else if (e.key === "Escape") end(false);
  });
  input.addEventListener("blur", () => end(true));
  return h("div", { class: "fp-row", style: `--d:${depth}` }, icon("FileText", 14), input);
}

const dots = (label: string, items: () => Item[]) => {
  const b: HTMLButtonElement = h("button", { class: "fp-ib fp-more", type: "button", title: label, "aria-label": label,
    "aria-haspopup": "menu", "aria-expanded": "false",
    onclick: () => (b.getAttribute("aria-expanded") === "true" ? closeMenu() : menu(b, items())) }, icon("Dots", 14));
  return b;
};
const finder = (p: string): Item => ({ label: t("Hiện trong Finder"), icon: "Folder",
  run: () => act(() => call("reveal", { path: p })) });

function rows(dir: string, depth: number, rw: boolean): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (naming?.dir && naming.at === dir) out.push(nameBox(depth));
  const l = dirs.get(dir);
  for (const e of l?.list ?? []) {
    if (naming && !naming.dir && naming.at === e.path) {
      out.push(nameBox(depth));
      continue;
    }
    out.push(row(e, depth, rw));
    if (e.dir && open.has(e.path)) out.push(...rows(e.path, depth + 1, rw));
  }
  if (l && !l.list.length && !naming) out.push(h("div", { class: "fp-none", style: `--d:${depth}` }, t("(trống)")));
  if (l?.more) out.push(h("div", { class: "fp-none", style: `--d:${depth}` },
    t("Còn {n} mục nữa, xem trong Finder.", { n: l.more })));
  return out;
}
function row(e: FileEntry, depth: number, rw: boolean): HTMLElement {
  const isOpen = e.dir && open.has(e.path);
  const on = !e.dir && (doc?.path === e.path || blocked?.path === e.path);
  const name = h("button", { class: "fp-name", type: "button", title: e.path, "data-path": e.path,
    "aria-expanded": e.dir ? String(isOpen) : undefined, "aria-current": on ? "true" : undefined,
    onclick: () => act(() => (e.dir ? toggle(e.path) : show(e.path))) },
  e.dir ? icon("ChevronR", 12) : h("span", { class: "fp-gap" }),
  icon(e.dir ? (isOpen ? "FolderOpen" : "Folder") : "FileText", 14),
  // Tên tệp trên máy Mac có thể ghi dấu rời: ghép lại để cả tên vẽ bằng một phông.
  h("span", { class: "ell" }, e.name.normalize("NFC")),
  !e.dir && unsaved(e.path) ? h("span", { class: "fp-dot", title: t("Chưa lưu"), role: "img",
    "aria-label": t("Chưa lưu") }) : null);
  return h("div", { class: `fp-row${on ? " on" : ""}`, style: `--d:${depth}` }, name,
    dots(t("Tùy chọn cho {name}", { name: e.name }), () => [
      ...(e.dir && rw ? [{ label: t("Tệp mới"), icon: "Plus", run: () => startNew(e.path) }] : []),
      ...(e.dir ? [] : [{ label: t("Mở bằng app"), icon: "External", run: () => act(() => call("open",
        { path: e.path })) }]),
      finder(e.path),
      ...(rw ? [{ label: t("Đổi tên"), icon: "Pencil", run: () => rename(e.path) },
        { label: t("Bỏ vào Thùng rác"), icon: "Trash", danger: true, run: () => toTrash(e.path) }] : []),
    ]));
}

function section(dir: string, name: string, sub: string, rw: boolean, more: Item[]): HTMLElement {
  return h("section", {}, h("div", { class: "fp-root" }, h("b", { class: "ell", title: dir }, name),
    sub ? h("span", { class: "fp-sub" }, sub) : null, h("span", { class: "fp-fill" }),
    rw ? h("button", { class: "fp-ib", type: "button", title: t("Tệp mới"),
      "aria-label": t("Tệp mới trong {name}", { name }), onclick: () => startNew(dir) }, icon("Plus", 14)) : null,
    dots(t("Tùy chọn cho {name}", { name }), () => [finder(dir), ...more])), ...rows(dir, 0, rw));
}

let showCopies = false;
function drawTree() {
  // Đang gõ tên: để nguyên ô đó, gõ xong mới vẽ lại.
  if (naming?.box?.isConnected) return;
  // Vẽ lại cả cây: giữ chỗ cuộn và dòng đang được chọn bằng bàn phím.
  const top0 = tree.scrollTop;
  const at = (document.activeElement as HTMLElement | null)?.dataset?.path;
  const recent = backups.filter((b) => !chat || b.chat === chat).slice(0, 20);
  const folds = h("details", { class: "fp-copies", open: showCopies,
    ontoggle: (e: Event) => {
      showCopies = (e.target as HTMLDetailsElement).open;
    } }, h("summary", {}, icon("ChevronR", 12), t("Bản sao để hoàn tác")),
  ...recent.map((b) => h("div", { class: "fp-copy" }, h("span", { class: "ell", title: b.orig }, base(b.orig)),
    h("span", { class: "fp-sub" }, b.op === "trash" ? t("Thùng rác") : t("ghi đè"), " ",
      new Date(b.at).toLocaleTimeString(lang() === "vi" ? "vi-VN" : "en-US",
        { hour: "2-digit", minute: "2-digit" })),
    h("button", { class: "btn", type: "button", onclick: () => act(async () => {
      await invoke("files:restore", { id: b.id });
      await refresh();
    }) }, t("Hoàn tác")))));
  mount(tree, roots.grants.length ? null : h("p", { class: "fp-hint" },
    t("Chưa có thư mục nào cho đoạn chat này. Bấm + → Thêm thư mục trong ô soạn tin.")),
  ...roots.grants.map((g) => section(g.root, g.name, g.mode === "rw" ? "" : t("chỉ đọc"), g.mode === "rw", [
    { label: t("Gỡ quyền"), icon: "X", danger: true, run: () => act(async () => {
      if (unsavedIn(g.root)) throw new Error("Có chữ chưa lưu ở đây. Lưu trước rồi thử lại.");
      await call("removeGrant", { id: g.id });
      forget(g.root);
      await load();
    }) }])),
  roots.draft ? section(roots.draft, t("Thư mục nháp của đoạn chat"), "", true, []) : null,
  recent.length ? folds : null);
  tree.scrollTop = top0;
  const box = tree.querySelector("input");
  if (box) {
    const dot = box.value.lastIndexOf(".");
    box.focus();
    return box.setSelectionRange(0, dot > 0 ? dot : box.value.length);
  }
  if (at) (tree.querySelector(`[data-path="${CSS.escape(at)}"]`) as HTMLElement | null)?.focus();
}
tree.addEventListener("keydown", (e) => {
  const b = e.target as HTMLElement;
  if (!b.classList.contains("fp-name")) return;
  const all = [...tree.querySelectorAll<HTMLElement>(".fp-name")];
  const i = all.indexOf(b);
  const wide = b.getAttribute("aria-expanded");
  if (e.key === "ArrowDown") all[i + 1]?.focus();
  else if (e.key === "ArrowUp") all[i - 1]?.focus();
  else if ((e.key === "ArrowRight" && wide === "false") || (e.key === "ArrowLeft" && wide === "true")) b.click();
  else if (e.key === "ArrowLeft") all.find((x) => x.dataset.path === parent(b.dataset.path!))?.focus();
  else return;
  e.preventDefault();
});

function drawHead() {
  const p = doc?.path ?? blocked?.path ?? "";
  root.dataset.view = p ? "file" : "tree";
  const mod = !!doc && dirty(doc);
  mount(head, p ? h("button", { class: "fp-ib fp-back", type: "button", title: t("Danh sách tệp"),
    "aria-label": t("Danh sách tệp"), onclick: leave }, icon("Back", 15)) : null,
  p ? h("div", { class: "fp-title", title: p }, h("b", { class: "ell" }, base(p)),
    mod ? h("span", { class: "fp-dot", title: t("Chưa lưu"), role: "img", "aria-label": t("Chưa lưu") }) : null,
    h("span", { class: "fp-sub ell" }, where(p))) : null,
  doc && !doc.writable ? h("span", { class: "fp-sub" }, t("chỉ đọc")) : null,
  doc?.writable ? h("button", { class: "btn dark", type: "button", disabled: !mod && doc.note !== "gone",
    onclick: () => act(save) }, t("Lưu")) : null);
  const d = doc;
  mount(note, ...(d?.note === "changed" ? [
    h("span", {}, t("Tệp vừa đổi ở chỗ khác.")),
    h("button", { class: "btn", type: "button", onclick: () => act(() => sync(d, false)) }, t("Lấy bản mới")),
    h("button", { class: "btn", type: "button", onclick: () => act(() => sync(d, true)) }, t("Giữ bản này")),
  ] : d?.note === "gone" ? [h("span", {}, t("Tệp không còn trên đĩa.")),
    h("button", { class: "btn", type: "button", onclick: () => act(() => {
      d.rev = null;
      return save();
    }) }, t("Lưu lại")),
    h("button", { class: "btn", type: "button", onclick: () => {
      drop(d);
      draw();
    } }, t("Đóng"))] : []));
  editor.box.hidden = !doc;
  const b = blocked;
  mount(blank, ...(doc ? [] : b ? [icon("FileText", 24), h("p", {}, b.why),
    h("div", {}, h("button", { class: "btn", type: "button", onclick: () => act(() => call("open", { path: b.path })) },
      t("Mở bằng app")))] : [icon("FileText", 24), h("p", {}, t("Chọn một tệp để xem và sửa."))]));
}
const where = (p: string) => {
  const g = roots.grants.find((x) => p.startsWith(`${x.root}/`));
  return parent(g ? `${g.name}${p.slice(g.root.length)}` : base(p)).replace(/^\/$/, "");
};
/** Về danh sách tệp (khung hẹp chỉ đủ chỗ cho một bên). Chữ chưa lưu vẫn còn. */
function leave() {
  const p = doc?.path ?? blocked?.path ?? "";
  turn++;
  doc = null;
  blocked = null;
  last.delete(chat);
  sessionStorage.removeItem(`mo:${chat}`);
  editor.show(null, true);
  draw();
  (tree.querySelector(`[data-path="${CSS.escape(p)}"]`) as HTMLElement | null)?.focus();
}
function draw() {
  drawTree();
  drawHead();
}

// ---- theo kịp thay đổi trên đĩa ----
let busy = false;
async function watch() {
  if (busy || document.hidden || naming || !roots.draft) return;
  busy = true;
  try {
    const c = chat;
    const d = doc;
    const paths = [...top(), ...open, ...(d ? [d.path] : [])];
    const times = await call<number[]>("stat", { paths });
    if (c !== chat) return;
    const changed = paths.filter((p, i) => {
      const was = seen.get(p);
      seen.set(p, times[i]);
      return was !== undefined && was !== times[i];
    });
    if (d && doc === d && changed.includes(d.path)) await moved(d, times[paths.length - 1]);
    if (changed.some((p) => p !== d?.path)) await refresh();
  } finally {
    busy = false;
  }
}
setInterval(() => void watch().catch(fail), 2000);
addEventListener("focus", () => void watch().catch(fail));

async function load() {
  roots = await call<typeof roots>("roots");
  await refresh();
}
// Đoạn chat đang mở đổi (setView của web): khung Tệp theo đoạn chat đó, mở lại tệp đang xem dở ở đó.
async function follow(v: unknown) {
  chat = (v as { chat?: string | null } | null)?.chat ?? "";
  turn++;
  doc = null;
  blocked = null;
  naming = null;
  open.clear();
  seen.clear();
  editor.show(null, true);
  err.textContent = "";
  await load();
  const p = last.get(chat) ?? sessionStorage.getItem(`mo:${chat}`);
  if (p) await show(p, false);
}

applyTheme();
followSpace("/panels/levitate.css");
paint();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => paint());
root.className = "fp";
root.append(h("div", { class: "fp-left" }, tree, err), side);
drawHead();
on("panel:view", (v) => act(() => follow(v)));
act(async () => follow(await invoke("panel:view")));
