// Bộ slide 24 trang dựng bằng bộ thiết kế thật (sx-*), mỗi trang một ảnh lớn, để đo bước kiểm hiển thị ở cỡ người dùng
// hay làm. Có sẵn các lỗi thật ở vị trí biết trước, kể cả lỗi chỉ hiện sau khi chữ chạy xong.
import sharp from "sharp";

export const PIC = (i) => `https://pictures.test/anh-${i}.jpg`;
/** Ảnh nhiễu hạt cỡ ảnh tư liệu thật (chừng 1 MB): ảnh trơn nén còn vài KB, không cho thấy chi phí nhúng và giải mã. */
export async function bigPhoto(i, width = 1920, height = 1280) {
  const noise = { type: "gaussian", mean: 128, sigma: 26 };
  const grain = await sharp({ create: { width, height, channels: 3, background: "#808080", noise } }).png().toBuffer();
  const sky = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g"
    x2="1" y2="1"><stop stop-color="hsl(${i * 15},45%,35%)"/><stop offset="1" stop-color="hsl(${i * 15 + 60},40%,70%)"/>
    </linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${200 + i * 60}" cy="500"
    r="260" fill="#fff" opacity=".35"/></svg>`;
  return sharp(Buffer.from(sky)).composite([{ input: grain, blend: "soft-light" }]).jpeg({ quality: 84 }).toBuffer();
}

const li = (n, t) => Array.from({ length: n }, (_, k) => `<li>${t} ${k + 1}</li>`).join("");
const BAD = {
  // Quá nhiều dòng: bộ tự co cũng không vừa.
  5: `<ul class="sx-text">${li(26, "Mốc thời gian dài kể lại một sự kiện trong đời nhân vật, có ngày tháng và nơi chốn")}</ul>`,
  // Hai dòng chữ đè nhau.
  8: `<p style="position:absolute;left:80px;top:420px;font-size:30px">Ngày tháng năm đầu đời ở quê</p>
      <p style="position:absolute;left:90px;top:428px;font-size:30px">Chú thích đè lên dòng trên</p>`,
  // Chữ bị khung cắt.
  11: `<div style="width:300px;height:40px;overflow:hidden;font-size:22px">Đoạn này dài hơn khung chứa nó nên người
      xem chỉ thấy hai dòng đầu, phần còn lại bị cắt mất hẳn không đọc được.</div>`,
  14: `<p style="font-size:9px">Ghi chú nguồn nhỏ tới mức không ai đọc nổi khi chiếu</p>`,
  17: `<p style="font-size:22px;color:#c9c9c9;background:#fff" data-sx-nofix>Chữ xám nhạt trên nền trắng</p>`,
  // Lỗi chỉ có sau khi chữ chạy xong: hẹn giờ 450 ms, và số đếm bằng requestAnimationFrame trong 500 ms.
  19: `<div id="late" style="position:absolute;left:80px;top:560px;font-size:28px"></div>`,
  21: `<div class="sx-kpi" id="count" style="white-space:nowrap">0</div>`,
  // Canvas vẽ trễ 300 ms: ảnh chụp phải có hình, không được là khung trống.
  23: `<canvas id="cv" width="400" height="200" style="background:#eee"></canvas>`,
};
const SCRIPT = `<script>
var seen={};function on(id,f){var s=document.getElementById(id);if(!s||seen[id])return;
if(s.closest('section').hasAttribute('data-sx-on')){seen[id]=1;f(s)}}
function look(){
on('late',function(s){setTimeout(function(){s.innerHTML='<div style="width:1500px;white-space:nowrap">'
+'Dòng chữ hiện trễ này dài hơn cả bề ngang của slide nên phần cuối tràn ra ngoài khung, người xem không đọc được hết '
+'câu chuyện</div>'},450)});
on('count',function(s){var t0=performance.now();(function go(){var k=Math.min(1,(performance.now()-t0)/500);
s.textContent=Math.round(k*1e6).toLocaleString('vi')+(k===1?' người tham dự buổi lễ ở quảng trường lớn của thủ đô':'');
if(k<1)requestAnimationFrame(go)})()});
on('cv',function(c){setTimeout(function(){var g=c.getContext('2d');g.fillStyle='#c0392b';g.fillRect(0,0,400,200)},300)})}
setInterval(look,200);addEventListener('scroll',look,true);
</script>`;
/** bad: có các slide lỗi biết trước; edit: đổi chữ một slide; css: thêm CSS chung; script: có script tự viết. */
export function bigDeck({ n = 24, bad = true, edit = 0, css = "", script = true, pics = n } = {}) {
  const slide = (i) => `<section class="slide sx-slide">
  <p class="sx-eyebrow">${String(i).padStart(2, "0")} · Chương ${Math.ceil(i / 4)}</p>
  <h2 class="sx-title sx-rise">${i === edit ?
    "Tiêu đề vừa sửa lại cho gọn" : `Câu chuyện thứ ${i} trong một đời người`}</h2>
  ${bad && BAD[i] ? BAD[i] : `<div class="sx-grid-6040 sx-grow"><div class="sx-stack"><p class="sx-text sx-fade">Năm
  ${1890 + i * 3}, nhân vật rời làng quê để tìm một con đường khác. Ghi chép còn lại cho thấy ông đi qua nhiều cảng.</p>
  <p class="sx-small sx-muted">Theo tư liệu lưu trữ, số ${i}</p></div>
  ${i <= pics ? `<img src="${PIC(i)}" alt="Ảnh tư liệu ${i}" style="width:100%;height:420px;object-fit:cover">` : ""}</div>`}
  <p class="sx-source sx-end">Nguồn: kho tư liệu số, trang ${i}</p>
</section>`;
  return `<!doctype html><html lang="vi" data-sx-preset="exec-navy"><head><title>Một đời người</title>
<style>.pulse{animation:p 2s infinite}@keyframes p{50%{opacity:.4}}${css}</style></head><body>
${Array.from({ length: n }, (_, k) => slide(k + 1)).join("\n")}
${script ? SCRIPT : ""}</body></html>`;
}
