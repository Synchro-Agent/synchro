// Thẻ "Bật toàn quyền cho Levitate" trong cửa sổ của app. Hai dạng: lần đầu cho cả máy, và dạng ngắn khi người dùng đưa
// một phiên đã hạ về lại Toàn quyền. Chỉ cú bấm thật của người dùng (isTrusted) mới thành câu trả lời; tiến trình chính
// còn kiểm cửa sổ đang ở trước và thẻ đã hiện đủ lâu (src/main/fullaccess.ts).
import { boot, button, h, local, tr } from "../kit";

type Card = { short: boolean; asking: boolean };
const app = document.getElementById("app")!;
let card: Card | null = null;

async function answer(on: boolean, e: Event): Promise<void> {
  try {
    await local.invoke("policy:full", { on, trusted: e.isTrusted });
  } catch (err) {
    console.error("[fullaccess] gửi câu trả lời lỗi:", err);
  }
}

function render(): void {
  if (!card) return;
  const on = button({ label: "Bật toàn quyền", kind: "primary" });
  on.dataset.testid = "full-on";
  on.addEventListener("click", (e) => void answer(true, e));
  const later = button({ label: card.short ? "Giữ như cũ" : "Để sau", kind: "ghost" });
  later.dataset.testid = "full-later";
  later.addEventListener("click", (e) => void answer(false, e));
  const title = card.short ? "Đưa phiên này về Toàn quyền?" : "Bật toàn quyền cho Levitate";
  const box = h("section", { class: "fa", role: "dialog", aria: { modal: "true", labelledby: "t", describedby: "d" },
    attrs: { tabindex: "-1" } },
    h("h1", { attrs: { id: "t" }, text: tr(title) }),
    h("p", { attrs: { id: "d" }, text: tr("Levitate tự làm mọi việc trên máy này gần như không hỏi; một trang web có "
      + "nội dung xấu có thể lừa nó làm điều bạn không muốn.") }),
    card.asking ? h("p", { text: tr("Bật thì mục Hỏi trước khi thao tác của máy này sẽ tắt.") }) : null,
    h("div", { class: "fa-act" }, later, on));
  app.replaceChildren(box);
  // Không đặt con trỏ vào nút nào: người dùng đang gõ dở, phím Return không được tự bật.
  box.focus();
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") void answer(false, e);
});

boot(() => {
  if (card) return render();
  local.invoke("policy:full.card").then((c) => {
    card = c as Card;
    render();
  }).catch((e: unknown) => console.error("[fullaccess] không đọc được thẻ:", e));
});
