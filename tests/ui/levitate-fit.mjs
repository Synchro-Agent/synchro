// Đo độ khít bố cục của Levitate (/code) trên giao diện thật với dev:mock: mở lần lượt mọi trạng thái (trang chủ, thanh
// bên, hội thoại, khung workspace, menu của ô soạn, hộp thoại, cài đặt, lượt đang chạy…) ở 1440x900, 1024x768,
// 768x1024, 390x844, nền tối và sáng, rồi đo bằng các luật trong tests/lib/fitrules.mjs (đè, cắt, tràn, sát mép, lệch
// thang khoảng cách, khoảng cách không đều, icon lệch chữ, nút cao thấp, vùng chạm, khung trống). Ảnh từng trạng thái
// có khoanh lỗi và results.json nằm ở FIT_SHOTS; thoát mã 1 khi còn lỗi.
//
// Bề mặt do Prism tự vẽ (who = "prism") chạy nguyên văn mã upstream nên chỉ tính là lỗi khi replica gốc KHÔNG có lỗi đó
// (chủ nhà đưa sai hợp đồng). Danh sách lỗi có sẵn ở replica nằm ở tests/ui/levitate-fit/replica.json, dựng lại bằng:
//   PORT=3390 node refs/obsidian-prism/workbench/server.cjs   (rồi)   node tests/ui/levitate-fit.mjs --replica
//
// Chạy tay: SYNCHRO_URL=http://localhost:3300 node tests/ui/levitate-fit.mjs (mặc định cổng 3200).
// Lọc: FIT_STATES=home,settings-* FIT_SIZES=1440,390 FIT_THEMES=dark · FIT_JOBS=2 số trình duyệt chạy song song.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { fitExpr, markExpr, RULES, UNMARK } from "../lib/fitrules.mjs";
import { tempUser } from "../lib/tempuser.mjs";
import { SCENES, seed } from "./levitate-fit/states.mjs";

const B = process.env.SYNCHRO_URL ?? "http://localhost:3200";
const SHOTS = path.resolve(process.env.FIT_SHOTS ?? `${os.tmpdir()}/synchro-ui/levitate-fit`);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const BASELINE = path.join(HERE, "levitate-fit/replica.json");
const PORT0 = Number(process.env.CDP_PORT ?? 9376);
const list = (k) => (process.env[k] ?? "").split(",").filter(Boolean);
const SIZES = [[1440, 900], [1024, 768], [768, 1024], [390, 844]]
  .filter(([w]) => !list("FIT_SIZES").length || list("FIT_SIZES").includes(String(w)));
const THEMES = ["dark", "light"].filter((x) => !list("FIT_THEMES").length || list("FIT_THEMES").includes(x));
const globs = list("FIT_STATES").map((g) => new RegExp("^" + g.replace(/\*/g, ".*") + "$"));
const wanted = (id) => !globs.length || globs.some((g) => g.test(id));
mkdirSync(SHOTS, { recursive: true });

/** Hình học của trang đứng yên 400 ms (hiệu ứng mở menu, ngăn kéo, thẻ xong) rồi mới đo;
  linh vật chạy mãi không tính. */
async function still(t, ms = 6000) {
  await t.ev(`new Promise((ok) => {
    const t0 = performance.now(); let last = "", since = t0;
    const read = () => [...document.querySelectorAll('[class^="cs-"],[role="dialog"],[role="menu"]')].slice(0, 400)
      .map((e) => { const r = e.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map(Math.round).join() + (+getComputedStyle(e).opacity).toFixed(1);
          }).join("|");
    const tick = () => { const now = performance.now(), k = read();
      if (k !== last) { last = k; since = now; }
      if (now - since > 400 || now - t0 > ${ms}) ok(1); else setTimeout(tick, 80); };
    tick(); })`);
}

const base = new Set((() => {
  try { return JSON.parse(readFileSync(BASELINE, "utf8")).signatures; }
  catch (e) { console.log("  chưa có danh sách lỗi sẵn của replica:", e.message); return []; }
})());
const sign = (d) => `${d.rule}|${d.sel}|${d.detail.replace(/-?\d[\d.]*/g, "#").replace(/“[^”]*”/g, "“”")}`;

/** Đo một trạng thái đang mở, chụp ảnh có khoanh lỗi, trả { defects, shared } (shared: lỗi replica cũng có). */
async function gauge(t, file, opts, w) {
  const r = await t.ev(fitExpr(opts));
  if (r.missing) throw new Error("không thấy phạm vi đo " + r.missing);
  // Lỗi Prism không do chủ nhà: đúng dấu đó có ở replica cùng bề rộng; chữ sát mép mà ở replica chính dòng đó còn thò
  // hẳn ra ngoài; lề trong đã sát ở replica (bất kỳ cỡ nào, vì Prism đặt lề cố định); hai nút của Dock và ô
  // chọn dự án chỉ hiện khi cấu hình khác mặc định hay đã có nhiều dự án (replica là bản mới cài nên không có).
  const known = (d) => base.has(`${w}|${sign(d)}`)
    || (d.rule === "inset" && (base.has(`${w}|outside|${d.sel}|chữ thò ra ngoài khung #px`)
      || [...base].some((k) => k.includes(`|inset|${d.sel}|`))))
    || (d.rule === "touch" && /modified-pill|\[prism-dock-reset-|home-ws-select/.test(d.sel));
  const defects = r.defects.filter((d) => d.who === "host" || !known(d));
  const shared = r.defects.filter((d) => !defects.includes(d));
  await t.ev(markExpr(defects));
  await t.shot(file);
  await t.ev(UNMARK);
  return { defects, shared };
}

const results = [];
async function worker(n, combos) {
  const u = await tempUser(B, `levitate-fit-${n}`, { verified: true, name: "Minh Anh" });
  // Hai cờ sau giữ cho Chrome ẩn luôn vẽ khung hình: ngừng vẽ thì hiệu ứng mở menu đứng ở độ mờ 0.
  const t = await openChrome({ base: B, port: PORT0 + n, name: `levitate-fit-${n}`, shots: SHOTS,
    args: ["--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
  const extra = [];
  try {
    const ctx = await seed({ t, u, B, later: (f) => extra.push(f) });
    for (;;) {
      const c = combos.shift();
      if (!c) break;
      const [w, h, theme] = c, tag = `${w}-${theme}`;
      await t.size(w, h, w < 500);
      await t.P("Emulation.setTouchEmulationEnabled", { enabled: w < 500 });
      await ctx.theme(theme);
      for (const sc of SCENES) {
        const states = sc.states.filter((s) => wanted(s.id) && (!s.only || s.only(w)));
        if (!states.length) continue;
        let fresh = false;
        for (const s of states) {
          const row = { state: s.id, size: `${w}x${h}`, theme, file: `${s.id}-${tag}.png` };
          results.push(row);
          // Máy bận có thể làm một thao tác quá giờ: mở lại cảnh từ đầu và thử thêm một lần. Vẫn không mở được thì đó
          // là một lỗi của bài đo, tính vào mã thoát.
          for (let go = 0; go < 2; go++) {
            try {
              if (!fresh || s.fresh) { await sc.open(ctx, w); await still(t); fresh = true; }
              const got = (await s.open?.(ctx, w)) ?? {};
              await still(t);
              Object.assign(row, await gauge(t, `${s.id}-${tag}`, { scale: "structure.css",
                ...(typeof s.opts === "function" ? s.opts(w) : s.opts), ...got }, w));
              delete row.error;
              await s.close?.(ctx, w);
              break;
            } catch (e) {
              row.error = e.message.split("\n")[0].slice(0, 240);
              console.log(`  thử lại ${s.id} ${tag}:`, row.error);
              fresh = false;
              // Đo xong rồi mới hỏng lúc đóng: kết quả và ảnh đã có, chỉ cần trạng thái sau mở lại cảnh từ đầu.
              if (row.defects) { delete row.error; break; }
              await t.shot(`${s.id}-${tag}`).catch((x) => console.log("  không chụp được:", x.message));
            }
          }
          const d = row.defects ?? [];
          console.log(row.error ? "  !" : d.length ? "  ✗" : "  ✓", `${s.id} ${tag}`, row.error
            ?? RULES.map((k) => [k, d.filter((x) => x.rule === k).length]).filter(([, v]) => v)
              .map(([k, v]) => `${k} ${v}`).join(", "));
        }
      }
    }
    for (const e of t.logs) console.log("  lỗi trong trang:", e.slice(0, 300));
  } finally {
    t.close();
    for (const f of extra) await f();
    await u.remove();
  }
}

if (process.argv.includes("--replica")) {
  const { measureReplica } = await import("./levitate-fit/replica.mjs");
  const sigs = await measureReplica({ shots: SHOTS, still, sign, sizes: SIZES, themes: THEMES });
  writeFileSync(BASELINE, JSON.stringify({ signatures: sigs }, null, 1) + "\n");
  console.log(`${sigs.length} lỗi có sẵn ở replica → ${BASELINE}`);
  process.exit(0);
}

const combos = SIZES.flatMap(([w, h]) => THEMES.map((x) => [w, h, x]));
const jobs = Math.max(1, Math.min(Number(process.env.FIT_JOBS ?? 2), combos.length));
await Promise.all(Array.from({ length: jobs }, (_, i) => worker(i, combos)));

// ── Bảng kết quả: mỗi trạng thái một dòng, cộng mọi cỡ và nền ───────────────────────────────────────────────────────
const ids = SCENES.flatMap((s) => s.states.map((x) => x.id)).filter((id) => results.some((r) => r.state === id));
const table = ids.map((id) => {
  const rs = results.filter((r) => r.state === id), all = rs.flatMap((r) => r.defects ?? []);
  return { state: id, views: rs.length, errors: rs.filter((r) => r.error).length, total: all.length,
    unique: new Set(all.map(sign)).size, prism: all.filter((d) => d.who === "prism").length,
    ...Object.fromEntries(RULES.map((k) => [k, all.filter((d) => d.rule === k).length])) };
});
const cols = ["views", "errors", "total", "unique", "prism", ...RULES];
console.log("\n" + "trạng thái".padEnd(24) + cols.map((c) => c.padStart(8)).join(""));
for (const r of table) console.log(r.state.padEnd(24) + cols.map((c) => String(r[c]).padStart(8)).join(""));
const total = table.reduce((n, r) => n + r.total, 0), errs = table.reduce((n, r) => n + r.errors, 0);
const distinct = new Map();
for (const r of results) for (const d of r.defects ?? []) {
  const k = d.who + "|" + sign(d);
  if (!distinct.has(k)) distinct.set(k, { rule: d.rule, who: d.who, sel: d.sel, detail: d.detail, text: d.text,
    seen: [] });
  distinct.get(k).seen.push(`${r.state} ${r.size} ${r.theme}`);
}
// Chạy một phần (có lọc) thì ghi tệp riêng, không đè lên kết quả của lần đo đủ.
const part = globs.length || SIZES.length < 4 || THEMES.length < 2 ? "-part" : "";
writeFileSync(`${SHOTS}/results${part}.json`, JSON.stringify({ at: new Date().toISOString(), table,
  distinct: [...distinct.values()].sort((a, b) => RULES.indexOf(a.rule) - RULES.indexOf(b.rule)
    || b.seen.length - a.seen.length), views: results }, null, 1));
console.log(`\n${results.length} lượt đo, ${total} lỗi (${distinct.size} lỗi khác nhau), `
  + `${errs} trạng thái không mở được`
  + ` · ảnh ở ${SHOTS}`);
process.exit(total || errs ? 1 : 0);
