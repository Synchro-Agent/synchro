// Khung Terminal (view cục bộ app://local/terminal/): shell thật của người dùng trong PTY của PtyHost. Model và người
// dùng dùng chung tab của đoạn chat; người dùng gõ trực tiếp ở đây (kể cả mật khẩu sudo: chữ không đi qua model).
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { TabInfo } from "../../../src/agent/shell/pty";
import type { SshHost } from "../../../src/agent/shell/ssh";
import { applyTheme, fail, h, icon, invoke, on, t } from "../../approval/local";
import { followSpace } from "../../kit/space";

const css = (n: string, d: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
const palette = () => ({
  background: css("--card", "#f7f6f2"),
  foreground: css("--text", "#111111"),
  cursor: css("--text", "#111111"),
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
addEventListener("synchro-palette", () => {
  term.options.theme = palette();
});
const fit = new FitAddon();
term.loadAddon(fit);
let tabs: TabInfo[] = [];
let cur = "";
let chat = "";
// Tab người dùng mở ở từng đoạn chat (phiên): quay lại đoạn chat đó thì hiện đúng tab của nó. Nhớ qua lần tải lại khi
// đổi ngôn ngữ, để khung không mở thêm một shell mới.
const MINE = "terminal-tabs";
const mine = new Map(JSON.parse(sessionStorage.getItem(MINE) ?? "[]") as [string, string][]);
const own = (id: string) => {
  mine.set(chat, id);
  sessionStorage.setItem(MINE, JSON.stringify([...mine]));
};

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
  );
  bar.querySelector(".on")?.scrollIntoView({ inline: "nearest", block: "nearest" });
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
async function openTab(target?: string) {
  try {
    document.getElementById("err")!.textContent = "";
    const x = await (target ? invoke<TabInfo>("terminal:ssh", { target }) : invoke<TabInfo>("terminal:open", { chat }));
    own(x.id);
    tabs = await invoke<TabInfo[]>("terminal:tabs");
    await select(x.id);
  } catch (e) {
    fail(e);
  }
}

// Menu SSH: máy chủ đặt sẵn trong ~/.ssh/config, hoặc gõ địa chỉ. Khóa và mật khẩu do ssh hỏi ngay trong tab.
const ssh = document.getElementById("ssh")!;
const sshBtn = h("button", { class: "tm-new", title: "SSH", "aria-label": "SSH", "aria-haspopup": "dialog",
  "aria-expanded": "false", onclick: () => (ssh.childElementCount > 1 ? closeSsh() : openSsh()) },
icon("Connect", 15), "SSH");
ssh.append(sshBtn);
// Ngoài dải tab cuộn được: mở nhiều tab thì nút vẫn ở trong tầm mắt.
ssh.before(h("button", { class: "tm-new tm-add", title: t("Tab mới"), "aria-label": t("Tab mới"),
  onclick: () => void openTab() }, icon("Plus", 14)));
function closeSsh() {
  while (ssh.childElementCount > 1) ssh.lastElementChild!.remove();
  sshBtn.setAttribute("aria-expanded", "false");
}
function openSsh() {
  document.getElementById("err")!.textContent = "";
  let hosts: SshHost[] | null = null;
  const go = (target: string) => {
    closeSsh();
    void openTab(target);
  };
  const list = h("div", { class: "tm-hosts" });
  const input = h("input", { class: "tm-in", placeholder: t("Tìm, hoặc ten@may-chu"), spellcheck: "false",
    "aria-label": t("Máy chủ SSH"), autocapitalize: "off" });
  const shown = () => {
    const q = input.value.trim().toLowerCase();
    return (hosts ?? []).filter((x) => `${x.name} ${x.host}`.toLowerCase().includes(q));
  };
  const draw = () => {
    const now = shown();
    const typed = input.value.trim();
    const where = (x: SshHost) => `${x.user ? `${x.user}@` : ""}${x.host || x.name}${x.port ? `:${x.port}` : ""}`;
    list.replaceChildren(...now.map((x) => h("button", { onclick: () => go(x.name) },
      h("span", { class: "ell" }, x.name), h("span", { class: "muted ell" }, where(x)))));
    if (typed && !hosts?.some((x) => x.name === typed))
      list.append(h("button", { onclick: () => go(typed) },
        h("span", { class: "ell" }, t("Kết nối {s}", { s: typed }))));
    if (hosts && !hosts.length && !typed)
      list.append(h("p", { class: "muted" }, t("Chưa có máy chủ trong ~/.ssh/config.")));
  };
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || !input.value.trim()) return;
    const now = shown();
    go(now.length === 1 ? now[0].name : input.value.trim());
  });
  ssh.append(h("div", { class: "tm-pop", role: "dialog", "aria-label": "SSH" }, input, list));
  sshBtn.setAttribute("aria-expanded", "true");
  // Ô gõ có ngay khi bấm, danh sách tới sau: chữ gõ sớm không rơi vào shell đang mở.
  input.focus();
  invoke<SshHost[]>("terminal:hosts").then((l) => {
    hosts = l;
    draw();
  }, fail);
}
document.addEventListener("pointerdown", (e) => {
  if (!ssh.contains(e.target as Node)) closeSsh();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || ssh.childElementCount < 2) return;
  closeSsh();
  sshBtn.focus();
});
/**
 * Đoạn chat (phiên) đang mở đổi: hiện tab của nó. open: người dùng vừa bấm mở khung, chưa có tab nào cho thư mục của
 * phiên thì mở một shell ở đó; chỉ lướt qua các phiên thì không mở thêm shell.
 */
async function follow(p: unknown, open: boolean) {
  chat = (p as { chat?: string | null } | null)?.chat ?? "";
  try {
    tabs = await invoke<TabInfo[]>("terminal:tabs");
    const has = tabs.find((x) => x.id === mine.get(chat)) ?? tabs.find((x) => !!chat && x.chat === chat);
    if (has) return void (await select(has.id));
    const folder = open ? await invoke<string | null>("terminal:folder", { chat }) : null;
    if (open && (folder || !tabs.length)) return void (await openTab());
    if (!tabs.some((x) => x.id === cur) && tabs[0]) await select(tabs[0].id);
    renderTabs();
  } catch (e) {
    fail(e);
  }
}
function resize() {
  fit.fit();
  if (cur) void invoke("terminal:resize", { tab: cur, cols: term.cols, rows: term.rows }).catch(fail);
}

applyTheme();
followSpace("/panels/levitate.css");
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
  else void follow(p, true);
});
on("panel:view", (p) => void follow(p, false));
new ResizeObserver(() => resize()).observe(document.getElementById("term")!);
// Mở khung lần đầu mà chưa có tab nào: mở sẵn một shell để khung có dấu nhắc ngay, không là một ô trống chỉ có "+".
void invoke("panel:view").then((v) => follow(v, true), fail);
