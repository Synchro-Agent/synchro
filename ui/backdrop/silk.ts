// Phông "Lụa ngọc trai" (mặc định): lụa ánh ngọc trai gợn chậm khắp cửa sổ. Trường value noise uốn hai lần thành các
// nếp mềm; mỗi nếp có sườn được chiếu sáng với một vệt bóng hẹp trên sống nếp và sườn khuất bóng, từ một nguồn sáng
// quay một vòng mỗi ba phút, nên ở cả hai giao diện tấm vải đọc ra là lụa satin. Vẽ ở một phần ba độ phân giải CSS
// rồi để trình duyệt phóng lên: lụa là hình tần số thấp nên vẫn mịn mà tốn rất ít.
import { ease, GLSL_COMMON, hold, isDark, program } from "./gl";
import type { Variant } from "./types";

const FS = `#version 300 es
${GLSL_COMMON}
out vec4 outColor;
uniform vec2 uLight;      // hướng ánh sáng trên màn hình
uniform vec3 uSweep;      // tiến độ 0..1, độ mạnh, chiều (+1 dưới trái → trên phải, -1 ngược lại)
uniform float uFold;      // độ mạnh của vệt bóng
uniform float uTint;      // độ phủ màu cao nhất
uniform float uAll;       // độ mạnh chung của trang đang mở

void main(){
  vec2 p = winPos();
  float uT = localT(p.x);
  vec2 q = p / 820.0;
  float t = uT * 0.004;
  // hai lần uốn nối tiếp bẻ các dải chéo dài thành nếp
  vec2 w1 = vec2(fbm3(q * 1.3 + vec2(0.0, t)), fbm3(q * 1.3 + vec2(4.3, 1.9) - vec2(t * 0.8, 0.0)));
  float w2 = fbm3(q * 1.1 + 1.8 * w1 + vec2(1.7, 9.2) + t * 0.6);
  float phase = (q.x * 0.9 + q.y * 1.7) * 5.2 + w2 * 7.5 + w1.x * 2.0 - uT * 0.035;
  float band = 0.5 + 0.5 * sin(phase);
  // nếp chạy ngang đường chéo (0.9, 1.7); sườn nào hướng về nguồn sáng suy ra từ pha, nên bóng đổ mịn ở mọi độ phân
  // giải bộ đệm (đạo hàm màn hình ở độ phân giải này sẽ thành từng khối 2x2)
  float side = cos(phase) * dot(vec2(0.468, 0.884), uLight);
  float crest = pow(band, 6.0);
  float ridge = crest * (0.4 + 0.6 * max(side, 0.0));
  float shade = max(-side, 0.0) * smoothstep(0.12, 0.7, band);
  float trough = pow(1.0 - band, 2.2);

  float u = clamp((p.x - uArea.x) / uArea.z, 0.0, 1.0);
  float yN = clamp(p.y / uView.y, 0.0, 1.0);
  // màu nằm ở mép ngoài, đáy và góc trên bên phải
  float region = 0.38 + 0.62 * max(max(pow(u, 1.5), pow(yN, 1.6)),
    (1.0 - smoothstep(0.0, 0.42, yN)) * smoothstep(0.45, 1.0, u));
  float z = calm(p) * uAll;

  float diag = 0.5 * (u + 1.0 - yN);
  float sp = uSweep.z > 0.0 ? uSweep.x : 1.0 - uSweep.x;
  float sweep = uSweep.y * exp(-pow((diag - sp) / 0.09, 2.0));

  // giao diện tối bắt đầu dải màu từ xanh, không từ băng: băng trên nền gần đen thành màu mòng két
  float hx = clamp((uDark > 0.5 ? 0.75 + u * 1.25 : 0.2 + u * 1.5) + (w1.y - 0.5) * 2.2 + (w2 - 0.5) * 1.2 + yN * 0.5,
    uDark > 0.5 ? 0.55 : 0.0, 3.0);
  float roseCut = 1.0 - 0.4 * smoothstep(2.0, 3.0, hx);
  vec3 hueLab = rampLab(hx);
  hueLab.yz *= uDark > 0.5 ? mix(0.7, 1.08, smoothstep(0.6, 1.3, hx)) : 1.12;
  vec3 hue = lab2srgb(hueLab);
  vec3 glow = lab2srgb(hueLab + vec3(uDark > 0.5 ? 0.12 : 0.06, 0.0, 0.0));

  vec3 col;
  float k = region * z;
  if (uDark > 0.5) {
    float a = uTint * k * roseCut * (0.22 + 0.35 * (1.0 - trough)) * (1.0 - 0.35 * shade);
    col = over(uBg, hue, a);
    col = over(col, glow, (ridge * uFold * 1.8 + sweep * 0.8) * k * roseCut);
  } else {
    // OKLab: ngả về sắc, rồi vệt bóng nâng sống nếp gần tới trắng và sườn khuất chìm xuống một chút
    float bl = pow(pow((uBg.g + 0.055) / 1.055, 2.4), 1.0 / 3.0);
    float a = uTint * k * roseCut * (0.3 + 0.75 * trough);
    vec3 lab = mix(vec3(bl, 0.0, 0.0), hueLab, a);
    lab.x += k * (uFold * 0.55 * ridge - uFold * 0.5 * shade * (0.4 + 0.6 * a / max(uTint, 1e-3)));
    lab.yz *= 1.0 - 0.55 * ridge * k;
    lab = mix(lab, hueLab + vec3(0.06, 0.0, 0.0), sweep * 0.55 * k * roseCut);
    col = lab2srgb(lab);
  }
  outColor = vec4(col + dither(), 1.0);
}`;

export async function create(gl: WebGL2RenderingContext): Promise<Variant> {
  const prog = program(gl, FS);
  return {
    plate: true,
    scale: () => 1 / 3,
    fps: { burst: 30, stream: 16, typing: 10, idle: 5, rest: 3 },
    box: (G) => ({ x: G.left, y: 0, w: G.W - G.left, h: G.H }),
    calmK: (G) => (G.scene === "chat" ? 0.25 : G.scene === "home" ? 0.22 : 0.45),
    flow: (S) => 1 + 0.4 * S.stream,
    render(S, common) {
      const { E, G, now } = S;
      prog.bind(); common(prog);
      // nguồn sáng quay một vòng mỗi ba phút; đang gõ thì nghiêng 8° về phía ô soạn tin
      let ang = (S.t / 180) * Math.PI * 2;
      const lean = Math.exp(-(now - E.typeAt) / 900);
      if (G.comp) {
        const toC = Math.atan2(G.comp.top - G.H / 2, G.comp.left + G.comp.width / 2 - G.W / 2);
        let d = toC - ang; d = Math.atan2(Math.sin(d), Math.cos(d));
        ang += Math.sign(d) * Math.min(Math.abs(d), (8 * Math.PI) / 180) * lean;
      }
      prog.f("uLight", Math.cos(ang), Math.sin(ang));
      // gửi: một vệt bóng quét từ dưới trái lên trên phải; xong: quét ngược lại
      const ps = (now - E.sendAt) / 1400, pd = (now - E.doneAt) / 1000;
      if (ps >= 0 && ps <= 1) prog.f("uSweep", ease(ps), Math.sin(Math.PI * ps), 1);
      else if (pd >= 0 && pd <= 1) prog.f("uSweep", ease(pd), Math.sin(Math.PI * pd) * 0.7, -1);
      else prog.f("uSweep", 0, 0, 1);
      // lỗi: màu rút còn 30% trong 2 giây, không bao giờ chuyển đỏ (thẻ lỗi đã nói đủ)
      prog.f("uSat", 1 - 0.7 * hold((now - E.errAt) / 2000));
      const d = isDark();
      prog.f("uFold", (d ? 0.32 : 0.12) * (1 + 0.1 * S.stream));
      prog.f("uTint", d ? 0.25 : 0.3);
      prog.f("uAll", G.scene === "chat" ? 0.8 : G.scene === "home" ? 1 : 0.7);
      prog.draw();
    },
    dispose() { gl.deleteProgram(prog.p); },
  };
}
