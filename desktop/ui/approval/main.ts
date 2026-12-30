// Tấm duyệt (view cục bộ app://local/approval/). Nhận thẻ từ tiến trình chính (kèm vé chỉ view này có), hiện việc cần
// duyệt bằng lời thường, nguyên văn lệnh / script / danh sách tệp, lý do model đưa ra, dòng cảnh báo khi model vừa đọc
// nội dung ngoài. Nút chính "Cho phép trong phiên này"; Esc = Từ chối; từ chối có ô nhắn lại cho Synchro.
import type { CardView } from "../../src/agent/approvals";
import { whyEn } from "../../src/i18n/cmdwhy";
import { applyTheme, fail, h, icon, invoke, lang, on, t } from "./local";

// Biểu tượng theo lớp rủi ro: bộ Phosphor của web (ui/phosphor-data.ts), cùng ngôn ngữ hình với giao diện Synchro.
const ICON: Record<string, string> = {
  "fs-read": "FileText",
  "fs-secret": "Key",
  "fs-write": "NotePencil",
  "fs-overwrite": "Pencil",
  "fs-delete": "Trash",
  "exec-read": "Terminal",
  exec: "Terminal",
  "exec-danger": "Alert",
  elevated: "Shield",
  "app-launch": "Monitor",
  "app-control": "Monitor",
  automation: "Code",
  screen: "Eye",
  "clipboard-read": "Clip",
  "clipboard-write": "Clip",
  notify: "Bell",
  "mcp-read": "Connectors",
  "mcp-write": "Connectors",
  simulator: "Monitor",
  code: "Code",
  send: "ArrowUpRight",
};
const DANGER = new Set(["exec-danger", "elevated", "fs-secret", "send"]);
let cards: CardView[] = [];
let denying = false;
let always = false;
const root = document.getElementById("root")!;

// Nút cho phép chỉ bấm được sau ARM_MS kể từ lúc thẻ (hay nội dung thẻ) hiện ra, và không nút nào tự nhận tiêu điểm:
// tấm duyệt có thể bật lên đúng lúc người dùng đang gõ hay sắp bấm ở chỗ khác, cú bấm hay phím Return / Space đó
// không được thành một lần cho phép.
const ARM_MS = 600;
let armedFor = "";
let armedAt = 0;
let armTimer: ReturnType<typeof setTimeout> | null = null;
function arm(key: string): void {
  armedFor = key;
  armedAt = Date.now();
  if (armTimer) clearTimeout(armTimer);
  // Bật nút ngay trên thẻ đang hiện, không vẽ lại: cú bấm đang dở không rơi vào một nút vừa bị thay.
  armTimer = setTimeout(() => {
    armTimer = null;
    for (const b of root.querySelectorAll<HTMLButtonElement>("button[data-arm]")) b.disabled = false;
  }, ARM_MS);
}
const armed = () => Date.now() - armedAt >= ARM_MS;

// Dấu máy chủ thử nghiệm lấy từ trạng thái của app (không từ trang web): thẻ luôn cho biết máy chủ nào đang xin.
let testHost: string | null = null;
function readShell(v: unknown): void {
  const st = v as { testServer?: boolean; server?: string } | null;
  let host: string | null = null;
  if (st?.testServer) {
    try {
      host = new URL(st.server ?? "").host;
    } catch (e) {
      console.warn("[approval] địa chỉ máy chủ lạ, hiện nguyên văn:", (e as Error).message);
      host = st.server ?? "";
    }
  }
  if (host === testHost) return;
  testHost = host;
  render();
}

async function answer(c: CardView, choice: "once" | "session" | "always" | "deny", note = "") {
  try {
    // Gửi đúng các mục đang hiện: mục đến sau lúc vẽ không được duyệt theo, thẻ vẽ lại để người dùng thấy.
    const items = c.items.map((i) => i.id);
    const body = { id: c.id, ticket: c.ticket, choice, note, items, rev: c.rev };
    const ok = await invoke<boolean>("approval:answer", body);
    if (!ok) await reload();
  } catch (e) {
    fail(e);
  }
}

function render() {
  root.replaceChildren();
  const c = cards[0];
  if (!c) return;
  const key = `${c.id}:${c.rev}:${c.items.map((i) => i.id).join(",")}`;
  if (key !== armedFor) arm(key);
  const off = !armed();
  const n = c.items.length;
  const danger = c.items.some((i) => DANGER.has(i.cls));
  const canSession = c.items.every((i) => i.session);
  const canAlways = c.items.every((i) => i.always);
  // Một lệnh có nhiều lý do phải hỏi thì tiêu đề là nhiều câu nối bằng " · ": dịch từng câu.
  const titled = (s: string) => t(s) !== s ? t(s) : s.split(" · ").map((x) => t(x)).join(" · ");
  const title = n > 1 ? t("{n} việc cần duyệt", { n }) : titled(c.items[0].title);
  // Thẻ không kèm giờ hết hạn (bản app và trang duyệt lệch nhau): bỏ dòng đếm ngược, không hiện "còn NaN phút".
  const left = Number.isFinite(c.expires) ? Math.max(0, Math.round((c.expires - Date.now()) / 60_000)) : null;
  const items = c.items.map((i) =>
    h(
      "section",
      { class: "ap-item" },
      n > 1 ? h("div", { class: "ell" }, titled(i.title)) : null,
      i.target ? h("div", { class: "muted ell", title: i.target }, i.target) : null,
      i.detail ? h("pre", { class: "ap-detail mono" }, lang() === "en" ? whyEn(i.detail) : i.detail) : null,
      i.why ? h("div", { class: "ap-why" }, `${t("Synchro giải thích")}: ${i.why}`) : null,
    ),
  );
  const note = h("textarea", { class: "ap-note", rows: "2", placeholder: t("Nhắn lại cho Synchro (không bắt buộc)") });
  const deny = () => {
    if (!denying) {
      denying = true;
      render();
      return;
    }
    void answer(c, "deny", (document.querySelector(".ap-note") as HTMLTextAreaElement | null)?.value ?? "");
    denying = false;
  };
  const allowAlways = canAlways
    ? h(
        "label",
        { class: "ap-check" },
        h("input", {
          type: "checkbox",
          checked: always,
          onchange: (e: Event) => {
            always = (e.target as HTMLInputElement).checked;
          },
        }),
        t("Luôn cho phép việc này"),
      )
    : null;
  const primary = canSession
    ? h(
        "button",
        { class: "btn dark", "data-arm": true, disabled: off,
          onclick: () => void answer(c, always ? "always" : "session") },
        n > 1 ? t("Cho phép tất cả trong phiên này") : t("Cho phép trong phiên này"),
      )
    : h("button", { class: "btn dark", "data-arm": true, disabled: off, onclick: () => void answer(c, "once") },
      t("Chỉ lần này"));
  root.append(
    h(
      "article",
      { class: "ap-card", role: "dialog", "aria-label": title },
      h(
        "header",
        { class: "ap-head" },
        h("span", { class: `ap-ico${danger ? " danger" : ""}` }, icon(ICON[c.items[0].cls] ?? "Shield", 18)),
        h("span", { class: "ap-title grow" }, title),
        cards.length > 1 ? h("span", { class: "badge" }, t("còn {n} thẻ", { n: cards.length - 1 })) : null,
        left === null ? null : h("span", { class: "ap-time" }, t("còn {m} phút", { m: left })),
      ),
      testHost
        ? h("div", { class: "ap-test", role: "note" }, `${t("Máy chủ thử nghiệm")}: ${testHost}`)
        : null,
      ...items,
      c.taint
        ? h(
            "div",
            { class: "ap-taint" },
            t("Synchro vừa đọc nội dung từ web, email hay tệp tải về nên hỏi lại cho chắc."),
          )
        : null,
      denying ? note : null,
      h(
        "footer",
        { class: "ap-foot" },
        primary,
        canSession
          ? h("button", { class: "btn", "data-arm": true, disabled: off, onclick: () => void answer(c, "once") },
            t("Chỉ lần này"))
          : null,
        h("button", { class: "btn danger", onclick: deny }, denying ? t("Gửi từ chối") : t("Từ chối")),
        h("span", { class: "grow" }),
        allowAlways,
      ),
      h("div", { id: "err", class: "ap-taint", role: "alert" }),
    ),
  );
  if (denying) (note as HTMLTextAreaElement).focus();
}

async function reload() {
  try {
    cards = await invoke<CardView[]>("approval:list");
    denying = false;
    always = false;
    render();
  } catch (e) {
    fail(e);
  }
}

applyTheme();
// Tấm duyệt trong cửa sổ chính cao đúng bằng thẻ: thẻ dài, dòng cảnh báo hay ô nhắn lại không đẩy nút trả lời ra ngoài
// vùng nhìn thấy. Cửa sổ duyệt nổi (?float=1) giữ cỡ của nó.
if (!new URLSearchParams(location.search).has("float")) {
  new ResizeObserver(() => {
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height) invoke("shell:approval.size", { height })
      .catch((e: unknown) => console.warn("[approval] không báo được chiều cao:", e));
  }).observe(root);
}
on("shell:state", readShell);
invoke("shell:state").then(readShell).catch(fail);
// Tấm duyệt vừa hiện lại (view được bật lên): tính lại thời gian chờ của nút cho phép. Không theo sự kiện focus: cú
// bấm đầu tiên vào tấm duyệt cũng làm view nhận tiêu điểm, nút sẽ bị khóa lại đúng lúc người dùng bấm.
const rearm = () => {
  if (document.visibilityState === "visible" && cards[0]) {
    armedFor = "";
    render();
  }
};
document.addEventListener("visibilitychange", rearm);
on("approval:card", () => void reload());
on("approval:hide", () => void reload());
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !cards[0]) return;
  e.preventDefault();
  void answer(cards[0], "deny");
});
setInterval(render, 30_000);
void reload();
