// Màn hình chào lần đầu, chỉ khi chưa đăng nhập: một bước duy nhất là đăng nhập (qua trình duyệt của máy, vì Google
// không cho đăng nhập trong khung nhúng; email và mật khẩu thì đăng nhập ngay trong cửa sổ). Đăng nhập xong là máy tự
// nối với tài khoản và mọi khả năng trên máy đã bật sẵn: không ghép nối, không mã, không bước cấp quyền.
import { boot, button, h, icon, keyLabel, local, toast, tr, type IconName } from "../kit";
import type { ShellState } from "../../src/shellstate";
// Lời gọi kênh cục bộ hiếm khi lỗi (app đang thoát, view vừa bị thay); ghi lại để không thành lỗi Promise trôi nổi.
const logErr = (e: unknown) => console.error("[welcome]", e);

const KEEP = "Xóa tệp luôn vào Thùng rác, xóa vĩnh viễn thì hỏi bạn trước. Tạm dừng mọi việc bất cứ lúc nào bằng";

const app = document.getElementById("app")!;
let busy = false;

const done = () => void local.invoke("shell:welcome", { step: "done" }).catch(logErr);

async function signin(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await local.invoke("agent:signin");
  } catch (e) {
    console.error("[welcome] agent:signin:", e);
    toast("Chưa đăng nhập được, hãy thử lại", "bad");
  } finally {
    busy = false;
  }
}

const point = (ic: IconName, title: string, desc: string) =>
  h("li", {}, h("span", { class: "wl-ic" }, icon(ic, 16)), h("div", {}, h("b", { text: tr(title) }), h("span",
    { text: tr(desc) })));

/**
 * Máy chủ không phải máy chủ chính thức: dấu do chính app vẽ, ngay trên nút đăng nhập (trang của máy chủ đó không giấu
 * được). Bản chính thức không có dòng này.
 */
const testBadge = (s: ShellState) => s.testServer
  ? h("p", { class: "wl-test", role: "note" }, h("b", { text: tr("Máy chủ thử nghiệm") }),
    h("span", { text: hostOf(s.server) }))
  : null;

function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch (e) {
    console.warn("[welcome] địa chỉ máy chủ lạ, hiện nguyên văn:", (e as Error).message);
    return origin;
  }
}

function render(s: ShellState): void {
  app.replaceChildren(h("div", { class: "wl" },
    h("img", { class: "wl-mark", attrs: { src: "/_shared/mark.svg", alt: "" } }),
    testBadge(s),
    h("h1", { class: "k-title", text: tr("Synchro trên máy Mac của bạn") }),
    h("p", { class: "wl-lead",
      text: tr("Đăng nhập là dùng được ngay: Synchro làm việc trên tệp, Terminal và ứng dụng thật của máy.") }),
    h("ul", { class: "wl-points" },
      point("FolderOpen", "Thư mục bạn thêm", "Đọc, sửa, sắp xếp tệp trong thư mục bạn thêm vào đoạn chat."),
      point("Terminal", "Terminal thật của máy", "Lệnh chạy trong shell của bạn, bạn thấy từng lệnh ở khung Terminal."),
      point("ShieldCheck", "Bạn luôn giữ quyền",
        `${tr(KEEP)} ${keyLabel(s.hotkeys.pause)}.`)),
    h("div", { class: "wl-act" },
      button({ label: "Đăng nhập bằng trình duyệt", icon: "Globe", kind: "primary", onClick: () => void signin() }),
      button({ label: "Dùng email và mật khẩu", kind: "ghost", onClick: done }))));
}

boot(render);
