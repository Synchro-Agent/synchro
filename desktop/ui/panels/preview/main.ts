// Khung Xem trước: mở trang web hay tệp HTML, slide, ảnh của dự án ngay cạnh đoạn chat, đổi bề rộng và nền sáng tối,
// chỉnh thẳng trên trang, so các bản, chụp rồi vẽ lên ảnh để nhờ sửa, và gửi lỗi console vào đoạn chat. Trang là một
// view riêng của app nằm đè lên .pv-stage; trang này chỉ báo chỗ trống.
import type { PreviewServers, PreviewView } from "../../../src/preview";
import type { SeenPages } from "../../../src/preview/editing";
import type { Compared, Version } from "../../../src/preview/versions";
import type { FromPage } from "../../../../shared/visualedit/protocol";
import { applyTheme, h, icon, invoke, lang, mount, on, said, t } from "../../approval/local";
import { followSpace } from "../../kit/space";
import { btn, card, option, tool } from "../simulator/kit";
import { type Mark, spot, strokes } from "../simulator/marks";
import { compareView } from "./compare";
import { type Editing, startEditing } from "./edit";

const SIZE_NAMES: [PreviewView["size"], string][] = [["fit", "Vừa khung"], ["phone", "Điện thoại"],
  ["tablet", "Máy tính bảng"], ["laptop", "Máy tính nhỏ"], ["desktop", "Máy tính"], ["wide", "Màn hình rộng"]];
const LOOKS = { auto: ["Sun", "Nền trang: theo máy"], light: ["Sun", "Nền trang: sáng"], dark: ["Moon",
  "Nền trang: tối"] } as const;
const NEXT = { auto: "light", light: "dark", dark: "auto" } as const;

const bar = h("div", { class: "xc-bar" });
const note = h("p", { class: "pv-note", role: "status" });
const stage = h("div", { class: "pv-stage" });
const side = h("div", { class: "pv-side" });
const main = h("div", { class: "pv-main" }, stage, side);
const errs = h("div", { class: "pv-errs" });
const foot = h("div", { class: "pv-foot" });
const url = h("input", { class: "pv-in grow", type: "text", maxlength: "4000", autocomplete: "off",
  spellcheck: "false", placeholder: t("localhost:3000 hay tệp trong thư mục"), "aria-label": t("Địa chỉ trang") });
const own = h("input", { class: "pv-in pv-own", type: "text", inputmode: "numeric", maxlength: "4",
  "aria-label": t("Bề rộng riêng") });
const ask = h("textarea", { class: "pv-in grow", rows: "2", maxlength: "4000", placeholder: t("Cần sửa gì ở đây?"),
  "aria-label": t("Cần sửa gì ở đây?") });
const cv = h("canvas", { class: "pv-pic", role: "img" });
const g = cv.getContext("2d")!;

let chat = "";
let v: PreviewView | null = null;
let servers: PreviewServers | null = null;
let files: SeenPages = [];
let edit: Editing | null = null;
let full = false;
let owning = false;
let versions: Version[] | null = null;
let versus: HTMLElement | null = null;
let error = "";
let said1 = "";
let open = false;
let busy = false;
let pic: HTMLImageElement | null = null;
let marks: Mark[] = [];
let seq = 0;

const call = <T>(ch: string, p: Record<string, unknown> = {}) => invoke<T>(`preview:${ch}`, { chat, ...p });
async function act(f: () => Promise<unknown>) {
  error = said1 = "";
  busy = true;
  draw();
  try {
    await f();
  } catch (e) {
    error = said(e);
  }
  busy = false;
  await load();
}
async function load() {
  const my = ++seq;
  try {
    const got = chat ? await call<PreviewView>("view") : null;
    if (my !== seq) return;
    v = got;
  } catch (e) {
    if (my !== seq) return;
    error = said(e);
  }
  if (v?.errors.length === 0) open = false;
  draw();
  if (!v?.url) void find();
}
async function find() {
  const my = chat;
  if (!my) return;
  // Hỏi song song, cái nào có trước hiện trước: dò máy chủ đang chạy có khi mất vài giây.
  const ask = <T>(ch: string, put: (r: T | null) => void) => call<T>(ch).catch((e: unknown) => {
    console.warn("[preview] tìm thứ để xem:", ch, e);
    return null;
  }).then((r) => { if (my === chat) { put(r); draw(); } });
  await Promise.all([ask<SeenPages>("pages", (r) => { files = r ?? []; }),
    ask<PreviewServers>("servers", (r) => { servers = r ?? []; })]);
}
const go = (to: string) => act(async () => {
  await stopEdit();
  leaveVersion();
  await call("go", { url: to });
});

// ---- Chỉnh trên trang
async function stopEdit() {
  const was = edit;
  edit = null;
  await was?.close();
}
const toggleEdit = () => act(async () => {
  if (edit) return stopEdit();
  leaveVersion();
  const mine = await startEditing(side, { call, levitate: chat.startsWith("code-"), changed: draw,
    root: () => files.find((f) => f.pages.some((p) => p.path === v?.file))?.root ?? files[0]?.root ?? "",
    leave: () => { if (edit) void toggleEdit(); }, wrong: (e) => { error = said(e); draw(); } });
  edit = mine;
});

// ---- Các bản
const when = (ms: number) => new Date(ms).toLocaleString(lang() === "en" ? "en-GB" : "vi-VN",
  { hour: "2-digit", minute: "2-digit", ...(new Date(ms).toDateString() === new Date().toDateString() ? {}
    : { day: "numeric", month: "numeric" }) });
function leaveVersion() { versions = null; versus = null; }
const showVersions = () => act(async () => {
  if (versions || versus) return leaveVersion();
  await stopEdit();
  versions = await call<Version[]>("versions");
});
const compare = (x: Version) => act(async () => {
  const c = await call<Compared>("compare", { id: x.id });
  versus = compareView(c, t(x.label || "Một lượt làm việc"), when(x.at), () => { leaveVersion(); draw(); });
});
const fill = (yes: boolean) => act(async () => {
  await call("fill", { on: yes });
  full = yes;
  document.documentElement.toggleAttribute("data-full", yes);
});
own.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { owning = false; draw(); }
  if (e.key !== "Enter") return;
  void act(() => call("size", { own: Number(own.value) }));
});

url.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) {
    void go(url.value);
    url.blur();
  }
  if (e.key === "Escape") url.blur();
});
url.addEventListener("focus", () => url.select());
url.addEventListener("blur", () => setTimeout(draw, 0));

// ---- Chụp và vẽ
const snap = () => act(async () => {
  await stopEdit();
  const s = await call<{ src: string }>("shot");
  const i = new Image();
  i.src = s.src;
  await i.decode();
  [cv.width, cv.height] = [i.naturalWidth, i.naturalHeight];
  cv.style.setProperty("--ratio", String(cv.width / cv.height));
  cv.setAttribute("aria-label", t("Ảnh trang, vẽ lên chỗ cần sửa"));
  marks = [];
  pic = i;
  paint();
}).then(() => { if (pic) ask.focus(); });
function paint() {
  if (!pic) return;
  g.drawImage(pic, 0, 0);
  strokes(g, marks);
}
const leave = () => {
  pic = null;
  ask.value = "";
  draw();
};
const share = () => act(async () => {
  await call("send", { png: cv.toDataURL("image/png"), text: ask.value });
  leave();
  said1 = t("Đã gửi vào đoạn chat");
});
let drawing = false;
cv.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  cv.setPointerCapture(e.pointerId);
  drawing = true;
  marks.push([spot(cv, e)]);
  paint();
});
cv.addEventListener("pointermove", (e) => {
  if (!drawing) return;
  marks.at(-1)!.push(spot(cv, e));
  paint();
});
for (const ev of ["pointerup", "pointercancel"] as const)
  cv.addEventListener(ev, () => { drawing = false; draw(); });

// ---- Vẽ khung
const short = (u: string) => u.replace(/^http:\/\/(?=localhost|127\.|\[::1\])/, "").replace(/\/$/, "");
function drawBar() {
  const live = !!v?.url;
  if (document.activeElement !== url) url.value = v?.file || short(v?.url ?? "");
  url.disabled = !chat;
  const nav = (to: string) => () => void act(async () => {
    if (to !== "reload") await stopEdit();
    await call("nav", { to });
  });
  const line = h("div", { class: "xc-line pv-nav" },
    tool("ChevronL", t("Lùi"), nav("back"), { off: !v?.back }),
    tool("ChevronR", t("Tới"), nav("fwd"), { off: !v?.fwd }),
    v?.loading ? tool("X", t("Dừng tải"), nav("stop")) : tool("Retry", t("Tải lại"), nav("reload"), { off: !live }),
    url, tool("External", t("Mở bằng trình duyệt"), () => void act(() => call("outside")), { off: !live }),
    live ? tool(full ? "Collapse" : "Expand", full ? t("Thoát toàn màn hình") : t("Toàn màn hình"),
      () => void fill(!full)) : null);
  if (pic) {
    return mount(bar, h("div", { class: "xc-line" }, h("span", { class: "grow muted" }, t("Vẽ lên chỗ cần sửa")),
      btn(t("Hoàn tác"), "", () => { marks.pop(); paint(); draw(); }, { off: !marks.length }),
      btn(t("Hủy"), "", leave)));
  }
  if (!live) return mount(bar, line);
  const size = h("select", { class: "xc-sel", "aria-label": t("Bề rộng trang"), onchange: () => {
    owning = size.value === "own";
    if (!owning) return void act(() => call("size", { size: size.value }));
    draw();
    own.focus();
  } }, ...SIZE_NAMES.map(([k, l]) => option(k, t(l))), option("own", v!.own ? `${v!.own} px` : t("Cỡ khác")));
  size.value = owning || v!.own ? "own" : v!.size;
  if (document.activeElement !== own) own.value = v!.own ? String(v!.own) : "";
  const n = v!.errors.length, off = busy || v!.dead, look = LOOKS[v!.look];
  mount(bar, line, h("div", { class: "xc-line pv-tools" }, size, owning ? own : null,
    tool(look[0], t(look[1]), () => void act(() => call("look", { look: NEXT[v!.look] })),
      { off, on: v!.look !== "auto" }),
    edit ? null : tool("Camera", t("Chụp và vẽ"), () => void snap(), { off }),
    tool("History", t("Các bản"), () => void showVersions(), { off, on: !!(versions || versus) }),
    chat.startsWith("code-") && !edit && /\.(?:html?|svg)$/i.test(v!.file)
      ? tool("Shapes", t("Lưu thành artifact"), () => void act(() => call("keep")), { off }) : null,
    n ? h("button", { class: "pv-bad", type: "button", "aria-expanded": String(open),
      onclick: () => { open = !open; draw(); } }, icon("Alert", 14), t("{n} lỗi", { n })) : null,
    h("span", { class: "xc-state ell", role: "status" }, v!.loading ? t("Đang tải…") : said1),
    ...(edit ? [undoB("undo"), undoB("redo")] : []),
    chat.startsWith("code-") && !edit ? h("button", { class: "btn pv-pub", type: "button", disabled: off,
      title: t("Đưa lên web"), "aria-label": t("Đưa lên web"), onclick: () => void act(() => call("publish")) },
    icon("Rocket", 14), h("span", {}, t("Đưa lên web"))) : null,
    btn(edit ? t("Xong") : t("Chỉnh"), edit ? "dark" : "", () => void toggleEdit(), { off,
      name: edit ? t("Xong") : t("Chỉnh trên trang") })));
}
function undoB(k: "undo" | "redo") {
  const b = tool("Restore", k === "undo" ? t("Hoàn tác") : t("Làm lại"), () => edit?.back(k), { off: !edit?.can[k] });
  if (k === "redo") b.classList.add("pv-flip");
  return b;
}
function versionList() {
  const l = versions!;
  return h("div", { class: "pv-list" }, h("div", { class: "xc-head" }, h("span", { class: "grow" },
    t("Xem trước và sau")), btn(t("Đóng"), "", () => { leaveVersion(); draw(); })),
  ...(l.length ? l.map((x) => h("button", { class: "pv-row", type: "button", disabled: busy,
    onclick: () => void compare(x) }, h("span", { class: "grow ell" }, t(x.label || "Một lượt làm việc")),
  h("span", { class: "muted" }, when(x.at))))
    : [h("p", { class: "pv-none" }, t("Mỗi lượt và mỗi lần chỉnh sẽ có một mục ở đây."))]));
}
function drawStage() {
  if (pic) return mount(stage, h("div", { class: "pv-fit" }, cv));
  if (versus) return mount(stage, versus);
  if (versions) return mount(stage, versionList());
  if (v?.url && !v.dead) return mount(stage);
  if (v?.dead) {
    return mount(stage, card("Globe", t("Chưa xem được trang"), t(v.error),
      btn(t("Tải lại"), "dark", () => void act(() => call("nav", { to: "reload" })))), running());
  }
  if (!chat) return mount(stage, card("Globe", t("Chưa mở đoạn chat"), t("Mở một đoạn chat hay phiên để xem trang.")));
  const some = files.some((f) => f.pages.length);
  mount(stage, card("Globe", t("Chưa mở trang nào"), servers?.length ? t("Chọn máy chủ đang chạy của dự án.")
    : some ? t("Chọn một trang trong thư mục.") : t("Chạy máy chủ dev trong Terminal, hoặc nhập địa chỉ ở trên."),
  ...(servers?.length || some ? [] : [btn(t("Tìm lại"), "", () => void find())])), running(), pages());
}
/** Trang, slide, ảnh có trong thư mục, mới sửa đứng trước. */
const pages = () => {
  const all = files.flatMap((f) => f.pages.map((p) => ({ ...p, root: f.root })))
    .sort((a, b) => b.at - a.at).slice(0, 40);
  return all.length ? h("div", { class: "pv-run pv-files" }, ...all.map((p) =>
    h("button", { type: "button", onclick: () => void go(files.length > 1 ? `${p.root}/${p.path}` : p.path) },
      icon(/\.html?$/i.test(p.path) ? "Globe" : /\.pdf$/i.test(p.path) ? "File" : "Image", 15),
      h("span", { class: "grow ell" }, p.path), h("span", { class: "muted" }, when(p.at))))) : null;
};
const running = () => (servers?.length ? h("div", { class: "pv-run" }, ...servers.map((s) =>
  h("button", { type: "button", onclick: () => void go(s.url) }, icon("Globe", 15),
    h("span", { class: "grow ell" }, short(s.url)),
    h("span", { class: "muted ell" }, `${s.dir} · ${s.name}`)))) : null);
function drawRest() {
  const say = error || (v && !v.dead && v.error ? t(v.error) : "");
  note.textContent = say;
  note.hidden = !say;
  errs.hidden = !open || !!pic || !v?.errors.length;
  if (!errs.hidden) {
    mount(errs, h("div", { class: "xc-head" }, h("span", { class: "grow" }, t("Lỗi trên trang")),
      btn(t("Sửa hết"), "dark", () => void act(async () => {
        await call("fix");
        said1 = t("Đã gửi vào đoạn chat");
        open = false;
      }), { off: busy })),
    h("ul", { class: "xc-list" }, ...v!.errors.map((l) => h("li", {}, h("div", { class: "xc-msg" }, l.text),
      l.at ? h("div", { class: "xc-at" }, l.at) : null))));
  }
  const s = v?.slides, deck = !!s && s.n > 1 && !v?.dead && !versions && !versus;
  const slide = (to: number) => () => void act(() => call("slide", { to }));
  mount(foot, pic ? h("div", { class: "xc-line pv-ask" }, ask,
    h("div", { class: "pv-col" }, btn(t("Gửi"), "dark", () => void share(), { off: busy })))
    : deck ? h("div", { class: "xc-line pv-slides" },
      tool("ChevronL", t("Slide trước"), slide(s.cur - 1), { off: !s.cur }), h("span", {}, `${s.cur + 1} / ${s.n}`),
      tool("ChevronR", t("Slide sau"), slide(s.cur + 1), { off: s.cur >= s.n - 1 })) : null);
  foot.hidden = !pic && !deck;
  main.toggleAttribute("data-edit", !!edit);
}
let sent = "";
/** Báo chỗ trống cho app; khung cần cả chỗ đó (thẻ, ảnh đang vẽ) thì báo null để view trang ẩn đi. */
function place() {
  if (!chat) return;
  const b = stage.getBoundingClientRect();
  const rect = v?.url && !v.dead && !pic && !versions && !versus
    ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
  const now = JSON.stringify([chat, rect]);
  if (now === sent) return;
  sent = now;
  call("stage", { rect }).catch((e: unknown) => {
    sent = "";
    console.warn("[preview] báo chỗ trống:", e);
  });
}
function draw() {
  const at = document.activeElement as HTMLElement | null;
  const name = at?.getAttribute("aria-label") ?? at?.textContent;
  drawBar();
  drawStage();
  drawRest();
  place();
  // Vẽ lại thay các nút: trả tiêu điểm về nút cùng tên.
  if (at && at !== document.body && !at.isConnected && name) {
    [...document.querySelectorAll<HTMLElement>("button,select")]
      .find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)?.focus({ preventScroll: true });
  } else if (at?.isConnected && document.activeElement !== at) at.focus({ preventScroll: true });
}

function follow(c: string | null) {
  if ((c ?? "") === chat && v) return;
  stopEdit().catch((e: unknown) => console.warn("[preview] dừng chỉnh:", e));
  if (full) void fill(false);
  chat = c ?? "";
  v = null;
  servers = null;
  pic = null;
  open = owning = false;
  leaveVersion();
  error = said1 = "";
  void load();
}
applyTheme();
followSpace("/panels/levitate.css");
document.getElementById("root")!.append(bar, note, main, errs, foot);
new ResizeObserver(place).observe(stage);
on("panel:view", (p) => follow((p as { chat: string | null }).chat));
on("panel:arg", () => void load());
on("preview:changed", (p) => { if ((p as { chat: string }).chat === chat && !busy) void load(); });
on("preview:said", (p) => { const o = p as { chat: string; m: FromPage }; if (o.chat === chat) edit?.said(o.m); });
on("preview:moved", (p) => { if ((p as { chat: string }).chat === chat) edit?.moved(); });
// Esc: đang chỉnh thì trang tự báo qua khung chỉnh; còn lại là thoát toàn màn hình.
const escape = () => { if (full && !edit && !pic) void fill(false); };
on("preview:escape", escape);
addEventListener("keydown", (e) => { if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) escape(); });
draw();
invoke<{ chat: string | null }>("panel:view").then((p) => follow(p.chat), (e: unknown) => said(e));
