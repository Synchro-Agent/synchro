// Phần WebGL2 dùng chung của các phông nền: ngữ cảnh, một tam giác phủ màn hình, uniform, bảng màu trong OKLab.
// Mọi phông vẽ theo toạ độ cửa sổ (px CSS, y hướng xuống), nên dời hay đổi cỡ canvas thì hình không trượt theo.

export type Prog = {
  p: WebGLProgram;
  bind(): void;
  f(name: string, ...v: number[]): void;
  i(name: string, v: number): void;
  v3a(name: string, arr: number[]): void;
  draw(): void;
};

export type Palette = { pal: number[]; ink: number[]; bg: number[]; dark: number };

export function makeGL(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  // Máy chỉ có GPU giả lập (failIfMajorPerformanceCaveat) thì không có ngữ cảnh: phông chuyển sang bản CSS.
  const gl = canvas.getContext("webgl2", {
    alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
    preserveDrawingBuffer: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  prime(gl);
  return gl;
}

// Gắn mảng đỉnh rỗng: shader dựng tam giác từ gl_VertexID, không có buffer. Gọi lại sau khi ngữ cảnh được trả lại,
// vì mọi đối tượng GL tạo trước lúc mất đều đã hết hiệu lực.
export function prime(gl: WebGL2RenderingContext) {
  gl.bindVertexArray(gl.createVertexArray());
}

const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

export function program(gl: WebGL2RenderingContext, fragSrc: string): Prog {
  const made: WebGLShader[] = [];
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    made.push(s);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    return s;
  };
  const p = gl.createProgram()!;
  let attached = false, linked = false;
  // Chương trình đã liên kết không cần đối tượng shader nữa: gỡ và xóa ngay, kể cả khi dịch / liên kết hỏng.
  try {
    const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, fragSrc);
    gl.attachShader(p, vs); gl.attachShader(p, fs); attached = true;
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    linked = true;
  } finally {
    made.forEach((s) => { if (attached) gl.detachShader(p, s); gl.deleteShader(s); });
    if (!linked) gl.deleteProgram(p);
  }
  const loc = new Map<string, WebGLUniformLocation | null>();
  const u = (name: string) => {
    if (!loc.has(name)) loc.set(name, gl.getUniformLocation(p, name));
    return loc.get(name) ?? null;
  };
  return {
    p,
    bind() { gl.useProgram(p); },
    f(name, ...v) {
      const l = u(name);
      if (!l) return;
      if (v.length === 1) gl.uniform1f(l, v[0]);
      else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
      else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
    },
    i(name, v) { const l = u(name); if (l) gl.uniform1i(l, v); },
    v3a(name, arr) { const l = u(name); if (l) gl.uniform3fv(l, arr); },
    draw() { gl.drawArrays(gl.TRIANGLES, 0, 3); },
  };
}

// ---- màu: hex sRGB → OKLab (cho uniform); shader đổi ngược bằng lab2srgb
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function hexToLab(hex: string): number[] {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => toLin(x / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const hexToRgb = (hex: string) => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

// Bảng màu của phông (ngọc trai đậm hơn bảng của giao diện một chút, cùng sắc). backdrop.css khai báo cùng giá trị
// cho tấm ảnh tĩnh; ở đây có sẵn để shader vẫn đúng màu nếu CSS của phông chưa về kịp.
const PAL = {
  light: { "--bd-1": "#6285F5", "--bd-2": "#977AEC", "--bd-3": "#E58AB0", "--bd-4": "#56BAEA", "--bd-ink": "#7E8596",
    "--bg": "#FFFFFF" },
  dark: { "--bd-1": "#799BFF", "--bd-2": "#AD91FF", "--bd-3": "#F399BD", "--bd-4": "#69D0F8", "--bd-ink": "#A3A9B6",
    "--bg": "#121212" },
};
type Tok = keyof typeof PAL.light;

export const isDark = () => document.documentElement.dataset.theme === "dark";

/** Đọc màu đang dùng của giao diện để shader luôn khớp với CSS. */
export function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const fb = isDark() ? PAL.dark : PAL.light;
  const v = (k: Tok) => {
    const s = cs.getPropertyValue(k).trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s : fb[k];
  };
  const pal = (["--bd-4", "--bd-1", "--bd-2", "--bd-3"] as const).map((k) => hexToLab(v(k)));
  return { pal: pal.flat(), ink: hexToLab(v("--bd-ink")), bg: hexToRgb(v("--bg")), dark: isDark() ? 1 : 0 };
}

// GLSL chung: toạ độ cửa sổ, hàm băm số nguyên, value noise bậc năm, OKLab → sRGB, dải màu, vùng đọc chữ.
export const GLSL_COMMON = `
precision highp float;
precision highp int;
uniform vec2 uRes;          // cỡ bộ đệm vẽ
uniform vec4 uBox;          // hộp canvas trong cửa sổ, px CSS (x, y, w, h)
uniform vec2 uView;         // cỡ cửa sổ, px CSS
uniform vec4 uArea;         // vùng phông sống (bên phải thanh bên), px CSS: mốc bố cục của mọi phông
uniform float uT;           // thời gian chảy (giây đồng hồ nhân nhịp chảy)
uniform float uPlateT;      // lúc chụp bản tĩnh dưới thanh bên
uniform vec3 uPal[4];       // sắc phông trong OKLab: băng, xanh, tím nhạt, hồng
uniform vec3 uInk;          // mực của lớp vân, OKLab
uniform vec3 uBg;           // nền trang, sRGB
uniform float uDark;
uniform float uSat;         // 1 bình thường, thấp hơn = màu rút đi (lỗi)
uniform vec4 uCalm;         // hộp vùng đọc, px CSS
uniform float uCalmShape;   // 0 elip (Trang chủ), 1 cột (đoạn chat, trang), -1 không có
uniform float uCalmK;       // độ mạnh trong vùng đọc
uniform vec4 uFoot;         // dòng chữ nhỏ dưới ô soạn tin: luôn đọc rõ

vec2 winPos(){ vec2 f = gl_FragCoord.xy / uRes; return vec2(uBox.x + f.x * uBox.z, uBox.y + (1.0 - f.y) * uBox.w); }

uint hmix(uvec2 v){
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v.x ^ v.y;
}
float h21(vec2 p){ return float(hmix(uvec2(ivec2(floor(p)) + 40000))) * (1.0 / 4294967295.0); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = h21(i), b = h21(i + vec2(1.0, 0.0)), c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// ba quãng, mỗi quãng xoay một chút để lưới không bao giờ thẳng hàng
float fbm3(vec2 p){
  float s = 0.0, a = 0.56;
  mat2 r = mat2(0.80, -0.60, 0.60, 0.80);
  for (int k = 0; k < 3; k++) { s += a * vnoise(p); p = r * p * 2.07 + vec2(11.3, 4.7); a *= 0.47; }
  return s / 0.9585;
}
vec3 toSrgb(vec3 c){
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 lab2srgb(vec3 c){
  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  float l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return toSrgb(vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s));
}
// x trong [0,3]: băng → xanh → tím nhạt → hồng, trộn trong OKLab; uSat rút độ đậm màu
vec3 rampLab(float x){
  x = clamp(x, 0.0, 3.0);
  vec3 c = x < 1.0 ? mix(uPal[0], uPal[1], x)
    : x < 2.0 ? mix(uPal[1], uPal[2], x - 1.0) : mix(uPal[2], uPal[3], x - 2.0);
  c.yz *= uSat;
  return c;
}
float footCalm(vec2 p){
  if (uFoot.z <= 0.0) return 1.0;
  vec2 d = abs(p - (uFoot.xy + uFoot.zw * 0.5)) - uFoot.zw * 0.5;
  // Khoảng cách tới khung bo tròn và quãng mờ dài: dải ngắn theo max(x, y) hiện thành một hình chữ nhật xám dưới ô
  // soạn.
  float away = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return mix(1.0, 0.28, 1.0 - smoothstep(-8.0, 130.0, away));
}
// hệ số độ mạnh: 1 ở vùng giàu màu, uCalmK nơi người dùng đọc
float calm(vec2 p){
  if (uCalmShape < -0.5) return footCalm(p);
  vec2 c = uCalm.xy + uCalm.zw * 0.5;
  float k;
  if (uCalmShape < 0.5) { vec2 q = (p - c) / max(uCalm.zw * 0.5, vec2(1.0)); k = smoothstep(1.05, 1.6, length(q)); }
  else {
    float dx = abs(p.x - c.x) - uCalm.z * 0.5; float below = p.y - (uCalm.y + uCalm.w);
    k = max(smoothstep(-24.0, 120.0, dx), smoothstep(0.0, 90.0, below));
  }
  return mix(uCalmK, 1.0, k) * footCalm(p);
}
// phủ một màu lên trang: trộn thường ở giao diện sáng, cộng ánh sáng ở giao diện tối
vec3 over(vec3 base, vec3 col, float a){ return uDark > 0.5 ? base + col * a : mix(base, col, a); }
// sát thanh bên, hình đang trôi tan dần vào hình lúc chụp bản tĩnh, nên hai lớp gặp nhau không thấy đường nối. Mỗi
// phông tính hai hình ở hai mốc thời gian rồi trộn kết quả, không trộn thời gian: để yên lâu thì hai mốc cách nhau
// hàng nghìn giây, dồn quãng đó vào 220px làm nếp vải bị ép thành sọc dọc và đốm sáng.
float freezeK(float x){ return smoothstep(uArea.x - 2.0, uArea.x + 220.0, x); }
float dither(){ return (h21(gl_FragCoord.xy + 0.5) - 0.5) / 255.0; }
`;

// Đường bao cho phản ứng một lần. x = thời gian đã qua / thời lượng; ngoài [0, 1] trả 0.
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const ease = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const sm = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// lên nhanh (20 % đầu), xuống dài
export const pulse = (x: number) => (x < 0 || x > 1 ? 0 : x < 0.2 ? sm(0, 0.2, x) : 1 - sm(0.2, 1, x));
// lên, giữ, tắt (cho trạng thái cần được đọc, như lỗi)
export const hold = (x: number) => (x < 0 || x > 1 ? 0 : x < 0.1 ? sm(0, 0.1, x) : x < 0.7 ? 1 : 1 - sm(0.7, 1, x));
