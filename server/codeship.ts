// "Đưa lên web": nhìn dự án của phiên trong workspace, dựng nếu cần, gom và quét tệp, lưu bản xem trước, rồi công khai
// đúng bản đó. Mọi việc bắt đầu từ cú bấm của người dùng (app/api/codeship/route.ts); không công cụ nào của model tới
// được đây. Trang không được tin: danh sách, quét bí mật và giới hạn đều làm lại ở máy chủ trên những byte sẽ lưu.
import "server-only";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  detachSite, draftOf, filesBase, goLive, saveDraft, setSiteVisibility, siteOf, takeOffline, type Draft,
  type ShipVisibility,
} from "./appfiles";
import { AppError } from "./appstore";
import { shareImageData } from "./artimg";
import { AuthError, needDisk, VERIFY_FIRST, verifyLocked, type UserRow } from "./authstore";
import { externalImageUrls, swapUrls } from "../shared/artdoc";
import type { EnvValue } from "../shared/secretscan";
import { collect, ShipError, type Collected, type ShipReader } from "../shared/shipcollect";
import { BASE_MARK, buildSteps, fixable, manifestText, planShip, type ShipPlan } from "../shared/shippack";
import { envOf, prepare, textOf, type Hit } from "../shared/shipprep";
import type { ShipBuildState, ShipCheck, ShipSite } from "../shared/types/ship";
import type { HashFile, ShipChunk, ShipLook, WalkFile } from "../shared/shipwalk.cjs";
import { exec, requireWs, sdir } from "./workspace";

export const sha = (s: string | Uint8Array) => crypto.createHash("sha256").update(s).digest("hex");
export const tickKey = (h: Hit) => `${h.file}:${h.line}:${h.what}`;

// ------------------------------------------------------------------ đọc dự án trong workspace
let walker = "";
const walkerSrc = () => (walker ||= readFileSync(path.join(process.cwd(), "shared/shipwalk.cjs"), "utf8"));
async function run<T>(u: string, sid: number, body: Record<string, unknown>): Promise<T> {
  const r = await exec(u, sdir(sid), { argv: ["node", "-e", walkerSrc(), "ship-run"], stdin: JSON.stringify(body),
    timeout: 60 });
  let j: T & { error?: string };
  try { j = JSON.parse(r.out); } catch (e) {
    console.error("[codeship] đọc dự án:", (e as Error).message, r.err.slice(0, 300));
    throw new AuthError("Không đọc được dự án trong workspace. Thử lại sau ít giây.", 502);
  }
  if (j?.error) throw new ShipError("Không đọc được thư mục này trong dự án.");
  return j;
}
// Dịch vụ workspace cắt đầu ra ở hai triệu ký tự: mỗi lượt đọc tối đa 1,4 MB byte gốc.
const BATCH = 1_400_000;
export function cloudReader(u: string, sid: number): ShipReader {
  return {
    walk: (dir) => run<{ files: WalkFile[]; more: boolean }>(u, sid, { op: "walk", dir }),
    hash: (paths) => run<HashFile[]>(u, sid, { op: "hash", paths }),
    read: async (files) => {
      const parts: ShipChunk[] = files.flatMap(({ p, s }) => Array.from({ length: Math.max(1, Math.ceil(s / BATCH)) },
        (_, i) => ({ p, o: i * BATCH, n: Math.min(BATCH, Math.max(1, s - i * BATCH)) })));
      const got = new Map<string, Buffer[]>();
      for (let i = 0; i < parts.length;) {
        let n = 0;
        const start = i;
        while (i < parts.length && (i === start || n + parts[i].n <= BATCH)) n += parts[i++].n;
        const items = parts.slice(start, i);
        const out = await run<(string | null)[]>(u, sid, { op: "read", items });
        items.forEach((x, k) => {
          const b = out[k];
          if (b != null) got.set(x.p, [...(got.get(x.p) ?? []), Buffer.from(b, "base64")]);
        });
      }
      return new Map([...got].map(([p, b]) => [p, new Uint8Array(Buffer.concat(b))]));
    },
  };
}
export const lookCloud = (u: string, sid: number) => run<ShipLook>(u, sid, { op: "look" });

// ------------------------------------------------------------------ trạng thái và kế hoạch
export function siteState(uid: string, sid: number): ShipSite | null {
  const r = siteOf(uid, sid);
  if (!r || (!r.entry && !r.blocked_at)) return null;
  return { id: r.id, path: `/apps/${r.id}`, title: r.title, visibility: r.visibility, at: r.rev_at ?? r.updated_at,
    opens: r.opens, source: r.source ?? "", blocked: !!r.blocked_at };
}
export async function planCloud(user: UserRow, sid: number, prefer: string): Promise<ShipPlan> {
  requireWs(user);
  return planShip(await lookCloud(user.id, sid), prefer);
}

// ------------------------------------------------------------------ bản xem trước
/** Ảnh lấy từ máy chủ khác bị khung cô lập chặn: máy chủ tải trước, cất cùng trang. Ảnh không tải được thì để nguyên và
 *  nằm trong danh sách địa chỉ bị chặn. */
async function keepImages(uid: string, src: { p: string; body: Uint8Array }[]) {
  const text = src.filter((f) => fixable(f.p)).map((f) => textOf(f.body)).join("\n");
  const urls = externalImageUrls(text, 40), map = new Map<string, string>();
  const files: { p: string; mime: string; body: Uint8Array }[] = [];
  await Promise.all(urls.map(async (u) => {
    const d = await shareImageData(u, uid).catch((e) => {
      console.warn("[codeship] ảnh:", (e as Error).message);
      return null;
    });
    const m = d && /^data:(image\/[\w.+-]+);base64,([^,]+)$/.exec(d);
    if (!m) return;
    const body = new Uint8Array(Buffer.from(m[2], "base64")), p = `_synchro/${sha(body).slice(0, 20)}`;
    map.set(u, `${BASE_MARK}/${p}`);
    if (!files.some((f) => f.p === p)) files.push({ p, mime: m[1], body });
  }));
  return { files, swap: (t: string) => (map.size ? swapUrls(t, map) : t) };
}
export type Source = { c: Collected; bodies: Map<string, Uint8Array>; env: EnvValue[]; choice: string; found?: Hit[] };
/** Từ các tệp đã đọc thành bản xem trước đã lưu, kèm mọi điều người dùng phải biết trước khi công khai. */
export async function draftFrom(user: UserRow, sid: number, s: Source): Promise<ShipCheck> {
  needDisk();
  const src = s.c.items.map((f) => ({ src: f.src, p: f.p, body: s.bodies.get(f.src) }))
    .filter((f): f is { src: string; p: string; body: Uint8Array } => !!f.body);
  // Tệp đổi giữa lúc liệt kê và lúc đọc: danh sách và nội dung không còn khớp.
  if (src.length !== s.c.items.length || s.c.items.some((f) => sha(s.bodies.get(f.src)!) !== f.h)) {
    throw new AppError("Tệp vừa thay đổi trong lúc kiểm tra. Hãy kiểm tra lại.", 409);
  }
  const img = await keepImages(user.id, src);
  const made = prepare(src, s.c.entry, s.env, img.swap);
  const hits = [...(s.found ?? []).filter((h) => !made.hits.some((x) => tickKey(x) === tickKey(h))), ...made.hits];
  const hash = sha(manifestText(s.choice, s.c.items));
  const title = (made.title || s.c.entry.replace(/^.*\//, "").replace(/\.\w+$/, "") || "Trang web").slice(0, 120);
  const stop = hits.some((h) => h.level === "block");
  const ticks = hits.filter((h) => h.level === "tick").map(tickKey);
  const { id, draft } = saveDraft(user.id, sid, { choice: s.choice, hash, entry: made.entry, title, stop, ticks,
    kind: s.choice.startsWith("d:") ? "site" : "page" }, [...made.files, ...img.files]);
  const row = siteOf(user.id, sid)!;
  return { hash, id, choice: s.choice, title, pages: made.pages, files: draft.files, bytes: draft.bytes, hits,
    outside: made.outside, left: s.c.left.slice(0, 50), list: s.c.items.map((f) => f.src).sort().slice(0, 300),
    preview: `${filesBase(row, draft.rev)}/${encodeURI(draft.entry)}` };
}
export async function checkCloud(user: UserRow, sid: number, choice: string): Promise<ShipCheck> {
  requireWs(user);
  const r = cloudReader(user.id, sid), look = await lookCloud(user.id, sid);
  const c = await collect(r, choice);
  return draftFrom(user, sid, { c, choice, env: await envOf(r, look),
    bodies: await r.read(c.items.map((f) => ({ p: f.src, s: f.s }))) });
}
/** Trang nằm ngay trong câu trả lời (chưa ghi thành tệp): chữ do trang gửi lên, quét và nhốt như mọi tệp khác. */
export async function checkText(user: UserRow, sid: number, b: { lang: string; text: string }): Promise<ShipCheck> {
  const p = b.lang === "svg" ? "image.svg" : "index.html", body = new TextEncoder().encode(b.text);
  if (!b.text.trim() || body.length > 400_000) throw new AppError("Nội dung trống hoặc lớn hơn 400 KB.");
  const c = { items: [{ src: p, p, s: body.length, h: sha(body) }], entry: p, left: [] };
  return draftFrom(user, sid, { c, choice: `t:${b.lang}`, env: [], bodies: new Map([[p, body]]) });
}
/** Mã của danh sách tệp nguồn lúc này, để biết bản trên web hay bản xem trước có cũ không. */
export async function hashCloud(user: UserRow, sid: number, choice: string): Promise<string> {
  requireWs(user);
  return sha(manifestText(choice, (await collect(cloudReader(user.id, sid), choice)).items));
}

// ------------------------------------------------------------------ công khai, đổi người xem, gỡ
const VIS = new Set<string>(["link", "org", "private"]);
export function visOf(user: UserRow, v: unknown): ShipVisibility {
  if (typeof v !== "string" || !VIS.has(v)) throw new AuthError("Người xem không hợp lệ.", 400);
  if (v !== "private" && verifyLocked(user)) throw new AuthError(VERIFY_FIRST, 403);
  return v as ShipVisibility;
}
/** now: mã danh sách tệp nguồn lúc bấm; khác bản đã xem trước thì không công khai. */
export function publishDraft(user: UserRow, sid: number, x: {
  hash: string; now: string; title: string; visibility: ShipVisibility; ticks: string[];
}): ShipSite {
  const r = siteOf(user.id, sid), d: Draft | null = r ? draftOf(r) : null;
  if (!d || d.hash !== x.hash || x.now !== x.hash) {
    throw new AppError("Tệp đã thay đổi sau khi bạn xem trước. Hãy xem lại danh sách mới.", 409);
  }
  goLive(user.id, sid, { ...x, title: x.title.replace(/\s+/g, " ").trim().slice(0, 120) || d.title });
  return siteState(user.id, sid)!;
}
export const changeVisibility = (user: UserRow, sid: number, v: unknown) => {
  setSiteVisibility(user.id, sid, visOf(user, v));
  return siteState(user.id, sid)!;
};
export const keepPage = (user: UserRow, sid: number) => detachSite(user.id, sid);
export const takeDown = (user: UserRow, sid: number) => takeOffline(user.id, sid);

// ------------------------------------------------------------------ dựng trang trong workspace
// Tiến trình rời khỏi lời gọi exec (một lần dựng có thể dài hơn hạn của một yêu cầu): ghi trạng thái và nhật ký vào
// .synchro/ship, hộp thoại hỏi lại mỗi giây. Lệnh lấy từ package.json tại chỗ, không nhận chữ nào từ trang.
const RUNNER = `const{spawn}=require("child_process"),fs=require("fs");
const{steps,dir}=JSON.parse(process.argv[1]);const D=".synchro/ship",S=D+"/build.json";
const put=o=>{fs.writeFileSync(S+".tmp",JSON.stringify(o));fs.renameSync(S+".tmp",S)};
const st={pid:process.pid,at:Date.now(),step:0,steps:steps.map(s=>s.join(" ")),code:null};put(st);
let n=0;const log=fs.openSync(D+"/build.log","w");
const w=b=>{if(n<4e6){n+=b.length;fs.writeSync(log,b)}};
const end=(c,why)=>{st.code=c;st.why=why||"";st.end=Date.now();put(st);
if(why==="slow")try{process.kill(-process.pid,"SIGKILL")}catch{}process.exit(0)};
setTimeout(()=>end(1,"slow"),15*60000);
const go=i=>{if(i>=steps.length)return end(0);st.step=i;put(st);w("$ "+steps[i].join(" ")+"\\n");
const env={...process.env,CI:"1",NO_COLOR:"1",FORCE_COLOR:"0"};delete env.NODE_ENV;
const c=spawn(steps[i][0],steps[i].slice(1),{cwd:dir,env,stdio:["ignore","pipe","pipe"]});
c.stdout.on("data",w);c.stderr.on("data",w);c.on("error",e=>{w(String(e.message)+"\\n");end(127)});
c.on("close",k=>k===0?go(i+1):end(k==null?1:k))};go(0);`;
// Chờ tiến trình dựng ghi dòng trạng thái đầu tiên rồi mới trả lời: hỏi sớm hơn thì hộp thoại tưởng chưa dựng gì.
const START = `const{spawn}=require("child_process"),fs=require("fs");fs.mkdirSync(".synchro/ship",{recursive:true});
fs.rmSync(".synchro/ship/build.json",{force:true});
const c=spawn(process.execPath,["-e",process.argv[1],process.argv[2]],{detached:true,stdio:"ignore"});c.unref();
const t=Date.now(),w=setInterval(()=>{
if(fs.existsSync(".synchro/ship/build.json")||Date.now()-t>20000)clearInterval(w)},30);`;
const READ = `const fs=require("fs");let s=null,t="";
try{s=JSON.parse(fs.readFileSync(".synchro/ship/build.json","utf8"))}catch{}
try{const f=fs.openSync(".synchro/ship/build.log","r"),n=fs.fstatSync(f).size,k=Math.min(n,24000),b=Buffer.alloc(k);
fs.readSync(f,b,0,k,n-k);t=b.toString("utf8")}catch{}
if(s&&s.code===null){try{if(Date.now()-s.at>16*60000)throw 0;process.kill(s.pid,0)}catch{s.code=1;s.why="gone"}}
if(s&&process.argv[1]==="stop"&&s.code===null){try{process.kill(-s.pid,"SIGKILL")}catch{}s.code=1;s.why="stop";
fs.writeFileSync(".synchro/ship/build.json",JSON.stringify(s))}
process.stdout.write(JSON.stringify({s,t}));`;

export async function buildState(user: UserRow, sid: number, stop = false): Promise<ShipBuildState> {
  requireWs(user);
  const r = await exec(user.id, sdir(sid), { argv: ["node", "-e", READ, stop ? "stop" : "read"], timeout: 30 });
  const { s, t } = JSON.parse(r.out) as { t: string;
    s: { step: number; steps: string[]; code: number | null; why?: string; at: number; end?: number } | null };
  if (!s) return { state: "none", log: "", step: "", ms: 0 };
  const state = s.code === null ? "run" : s.code === 0 ? "ok" : s.why === "stop" || s.why === "slow" ? s.why : "fail";
  return { state, log: t, step: s.steps[s.step] ?? "", ms: (s.end ?? Date.now()) - s.at };
}
export async function startBuild(user: UserRow, sid: number): Promise<ShipBuildState> {
  const plan = await planCloud(user, sid, "");
  if (!plan.build) throw new AppError("Dự án này không cần dựng lại.", 409);
  if ((await buildState(user, sid)).state === "run") return buildState(user, sid);
  const arg = JSON.stringify({ steps: buildSteps(plan.build), dir: plan.build.dir });
  const r = await exec(user.id, sdir(sid), { argv: ["node", "-e", START, RUNNER, arg], timeout: 30 });
  if (r.code) throw new AuthError(`Không chạy được lệnh dựng: ${r.err.trim().slice(0, 200)}`, 502);
  return { state: "run", log: "", step: buildSteps(plan.build)[0].join(" "), ms: 0 };
}
