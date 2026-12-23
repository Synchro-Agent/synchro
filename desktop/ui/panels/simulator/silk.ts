// Nền "Lụa ngọc trai" của trang Synchro sau chiếc máy: cùng shader với web (ui/backdrop/silk.ts), nhưng chỉ vẽ một hình
// đứng yên mỗi khi khung đổi cỡ hay đổi giao diện, rồi trả lại GPU. Máy đang chạy bên trên mới là thứ chuyển động.
import { hexToLab, makeGL, type Palette } from "../../../../ui/backdrop/gl";
import { create } from "../../../../ui/backdrop/silk";
import type { Frame } from "../../../../ui/backdrop/types";

// Bảng màu của phông trên web (ui/backdrop/backdrop.css); các khung của app không nạp tệp đó.
const TONES = {
  light: { pal: ["#56BAEA", "#6285F5", "#977AEC", "#E58AB0"], ink: "#7E8596", bg: 1, dark: 0 },
  dark: { pal: ["#69D0F8", "#799BFF", "#AD91FF", "#F399BD"], ink: "#A3A9B6", bg: 0x12 / 255, dark: 1 },
};
// Lúc đẹp để dừng: nguồn sáng ở phía trên bên trái, như bóng đổ của máy.
const AT = 112;

/** Vẽ nền vào canvas cv. false: máy không có GPU thật, giữ nền CSS. */
export async function silk(cv: HTMLCanvasElement, w: number, h: number, dark: boolean): Promise<boolean> {
  const off = document.createElement("canvas");
  // Hình tần số thấp: nửa số điểm ảnh CSS là đủ mịn.
  [off.width, off.height] = [Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))];
  const gl = makeGL(off);
  if (!gl) return false;
  const tone = dark ? TONES.dark : TONES.light;
  const pal: Palette = { pal: tone.pal.flatMap(hexToLab), ink: hexToLab(tone.ink), bg: [tone.bg, tone.bg, tone.bg],
    dark: tone.dark };
  const never = -1e9;
  const frame = { now: 0, t: AT, stream: 0, plateT: null,
    E: { typeAt: never, sendAt: never, doneAt: never, errAt: never },
    G: { W: Math.max(w, 900), H: h, left: 0, scene: "home", comp: null } } as unknown as Frame;
  try {
    const v = await create(gl);
    gl.viewport(0, 0, off.width, off.height);
    v.render(frame, (p) => {
      p.f("uRes", off.width, off.height);
      p.f("uBox", 0, 0, w, h);
      p.f("uView", Math.max(w, 700), Math.max(h, 700));
      p.f("uArea", 0, 0, w, h);
      p.f("uT", AT);
      p.f("uPlateT", AT);
      p.v3a("uPal", pal.pal);
      p.f("uInk", ...pal.ink);
      p.f("uBg", ...pal.bg);
      p.f("uDark", pal.dark);
      p.f("uSat", 1);
      p.f("uCalm", 0, 0, 0, 0);
      p.f("uCalmShape", -1);
      p.f("uCalmK", 1);
      p.f("uFoot", 0, 0, 0, 0);
    }, { x: 0, y: 0, w, h });
    [cv.width, cv.height] = [off.width, off.height];
    cv.getContext("2d")!.drawImage(off, 0, 0);
    v.dispose();
    return true;
  } catch (e) {
    console.warn("[xcode] nền lụa:", e);
    return false;
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
