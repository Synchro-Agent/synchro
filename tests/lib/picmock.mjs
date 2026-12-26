// Kho ảnh giả cho bài thử tìm ảnh: Wikipedia, Wikimedia Commons (Action API, REST, máy chủ tệp) và Openverse trên một
// cổng cục bộ. fetcher đưa mọi địa chỉ thật về cổng này; địa chỉ của máy không khai ở đây đi qua safeFetch thật.
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const sharp = createRequire(path.join(process.cwd(), "package.json"))("sharp");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOSTS = new Set(["vi.wikipedia.org", "en.wikipedia.org", "commons.wikimedia.org", "upload.wikimedia.org",
  "thumb.wikimedia.org",  "api.openverse.org", "live.staticflickr.com"]);
const MEDIA = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);
const STD = new Set([330, 500, 960, 1280, 1920, 3840]);

/** Một tệp Commons; dir giả vì chỉ cần đúng dạng địa chỉ. */
export const file = (name, o = {}) => ({
  name, width: 3000, height: 2000, licence: "CC BY-SA 4.0", author: "Ann Example", mime: "image/jpeg",
  desc: `${name} description`, ...o,
});
const base = (n) => `https://upload.wikimedia.org/wikipedia/commons/a/ab/${encodeURIComponent(n.replace(/ /g, "_"))}`;
// Bản thu nhỏ do Commons trả về nằm ở máy chủ khác với tệp gốc.
const thumb = (n, w) => base(n).replace("//upload.", "//thumb.").replace("/commons/a/", "/commons/thumb/a/")
  + `/${w}px-${encodeURIComponent(n.replace(/ /g, "_"))}`;
const jpg = new Map();
/** look: các cột sáng tối từ trái sang, để hai tệp khác tên có cùng hay khác hình; không có thì ảnh trơn. */
async function picture(w, h, mime, look = "") {
  const k = `${w}x${h}${mime}${look}`;
  if (!jpg.has(k)) {
    const bars = [...look].map((c, i) => `<rect x="${(i * w) / look.length}" width="${w / look.length}" height="${h}"`
      + ` fill="${c === "1" ? "#fff" : "#222"}"/>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${bars}</svg>`;
    const s = look ? sharp(Buffer.from(svg))
      : sharp({ create: { width: w, height: h, channels: 3, background: "#3a7" } });
    jpg.set(k, await (mime === "image/png" ? s.png() : s.jpeg()).toBuffer());
  }
  return jpg.get(k);
}

/**
 * files: tệp Commons; articles: { "vi:Tên": { files, lead, en } }; categories; search: q → tên tệp; openverse: q → kết
 * quả. hook(kind, url): trả { status, headers, body, type, delay } để ghi đè một lời gọi. kind: wiki, commons, meta,
 * search, file, openverse, flickr.
 */
export async function startPicMock(world) {
  const calls = [], live = {}, peak = {};
  const w = { files: [], articles: {}, categories: {}, search: {}, openverse: {}, delay: 0, hook: null, ...world };
  const answer = async (host, u, form) => {
    const q = form ?? u.searchParams;
    if (MEDIA.has(host)) {
      const m = /\/(?:thumb\/)?a\/ab\/([^/]+)(?:\/(\d+)px-)?/.exec(u.pathname);
      const f = w.files.find((x) => x.name.replace(/ /g, "_") === decodeURIComponent(m[1]));
      if (!f) return { status: 404, body: "không có" };
      const width = Number(m[2] ?? f.width);
      if (m[2] && (!STD.has(width) || width > f.width)) return { status: 400, body: "bad size" };
      return { type: f.mime, body: await picture(width, Math.round((width * f.height) / f.width), f.mime, f.look) };
    }
    if (host === "live.staticflickr.com") return { type: "image/jpeg", body: await picture(1024, 700, "image/jpeg") };
    if (host === "api.openverse.org") return { json: { results: w.openverse[q.get("q")] ?? [] } };
    if (u.pathname.includes("/rest.php/")) {
      const s = q.get("q").replace(/ filetype:bitmap$/, "");
      return { json: { pages: (w.search[s] ?? []).map((n) => ({ title: `File:${n}` })) } };
    }
    if (host.endsWith("wikipedia.org")) {
      const lang = host.split(".")[0];
      return { json: { query: { pages: q.get("titles").split("|").map((t) => {
        const a = w.articles[`${lang}:${t}`];
        return a ? {
          title: t, images: a.files.map((n) => ({ title: `${lang === "vi" ? "Tập tin" : "File"}:${n}` })),
          pageimage: a.lead?.replace(/ /g, "_"), langlinks: a.en ? [{ lang: "en", title: a.en }] : undefined,
        } : { title: t, missing: true };
      }) } } };
    }
    if (q.get("list") === "categorymembers") {
      const list = w.categories[q.get("cmtitle").slice(9)] ?? [];
      return { json: { query: { categorymembers: list.map((n) => ({ title: `File:${n}` })) } } };
    }
    return { json: { query: { pages: q.get("titles").split("|").map((t) => {
      const f = w.files.find((x) => `File:${x.name}` === t);
      if (!f) return { title: t, missing: true };
      const v = (value) => ({ value });
      return { title: t, imageinfo: [{
        width: f.width, height: f.height, mime: f.mime,
        thumburl: `${f.width > 1280 ? thumb(f.name, 1280) : base(f.name)}?utm_source=x`,
        descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`,
        extmetadata: {
          LicenseShortName: v(f.licence), Artist: v(f.author), ImageDescription: v(f.desc), Credit: v(f.credit ?? ""),
          ...(f.licence.startsWith("CC BY") ? { LicenseUrl: v("https://creativecommons.org/licenses/by-sa/4.0") } : {}),
        },
      }] };
    }) } } };
  };
  const kindOf = (host, u, form) => (MEDIA.has(host) ? "file" : host === "live.staticflickr.com" ? "flickr"
    : host === "api.openverse.org" ? "openverse" : u.pathname.includes("/rest.php/") ? "search"
      : host.endsWith("wikipedia.org") ? "wiki" : form ? "meta" : "commons");
  const srv = http.createServer(async (req, res) => {
    const [, host, ...rest] = req.url.split("/"), u = new URL(`https://${host}/${rest.join("/")}`);
    let body = "";
    for await (const c of req) body += c;
    const form = req.method === "POST" ? new URLSearchParams(body) : null, kind = kindOf(host, u, form);
    calls.push({ kind, host, url: u.href, ua: req.headers["user-agent"], at: Date.now() });
    // Wikipedia và Action API của Commons là một nơi (chung giới hạn một lời gọi mỗi lúc).
    const lane = kind === "wiki" || kind === "meta" || kind === "commons" ? "api" : kind;
    live[lane] = (live[lane] ?? 0) + 1;
    peak[lane] = Math.max(peak[lane] ?? 0, live[lane]);
    // Bên gọi bỏ giữa chừng cũng là hết một lời gọi.
    res.once("close", () => { live[lane]--; });
    {
      const o = (await w.hook?.(kind, u, calls)) ?? {};
      await sleep(o.delay ?? w.delay);
      const r = o.status || o.body !== undefined ? o : await answer(host, u, form);
      const type = r.json ? "application/json" : r.type ?? "text/plain";
      res.writeHead(r.status ?? 200, { "content-type": type, ...r.headers });
      res.end(r.json ? JSON.stringify(r.json) : r.body);
    }
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const at = `http://127.0.0.1:${srv.address().port}`;
  return {
    world: w, calls, peak, count: (k) => calls.filter((c) => !k || c.kind === k).length,
    reset() { calls.length = 0; for (const k of Object.keys(peak)) delete peak[k]; },
    /** other: hàm tải cho địa chỉ không thuộc các kho giả (safeFetch thật). */
    fetcher: (other) => (url, { timeout, signal, ...init }) => {
      const u = new URL(url);
      if (!HOSTS.has(u.hostname)) return other(url, { timeout, signal, ...init });
      const late = AbortSignal.timeout(timeout ?? 8000), stop = signal ? AbortSignal.any([signal, late]) : late;
      return fetch(`${at}/${u.hostname}${u.pathname}${u.search}`, { ...init, signal: stop });
    },
    close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }),
  };
}
