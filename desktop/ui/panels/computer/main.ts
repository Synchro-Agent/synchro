// Khung Màn hình: ảnh chụp gần nhất Synchro nhìn thấy, con trỏ ảo ở thao tác gần nhất, dòng thao tác, nút Dừng và
// "Tiếp tục điều khiển" sau khi người dùng giành lại quyền. Báo rõ khi thiếu quyền Ghi màn hình hay Trợ năng.
import { badge, button, el, fill, guard, icon, invoke, mount, on, t } from "../../../src/mcpcu/ui/kit";
import { followSpace } from "../../kit/space";

type Item = { at: number; action: string; text: string; ok: boolean; x?: number; y?: number };
type Shot = { url: string; width: number; height: number; chat: string | null; at: number } | null;
type CuState = { active: boolean; stopped: "user_input" | "hotkey" | "paused" | "panel" | null };
type Feed = { items: Item[]; shot: Shot; state: CuState };

const root = mount(t("Màn hình"));
followSpace("/panels/computer/levitate.css");
root.style.maxWidth = "none";
root.style.padding = "12px";

const STOPPED: Record<string, string> = {
  user_input: "Bạn vừa giành lại chuột hoặc bàn phím, Synchro đã dừng.",
  hotkey: "Bạn đã bấm ⌃⌘Esc, Synchro đã dừng.",
  paused: "Synchro Desktop đang tạm dừng.",
  panel: "Bạn đã bấm Dừng.",
};

let feed: Feed = { items: [], shot: null, state: { active: false, stopped: null } };
let perms: { screen: boolean; ax: boolean; asked: string[] } = { screen: true, ax: true, asked: [] };

function time(ms: number): string {
  const lang = document.documentElement.lang === "vi" ? "vi-VN" : "en-US";
  return new Date(ms).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function render(): void {
  const s = feed.state;
  const status = s.active
    ? badge(t("Đang điều khiển"), "warn")
    : s.stopped
      ? badge(t("Đã dừng"), "bad")
      : badge(t("Rảnh"), "muted");
  // Không có thẻ cấp quyền: macOS tự hỏi ở lần đầu Synchro cần. Chỉ khi người dùng đã từ chối thì có một dòng ngắn
  // với nút mở đúng trang Quyền riêng tư (như dòng trong câu trả lời của chat).
  const denied = (["screen", "ax"] as const).find((k) => !perms[k] && perms.asked.includes(k));
  const banner = denied
    ? el(
        "p",
        { class: "muted", role: "status", "data-perm": denied },
        denied === "screen"
          ? t("Synchro chưa có quyền Ghi màn hình của macOS.")
          : t("Synchro chưa có quyền Trợ năng của macOS."),
        " ",
        button(t("Mở Cài đặt"), () => void guard(invoke("mcpcu:perms.open", { kind: denied })), { kind: "ghost" }),
      )
    : null;
  const shot = feed.shot;
  const noShot = t("Synchro chưa chụp màn hình trong phiên này.");
  const last = [...feed.items].reverse().find((i) => i.x !== undefined && i.y !== undefined);
  const view = shot
    ? el(
        "figure",
        { style: "position:relative;margin:0;border-radius:12px;overflow:hidden;border:1px solid var(--ds-line)" },
        el("img", { src: shot.url, alt: t("Ảnh màn hình gần nhất"), style: "display:block;width:100%;height:auto" }),
        last
          ? el("span", {
              class: "cursor",
              "aria-hidden": "true",
              style:
                `position:absolute;left:${(100 * (last.x ?? 0)) / shot.width}%;` +
                `top:${(100 * (last.y ?? 0)) / shot.height}%;` +
                "width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:2px solid #eb6834;" +
                "box-shadow:0 0 0 3px rgba(235,104,52,.25)",
            })
          : null,
      )
    : el("div", { class: "k-empty" }, icon("Monitor", 22), el("div", {}, noShot));
  const items = [...feed.items].reverse().slice(0, 40).map((i) =>
    el(
      "li",
      {},
      el("span", { class: `k-dot ${i.ok ? "ok" : "bad"}`, "aria-hidden": "true" }),
      el("span", { class: "grow" }, i.text),
      el("span", { class: "muted" }, time(i.at)),
    ),
  );
  const hint = t("Bấm ⌃⌘Esc hoặc di chuột để giành lại quyền.");
  fill(
    root,
    el(
      "div",
      { class: "k-row", style: "margin-bottom:12px" },
      el("div", { class: "grow k-title" }, t("Màn hình")),
      status,
      s.active ? button(t("Dừng"), () => void guard(invoke("mcpcu:cu.stop")), { kind: "danger", icon: "Stop" }) : null,
      s.stopped && s.stopped !== "paused"
        ? button(t("Tiếp tục điều khiển"), () => void guard(invoke("mcpcu:cu.resume")).then(load))
        : null,
    ),
    s.stopped ? el("p", { class: "muted", style: "margin:0 0 12px" }, t(STOPPED[s.stopped])) : null,
    s.active ? el("p", { class: "muted", style: "margin:0 0 12px" }, hint) : null,
    banner,
    view,
    el("h2", {}, t("Thao tác")),
    items.length ? el("ul", { class: "k-list" }, ...items) : el("p", { class: "muted" }, t("Chưa có thao tác nào.")),
  );
}

async function load(): Promise<void> {
  const r = await guard(
    invoke<{ state: CuState; perms: { screen: boolean; ax: boolean; asked: string[] } }>("mcpcu:cu.state"),
  );
  if (r) {
    feed = { ...feed, state: r.state };
    perms = r.perms;
  }
  render();
}

on("mcpcu:cu.feed", (p) => {
  feed = p as Feed;
  render();
});
window.addEventListener("focus", () => void load());
void load();
