// Trang tĩnh trong thư mục của phiên Levitate, phục vụ cho khung Xem trước. Trang là mã của người dùng (hay của gói họ
// cài), nên luôn chạy trong nguồn gốc riêng: CSP "sandbox" không có allow-same-origin, không đọc được cookie hay dữ
// liệu của Synchro. Khung như vậy không gửi cookie khi tải CSS, ảnh, script, nên quyền xem nằm trong đường dẫn: một mã
// ký có hạn, chỉ mở đúng thư mục của phiên đó. Tệp bí mật (.env, khóa, cơ sở dữ liệu…) không bao giờ được phục vụ.
import "server-only";
import crypto from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { AuthError, getUser } from "./authstore";
import { downloadFile } from "./codefiles";
import { readAt, type SnapSide } from "./codesnap";
import { trOn } from "./i18n-server";
import { cleanPath, exec, wsAllowed } from "./workspace";
import { deckRuntime, H2I, isDeck } from "../shared/artdoc";
import { canShip, shipMime } from "../shared/shippack";
import { cssUrls, pageHtml, pickerScript } from "../shared/visualedit/page";
import { type SeenPage, walker } from "../shared/visualedit/walk.mjs";
import type { Lang } from "../shared/i18n-core";
import { officeDoc, officeKind } from "../ui/officeview";

const HOURS = 6, ROOT = "/api/ws/site/";
/** Tệp chữ được sửa địa chỉ trước khi trả; lớn hơn mức này thì trả nguyên như tệp thường. */
const TEXT_MAX = 5_000_000, PART = 1_350_000;

// Bản của các lần chỉnh tay (trước và sau) nằm cạnh kho bản chụp lượt, ngoài thư mục dự án.
const KEEP = 40, SHOT_MAX = 600_000;
const SITE_JS = `const fs=require("fs"),path=require("path"),zlib=require("zlib"),os=require("os"),http=require("http");
const root=process.cwd(),W=(${String(walker)})(fs,path,root),[op,arg]=process.argv.slice(1),o=JSON.parse(arg);
const gz=(x)=>zlib.gzipSync(x).toString("base64"),dir=path.join(os.homedir(),".synchro","edits",path.basename(root));
const held=(id)=>JSON.parse(fs.readFileSync(path.join(dir,id+".json"),"utf8"));
const names=(re)=>{try{return fs.readdirSync(dir).filter((f)=>re.test(f)).sort().reverse()}catch{return[]}};
const ids=()=>names(/^\\d+\\.json$/),pics=()=>names(/^\\d+-(before|after)\\.jpg$/);
const save=(name,data)=>{
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const to=path.join(dir,name);
  fs.writeFileSync(to+".tmp",data,{mode:0o600});fs.renameSync(to+".tmp",to);
};
const say=(r)=>process.stdout.write(JSON.stringify(r));
function get(){
  if(o.edit){
    const f=held(o.edit).files;
    for(const c of o.list)for(const p of [c,(c==="."?"":c+"/")+"index.html",c+".html"])if(f[p]){
      const t=f[p][o.side];
      return t===null?{gone:true}:{path:p,size:t.length,gz:gz(t)};
    }
  }
  const r=W.first(o.list);
  if(!r)return{gone:true};
  if(o.text.some((e)=>r.path.toLowerCase().endsWith(e))&&r.size<=${TEXT_MAX})r.gz=gz(fs.readFileSync(r.path));
  else if(r.size<=${PART})r.b64=fs.readFileSync(r.path).toString("base64");
  return r;
}
function mac(){
  const run=(a)=>require("child_process").spawnSync("lsof",a,{encoding:"utf8"}).stdout||"",at=new Map();
  let pid="";
  for(const l of run(["-nP","-iTCP","-sTCP:LISTEN","-Fpn"]).split("\\n")){
    if(l[0]==="p")pid=l.slice(1);
    else if(l[0]==="n")at.set(pid,[...at.get(pid)||[],Number(l.split(":").pop())]);
  }
  if(!at.size)return[];
  const here=[];
  for(const l of run(["-a","-d","cwd","-p",[...at.keys()].join(),"-Fpn"]).split("\\n")){
    if(l[0]==="p")pid=l.slice(1);
    else if(l[0]==="n"&&(l.slice(1)+"/").startsWith(fs.realpathSync(root)+"/"))here.push(...at.get(pid));
  }
  return[...new Set(here)];
}
// Cổng đang nghe trong workspace mà trả về một trang HTML: máy chủ thử của dự án.
function ports(){
  let t="";
  for(const f of ["tcp","tcp6"])try{t+=fs.readFileSync("/proc/net/"+f,"utf8")}catch{}
  const net=[...new Set(t.split("\\n").map((l)=>l.trim().split(/\\s+/))
    .filter((f)=>f[3]==="0A"&&!f[1].startsWith("0B00007F:"))
    .map((f)=>parseInt(f[1].split(":").pop(),16)))].filter((p)=>p>1023&&p!==9222&&p!==9223);
  // Không có /proc (workspace chạy thẳng trên máy Mac): hỏi lsof, chỉ lấy tiến trình đang đứng trong thư mục này.
  const list=(t?net:mac()).slice(0,30);
  return Promise.all(list.map((port)=>new Promise((ok)=>{
    const q=http.get({host:"localhost",port,path:"/",timeout:1500,headers:{accept:"text/html"}},(r)=>{
      r.destroy();ok(/html/.test(r.headers["content-type"]||"")?port:0);
    });
    q.on("error",()=>ok(0));q.on("timeout",()=>{q.destroy();ok(0)});
  }))).then((l)=>({ports:l.filter(Boolean).sort((a,b)=>a-b)}));
}
if(op==="get")say(get());
else if(op==="stamp")say(W.stamp(o.page));
else if(op==="pages")say({gz:gz(JSON.stringify(W.pages()))});
else if(op==="ports")ports().then(say);
else if(op==="edits")say({edits:ids().map((f)=>{
  const id=f.slice(0,-5);
  try{const e=held(id);return{id,n:e.n,page:e.page,paths:Object.keys(e.files)}}catch{return null}
}).filter(Boolean),shots:[...new Set(pics().map((f)=>f.split("-")[0]))]});
else if(op==="shot"){
  save(o.id+"-"+o.side+".jpg",Buffer.from(fs.readFileSync(0,"utf8"),"base64"));
  for(const f of pics().slice(${KEEP * 2}))fs.rmSync(path.join(dir,f),{force:true});
  say({ok:true});
}else if(op==="shots"){
  const pic=(side)=>{try{return fs.readFileSync(path.join(dir,o.id+"-"+side+".jpg")).toString("base64")}catch{return""}};
  say({before:pic("before"),after:pic("after")});
}
else if(op==="keep"){
  save(o.id+".json",JSON.stringify(JSON.parse(fs.readFileSync(0,"utf8"))));
  for(const f of ids().slice(${KEEP}))fs.rmSync(path.join(dir,f),{force:true});
  say({ok:true});
}else say({gz:gz(JSON.stringify(W.sources(o)))});`;

async function run<T>(u: string, d: string, op: string, o: object, stdin?: string): Promise<T> {
  const r = await exec(u, d, { argv: ["node", "-e", SITE_JS, op, JSON.stringify(o)], timeout: 30, stdin });
  try {
    return JSON.parse(r.out) as T;
  } catch {
    throw new AuthError((r.err || r.out || "Không đọc được thư mục của phiên").trim().slice(0, 300), 500);
  }
}
const open = <T>(gz: string) => JSON.parse(gunzipSync(Buffer.from(gz, "base64")).toString("utf8")) as T;

// ---- Mã xem
const sign = (body: string) => crypto.createHmac("sha256", process.env.WS_AGENT_SECRET ?? "")
  .update(`levitate-site:${body}`).digest("base64url").slice(0, 32);
/** Bản cũ của trang: đầu hay cuối một lượt (node), hay một lần chỉnh tay (edit). */
export type SiteAt = { side: SnapSide } & ({ node: string } | { edit: string });
export function siteBase(u: string, d: string, at?: SiteAt | null): string {
  const body = Buffer.from(JSON.stringify([u, d, Date.now() + HOURS * 3_600_000, at ?? 0])).toString("base64url");
  return `${ROOT}${body}.${sign(body)}/`;
}
export function siteAt(v: unknown): SiteAt | null {
  const o = (v ?? {}) as Record<string, unknown>, side = o.side === "after" ? "after" : "before";
  for (const k of ["node", "edit"] as const) {
    const id = String(o[k] ?? "");
    if (/^\d{1,16}$/.test(id)) return k === "node" ? { node: id, side } : { edit: id, side };
  }
  return null;
}
function readToken(t: string): { u: string; d: string; at: SiteAt | null } | null {
  const [body = "", sig = ""] = t.split(".");
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  const [u, d, exp, at] = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as
    [string, string, number, SiteAt | 0];
  const user = exp > Date.now() ? getUser(u) : undefined;
  // Tài khoản bị khóa hay bị rút quyền workspace thì mã cũ hết tác dụng ngay.
  return user && wsAllowed(user) ? { u, d, at: at || null } : null;
}

// ---- Việc của khung Xem trước
export const sitePages = async (u: string, d: string) =>
  open<{ pages: SeenPage[]; dev: { dir: string; cmd: string }[] }>((await run<{ gz: string }>(u, d, "pages", {})).gz);
export const siteStamp = (u: string, d: string, page: unknown) =>
  run<{ stamp: string }>(u, d, "stamp", { page: cleanPath(page) });
export const sitePorts = (u: string, d: string) => run<{ ports: number[] }>(u, d, "ports", {});
export type SiteEdit = { id: string; n: number; page: string; paths: string[] };
/** shots: mã những lượt và lần chỉnh có ảnh trước, sau (trang do máy chủ thử dựng). */
export const siteEdits = (u: string, d: string) => run<{ edits: SiteEdit[]; shots: string[] }>(u, d, "edits", {});
const idOf = (v: unknown) => {
  const id = String(v);
  if (!/^\d{13}$/.test(id)) throw new AuthError("Nội dung không hợp lệ.", 400);
  return id;
};
export async function siteShot(u: string, d: string, b: Record<string, unknown>) {
  const jpeg = typeof b.jpeg === "string" ? b.jpeg : "";
  if (!jpeg || jpeg.length > SHOT_MAX || !/^[\w+/=]+$/.test(jpeg)) throw new AuthError("Nội dung không hợp lệ.", 400);
  return run<{ ok: true }>(u, d, "shot", { id: idOf(b.id), side: b.side === "after" ? "after" : "before" }, jpeg);
}
export const siteShots = (u: string, d: string, id: unknown) =>
  run<{ before: string; after: string }>(u, d, "shots", { id: idOf(id) });
/** Giữ bản trước và sau của một lần chỉnh tay, để xem lại; cùng mã thì ghi đè (lần chỉnh vẫn đang mở). */
export async function siteKeep(u: string, d: string, b: Record<string, unknown>) {
  const files: Record<string, { before: string | null; after: string | null }> = {};
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  for (const [k, v] of Object.entries((b.files ?? {}) as Record<string, Record<string, unknown>>).slice(0, 40))
    files[cleanPath(k)] = { before: text(v?.before), after: text(v?.after) };
  const id = idOf(b.id), body = JSON.stringify({ n: Number(b.n) || 0, page: String(b.page ?? "").slice(0, 500),
    files });
  if (body.length > 2 * TEXT_MAX) throw new AuthError("Nội dung không hợp lệ.", 400);
  return run<{ ok: true }>(u, d, "keep", { id }, body);
}
export async function siteSources(u: string, d: string, page: unknown, needles: unknown) {
  const list = (Array.isArray(needles) ? needles : []).filter((n): n is string => typeof n === "string" && n.length > 2)
    .slice(0, 12).map((n) => n.slice(0, 200));
  const r = await run<{ gz: string }>(u, d, "sources", { page: page ? cleanPath(page) : "", needles: list });
  return open<{ files: { path: string; text: string }[]; more: boolean }>(r.gz);
}

// ---- Trả tệp
const HEAD = {
  // allow-popups-to-escape-sandbox: liên kết ra ngoài mở thành trang bình thường của trang đó.
  "content-security-policy": "sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads"
    + " allow-popups-to-escape-sandbox; frame-ancestors 'self'",
  "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin",
  "cross-origin-embedder-policy": "credentialless", "cache-control": "no-store", "x-content-type-options": "nosniff",
  // Đường dẫn mang mã xem: không để nó theo yêu cầu tới trang khác.
  "referrer-policy": "no-referrer",
};
const none = (text: string, status: number) =>
  new Response(text, { status, headers: { ...HEAD, "content-type": "text/plain; charset=utf-8" } });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
// Script nhập mô-đun bằng địa chỉ gốc ("/js/a.js"): cùng cách tính gốc với CSS và HTML.
const jsUrls = (s: string, root: string) =>
  s.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])\/(?!\/)/g, (_, a: string, q: string) => `${a}${q}${root}`);

/** Địa chỉ gốc "/" của trang trỏ về đâu thì tùy dự án (thư mục của trang, dist, public…): ghi thư mục của trang vào địa
 *  chỉ (~<thư mục>/…), lúc có người xin tệp mới dò từ thư mục đó đi lên. */
const rootOf = (token: string, page: string) =>
  `${ROOT}${token}/~${encodeURIComponent(page.includes("/") ? page.slice(0, page.lastIndexOf("/")) : "")}/`;
function lookFor(segs: string[]): string[] {
  if (!segs[0]?.startsWith("~")) return [segs.join("/")];
  const rest = segs.slice(1).join("/"), out = [];
  for (let d = segs[0].slice(1); ; d = d.slice(0, Math.max(0, d.lastIndexOf("/")))) {
    const top = d ? `${d}/` : "";
    out.push(top + rest, `${top}public/${rest}`);
    if (!d) return out;
  }
}

type Got = { gone?: true; path: string; real?: string; size: number; gz?: string; b64?: string };
const TEXTS = [".html", ".htm", ".svg", ".css", ".js", ".mjs"];
/** Tệp như lúc đầu hay cuối một lượt. */
async function old(u: string, d: string, list: string[], at: { node: string; side: SnapSide }): Promise<Got> {
  for (const c of list) for (const p of [c, `${c ? `${c}/` : ""}index.html`, `${c}.html`]) {
    if (!p) continue;
    const f = await readAt(u, d.slice(1), at.node, p, at.side, { base64: true });
    if ("gone" in f) continue;
    if ("binary" in f) return { path: p, size: f.size, b64: f.base64 };
    return { path: p, size: f.size, ...(TEXTS.some((e) => p.toLowerCase().endsWith(e))
      ? { gz: gzipSync(f.content).toString("base64") } : { b64: Buffer.from(f.content).toString("base64") }) };
  }
  return { gone: true, path: "", size: 0 };
}

/** ch: mã kênh của khung, chỉ có ở trang mà khung Xem trước mở. origin: địa chỉ ngoài của Synchro. */
export async function siteFile(pathname: string, ch: string, lang: Lang, origin: string): Promise<Response> {
  let segs: string[];
  try {
    segs = pathname.slice(ROOT.length).split("/").map(decodeURIComponent);
  } catch {
    return none("Địa chỉ không hợp lệ.", 400);
  }
  const token = segs[0], rel = segs.slice(1).join("/");
  const at = readToken(token);
  if (!at) return none("Liên kết xem trước đã hết hạn. Tải lại khung Xem trước.", 403);
  const list = lookFor(segs.slice(1)).map((p) => p.replace(/\/+$/, "")).filter((p) => !p || canShip(p));
  if (!list.length) return none("Không có tệp này.", 404);
  const got = at.at && "node" in at.at ? await old(at.u, at.d, list, at.at)
    : await run<Got>(at.u, at.d, "get", { list: list.map((p) => p || "."), ...(at.at ?? {}), text: TEXTS });
  // Liên kết trong dự án cũng đặt được tên lành cho tệp khóa (cau-hinh.json trỏ vào .env): xét cả tệp thật.
  if (got.gone || !canShip(got.path) || !canShip(got.real ?? got.path)) return none("Không có tệp này.", 404);
  const mime = shipMime(got.path), root = rootOf(token, got.path);
  // Địa chỉ gốc hay địa chỉ thư mục: chuyển về địa chỉ thật để đường dẫn tương đối trong tệp đúng chỗ.
  if (got.path !== rel) return new Response(null, { status: 302, headers: { ...HEAD,
    location: `${ROOT}${token}/${got.path.split("/").map(encodeURIComponent).join("/")}${ch ? `?sx=${ch}&l=${lang}`
      : ""}` } });
  const kind = ch ? officeKind(got.path) : null;
  // PDF và tệp Office: trình duyệt không mở được trong khung cô lập, nên dựng bằng trình xem của Synchro.
  if (kind) return new Response(officeDoc(kind, got.path.slice(got.path.lastIndexOf("/") + 1), origin, ch,
    (s) => trOn(s, lang), lang === "en" ? "en-GB" : "vi-VN"),
  { headers: { ...HEAD, "content-type": "text/html; charset=utf-8" } });
  const type = /^text\/|javascript|json|xml/.test(mime) ? `${mime}; charset=utf-8` : mime;
  if (got.gz === undefined) {
    if (ch && mime.startsWith("image/")) return pic(got.path);
    if (got.b64 !== undefined) return new Response(Buffer.from(got.b64, "base64"),
      { headers: { ...HEAD, "content-type": type } });
    const f = await downloadFile(at.u, at.d, got.path);
    return new Response(f.body, { headers: { ...HEAD, "content-type": type, "content-length": String(f.size) } });
  }
  const src = gunzipSync(Buffer.from(got.gz, "base64")).toString("utf8");
  const send = (body: string, t = type) => new Response(body, { headers: { ...HEAD, "content-type": t } });
  if (mime === "text/css") return send(cssUrls(src, root));
  if (mime === "text/javascript") return send(jsUrls(src, root));
  const boot = ch ? `${pickerScript(ch, src, `/vendor/${H2I[0]}`)}${mime === "text/html" && isDeck({ type: "html", content: src })
    // Bộ slide: hiện từng trang và báo số trang, như artifact slide.
    ? `<script>window.__sxCh=${JSON.stringify(ch)}</script>${deckRuntime(null)}` : ""}` : "";
  if (mime === "image/svg+xml") {
    // Mở riêng một tệp SVG: đặt vào trang trống để chọn và sửa được như HTML. Trang khác nhúng nó thì trả nguyên.
    return ch ? send(`<!doctype html><html><head>${boot}<style>body{margin:0;min-height:100vh;display:grid;`
      + `place-items:center}svg{max-width:100%;height:auto}</style></head><body>${
        pageHtml(src.replace(/^\ufeff?\s*<\?xml[^>]*\?>/, (m) => " ".repeat(m.length)), { root, path: got.path })}`
      + "</body></html>", "text/html; charset=utf-8") : send(src);
  }
  return mime === "text/html" ? send(pageHtml(src, { head: boot, root, path: got.path })) : send(src);
}
/** Trang chỉ có một ảnh, để xem được ở mọi cỡ khung. */
function pic(path: string): Response {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return new Response(`<!doctype html><meta charset="utf-8"><title>${esc(name)}</title><style>body{margin:0;min-height:`
    + "100vh;display:grid;place-items:center;"
    + "background:repeating-conic-gradient(#8881 0 25%,#0000 0 50%) 0 0/16px 16px}"
    + `img{max-width:100%;max-height:100vh}</style><img src="${esc(encodeURIComponent(name))}" alt="">`,
  { headers: { ...HEAD, "content-type": "text/html; charset=utf-8" } });
}
