// Cửa sổ nhập nhanh (⌥Space): ô nhập, kèm ảnh màn hình (chọn vùng của macOS), kèm thư mục (hộp chọn gốc), Enter gửi,
// Esc đóng.
// Gửi là mở đoạn chat mới trong cửa sổ chính; thư mục được cấp theo khóa nháp rồi trang web chuyển sang đoạn chat mới.
// Chữ điền sẵn từ liên kết synchro://new (trang web hay app bất kỳ trên máy mở được) có dải báo nguồn và cần Enter lần
// hai (hoặc bấm nút Gửi) mới gửi: chữ của người khác không thành lệnh cho Synchro chỉ vì một lần Enter.
import { boot, h, icon, iconButton, local, toast, tr } from "../kit";
import type { FolderChip, PickedFile } from "../../../shared/desktop/webapi";
import type { ShellState } from "../../src/shellstate";
// Lời gọi kênh cục bộ hiếm khi lỗi (app đang thoát, view vừa bị thay); ghi lại để không thành lỗi Promise trôi nổi.
const logErr = (e: unknown) => console.error("[quick]", e);

const app = document.getElementById("app")!;
let draft = "";
let shot: PickedFile | null = null;
let folder: FolderChip | null = null;
let recent: string[] = [];
let shotUrl: string | null = null;
// Chữ trong ô đến từ liên kết; armed: đã nhấn Enter một lần, lần nữa thì gửi.
let fromLink = false;
let armed = false;

const newDraft = () => `new:q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const ta = h("textarea", {
  class: "qe-input",
  attrs: { rows: "1", spellcheck: "false" },
  aria: { label: tr("Hỏi Synchro") },
});
const chips = h("div", { class: "qe-chips" });
const linkNote = h("div", { class: "qe-link", attrs: { role: "status", hidden: "" } });
const sendBtn = h("button", { class: "qe-send", attrs: { type: "button" }, aria: { label: tr("Gửi") } }, icon("Arrow",
  16));

function fit(): void {
  ta.style.height = "auto";
  ta.style.height = Math.min(ta.scrollHeight, 220) + "px";
  // Cửa sổ cao theo nội dung: đo khung soạn, không đo body (body luôn cao bằng cửa sổ).
  requestAnimationFrame(() => {
    const box = app.firstElementChild?.getBoundingClientRect().height;
    if (box) void local.invoke("shell:quick.size", { height: Math.ceil(box) }).catch(logErr);
  });
}

function drawLink(): void {
  linkNote.hidden = !fromLink;
  if (!fromLink) return;
  const msg = armed ? "Nhấn ↵ lần nữa để gửi nội dung này"
    : "Nội dung từ một liên kết. Đọc kỹ trước khi gửi: Synchro sẽ làm theo trên máy này.";
  linkNote.replaceChildren(icon("WarningCircle", 14), h("span", { text: tr(msg) }));
}

function clearLink(): void {
  if (!fromLink && !armed) return;
  fromLink = false;
  armed = false;
  drawLink();
  fit();
}

function reset(): void {
  ta.value = "";
  fromLink = false;
  armed = false;
  drawLink();
  shot = null;
  folder = null;
  draft = newDraft();
  if (shotUrl) URL.revokeObjectURL(shotUrl);
  shotUrl = null;
  drawChips();
  fit();
}

async function capture(): Promise<void> {
  try {
    const f = (await local.invoke("shell:quick.capture")) as PickedFile | null;
    if (!f?.bytes) return;
    shot = f;
    if (shotUrl) URL.revokeObjectURL(shotUrl);
    shotUrl = URL.createObjectURL(new Blob([f.bytes], { type: f.mime }));
    drawChips();
  } catch (e) {
    console.error("[quick] chụp màn hình:", e);
    toast("Không chụp được màn hình", "bad");
  }
}

async function pickFolder(path?: string): Promise<void> {
  try {
    const f = (await local.invoke("shell:quick.folder", { chat: draft, path })) as FolderChip | null;
    if (f) folder = f;
    drawChips();
  } catch (e) {
    console.error("[quick] thêm thư mục:", e);
    toast("Chưa thêm được thư mục", "bad");
  }
}

/** × trên chip: gỡ quyền dưới khóa nháp ở tiến trình chính, không chỉ ẩn chip. */
async function dropFolder(f: FolderChip): Promise<void> {
  folder = null;
  drawChips();
  try {
    await local.invoke("shell:quick.unfolder", { chat: draft, id: f.id });
  } catch (e) {
    // Lúc gửi, tiến trình chính vẫn gỡ mọi quyền dưới khóa nháp không còn trên chip, nên không cần chặn người dùng.
    console.error("[quick] gỡ thư mục:", e);
  }
}

function drawChips(): void {
  const kids: Node[] = [];
  if (shot && shotUrl) {
    kids.push(h("span", { class: "qe-chip on" }, h("img", { attrs: { src: shotUrl, alt: "" } }), h("span",
      { text: tr("Ảnh màn hình") }),
      iconButton({ icon: "X", label: "Bỏ ảnh màn hình", onClick: () => { shot = null; drawChips(); } })));
  } else {
    kids.push(h("button", { class: "qe-chip", attrs: { type: "button" }, on: { click: () => void capture() } },
      icon("Camera", 14), h("span", { text: tr("Kèm ảnh màn hình") })));
  }
  if (folder) {
    const f = folder;
    kids.push(h("span", { class: "qe-chip on", title: f.path }, icon("FolderOpen", 14), h("span", { class: "qe-name",
      text: f.name }),
      iconButton({ icon: "X", label: "Bỏ thư mục", onClick: () => void dropFolder(f) })));
  } else {
    kids.push(h("button", { class: "qe-chip", attrs: { type: "button" }, on: { click: () => void pickFolder() } },
      icon("FolderPlus", 14), h("span", { text: tr("Thêm thư mục") })));
    for (const p of recent.slice(0, 3)) {
      kids.push(h("button", { class: "qe-chip ghost", title: p, attrs: { type: "button" },
        on: { click: () => void pickFolder(p) } },
        icon("Folder", 14), h("span", { class: "qe-name", text: p.split("/").pop() || p })));
    }
  }
  kids.push(h("span", { class: "qe-hint", text: tr("↵ gửi · Esc đóng") }));
  chips.replaceChildren(...kids);
  fit();
}

function send(): void {
  const text = ta.value.trim();
  if (!text && !shot) return;
  const files = shot ? [shot] : [];
  // Luôn kèm khóa nháp: tiến trình chính gỡ quyền dưới khóa nháp không còn trên chip, kể cả khi không gửi thư mục nào.
  void local.invoke("shell:quick.send", { text, files, folder, send: true, chat: draft })
    .then(reset)
    .catch((e: unknown) => {
      console.error("[quick] gửi:", e);
      toast("Chưa gửi được, hãy thử lại", "bad");
    });
}

ta.addEventListener("input", () => {
  // Người dùng xóa hết chữ từ liên kết thì chữ gõ sau là của họ.
  if (!ta.value.trim()) clearLink();
  else if (armed) {
    armed = false;
    drawLink();
  }
  fit();
});
ta.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (fromLink && !armed) {
      armed = true;
      drawLink();
      fit();
      return;
    }
    send();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") void local.invoke("shell:quick.close").catch(logErr);
});
sendBtn.addEventListener("click", send);

/** Mỗi lần cửa sổ mở (và lần tải đầu): lấy thư mục gần đây và chữ điền sẵn từ tiến trình chính. */
function opened(): void {
  ta.focus();
  void local.invoke("shell:quick.open").then((r) => {
    const o = r as { recent: string[]; prefill: string | null };
    recent = Array.isArray(o.recent) ? o.recent : [];
    if (typeof o.prefill === "string") {
      ta.value = o.prefill;
      fromLink = o.prefill.trim().length > 0;
      armed = false;
      drawLink();
    }
    drawChips();
  }).catch((e: unknown) => console.error("[quick] mở:", e));
}
local.on("quick:open", opened);

function render(_s: ShellState): void {
  ta.placeholder = tr("Hỏi Synchro bất cứ điều gì…");
  ta.setAttribute("aria-label", tr("Hỏi Synchro"));
  sendBtn.setAttribute("aria-label", tr("Gửi"));
  if (!app.firstChild) {
    draft = newDraft();
    app.append(h("div", { class: "qe" },
      linkNote,
      h("div", { class: "qe-row" }, h("img", { class: "qe-mark", attrs: { src: "/_shared/mark.svg", alt: "" } }), ta,
        sendBtn), chips));
  }
  drawLink();
  drawChips();
  ta.focus();
}

boot(render);
opened();
