import { finishAuth } from "../../../../../server/connectors";
import { randomToken } from "../../../../../server/mcpauth";
import { trOn } from "../../../../../server/i18n-server";
import { timed } from "../../../../../server/servertiming";
import { PAGE_CSS } from "../../../../../shared/pagefont";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
const en = (s: string) => trOn(s, "en");

// Máy chủ đăng nhập của connector chuyển về đây. Trang Synchro gửi header COOP same-origin (WebContainer cần), nên khi cửa sổ đăng nhập đi qua trang của hãng thì
// bị tách khỏi trang đã mở nó: không còn window.opener. Vì vậy báo kết quả qua BroadcastChannel (cùng nguồn, không cần opener), chờ trang chính xác nhận rồi tự đóng.
// Không trang nào xác nhận: thử tự đóng trước (cửa sổ bật lên, trang chính đã đóng hay đã chuyển đi: nạp cả ứng dụng vào cửa sổ nhỏ này là vô ích; kết nối vẫn đã xong).
// Vẫn còn mở sau đó tức là đây là tab thường (đăng nhập ngay trong tab vì trình duyệt chặn cửa sổ bật lên) thì quay về Kho kỹ năng → Connectors.
export const GET = timed(async (req: Request) => {
  const r = await finishAuth(req, new URL(req.url).searchParams).catch((e) => ({ ok: false, id: undefined, message: `Lỗi không mong muốn: ${(e as Error).message}` }));
  const data = { type: "synchro-connector", ok: r.ok, id: r.id ?? null, message: r.message, nonce: randomToken(12) };
  const back = `/?settings=Connectors&connector=${r.ok ? "ok" : "error"}&msg=${encodeURIComponent(r.message)}`;
  const title = r.ok ? "Đã kết nối" : "Chưa kết nối được", hint = "Bạn có thể đóng cửa sổ này.";
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synchro</title>
<style>${PAGE_CSS}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FFFFFF;color:#111111}
div{text-align:center;padding:24px;max-width:360px}b{display:block;font-size:20px;font-weight:492;margin-bottom:6px}
span{color:#6B6B6B}p{margin:10px 0 0;font-size:14px;color:#6B6B6B}
@media(prefers-color-scheme:dark){body{background:#121212;color:#EDEDED}span,p{color:#8F8F8F}}</style></head>
<body><div><b id="t">${title}</b><span id="m">${esc(r.message)}</span><p id="h" hidden>${hint}</p></div>
<script>(function(){var d=${js(data)},acked=false,ch=null;
try{if(JSON.parse(localStorage.getItem("p:uilang")||'""')==="en"){var E=${js({ t: en(title), m: en(r.message), h: en(hint) })};["t","m","h"].forEach(function(k){document.getElementById(k).textContent=E[k]});document.documentElement.lang="en"}}catch(e){}
function done(){if(acked)return;acked=true;setTimeout(function(){window.close();setTimeout(function(){document.getElementById("h").hidden=false},300)},${r.ok ? 400 : 1800})}
try{ch=new BroadcastChannel("synchro-connector");ch.onmessage=function(e){if(e.data&&e.data.type==="synchro-connector-ack"&&e.data.nonce===d.nonce)done()};ch.postMessage(d);setTimeout(function(){if(!acked)ch.postMessage(d)},300)}catch(e){}
try{if(window.opener&&!window.opener.closed){window.opener.postMessage(d,location.origin);done()}}catch(e){}
setTimeout(function(){if(acked)return;window.close();setTimeout(function(){if(!acked)location.replace(${js(back)})},300)},${700})})()</script></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
});
