// Phông "Lụa ngọc trai" (mặc định): một tấm lụa satin treo từ góc trên bên phải, gợn chậm khắp cửa sổ. Mặt vải là
// một trường độ cao (các nếp toả ra, uốn bằng value noise) có đạo hàm giải tích, nên được chiếu sáng thật: sườn đón
// sáng, sườn khuất, vệt bóng hẹp trên sống nếp và quầng satin quanh nó, từ một nguồn sáng điểm đi một vòng mỗi ba
// phút. Ánh ngọc trai đổi sắc theo phần của nếp (băng / xanh ở sườn sáng, tím nhạt ở sườn khuất, hồng ở rìa quầng
// bóng). Vẽ ở một phần ba độ phân giải CSS rồi để trình duyệt phóng lên: hình tần số thấp nên vẫn mịn mà tốn ít.
import { ease, GLSL_COMMON, hold, isDark, program } from "./gl";
import type { Variant } from "./types";

const FS = `#version 300 es
${GLSL_COMMON}
out vec4 outColor;
uniform vec3 uLight;      // nguồn sáng điểm phía trên màn hình: vị trí px CSS và độ cao
uniform vec3 uLight0;     // nguồn sáng lúc chụp bản tĩnh dưới thanh bên
uniform vec3 uSweep;      // tiến độ 0..1, độ mạnh, chiều (+1 dưới trái → trên phải, -1 ngược lại)
uniform float uFold;      // độ sâu nếp (độ dốc của bề mặt)
uniform float uTint;      // độ phủ màu cao nhất
uniform float uAll;       // độ mạnh chung của trang đang mở
uniform float uShade;     // giao diện sáng: độ sâu sáng / tối của nếp

// value noise kèm đạo hàm giải tích: pháp tuyến của mặt vải tính đúng ở mọi điểm mà không phải lấy mẫu thêm
vec3 vnoiseD(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = h21(i), b = h21(i + vec2(1.0, 0.0)), c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));
  float k4 = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k4 * u.x * u.y, du * vec2(b - a + k4 * u.y, c - a + k4 * u.x));
}
// fbm như fbm3 (N quãng), cộng dồn đạo hàm qua từng phép xoay và co giãn. Trường uốn chỉ cần hai quãng: quãng
// thứ ba nhỏ tới mức không đổi dáng nếp mà tốn thêm một phần năm thời gian vẽ
vec3 fbmD(vec2 p, const int N){
  vec3 s = vec3(0.0); float a = 0.56, norm = 0.0;
  mat2 r = mat2(0.80, -0.60, 0.60, 0.80), m = mat2(1.0);
  for (int k = 0; k < N; k++) {
    vec3 n = vnoiseD(p);
    s += a * vec3(n.x, n.yz * m); norm += a;
    m = 2.07 * r * m; p = r * p * 2.07 + vec2(11.3, 4.7); a *= 0.47;
  }
  return s / norm;
}

// vùng đọc chữ ở Trang chủ: elip quanh lời chào và ô soạn tin, nhưng mép mờ đo bằng px theo mọi hướng (elip dẹt
// mà mờ theo tỉ lệ thì trên dưới gắt, hai bên quá rộng, thành một dải ngang thấy rõ trên lụa)
float calmSilk(vec2 p){
  if (uCalmShape < -0.5 || uCalmShape > 0.5) return calm(p);
  vec2 hlf = max(uCalm.zw * 0.5, vec2(1.0));
  vec2 q = (p - uCalm.xy - hlf) / hlf;
  float e = length(q);
  float dpx = (e - 1.0) * e / max(length(q / hlf), 1e-5);
  return mix(uCalmK, 1.0, smoothstep(10.0, 170.0, dpx)) * footCalm(p);
}

// màu của tấm vải (OKLab) tại p ở thời điểm at, dưới nguồn sáng lp
vec3 cloth(vec2 p, float at, vec3 lp){
  // cỡ nếp theo cửa sổ: điện thoại vẫn thấy vài nếp, màn hình lớn không thành nhiều nếp vụn
  float fs = 900.0 * clamp(max(uView.x, uView.y) / 1440.0, 0.62, 1.3);
  vec2 q = p / fs;
  float t = at * 0.004;
  // mặt vải: các nếp dài chạy chéo, uốn nhẹ hai lần nên cong như lụa buông chứ không vụn như mây
  vec3 a1 = fbmD(q * 0.9 + vec2(0.0, t), 2);
  vec3 a2 = fbmD(q * 0.9 + vec2(5.2, 1.3) - vec2(t * 0.8, 0.0), 2);
  mat2 J1 = 0.9 * mat2(a1.y, a2.y, a1.z, a2.z);           // đạo hàm của (a1, a2) theo q, theo cột
  vec2 w1 = vec2(a1.x, a2.x);
  vec2 qw = q * 0.8 + 1.25 * w1 + vec2(1.7, 9.2) + t * 0.6;
  vec3 b = fbmD(qw, 3);
  vec2 gw2 = b.yz * (0.8 * mat2(1.0) + 1.25 * J1);
  // các nếp lớn toả ra từ một điểm ghim xa ngoài góc trên bên phải, như tấm lụa treo một góc: phía trên hẹp,
  // xuống dần thì rộng ra, cong theo trường uốn; một lớp gợn nhỏ hơn chạy trên đó và độ sâu nếp lên xuống dọc theo
  // nếp, nên mặt vải không bao giờ thành các tia đều nhau
  vec2 pin = vec2(uView.x * 1.6, -uView.y * 1.4) / fs;
  vec2 dq = q - pin;
  float ang = atan(dq.y, -dq.x);
  vec2 gAng = vec2(dq.y, -dq.x) / dot(dq, dq);
  vec2 gA2 = vec2(J1[0][1], J1[1][1]);                  // đạo hàm của a2 theo q
  float phase = ang * 28.0 + b.x * 5.5 + w1.x * 1.8 - at * 0.035;
  vec2 gPh = 28.0 * gAng + 5.5 * gw2 + 1.8 * vec2(J1[0][0], J1[1][0]);
  float ph2 = ang * 71.0 - b.x * 4.0 + w1.y * 3.0 + at * 0.02;
  vec2 gP2 = 71.0 * gAng - 4.0 * gw2 + 3.0 * gA2;
  // mặt cắt hơi lệch: một sườn dốc hơn sườn kia, như vải rủ
  float sk = phase + 0.3 * sin(phase);
  float amp = 0.2 + 1.6 * a2.x, amp2 = 0.2 * (1.8 - amp);
  float hgt = sin(sk) * amp + sin(ph2) * amp2;
  vec2 gh = cos(sk) * (1.0 + 0.3 * cos(phase)) * gPh * amp + sin(sk) * 1.6 * gA2
    + cos(ph2) * gP2 * amp2 - sin(ph2) * 0.2 * 1.6 * gA2;

  float u = clamp((p.x - uArea.x) / uArea.z, 0.0, 1.0);
  float yN = clamp(p.y / uView.y, 0.0, 1.0);
  // mép ngoài, đáy và góc trên bên phải giàu hơn; vùng đọc chữ lặng (calm)
  float region = 0.42 + 0.58 * max(max(pow(u, 1.6), pow(yN, 1.7)),
    (1.0 - smoothstep(0.0, 0.42, yN)) * smoothstep(0.5, 1.0, u));
  float z = calmSilk(p) * uAll;
  // lỗi: màu rút đi (uSat) và nếp cũng phẳng bớt, để tấm vải lặng xuống chứ không thành vệt xám
  float k = region * z * (0.55 + 0.45 * uSat);

  float diag = 0.5 * (u + 1.0 - yN);
  float sp = uSweep.z > 0.0 ? uSweep.x : 1.0 - uSweep.x;
  // bình phương bằng phép nhân: pow() với cơ số âm không xác định trong GLSL ES (nhiều GPU điện thoại trả NaN)
  float ds = (diag - sp) / 0.1;
  float sweep = uSweep.y * exp(-ds * ds);

  // pháp tuyến; nguồn sáng là một điểm đi vòng chậm phía trên cửa sổ, nên lúc nào cũng có những nếp đón sáng và
  // vùng sáng nhất trôi quanh màn hình; người nhìn thẳng từ trên xuống
  vec3 n = normalize(vec3(-gh * uFold * (1.0 + 0.4 * sweep), 1.0));
  vec3 L = normalize(vec3(lp.xy - p, lp.z));
  float pool = 1.0 / (1.0 + dot(lp.xy - p, lp.xy - p) / (lp.z * lp.z * 2.2));
  vec3 Hh = normalize(L + vec3(0.0, 0.0, 1.0));
  // diff: 0 trên mặt phẳng, dương ở sườn đón sáng, âm ở sườn khuất; gần nguồn sáng thì mọi thứ rõ hơn
  float diff = (dot(n, L) - L.z) * (0.55 + 0.9 * pool);
  float nh = max(dot(n, Hh), 0.0);
  // vệt bóng hẹp trên sống nếp và quầng bóng rộng, mềm của satin quanh nó; cả hai bằng 0 trên mặt phẳng
  float spec = (pow(nh, 46.0) - pow(Hh.z, 46.0)) * (0.5 + pool);
  float sheen = (pow(nh, 7.0) - pow(Hh.z, 7.0)) * (0.5 + pool);

  // ánh ngọc trai: mỗi nếp lệch sắc một chút và cả tấm trôi chậm theo vị trí (xanh ↔ tím nhạt ↔ hồng), nên hai nếp
  // cạnh nhau không cùng một màu; sườn đón sáng ngả xanh, sườn khuất ngả tím
  float hx = 1.45 - 0.6 * clamp(diff, -0.5, 0.5) + (w1.y - 0.5) * 3.0 + 0.55 * sin(ang * 6.0 + 1.7)
    + (u - 0.5) * 0.7 + (yN - 0.5) * 0.3;
  // chỉ hướng sắc lấy từ dải màu, độ đậm do ánh sáng quyết định. Ba sắc cho ba phần của nếp: sườn đón sáng ngả
  // băng / xanh, sườn khuất theo sắc của nếp, rìa quầng bóng ngả hồng: ánh ngọc trai thật đổi sắc theo góc nhìn
  vec2 ch = rampLab(clamp(hx, 0.85, uDark > 0.5 ? 2.6 : 2.3)).yz;
  vec2 chLit = rampLab(clamp(hx - 1.0, 0.85, 1.8)).yz;
  vec2 chRim = rampLab(clamp(hx + 1.1, 1.8, 2.9)).yz;
  ch /= max(length(ch), 1e-4); chLit /= max(length(chLit), 1e-4); chRim /= max(length(chRim), 1e-4);
  float sh = max(sheen, 0.0), spc = max(spec, 0.0);
  vec3 bgL = vec3(pow(pow((uBg.g + 0.055) / 1.055, 2.4), 1.0 / 3.0), 0.0, 0.0);

  vec3 lab = bgL;
  float rim = smoothstep(0.0, 0.2, sh) * (1.0 - smoothstep(0.3, 0.8, sh));
  if (uDark > 0.5) {
    // tối: vải nằm sát nền #121212, chỉ chỗ đón sáng mới hiện màu; sườn khuất giữ nguyên nền (không xám lên).
    // Màu đậm nhất ở vùng sáng vừa; vệt bóng ngả bạc ngọc trai như satin thật. Thêm ánh trời dịu từ trên xuống:
    // đỉnh nếp luôn ánh lên một chút, nên dù nguồn sáng đang ở phía nào tấm vải vẫn có hình
    float lit = smoothstep(-0.05, 0.5, diff);
    float amb = smoothstep(0.8, 1.0, n.z) * clamp(0.5 + 0.5 * hgt, 0.0, 1.0);
    lab.x += k * uTint * (0.19 * lit + 0.045 * amb + 0.02 * pool)
      + k * (0.1 * sh + 0.22 * spc / (1.0 + 0.9 * spc)) * (1.0 + 0.5 * sweep);  // vệt bóng nén lại, không chói
    // gửi / xong: vệt quét chỉ làm nếp sáng lên (độ sáng ở trên), không thêm sắc: lóe màu chạy qua ô soạn tin và
    // nút dừng trông như vòng bảy sắc mà chủ sản phẩm đã bỏ
    vec2 c = ch * (0.015 + 0.045 * lit + 0.025 * amb) * max(1.0 - 1.5 * spc, 0.0)
      + chLit * (0.035 * lit + 0.03 * spc) + chRim * 0.045 * rim;
    lab.yz += c * k * uTint;
  } else {
    // sáng: lụa trắng ngọc trai, nền vải hơi dưới màu trắng ở vùng giàu màu để sống nếp sáng lên trắng hẳn; bóng
    // lạnh rất nhẹ ở sườn khuất; màu ngọc trai mỏng và đổi sắc theo phần của nếp, không bao giờ phủ thành dải
    float shade = smoothstep(0.02, -0.55, diff);
    lab.x += k * uShade * (-0.028 + 0.075 * min(diff, 0.0) + 0.012 * max(diff, 0.0) + 0.05 * spc + 0.02 * sh);
    vec2 c = ch * (0.005 + 0.026 * shade) + chLit * 0.04 * smoothstep(0.0, 0.3, diff)
      + chRim * 0.03 * rim;
    lab.yz = c * k * uTint * max(1.0 - 1.4 * spc * k, 0.15);
  }
  lab.yz *= uSat;
  return lab;
}

void main(){
  vec2 p = winPos();
  float k = freezeK(p.x);
  vec3 lab = k > 0.0 ? cloth(p, uT, uLight) : vec3(0.0);
  if (k < 1.0) lab = mix(cloth(p, uPlateT, uLight0), lab, k);
  outColor = vec4(lab2srgb(lab) + dither(), 1.0);
}`;

export async function create(gl: WebGL2RenderingContext): Promise<Variant> {
  const prog = program(gl, FS);
  return {
    plate: true,
    scale: () => 1 / 3,
    fps: { burst: 60, stream: 60, typing: 60, idle: 60, rest: 30 },
    box: (G) => ({ x: G.left, y: 0, w: G.W - G.left, h: G.H }),
    calmK: (G) => (G.scene === "chat" ? 0.25 : G.scene === "home" ? 0.22 : 0.45),
    flow: (S) => 1 + 0.4 * S.stream,
    render(S, common) {
      const { E, G, now } = S;
      prog.bind(); common(prog);
      // nguồn sáng đi một vòng mỗi ba phút trên một elip quanh phần chính; đang gõ thì dịch dần về phía ô soạn tin
      const light = (t: number) => {
        const ang = (t / 180) * Math.PI * 2, w = G.W - G.left;
        return [G.left + w * (0.5 + 0.46 * Math.cos(ang)), G.H * (0.5 + 0.42 * Math.sin(ang)), Math.max(w, G.H) * 0.42];
      };
      const [lx, ly, lz] = light(S.t), lean = 0.22 * Math.exp(-(now - E.typeAt) / 900);
      const cx = G.comp ? G.comp.left + G.comp.width / 2 : lx, cy = G.comp ? G.comp.top + G.comp.height / 2 : ly;
      prog.f("uLight", lx + (cx - lx) * lean, ly + (cy - ly) * lean, lz);
      prog.f("uLight0", ...light(S.plateT ?? S.t));
      // gửi: một vệt bóng quét từ dưới trái lên trên phải; xong: quét ngược lại
      const ps = (now - E.sendAt) / 1400, pd = (now - E.doneAt) / 1000;
      if (ps >= 0 && ps <= 1) prog.f("uSweep", ease(ps), Math.sin(Math.PI * ps), 1);
      else if (pd >= 0 && pd <= 1) prog.f("uSweep", ease(pd), Math.sin(Math.PI * pd) * 0.7, -1);
      else prog.f("uSweep", 0, 0, 1);
      // lỗi: màu rút còn 30% trong 2 giây, không bao giờ chuyển đỏ (thẻ lỗi đã nói đủ)
      prog.f("uSat", 1 - 0.7 * hold((now - E.errAt) / 2000));
      prog.f("uFold", 0.3 * (1 + 0.1 * S.stream));
      // Giao diện sáng: lụa trắng trên nền trắng chỉ hiện nhờ bóng nếp và chút màu, nên đậm hơn giao diện tối; đoạn
      // chat và các trang danh sách chỉ còn lề và đáy cho phông (giữa là vùng đọc), ở đó màu đậm thêm để trang không
      // thành nền trắng trơn. Điện thoại: cột đọc phủ gần hết bề ngang, vùng đọc chiếm phần lớn màn hình, nên cả tấm
      // đậm hơn (nhất là giao diện tối, nơi vải gần như chìm vào #121212). Trang danh sách ở giao diện sáng giữ độ sâu
      // nếp cũ: vùng đọc của nó rộng và đã sát giới hạn đọc rõ (ΔL ≤ 0,04 so với nền).
      const dark = isDark(), narrow = G.W < 600, page = G.scene === "page";
      prog.f("uTint", dark ? 1 : G.scene === "home" ? 1.15 : 1.5);
      prog.f("uShade", dark || page ? 1 : 1.3);
      const all = G.scene === "chat" ? 0.9 : G.scene === "home" ? 1 : 0.8;
      prog.f("uAll", all * (!narrow ? 1 : dark ? 1.6 : page ? 1 : 1.2));
      prog.draw();
    },
    dispose() { gl.deleteProgram(prog.p); },
  };
}
