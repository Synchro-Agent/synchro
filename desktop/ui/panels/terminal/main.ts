// Khung Terminal (view cục bộ app://local/terminal/): shell thật của người dùng trong PTY của PtyHost. Model và người
// dùng dùng chung tab của đoạn chat; người dùng gõ trực tiếp ở đây (kể cả mật khẩu sudo: chữ không đi qua model).
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { TabInfo } from "../../../src/agent/shell/pty";
import { applyTheme, fail, h, invoke, on, t } from "../../approval/local";

const css = (n: string, d: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
const palette = () => ({
  background: css("--card", "#f7f6f2"),
  foreground: css("--text", "#111210"),
  cursor: css("--text", "#111210"),
});
const term = new Terminal({
  fontFamily: css("--font-mono", "ui-monospace, Menlo, monospace"),
  fontSize: Number.parseInt(css("--fs-3", "13px"), 10) || 13,
  cursorBlink: true,
  allowProposedApi: false,
  scrollback: 10_000,
  theme: palette(),
});
// xterm vẽ bằng canvas, không đọc biến CSS: khung sống suốt phiên nên đổi sáng / tối thì đặt lại bảng màu.
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  applyTheme();
  term.options.theme = palette();
});
const fit = new FitAddon();
term.loadAddon(fit);
let tabs: TabInfo[] = [];
let cur = "";

function renderTabs() {
  const bar = document.getElementById("tabs")!;
  bar.replaceChildren(
    ...tabs.map((x) =>
      h(
        "button",
        {
          class: `tm-tab${x.id === cur ? " on" : ""}`,
          role: "tab",
          "aria-selected": String(x.id === cur),
          title: `${x.title} · ${x.cwd}`,
          onclick: () => void select(x.id),
        },
        h("span", { class: `dot${x.busy ? " busy" : ""}` }),
        h("span", { class: "ell" }, x.title),
      ),
    ),
    h(
      "button",
      { class: "tm-new", title: t("Tab mới"), "aria-label": t("Tab mới"), onclick: () => void openTab() },
      "+",
    ),
  );
}
async function select(id: string) {
  cur = id;
  renderTabs();
  term.reset();
  try {
    term.write(await invoke<string>("terminal:scrollback", { tab: id }));
    resize();
    term.focus();
  } catch (e) {
    fail(e);
  }
}
async function openTab() {
  try {
    const x = await invoke<TabInfo>("terminal:open", {});
    tabs = await invoke<TabInfo[]>("terminal:tabs");
    await select(x.id);
  } catch (e) {
    fail(e);
  }
}
function resize() {
  fit.fit();
  if (cur) void invoke("terminal:resize", { tab: cur, cols: term.cols, rows: term.rows }).catch(fail);
}

applyTheme();
term.open(document.getElementById("term")!);
term.onData((data) => {
  if (cur) void invoke("terminal:input", { tab: cur, data }).catch(fail);
});
// ⌘C chép phần đang chọn, ⌘V dán; các phím khác đi thẳng vào shell.
term.attachCustomKeyEventHandler((e) => {
  if (e.type !== "keydown" || !e.metaKey) return true;
  if (e.key === "c" && term.hasSelection()) {
    void navigator.clipboard.writeText(term.getSelection());
    return false;
  }
  if (e.key === "v") {
    void navigator.clipboard.readText().then((s) => term.paste(s));
    return false;
  }
  return true;
});
on("pty:data", (p) => {
  const m = p as { tab: string; data: string };
  if (m.tab === cur) term.write(m.data);
});
on("pty:tabs", (p) => {
  tabs = p as TabInfo[];
  if (!tabs.some((x) => x.id === cur) && tabs[0]) void select(tabs[0].id);
  renderTabs();
});
// Tiến trình chính mở khung kèm tab cần xem (lệnh model vừa chạy ở tab của đoạn chat).
on("panel:arg", (p) => {
  const tab = (p as { tab?: string } | null)?.tab;
  if (tab) void select(tab);
});
new ResizeObserver(() => resize()).observe(document.getElementById("term")!);
// Mở khung lần đầu mà chưa có tab nào: mở sẵn một shell để khung có dấu nhắc ngay, không là một ô trống chỉ có "+".
void invoke<TabInfo[]>("terminal:tabs").then((list) => {
  tabs = list;
  if (tabs[0]) void select(tabs[0].id);
  else void openTab();
}, fail);
