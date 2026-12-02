// Trang dự phòng gốc khi không tải được trang Synchro (mất mạng, máy chủ bảo trì): mọi cài đặt nằm trong trang
// Synchro, nên ở đây chỉ còn việc cần khi trang không mở được: tình trạng máy chủ, thử lại, đăng nhập, thoát.
// Tự thử lại khi máy có mạng trở lại.
import { boot, button, h, icon, local, toast, tr } from "../kit";
import type { ShellState } from "../../src/shellstate";

const app = document.getElementById("app")!;
const OFF_TEXT = "Kiểm tra mạng của máy rồi thử lại. "
  + "Việc đang chạy trên máy chủ vẫn tiếp tục và hiện lại khi kết nối xong.";
const logErr = (e: unknown) => console.error("[offline]", e);
const retry = () => void local.invoke("shell:retry").catch(logErr);
const quit = () => void local.invoke("shell:quit").catch(logErr);
const signin = () => void local.invoke("agent:signin").catch((e: unknown) => {
  logErr(e);
  toast("Chưa mở được trang đăng nhập, hãy thử lại khi có mạng", "bad");
});

function render(s: ShellState): void {
  app.replaceChildren(h("div", { class: "off" },
    h("div", { class: "off-ic" }, icon("Globe", 28)),
    h("h1", { class: "k-title", text: tr("Không kết nối được Synchro") }),
    h("p", { class: "k-muted", text: tr(OFF_TEXT) }),
    s.server ? h("p", { class: "off-srv", role: "status" },
      h("span", { class: "off-dot" }), h("span", { text: `${tr("Máy chủ")}: ${s.server}` })) : null,
    h("div", { class: "off-act" },
      button({ label: "Thử lại", icon: "Retry", kind: "primary", onClick: retry }),
      s.phase === "signed-out" ? button({ label: "Đăng nhập bằng trình duyệt", icon: "Globe", onClick: signin }) : null,
      button({ label: "Thoát Synchro", kind: "ghost", onClick: quit }))));
}

window.addEventListener("online", retry);
boot(render);
