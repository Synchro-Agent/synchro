// Phông "Trường ký tự": một trường chữ cái tiếng Việt và chữ số nhỏ. Mỗi ô hiện ký tự có lượng mực khớp với một
// trường mật độ trôi chậm, nên chữ đọng lại từ sương rồi tan đi. Ký tự chỉ đổi vì trường dịch chuyển, không có đồng
// hồ lật chữ. Một ô không bao giờ nhảy thẳng sang chữ khác: nó hoà dần giữa hai ký tự hai bên mật độ của nó, nên một
// đám mây trôi qua đọc ra là mực đặc lại, không phải nhấp nháy. Nhịp thở nằm ở độ đậm của mực, không ở mật độ, nên
// thở không bao giờ chọn lại ký tự.
// Hai lượt vẽ: trường, màu và ký tự tính một lần mỗi ô vào một bộ kết cấu nhỏ; lượt phủ cả cửa sổ chỉ tra ký tự và
// trộn, nên mỗi điểm ảnh chỉ đọc vài kết cấu.
import { ease, GLSL_COMMON, hold, isDark, program, pulse } from "./gl";
import type { Variant } from "./types";

const CHARS = "·˙',.-:~ilrcvxoeaăâêôơưunmđgypqbdhks0123456789";
const CW = 11, CH = 20;

async function atlas() {
  try { await document.fonts.load('300 11px "Google Sans Flex"', "aăđư8"); }
  catch (e) { console.warn("backdrop: phông chữ chưa tải được, dùng phông hệ thống cho trường ký tự", e); }
  const c = document.createElement("canvas"); c.width = CW; c.height = CH;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  const one = (ch: string) => {
    x.clearRect(0, 0, CW, CH);
    x.font = '300 11px "Google Sans Flex", ui-sans-serif, sans-serif';
    x.textAlign = "center"; x.textBaseline = "alphabetic"; x.fillStyle = "#fff";
    x.fillText(ch, CW / 2, 14);
    const d = x.getImageData(0, 0, CW, CH).data, a = new Uint8Array(CW * CH);
    let ink = 0;
    for (let i = 0; i < a.length; i++) { a[i] = d[i * 4 + 3]; ink += a[i]; }
    return { ch, a, ink };
  };
  // xếp theo lượng mực đo được: dấu thưa trước, chữ đặc sau; ô trống đứng đầu dải
  const gs = [...CHARS].map(one).filter((g) => g.ink > 0).sort((p, q) => p.ink - q.ink);
  const ramp = [{ ch: " ", a: new Uint8Array(CW * CH), ink: 0 }, ...gs];
  const N = ramp.length, data = new Uint8Array(N * CW * CH);
  ramp.forEach((g, k) => {
    for (let y = 0; y < CH; y++) for (let i = 0; i < CW; i++) data[y * N * CW + k * CW + i] = g.a[y * CW + i];
  });
  return { N, data };
}

// lượt 1: một điểm ảnh cho mỗi ô. Texel (i, j) là ô uC0 + (i, j), hàng 0 ở trên.
const FS_CELL = `#version 300 es
${GLSL_COMMON}
uniform vec2 uC0;
uniform float uN;
uniform vec2 uCell;
uniform vec4 uInkPt;     // x, y, lượng, bán kính (px CSS)
uniform vec2 uSweep;     // y của dải sáng, độ mạnh
uniform float uBreath;
uniform float uBreathPlate;
uniform float uDensK;
uniform float uLean;
uniform float uWash;
uniform float uAlpha;
uniform float uMargin;   // thêm mật độ ngoài vùng đọc (đoạn chat, điện thoại)
layout(location = 0) out vec4 oWash;   // màu nền loang (sRGB) + độ phủ
layout(location = 1) out vec4 oInk;    // màu ký tự (sRGB) + độ phủ
layout(location = 2) out vec4 oIdx;    // chỉ số ký tự dưới / 255, trọng số của ký tự kế

float bayer4(ivec2 b){
  int i = (b.x & 3) + ((b.y & 3) << 2);
  const float M[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (M[i] + 0.5) / 16.0;
}

// mây mật độ, độ lệch sắc và độ loang tại tâm ô ở thời điểm t: value noise trong một khung xoay rất chậm, uốn một lần
// bởi nhiễu thứ hai
vec3 clouds(vec2 cc, vec2 mid, float t){
  float ang = t * 0.0025;
  mat2 R = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  vec2 q = (R * (cc - mid)) / 210.0 + vec2(t * 0.004, -t * 0.0025);
  vec2 w = vec2(vnoise(q * 0.55 + vec2(3.1, t * 0.0045)), vnoise(q * 0.55 + vec2(-7.7, 2.3 - t * 0.005)));
  return vec3(fbm3(q + (w - 0.5) * 1.7), vnoise(cc / 520.0 + vec2(t * 0.006, 1.7)),
    vnoise(cc / 400.0 + vec2(t * 0.008, 0.0)));
}

void main(){
  vec2 cell = uC0 + floor(gl_FragCoord.xy);
  vec2 cc = (cell + 0.5) * uCell;
  float z = calm(cc);
  float k = freezeK(cc.x);

  vec2 mid = vec2(uArea.x + uArea.z * 0.5, uView.y * 0.5);
  vec3 cl = k > 0.0 ? clouds(cc, mid, uT) : vec3(0.0);
  if (k < 1.0) cl = mix(clouds(cc, mid, uPlateT), cl, k);
  float yN = cc.y / uView.y;
  float edge = smoothstep(0.2, 0.5, abs(cc.x - mid.x) / uArea.z);
  float tide = 0.5 + 0.32 * smoothstep(0.25, 1.0, yN) + 0.18 * edge;
  float d = smoothstep(0.34, 0.8, cl.x) * tide * uDensK * (1.0 + uMargin * smoothstep(0.6, 1.0, z));
  vec2 dk = cc - uInkPt.xy;
  float ink = uInkPt.z * exp(-dot(dk, dk) / (uInkPt.w * uInkPt.w));
  d += ink * 1.7;
  d *= mix(0.4, 1.0, z);
  d = max(d - 0.05, 0.0) / 0.95;
  // độ lệch cố định theo ô chọn giữa các ký tự gần lượng mực, nên các ô cạnh nhau không thành một dãy cùng chữ
  float present = smoothstep(0.01, 0.08, d);
  float jit = (h21(cell * 1.37 + 91.0) - 0.5) * 7.0 * present;
  float fi = clamp(d * (uN - 1.0) * 0.82 + jit + bayer4(ivec2(cell)) - 0.5 + present, 0.0, uN - 1.001);
  float gi = floor(fi);
  float gw = smoothstep(0.38, 0.62, fi - gi);

  // nền loang ngọc trai, đậm ở đáy và lề ngoài, gần như không có nơi người dùng đọc
  float hx = 0.15 + 1.75 * clamp((cc.x - uArea.x) / uArea.z, 0.0, 1.0)
    + 0.9 * (cl.y - 0.5) + uLean * k;
  vec2 br = (cc - vec2(uArea.x + uArea.z, uView.y)) / vec2(uArea.z * 0.32, uView.y * 0.3);
  float rose = exp(-dot(br, br));
  hx = mix(clamp(hx, 0.0, 2.0), 2.75, rose * 0.55);
  float bottom = pow(smoothstep(0.52, 1.0, yN), 1.25);
  float side = smoothstep(0.32, 0.5, abs(cc.x - mid.x) / uArea.z) * smoothstep(0.1, 0.9, yN) * 0.45;
  float wash = uWash * max(bottom, side) * (0.72 + 0.56 * cl.z)
    * mix(0.55, 1.0, z);
  oWash = vec4(lab2srgb(rampLab(hx)), wash);

  // mực của ký tự ngả theo sắc nền, đậm hơn trong dải quét khi gửi và dưới chữ vừa gõ. Dải quét chỉ đổi độ đậm, không
  // đẩy sắc đi dọc dải màu: một vệt đổi sắc chạy lên từ ô soạn tin là kiểu vòng bảy sắc đã bỏ khỏi cả app
  float ds = (cc.y - uSweep.x) / 64.0;       // bình phương bằng phép nhân: pow() với cơ số âm không xác định
  float sweep = uSweep.y * exp(-ds * ds);
  vec3 inkLab = mix(uInk, rampLab(hx), 0.55 + 0.25 * bottom);
  inkLab.yz *= uSat;
  float breath = mix(uBreathPlate, uBreath, k);
  float a = uAlpha * breath * present * z * (0.75 + 0.25 * min(d, 1.0)) * (1.0 - 0.25 * bottom) * (1.0 + 1.5 * sweep)
    * (1.0 + 1.6 * ink) * (1.0 + 0.6 * uMargin * smoothstep(0.6, 1.0, z));
  oInk = vec4(lab2srgb(inkLab), clamp(a, 0.0, 1.0));
  oIdx = vec4(gi / 255.0, gw, 0.0, 1.0);
}`;

// lượt 2: cỡ đầy đủ, từng điểm ảnh
const FS_PIX = `#version 300 es
${GLSL_COMMON}
uniform highp sampler2D uAtlas;
uniform highp sampler2D uWashT;
uniform highp sampler2D uInkT;
uniform highp sampler2D uIdxT;
uniform vec2 uC0;
uniform vec2 uCell;
uniform vec2 uTex;
out vec4 outColor;
void main(){
  vec2 p = winPos();
  vec2 cp = p / uCell - uC0;
  ivec2 ci = ivec2(floor(cp));
  vec4 wash = texture(uWashT, cp / uTex);
  vec4 ink = texelFetch(uInkT, ci, 0);
  vec2 ix = texelFetch(uIdxT, ci, 0).rg;
  int gi = int(ix.x * 255.0 + 0.5);
  ivec2 lp = ivec2(p - floor(p / uCell) * uCell);
  int cw = int(uCell.x);
  float c0 = texelFetch(uAtlas, ivec2(gi * cw + lp.x, lp.y), 0).r;
  float c1 = ix.y > 0.0 ? texelFetch(uAtlas, ivec2((gi + 1) * cw + lp.x, lp.y), 0).r : 0.0;
  float cov = mix(c0, c1, ix.y);
  vec3 col = over(uBg, wash.rgb, wash.a);
  col = mix(col, ink.rgb, ink.a * pow(cov, 0.75));
  outColor = vec4(col + dither(), 1.0);
}`;

export async function create(gl: WebGL2RenderingContext): Promise<Variant> {
  const A = await atlas();
  const cellProg = program(gl, FS_CELL);
  const pixProg = program(gl, FS_PIX);
  let texs: WebGLTexture[] = [], tw = 0, th = 0;
  const mk = (fmt: "r8" | "rg8" | "rgba", w: number, h: number, data: Uint8Array | null, filter: number) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const [ifmt, efmt] = fmt === "r8" ? [gl.R8, gl.RED] : fmt === "rg8" ? [gl.RG8, gl.RG] : [gl.RGBA8, gl.RGBA];
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, efmt, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const atlasTex = mk("r8", A.N * CW, CH, A.data, gl.NEAREST);
  const fb = gl.createFramebuffer();
  // Lưới ô chỉ lớn lên: bản tĩnh dưới thanh bên (hộp hẹp) và lớp sống (hộp rộng) dùng chung một bộ kết cấu, nên mỗi
  // lần chụp bản tĩnh không phải xóa rồi cấp lại ba kết cấu hai lần.
  const ensure = (w: number, h: number) => {
    if (w <= tw && h <= th) return;
    w = Math.max(w, tw); h = Math.max(h, th);
    texs.forEach((t) => gl.deleteTexture(t));
    texs = [mk("rgba", w, h, null, gl.LINEAR), mk("rgba", w, h, null, gl.NEAREST), mk("rg8", w, h, null, gl.NEAREST)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    texs.forEach((t, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    tw = w; th = h;
  };
  // nhịp thở: ±10 % độ đậm của mực, hít 6 giây, thở 10 giây
  const breath = (tt: number) => {
    const q = ((tt % 16) + 16) % 16;
    return 0.9 + 0.2 * (q < 6 ? ease(q / 6) : 1 - ease((q - 6) / 10));
  };
  return {
    plate: true,
    scale: () => 1,                 // px CSS: chữ mềm trên màn Retina là chủ ý
    maxPx: [1600, 1000],
    fps: { burst: 60, stream: 30, typing: 30, idle: 30, rest: 15 },
    box: (G) => ({ x: G.left, y: 0, w: G.W - G.left, h: G.H }),
    calmK: (G) => (G.scene === "chat" ? 0.2 : G.scene === "home" ? (G.W < 600 ? 0.45 : 0.3) : 0.5),
    flow: (S) => 1 + 0.5 * S.stream,
    render(S, common, box) {
      const { E, G, now } = S;
      const c0x = Math.floor(box.x / CW), c0y = Math.floor(box.y / CH);
      const w = Math.ceil((box.x + box.w) / CW) - c0x + 1, h = Math.ceil((box.y + box.h) / CH) - c0y + 1;
      ensure(w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h);
      const P = cellProg; P.bind(); common(P);
      P.f("uC0", c0x, c0y); P.f("uN", A.N); P.f("uCell", CW, CH);
      const c = G.comp;
      P.f("uInkPt", c ? c.left + c.width / 2 : G.W / 2, c ? c.top : G.H * 0.6, E.ink(now), 280);
      const s = (now - E.sendAt) / 1100, top = c ? c.top : G.H * 0.7;
      const on = s >= 0 && s <= 1;
      P.f("uSweep", on ? top * (1 - ease(s)) : -9999, on ? Math.sin(Math.PI * s) : 0);
      P.f("uBreath", breath(S.t)); P.f("uBreathPlate", breath(S.plateT ?? S.t));
      const err = hold((now - E.errAt) / 2000);
      P.f("uDensK", 1 - 0.2 * err); P.f("uSat", 1 - 0.85 * err);
      P.f("uLean", 0.45 * S.stream);
      const d = isDark();
      P.f("uWash", (d ? 0.26 : 0.24) * (1 + 0.3 * pulse((now - E.doneAt) / 900)));
      P.f("uAlpha", d ? 0.14 : 0.19);
      P.f("uMargin", G.scene === "chat" ? 0.55 : G.W < 600 ? 0.35 : 0);
      P.draw();
      // boot.ts vẽ mỗi khung hình trên cả bộ đệm của canvas: trả khung nhìn về đúng cỡ đó, không hỏi lại GL.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      const Q = pixProg; Q.bind(); common(Q);
      const units = [atlasTex, ...texs];
      ["uAtlas", "uWashT", "uInkT", "uIdxT"].forEach((n, k) => {
        gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, units[k]); Q.i(n, k);
      });
      Q.f("uC0", c0x, c0y); Q.f("uCell", CW, CH); Q.f("uTex", tw, th);
      Q.draw();
    },
    dispose() {
      [atlasTex, ...texs].forEach((t) => gl.deleteTexture(t));
      gl.deleteFramebuffer(fb); gl.deleteProgram(cellProg.p); gl.deleteProgram(pixProg.p);
    },
  };
}
