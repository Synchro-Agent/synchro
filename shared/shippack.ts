// Đưa một sản phẩm lên web, phần thuần: chọn được gì trong dự án, tệp nào được phép công khai, chữa đường dẫn cho khung
// cô lập, đoạn mã nhỏ chèn vào trang, tìm tệp từ đường dẫn người xem gõ. Máy chủ (server/codeship.ts) và máy Mac
// (desktop/src/ship/pack.ts) dùng chung; không đọc đĩa, không gọi mạng.
import type { ShipLook, ShipProject } from "./shipwalk.cjs";

export const SHIP_LIMITS = { bytes: 8 * 1048576, files: 300, file: 3 * 1048576, user: 60 * 1048576 };
/** Đứng thay cho địa chỉ gốc của trang trong tệp đã lưu; máy chủ đổi thành đường dẫn có chữ ký lúc trả tệp. */
export const BASE_MARK = "/__synchro_base__";

// ------------------------------------------------------------------ tệp nào được công khai
const MIME: Record<string, string> = {
  html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript",
  json: "application/json", webmanifest: "application/manifest+json", map: "application/json", txt: "text/plain",
  md: "text/plain", csv: "text/csv", xml: "text/xml", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", bmp: "image/bmp",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp3: "audio/mpeg", wav: "audio/wav",
  ogg: "audio/ogg", m4a: "audio/mp4", mp4: "video/mp4", webm: "video/webm", pdf: "application/pdf",
  wasm: "application/wasm", glb: "model/gltf-binary", gltf: "model/gltf+json", geojson: "application/json",
};
const ext = (p: string) => /\.([a-z0-9]+)$/i.exec(p)?.[1].toLowerCase() ?? "";
/** Kiểu của tệp theo danh sách cố định; loại lạ thành tệp tải về, không bao giờ đoán từ nội dung. */
export const shipMime = (p: string) => MIME[ext(p)] ?? "application/octet-stream";
export const isTextMime = (m: string) => /^text\/|json|xml|javascript/.test(m);
export const fixable = (p: string) => /^text\/(?:html|css|javascript)$/.test(shipMime(p));

const NEVER = new RegExp("(?:^|/)(?:\\.env[^/]*|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\\.(?:pem|key|p12|pfx|jks|"
  + "keystore|ppk|kdbx|map|db|sqlite3?|db3|sql|dump|bak|log))$", "i");
/** Đường tương đối được công khai: không thoát ra ngoài, không tệp ẩn (trừ .well-known), không khóa, không dữ liệu. */
export function canShip(p: string): boolean {
  if (!p || p.length > 300 || /^[/\\]|\\|[\u0000-\u001f\u007f]/.test(p)) return false;
  const segs = p.split("/");
  const bad = (s: string) => !s || s === "node_modules" || (s.startsWith(".") && s !== ".well-known");
  return !segs.some(bad) && !NEVER.test(p);
}

export type ShipFile = { p: string; s: number; h: string };
/** Chữ để băm thành mã của danh sách: cùng tệp, cùng nội dung thì cùng mã, thứ tự đọc không ảnh hưởng. */
export const manifestText = (choice: string, files: ShipFile[]) =>
  `${choice}\n${files.map((f) => `${f.p}\0${f.s}\0${f.h}`).sort().join("\n")}`;

// ------------------------------------------------------------------ chọn gì để đưa lên
export type ShipChoice = {
  /** "d:dist" cả thư mục, "p:demo/a.html" một trang, "t:<n>" trang nằm trong câu trả lời (chưa ghi thành tệp). */
  id: string; kind: "site" | "page"; path: string; files: number; bytes: number; at: number;
  /** Mã nguồn sửa sau lần dựng này. */
  old: boolean;
};
/** Lần dựng cần chạy trước. vite: thêm --base=./ để đường dẫn trong trang là tương đối. */
export type ShipBuild = { dir: string; name: string; tool: string; install: boolean; vite: boolean };
export type ShipPlan = {
  choices: ShipChoice[]; build: ShipBuild | null;
  /** Dự án cần máy chủ của riêng nó: tên khung, và có phần tĩnh nào đưa lên được không (choices). */
  server: string; router: { p: string; line: number; what: string } | null; next: boolean;
};

const SERVER_DEPS: [RegExp, string][] = [[/^express$/, "Express"], [/^fastify$/, "Fastify"], [/^koa$/, "Koa"],
  [/^@nestjs\/core$/, "NestJS"], [/^@hono\/node-server$/, "Hono"], [/^@remix-run\/(?:node|serve)$/, "Remix"],
  [/^socket\.io$/, "Socket.IO"]];
/** Khung cần máy chủ đang chạy, hoặc "" khi dự án ra được trang tĩnh. */
export function needsServer(p: ShipProject): string {
  const has = (n: string) => p.deps.includes(n);
  const conf = Object.values(p.config).join("\n");
  if (has("next")) return /output\s*:\s*["'`]export["'`]/.test(conf) ? "" : "Next.js";
  if (has("nuxt")) {
    return /generate/.test(p.build) || /ssr\s*:\s*false|preset\s*:\s*["']static/.test(conf) ? "" : "Nuxt";
  }
  if (has("@sveltejs/kit")) return has("@sveltejs/adapter-static") ? "" : "SvelteKit";
  if (has("astro")) return /output\s*:\s*["'](?:server|hybrid)["']/.test(conf) ? "Astro" : "";
  for (const [re, name] of SERVER_DEPS) if (p.deps.some((d) => re.test(d))) return name;
  return "";
}
const SIGNS: [RegExp, RegExp | null, string][] = [[/manage\.py$/, null, "Django"], [/artisan$/, null, "Laravel"],
  [/\.php$/, null, "PHP"], [/(?:requirements\.txt|pyproject\.toml|Pipfile)$/, /\bdjango\b/i, "Django"],
  [/(?:requirements\.txt|pyproject\.toml|Pipfile)$/, /\bflask\b/i, "Flask"],
  [/(?:requirements\.txt|pyproject\.toml|Pipfile)$/, /\bfastapi\b/i, "FastAPI"],
  [/(?:requirements\.txt|pyproject\.toml|Pipfile)$/, /\bstreamlit\b/i, "Streamlit"],
  [/(?:requirements\.txt|pyproject\.toml|Pipfile)$/, /\bgradio\b/i, "Gradio"], [/Gemfile$/, /\brails\b/i, "Rails"],
  [/composer\.json$/, null, "PHP"], [/go\.mod$/, null, "Go"], [/pom\.xml$/, null, "Java"],
  [/Cargo\.toml$/, null, "Rust"]];

// Trang nguồn của công cụ dựng (Vite: <script type="module" src="/src/main.tsx">) không tự chạy được.
const depth = (p: string) => p.split("/").length;
/** Từ những gì có trong dự án, liệt kê thứ đưa lên được, xếp thứ hợp lý nhất đứng đầu. prefer: tệp đang xem. */
export function planShip(l: ShipLook, prefer = ""): ShipPlan {
  const projOf = (p: string) => l.projects.filter((x) => x.dir === "." || p === x.dir || p.startsWith(`${x.dir}/`))
    .sort((a, b) => b.dir.length - a.dir.length)[0];
  const choices: ShipChoice[] = [];
  for (const o of l.outs) {
    const pr = l.projects.find((x) => x.dir === o.base);
    // Giờ sửa của tệp sinh cùng lúc lệch nhau vài phần nghìn giây: chừa hai giây.
    choices.push({ id: `d:${o.dir}`, kind: "site", path: o.dir, files: o.files, bytes: o.bytes, at: o.at,
      old: !!pr?.build && pr.srcAt > o.at + 2000 });
  }
  for (const f of l.pages) {
    if (!canShip(f.p)) continue;
    // index.html cạnh package.json có lệnh build là khuôn của công cụ dựng, không phải trang.
    const pr = projOf(f.p);
    if (pr?.build && f.p === (pr.dir === "." ? "index.html" : `${pr.dir}/index.html`)) continue;
    if (pr?.build && /\.svg$/i.test(f.p) && f.p !== prefer) continue;
    choices.push({ id: `p:${f.p}`, kind: "page", path: f.p, files: 1, bytes: f.s, at: f.m, old: false });
  }
  const rank = (c: ShipChoice) => (c.path === prefer ? 0 : c.kind === "site" ? 1 + (c.old ? 0.5 : 0)
    : /(?:^|\/)index\.html$/i.test(c.path) ? 2 : /\.html?$/i.test(c.path) ? 3 : 4);
  choices.sort((a, b) => rank(a) - rank(b) || depth(a.path) - depth(b.path) || b.at - a.at);
  const servers = l.projects.map(needsServer);
  const main = l.projects.map((p, i) => ({ p, s: servers[i] })).filter((x) => x.p.build)
    .sort((a, b) => depth(a.p.dir) - depth(b.p.dir));
  const can = main.find((x) => !x.s);
  const out = can && l.outs.find((o) => o.base === can.p.dir);
  const need = !!can && (!out || can.p.srcAt > out.at + 2000);
  const server = servers.find(Boolean)
    || SIGNS.find(([f, t]) => l.sign.some((s) => f.test(s.p) && (!t || t.test(s.text))))?.[2] || "";
  const router = l.projects.flatMap((p) => p.router)[0] ?? null;
  return { choices: choices.slice(0, 40), server, router, next: l.projects.some((p) => p.deps.includes("next")),
    build: need ? { dir: can.p.dir, name: can.p.name, tool: can.p.lock || "npm", install: !can.p.modules,
      vite: /(?:^|&&|;)\s*(?:npx\s+)?vite\s+build\b[^&;|]*$/.test(can.p.build) } : null };
}
/** Lệnh dựng, từng phần tử một đối số: tên lệnh luôn là "build" của package.json, không nhận chữ nào từ trang. */
export function buildSteps(b: ShipBuild): string[][] {
  const tool = ["npm", "pnpm", "yarn", "bun"].includes(b.tool) ? b.tool : "npm";
  const extra = b.vite ? (tool === "npm" ? ["--", "--base=./"] : ["--base=./"]) : [];
  return [...(b.install ? [[tool, "install"]] : []), [tool, "run", "build", ...extra]];
}

// ------------------------------------------------------------------ một trang và những tệp nó dùng
/** Các đường dẫn nằm trong chữ của một tệp mà có thể là tệp khác của trang. */
export function refsOf(text: string): string[] {
  const out = new Set<string>();
  const add = (v: string) => {
    const s = v.trim().replace(/[?#].*$/, "");
    if (!s || s.length > 300 || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(s) || !/\.[a-z0-9]{1,12}$/i.test(s)) return;
    try { out.add(decodeURIComponent(s)); } catch { out.add(s); } // dấu % lẻ trong tên tệp.
  };
  // Nhìn trước, không nuốt dấu nháy đóng: hai chuỗi đứng sát nhau đều được đọc.
  for (const m of text.matchAll(/(?<=["'`(=])[^"'`()<>\n]{1,300}(?=["'`)\s>])/g)) {
    add(m[0]);
    if (m[0].includes(",") || /\s\d+(?:\.\d+)?[wx]\b/.test(m[0])) {
      for (const part of m[0].split(",")) add(part.trim().split(/\s+/)[0]); // srcset
    }
  }
  return [...out];
}
/** Đường dẫn trong tệp from trỏ tới tệp nào (tính theo gốc của dự án), hoặc null khi ra ngoài gốc. */
export function resolveRef(from: string, ref: string, base = ""): string | null {
  const start = ref.startsWith("/") ? base.split("/") : from.split("/").slice(0, -1);
  const out = start.filter(Boolean);
  for (const s of ref.split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") { if (!out.length) return null; out.pop(); } else out.push(s);
  }
  return out.join("/");
}
/** Gốc chung của trang và các tệp nó dùng: thư mục của trang nếu mọi tệp nằm trong đó, không thì thư mục cha chung. */
export function commonDir(entry: string, paths: string[]): string {
  const dir = entry.split("/").slice(0, -1);
  while (dir.length && !paths.every((p) => p.startsWith(`${dir.join("/")}/`))) dir.pop();
  return dir.join("/");
}

// ------------------------------------------------------------------ tìm tệp từ đường dẫn
/** Đường dẫn sau địa chỉ gốc → tệp nào, hoặc cần thêm "/" ở cuối, hoặc không có. Chỉ trả tệp có trong danh sách. */
export function findFile(
  has: (p: string) => boolean, entry: string, raw: string,
): { p: string } | { go: string } | null {
  let p = raw;
  try { p = decodeURIComponent(raw); } catch { return null; } // mã % hỏng.
  p = p.replace(/^\/+/, "");
  if (!p) return { p: entry };
  if (p.length > 300 || /[\\\0]/.test(p) || p.split("/").some((s) => s === ".." || s === ".")) return null;
  if (p.endsWith("/")) return [`${p}index.html`, p.slice(0, -1)].filter(has).map((x) => ({ p: x }))[0] ?? null;
  if (has(p)) return { p };
  if (has(`${p}.html`)) return { p: `${p}.html` };
  return has(`${p}/index.html`) ? { go: `${p}/` } : null;
}

// ------------------------------------------------------------------ chữa cho khung cô lập
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Đường dẫn tuyệt đối trong trang ("/assets/a.js") trỏ về gốc của Synchro: đổi thành địa chỉ gốc của trang này. */
export function fixPaths(p: string, text: string, all: string[]): string {
  const html = shipMime(p) === "text/html", js = shipMime(p) === "text/javascript";
  // Chỉ đổi đường có đoạn đầu là thư mục hay tệp có thật ở gốc của trang: "/api/x" của dự án giữ nguyên.
  const tops = [...new Set(all.map((x) => x.split("/")[0]))]
    .flatMap((t) => [t, encodeURI(t), t.replace(/\.html?$/i, "")]);
  const any = [...new Set(tops)].filter(Boolean).map(reEsc).join("|");
  let out = text;
  if (any) {
    out = out.replace(new RegExp(`(["'\`])/(?=(?:${any})(?:["'\`/?#\\s,]|$))`, "g"), `$1${BASE_MARK}/`);
    out = out.replace(new RegExp(`(url\\(\\s*)/(?=(?:${any})[)/?#\\s])`, "gi"), `$1${BASE_MARK}/`);
    if (html) {
      out = out.replace(new RegExp(`(\\s(?:src|href|poster)=)/(?=(?:${any})[/?#\\s>])`, "gi"), `$1${BASE_MARK}/`);
      out = out.replace(/(\s(?:image)?srcset=(["']))([^"']+)\2/gi, (_m, pre: string, q: string, v: string) =>
        `${pre}${v.replace(new RegExp(`(^|,\\s*)/(?=(?:${any})[/?#\\s])`, "g"), `$1${BASE_MARK}/`)}${q}`);
    }
  }
  if (html) out = out.replace(/(\shref=(["']))\/(?=\2|[?#])/gi, `$1${BASE_MARK}/`);
  if (js) {
    // Gốc của gói dựng: webpack ghi r.p="/", bộ nạp trước của Vite ghi return"/"+tên.
    out = out.replace(/(\b[\w$]+\.p\s*=\s*)(["'])\/\2/g, `$1$2${BASE_MARK}/$2`);
    out = out.replace(/(return\s*)(["'`])\/\2(\s*\+)/g, `$1$2${BASE_MARK}/$2$3`);
  }
  return out;
}

/** Mã nhỏ đứng đầu mỗi trang. Khung cô lập không có localStorage (đụng vào là lỗi, nhiều trang trắng xóa vì thế): cho
 *  bộ nhớ chỉ sống khi trang còn mở. Liên kết ra ngoài mở thẻ mới. multi: trang có nhiều tệp HTML, bấm liên kết nội bộ
 *  thì tải trang đó (bộ định tuyến của khung không đổi được đường dẫn trong khung cô lập). */
export function shipHead(multi: boolean): string {
  const js = `(function(){function S(){var m=new Map();`
    + `var o={getItem:function(k){k=String(k);return m.has(k)?m.get(k):null},`
    + `setItem:function(k,v){m.set(String(k),String(v))},removeItem:function(k){m.delete(String(k))},`
    + `clear:function(){m.clear()},key:function(i){return Array.from(m.keys())[i]||null}};`
    + `Object.defineProperty(o,"length",{get:function(){return m.size}});`
    + `return new Proxy(o,{get:function(t,k){return k in t||typeof k!=="string"?t[k]:m.has(k)?m.get(k):undefined},`
    + `set:function(t,k,v){m.set(String(k),String(v));return true},`
    + `deleteProperty:function(t,k){m.delete(String(k));return true}})}`
    + `["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){try{`
    + `Object.defineProperty(window,n,{configurable:true,value:S()})}catch(x){}}});`
    + `try{document.cookie}catch(e){var c="";Object.defineProperty(document,"cookie",{configurable:true,`
    + `get:function(){return c},set:function(v){c=String(v).split(";")[0]}})}`
    + `addEventListener("click",function(e){if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;`
    + `var a=e.target&&e.target.closest&&e.target.closest("a[href]");`
    + `if(!a||a.target||a.hasAttribute("download"))return;`
    + `var h=a.href||"";if(!/^https?:/.test(h))return;if(h.indexOf(${JSON.stringify("ORIGIN_BASE")})!==0){`
    + `a.target="_blank";a.rel="noopener noreferrer";return}`
    + (multi ? `if(h.split("#")[0]!==location.href.split("#")[0])e.stopImmediatePropagation()` : "")
    + `},true)})()`;
  return `<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">`
    + `<script>${js.replace(JSON.stringify("ORIGIN_BASE"), `location.origin+"${BASE_MARK}/"`)}</script>`;
}
const HEAD = /<head(?:\s[^>]*)?>/i, HTML = /<html(?:\s[^>]*)?>/i, DOCTYPE = /^\s*<!doctype[^>]*>/i;
/** Chèn đoạn đầu trang vào đúng chỗ, giữ chế độ chuẩn: không để chữ nào đứng trước doctype. */
export function putHead(html: string, head: string): string {
  if (HEAD.test(html)) return html.replace(HEAD, (m) => m + head);
  if (HTML.test(html)) return html.replace(HTML, (m) => `${m}<head>${head}</head>`);
  const d = DOCTYPE.exec(html);
  return d ? `${d[0]}${head}${html.slice(d[0].length)}` : `<!doctype html><meta charset="utf-8">${head}${html}`;
}
/** Hình SVG đứng riêng thành một trang: canh giữa, co vừa khung. */
export const svgPage = (svg: string) => `<!doctype html><html><head><meta charset="utf-8">`
  + `<meta name="viewport" content="width=device-width,initial-scale=1"><style>`
  + `html,body{margin:0;height:100%;background:#fff}`
  + `body{display:grid;place-items:center}svg{max-width:100%;max-height:100vh;height:auto}</style></head><body>`
  + `${svg.replace(/^\s*<\?xml[^>]*>/, "").replace(/<!DOCTYPE[^>]*>/i, "")}</body></html>`;

// ------------------------------------------------------------------ địa chỉ bên ngoài bị chặn
const FREE = /^(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|fonts\.(?:googleapis|gstatic)\.com)$/i;
const CALL = new RegExp("(?:fetch|open|WebSocket|EventSource|sendBeacon|baseURL|baseUrl|apiUrl|API_URL|endpoint|"
  + "axios(?:\\.\\w+)?|createClient|request|import)\\s*[(:=]\\s*(?:[\"'`]\\w+[\"'`]\\s*,\\s*)?"
  + "[\"'`]((?:https?|wss?)://[\\w.-]+)", "gi");
const TAG = new RegExp("<(?:img|script|iframe|video|audio|source|embed|link)\\b[^>]*?\\s(?:src|href)=[\"']?"
  + "((?:https?:)?//[^\\s\"'>]+)", "gi");
const LINK_ONLY = /rel=["']?(?:canonical|alternate|author|license|dns-prefetch|preconnect)/i;
/** Máy chủ ngoài mà trang gọi tới hay lấy hình, khung từ đó: khung cô lập chặn, phải nói trước khi đăng. */
export function outsideOf(p: string, text: string): string[] {
  const out = new Set<string>(), mime = shipMime(p);
  const add = (u: string) => {
    try { const h = new URL(u.replace(/^\/\//, "https://")).host; if (h && !FREE.test(h)) out.add(h); }
    catch { /* chữ giống địa chỉ nhưng không phải */ }
  };
  if (mime === "text/html" || mime === "text/javascript") for (const m of text.matchAll(CALL)) add(m[1]);
  if (mime === "text/html") for (const m of text.matchAll(TAG)) if (!LINK_ONLY.test(m[0])) add(m[1]);
  if (mime !== "text/javascript") {
    for (const m of text.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^\s"')]+)/gi)) add(m[1]);
  }
  return [...out];
}
