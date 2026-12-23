// Khung Xem trước: mở trang web của dự án ngay cạnh đoạn chat, đổi bề rộng như điện thoại hay máy tính bảng, chụp rồi
// vẽ lên ảnh để nhờ sửa, và gửi lỗi console vào đoạn chat. Trang web là một view riêng của app nằm đè lên .pv-stage;
// trang này chỉ báo chỗ trống.
import type { PreviewServers, PreviewView } from "../../../src/preview";
import { applyTheme, h, icon, invoke, mount, on, said, t } from "../../approval/local";
import { followSpace } from "../../kit/space";
import { btn, card, option, tool } from "../simulator/kit";
import { type Mark, spot, strokes } from "../simulator/marks";

const SIZE_NAMES: [PreviewView["size"], string][] = [["fit", "Vừa khung"], ["phone", "Điện thoại"],
  ["tablet", "Máy tính bảng"], ["desktop", "Máy tính"]];

const bar = h("div", { class: "xc-bar" });
const note = h("p", { class: "pv-note", role: "status" });
const stage = h("div", { class: "pv-stage" });
const errs = h("div", { class: "pv-errs" });
const foot = h("div", { class: "dv-foot" });
const url = h("input", { class: "dv-in grow", type: "text", maxlength: "4000", autocomplete: "off",
  spellcheck: "false", placeholder: "localhost:3000", "aria-label": t("Địa chỉ trang") });
const ask = h("textarea", { class: "dv-in grow", rows: "2", maxlength: "4000", placeholder: t("Cần sửa gì ở đây?"),
  "aria-label": t("Cần sửa gì ở đây?") });
const cv = h("canvas", { class: "pv-pic", role: "img" });
const g = cv.getContext("2d")!;

let chat = "";
let v: PreviewView | null = null;
let servers: PreviewServers | null = null;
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
  try {
    const got = chat ? await call<PreviewServers>("servers") : [];
    if (my !== chat) return;
    servers = got;
  } catch (e) {
    console.warn("[preview] tìm máy chủ đang chạy:", e);
    servers = [];
  }
  draw();
}
const go = (to: string) => act(() => call("go", { url: to }));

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
  if (document.activeElement !== url) url.value = short(v?.url ?? "");
  url.disabled = !chat;
  const nav = (to: string) => () => void act(() => call("nav", { to }));
  const line = h("div", { class: "xc-line pv-nav" },
    tool("ChevronL", t("Lùi"), nav("back"), { off: !v?.back }),
    tool("ChevronR", t("Tới"), nav("fwd"), { off: !v?.fwd }),
    v?.loading ? tool("X", t("Dừng tải"), nav("stop")) : tool("Retry", t("Tải lại"), nav("reload"), { off: !live }),
    url, tool("External", t("Mở bằng trình duyệt"), () => void act(() => call("outside")), { off: !live }));
  if (pic) {
    return mount(bar, h("div", { class: "xc-line" }, h("span", { class: "grow muted" }, t("Vẽ lên chỗ cần sửa")),
      btn(t("Hoàn tác"), "", () => { marks.pop(); paint(); draw(); }, { off: !marks.length }),
      btn(t("Hủy"), "", leave)));
  }
  if (!live) return mount(bar, line);
  const size = h("select", { class: "xc-sel", "aria-label": t("Bề rộng trang"),
    onchange: () => void act(() => call("size", { size: size.value })) },
  ...SIZE_NAMES.map(([k, l]) => option(k, t(l))));
  size.value = v!.size;
  const n = v!.errors.length;
  mount(bar, line, h("div", { class: "xc-line" }, size,
    tool("Camera", t("Chụp và vẽ"), () => void snap(), { off: busy || v!.dead }),
    n ? h("button", { class: "pv-bad", type: "button", "aria-expanded": String(open),
      onclick: () => { open = !open; draw(); } }, icon("Alert", 14), t("{n} lỗi", { n })) : null,
    h("span", { class: "xc-state ell", role: "status" }, v!.loading ? t("Đang tải…") : said1)));
}
function drawStage() {
  if (pic) return mount(stage, h("div", { class: "pv-fit" }, cv));
  if (v?.url && !v.dead) return mount(stage);
  if (v?.dead) {
    return mount(stage, card("Globe", t("Chưa xem được trang"), t(v.error),
      btn(t("Tải lại"), "dark", () => void act(() => call("nav", { to: "reload" })))), running());
  }
  if (!chat) return mount(stage, card("Globe", t("Chưa mở đoạn chat"), t("Mở một đoạn chat hay phiên để xem trang.")));
  mount(stage, card("Globe", t("Chưa mở trang nào"), servers?.length ? t("Chọn máy chủ đang chạy của dự án.")
    : t("Chạy máy chủ dev trong Terminal, hoặc nhập địa chỉ ở trên."),
  ...(servers?.length ? [] : [btn(t("Tìm lại"), "", () => void find())])), running());
}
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
  mount(foot, pic ? h("div", { class: "xc-line dv-note" }, ask,
    h("div", { class: "dv-col" }, btn(t("Gửi"), "dark", () => void share(), { off: busy }))) : null);
  foot.hidden = !pic;
}
let sent = "";
/** Báo chỗ trống cho app; khung cần cả chỗ đó (thẻ, ảnh đang vẽ) thì báo null để view trang ẩn đi. */
function place() {
  if (!chat) return;
  const b = stage.getBoundingClientRect();
  const rect = v?.url && !v.dead && !pic ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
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
  chat = c ?? "";
  v = null;
  servers = null;
  pic = null;
  open = false;
  error = said1 = "";
  void load();
}
applyTheme();
followSpace("/panels/levitate.css");
document.getElementById("root")!.append(bar, note, stage, errs, foot);
new ResizeObserver(place).observe(stage);
on("panel:view", (p) => follow((p as { chat: string | null }).chat));
on("panel:arg", () => void load());
on("preview:changed", (p) => { if ((p as { chat: string }).chat === chat && !busy) void load(); });
draw();
invoke<{ chat: string | null }>("panel:view").then((p) => follow(p.chat), (e: unknown) => said(e));
