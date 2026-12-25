// Script kiểm hiển thị chạy trong container (Chromium của image workspace) cho check_artifact và các bước tự soát: dựng
// trang đúng như khung xem trước, đi từng slide / từng cỡ màn hình, đo lỗi, chụp ảnh. server/rendercache.ts gửi nó đi,
// nhớ kết quả và ghép ảnh. Tệp chỉ có chữ, không phụ thuộc cơ sở dữ liệu: bài thử chạy đúng mã này trong Chrome thật.
import "server-only";
import { DESIGN_FACTS, DESIGN_PROBE } from "./artprobe";
import { TOKEN_PROBE } from "../shared/designextract";
import { TYPE_JS } from "../shared/deckfit";

// Chờ trang yên rồi mới đo. Trước đây mỗi slide chờ cứng 650 ms (24 slide là 16 giây), dù phần lớn slide đã đứng yên
// sau hai khung hình. Ở đây ghi lại mọi hẹn giờ của trang từ đầu: slide xong khi hẹn giờ một lần tới hạn trong cap ms
// đã chạy hết, mỗi hẹn giờ lặp đã chạy ít nhất một lần từ lúc hiện slide, và không còn khung hình nào trang đang xin
// (số đếm, chữ chạy). Slide có canvas, video, nền shader, biểu đồ vẽ dần: không nhìn được từ ngoài nên chờ đủ cap như
// cũ. Ảnh và phông của slide chưa xong thì chờ thêm tối đa 1,5 giây, để không báo nhầm lỗi vì đo lúc chưa tải.
const CALM = String.raw`(function(){
var T=new Map(),I=new Map(),R=new Set(),W=window,now=function(){return performance.now()};
var st=W.setTimeout.bind(W),ct=W.clearTimeout.bind(W),si=W.setInterval.bind(W),ci=W.clearInterval.bind(W);
var ra=W.requestAnimationFrame.bind(W),ca=W.cancelAnimationFrame.bind(W);
var call=function(f,a){return typeof f==="function"?f.apply(W,a):(0,eval)(String(f))};
W.setTimeout=function(f,ms){var a=[].slice.call(arguments,2),id=st(function(){T.delete(id);call(f,a)},ms);
T.set(id,now()+Math.max(0,+ms||0));return id};
W.setInterval=function(f,ms){var a=[].slice.call(arguments,2),o={ms:Math.max(0,+ms||0),last:-1};
var id=si(function(){o.last=now();call(f,a)},ms);I.set(id,o);return id};
W.clearTimeout=W.clearInterval=function(id){T.delete(id);I.delete(id);ct(id);ci(id)};
W.requestAnimationFrame=function(f){var id=ra(function(t){R.delete(id);f(t)});R.add(id);return id};
W.cancelAnimationFrame=function(id){R.delete(id);ca(id)};
var sleep=function(ms){return new Promise(function(r){st(r,Math.max(0,ms))})};
var upTo=function(p,ms){return Promise.race([p,sleep(ms)])};
var frames=function(){return upTo(new Promise(function(r){ra(function(){ra(r)})}),400)};
// Tới trạng thái cuối của mọi hiệu ứng CSS; hiệu ứng lặp mãi không có điểm cuối thì dừng lại.
var settle=function(){document.getAnimations().forEach(function(a){try{a.finish()}catch(e){try{a.pause()}catch(x){}}})};
var HEAVY="canvas,video,iframe,[data-sx-shader],[data-sx-chart]";
W.__sxCalm=async function(cap,root){
var el=root||(W.__sxCur&&W.__sxCur())||document.body,t0=now(),end=t0+cap;
for(;;){settle();await frames();
if(document.fonts&&document.fonts.status==="loading"){await upTo(document.fonts.ready,1500);end=Math.max(end,now()+150);continue}
if(now()>=end)break;
if(el.querySelector(HEAVY)){await sleep(end-now());continue}
var next=0,add=function(at){if(at<=end&&(!next||at<next))next=at};
T.forEach(add);I.forEach(function(o){if(o.last<t0)add(t0+o.ms)});
if(!next&&!R.size)break;
await sleep(Math.min(end,next||now()+30)-now()+1)}
var pics=[].filter.call(el.querySelectorAll("img"),function(i){return !i.complete});
if(pics.length)await upTo(Promise.all(pics.map(function(i){return i.decode().catch(function(){})})),1500);
settle();await frames()};
// Sau sự kiện load: phông của bộ CSS (thẻ link nạp thêm sau load), phông đã khai báo và ảnh. Trả tên thứ chưa tải xong.
W.__sxReady=async function(ms){
var end=now()+ms,links=function(){return [].filter.call(document.querySelectorAll("link[data-sx-font]"),
function(l){return !l.sheet})};
var imgs=function(){return [].filter.call(document.images,function(i){return !i.complete&&i.loading!=="lazy"})};
while(now()<end&&(links().length||imgs().length))await sleep(25);
if(document.fonts)await upTo(document.fonts.ready,Math.max(1,end-now()));
var out=links().map(function(l){return l.href});
if(document.fonts&&document.fonts.status==="loading")document.fonts.forEach(function(f){
if(f.status==="loading")out.push(f.family)});
return out.concat(imgs().map(function(i){return (i.getAttribute("src")||"").slice(0,120)}))};
})();`;

// Cầu nối thay thế ở máy kiểm tra: không có khung cha, window.synchro / storage trả về rỗng để artifact vẫn dựng được.
export const CHECK_BRIDGE = `<script>${CALM}
(function(){var none=function(){return Promise.resolve(null)};var storage={get:none,set:none,"delete":none,list:function(){return Promise.resolve([])},onChange:function(){return function(){}}};
var api={complete:function(){return Promise.resolve("")},storage:storage};window.synchro=api;window.claude=api;try{window.storage=storage}catch(e){}})();</script>`;

// Đo lỗi hiển thị trong một vùng (slide đang hiện, hoặc cả trang). Chạy trong Chromium.
export const PROBE = String.raw`(root, deck) => {
  // Đo ở trạng thái cuối: chữ đang hiện dần (stagger chưa tới lượt) không phải lỗi tương phản, và vẫn phải đo chồng
  // lấn. Lặp vô hạn thì về trạng thái gốc.
  for (const a of document.getAnimations()) { try { a.finish(); } catch { a.cancel(); } }
  const out = [], seen = new Set();
  const add = (kind, detail) => { const k = kind + detail; if (!seen.has(k) && out.length < 30) { seen.add(k);
    out.push({ kind, detail }); } };
  const vis = (el) => { const cs = getComputedStyle(el); return cs.display !== "none" && cs.visibility !== "hidden" &&
    +cs.opacity > 0.05; };
  const say = (el) => (el.innerText || el.textContent || el.getAttribute("alt") || el.tagName).replace(/\s+/g,
    " ").trim().slice(0, 60);
  const R = root.getBoundingClientRect();
  const clipped = (el, r) => { for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
    const cs = getComputedStyle(p); if (/(hidden|clip)/.test(cs.overflowX + cs.overflowY) && p !== root) {
      const b = p.getBoundingClientRect(); if (r.bottom <= b.top + 1 || r.top >= b.bottom - 1 ||
        r.right <= b.left + 1 || r.left >= b.right - 1) return true; } } return false; };
  // Khối chữ: mỗi nút chữ một hộp (theo từng dòng).
  const boxes = [];
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t; (t = tw.nextNode());) {
    const el = t.parentElement; if (!t.nodeValue.trim() || !el || !vis(el) ||
      el.closest("script,style,noscript,[aria-hidden=true]")) continue;
    const rg = document.createRange(); rg.selectNodeContents(t);
    for (const r of rg.getClientRects()) if (r.width > 2 && r.height > 2) boxes.push({ el, r });
    if (boxes.length > 600) break;
  }
  // Chữ đè chữ: hai dòng chữ của hai phần tử khác nhau chồng lên nhau quá 25% dòng nhỏ hơn.
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]; if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom,
      b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 4 && h > 4 && w * h > 0.25 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) add("chữ đè chữ",
      "“" + say(a.el) + "” chồng lên “" + say(b.el) + "”");
  }
  // Khung của một slide là cửa sổ 1280×720: slide cao theo nội dung (min-height:100vh rồi dài ra 869px, H1 T8) vẫn có
  // scrollHeight = clientHeight
  // và mọi chữ vẫn nằm trong hộp của slide, nhưng người xem chỉ thấy 720px đầu. Đo theo khung đó, không theo hộp của
  // slide.
  const F = { left: R.left, top: R.top, right: Math.min(R.right, R.left + innerWidth), bottom: Math.min(R.bottom,
    R.top + innerHeight) };
  // Chữ / ảnh ra ngoài vùng (slide hoặc chiều ngang màn hình): bị cắt hoặc phải cuộn ngang.
  const W = deck ? F : { left: 0, right: innerWidth, top: -1e9, bottom: 1e9 };
  // Slide cao hơn khung: phần dưới báo một lần ở mục "phần tử tràn khỏi slide" bên dưới, không liệt kê từng dòng chữ.
  const tallSlide = deck && R.height > innerHeight + 4;
  for (const { el, r } of boxes) if (r.right > W.right + 3 || r.left < W.left - 3 || (deck && !tallSlide &&
    (r.bottom > W.bottom + 3 || r.top < W.top - 3))) { if (!clipped(el, r)) add(deck ?
      "chữ tràn ra ngoài slide" : "chữ tràn ra ngoài màn hình", "“" + say(el) + "”"); }
  // Khung cắt mất chữ (overflow hidden mà nội dung dài hơn), trừ cắt có chủ ý bằng dấu … hay line-clamp.
  for (const el of root.querySelectorAll("*")) {
    if (!vis(el)) continue; const cs = getComputedStyle(el);
    if (!/(hidden|clip)/.test(cs.overflowX + cs.overflowY) || cs.textOverflow === "ellipsis" ||
      cs.webkitLineClamp !== "none" && cs.webkitLineClamp) continue;
    if ((el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4) && el.innerText &&
      el.innerText.trim() && el.clientHeight > 0) add("chữ bị khung cắt mất", "“" + say(el) + "”");
  }
  for (const img of root.querySelectorAll("img")) if (vis(img) && img.complete &&
    !img.naturalWidth) add("ảnh không tải được", (img.getAttribute("src") || "").slice(0,
      120) + " (khung artifact chỉ hiện ảnh nhúng sẵn hoặc ảnh từ URL https công khai)");
  // Slide, poster, ảnh chia sẻ của bộ thiết kế là hình co theo khung: đo ở cỡ thật (rộng 1280, 1080, 1200), ở khung
  // điện thoại chữ co theo là đúng.
  for (const { el, r } of boxes) {
    const fs = parseFloat(getComputedStyle(el).fontSize), art = el.closest(".sx-poster,.sx-og,.sx-slide");
    if (art) { const full = art.matches(".sx-poster") ? 1080 : art.matches(".sx-og") ? 1200 : 1280,
      px = fs * full / art.getBoundingClientRect().width; if (px < 12 * (full === 1080 ? 4 / 3 : 1) &&
        r.width > 8) add("chữ quá nhỏ", Math.round(px) + "px ở cỡ thật rộng " + full + ": “" + say(el) + "”");
          continue; }
    if (fs < (deck ? 12 : 10) && r.width > 8) add("chữ quá nhỏ", Math.round(fs) + "px: “" + say(el) + "”");
  }
  // Slide tràn nội dung: so chiều cao / rộng thật của slide với khung (scrollHeight vs clientHeight). Bắt được cả khi
  // khung slide cắt mất (overflow hidden)
  // mà vẫn còn phần tử thò ra — khó thấy bằng mắt trên ảnh chụp. Trả về các phần tử ngoài cùng tràn ra để model biết
  // chỗ nào phải thu gọn hoặc chia slide.
  // Một hệ tọa độ: slide thu nhỏ bằng transform (khung 1920×1080 co về 1280×720) có scrollHeight theo cỡ chưa co, nhân
  // với tỉ lệ co để so với khung.
  const sx = root.offsetWidth ? R.width / root.offsetWidth : 1, sy = root.offsetHeight ?
    R.height / root.offsetHeight : 1;
  const tallH = Math.max(root.scrollHeight * sy, R.height), tallW = Math.max(root.scrollWidth * sx, R.width);
  if (deck && (root.scrollHeight > root.clientHeight + 4 || root.scrollWidth > root.clientWidth + 4 ||
    R.height > innerHeight + 4 || R.width > innerWidth + 4)) {
    const over = [];
    for (const el of root.querySelectorAll("*")) {
      if (!vis(el) || el.closest("script,style,noscript,[aria-hidden=true]")) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4 && (r.bottom > F.bottom + 2 || r.right > F.right + 2 || r.top < F.top - 2 ||
        r.left < F.left - 2) && !clipped(el, r)) over.push({ el, r });
    }
    const outer = over.filter(({ el }) => !over.some((o) => o.el !== el && o.el.contains(el)));
    const frameH = Math.round(Math.min(root.clientHeight * sy, innerHeight)),
      frameW = Math.round(Math.min(root.clientWidth * sx, innerWidth));
    const extent = "slide " + Math.round(tallH) + "×" + Math.round(tallW) + "px > khung " + frameH + "×" + frameW + "px";
    // Không thấy phần tử nào thò ra mà slide tự cắt (overflow hidden / clip): phần cuộn thừa chỉ là hình trang trí
    // (aria-hidden) hay phần đã bị cắt có chủ ý,
    // người xem không mất gì (review W10: hình tròn trang trí thò mép phải từng bị báo "slide tràn nội dung" ở mọi
    // slide).
    const rcs = getComputedStyle(root);
    if (outer.length) for (const { el } of outer.slice(0, 6)) add("phần tử tràn khỏi slide",
      "“" + say(el) + "” (" + extent + ")");
    else if (!/(hidden|clip)/.test(rcs.overflowX + rcs.overflowY)) add("slide tràn nội dung",
      "nội dung vượt khung (" + extent + "); thu gọn chữ hoặc chia slide");
  }
  if (deck && !boxes.length && !root.querySelector("img,svg,canvas,video")) add("slide trống", "không có chữ hay hình");
  if (!deck && document.documentElement.scrollWidth > innerWidth + 2) add("trang tràn ngang",
    "rộng " + document.documentElement.scrollWidth + "px trên màn " + innerWidth + "px");
  (${DESIGN_PROBE})(root, deck, boxes, add, say);
  return out;
}`;

// Số đo khung của một slide (chạy trong Chromium): cao / rộng thật so với cửa sổ 1280×720, kể cả khi slide tự dài ra
// theo nội dung (H1 T8).
// Một hệ tọa độ (review W10): hộp đã co theo transform (getBoundingClientRect) và scrollHeight / scrollWidth chưa co
// nhân với tỉ lệ co, không lấy
// max của hai cỡ khác hệ (khung 1920×1080 co về 1280×720 từng bị báo "TRÀN 1080px" ở mọi slide). Slide tự cắt
// (overflow hidden / clip, vd. hình
// trang trí thò ra mép) thì người xem chỉ thấy đúng hộp của slide: lấy hộp, không lấy phần cuộn bị cắt.
export const FIT = String.raw`(el) => {
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
  const sx = el.offsetWidth ? r.width / el.offsetWidth : 1, sy = el.offsetHeight ? r.height / el.offsetHeight : 1;
  const clipX = /hidden|clip/.test(cs.overflowX), clipY = /hidden|clip/.test(cs.overflowY);
  const over = !!(el.matches("[data-sx-fitover]") || el.querySelector("[data-sx-fitover]"));
  const h = Math.round(clipY ? r.height : Math.max(r.height, el.scrollHeight * sy));
  const w = Math.round(clipX ? r.width : Math.max(r.width, el.scrollWidth * sx));
  return { h, w, vh: innerHeight, vw: innerWidth, over };
}`;

// Cách đo mỗi lần chạy. only: chỉ các slide này (rendercache.ts đã có kết quả của slide khác). known: dấu của slide đã
// đo
// lần trước, cho bộ slide có script riêng: script có thể làm slide không sửa cũng đổi theo, nên vẫn mở slide đó, so
// dấu,
// giống thì khỏi đo và chụp lại. react: trang tự dịch mã và tải thư viện sau sự kiện load, giữ cách chờ mạng yên.
// loadMs: trần cho phần tải trang. gl: trang có WebGL. pics: ảnh của trang nằm ở tệp riêng cạnh page.html; trong trang,
// chỗ của mỗi ảnh là PIC_AT + tên tệp.
export type CheckCfg = {
  deck: boolean; only: number[] | null; known: Record<number, string>; react: boolean; loadMs: number; gl: boolean;
  pics: { name: string; mime: string }[];
};
export const PIC_AT = "blob:synchro/";
export type CheckIssue = { where: string; kind: string; detail: string };
/** Một khung đã chụp: at, len là vị trí ảnh JPEG trong outputs/shots.bin (một tệp, vì số tệp mỗi lần chạy có trần). */
export type CheckShot = {
  slide: number; label: string; at: number; len: number; issues: CheckIssue[]; errors: string[];
  fit?: Record<string, unknown> | null; mark?: string; same?: boolean;
};
export type CheckReport = {
  slides: number; views: string[]; errors: string[]; missing: string[]; shots: CheckShot[];
  extra: { at: number; len: number }[]; design: unknown; timing: Record<string, number>;
};

export const CHECK_JS = String.raw`const fs = require("fs"), puppeteer = require("puppeteer-core");
const cfg = JSON.parse(fs.readFileSync("check.json", "utf8")), source = fs.readFileSync("page.html", "utf8");
const PROBE = ${PROBE};
const FIT = ${FIT};
const TYPE = ${TYPE_JS};
const FACTS = ${DESIGN_FACTS};
const TOKEN = ${TOKEN_PROBE};
// Dấu của slide sau khi trang đứng yên. Ảnh nhúng thay bằng độ dài (băm vài MB chữ ở luồng chính chậm hơn cả chụp lại),
// ảnh ở tệp riêng thay bằng tên tệp (địa chỉ blob mỗi lần chạy một khác).
const MARK = (el) => {
  const s = el.outerHTML.replace(/data:[^"')\s]{200,}/g, (m) => "data:" + m.length)
    .replace(/blob:[^"')\s&]+/g, (m) => (window.__sxPics || {})[m] || "blob:");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return s.length + ":" + (h >>> 0).toString(36);
};
(async () => {
  const timing = { launch: 0, load: 0, measure: 0, shots: 0 };
  const timed = async (k, f) => { const t = Date.now(); try { return await f(); } finally {
    timing[k] += Date.now() - t; } };
  const px = process.env.HTTPS_PROXY ? new URL(process.env.HTTPS_PROXY) : null;
  const browser = await timed("launch", () => puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "/usr/bin/chromium", headless: true,
    // Các cờ này bật cho đúng trang cần: chúng đưa cả việc vẽ trang thường qua đồ họa phần mềm, chậm hơn nhiều.
    // Trang có nền shader / cảnh 3D: Chromium không còn tự rơi về WebGL phần mềm (từ khoảng bản 137), phải bật
    // SwiftShader thì mới đo, chụp được canvas WebGL.
    // Chỉ cho trang của chính người dùng, chạy trong container sandbox.
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none", "--hide-scrollbars", ...(cfg.gl ?
      ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : []), ...(px ?
        ["--proxy-server=" + px.protocol + "//" + px.host] : [])] }));
  const report = { slides: 0, views: [], errors: [], missing: [], shots: [], extra: [], design: null, timing };
  const bin = [];
  let size = 0;
  const put = (b) => { const at = size; bin.push(b); size += b.length; return { at, len: b.length }; };
  // Số đo thiết kế của khung đầu (designcritic.ts): phông đã tải, hình chủ đạo, phần có nội dung, token đo được.
  const facts = (page, pick) => timed("measure", async () => {
    const one = async (src) => page.evaluate((s, p) => {
      const el = p ? (window.__sxCur && window.__sxCur()) : document.body;
      return el ? (0, eval)("(" + s + ")")(el) : null;
    }, src, pick).catch((e) => {
      report.errors.push("Không đo được số đo thiết kế: " + String(e).slice(0, 160));
      return null;
    });
    report.design = { facts: await one(FACTS.toString()), probe: await one(TOKEN.toString()) };
  });
  const calm = (page, ms) => page.evaluate((n) => window.__sxCalm(n), ms);
  // Đưa ảnh vào trang bằng địa chỉ blob trỏ thẳng tới tệp. Nhúng base64 vào HTML thì luồng chính phải đọc và giải mã cả
  // chục MB chữ: đó là phần chậm nhất của lần kiểm (đo với 24 ảnh: tải trang 9 giây, bỏ ảnh ra còn 0,3 giây).
  const fill = async (page) => {
    if (!cfg.pics.length) return source;
    await page.evaluate(() => { document.body.innerHTML = "<input type=file multiple>"; });
    const input = await page.$("input");
    await input.uploadFile(...cfg.pics.map((p) => p.name));
    const urls = await page.evaluate((pics) => {
      window.__sxPics = {};
      return [...document.querySelector("input").files].map((f, i) => {
        const u = URL.createObjectURL(f.slice(0, f.size, pics[i].mime));
        window.__sxPics[u] = pics[i].name;
        return u;
      });
    }, cfg.pics);
    const at = new Map(cfg.pics.map((p, i) => [p.name, urls[i]]));
    return source.replace(/blob:synchro\/([\w.-]+)/g, (m, n) => at.get(n) || m);
  };
  const open = async (w, h, mobile) => {
    const page = await timed("launch", () => browser.newPage());
    return timed("load", () => load(page, w, h, mobile));
  };
  const load = async (page, w, h, mobile) => {
    if (px && px.username) await page.authenticate({ username: decodeURIComponent(px.username),
      password: decodeURIComponent(px.password) });
    page.on("pageerror", (e) => report.errors.push(String(e.message || e).slice(0, 300)));
    page.on("console", (m) => { if (m.type() === "error") report.errors.push(m.text().slice(0, 300)); });
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: !!mobile, hasTouch: !!mobile });
    // Tệp ngoài còn đang tải: hết giờ chờ thì nói đúng tên tệp nào chưa về.
    const wait = new Set(), lose = (x) => { if (!report.missing.includes(x)) report.missing.push(x); };
    page.on("request", (q) => { if (/^https?:/.test(q.url())) wait.add(q.url()); });
    for (const n of ["requestfinished", "requestfailed"]) page.on(n, (q) => wait.delete(q.url()));
    const slow = () => (wait.size ? [...wait].slice(0, 6).forEach(lose) : lose("trang chưa dựng xong khi hết giờ chờ"));
    const html = await fill(page);
    if (cfg.react) {
      await page.setContent(html, { waitUntil: "networkidle0", timeout: 45000 }).catch(slow);
      await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
      await new Promise((r) => setTimeout(r, 700));
      return page;
    }
    const end = Date.now() + cfg.loadMs, left = () => Math.max(300, end - Date.now());
    await page.setContent(html, { waitUntil: "load", timeout: cfg.loadMs }).catch(slow);
    (await page.evaluate((ms) => window.__sxReady(ms), left()).catch((e) => { slow(e); return []; })).forEach(lose);
    // Thư viện trang tự nạp thêm bằng thẻ script (biểu đồ, nền 3D): sự kiện load không chờ chúng.
    await page.waitForNetworkIdle({ idleTime: 150, timeout: left() }).catch(slow);
    await calm(page, 700);
    return page;
  };
  // puppeteer-core 23 trả Uint8Array: đổi sang Buffer.
  const snap = (page, full) => timed("shots", async () => put(Buffer.from(await page.screenshot({ type: "jpeg",
    quality: 80, fullPage: !!full }))));
  if (cfg.deck) {
    const page = await open(1280, 720);
    const n = await page.evaluate(() => (window.__sxAll ? window.__sxAll().length : 0));
    report.slides = n;
    const only = cfg.only ? cfg.only.map((k) => k - 1) : [...Array(Math.min(n, 30)).keys()];
    for (const i of only) {
      if (i < 0 || i >= n) continue;
      const seen = report.errors.length, where = "Slide " + (i + 1);
      const m = await timed("measure", async () => {
        await page.evaluate((k) => window.__sxGo(k), i);
        const markOf = () => page.evaluate((src) => { const el = window.__sxCur && window.__sxCur(); return el ? (0,
          eval)("(" + src + ")")(el) : ""; }, MARK.toString());
        // Slide đã đo lần trước: vừa mở ra đã giống trạng thái cuối của lần đó thì không phải chờ script chạy hết.
        const known = cfg.known[i + 1];
        if (known) await calm(page, 0);
        let mark = known ? await markOf() : "";
        if (!known || mark !== known) { await calm(page, 650); mark = await markOf(); }
        if (known && mark === known) return { mark, same: true };
        // Lỗi hiển thị, số đo khung (FIT) và cỡ chữ sau bộ tự co (TYPE), cùng một lần gọi vào trang.
        const r = await page.evaluate((probe, fit, type) => {
          const el = window.__sxCur && window.__sxCur(), f = (s) => (0, eval)("(" + s + ")");
          if (!el) return { found: [], fit: null };
          const found = f(probe)(el, true);
          let box = null, bad = "";
          try { box = f(fit)(el); } catch (e) { bad = "fit probe: " + e; }
          // Không đo được cỡ chữ: mục thứ bậc bỏ qua slide này (weakType cần cả tiêu đề lẫn chữ thân), số đo khung vẫn
          // ghi.
          try { if (box) Object.assign(box, f(type)(el)); } catch (e) { bad = "type probe: " + e; }
          return { found, fit: box, bad };
        }, PROBE.toString(), FIT.toString(), TYPE.toString());
        if (r.bad) console.error(where, r.bad.slice(0, 200));
        return { mark, issues: r.found.map((f) => ({ where, ...f })), fit: r.fit && { slide: i + 1, ...r.fit } };
      });
      if (m.same) { report.shots.push({ slide: i + 1, label: where, at: 0, len: 0, issues: [], errors: [], ...m });
        continue; }
      if (i === 0) await facts(page, true);
      const pos = await snap(page);
      report.shots.push({ slide: i + 1, label: where, ...pos, ...m, errors: report.errors.splice(seen) });
    }
    report.views.push("1280×720");
  } else {
    for (const v of [{ w: 1366, h: 768, name: "Máy tính 1366×768" }, { w: 390, h: 844, name: "Điện thoại 390×844",
      m: true }]) {
      const page = await open(v.w, v.h, v.m);
      const found = await timed("measure", () => page.evaluate((src) => (0, eval)("(" + src + ")")(document.body,
        false), PROBE.toString()));
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      if (!v.m) {
        await facts(page, false);
        report.extra.push(await snap(page));
        if (tall > v.h * 1.2) {
          await page.evaluate((y) => scrollTo(0, y), v.h);
          await calm(page, 400);
          report.extra.push(await snap(page));
          await page.evaluate(() => scrollTo(0, 0));
        }
      }
      if (tall > v.h * 3) await page.setViewport({ width: v.w, height: Math.min(tall, v.h * 3) });
      const pos = await snap(page, tall <= v.h * 3), label = v.name + (tall > v.h * 3 ? " (3 màn đầu)" : "");
      report.shots.push({ slide: 0, label, ...pos, issues: found.map((f) => ({ where: v.name, ...f })), errors: [] });
      report.views.push(v.name);
      await page.close();
    }
  }
  fs.mkdirSync("outputs", { recursive: true });
  fs.writeFileSync("outputs/shots.bin", Buffer.concat(bin));
  fs.writeFileSync("outputs/report.json", JSON.stringify(report));
  await browser.close();
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;
