// Mã QR tự vẽ (ui/qr.ts): bảng ô được đọc ngược lại theo chuẩn, độc lập với phần vẽ: gỡ mặt nạ, đi theo cột, tách khối
// rồi giải chữ. Đã đối chiếu thêm với máy quét thật (tests/ui/settings-parts.mjs). Không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 300));
};
const { qrMatrix, qrPath } = (await loadTs(["ui/qr"]))["ui/qr"];

// Bảng của chuẩn cho mức M: [số khối, byte sửa lỗi mỗi khối, tổng byte], phiên bản 1 tới 10.
const M = [[1, 10, 26], [1, 16, 44], [1, 26, 70], [2, 18, 100], [2, 24, 134], [4, 16, 172], [4, 18, 196], [4, 22, 242],
  [5, 22, 292], [5, 26, 346]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASK = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3),
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];
function decode(m) {
  const n = m.length, v = (n - 17) / 4, at = ALIGN[v - 1];
  const fixed = (r, c) => (r < 9 && c < 9) || (r < 9 && c >= n - 8) || (r >= n - 8 && c < 9) || r === 6 || c === 6
    || (v >= 7 && ((r < 6 && c >= n - 11) || (c < 6 && r >= n - 11)))
    || at.some((a) => at.some((b) => Math.abs(a - r) < 3 && Math.abs(b - c) < 3
      && !(a === 6 && b === 6) && !(a === 6 && b === n - 7) && !(a === n - 7 && b === 6)));
  const f = [m[8][0], m[8][1], m[8][2], m[8][3], m[8][4]].map(Number).join("");
  const word = parseInt(f, 2) ^ 0b10101; // 5 bit đầu của mặt nạ định dạng 0x5412
  if (word >> 3 !== 0) throw new Error("không phải mức M");
  const mask = MASK[word & 7], bits = [];
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) for (const k of [c, c - 1]) {
      const r = up ? n - 1 - i : i;
      if (!fixed(r, k)) bits.push(Number(m[r][k]) ^ (mask(r, k) === 0 ? 1 : 0));
    }
  }
  const [nb, ne, total] = M[v - 1], cw = [];
  for (let i = 0; i < total; i++) cw.push(parseInt(bits.slice(i * 8, i * 8 + 8).join(""), 2));
  const small = Math.floor(total / nb) - ne, long = total % nb, blocks = Array.from({ length: nb }, () => []);
  let k = 0;
  for (let i = 0; i <= small; i++) for (let b = 0; b < nb; b++) if (i < small || b >= nb - long) blocks[b].push(cw[k++]);
  const s = blocks.flat().map((x) => x.toString(2).padStart(8, "0")).join("");
  const head = v < 10 ? 12 : 20, len = parseInt(s.slice(4, head), 2);
  if (s.slice(0, 4) !== "0100") throw new Error("không phải chữ theo byte");
  return Buffer.from(Array.from({ length: len }, (_, i) => parseInt(s.slice(head + i * 8, head + i * 8 + 8), 2))).toString();
}
const uri = (mail) => `otpauth://totp/${encodeURIComponent(`Synchro:${mail}`)}?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`
  + "&issuer=Synchro&digits=6&period=30";
for (const s of ["A", "Khóa đăng nhập", uri("a@b.vn"), uri("nguoi.dung@example.test"),
  uri(`${"dai".repeat(16)}@mot-ten-mien-kha-dai.example.test`)]) {
  let got;
  try { got = decode(qrMatrix(s)); } catch (e) { got = e.message; }
  ok(got === s, `đọc ngược đúng: ${s.length} chữ`, got);
}
const m = qrMatrix(uri("a@b.vn"));
ok(m.every((r) => r.length === m.length), "bảng vuông");
ok((qrPath(m).match(/M/g) ?? []).length === m.flat().filter(Boolean).length, "nét vẽ đủ số ô đen");
let why = "";
try { qrMatrix("x".repeat(700)); } catch (e) { why = e.message; }
ok(/quá dài/.test(why), "nội dung quá dài: báo lỗi, không vẽ mã sai", why);
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exitCode = fail ? 1 : 0;
