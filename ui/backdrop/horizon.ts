// Phông "Chân trời chấm": mặt phẳng chấm nhìn từ một máy quay thấp, dưới một đường chân trời. Hai đợt sóng dài, chậm
// nâng các hàng chấm như mặt biển lặng; cỡ chấm theo độ dày của sương (kiểu in lưới). Ở Trang chủ cả cửa sổ là
// cảnh: một lớp sương ngọc trai nhạt ở góc trên, một quầng không khí mỏng bốc lên từ chân trời và vài điểm bụi sáng
// nổi lên rồi chìm dưới mây trôi. Trong đoạn chat chỉ còn dải ở đáy, nên không có gì nằm dưới chữ đang đọc.
// Hàng xa được lọc theo công thức (dấu chân của một điểm ảnh bộ đệm trên mặt phẳng tính được trực tiếp), nên sương
// không thành vệt và chấm mờ hẳn trước khi nhỏ tới mức răng cưa.
import { ease, GLSL_COMMON, hold, isDark, program, pulse } from "./gl";
import type { Geo } from "./page";
import type { Box, Frame, Variant } from "./types";

const FS = `#version 300 es
${GLSL_COMMON}
out vec4 outColor;
uniform float uHz;        // y của chân trời, px CSS
uniform float uBelow;     // từ chân trời tới mép dưới, px CSS
uniform float uCx;        // x của điểm tụ
uniform vec2 uSrc;        // điểm trên mặt đất dưới ô soạn tin (gx, độ sâu)
uniform vec3 uRingA;      // vòng khi gửi: tuổi (s), độ mạnh, bề rộng
uniform vec3 uRingB;      // vòng khi đang trả lời
uniform vec3 uRingC;      // vòng khi xong
uniform float uFog;       // độ phủ sương cao nhất ở mép dưới
uniform float uDots;      // độ đậm của chấm ở hàng gần
uniform float uLift;      // 0..1 sương bốc lên khi đang trả lời
uniform float uListen;    // ánh lên dưới ô soạn tin khi đang gõ
uniform float uShrink;    // lỗi: chấm nhỏ lại
uniform float uSky;       // quầng ngay trên chân trời
uniform float uGlint;     // đường mảnh trên chân trời
uniform float uPhase;     // sắc trôi theo chiều ngang
uniform float uHome;      // 0 đoạn chat … 1 Trang chủ: phần trời được vẽ bao nhiêu
uniform float uAtm;       // quầng không khí bốc lên từ chân trời (Trang chủ)
uniform float uHaze;      // sương ngọc trai ở góc trên và lề ngoài (Trang chủ)
uniform float uDust;      // điểm bụi thưa trên trời (Trang chủ)
uniform vec4 uHero;       // lời chào + ô soạn tin + lối tắt, px CSS: trời phía sau giữ yên

float ring(vec2 g, vec3 r, float speed){
  if (r.y <= 0.0) return 0.0;
  float d = length((g - uSrc) * vec2(1.0, 1.35));
  float R = r.x * speed;
  // bình phương bằng phép nhân: pow() với cơ số âm không xác định trong GLSL ES (nhiều GPU điện thoại trả NaN, và
  // 0 * NaN vẫn là NaN)
  float e = (d - R) / r.z;
  return r.y * exp(-e * e) * exp(-r.x * 0.7);
}

// tổng value noise mà các quãng mịn lùi về giá trị trung bình khi một điểm ảnh bộ đệm phủ quá nhiều chu kỳ của chúng
float fbmAA(vec2 p, float fp){
  float s = 0.0, a = 0.56, f = 1.0;
  mat2 r = mat2(0.80, -0.60, 0.60, 0.80);
  for (int k = 0; k < 3; k++) {
    s += a * mix(0.5, vnoise(p), 1.0 - smoothstep(0.16, 0.42, fp * f));
    p = r * p * 2.07 + vec2(11.3, 4.7); a *= 0.47; f *= 2.07;
  }
  return s / 0.9585;
}

float heroQuiet(vec2 p, float lo){
  if (uHero.z <= 0.0) return 1.0;
  vec2 q = (p - (uHero.xy + uHero.zw * 0.5)) / max(uHero.zw * vec2(0.62, 0.75), vec2(1.0));
  return mix(lo, 1.0, smoothstep(0.85, 1.45, length(q)));
}

void main(){
  vec2 p = winPos();
  float pxCss = uBox.z / uRes.x;
  float tl = localT(p.x);
  float s = p.y - uHz;
  float u = clamp((p.x - uArea.x) / uArea.z, 0.0, 1.0);
  float near = clamp(s / uBelow, 0.0, 1.0);
  float hx = 0.1 + u * 2.75 + uPhase;
  hx = hx > 2.0 ? 2.0 + (hx - 2.0) * smoothstep(0.35, 1.0, near) : hx;   // hồng chỉ ở thấp bên phải
  float roseCut = 1.0 - 0.4 * smoothstep(2.0, 3.0, hx);
  vec3 hueLab = rampLab(hx);
  vec3 hue = lab2srgb(hueLab);
  vec3 col = uBg;

  if (s <= 0.0) {
    float above = -s;
    float quiet = heroQuiet(p, 0.2);
    col = over(col, hue, (uFog * 0.53 * uSky * exp(-above / 22.0)
      + uHome * uAtm * quiet * exp(-above / (uView.y * 0.2))) * roseCut);
    if (uHome > 0.002) {
      // sương: một thuỳ rộng từ góc trên bên phải và một dải mảnh dọc mỗi lề ngoài, dưới mây trôi
      vec2 a = (p - vec2(uArea.x + uArea.z * 1.04, -0.12 * uView.y)) / vec2(uArea.z * 0.6, uView.y * 0.7);
      float lobe = exp(-dot(a, a) * 1.5);
      float margin = smoothstep(0.34, 0.5, abs(u - 0.5)) * smoothstep(0.0, 0.6, 1.0 - above / max(uHz, 1.0));
      float cloud = 0.7 + 0.6 * vnoise(p / 360.0 + vec2(tl * 0.0045, -tl * 0.003));
      float hz = (lobe + 0.45 * margin) * cloud * quiet;
      vec3 hazeLab = rampLab(mix(0.35 + 1.1 * u, 1.55, lobe));
      col = over(col, lab2srgb(hazeLab), uHaze * hz * uHome);

      // bụi: một điểm trong vài ô của lưới 19px; mây chậm quyết định ô nào sáng
      vec2 cid = floor(p / 19.0);
      float r1 = h21(cid * 1.7 + 3.0), r2 = h21(cid * 2.3 + 11.0), r3 = h21(cid + 57.0);
      if (r1 > 0.45) {
        vec2 sp = (cid + 0.2 + 0.6 * vec2(r2, r3)) * 19.0;
        float rad = 0.6 + 0.7 * r3 * r3;
        float d = length(p - sp);
        float disc = 1.0 - smoothstep(rad - 0.6 * pxCss, rad + 0.6 * pxCss, d);
        vec2 mq = sp / 340.0 + vec2(tl * 0.011, tl * 0.004);
        float mask = smoothstep(0.5, 0.82, 0.7 * vnoise(mq) + 0.3 * vnoise(mq * 2.3 + 5.1));
        float tw = 0.6 + 0.4 * sin(tl * (0.35 + 0.45 * r2) + r1 * 37.0);
        float prof = mix(0.25, 1.0, smoothstep(0.0, 0.9, 1.0 - above / max(uHz, 1.0)));
        float lean = 1.0 + 1.2 * uListen * exp(-abs(p.x - uCx - uSrc.x * uBelow * 0.35) / 260.0) * prof;
        vec3 dl = uDark > 0.5 ? hueLab + vec3(0.12, 0.0, 0.0) : hueLab - vec3(0.12, 0.0, 0.0);
        float da = uDust * disc * mask * tw * prof * lean * heroQuiet(p, 0.0) * uHome;
        col = uDark > 0.5 ? col + lab2srgb(dl) * da : mix(col, lab2srgb(dl), clamp(da, 0.0, 0.8));
      }
    }
  }
  col = over(col, lab2srgb(hueLab + vec3(0.08, 0.0, 0.0)), uGlint * (1.0 - smoothstep(0.0, 1.3, abs(s))));

  if (s > 0.0) {
    float F = uBelow * 1.15;
    float z0 = F / s;
    vec2 g0 = vec2((p.x - uCx) / s, z0);
    // hai đợt sóng dài (23 giây, 37 giây) nâng mặt phẳng một chút; hàng gần dời nhiều hơn
    float swell = 0.018 * sin(g0.y * 3.1 + g0.x * 0.7 - tl * 0.2732)
      + 0.012 * sin(g0.y * 1.9 - g0.x * 1.3 - tl * 0.1698);
    float z = F * (1.0 - swell) / s;
    vec2 g = vec2((p.x - uCx) * z / F, z);

    float rings = ring(g, uRingA, 2.2) + ring(g, uRingB, 1.6) + ring(g, uRingC, 2.8);
    float lx = (g.x - uSrc.x) / 0.9;
    float listen = uListen * exp(-lx * lx) * exp(-abs(g.y - uSrc.y) * 0.6);

    // dấu chân của một điểm ảnh bộ đệm trên mặt đất (đạo hàm của g dạng đóng)
    float gy = F / (s * s), gx = length(vec2(1.0 / s, (p.x - uCx) / (s * s)));
    float fp = pxCss * max(gy * 0.8, gx * 1.2);

    float lifted = clamp(near + uLift * 0.15, 0.0, 1.0);
    float fn = fbmAA(vec2(g.x * 1.2 + tl * 0.004, g.y * 0.8 - tl * 0.009), fp);
    // phối cảnh không khí: sương xa đều ra, nên phối cảnh không kéo nhiễu thành vệt dài
    fn = 0.5 + (fn - 0.5) * mix(0.3, 1.0, smoothstep(0.08, 0.6, near));
    float fog = (0.28 * exp(-s / 22.0) + mix(0.25, 1.0, pow(lifted, 1.5))) * (0.7 + 0.6 * fn);
    fog *= 1.0 + 0.35 * uLift + 0.5 * rings;
    float fc = footCalm(p);
    col = over(col, hue, clamp(uFog * fog * roseCut * mix(0.6, 1.0, fc), 0.0, 0.85));

    // chấm in lưới, tròn trên mặt đất; mờ hẳn khi một hàng vẫn còn cao vài điểm ảnh bộ đệm
    float sp = 20.0 / uBelow;
    vec2 gc = g / sp;
    vec2 f = fract(gc) - 0.5;
    float rowBuf = sp / (gy * pxCss);
    float r = (0.13 + 0.24 * sqrt(clamp(fog * 0.9, 0.0, 1.0))) * (1.0 - uShrink) * (1.0 + 0.45 * rings + 0.25 * listen);
    float dd = length(f);
    float aa = pxCss * max(gx, gy) / sp * 0.9 + 0.02;
    float dot1 = 1.0 - smoothstep(r - aa, r + aa, dd);
    float vis = smoothstep(3.5, 7.5, rowBuf) * mix(0.35, 1.0, near);
    vec3 dotLab = uDark > 0.5 ? hueLab + vec3(0.06, 0.0, 0.0) : hueLab - vec3(0.13, 0.0, 0.0);
    dotLab.yz *= uDark > 0.5 ? 1.0 : 1.15;
    float da = uDots * vis * dot1 * fc * (1.0 + 1.3 * rings + 0.1 * listen + 0.25 * uLift) * roseCut;
    col = uDark > 0.5 ? col + lab2srgb(dotLab) * da : mix(col, lab2srgb(dotLab), clamp(da, 0.0, 0.9));
  }
  outColor = vec4(col + dither(), 1.0);
}`;

export async function create(gl: WebGL2RenderingContext): Promise<Variant> {
  const prog = program(gl, FS);
  let hz: number | null = null;     // chân trời đang dịch dần
  let home: number | null = null;   // 0..1, phần trời của Trang chủ
  let top = 0;                      // mép trên của hộp canvas đã cấp, px CSS
  const target = (G: Geo) => {
    if (G.scene === "chat" && G.comp) return G.comp.top - 52;
    if (G.scene === "home" && G.main) {
      return Math.max(G.main.top + G.main.height * 0.66, G.hero ? G.hero.bottom + 64 : 0);
    }
    return G.H * 0.82;
  };
  const rise = (S: Frame) => 24 * pulse((S.now - S.E.sendAt) / 700);
  // Trang chủ vẽ cả cửa sổ; nơi khác chỉ một dải bắt đầu hơi cao hơn chân trời cao nhất đang dùng. Hộp làm tròn 32px,
  // lớn lên ngay, chỉ thu lại khi chân trời đã đứng yên: đổi trang tốn nhiều nhất hai lần cấp bộ đệm, không phải mỗi
  // khung hình một lần trong lúc chân trời dịch.
  const needTop = (G: Geo) => (home! > 0.004 || G.scene === "home" ? 0
    : Math.max(0, Math.floor((Math.min(hz!, target(G)) - 24 - 72) / 32) * 32));
  const boxFor = (G: Geo, y: number): Box => ({ x: G.left, y, w: G.W - G.left, h: G.H - y });
  let streamStart = -1e9, last: Geo | null = null;
  return {
    plate: true,
    feather: 140,
    scale: (dpr) => (dpr >= 1.5 ? 1.0 : 0.75),
    fps: { burst: 30, stream: 24, typing: 12, idle: 8, rest: 3 },
    box(G) {
      last = G;
      if (hz === null) hz = target(G);
      if (home === null) home = G.scene === "home" ? 1 : 0;
      const nt = needTop(G);
      if (nt < top || hz === target(G)) top = nt;
      return boxFor(G, top);
    },
    // chân trời và phần trời đã tới chỗ của trang đang mở (đo theo bố cục mới nhất, kể cả khi chưa vẽ khung nào)
    settled: () => !last || (hz === target(last) && home === (last.scene === "home" ? 1 : 0)),
    calmK: () => 1,
    flow: (S) => 1 + 0.4 * S.stream,
    beforeDraw(S, dt) {
      const G = S.G, goal = target(G);
      last = G;
      const snap = S.E.reduced();
      hz = snap ? goal : hz! + (goal - hz!) * (1 - Math.exp(-dt / 0.2));
      if (Math.abs(goal - hz) < 0.5) hz = goal;
      const hg = G.scene === "home" ? 1 : 0;
      home = snap ? hg : home! + (hg - home!) * (1 - Math.exp(-dt / 0.45));
      if (Math.abs(hg - home) < 0.004) home = hg;
      const nt = needTop(G);
      const settled = hz === goal && home === hg;
      if (nt < top || (nt > top && settled)) { top = nt; return boxFor(G, top); }
      return null;
    },
    render(S, common) {
      const { E, G, now } = S;
      prog.bind(); common(prog);
      const h = hz! - rise(S);
      const below = G.H - hz!;
      prog.f("uHz", h); prog.f("uBelow", below);
      const cx = G.left + (G.W - G.left) / 2; prog.f("uCx", cx);
      const c = G.comp; const s0 = 0.35 * below, F = below * 1.15;
      prog.f("uSrc", ((c ? c.left + c.width / 2 : cx) - cx) / s0, F / s0);
      const aS = (now - E.sendAt) / 1000;
      prog.f("uRingA", aS, aS >= 0 && aS < 2.4 ? 1 : 0, 0.2);
      if (E.streaming && streamStart < E.sendAt) streamStart = now;
      const aT = ((now - streamStart) / 1000) % 2.4;
      prog.f("uRingB", aT, S.stream * 0.7, 0.16);
      const aD = (now - E.doneAt) / 1000;
      prog.f("uRingC", aD, aD >= 0 && aD < 2.6 ? 1.1 : 0, 0.42);
      const d = isDark();
      const err = hold((now - E.errAt) / 2500);
      const done = (now - E.doneAt) / 1400;
      const settle = done >= 0 && done < 1 ? 1 - ease(done) : 0;
      const chat = G.scene === "chat";
      prog.f("uFog", d ? 0.38 : chat ? 0.5 : 0.42);
      prog.f("uDots", d ? 0.34 : chat ? 0.32 : 0.28);
      prog.f("uLift", Math.max(S.stream, settle));
      prog.f("uListen", Math.exp(-(now - E.typeAt) / 800));
      prog.f("uShrink", 0.3 * err);
      prog.f("uSat", 1 - 0.8 * err);
      prog.f("uSky", G.scene === "home" ? 1 : 0.75);
      prog.f("uGlint", d ? 0.25 : 0.1);
      prog.f("uPhase", 0.4 * Math.sin((S.t / 70) * Math.PI * 2));
      prog.f("uHome", home!);
      prog.f("uAtm", d ? 0.05 : 0.055);
      prog.f("uHaze", d ? 0.07 : 0.075);
      prog.f("uDust", d ? 0.62 : 0.42);
      const r = G.hero;
      prog.f("uHero", ...(r ? [r.left, r.top, r.width, r.height] : [0, 0, 0, 0]));
      prog.draw();
    },
    dispose() { gl.deleteProgram(prog.p); },
  };
}
