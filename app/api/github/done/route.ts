import { timed } from "../../../../server/servertiming";
import { trOn } from "../../../../server/i18n-server";
import { PAGE_CSS } from "../../../../shared/pagefont";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trang đích của cửa sổ kết nối GitHub: báo kết quả cho tab Synchro (qua localStorage) rồi tự đóng.
// app=1: lượt bắt đầu từ ứng dụng máy tính, trang đang mở ở trình duyệt của máy. App tự biết kết quả
// (server/ghlink.ts) nên trang chỉ mời quay lại app, không chuyển sang trang chủ Synchro trên trình duyệt.
export const GET = timed(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const error = sp.get("error") ?? "", app = sp.get("app") === "1";
  const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const data = js({ at: Date.now(), error, app });
  const said = app ? "Đã kết nối GitHub. Quay lại ứng dụng Synchro để tiếp tục, bạn có thể đóng trang này."
    : "Đã kết nối GitHub. Bạn có thể đóng cửa sổ này.";
  // Ngôn ngữ giao diện nằm ở trình duyệt (localStorage): gửi cả hai bản, trang tự chọn như trang đăng nhập connector.
  const text = (lang: "vi" | "en") => (error ? `${trOn("Không kết nối được GitHub:", lang)} ${trOn(error, lang)}`
    : trOn(said, lang));
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GitHub</title>
<style>${PAGE_CSS}body{display:grid;place-items:center;height:100vh;margin:0;background:#FFFFFF;color:#111111}
@media(prefers-color-scheme:dark){body{background:#121212;color:#EDEDED}}
p{max-width:420px;padding:0 24px;text-align:center}a{color:inherit}</style></head>
<body><p id="m"></p><script>
const d=${data};
// Lượt của app không báo cho tab Synchro nào ở trình duyệt này: tab đó có thể đang chờ lượt kết nối của chính nó.
if(!d.app)try{localStorage.setItem("synchro:gh",JSON.stringify(d))}catch(e){console.warn("synchro:gh",e)}
var t=${js({ vi: text("vi"), en: text("en") })},l="vi";
try{if(JSON.parse(localStorage.getItem("p:uilang")||'""')==="en"){l="en";
  document.documentElement.lang=l}}catch(e){console.warn("p:uilang",e)}
document.getElementById("m").textContent=t[l];
if(!d.error&&!d.app)setTimeout(()=>{window.close();setTimeout(()=>{location.href="/"},300)},600);
</script><noscript>Đã xử lý. <a href="/">Quay lại Synchro</a></noscript></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
});
