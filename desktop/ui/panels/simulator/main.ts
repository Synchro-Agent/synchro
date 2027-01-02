// Khung Xcode (view cục bộ app://local/panels/simulator/). Thẻ đầu là cả chiếc máy đang sống (device.ts). Thẻ
// "Dự án": chọn scheme và nơi chạy, dựng, chạy, kiểm thử, xem lỗi đúng tệp đúng dòng, gửi lỗi vào đoạn chat cho Synchro
// sửa. Việc do model khởi động cũng hiện ở đây. Bốn phần vẽ riêng: nhật ký chạy từng dòng không làm mất chỗ đang chọn
// trên thanh lựa chọn hay đoạn mã đang xem.
import type { Dest } from "../../../src/xcode/dest";
import type { Action, Job, JobState, View } from "../../../src/xcode/service";
import type { XcodeBridge } from "../../../src/mcpcu/mcp/xcodebridge";
import type { Problem } from "../../../src/xcode/xcresult";
import { applyTheme, h, icon, invoke, mount, on, said, t } from "../../approval/local";
import { followSpace } from "../../kit/space";
import { devicePane, type Gate } from "./device";
import { btn, option, tool, twin } from "./kit";

const root = document.getElementById("root")!;
const tabs = h("div", { class: "xc-tabs", role: "tablist" });
const page = h("div", { class: "xc-page" });
const bar = h("div", { class: "xc-bar" });
const body = h("div", { class: "xc-body" });
const pre = h("pre", { class: "xc-log", id: "log", tabindex: "0" });
const logBtn = h("button", { class: "xc-fold grow", type: "button", "aria-controls": "log",
  onclick: () => { logOpen = !logOpen; draw(); } }, t("Nhật ký"));
const logBox = h("section", { class: "xc-logbox" });

let chat = "";
let v: View | null = null;
let job: Job | null = null;
let error = "";
let sent = -1;
// Lần tải mới nhất thắng: trả lời của đoạn chat trước tới muộn không vẽ đè.
let seq = 0;
// Mới mở khung: còn hỏi đang ở đoạn chat nào, chưa biết có thư mục hay không.
let loading = true;
let starting = false;
let logOpen = false;
let bridge: XcodeBridge | null = null;
let bridgeOpen = false;
let linking = false;
const open = new Set<number>();
const code = new Map<number, { from: number; lines: string[] } | string>();

const LIVE: readonly JobState[] = ["building", "testing", "booting", "installing", "running"];
const live = () => starting || (!!job && LIVE.includes(job.state));

function destName(d: Dest): string {
  if (d.kind === "any") return t("Chỉ dựng ({p})", { p: d.platform });
  if (d.kind === "mac") return d.platform === "macOS" ? t("Máy Mac này") : t("Máy Mac này ({p})", { p: d.platform });
  return d.os ? `${d.name} · ${d.platform.replace(" Simulator", "")} ${d.os}` : d.name;
}
function group(d: Dest): string {
  if (d.kind === "any") return t("Chỉ dựng");
  if (d.kind === "mac") return "Mac";
  if (d.kind === "device") return t("Máy thật");
  return /^(iPhone|iPad)/.exec(d.name)?.[1] ?? d.platform.replace(" Simulator", "");
}

async function load(fresh = false) {
  const my = ++seq;
  open.clear();
  code.clear();
  sent = -1;
  error = "";
  loading = true;
  draw();
  try {
    const got = chat ? await invoke<View>("xcode:view", { chat, fresh }) : null;
    if (my !== seq) return;
    v = got;
    job = got?.job ?? null;
    error = got?.error ? t(got.error) : "";
    logOpen = !!job && !job.problems.some((p) => p.kind !== "warning");
    await readLog();
  } catch (e) {
    if (my !== seq) return;
    v = null;
    error = said(e);
  }
  if (my !== seq) return;
  loading = false;
  firstOpen();
  draw();
}
async function readLog() {
  const text = v?.project && job ? await invoke<string>("xcode:log", { chat, project: v.project }) : "";
  pre.textContent = text;
  bottom();
}
/** Lỗi đầu tiên mở sẵn: hầu hết lần dựng hỏng chỉ có một chỗ cần xem. */
function firstOpen() {
  const i = job?.problems.findIndex((p) => p.kind !== "warning") ?? -1;
  if (i >= 0 && job?.problems[i].file) void toggle(i, true);
}
async function pick(p: Record<string, string>) {
  const my = ++seq;
  error = "";
  loading = true;
  drawBar();
  try {
    const got = await invoke<View>("xcode:set", { chat, project: v?.project, ...p });
    if (my !== seq) return;
    v = got;
    job = got.job;
    error = got.error ? t(got.error) : "";
    if (p.project) await readLog();
  } catch (e) {
    if (my !== seq) return;
    error = said(e);
  }
  loading = false;
  draw();
}
async function start(action: Action) {
  if (!v || live()) return;
  starting = true;
  error = "";
  open.clear();
  code.clear();
  sent = -1;
  pre.textContent = "";
  draw();
  try {
    job = await invoke<Job>("xcode:start", { chat, action, project: v.project, ...v.pick });
    logOpen = true;
  } catch (e) {
    error = said(e);
  }
  starting = false;
  draw();
}
const act = (channel: string, p: Record<string, unknown> = {}) =>
  invoke(channel, { chat, project: v?.project, ...p }).catch((e: unknown) => {
    error = said(e);
    draw();
  });
async function fix(n: number | null) {
  if (!job) return;
  try {
    await invoke("xcode:fix", { chat, project: job.project, id: job.id, ...(n === null ? {} : { n }) });
    sent = n ?? -2;
  } catch (e) {
    error = said(e);
  }
  draw();
}
async function toggle(i: number, only = false) {
  const p = job?.problems[i];
  if (!p?.file) return;
  if (open.has(i) && !only) {
    open.delete(i);
    return draw();
  }
  open.add(i);
  const id = job?.id;
  if (!code.has(i)) {
    const got = await invoke<{ from: number; lines: string[] }>("xcode:code", { chat, file: p.file, line: p.line ?? 1 })
      .catch((e: unknown) => {
        console.warn("[xcode] đoạn mã:", e);
        return t("Tệp này nằm ngoài thư mục đã mở nên không xem được ở đây.");
      });
    if (id !== job?.id) return;
    code.set(i, got);
  }
  draw();
}

// ---- Thanh lựa chọn và nút
const select = (label: string, cls: string, now: string, kids: (Node | null)[], f: (x: string) => void) => {
  const s = h("select", { class: `xc-sel ${cls}`, "aria-label": label, title: label, disabled: live() || loading,
    onchange: () => f(s.value) }, ...kids);
  s.value = now;
  return s;
};
function dests(list: Dest[]): Node[] {
  const by = new Map<string, Dest[]>();
  // Máy đang bật đứng riêng ở đầu: gần như luôn là máy muốn chạy.
  for (const d of list) {
    const g = d.booted ? t("Đang bật") : group(d);
    by.set(g, [...(by.get(g) ?? []), d]);
  }
  const rank = (g: string) => [t("Đang bật"), t("Máy thật"), "Mac", "iPhone", "iPad"].indexOf(g);
  return [...by].sort((a, b) => ((rank(a[0]) + 9) % 9) - ((rank(b[0]) + 9) % 9))
    .map(([g, l]) => h("optgroup", { label: g }, ...l.map((d) => option(d.id, destName(d) + twin(list, d)))));
}
function drawBar() {
  if (!v || v.env.state !== "ok" || !v.projects.length) return mount(bar);
  const off = live() || loading || !v.schemes.length;
  const now = v.dests.find((d) => d.id === v!.pick.dest);
  const only = now?.kind === "any";
  const short = (p: string) => (v!.root && p.startsWith(`${v!.root}/`) ? p.slice(v!.root.length + 1) : p);
  mount(bar,
    h("div", { class: "xc-line" },
      v.projects.length > 1
        ? select(t("Dự án"), "grow", v.project ?? "", v.projects.map((p) => option(p.path, short(p.path))),
          (x) => void pick({ project: x }))
        : h("span", { class: "xc-name ell grow", title: v.project ?? "" }, v.projects[0].name),
      bridge && bridge.phase !== "none" ? tool("Connectors", t("Nối với Xcode"), () => {
        bridgeOpen = !bridgeOpen;
        draw();
        if (bridgeOpen) void link("");
      }, { on: bridgeOpen }) : null,
      tool("External", t("Mở trong Xcode"), () => void act("xcode:open"))),
    v.schemes.length ? h("div", { class: "xc-line" },
      select("Scheme", "grow", v.pick.scheme, v.schemes.map((s) => option(s, s)), (x) => void pick({ scheme: x })),
      select(t("Cấu hình"), "", v.pick.config, v.configs.map((s) => option(s, s)), (x) => void pick({ config: x })))
      : null,
    v.dests.length ? h("div", { class: "xc-line" },
      select(t("Nơi chạy"), "grow", v.pick.dest, dests(v.dests), (x) => void pick({ dest: x }))) : null,
    v.schemes.length ? h("div", { class: "xc-line xc-acts" },
      live() ? btn(t("Dừng"), "dark", () => void act("xcode:stop"), { icon: "Stop", off: starting })
        : btn(t("Chạy"), "dark", () => void start("run"), { icon: "Play", off: off || only }),
      btn(t("Dựng"), "", () => void start("build"), { off }),
      btn(t("Kiểm thử"), "", () => void start("test"), { off: off || only }),
      h("span", { class: "xc-state ell", role: "status" }, ...status())) : null);
}
const seconds = () => (job ? Math.max(0, Math.round(((job.ended ?? Date.now()) - job.at) / 1000)) : 0);
const time = () => {
  const s = seconds();
  return s < 60 ? t("{n} giây", { n: s }) : t("{m} phút {s} giây", { m: Math.floor(s / 60), s: s % 60 });
};
function status(): (Node | string)[] {
  if (loading) return [t("Đang đọc dự án…")];
  if (starting) return [t("Đang chuẩn bị…")];
  if (!job) return [];
  const word: Record<JobState, string> = { building: t("Đang dựng"), testing: t("Đang kiểm thử"),
    booting: t("Đang bật máy"), installing: t("Đang cài app"), running: t("App đang chạy"),
    ok: job.action === "run" ? t("App đã đóng") : job.action === "test" ? t("Đạt hết") : t("Dựng xong"),
    failed: t("Có lỗi"), stopped: t("Đã dừng") };
  const tone = job.state === "failed" ? "bad" : job.state === "ok" ? "ok" : live() ? "on" : "";
  const dot = h("i", { class: `xc-dot ${tone}` });
  return [dot, `${word[job.state]} · ${time()}`];
}

// ---- Nối thẳng với Xcode đang mở
async function link(what: "" | ".on" | ".off") {
  const my = chat;
  linking = !!what;
  if (what) draw();
  try {
    const got = chat ? await invoke<XcodeBridge>(`xcode:bridge${what}`, { chat }) : null;
    if (my === chat) bridge = got;
  } catch (e) {
    if (what) error = said(e);
    else console.warn("[xcode] cầu nối:", e);
  }
  linking = false;
  draw();
}
function linkCard(b: XcodeBridge) {
  const on = b.phase === "ready";
  const wait = linking || b.phase === "starting";
  return h("section", { class: "xc-link" },
    h("p", {}, on ? t("Đã nối, Synchro dùng được {n} công cụ của Xcode trong đoạn chat này.", { n: b.tools })
      : t("Nối với Xcode đang mở để Synchro xem trước giao diện SwiftUI, tra tài liệu Apple và đọc lỗi của Xcode.")),
    on ? null : h("ol", {}, h("li", {}, t("Mở dự án này trong Xcode.")),
      h("li", {}, t("Xcode → Settings → Intelligence: bật Allow External Agents to Use Xcode Tools.")),
      h("li", {}, t("Bấm Nối, rồi bấm Allow trong hộp hỏi của Xcode."))),
    b.error ? h("p", { class: "bad" }, t(b.error)) : null,
    h("div", { class: "xc-do" }, on ? btn(t("Ngắt"), "", () => void link(".off"), { off: linking })
      : btn(wait ? t("Đang nối…") : t("Nối"), "dark", () => void link(".on"), { off: wait || b.phase === "closed" }),
    b.phase === "closed" ? btn(t("Mở trong Xcode"), "", () => void act("xcode:open")) : null,
    b.phase === "closed" ? btn(t("Kiểm tra lại"), "", () => void link("")) : null));
}

// ---- Lỗi
function where(p: Problem): string {
  if (!p.file) return "";
  const f = v?.root && p.file.startsWith(`${v.root}/`) ? p.file.slice(v.root.length + 1) : p.file;
  return p.line ? `${f}:${p.line}` : f;
}
function excerpt(i: number, p: Problem) {
  const c = code.get(i);
  if (!c) return null;
  if (typeof c === "string") return h("div", { class: "xc-note" }, c);
  return h("div", { class: "xc-code", tabindex: "0" }, ...c.lines.map((l, k) => {
    const n = c.from + k;
    return h("div", { class: n === p.line ? "hit" : "" }, h("span", { class: "n" }, String(n)), l || " ");
  }));
}
function problem(p: Problem, i: number) {
  const isOpen = open.has(i);
  const at = where(p);
  const warn = p.kind === "warning";
  const row = [icon(warn ? "InfoCircle" : "Alert", 15), h("span", { class: "xc-txt" },
    h("span", { class: "xc-msg" }, p.kind === "test" && p.where ? `${p.where}: ${p.message}` : p.message),
    at ? h("span", { class: "xc-at" }, at) : null)];
  return h("li", { class: `xc-pb ${warn ? "warn" : "err"}` },
    p.file ? h("button", { class: "xc-row", type: "button", "aria-expanded": String(isOpen), title: p.file,
      onclick: () => void toggle(i) }, ...row) : h("div", { class: "xc-row" }, ...row),
    isOpen ? excerpt(i, p) : null,
    isOpen || (!p.file && !warn) ? h("div", { class: "xc-do" },
      sent === i ? h("span", { class: "muted" }, t("Đã gửi vào đoạn chat"))
        : btn(t("Sửa lỗi này"), "dark", () => void fix(i), { name: `${t("Sửa lỗi này")}: ${p.message}` }),
      p.file ? btn(t("Mở trong Xcode"), "", () => void act("xcode:open", { file: p.file, line: p.line }))
        : null) : null);
}
function results(j: Job): (Node | null)[] {
  const all = j.problems.map((p, i) => [p, i] as const);
  const bad = all.filter(([p]) => p.kind !== "warning");
  const warn = all.filter(([p]) => p.kind === "warning");
  const count = j.tests ? [t("{n} đạt", { n: j.tests.passed }), t("{n} hỏng", { n: j.tests.failed }),
    ...(j.tests.skipped ? [t("{n} bỏ qua", { n: j.tests.skipped })] : [])].join(" · ") : "";
  return [
    count || bad.length ? h("div", { class: "xc-head" },
      h("span", { class: "grow" }, count || t("{n} lỗi", { n: bad.length })),
      bad.length > 1 ? (sent === -2 ? h("span", { class: "muted" }, t("Đã gửi vào đoạn chat"))
        : btn(t("Sửa hết"), "", () => void fix(null))) : null) : null,
    bad.length ? h("ul", { class: "xc-list" }, ...bad.map(([p, i]) => problem(p, i))) : null,
    j.state === "failed" && !bad.length ? h("div", { class: "xc-fail" },
      h("div", { class: "xc-msg" }, j.note ? t(j.note) : t("Xem nhật ký bên dưới để biết lý do.")),
      h("div", { class: "xc-do" }, sent === -2 ? h("span", { class: "muted" }, t("Đã gửi vào đoạn chat"))
        : btn(t("Sửa lỗi này"), "dark", () => void fix(null)))) : null,
    warn.length ? h("details", { class: "xc-warns" }, h("summary", {}, t("{n} cảnh báo", { n: warn.length })),
      h("ul", { class: "xc-list" }, ...warn.map(([p, i]) => problem(p, i)))) : null,
  ];
}

const again = () => btn(t("Kiểm tra lại"), "", () => void load(true), { off: loading });
function drawBody() {
  const keep = body.querySelector<HTMLDetailsElement>(".xc-warns")?.open ?? false;
  const err = error ? h("div", { class: "xc-err", role: "alert" }, h("span", { class: "grow" }, error),
    v && !v.schemes.length && v.env.state === "ok" ? btn(t("Thử lại"), "", () => void load(true)) : null) : null;
  if (!v) return mount(body);
  mount(body, err,
    bridgeOpen && bridge ? linkCard(bridge) : null,
    v.noRuntime ? h("div", { class: "xc-tip" }, h("span", { class: "grow" },
      t("Máy chưa tải iOS cho máy giả lập. Bản tải nặng vài GB, tiến độ hiện trong Terminal.")),
    btn(t("Tải iOS"), "", () => void act("xcode:runtime"))) : null,
    v.old ? h("div", { class: "xc-tip" }, t("Xcode cũ hơn bản 16 nên lỗi được đọc từ nhật ký, có thể thiếu.")) : null,
    job?.hint && !starting ? h("div", { class: "xc-tip" }, h("span", { class: "grow" }, t(job.hint)),
      btn(t("Mở trong Xcode"), "", () => void act("xcode:open"))) : null,
    ...(job && !starting ? results(job) : []),
    !job && !starting && !loading && v.schemes.length
      ? h("div", { class: "xc-wait" }, t("Dựng hay chạy xong, lỗi và nhật ký hiện ở đây.")) : null);
  const w = body.querySelector<HTMLDetailsElement>(".xc-warns");
  if (w) w.open = keep;
}
const bottom = () => { pre.scrollTop = pre.scrollHeight; };
function draw() {
  const at = document.activeElement as HTMLElement | null;
  const name = at?.getAttribute("aria-label");
  device.gate(gate());
  device.job(job);
  drawTabs();
  drawBar();
  drawBody();
  logBox.hidden = !job && !starting;
  logBtn.setAttribute("aria-expanded", String(logOpen));
  const was = pre.hidden;
  pre.hidden = !logOpen;
  // Không có lỗi nào để xem thì nhật ký dùng hết chỗ của khung.
  page.classList.toggle("solo", logOpen && !logBox.hidden && !body.childElementCount);
  if (was && logOpen) bottom();
  // Vẽ lại thay các nút: trả tiêu điểm về nút cùng tên để bàn phím không bị đẩy về đầu trang.
  if (name && !at?.isConnected)
    root.querySelector<HTMLElement>(`[aria-label="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
}

/** Việc phải xong trước khi có gì để xem; khung nói ngay trên mặt chiếc máy. */
function gate(): Gate | null {
  // Vừa đổi thư mục: "chưa có dự án" là chuyện của thư mục trước, đang đọc lại thì chưa kết luận.
  if (loading && (!v || (v.env.state === "ok" && !v.projects.length)))
    return { soft: true, title: t("Đang tìm máy…") };
  if (!v) {
    return error ? { soft: true, icon: "Alert", title: error, error: true,
      acts: [btn(t("Thử lại"), "", () => void load(true))] }
      : { soft: true, icon: "FolderOpen", title: t("Chưa mở thư mục"),
        text: t("Mở một thư mục có dự án Xcode trong đoạn chat để dựng ở đây.") };
  }
  if (v.env.state === "none") {
    return { icon: "Wrench", title: t("Cần có Xcode"),
      text: t("Ứng dụng miễn phí của Apple để làm app iPhone. Cài xong, mở Xcode một lần rồi quay lại đây."),
      acts: [btn(t("Mở App Store"), "dark", () => void act("xcode:store")), again()] };
  }
  if (v.env.state === "setup") {
    return { icon: "Wrench", title: t("Mở Xcode một lần"),
      text: t("Xcode cần bạn đồng ý giấy phép và cài nốt vài thành phần trước khi dựng được."),
      acts: [btn(t("Mở Xcode"), "dark", () => void act("xcode:open")), again()] };
  }
  if (!v.projects.length) {
    return { soft: true, icon: "Cube", title: t("Chưa có dự án Xcode"),
      text: t("Thư mục này chưa có dự án nào. Nhờ Synchro tạo một app mới cũng được."), acts: [again()] };
  }
  return null;
}

// ---- Hai thẻ: Thiết bị và Dự án
const device = devicePane({
  useAsDest(udid) {
    turnTo("build");
    void aim(udid);
  },
  toBuild: () => turnTo("build"),
  runtime: () => void act("xcode:runtime"),
});
/** Đặt máy này làm nơi chạy; false khi scheme không chạy được trên nó. */
function aim(udid: string): Promise<boolean> {
  const d = v?.dests.find((x) => x.udid === udid);
  if (d) return pick({ dest: d.id }).then(() => true);
  error = t("Scheme này chưa chạy được trên máy đó. Chọn scheme của app iPhone rồi thử lại.");
  draw();
  return Promise.resolve(false);
}
/** Nút Chạy cạnh hai thẻ: chạy trên đúng chiếc máy đang xem. */
async function runHere() {
  const udid = tab === "device" ? device.udid() : null;
  if (udid && v?.dests.find((x) => x.id === v!.pick.dest)?.udid !== udid && !await aim(udid)) return turnTo("build");
  await start("run");
}
let tab: "build" | "device" = "device";
function turnTo(x: "build" | "device") {
  tab = x;
  page.hidden = x !== "build";
  device.el.hidden = x !== "device";
  device.show(x === "device");
  drawTabs();
}
function drawTabs() {
  const ok = v?.env.state === "ok" && v.projects.length > 0;
  // Còn đang đọc dự án thì hai thẻ đã có chỗ, chỉ phần của dự án là chưa bấm được: máy không nhảy khi đọc xong.
  const soon = !v && loading && !!chat;
  if (!ok && tab === "build") return turnTo("device");
  if (!ok && !soon) return mount(tabs);
  const bad = job?.state === "failed" ? "bad" : live() && job?.state !== "running" ? "on" : "";
  const one = (id: "build" | "device", label: string, ...more: Node[]) => h("button", { type: "button", role: "tab",
    id: `tab-${id}`, "aria-selected": String(tab === id), "aria-label": label,
    disabled: soon && id === "build", onclick: () => turnTo(id) },
  label, ...more);
  const only = v?.dests.find((d) => d.id === v!.pick.dest)?.kind === "any";
  mount(tabs, one("device", t("Thiết bị")),
    one("build", t("Dự án"), ...(bad ? [h("i", { class: `xc-dot ${bad}` })] : [])), h("span", { class: "grow" }),
    tab !== "device" ? null : live() ? btn(t("Dừng"), "", () => void act("xcode:stop"), { icon: "Stop", off: starting })
      : btn(t("Chạy"), "", () => void runHere(), { icon: "Play",
        off: loading || !v?.schemes.length || (only && !device.udid()) }));
}

applyTheme();
followSpace("/panels/levitate.css");
mount(logBox, h("div", { class: "xc-logh" }, logBtn,
  h("button", { class: "xc-ib", type: "button", title: t("Mở trong Terminal"), "aria-label": t("Mở trong Terminal"),
    onclick: () => void act("xcode:terminal") }, icon("MacTerminal", 15))), pre);
mount(page, bar, body, logBox);
mount(root, tabs, page, device.el);
turnTo("device");
draw();

const follow = (p: unknown) => {
  chat = (p as { chat?: string | null } | null)?.chat ?? "";
  v = null;
  job = null;
  pre.textContent = "";
  device.follow(chat);
  bridge = null;
  void link("");
  void load();
};
on("panel:view", follow);
on("xcode:changed", (p) => { if ((p as { chat?: string } | null)?.chat === chat) void load(); });
on("xcode:job", (p) => {
  const project = (p as { project?: string } | null)?.project;
  if (project === "") return void load(true);
  if (!project || project !== v?.project || starting) return;
  void invoke<Job | null>("xcode:job", { chat, project }).then((j) => {
    if (project !== v?.project) return;
    const fresh = j?.id !== job?.id;
    const ended = !!j?.ended && !job?.ended;
    // Chính người dùng bấm Chạy trên máy giả lập: sang xem app ngay khi nó được cài.
    if (j?.by === "user" && j.dest.kind === "sim" && j.state === "running" && job?.state !== "running") {
      turnTo("device");
      void device.pick(j.dest.udid!);
    }
    job = j;
    if (fresh) {
      open.clear();
      code.clear();
      sent = -1;
      pre.textContent = "";
      logOpen = true;
      void readLog();
    }
    // Dựng xong có lỗi: gấp nhật ký lại để lỗi và nút sửa là thứ thấy trước.
    if (ended && j.problems.some((x) => x.kind !== "warning")) {
      logOpen = false;
      firstOpen();
    }
    draw();
  }, (e: unknown) => { error = said(e); draw(); });
});
on("xcode:bridge.changed", () => void link(""));
on("sim:boot", (p) => {
  const { udid, at } = p as { udid: string; at: number };
  device.boot(udid, at);
});
// Model vừa đưa khung lên để làm việc trên một máy: hiện chiếc máy ấy.
on("panel:arg", (p) => {
  if (typeof (p as { udid?: string } | null)?.udid !== "string") return;
  turnTo("device");
  device.changed("");
});
on("sim:changed", (p) => device.changed((p as { udid?: string } | null)?.udid ?? ""));
// Nhật ký dồn dập khi dựng: gom lại, mỗi khung hình chỉ chạm vào trang một lần, và giữ phần cuối.
const MAX_LOG = 300_000;
let pend = "";
let raf = 0;
on("xcode:log", (p) => {
  const o = p as { project?: string; text?: string } | null;
  if (!o?.text || o.project !== v?.project) return;
  pend += o.text;
  raf ||= requestAnimationFrame(() => {
    raf = 0;
    const stick = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
    const all = (pre.textContent ?? "") + pend;
    pend = "";
    pre.textContent = all.length > MAX_LOG ? all.slice(-MAX_LOG) : all;
    if (stick) bottom();
  });
});
setInterval(() => {
  const s = bar.querySelector(".xc-state");
  if (s && job && live() && !starting && !loading) s.lastChild!.textContent = String(status()[1]);
}, 1000);
void invoke("panel:view").then(follow, (e: unknown) => {
  loading = false;
  error = said(e);
  draw();
});
